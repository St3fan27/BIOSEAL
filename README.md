# DB-Hackathon: Consciousness CAPTCHA

> CAPTCHA-urile clasice testau dacă **vezi** ca un om. AI-ul le rezolvă azi mai bine decât noi.
> Noi testăm dacă **decizi și exiști** ca un om și dacă ești **același om** care folosește de obicei contul.

## Pe scurt

### Cum se verifică

| # | Verificare | Întrebarea la care răspunde | Ce semnale folosește |
|---|---|---|---|
| 1 | **Prezență** | Se mișcă și tastează ca un om? | Ritmul neregulat al tastării, curbura și accelerațiile mouse-ului, textul lipit |
| 2 | **Valori** | Decide ca un om sau ca un model aliniat? | Micro-dileme morale: ezitare mai mare la cele grele, poziții clare (nu „50/50”), consecvență imperfectă la o întrebare reformulată |
| 3 | **Corp** | Există un corp fizic în spatele ecranului? | Telefonul legat: tremurul fiziologic al mâinii, reacții umane la 3 comenzi aleatorii, giroscop consecvent cu orientarea. Fără telefon: tremurul mâinii într-un labirint |
| 4 | **Reputație** | Contul s-a comportat uman în timp? | Istoricul testelor. Testul se scurtează de la complet la un singur click; protecții anti-farmare |
| 5 | **Integritate** | E același om care folosește de obicei contul? | Amprenta comportamentală din ultimele 8 sesiuni (scor z pe 11 metrici). La abateri, teste suplimentare și cererea telefonului legat |

Fiecare sesiune primește un scor (≥ 65 **om**, 40–64 **incert**, < 40 **bot**). Fiecare semnal e explicat, deci verdictul nu e o cutie neagră.

### De ce funcționează combinate

- **Fiecare strat țintește altă slăbiciune a AI-ului.** Un LLM imită bine textul, dar are un profil moral previzibil (stratul 2). Un script imită clicuri, dar nu are mână care tremură (straturile 1 și 3). Un AI nu are corp deloc, iar telefonul cere fizică reală, nu doar date plauzibile (stratul 3).
- **Atacatorul trebuie să le păcălească pe toate deodată și consecvent în timp.** Un singur strat poate fi imitat, dar toate împreună, sesiune după sesiune, la fel ca proprietarul contului, costă mult mai mult.
- **Timpul e un strat în sine.** Reputația se câștigă încet (spațiere, plafon zilnic, randament descrescător) și se pierde repede (−25 la un verdict „bot”). Farmarea nu e profitabilă: în simulare, un bot rămâne la 0, un cont vândut unui bot ajunge la 0 în 3 teste, iar un cont preluat de alt om scade la 0 în câteva zile.
- **Imprevizibilul blochează scripturile.** Comenzile de pe telefon, verificările aleatorii și testele extinse la scoruri incerte nu pot fi pregătite dinainte.
- **Fricțiunea scade pentru oamenii reali.** Un om obișnuit ajunge la un singur click, iar efortul se concentrează pe conturile noi sau suspecte.

### Limitări

- **Pragurile sunt euristice.** Sunt calibrate pe date sintetice, nu pe oameni reali. Rezultatele din simulare (de exemplu 100% detectare la preluarea contului) sunt optimiste.
- **Orice test comportamental poate fi imitat** de un atacator suficient de motivat, cu modele antrenate pe date umane sau cu oameni plătiți să rezolve testul (inclusiv să țină telefonul).
- **Telefonul dovedește un corp, nu intenția lui.** Secretul ajunge pe telefon printr-un cod QR (poate fi fotografiat). În producție ar trebui passkey / WebAuthn cu atestare hardware.
- **Totul e local.** Profilul stă în `localStorage`, fără server, deci poate fi șters, copiat sau resetat. În producție e nevoie de un backend și de proof of personhood.
- **Confidențialitate.** Amprenta comportamentală și datele senzorilor sunt date biometrice. Cer consimțământ explicit, stocare criptată și GDPR.
- **Accesibilitate și variație legitimă.** Persoanele cu dizabilități, dispozitivele diferite sau oboseala pot produce alarme false. E nevoie de căi alternative de verificare.
- **Senzorii merg doar prin HTTPS** și diferă între telefoane (iOS și Android, unități de măsură, giroscop lipsă).


### Cercetare: alte teste fizice cu telefonul / NFC

Cinci rapoarte independente (senzori, cameră/puls, NFC, atestare/passkeys, proximitate/audio) și sinteza lor sunt în [`research/`](research/00-sinteza.md). Concluzia pe scurt:
- **cel mai mare câștig** vine din a lega telefonul de **calculatorul sesiunii**: comenzile afișate pe laptop, ritmul de atingeri sincronizat, consecvența fizică;
- urmează **înlocuirea secretului din QR cu un passkey**, pentru că azi scorul poate fi falsificat de cine are secretul.

---

Prototip de sistem anti-AI care combină trei idei:

1. **Alinierea valorilor.** Modelele aliniate au un profil moral previzibil: echilibrat, prudent, consecvent. Oamenii sunt rapizi, inconsecvenți, ezită la dilemele grele și iau poziții clare.
2. **Conștiința / prezența.** Conștiința nu se poate testa direct, dar se pot testa lucrurile care o însoțesc la oameni: un corp, timp real, micro-tremurul mâinii.
3. **Reputația și integritatea.** Un cont pseudonim câștigă reputație în timp, iar testul devine tot mai scurt. Fiecare sesiune e comparată cu istoricul contului, ca să fie prinse conturile preluate, vândute sau partajate.
4. **Un corp real, prin telefon.** Contul se leagă de un telefon. Un AI poate imita mouse-ul și tastatura, dar nu poate ține un telefon în mână: senzorii simt tremurul fiziologic, reacțiile la comenzi aleatorii și fizica mișcării.

## Rulare

Nu există dependențe și nu e nevoie de build:

```bash
# varianta 1: deschide direct fișierul
start anti-ai-captcha/index.html        # Windows

# varianta 2: server local
npx serve anti-ai-captcha
```

Senzorii telefonului (`DeviceMotion` / `DeviceOrientation`) merg doar prin **HTTPS**. Ca telefonul să poată scana codul QR, aplicația trebuie publicată (de exemplu pe Vercel). Dacă pagina de pe calculator e deschisă local (`file://`), URL-ul public se setează în ecranul „Leagă un telefon”. Fără telefon, butoanele de simulare parcurg tot fluxul, inclusiv semnătura criptografică.

## Cum funcționează

### Cele 3 straturi ale testului

| Strat | Ce face utilizatorul | Ce măsurăm | Pondere |
|---|---|---|---|
| **01 · Prezență** | Tastează o frază; restul e pasiv | Variația vitezei și curbura mouse-ului, ritmul tastării, textul lipit | 30% |
| **02 · Valori** | Răspunde la 4 micro-dileme pe un slider | Polarizarea, ezitarea (dileme grele față de ușoare), consecvența pe o întrebare reformulată cu scala inversată, ajustările slider-ului | 35% |
| **03 · Corp** | Duce o bilă printr-un labirint (mouse, deget sau înclinare) | Micro-tremurul, variația vitezei, micro-corecțiile, durata | 35% |

Scorul final dă trei verdicte: **Om** (≥ 65), **Incert** (40–64, care cere semnale suplimentare) sau **Bot probabil** (< 40). Fiecare semnal vine cu o explicație, ca verdictul să fie transparent.

### Reputație și test adaptiv

| Nivel | Reputație | Ce test primești |
|---|---|---|
| Nou | 0–29 | Complet: tastare, 4 dileme, labirint |
| Cunoscut | 30–59 | Tastare și 3 dileme |
| De încredere | 60–84 | Doar tastare |
| Verificat | 85+ | Un click pe „Sunt om” |

- Un rezultat **la limită** declanșează automat pașii lipsă.
- Există **verificări aleatorii**: 10–20% din testele conturilor de încredere sunt complete.

**Protecții împotriva farmării reputației:**
- randament descrescător: câștigul scade pe măsură ce reputația crește;
- spațiere: un test la mai puțin de o oră după ultimul aduce 15% din câștig, unul sub 24 de ore 50%;
- plafon zilnic de +15;
- penalizare asimetrică: un verdict „bot” costă −25;
- erodare după 7 zile de inactivitate.

### Integritatea contului

- După 3 sesiuni reușite, contul are o **amprentă comportamentală** formată din 11 metrici: tastare, mișcare, timp de gândire, opiniile la fiecare dilemă, tremur.
- Fiecare sesiune nouă e comparată cu ultimele 8, prin scorul z al fiecărei metrici.
- Dacă sesiunea e suspectă (≥ 2 semnale peste 3σ sau o abatere medie peste 2σ), urmează **teste de integritate**: testul complet plus o frază nouă de tastat.
- Dacă abaterea se confirmă, verdictul e **„Om, dar alt om?”**. Contul pierde 10 puncte, intră 3 sesiuni în observație, iar sesiunea nu intră în profil.

### Telefon legat: dovada unui corp

**Legarea (o singură dată):**
1. Pe calculator, în profil, apasă **„Leagă un telefon”**. Apare un cod QR cu `phone.html#pair=<cont>.<secret>.<nonce>`. Fragmentul `#` nu ajunge niciodată la server.
2. Telefonul scanează codul, salvează secretul și face primul test de senzori.
3. Telefonul afișează un cod de 8 caractere (`XXXX-XXXX`), care se introduce pe calculator. Legarea reușește doar dacă semnătura e validă și senzorii arată o mână reală (scor ≥ 50).

**La fiecare test,** pasul „Corp” se face cu telefonul în loc de labirint:
1. Calculatorul afișează un cod QR cu un **nonce nou** (un număr de unică folosință).
2. Pe telefon, utilizatorul **ține telefonul nemișcat 4 secunde** (tremur), apoi execută **3 comenzi aleatorii**: înclină stânga/dreapta, ridică vertical, culcă orizontal.
3. Telefonul analizează local datele și trimite doar **scorul, semnat**: `cod = scor (7 biți) + HMAC-SHA256(secret, nonce|scor)` trunchiat la 33 de biți, scris în base32 Crockford.
4. Calculatorul verifică semnătura. Un cod nu poate fi falsificat fără secret și nu poate fi refolosit, pentru că nonce-ul se schimbă.

| Semnal pe telefon | Ce prinde |
|---|---|
| Tremur fiziologic (RMS după filtru trece-sus) | Telefon pe masă (~0) sau emulator (exact 0) |
| Frecvența tremurului (vârf în 3–14 Hz) | Spectru atipic pentru o mână |
| Timp de reacție la comenzi | Reacții instantanee (< 120 ms), imposibile pentru un om |
| Comenzi aleatorii executate | Scripturi care nu pot ști ce urmează |
| Consecvență giroscop ↔ orientare | Orientare schimbată fără rotație fizică, tipic pentru emulatoare și date falsificate |

**Efecte asupra contului:**
- reputația crește ×1,2 cu un corp verificat;
- la o schimbare suspectă de comportament, testul de integritate cere și telefonul. Dacă posesia lui e dovedită (cu senzori umani), contează ca **reautentificare**.

**În simulare:** telefon real 93–100/100; emulator ≤ 21/100. Din 20.000 de coduri aleatorii, 0 au fost acceptate.

### Rezultate în simulare (date sintetice)

| Scenariu | Rezultat |
|---|---|
| Bot naiv | scor 15/100, verdict „bot” |
| Om sintetic | scor 74–85/100, verdict „om” |
| Alarme false la integritate (același om) | 0,1% |
| Detectarea unui cont preluat de alt om | 100%* |
| Reputație după 20 de zile: om / om grăbit / cont preluat / cont vândut unui bot / bot | 82 / 15 / 0 / 0 / 0 |

\*Cele două persoane simulate sunt foarte diferite. Pe oameni reali, rata va fi mai mică.

## Butoane de demo

- **Simulează un bot naiv:** generează date de tip script (linii drepte, ritm constant, răspunsuri pe la 50%).
- **Poate cineva să-și crească reputația pe nedrept?:** grafic cu 5 conturi simulate pe 20 de teste.
- **Avansează timpul cu o zi:** arată urcarea de nivel fără să aștepți.
- **Preia contul altcuiva:** încarcă un cont cu istoricul altei persoane. Faceți un test și sistemul ar trebui să ceară verificare de integritate.
- **Simulează un telefon / telefon real / emulator:** generează date de senzori sintetice și un cod semnat real, ca fluxul cu telefon să poată fi arătat și fără hosting.

## Structura

```
anti-ai-captcha/
├── index.html         # calculator: profil, tastare, dileme, labirint/telefon, verdict, simulare
├── app.js             # straturi, scoruri, reputație, integritate, legarea telefonului
├── phone.html         # pagina de telefon: tremur + comenzi aleatorii → cod semnat
├── phone.js
├── shared.js          # comun: HMAC/coduri, analiza senzorilor, date sintetice
├── style.css          # temă luminoasă/întunecată, responsive
└── vendor/qrcode.min.js   # qrcode-generator 1.4.4 (MIT), inclus local ca să meargă offline
```

Tot ce ține de configurare e la începutul fișierului `app.js`: `DILEMMAS`, `WEIGHTS`, `THRESHOLDS`, `TIERS`, `REP`, `FINGERPRINT`, `INTEGRITY`.

## Limite cunoscute

- **Pragurile sunt euristice** și trebuie calibrate pe sesiuni reale.
- **Un bot construit special** pentru acest test poate imita semnalele. Orice test comportamental poate fi imitat în cele din urmă.
- **Profilul e salvat doar în browser** (`localStorage`). În producție e nevoie de un server, de legarea de dispozitiv (passkeys / attestation) și de proof of personhood.
- **Amprenta comportamentală e o dată biometrică.** Cere consimțământ explicit, stocare criptată și conformitate GDPR.
- **Accesibilitatea:** persoanele cu dizabilități motorii nu trebuie blocate de stratul „Corp”. Ar fi nevoie de o alternativă.
- **Telefon:** secretul ajunge pe telefon prin QR (oricine fotografiază codul îl poate copia) și stă în `localStorage`. În producție, telefonul ar trebui să genereze o cheie proprie (WebAuthn / passkey, cu atestare hardware), iar rezultatul să ajungă la server direct, nu printr-un cod tastat. Un atacator cu un telefon real ținut de un om trece testul. Telefonul dovedește un corp, nu intenția lui.

## Idei următoare

- Un „bot deștept”, care imită oamenii mai bine, ca să arătăm în demo unde se oprește detecția.
- Backend cu profiluri pe server și amprente separate pe tip de dispozitiv.
- Calibrarea pragurilor pe date reale de la utilizatori.
- Publicarea pe Vercel pentru demo pe mobil.
- Pulsul prin camera telefonului (PPG: degetul pe cameră, cu blițul aprins) ca semnal suplimentar al unui corp viu.
- Trimiterea automată a rezultatului de pe telefon (backend/WebSocket) în locul codului tastat.
