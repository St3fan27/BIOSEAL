# De adăugat: verificare prin iris / ochi

> Idee de test fizic pentru Consciousness CAPTCHA, în aceeași linie cu aburirea camerei:
> dovedim că în fața camerei e un **ochi viu**, nu o poză, un ecran sau un deepfake.
> Reutilizează camera pe care o folosim deja la testul aburirii (webcam laptop / cameră frontală telefon).

---

## Ideea pe scurt

Trei niveluri, de la ușor și defensibil, la ambițios și sensibil:

| Nivel | Ce dovedește | Fezabil în browser? | Confidențialitate |
|---|---|---|---|
| **A. Reflexul pupilar la lumină (PLR)** | Ochi **viu**, în timp real | Da | Mare (nu salvăm identitatea) |
| **B. Liveness de iris/ochi** (clipit, mișcare, textură) | Ochi real, nu poză/ecran | Da | Mare |
| **C. Recunoașterea irisului** (identitate / persoană unică) | **Cine** este | Greu, hardware dedicat | Foarte sensibil (GDPR) |

**Recomandarea mea pentru hackathon: A + B.** Sunt realizabile în Vanilla JS, se leagă de povestea „corp viu”, reutilizează camera și **nu** colectează date biometrice de identitate. Nivelul C îl prezentăm ca viziune de viitor, nu îl construim.

---

## A. Reflexul pupilar la lumină (PLR) — testul principal

**Cum funcționează:** ecranul se aprinde brusc (alb/luminos) sau se stinge la un moment **aleatoriu** derivat din `nonce`. O pupilă vie se **contractă** în ~0,2–0,5 s la lumină și se **dilată** la întuneric. Camera urmărește diametrul pupilei (zona întunecată din centrul ochiului) și verifică reacția: direcția corectă, latența umană (nu instant, nu absentă), revenirea treptată.

**Ce dovedește:** un **ochi viu**, în timp real. O fotografie, un ecran redat în fața camerei sau multe deepfake-uri **nu** au pupilă care reacționează corect la flash-ul nostru imprevizibil.

**Suport tehnic (browser):**
- `getUserMedia` pentru cameră (deja folosit la aburire), analiză pe `<canvas>` cadru cu cadru, ~30 FPS.
- Flash prin schimbarea fundalului paginii (overlay alb/negru la fullscreen) — fără permisiuni noi.
- Detecția pupilei: pe telefon putem folosi camera frontală + lumina ecranului; pe laptop, webcam + flash de ecran.
- Opțional, mai robust: **FaceDetector API** (experimental) sau o bibliotecă ușoară de reperaj (MediaPipe FaceMesh) pentru a localiza ochiul; fără ea, mergem pe detecția celui mai întunecat disc din regiunea ochiului.

**Pro:**
- Greu de falsificat în timp real (flash imprevizibil + răspuns fiziologic).
- Reutilizează camera și arhitectura testului aburirii (captură + curbă + analiză).
- Nu reține identitatea: măsurăm doar *mărimea* pupilei în timp, nu *cine* e.
- Vizual spectaculos la demo (graficul diametrului pupilei care scade la flash).

**Contra / limitări:**
- Lumina ambientală puternică reduce amplitudinea reacției (pupila e deja mică).
- Ochelarii cu reflexii, lentilele de contact colorate, camerele slabe → zgomot.
- Localizarea pupilei e mai grea decât claritatea globală a imaginii (ca la aburire).

**Cum poate fi ocolit (și cât costă):**
- **Deepfake în timp real cu PLR simulat** — scump și greu de sincronizat cu flash-ul nostru aleatoriu; crește mult costul atacului.
- **Video preînregistrat** — pică, pentru că nu știe momentul flash-ului.
- **Om plătit real** — trece (limita fundamentală a oricărui test fizic; acoperită parțial de reputație + comparație personală).

**Confidențialitate:** procesăm doar seria temporală a diametrului pupilar, local sau pe serverul nostru de scorare; **nu** stocăm imaginea ochiului, **nu** facem identificare. De spus explicit în UI și în pitch.

**Accesibilitate:** nu se aplică persoanelor nevăzătoare sau cu anumite afecțiuni oculare (pupilă areactivă, nistagmus). **Obligatoriu** o cale alternativă (aburirea, alt test).

**Efort de implementat (estimat):** ~1–2 zile. Fișiere: un modul nou `iris`/`pupil` în registrul `CC.TESTS` (`shared.js`), captură similară cu `runBreathCapture`, analiză pe server (la separarea backend), ecran în `index.html` + `phone.html`, intrare în panoul de admin (apare automat din registru).

---

## B. Liveness de iris/ochi — strat de sprijin

**Cum funcționează:** verificări pasive în timpul testului:
- **Clipit** la o comandă aleatorie („clipește acum”) — detectat prin închiderea/deschiderea fantei ochiului.
- **Micro-mișcări sacadate** ale ochiului (un ochi viu nu stă perfect nemișcat).
- **Reflexia ecranului pe cornee** (glint): dacă afișăm un flash colorat aleatoriu, culoarea lui trebuie să apară reflectată în ochi.
- **Textura irisului** prezentă și stabilă (nu o suprafață plată de ecran).

**Ce dovedește:** un ochi tridimensional, real, nu o poză plată sau un ecran în fața camerei.

**Suport tehnic:** același `getUserMedia` + canvas; reflexia de culoare e ieftin de verificat (căutăm nuanța flash-ului în regiunea ochiului), ca la verificarea de condens.

**Cum poate fi ocolit:** ecran de înaltă rezoluție cu video 3D-ish, deepfake avansat. Combinat cu PLR (nivelul A), costul crește semnificativ.

**Confidențialitate / accesibilitate:** la fel ca nivelul A — fără stocare de identitate, cu alternativă obligatorie.

---

## C. Recunoașterea irisului (identitate) — doar ca viziune

**Ce ar aduce:** singura variantă care dovedește **persoană unică** („un om = un cont”), ceea ce rezolvă problema pe care o recunoaștem ca nerezolvată (proof of personhood).

**De ce NU la hackathon:**
- Recunoașterea reală de iris cere **cameră cu infraroșu** și hardware dedicat; camerele web obișnuite nu sunt suficiente.
- Este **dată biometrică de identitate** — categorie specială GDPR (art. 9): consimțământ explicit, stocare criptată, DPIA, risc legal mare.
- Un șablon de iris furat nu se poate „schimba” ca o parolă.

**Alternativa corectă pentru „persoană unică”:** dovada zero-knowledge din pașaport / cartea de identitate electronică (vezi `de_adaugat` / cercetarea NFC), care dă un *nullifier* fără a dezvălui identitatea. Mai sigur juridic decât irisul.

---

## Cum se leagă de arhitectura actuală

- **Registru modular:** adăugăm `{ id: 'iris', name: 'Reflex pupilar (ochi viu)', short: 'Iris / pupilă', duration: '~10 s', active: false, ready: false, where: 'laptop + telefon' }` în `CC.TESTS` (`shared.js`). Apare automat în panoul de admin ca „În lucru”, până primește `ready: true`.
- **Captură:** un `runPupilCapture` pe modelul lui `runBreathCapture` — aceleași faze (calibrare → flash la `nonce` → măsurare → revenire), același grafic live.
- **Scorare pe server** (la separarea backend): trimitem seria diametrului pupilar, serverul întoarce verdictul semnat. Logica rămâne ascunsă.
- **Cod semnat de 12 caractere:** reutilizăm formatul existent (scor + funcții + dispozitiv + telemetrie + HMAC).
- **Comparație personală:** amplitudinea și latența PLR pot intra, în timp, în profilul contului (cu normalizare după lumina ambientală).

---

## Punctaj (grila proiectului, 1–5; 5 = cel mai bun)

| Criteriu | Nivel A (PLR) | Nivel B (liveness) |
|---|---|---|
| Anti-AI | 4 | 3 |
| UX (frecare mică) | 3 | 4 |
| Fezabilitate web | 3 | 4 |
| Confidențialitate | 4 | 4 |
| Accesibilitate | 2 | 3 |
| Efort hackathon (mic = 5) | 2 | 3 |
| **Total /30** | **18** | **21** |

**Recomandare:** construim **A + B împreună** ca un singur test „Ochi viu” (~10 s), reutilizând camera. Nivelul C rămâne slide de viitor; pentru „persoană unică” mergem pe pașaport ZK, nu pe iris.

---

## De spus onest la Q&A

- **Nu facem recunoaștere biometrică de identitate** — doar dovadă de „ochi viu”. Nu stocăm imaginea ochiului.
- **Un om plătit real trece testul** — ca orice test fizic; de aceea îl combinăm cu reputația și comparația personală.
- **Depinde de lumină și de cameră** — pragurile trebuie calibrate pe dispozitive reale înainte de demo.
