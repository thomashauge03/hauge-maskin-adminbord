'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { krevEier } from '@/lib/auth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { lagFremmedKlient } from '@/lib/supabase/fremmed'
import { logg } from '@/lib/data'
import { vernTechaugekonto } from '@/lib/techauge-vern'
import { taBortTilgang } from '@/lib/tilgang'
import { lagPassord, MÅ_BYTTE_PASSORD } from '@/lib/passord'

export type BrukerTilstand = { feil?: string; ok?: string }

const nyBrukerSkjema = z.object({
  systemId: z.string().uuid('Velg et system'),
  epost: z.email('Ugyldig e-postadresse'),
  passord: z.string().min(8, 'Passordet må være minst 8 tegn'),
})

/**
 * Oppretter en bruker i et ANNET systems database.
 *
 * Passordet settes direkte i stedet for å sende invitasjon på e-post.
 * Supabase sin innebygde e-posttjeneste har lave ratebegrensninger og er
 * ikke egnet i drift uten egen SMTP – og adminbordet har ingen SMTP.
 * Den som oppretter brukeren formidler passordet videre.
 *
 * MERK at denne bare lager auth-brukeren. De fleste appene krever i
 * tillegg en rad i sin egen rolletabell (`admin_brukere`,
 * `super_admin_users`), og den må legges inn i appen selv. Adminbordet
 * later ikke som det kjenner hver apps rollemodell – å gjette feil der
 * gir en bruker som kan logge inn men ikke se noe, og det er verre enn
 * å ikke ha opprettet den.
 */
export async function opprettBrukerISystem(
  _forrige: BrukerTilstand,
  formData: FormData,
): Promise<BrukerTilstand> {
  const meg = await krevEier()

  const felter = nyBrukerSkjema.safeParse({
    systemId: formData.get('systemId'),
    epost: formData.get('epost'),
    passord: formData.get('passord'),
  })
  if (!felter.success) return { feil: felter.error.issues[0].message }

  const fremmed = await lagFremmedKlient(felter.data.systemId)
  if (!fremmed.ok) return { feil: fremmed.grunn }

  const { data, error } = await fremmed.klient.auth.admin.createUser({
    email: felter.data.epost,
    password: felter.data.passord,
    email_confirm: true,
    app_metadata: MÅ_BYTTE_PASSORD,
  })

  if (error || !data.user) {
    return {
      feil: error?.message.includes('already')
        ? 'Det finnes allerede en bruker med denne e-postadressen i systemet.'
        : `Kunne ikke opprette bruker: ${error?.message ?? 'ukjent feil'}`,
    }
  }

  // Registrerer tilgangen i navet, slik at oversikten stemmer uten at
  // brukerlisten må hentes fra sju prosjekter på nytt.
  await registrerTilgang({
    systemId: felter.data.systemId,
    epost: felter.data.epost,
    eksternBrukerId: data.user.id,
  })

  await logg('bruker.opprettet', {
    utfortAv: meg.id,
    utfortAvEpost: meg.epost,
    systemId: felter.data.systemId,
    detaljer: { epost: felter.data.epost },
  })

  revalidatePath('/brukere')
  return {
    ok: `${felter.data.epost} kan nå logge inn, og må lage sitt eget passord første gang. Husk at appen kan kreve en rad i sin egen rolletabell i tillegg.`,
  }
}

const sperrSkjema = z.object({
  systemId: z.uuid(),
  brukerId: z.uuid(),
  sperret: z.enum(['ja', 'nei']),
})

const slettSkjema = z.object({
  systemId: z.uuid(),
  brukerId: z.uuid(),
  epost: z.string().trim(),
})

const passordSkjema = z.object({
  systemId: z.string().uuid(),
  brukerId: z.string().uuid(),
  passord: z.string().min(8, 'Passordet må være minst 8 tegn'),
})

/** Setter nytt passord på en bruker i et annet system. */
export async function settPassordISystem(
  _forrige: BrukerTilstand,
  formData: FormData,
): Promise<BrukerTilstand> {
  const meg = await krevEier()

  const felter = passordSkjema.safeParse({
    systemId: formData.get('systemId'),
    brukerId: formData.get('brukerId'),
    passord: formData.get('passord'),
  })
  if (!felter.success) return { feil: felter.error.issues[0].message }

  const vernet = await vernTechaugekonto(felter.data.brukerId, meg)
  if (vernet) return { feil: vernet }

  const fremmed = await lagFremmedKlient(felter.data.systemId)
  if (!fremmed.ok) return { feil: fremmed.grunn }

  const { error } = await fremmed.klient.auth.admin.updateUserById(
    felter.data.brukerId,
    { password: felter.data.passord, app_metadata: MÅ_BYTTE_PASSORD },
  )
  if (error) return { feil: `Kunne ikke endre passord: ${error.message}` }

  await logg('bruker.passord_satt', {
    utfortAv: meg.id,
    utfortAvEpost: meg.epost,
    systemId: felter.data.systemId,
    // Bruker-ID, aldri passordet.
    detaljer: { brukerId: felter.data.brukerId },
  })

  // Ingen revalidatePath: et nytt passord endrer ingenting lista viser, og en
  // ny runde mot alle systemene ville bare holdt knappen på «Setter …».
  return {
    ok: 'Passordet er satt. Formidle det til brukeren – hen må lage sitt eget ved neste innlogging.',
  }
}

const fellesPassordSkjema = z.object({
  epost: z.email('Ugyldig e-postadresse'),
  passord: z.string().trim().min(8, 'Passordet må være minst 8 tegn').nullable(),
  kontoer: z
    .array(z.object({ systemId: z.uuid(), brukerId: z.uuid() }))
    .min(1, 'Personen har ingen innlogging å sette passord på.'),
})

export type FellesPassordTilstand = BrukerTilstand & {
  /** Hvert prosjekt for seg, så én feil ikke skjuler at resten gikk. */
  resultater?: { systemer: string; ok: boolean; melding?: string }[]
  /** Passordet som ble satt, så eieren kan formidle det. Vises én gang. */
  passord?: string
}

/**
 * Setter samme midlertidige passord i alle innloggingene en person har.
 *
 * Grupperer på Supabase-prosjekt: adminbordet, SmartDok, brøytingen og
 * kalenderen deler én innlogging, og fire kall mot samme bruker ville bare
 * satt det samme passordet fire ganger – og meldt fire resultater for én ting.
 *
 * E-posten sjekkes mot kontoen før noe settes. Bruker-id-ene kommer fra
 * klienten, og en feil id ville ellers gitt en helt annen person et passord
 * eieren tror hen har gitt til noen andre.
 */
export async function settFellesPassord(
  _forrige: FellesPassordTilstand,
  formData: FormData,
): Promise<FellesPassordTilstand> {
  const meg = await krevEier()

  let kontoer: unknown
  try {
    kontoer = JSON.parse(String(formData.get('kontoer') ?? '[]'))
  } catch {
    return { feil: 'Ugyldig liste over innlogginger.' }
  }
  const felter = fellesPassordSkjema.safeParse({
    epost: formData.get('epost'),
    // Tomt felt betyr «lag et for meg», som ved ny tilgang.
    passord: String(formData.get('passord') ?? '').trim() || null,
    kontoer,
  })
  if (!felter.success) return { feil: felter.error.issues[0].message }
  const epost = felter.data.epost
  const passord = felter.data.passord ?? lagPassord()

  const { data: systemer } = await supabaseAdmin
    .from('systemer')
    .select('id, navn, supabase_prosjekt_ref')
    .in('id', felter.data.kontoer.map((k) => k.systemId))
  const systemPåId = new Map((systemer ?? []).map((s) => [s.id as string, s]))

  const grupper = new Map<string, { systemId: string; brukerId: string; navn: string[] }>()
  for (const k of felter.data.kontoer) {
    const s = systemPåId.get(k.systemId)
    if (!s) continue
    const nøkkel = (s.supabase_prosjekt_ref as string | null) ?? k.systemId
    const gruppe = grupper.get(nøkkel)
    if (gruppe) gruppe.navn.push(s.navn as string)
    else grupper.set(nøkkel, { systemId: k.systemId, brukerId: k.brukerId, navn: [s.navn as string] })
  }

  const resultater = await Promise.all(
    [...grupper.values()].map(async (g) => {
      const systemerTekst = g.navn.join(', ')
      try {
        const vernet = await vernTechaugekonto(g.brukerId, meg)
        if (vernet) return { systemer: systemerTekst, ok: false, melding: vernet }

        const fremmed = await lagFremmedKlient(g.systemId)
        if (!fremmed.ok) return { systemer: systemerTekst, ok: false, melding: fremmed.grunn }

        const { data: funnet, error: oppslagsfeil } =
          await fremmed.klient.auth.admin.getUserById(g.brukerId)
        if (oppslagsfeil || !funnet.user) {
          return { systemer: systemerTekst, ok: false, melding: `Fant ikke kontoen: ${oppslagsfeil?.message ?? 'ukjent'}` }
        }
        if (funnet.user.email?.toLowerCase() !== epost.toLowerCase()) {
          return { systemer: systemerTekst, ok: false, melding: 'Kontoen har en annen e-post enn personen. Ingenting er endret.' }
        }

        const { error } = await fremmed.klient.auth.admin.updateUserById(g.brukerId, {
          password: passord,
          app_metadata: MÅ_BYTTE_PASSORD,
        })
        if (error) return { systemer: systemerTekst, ok: false, melding: error.message }

        /*
         * Adminbordets eget flagg i tillegg. Navet deler passordet, men
         * adminbordet krever 12 tegn mot appenes 8 og nullstiller derfor ikke
         * på appenes signal – se 0032_felles_passordbytte.sql. Uten denne
         * kunne et bytte i brøytingen latt et kort passord gjelde her.
         * Treffer ingen rad når kontoen ikke er i navet; id-ene er unike.
         */
        await supabaseAdmin
          .from('admin_brukere')
          .update({ ma_bytte_passord: true })
          .eq('id', g.brukerId)

        return { systemer: systemerTekst, ok: true }
      } catch (e) {
        return { systemer: systemerTekst, ok: false, melding: e instanceof Error ? e.message : String(e) }
      }
    }),
  )

  const lyktes = resultater.filter((r) => r.ok).length
  await logg(lyktes === resultater.length ? 'bruker.felles_passord_satt' : 'bruker.felles_passord_feilet', {
    utfortAv: meg.id,
    utfortAvEpost: meg.epost,
    // Hvilke systemer og utfallet – aldri passordet.
    detaljer: { epost, resultater },
  })

  if (lyktes === 0) {
    return { feil: 'Passordet ble ikke satt noe sted.', resultater }
  }
  return {
    passord,
    ok:
      lyktes === resultater.length
        ? `Passordet er satt i alle ${lyktes} innloggingene. Personen må lage sitt eget første gang hen logger inn i hver app.`
        : `Passordet er satt i ${lyktes} av ${resultater.length} innlogginger. Se hvilke som feilet under.`,
    resultater,
  }
}

/**
 * Sperrer eller åpner en konto i et annet system.
 *
 * Supabase har ingen «aktiv»-bryter; man setter `ban_duration`. En
 * hundreårig sperre er den vanlige måten å si «for godt», og den kan
 * angres ved å sette 'none'.
 *
 * Dette er den anbefalte veien, og står først i grensesnittet: en sperret
 * konto beholder id-en, så ordrer og signaturer peker fortsatt på en
 * bruker som finnes. Sletting finnes også – se slettBrukerISystem – men
 * den etterlater referanser ingen kan tyde, og bør være unntaket.
 *
 * `sperret` er MÅLtilstanden, ikke en veksling. Skjemaet sier «sperr» eller
 * «åpne» ut fra det siden viste – en veksling utregnet her ville snudd
 * tilstanden tilbake hvis noen andre rakk å endre kontoen i mellomtiden.
 */
export async function settSperret(
  _forrige: BrukerTilstand,
  formData: FormData,
): Promise<BrukerTilstand> {
  const meg = await krevEier()

  const felter = sperrSkjema.safeParse({
    systemId: formData.get('systemId'),
    brukerId: formData.get('brukerId'),
    sperret: formData.get('sperret'),
  })
  if (!felter.success) return { feil: felter.error.issues[0].message }
  const { systemId, brukerId } = felter.data
  const sperret = felter.data.sperret === 'ja'

  const vernet = await vernTechaugekonto(brukerId, meg)
  if (vernet) return { feil: vernet }

  const fremmed = await lagFremmedKlient(systemId)
  if (!fremmed.ok) {
    return {
      feil: `Kunne ikke ${sperret ? 'sperre' : 'åpne'} kontoen: ${fremmed.grunn}`,
    }
  }

  const { error } = await fremmed.klient.auth.admin.updateUserById(brukerId, {
    ban_duration: sperret ? '876000h' : 'none',
  })

  await logg(
    error
      ? 'bruker.sperring_feilet'
      : sperret
        ? 'bruker.sperret'
        : 'bruker.apnet',
    {
      utfortAv: meg.id,
      utfortAvEpost: meg.epost,
      systemId,
      detaljer: { brukerId, ...(error ? { feil: error.message } : {}) },
    },
  )

  revalidatePath('/brukere')

  if (error) {
    return {
      feil: `Kunne ikke ${sperret ? 'sperre' : 'åpne'} kontoen: ${error.message}`,
    }
  }
  return { ok: sperret ? 'Kontoen er sperret.' : 'Kontoen er åpnet igjen.' }
}

/**
 * Sletter brukeren i ett system, for godt.
 *
 * Jeg valgte først bevisst sperring framfor sletting, med begrunnelsen at
 * en slettet auth-bruker etterlater rader i appens egne tabeller – ordrer,
 * signaturer, leveringssedler – som peker på en id som ikke finnes. Det
 * argumentet står fortsatt, og derfor er sperring det som ligger først i
 * grensesnittet.
 *
 * Men sletting må finnes: en testbruker, en feilskrevet e-post eller en
 * person som slutter og skal ut av systemet for godt hører ikke i en
 * evighetsliste av sperrede kontoer.
 *
 * Rolleraden fjernes FØRST, auth-brukeren etterpå. Går det galt midt i, er
 * en bruker uten tilgang en tryggere halvveis tilstand enn tilgang uten
 * bruker.
 */
export async function slettBrukerISystem(
  _forrige: BrukerTilstand,
  formData: FormData,
): Promise<BrukerTilstand> {
  const meg = await krevEier()

  const felter = slettSkjema.safeParse({
    systemId: formData.get('systemId'),
    brukerId: formData.get('brukerId'),
    epost: formData.get('epost') ?? '',
  })
  if (!felter.success) return { feil: felter.error.issues[0].message }
  const { systemId, brukerId, epost } = felter.data

  const vernet = await vernTechaugekonto(brukerId, meg)
  if (vernet) return { feil: vernet }

  const { data: system } = await supabaseAdmin
    .from('systemer')
    .select('navn, supabase_prosjekt_ref, konto_id')
    .eq('id', systemId)
    .single()

  // 1. Rolleraden, slik at tilgangen er borte selv om steg 2 feiler.
  const fjernet = await taBortTilgang({
    systemId,
    prosjektRef: (system?.supabase_prosjekt_ref as string | null) ?? null,
    kontoId: (system?.konto_id as string | null) ?? null,
    epost,
  })

  /*
   * STOPP hvis steg 1 feilet.
   *
   * Koden gikk tidligere videre og slettet auth-brukeren uansett, og meldte
   * «Tilgangen er fjernet, men …» selv når den ikke var det. Sannheten lå i
   * loggdetaljene, der ingen ser den. Det motsier kommentaren rett over: hele
   * grunnen til at rolleraden fjernes FØRST er at «tilgang uten bruker» ikke
   * skal kunne oppstå – og det var nøyaktig den tilstanden man endte i.
   *
   * Unntaket er når det ikke FINNES en rad å fjerne: systemet har ingen
   * tilgangsvei, eller personen har bare en konto. Det siste ble lest som en
   * feil før, og stoppet slettingen av nettopp «kun konto»-brukerne – de man
   * oftest vil rydde bort.
   */
  const ingenRadÅFjerne = !fjernet.ok && fjernet.kode !== undefined

  if (!fjernet.ok && !ingenRadÅFjerne) {
    await logg('bruker.slett_feilet', {
      utfortAv: meg.id,
      utfortAvEpost: meg.epost,
      systemId,
      detaljer: { epost, brukerId, steg: 'tilgang', feil: fjernet.feil },
    })
    return {
      feil: `Stoppet før sletting: tilgangen kunne ikke fjernes (${fjernet.feil}) Brukeren er IKKE slettet – å slette innloggingen mens tilgangsraden står igjen ville etterlatt en tilgang uten bruker.`,
    }
  }

  // Hva som faktisk skjedde i steg 1, så meldingene under ikke påstår noe
  // annet. «Tilgangen er fjernet» sto her uansett utfall.
  const steg1 = ingenRadÅFjerne
    ? 'Det fantes ingen tilgangsrad å fjerne'
    : 'Tilgangen er fjernet'

  // 2. Selve auth-brukeren.
  const fremmed = await lagFremmedKlient(systemId)
  if (!fremmed.ok) {
    return { feil: `${steg1}, men brukeren kunne ikke slettes: ${fremmed.grunn}` }
  }

  const { error } = await fremmed.klient.auth.admin.deleteUser(brukerId)

  await logg(error ? 'bruker.slett_feilet' : 'bruker.slettet', {
    utfortAv: meg.id,
    utfortAvEpost: meg.epost,
    systemId,
    detaljer: {
      epost,
      brukerId,
      rolleradFjernet: fjernet.ok,
      ...(error ? { feil: error.message } : {}),
    },
  })

  revalidatePath('/brukere')

  if (error) {
    return { feil: `${steg1}, men sletting feilet: ${error.message}` }
  }
  return {
    ok: `${epost} er slettet fra ${system?.navn ?? 'systemet'}. Rader i appen som pekte på brukeren peker nå på en id som ikke finnes – det er normalt, men verdt å vite om hvis noe ser rart ut i historikken.`,
  }
}

/**
 * Sørger for at personen og tilgangen finnes i navet.
 *
 * Kalles etter hver endring i et fremmed system, slik at registeret
 * ikke drifter fra virkeligheten. Feiler stille: en manglende
 * registerrad skal ikke gjøre at brukeren som nettopp ble opprettet
 * ser ut som en feil.
 */
async function registrerTilgang({
  systemId,
  epost,
  eksternBrukerId,
}: {
  systemId: string
  epost: string
  eksternBrukerId: string
}) {
  const { data: person } = await supabaseAdmin
    .from('personer')
    .upsert(
      { epost: epost.toLowerCase(), navn: epost.split('@')[0] },
      { onConflict: 'epost', ignoreDuplicates: false },
    )
    .select('id')
    .single()

  if (!person) return

  await supabaseAdmin.from('system_tilgang').upsert(
    {
      person_id: person.id,
      system_id: systemId,
      // Rollen er ukjent her: appen bestemmer den i sin egen tabell.
      rolle: 'ukjent',
      ekstern_bruker_id: eksternBrukerId,
      sist_bekreftet: new Date().toISOString(),
    },
    { onConflict: 'person_id,system_id' },
  )
}
