# Feilsporing

Feil som skjer i nettleseren hos brukerne av appene, samlet på siden **Feil**
i adminbordet.

Før dette fantes ingen måte å vite at en app var i stykker hos noen. React-løkka
på innloggingen i tilbudssystemet sto i konsollen i ukevis uten at noen så den.

## Slik henger det sammen

1. Hver app har snutten under i `<head>`. Den lytter på `error` og
   `unhandledrejection` og sender meldingen med `navigator.sendBeacon` til
   `https://hauge-maskin-adminbord.vercel.app/api/feil`.
2. Ruta (`src/app/api/feil/route.ts`) bestemmer appen ut fra `Origin`, ikke ut
   fra kroppen. Ukjente opphav kastes. Listen står i `APPER` i
   `src/lib/klientfeil.ts`. **En ny app må legges til der**, ellers blir
   feilene stille kastet.
3. E-post, lange tall og spørrestrengen i adressen fjernes før lagring.
4. `public.klientfeil` i navet (migrasjon 0041) har én rad per app og feil med
   teller. Maks 200 nye feil per app og døgn, og rader eldre enn 90 dager
   ryddes.

## Snutten

Den legges inline, ikke som `<script src>`, så den virker før appens egen kode
er lastet, og så den ikke trenger å slippes inn i `script-src`. Har appen en
CSP med `connect-src`, må `https://hauge-maskin-adminbord.vercel.app` legges
til der, ellers stopper nettleseren `sendBeacon`.

Maks fem meldinger per sidevisning, så en feil i en løkke ikke sender tusen.

```html
<script>
(function(){var U="https://hauge-maskin-adminbord.vercel.app/api/feil",n=0;
function s(m,k,st){if(++n>5||!m)return;try{var b=JSON.stringify({melding:String(m).slice(0,500),kilde:String(k||"").slice(0,300),stakk:String(st||"").slice(0,4000),sti:location.pathname.slice(0,300)});
if(navigator.sendBeacon)navigator.sendBeacon(U,b);else fetch(U,{method:"POST",body:b,keepalive:true,mode:"no-cors"})}catch(e){}}
addEventListener("error",function(e){if(e.message)s(e.message,(e.filename||"")+":"+e.lineno+":"+e.colno,e.error&&e.error.stack)});
addEventListener("unhandledrejection",function(e){var r=e.reason;s(r&&r.message||r,"",r&&r.stack)})})();
</script>
```

Lokalt (`localhost`) har siden et annet opphav, så feil derfra kastes. Det er
med vilje: utviklingsfeil skal ikke blandes med dem brukerne får.

## Serverfeil

Feil i appenes egen serverkode sendes til `/api/feil/server` med
`Authorization: Bearer <FEIL_NOKKEL>`. Hver app har sin egen nøkkel som
«sensitive» miljøvariabel i Vercel-prosjektet; navet har bare hashen
(`public.feilnokler`), og appen er den nøkkelen hører til. En ny nøkkel lages
med `crypto.randomBytes(32).toString('base64url')`, settes i Vercel og får
hashen (sha256, hex) inn i `feilnokler` med appnavnet.

- Next-appene: `src/instrumentation.ts` med `onRequestError`. Adminbordet
  skriver rett i tabellen i stedet for å kalle seg selv.
- TanStack Start-appene og de rene Node-funksjonene: en liten hjelper i hver
  app som fanger feilen og sender den videre, uten å endre svaret.

## Vakta

pg_cron i navet kaller `/api/vakt` hvert kvarter (migrasjon 0042, nøkkelen er
`VAKT_NOKKEL`, adressen og nøkkelen ligger i Vault som `vakt_url` og
`vakt_nokkel`). Runden

1. sjekker at hver app i `APPER` svarer (5xx eller ingen svar to ganger på
   rad er nede) og fører `public.nedetid`,
2. henter feil fra Supabase-loggene i alle sju databasene (Postgres,
   edge-funksjoner, API) for kvarteret som gikk,
3. henter pg_net-kall som feilet. pg_cron kaller en jobb «succeeded» så snart
   kallet er sendt, også når appen svarte 500.

Grus, rørlager og tilbudssystemet har serverkoden sin i Supabase, så de er
dekket av punkt 2 uten kode i appene.

## Varsel

Triggere i navet legger en sak i Innboks (kilde adminbord) når

- en ny feil dukker opp (høyst ti feilsaker i døgnet; resten står på siden),
- en app ikke svarer (saken lukkes når den svarer igjen),
- sikkerhetskopien feiler eller blir delvis,
- siste vellykkede kopi er over åtte døgn gammel (sjekkes 07:05 UTC hver dag,
  lukkes av neste vellykkede kopi).
