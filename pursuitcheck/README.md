# PursuitCheck

> Nu testăm ce vezi. Testăm cum te minte creierul.

CAPTCHA pentru 2080, cu două părți:

1. **Testul cu cercul** (orice dispozitiv): utilizatorul urmărește 12 secunde un cerc care se mișcă. Nu măsurăm cât de bine urmărește, ci cât de *uman* greșește. Elementul-cheie e o iluzie de mișcare indusă (Duncker / Roelofs): când fundalul alunecă, omul deviază sistematic în direcția opusă. Un AI care citește poziția reală nu deviază.
2. **Modulul telefon „Simon spune”** (doar pe telefon): două comenzi scurte, în ordine aleatoare.
   - *Ține-l nemișcat*: tremorul fiziologic de 8–12 Hz, măsurat cu giroscopul.
   - *Atinge cercul*: fiecare atingere reală produce un șoc mic în accelerometru. O atingere injectată din software nu produce.

Scorurile celor două părți se combină (ponderile sunt în `config.ts`). Dacă senzorii lipsesc sau permisiunea e refuzată, modulul telefon e marcat SĂRIT, nu BOT.

## Rulare

```bash
npm install
npm run dev        # http://localhost:5173 (și în rețeaua locală)
npm run dev:https  # la fel, dar pe HTTPS: necesar pentru senzorii telefonului
npm run build      # dist/ static, pentru GitHub Pages / Netlify
npm run eval       # evaluare offline a boților pe 40 de seed-uri (npm run eval -- 300)
```

**Pe telefon:** senzorii merg doar pe HTTPS. Rulează `npm run dev:https` și deschide pe telefon adresa `https://…` afișată la `Network:`. Certificatul e auto-semnat, așa că browserul afișează un avertisment: alege „Continuă” sau „Advanced → Proceed”. Pe iOS, permisiunea pentru senzori apare la apăsarea pe „Începe testul”. Pentru producție: GitHub Pages sau Netlify (HTTPS real).

## Moduri

| URL | Ce face |
|---|---|
| `/` | test normal |
| `?debug` | grafice, valori brute, ținta percepută (model) desenată punctat în timpul testului |
| `?collect` | după test: Copiază / Descarcă înregistrarea JSON, pentru calibrare |
| `?bot=perfect` / `delayed` / `humanlike` | simulare de boți pentru demo (se poate combina cu `&debug`) |
| `?bot=simhuman` | „om sintetic” cu un model de iluzie, folosit doar pentru verificarea pipeline-ului |
| `?bot=still` / `shaker` / `injectedTap` | boți pentru modulul telefon (senzori simulați, atingeri injectate). Merg și pe laptop |
| `?simon` | forțează modulul telefon și pe un dispozitiv care nu pare telefon |
| `?debug` pe telefon | buton „Calibrează senzorii”: telefonul pe masă 3 s, măsoară zgomotul senzorului (salvat doar local) |

## Structură

```
src/
  main.ts               flow: start → test → rezultat
  config.ts             TOATE pragurile, ponderile, duratele
  target/motion.ts      traiectoria din seed (sinusoide, segmente de viteză, salturi)
  target/illusion.ts    programarea segmentelor, fundalul care alunecă, modelul de percepție
  input/recorder.ts     Pointer Events + getCoalescedEvents
  input/motion.ts       devicemotion: permisiune iOS, buffer circular, Wake Lock, sursă simulată
  phone/commands/       comenzile „Simon spune” (start / stop / analyze): holdStill.ts, tapTarget.ts
  phone/simon.ts        secvența de comenzi (ordine din seed) și scorul modulului
  phone/calibration.ts  calibrarea zgomotului senzorilor (localStorage)
  analysis/             funcții pure: resample, fft, xcorr, features, score (cerc),
                        phoneTremor, phoneTap (telefon), combine (scor final)
  bots/bots.ts          boții pentru cerc
  bots/phoneBots.ts     senzori simulați: masă, shaker, mână (+ șocuri pentru omul sintetic)
  ui/                   canvas-ul de test, ecranele de start/rezultat, panoul de debug
scripts/eval.ts         evaluare offline
```

## Rezultatele actuale ale evaluării offline (300 de seed-uri, laptop + telefon)

| Sursă | HUMAN | UNSURE | BOT |
|---|---|---|---|
| `perfect` | 0% | 0% | 100% |
| `delayed` | 0% | 0% | 100% |
| `humanlike` (fără iluzie) | ~2% | ~97% | ~1% |
| `simhuman` (cu model de iluzie) | ~73% | ~27% | 0% |

**Atenție:** `simhuman` e un model, nu un om. Mărimea reală a efectului iluziei la oameni, pe ecran, nu e măsurată încă. Pragurile din `config.ts` trebuie calibrate pe date colectate cu `?collect`.

### Modulul telefon (evaluare offline, 100 de rulări cu senzori sintetici)

| Sursă | Ține-l nemișcat | Atinge cercul |
|---|---|---|
| `still` (pe masă) | BOT 100% | BOT 100% |
| `shaker` (10 Hz) | BOT 100% | BOT 100% |
| `injectedTap` (mână reală, atingeri fără șoc) | OM 100% | BOT 100% |
| om sintetic (mână + șocuri) | OM 100% | OM 100% |

**Atenție:** și aici datele sunt sintetice. Pe telefoane reale, pragurile depind de model (zgomotul senzorului, rata de 50–100 Hz, întârzierea dintre ecranul tactil și accelerometru). Testați pe 2–3 telefoane cu `?collect&debug` și folosiți butonul de calibrare.
