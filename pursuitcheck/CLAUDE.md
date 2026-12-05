# CLAUDE.md — PursuitCheck (nume de lucru)

## Contextul proiectului

Proiect de hackathon. Tema: **suntem în anul 2080, AI-ul a devenit mai bun decât oamenii la orice test cognitiv, iar CAPTCHA-urile clasice nu mai funcționează.** Trebuie să construim un nou tip de CAPTCHA, pe care un AI să nu-l poată trece.

Ideea noastră: **nu testăm ce știi sau ce poți gândi, ci cum se mișcă un corp uman și cum îl păcălește propriul creier.**

Utilizatorul urmărește cu cursorul (pe laptop) sau cu degetul (pe telefon) un cerc care se mișcă pe ecran în toate direcțiile, cu viteze diferite. Sistemul nu măsoară *cât de bine* urmărești cercul, ci *cât de uman greșești*. Cine e perfect pică testul.

Tagline pentru pitch: **„Nu testăm ce vezi. Testăm cum te minte creierul.”**

## Principii (de respectat în tot codul)

1. **Merge pe orice dispozitiv:** laptop cu mouse sau touchpad, telefon, tabletă. Fără cameră, fără microfon, fără hardware extra.
2. **Totul se procesează local,** în browser. Nu trimitem traiectorii brute nicăieri. Rezultatul final e doar un scor sau un verdict.
3. **Scorul măsoară cât de uman e comportamentul, nu precizia.** Un om cu tremur (vârstnic, Parkinson) trebuie să treacă. Nu penalizăm performanța slabă, penalizăm comportamentul nenatural.
4. **Suntem onești despre limite:** un test 100% software produce un scor de probabilitate, nu o dovadă absolută. Iluzia optică e ce îl face greu de păcălit (vezi mai jos).

## Mecanica testului

### 1. Mișcarea cercului
- Durata totală: ~12 secunde.
- Cercul are raza de ~6% din latura mică a ecranului.
- Traiectoria pe fiecare axă e o sumă de 3–4 sinusoide cu frecvențe aleatoare, care nu sunt multipli una alteia (~0.1–0.8 Hz), cu faze aleatoare. Rezultatul e o mișcare lină, dar imposibil de anticipat.
- Viteza variază pe segmente: lent, mediu, rapid.
- Fiecare test e generat dintr-un seed aleator nou. Nu există două teste identice.

### 2. Salturi bruște (double-step)
- 2–3 momente aleatoare în care cercul se teleportează la o distanță mică sau medie.
- Măsurăm timpul de reacție și forma corecției. Omul are o latență de ~150–300 ms și un profil de corecție caracteristic.

### 3. Iluzia optică (elementul-cheie)
- În anumite segmente, **fundalul** (dungi sau un pattern de puncte) alunecă într-o direcție.
- Iluzia de mișcare indusă (efectul Duncker / Roelofs): creierul uman percepe cercul ca deplasându-se ușor în direcția **opusă** fundalului, iar mâna urmărește poziția *percepută*.
- Omul are o eroare sistematică în direcția prezisă de iluzie. Un AI care citește pixelii sau DOM-ul urmărește poziția reală și **nu** are această eroare.
- Direcția, viteza și momentul iluziei sunt aleatoare la fiecare test. Avem și segmente de control, fără iluzie, cu care comparăm.

## Ce măsurăm (features)

Toate valorile numerice de mai jos sunt **estimări inițiale**. Se calibrează pe date reale colectate în modul de colectare (vezi mai jos).

| Feature | Ce înseamnă | Om (estimare) | Bot tipic |
|---|---|---|---|
| `lag` | întârzierea cursorului față de țintă (cross-correlation pe viteze) | ~100–300 ms, variabilă | ~0 ms sau perfect constantă |
| `jumpReaction` | timpul până la începutul corecției după un salt | ~150–300 ms | instant sau fix |
| `submovements` | vârfuri în profilul de viteză (corecții), pe secundă | câteva/s, neregulate | foarte puține sau perfect periodice |
| `velocityProfile` | forma accelerare–frânare a fiecărei corecții | în formă de clopot | liniară sau în treaptă |
| `tremorPower` | puterea în banda 8–12 Hz a erorii (mai ales la touch) | prezentă | absentă sau zgomot alb |
| `illusionBias` | eroarea medie proiectată pe direcția opusă fundalului, iluzie vs control | pozitivă, semnificativă | ~0 |
| `variability` | cât de diferite sunt răspunsurile la evenimente similare | mare | mică |
| `rmsError` | eroarea medie | doar ca sanity check, **nu** penalizăm valori mari | foarte mică |

### Scor
- Fiecare feature se transformă într-un scor 0–1 de tipul „cât de compatibil e cu un om”.
- Scorul final e o combinație ponderată. `illusionBias` are cea mai mare pondere.
- Verdicte: `HUMAN`, `UNSURE` (se repetă testul sau se trece la un nivel superior: telefon, token) și `BOT`.
- Ponderile și pragurile stau într-un singur fișier de config, ca să le putem ajusta repede.

## Modulul telefon: „Simon spune”

Pe telefon, pe lângă cerc, utilizatorul primește o secvență scurtă de comenzi, în format „Simon spune”. Comenzile sunt doar „scena”. Dovada vine din ce măsoară senzorii **în timpul lor**: semnale involuntare și coerența dintre senzori.

Deocamdată implementăm două comenzi. Le facem ca module separate, cu o interfață comună (`start()`, `stop()`, `analyze() → { score, verdict, features }`), ca să putem adăuga ușor altele mai târziu.

Ordinea și pozițiile se aleg aleator din seed-ul testului. Pe laptop, modulul nu rulează: rămâne doar testul cu cercul.

### Comanda 1: „Ține-l nemișcat” (tremor)

**Ce vede utilizatorul:** „Simon spune: ține telefonul nemișcat”, cu o bară de progres de ~3 secunde.

**Ce măsurăm:** tremorul fiziologic al mâinii, de ~8–12 Hz. E involuntar, nu poate fi oprit, și e prezent la orice om.

**Date:** `devicemotion`, adică `rotationRate` (giroscop, principal) și `accelerationIncludingGravity` (accelerometru, secundar). Rata de eșantionare e de obicei ~60 Hz, suficient pentru frecvențe de până la 30 Hz.

**Procesare:**
1. Resampling uniform la rata măsurată (din `event.interval` sau din timestamp-uri).
2. Eliminăm trendul și componenta lentă: high-pass ~2 Hz.
3. Fereastră Hann, apoi FFT pe fiecare axă. Sumăm spectrele axelor.

**Features:**

| Feature | Calcul |
|---|---|
| `microMotion` | energia în 2–20 Hz (sau până la Nyquist) |
| `tremorRatio` | energia în 8–12 Hz / energia în 2–20 Hz |
| `spectralEntropy` | entropia spectrului în 3–20 Hz, normalizată 0–1 |
| `voluntaryMotion` | energia în 0.5–3 Hz |
| `peakFreq` | frecvența vârfului dominant |

**Verdict:**

| Situație | Cum o recunoaștem | Rezultat |
|---|---|---|
| Om | `microMotion` peste pragul de zgomot al senzorului, energie în banda 6–14 Hz, entropie moderată | ✅ HUMAN |
| Telefon pe masă sau suport fix | `microMotion` la nivelul zgomotului senzorului, spectru plat | ❌ nu e în mână |
| Vibrație mecanică (motor, shaker) | vârf foarte îngust, entropie foarte mică | ❌ BOT |
| Utilizatorul se mișcă prea mult | `voluntaryMotion` foarte mare | 🔁 „Ține-l mai nemișcat” și se repetă |

**Note:**
- Nu penalizăm un tremur puternic (vârstnici, Parkinson), pentru că e tot uman.
- Pragurile depind de telefon. În modul debug există un buton „Calibrează”: pui telefonul pe masă 3 s și se măsoară pragul de zgomot al senzorului. Toate pragurile stau în `config.ts`.

### Comanda 2: „Atinge cercul” (coerență atingere + accelerometru)

**Ce vede utilizatorul:** „Simon spune: atinge cercul”. Un cerc apare într-o poziție aleatoare, după o pauză aleatoare (~0.5–2 s). Se repetă de 3 ori.

**Ce măsurăm:** o atingere reală a ecranului produce simultan:
1. evenimentul de touch;
2. un mic șoc fizic în accelerometru, la câteva milisecunde după;
3. o ușoară înclinare a telefonului, vizibilă în giroscop.

O atingere injectată din software are evenimentul de touch, dar **nu are șocul fizic**.

**Date:**
- `pointerdown` / `pointermove` / `pointerup`, cu `pointerType` (trebuie să fie `touch`), `width`/`height` (suprafața de contact), `pressure` și poziție;
- `devicemotion`, continuu, într-un buffer circular.

Folosim `event.timeStamp` la ambele tipuri de evenimente. Sunt pe același ceas (`performance`), deci se pot compara direct.

**Procesare pentru fiecare atingere:**
1. Luăm fereastra de accelerometru [−150 ms, +250 ms] în jurul lui `pointerdown`.
2. Aplicăm high-pass pe magnitudinea accelerației și calculăm abaterea standard în fereastra dinaintea atingerii (baseline).
3. Căutăm un vârf de șoc peste `k × baseline` (k în config, inițial ~3) în intervalul [0, +100 ms] după atingere.
4. Verificăm și giroscopul: o micro-rotație în aceeași fereastră.
5. Dacă browserul raportează `width`/`height`, verificăm că suprafața de contact variază în timpul apăsării. Un deget real se turtește, apoi se ridică.

**Features:**

| Feature | Ce înseamnă |
|---|---|
| `joltDetected` | există șoc în fereastra așteptată |
| `joltLatency` | timpul de la touch la vârful șocului |
| `joltLatencyConsistency` | latența e plauzibilă, dar nu perfect identică la fiecare atingere |
| `gyroTilt` | există micro-rotație la atingere |
| `contactAreaDynamics` | suprafața de contact se schimbă în timpul apăsării (dacă e disponibilă) |
| `reactionTime` | timpul de la apariția cercului la atingere: doar informativ, **nu penalizăm** viteza |

**Verdict:**
- ✅ **HUMAN:** cel puțin 2 din 3 atingeri au șoc coerent.
- ❌ **BOT:** atingeri fără niciun șoc, sau `pointerType` diferit de `touch`.
- 🔁 **UNSURE:** semnal slab, de exemplu telefonul e pe o suprafață moale. Se cere repetarea.

**Note:**
- La ~60 Hz, un eșantion vine la ~16 ms, deci șocul poate fi prins în doar 1–2 eșantioane. Pragurile se calibrează pe date reale.
- Funcționează și cu telefonul ținut în mână, și pe masă. Pe masă, șocul e de obicei mai clar.

### Scorul modulului
- Fiecare comandă dă un scor 0–1.
- Scorul modulului telefon se combină cu scorul testului cu cercul. Ponderile stau în `config.ts`.
- Dacă o comandă nu poate rula (senzori indisponibili, permisiune refuzată), o marcăm `SKIPPED`, nu `BOT`.

### Cerințe pentru senzori (din browser)
- **HTTPS obligatoriu,** iar pagina trebuie deschisă direct, nu într-un iframe.
- **Pe iOS,** permisiunea se cere din handler-ul unui click:
  ```js
  if (typeof DeviceMotionEvent?.requestPermission === 'function') {
    await DeviceMotionEvent.requestPermission();
  }
  ```
- **Wake Lock API,** ca ecranul să nu se stingă în timpul testului.
- **Detectarea lipsei de date:** dacă nu vine niciun eveniment `devicemotion` în ~1 s, afișăm un mesaj clar și dăm `SKIPPED`.

### Comenzi viitoare (NU le implementăm acum)
Le notăm doar ca design-ul să rămână extensibil:
- „Simon NU spune” (măsurăm începutul de mișcare inhibat);
- conflict vizual text / săgeată (efectul Stroop, comparat cu propriul timp de reacție);
- ridicarea telefonului de pe masă;
- mersul;
- rotirea (coerență busolă + giroscop);
- pulsul din deget pe cameră, cu respirație ghidată.

## Stack tehnic

- **Vanilla JS sau TypeScript + Vite,** fără framework. Desenăm totul pe un `<canvas>`.
- **Input:**
  - Pointer Events (`pointermove`), cu `getCoalescedEvents()` pentru o rată de eșantionare mai mare;
  - `touch-action: none` pe canvas;
  - `setPointerCapture`.
- **Logging:** la fiecare eveniment salvăm `{t, x, y}` pentru cursor și `{t, x, y}` pentru țintă, folosind `performance.now()`. Facem resampling uniform înainte de analiză.
- **Analiză:** module pure (fără DOM), testabile separat. Includem FFT simplu (radix-2), cross-correlation și detecția vârfurilor de viteză.
- **Senzori pe telefon:** `DeviceMotionEvent` pentru modulul „Simon spune” (vezi cerințele din secțiunea lui).
- **Hosting:** GitHub Pages sau Netlify (HTTPS).

## Structura propusă

```
/src
  main.ts              # flow-ul aplicației: start → test → rezultat
  target/motion.ts     # generarea traiectoriei (sinusoide, segmente de viteză, salturi), din seed
  target/illusion.ts   # fundalul în mișcare și programarea segmentelor de iluzie
  input/recorder.ts    # înregistrarea pointer-ului
  input/motion.ts      # devicemotion: permisiune, buffer circular, detectare lipsă date
  phone/commands/      # comenzile „Simon spune”, fiecare cu start/stop/analyze
    holdStill.ts       # „Ține-l nemișcat” — tremor
    tapTarget.ts       # „Atinge cercul” — coerență atingere + șoc
  phone/simon.ts       # secvența de comenzi (ordine aleatoare din seed) și scorul modulului
  analysis/            # resample, fft, xcorr, features, score — funcții pure
  config.ts            # praguri, ponderi, durate
  ui/                  # ecran de start, ecran de test, ecran de rezultat, panou debug
  bots/                # simulatoare de boți pentru demo
/data                  # înregistrări JSON colectate pentru calibrare (fără date personale)
```

## Moduri ale aplicației

1. **Test normal:** utilizatorul face testul și primește verdictul.
2. **Debug** (`?debug`): grafic live cu eroarea, spectrul, valorile feature-urilor și scorul fiecăruia, plus ținta reală vs cea percepută.
3. **Colectare date** (`?collect`): după test, exportă înregistrarea ca JSON (buton Copy), ca să calibrăm pragurile pe oameni reali de la hackathon.
4. **Simulare boți** (`?bot=...`), pentru demo pe scenă. Arată că sistemul respinge:
   - `perfect`: urmărește ținta exact;
   - `delayed`: urmărește cu o întârziere fixă și zgomot gaussian;
   - `humanlike`: întârziere variabilă, corecții și tremur sintetic, **dar fără iluzie**. Trebuie să pice din cauza `illusionBias`. Acesta e momentul „wow” din demo.
   - `still`: pentru „Ține-l nemișcat”, date de senzor ca de telefon pus pe masă. Trebuie să pice.
   - `shaker`: pentru „Ține-l nemișcat”, o sinusoidă pură de 10 Hz plus zgomot. Trebuie să pice, din cauza entropiei mici.
   - `injectedTap`: pentru „Atinge cercul”, atingeri fără șoc în accelerometru. Trebuie să pice.

   Simulatorii pentru telefon permit și testarea pe laptop, fără senzori reali.

## Arhitectura mai largă (pentru pitch, nu neapărat pentru demo)

PursuitCheck e **nivelul universal** dintr-un protocol cu mai multe niveluri de încredere:

| Nivel | Dispozitiv | Ce dovedește |
|---|---|---|
| Vouch (înrolare o singură dată, întâlnire fizică + NFC) | telefon | om real, unic |
| Tremor (accelerometru) / Living Key NFC / cameră | telefon / token | om viu, acum |
| Telefon prin QR + Bluetooth | laptop + telefon | om viu, lângă acest calculator |
| **PursuitCheck** | **orice** | **comportament uman + percepție umană** |

Dacă PursuitCheck dă `UNSURE`, utilizatorul e trimis spre un nivel superior.

## Limitări (de spus deschis juriului)

- Un AI care modelează sistemul vizual uman ar putea, teoretic, imita și iluzia. Apărarea: iluziile sunt aleatoare, au parametri variabili, iar intensitatea efectului diferă de la om la om. Testul poate deveni și o familie de iluzii, nu una singură.
- Pe touchpad, sistemul de operare netezește mișcarea și poate ascunde tremurul. Ne bazăm mai mult pe `illusionBias`, `lag` și `jumpReaction`.
- Pragurile trebuie calibrate pe date reale. Valorile de mai sus sunt doar puncte de plecare.

## Convenții de cod

- Comentariile și textele din UI sunt în română. Identificatorii din cod sunt în engleză.
- Funcțiile din `analysis/` sunt pure și deterministe, pentru că primesc seed-ul și datele ca parametri.
- Valorile numerice nu se scriu direct în cod, ci în `config.ts`.
- Prioritate: un demo care merge sigur pe scenă, pe telefon și pe laptop, înaintea feature-urilor în plus.
