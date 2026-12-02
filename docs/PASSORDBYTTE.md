# Midlertidig passord og passordbytte i alle appene

Fra adminbordet setter man ett midlertidig passord for en person i alle
systemene på en gang. Første gang personen logger inn i en app, må hen lage sitt
eget passord før noe annet. Etterpå kan personen bytte passord selv i alle appene,
når som helst.

Hver app har fortsatt sin egen innlogging. Passord synkroniseres **ikke** mellom
prosjektene. Det er innloggingsportalens jobb, se `INNLOGGINGSPORTAL.md`. Apper som
deler et Supabase-prosjekt, deler også passordet:

| Supabase-prosjekt | Apper (repo) |
|---|---|
| `rxlkybaarxvyrrkkzjhj` (navet) | Adminbord, SmartDok til PDF (`smartdok-to-pdf`), Brøytesystem (`haugemaskinbroyting`), Kalender (`hauge-maskin-kalender`) |
| `uimvobhdoawqyokgdfcb` | Lagersystem (`stock-smart`), heimeside (`hm-web-craft`) |
| `rmlczuhipndlvfvkpznm` | Tilbudssystem (`tilbudssystem-mal`) |
| `xghaogvmohevcgvnapvu` | Utleie (`utleie-app`) |
| `xxnumwvkrmoqwduwmdrh` | Rørlager (`rorlager`) |
| `mrdcsqlmxftwgdjdogxv` | Leveringsseddel (`hauge-maskin-grus`) |

QR-admin logger inn med Google og har ikke passord. Den er derfor utenfor.

## Kontrakten

**Flagget** ligger i `auth.users.raw_app_meta_data.ma_bytte_passord = true`.

- **Hvorfor `app_metadata`:** bare service role kan skrive der, så en bruker kan
  ikke sette seg selv fri med `updateUser({ data })`. Feltet finnes dessuten i alle
  prosjekter uten noen ny tabell.
- **Hvem setter det:** adminbordet, gjennom `auth.admin.updateUserById` /
  `createUser`, hver gang det setter eller lager et passord.

**To databasefunksjoner** finnes i `public` i alle seks prosjektene. De er
allerede kjørt 2026-12-02, og SQL-en ligger i `docs/passordbytte/sql/` og i
`supabase/migrations/0032_felles_passordbytte.sql`.

| Funksjon | Gjør |
|---|---|
| `hm_ma_bytte_passord() returns boolean` | Sann når den innloggede må bytte. Leser `app_metadata`-flagget **og** appens eget gamle flagg der det finnes (Utleie: `admin_brukere`, Rørlager: `system_users`, navet: `kalender.medlem`). |
| `hm_passord_byttet() returns void` | Fjerner `app_metadata`-flagget og nullstiller de samme gamle flaggene. Kalles av brukeren selv etter et vellykket bytte. |

Begge er `security definer`, bare for `authenticated`, og virker derfor også fra
rene nettleser-apper (Vite) uten egen server.

**Hvorfor funksjon og ikke `user.app_metadata` direkte:** JWT-en en app holder på,
er utstedt før adminbordet satte flagget, og blir ikke oppdatert etter at
`hm_passord_byttet` har fjernet det. En RPC leser alltid fra databasen.
(`getUser()` gjør det også, men da må appen i tillegg huske sine egne gamle flagg.)

## Hva hver app må ha

1. **Tvunget bytte.** I appens innloggingsport (proxy/layout/route-guard, der
   «ikke innlogget → logg inn» skjer i dag): er `rpc('hm_ma_bytte_passord')` sann,
   send brukeren til bytt-passord-siden. Siden selv må slippe gjennom porten uten
   denne sjekken, ellers blir det en evig omdirigering. Et **feilet** kall er ikke et
   ja: vis siden som normalt, ikke lås noen ute på grunn av en nettverksglipp.
2. **Bytt-passord-side.** Nytt passord + gjenta, minst 8 tegn. Kall
   `supabase.auth.updateUser({ password })` med brukerens egen økt. Ved suksess:
   `rpc('hm_passord_byttet')`, og send brukeren videre. Feiler `hm_passord_byttet`,
   må det vises: passordet er byttet, men brukeren vil bli sendt tilbake.
   - Tvunget modus: forklar at passordet er midlertidig og kjent av den som laget
     det. Det gamle passordet kreves ikke, for brukeren har nettopp logget inn med det.
   - Frivillig modus: samme side, nådd fra en «Bytt passord»-lenke i menyen eller
     brukermenyen. Apper som i dag krever nåværende passord (Rørlager `/konto`,
     Leveringsseddel), kan beholde det.
3. **Lenke** til siden fra der brukeren ser sitt eget navn eller utlogging.
4. **Gamle flagg:** apper med egen `ma_bytte_passord`-kolonne bytter lesingen sin
   til `hm_ma_bytte_passord()` og nullstillingen til `hm_passord_byttet()`. Da ser de
   adminbordets flagg uten at adminbordet må kjenne hver apps tabell. Appens egen
   «sett passord»-handling for admin skal også sette `app_metadata`-flagget, slik
   at alt peker samme vei.

## Adminbordet

- Personpanelet har ett felt for felles midlertidig passord. Det settes i hvert
  prosjekt der personen har en konto, én gang per prosjekt, og flagget settes samtidig.
- Alle andre steder som setter eller lager passord, setter også flagget.
- Adminbordets egen `admin_brukere.ma_bytte_passord` står for seg selv, fordi
  adminbordet krever 12 tegn mot 8 i appene. Settes det felles passordet på en
  person som er admin i adminbordet, settes også det flagget.
