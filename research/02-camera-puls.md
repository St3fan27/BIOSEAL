# 02 – Teste fizice cu camera telefonului

> Context: „Consciousness CAPTCHA” are deja un telefon legat de cont care măsoară tremurul fiziologic, 3 comenzi aleatorii de înclinare și consecvența giroscop↔orientare, cu rezultat semnat HMAC și transmis ca un cod de 8 caractere. Documentul evaluează ce ar adăuga **camera** telefonului.
>
> Legendă de încredere: **[verificat]** = susținut de o sursă din listă; **[incert]** = surse contradictorii sau neconfirmate; **[estimare]** = judecata mea, fără sursă.

## Observații generale (valabile pentru toate testele)

- **Camera din browser** (`navigator.mediaDevices.getUserMedia`) merge doar în context securizat (HTTPS sau `localhost`) și cere o permisiune separată de cea pentru senzorii de mișcare. Prototipul e deja publicat pe HTTPS (Vercel), deci condiția e îndeplinită. Pe iOS, elementul `<video>` are nevoie de `playsinline` și `muted` ca să nu treacă pe ecran complet. **[estimare, din experiență practică]**
- **Telefonul e o țintă mai grea decât laptopul pentru injecția video.** Pe desktop, o cameră virtuală (OBS Virtual Camera) plus un face-swap în timp real dintr-o singură fotografie (Deep-Live-Cam) sunt gratuite și se instalează în câteva minute **[verificat]**. Pe telefon, injecția cere de obicei un dispozitiv modificat. iProov a raportat o unealtă de injecție deepfake pentru iOS 15 modificat **[verificat]**, dar și un atac reușit cu o aplicație de cameră virtuală pe Android **fără root** (MITRE ATLAS, dec. 2025) **[verificat]**. Concluzia: telefonul ridică costul, dar nu e o garanție.
- **Niciun test din listă nu dovedește identitatea.** Toate dovedesc „un corp / un dispozitiv / o prezență”, nu „proprietarul contului”. Un om plătit le trece pe toate. Fermele de rezolvat CAPTCHA-uri plătesc de la ~0,5–1 $ până la câțiva dolari la 1000 de rezolvări **[verificat, cifre orientative de la vânzători]**. Un test fizic cu camera costă însă mult mai mult (zeci de secunde de muncă umană, un telefon real, o sesiune live), deci probabil zeci de cenți până la câțiva dolari pe rezolvare **[estimare]**.
- **Confidențialitate.** Art. 4(14) GDPR definește datele biometrice ca date rezultate din prelucrări tehnice specifice privind caracteristicile fizice/comportamentale care permit sau confirmă **identificarea unică**. Art. 9 le face „categorie specială” doar când sunt prelucrate *în scopul identificării unice*. ICO (Marea Britanie) susține explicit această interpretare. EDPB tratează și autentificarea (1:1) ca date de categorie specială **[verificat]**. Nu am găsit o poziție oficială despre un liveness pur, fără comparare cu un șablon, deci încadrarea rămâne **[incert]**. Pulsul e, în plus, foarte probabil **dată privind sănătatea** (art. 4(15)), deci tot categorie specială **[estimare juridică, nu consultanță]**. Regula practică pentru noi: procesare 100% locală pe telefon, nu se trimit și nu se păstrează cadre, iese doar un scor 0–100 inclus în codul HMAC existent.

---

## Test 1 – Puls prin PPG cu degetul pe camera din spate și blițul aprins

**Cum funcționează.** Utilizatorul acoperă camera din spate cu degetul arătător, iar pagina aprinde blițul (`track.applyConstraints({advanced:[{torch:true}]})`). La fiecare cadru se calculează media canalului roșu. Volumul de sânge din deget variază cu fiecare bătaie a inimii, deci semnalul oscilează la 0,7–3 Hz (42–180 bpm). După 15–20 s se verifică un vârf spectral clar în această bandă, o formă de undă plauzibilă (urcare rapidă, coborâre lentă) și o variabilitate naturală între bătăi (HRV nenulă, dar nu haotică).

**Ce dovedește.** Un **corp viu** (țesut perfuzat) lipit de un **dispozitiv fizic real**. Nu dovedește prezența lângă calculator și nici identitatea.

**Suport tehnic.**
- Camera merge pe toate browserele mobile moderne prin HTTPS.
- **Torch pe Chrome Android:** funcționează prin constrângerea `advanced` (nu poate fi constrângere obligatorie în `getUserMedia`). Dovezile sunt rapoarte de dezvoltatori și documentația unor biblioteci, nu o notă oficială Chrome **[verificat, sursă informală]**. Pe telefoanele cu mai multe camere în spate trebuie aleasă camera care are bliț, de exemplu verificând `track.getCapabilities().torch` pe fiecare.
- **Torch pe iOS Safari: [incert].** Bug-ul WebKit 243075 spune că suportul a fost adăugat în cod în oct. 2023, iar un utilizator raporta că merge pe iOS 17.5.1. Alt bug (270779) arată că `getSupportedConstraints()` raporta greșit `torch: false`. Nu există o notă de lansare Apple. Varianta de rezervă e PPG fără bliț, cu degetul în lumina unei ferestre sau becuri: semnal mai slab, dar adesea utilizabil **[estimare]**.
- Firefox Android: necunoscut. `ImageCapture` e doar sub flag în Firefox **[verificat]**, dar torch prin `applyConstraints` nu l-am verificat **[incert]**.
- Nu cere aplicație nativă.

**Beneficii.**
- Precizie bună, documentată: o meta-analiză din 2018 nu a găsit o diferență semnificativă față de metodele validate la adulți în repaus (diferență medie −0,32 bpm), iar o recenzie din 2024 raportează corelații r = 0,98–1 cu ECG-ul, în condiții controlate **[verificat]**. Noi nici nu avem nevoie de precizie medicală, ci doar de „există un puls plauzibil”.
- Nu implică fața, deci e mult mai puțin intruziv decât testele faciale.
- Se integrează natural cu senzorii existenți: în timp ce ține degetul pe cameră, mâna e oricum nemișcată, deci tremurul și pulsul pot fi măsurate **în același timp**.
- Prototipul are deja `spectrum()` și `highPass()` în `shared.js`.

**Contra / Limitări.**
- Rezultatele bune sunt obținute în condiții controlate, iar eterogenitatea dintre studii e mare (telefon, participanți, condiții) **[verificat]**.
- Mâini reci, circulație slabă (Raynaud), apăsare prea puternică (golește capilarele) sau mișcare duc la eșec.
- Blițul încălzește lentila, iar unele telefoane opresc torch-ul după câteva secunde.
- Calitatea variază mult între modele de telefon și între browsere (rata de cadre poate scădea la ~15 fps în lumină slabă).

**Cum poate fi ocolit.**
- **Lumină roșie pulsantă** (alt ecran sau LED) lipită de cameră, care redă o formă de undă PPG sintetică. E ieftin (zeci de lei), dar cere o intervenție fizică la fiecare sesiune, deci nu scalează pentru un bot. Se poate îngreuna prin verificarea formei de undă (notch dicrot, HRV) și prin corelarea cu tremurul mâinii din accelerometru: un deget real tremură odată cu telefonul, un LED pe stativ nu. **[estimare]**
- **Cameră virtuală / injecție** pe Android: atacatorul injectează un video roșu pulsant. Cost mediu: necesită un telefon pregătit, dar trebuie sincronizat și cu senzorii reali **[estimare]**.
- **Om plătit:** trivial, orice deget trece. Testul nu e legat de proprietar.

**Confidențialitate.** Pulsul e probabil dată privind sănătatea (art. 9) **[estimare juridică]**. Dacă se calculează local, nu se salvează valoarea bpm, ci doar un scor de plauzibilitate în codul HMAC, iar cadrele nu părăsesc telefonul, riscul e mic. Camera vede doar un deget roșu.

**Accesibilitate.** Exclude sau dezavantajează persoanele fără degete ori cu proteze, cele cu tremor sever (Parkinson) și pe cele cu circulație periferică slabă. Aritmiile (fibrilația atrială) dau un semnal neregulat, care poate fi respins greșit dacă verificăm prea strict regularitatea. Nevăzătorii se descurcă relativ bine (degetul pe cameră e ușor de găsit tactil), cu instrucțiuni audio și vibrații.

**Efort în prototip.** ~5–7 ore **[estimare]**. Fișiere: `phone.html` (un `<video>` ascuns și un pas nou), `phone.js` (`getUserMedia` cu `facingMode: 'environment'`, torch, citirea mediei de roșu pe un `<canvas>` mic de 32×32), `shared.js` (`analyzePulse()` refolosind `spectrum`/`highPass`, includerea în `analyzeBody`), `app.js` (afișarea semnalului „puls” în explicația scorului) și `synthPhone()` pentru simulare.

**Punctaj.** Anti-AI 3 · UX 4 · Fezabilitate web 3 · Confidențialitate 4 · Accesibilitate 3 · Efort 4 → **Total 21/30**

---

## Test 2 – rPPG: puls din video-ul feței, fără contact

**Cum funcționează.** Camera frontală filmează fața 15–30 s. Un detector de repere faciale (de exemplu MediaPipe Face Landmarker) delimitează fruntea și obrajii. Variațiile foarte mici de culoare (mai ales pe canalul verde) se combină prin metode ca CHROM/POS și se caută frecvența pulsului. Opțional, se compară fazele pulsului în mai multe zone ale feței, pentru că un puls real e coerent spațial.

**Ce dovedește.** Teoretic **un corp viu** în fața unui **dispozitiv real**. În practică dovada e slabă (vezi ocolirea).

**Suport tehnic.** Camera frontală și `getUserMedia` merg pe toate browserele mobile moderne, inclusiv iOS Safari, prin HTTPS. MediaPipe Face Landmarker are o versiune web (`@mediapipe/tasks-vision`, WASM, mod `VIDEO`) **[verificat]**. Procesarea merge în JS, dar consumă baterie. Nu cere aplicație nativă.

**Beneficii.**
- Pasiv, fără contact: utilizatorul doar se uită la ecran.
- Există un studiu mare (Google, preprint 2025, 205 participanți, ~186.000 de video-uri) care raportează că rPPG pe smartphone atinge ținta de non-inferioritate pe toate grupurile de ten **[verificat, preprint]**.

**Contra / Limitări.**
- **Bias de ten documentat:** într-un audit, eroarea absolută medie (MAE) a metodelor clasice CHROM crește de la ~5,2 bpm (Fitzpatrick I–III) la ~14,1 bpm (V–VI). La rețelele neurale crește de la 6,0 la 9,5 bpm **[verificat]**. Un alt studiu citat raportează 3,4 → 13,6 bpm pentru tipul VI **[verificat]**. Setul de date UBFC are ~5% subiecți cu ten închis **[verificat]**.
- Foarte sensibil la mișcare și lumină: precizia scade mult când mișcarea capului nu e limitată **[verificat]**. Compresia și reducerea automată a zgomotului din camerele de telefon distrug semnalul subtil.
- Un model bun e greu de antrenat sau calibrat într-un hackathon.

**Cum poate fi ocolit.**
- **Deepfake-urile de calitate au deja puls.** Seibold et al. (Fraunhofer HHI, 2025) arată că deepfake-urile recente pot avea un puls realist, fie adăugat intenționat, fie moștenit din video-ul sursă **[verificat]**. Autorii sugerează că doar distribuția **spațială** a fluxului sanguin mai trădează falsul, iar asta e mult peste ce putem implementa noi.
- **Video înregistrat redat pe alt ecran** în fața camerei: pulsul persoanei reale din video se transmite, deci testul trece. Cost aproape zero.
- **Cameră virtuală** cu Deep-Live-Cam: gratuit pe desktop, mai greu pe telefon.
- **Om plătit:** trivial.

**Confidențialitate.** Cea mai problematică dintre opțiuni: video al feței (posibil biometrie, art. 9 **[incert]**) plus o dată de sănătate (puls). E acceptabil doar cu procesare strict locală. Trimiterea cadrelor pe server ar cere consimțământ explicit, DPIA etc.

**Accesibilitate.** Dezavantajează sistematic persoanele cu ten închis (bias documentat), pe cele în medii slab luminate, cu barbă, ochelari sau machiaj, și pe cele care nu pot sta nemișcate.

**Efort în prototip.** ~14–20 ore pentru ceva care merge decent **[estimare]**. Fișiere: `phone.html`, `phone.js` (cameră frontală, MediaPipe, regiuni de interes), `shared.js` (CHROM/POS, analiză spectrală), plus `vendor/` (modelul și runtime-ul WASM MediaPipe, câțiva MB).

**Punctaj.** Anti-AI 2 · UX 4 · Fezabilitate web 3 · Confidențialitate 2 · Accesibilitate 2 · Efort 2 → **Total 15/30**

---

## Test 3 – Liveness facial cu acțiuni aleatorii (clipește, întoarce capul, zâmbește), fără recunoaștere

**Cum funcționează.** Camera frontală urmărește fața cu MediaPipe Face Landmarker, care dă 52 de „blendshapes” (scoruri 0–1, de exemplu pentru ochi închiși) și pose-ul capului **[verificat]**. Pagina cere 3 acțiuni aleatorii („clipește de două ori”, „întoarce capul spre stânga”, „ridică sprâncenele”) cu ferestre de timp scurte. Se măsoară latența reacției (un om reacționează în ~300–800 ms **[estimare]**), forma mișcării și consecvența cu giroscopul (dacă întorci capul, telefonul nu trebuie să se rotească identic, iar dacă rotești telefonul, fața trebuie să se miște invers în cadru). Nu se compară fața cu nimic: fără șablon, fără identitate.

**Ce dovedește.** O **față care reacționează în timp real** la comenzi imprevizibile în fața unui **dispozitiv real**. Nu dovedește identitatea (intenționat).

**Suport tehnic.** Merge din browser (`getUserMedia` cu camera frontală și MediaPipe în WASM/WebGL), inclusiv pe iOS Safari, prin HTTPS. Modelul are câțiva MB și trebuie servit din `vendor/` sau dintr-un CDN. Nu cere aplicație nativă.

**Beneficii.**
- E paradigma consacrată în KYC, deci utilizatorii o înțeleg.
- Aleatoriul blochează video-urile preînregistrate simple.
- Se leagă elegant de comenzile aleatorii existente (o comandă poate fi „înclină telefonul”, următoarea „întoarce capul”).

**Contra / Limitări.**
- Detecția reperelor scade în lumină slabă, contre-jour sau cu ochelari reflectorizanți.
- Cere ca utilizatorul să se filmeze, ceea ce mulți percep ca intruziv.
- Pe telefoanele slabe, MediaPipe poate rula la doar ~10–15 fps **[estimare]**.

**Cum poate fi ocolit.**
- **Deepfake în timp real** (Deep-Live-Cam: o singură poză, cameră virtuală OBS) urmează mișcările și clipitul atacatorului, deci trece testul de acțiuni. E gratuit și ia câteva minute pe un PC cu GPU **[verificat]**. Pe telefon e nevoie de injecție: unelte pentru iOS modificat și aplicații de cameră virtuală pe Android fără root au trecut deja de liveness comercial **[verificat]**.
- Atenție: deepfake-ul **nu e necesar** pentru noi, pentru că nu verificăm identitatea. Atacatorul poate folosi propria față. Testul doar confirmă „există un om”, care poate fi un om plătit.
- **Video înregistrat:** blocat de aleatoriu, dacă ferestrele de timp sunt scurte.
- **Un AI fără om:** ar trebui să genereze în timp real un avatar care reacționează la comenzi și să-l injecteze. E posibil (avatare AI interactive), dar mult mai scump decât un bot de text **[estimare]**.

**Confidențialitate.** Geometria feței e procesată, dar nu în scop de identificare. Statutul juridic e **[incert]**: ICO ar spune că nu e categorie specială, EDPB e mai strict (vezi observațiile generale). Pe telefon trebuie păstrate doar scorurile de reacție, nu reperele și nici cadrele.

**Accesibilitate.** Exclude sau dezavantajează persoanele cu paralizie facială (Bell), cu limitări motorii la gât și pe nevăzători (dacă instrucțiunile sunt doar vizuale; ajută comenzile audio). Unii utilizatori refuză pe motive culturale sau religioase (văl, de exemplu).

**Efort în prototip.** ~7–10 ore **[estimare]**. Fișiere: `phone.html` și `phone.js` (cameră frontală, buclă de detecție, comenzi faciale), `shared.js` (`pickPrompts` extins cu comenzi faciale, `analyzeFace` cu latențe), `vendor/` (MediaPipe), `app.js` (explicații).

**Punctaj.** Anti-AI 2 · UX 4 · Fezabilitate web 4 · Confidențialitate 3 · Accesibilitate 3 · Efort 3 → **Total 19/30**

---

## Test 4 – Flash colorat reflectat pe față (challenge de lumină)

**Cum funcționează.** Ecranul telefonului devine pe rând roșu, verde, albastru, alb etc., într-o secvență aleatorie generată din nonce. Camera frontală măsoară cum se schimbă culoarea reflectată pe față (nas, obraji) și verifică faptul că răspunsul urmează secvența cu latența fizică a camerei (zeci de ms). Variantă: „Face Flashing” (Tang et al., NDSS 2018) folosește 8 culori aleatorii și verifică atât timpul, cât și forma 3D a reflexiei. Raportează ~98,8% acuratețe, respectiv 97,3% în cele mai proaste condiții **[verificat, din rezumat]**. Reflexia în pupilă/cornee e o variantă și mai fină, dar nerealistă la rezoluția camerelor frontale din browser **[estimare]**.

**Ce dovedește.** Un **obiect 3D fizic** în fața **ecranului și camerei aceluiași dispozitiv, acum**. E un răspuns fizic la o provocare imprevizibilă, deci e greu de precalculat.

**Suport tehnic.** Merge din browser (ecran complet colorat, `getUserMedia` cu camera frontală). Problema mare: **nu putem bloca expunerea automată și balansul de alb** din browser pe iOS. Pe Chrome Android se pot încerca `exposureMode`/`whiteBalanceMode` prin `applyConstraints`, dar suportul variază **[incert]**. Fără blocare, camera „compensează” culoarea și atenuează semnalul. Merge mult mai bine într-o cameră întunecată decât în plină zi **[estimare]**.

**Beneficii.**
- E un challenge-response fizic: răspunsul corect depinde de o secvență aflată doar pe telefon.
- Nu cere acțiuni de la utilizator, doar „ține telefonul aproape de față 3 s”.
- Atacul prin injecție trebuie să simuleze în timp real lumina pe față, cu latență mică.

**Contra / Limitări.**
- Lumina ambientală puternică acoperă reflexia ecranului.
- Fața trebuie ținută aproape și nemișcată, limitare cunoscută a metodei **[verificat]**.
- Ecranele cu luminozitate mică și tenurile închise reflectă mai puțină lumină, deci semnalul e mai slab **[estimare]**.

**Cum poate fi ocolit.**
- **Video redat pe un ecran:** e prins, pentru că un ecran plat nu reflectă secvența corect (forma, întârzierea).
- **Injecție cu deepfake care randează reflexia:** posibil în principiu (atacatorul vede secvența pe ecranul injectat), dar cere un pipeline personalizat, cu latență sub ~100 ms **[estimare]**. Cost ridicat, de nișă.
- **Mască 3D / față reală a unui om plătit:** o mască trece de componenta „formă”. Omul plătit trece trivial.

**Confidențialitate.** Similar cu Testul 3 (video al feței, procesat local), plus o problemă: flash-urile luminează și împrejurimile.

**Accesibilitate.** **Risc de epilepsie fotosensibilă:** WCAG 2.3.1 cere maximum 3 flash-uri pe secundă, iar flash-urile roșii saturate sunt cele mai riscante. Ritmul trebuie ținut sub acest prag și trebuie avertizat utilizatorul. Dezavantajează și persoanele cu migrene sau sensibilitate la lumină.

**Efort în prototip.** ~8–10 ore, plus multă calibrare pe telefoane reale **[estimare]**. Fișiere: `phone.html`/`style.css` (strat colorat pe tot ecranul), `phone.js` (secvență din nonce, captură cu marcaje de timp), `shared.js` (corelația secvență↔răspuns, latență).

**Punctaj.** Anti-AI 3 · UX 3 · Fezabilitate web 3 · Confidențialitate 3 · Accesibilitate 2 · Efort 3 → **Total 17/30**

---

## Test 5 – Telefonul filmează ecranul laptopului, care afișează un cod dinamic

**Cum funcționează.** În timpul testului, laptopul afișează un cod QR (sau un model de culori) care se schimbă la fiecare ~1 s și conține `HMAC(secret, nonce‖t)`. Telefonul îl citește cu camera din spate, verifică HMAC-ul și include în rezultatul semnat ultimele coduri văzute și momentele la care le-a văzut. Laptopul acceptă rezultatul doar dacă codurile corespund ferestrei sale de timp (de exemplu, maxim 2 s întârziere). Astfel se închide bucla optic: **laptop → telefon prin cameră**, **telefon → laptop prin codul de 8 caractere** existent.

**Ce dovedește.** Un **dispozitiv fizic real** cu cameră se află **lângă calculatorul** unde rulează sesiunea, **acum**. Nu dovedește un corp viu în sine (un telefon pe stativ poate filma), deci e o legătură, nu un test de corp.

**Suport tehnic.** Merge din browser, pe orice telefon. Camera din spate prin `getUserMedia` merge peste tot. `BarcodeDetector` are suport fragmentat: Chrome Android parțial, iOS dezactivat implicit sau contradictoriu în tabele, Firefox deloc **[verificat]**. De aceea e mai sigură o bibliotecă JS (jsQR sau un polyfill ZXing) în `vendor/`, la fel ca `qrcode.min.js` existent. HTTPS există deja. Nu cere aplicație nativă.

**Beneficii.**
- **Rezolvă o slăbiciune declarată în README:** QR-ul de legare poate fi fotografiat și secretul poate fi copiat. Un cod rotativ citit live dovedește proximitatea la fiecare sesiune, nu doar la legare.
- **Zero date biometrice.** Camera vede un ecran, nu o persoană.
- Cea mai bună fezabilitate: QR + `getUserMedia` merg oriunde.
- Reutilizează infrastructura HMAC/nonce existentă din `shared.js`.
- Permite o combinație puternică cu Testul 7: comenzile de înclinare se fac **cu ecranul laptopului în cadru**.

**Contra / Limitări.**
- Reflexii pe ecranele lucioase, luminozitate mică, moiré și camere care nu focalizează aproape pot îngreuna citirea. QR-urile mari, cu corecție de eroare ridicată, ajută.
- Nu merge dacă sesiunea e chiar pe telefon (fără laptop). E nevoie de un flux alternativ.

**Cum poate fi ocolit.**
- **Relay:** atacatorul transmite ecranul laptopului (screen share) către un complice cu telefon, care îl filmează de pe monitorul lui. Fereastra scurtă (≤ 2 s) și calitatea redusă îl îngreunează, dar nu îl blochează. Costul e un om plătit plus o sesiune live **[estimare]**.
- **Fermă de telefoane pe stative** îndreptate spre monitoare: tehnic posibil și automatizabil pentru partea de citire. Însă telefoanele trebuie să treacă în continuare de tremur și de comenzile aleatorii de mișcare, care cer o mână sau un robot. Combinația cu testele existente e cea care contează.
- **Injecție video pe telefon** (cameră virtuală Android): atacatorul poate injecta QR-urile generate de el. Dar QR-ul conține un HMAC cu secretul laptopului, deci ar trebui să capteze ecranul laptopului în timp real, iar asta e tot un relay.

**Confidențialitate.** Excelentă: fără date personale sau biometrice. Camera poate surprinde fundalul din jurul monitorului, dar cadrele sunt decodate local și aruncate.

**Accesibilitate.** Nevăzătorii au dificultăți la încadrarea ecranului. Se poate ajuta cu feedback prin vibrații sau sunet când QR-ul e detectat parțial. Persoanele cu tremor sever se descurcă de obicei, pentru că QR-ul tolerează mișcarea. Exclude utilizatorii fără laptop separat.

**Efort în prototip.** ~5–7 ore **[estimare]**. Fișiere: `app.js` (QR rotativ în ecranul de test, cu fereastra de timp și verificarea codurilor primite), `shared.js` (`frameCode(secret, nonce, t)` și includerea în payload-ul semnat), `phone.js`/`phone.html` (cameră din spate și decodare), `vendor/jsQR.min.js` (bibliotecă nouă). Atenție: codul de 8 caractere are biți limitați. Probabil e nevoie de 1–2 caractere în plus sau de inclus codurile văzute *în calculul* MAC-ului (fără să fie transmise), ca laptopul să verifice implicit **[estimare]**.

**Punctaj.** Anti-AI 3 · UX 4 · Fezabilitate web 5 · Confidențialitate 5 · Accesibilitate 4 · Efort 4 → **Total 25/30**

---

## Test 6 – Arată un obiect fizic aleator („arată o lingură”), cu detecție pe dispozitiv

**Cum funcționează.** Pagina alege aleator un obiect comun dintr-o listă („lingură”, „cană”, „foarfecă”, „sticlă”, „carte”) și cere ca el să apară în fața camerei în 10 s. Un model de detecție rulează local în browser. COCO-SSD din TensorFlow.js recunoaște 80 de clase, printre care spoon, cup, scissors, bottle și book **[verificat]**. Pentru robustețe se poate cere și o mișcare („rotește lingura”), ca obiectul să fie urmărit pe mai multe cadre.

**Ce dovedește.** Că există **cineva cu acces la un mediu fizic** și la un **dispozitiv real**. Dovada de corp e indirectă.

**Suport tehnic.** Merge din browser, inclusiv pe iOS Safari (TF.js pe WebGL). Modelul implicit e `lite_mobilenet_v2`, cel mai mic și mai rapid **[verificat]**. Dimensiunea exactă a modelului TF.js nu am verificat-o (probabil câțiva MB) **[incert]**. Nu cere aplicație nativă.

**Beneficii.**
- E amuzant și memorabil pentru o demonstrație la hackathon.
- Nu implică fața.
- Un bot pur, fără cameră reală și fără injecție, nu are niciun răspuns.

**Contra / Limitări.**
- Mare fricțiune: utilizatorul trebuie să se ridice și să caute obiectul. În autobuz sau la birou nu ai o lingură.
- Modelele mici fac multe confuzii (lingură ↔ furculiță ↔ cuțit) și sunt sensibile la lumină și unghi.
- Lista de obiecte e mică, deci un atacator poate pregăti toate obiectele dinainte.

**Cum poate fi ocolit.**
- **Poză sau imagine generată cu obiectul, pe un alt ecran:** COCO-SSD nu face diferența între o lingură reală și una pe ecran. Atac aproape gratuit (o căutare de imagini sau un generator de imagini) **[estimare]**.
- **Injecție video** cu imagini generate pe loc: ieftin dacă injecția e posibilă.
- **Om plătit cu un sertar de obiecte:** trivial.

**Confidențialitate.** Camera vede casa sau biroul utilizatorului (fundal, alte persoane, documente). Procesarea locală e obligatorie. Riscul e moderat, nu biometric.

**Accesibilitate.** Exclude persoanele cu mobilitate redusă, nevăzătorii (nu pot verifica încadrarea), pe cei care nu au obiectul la îndemână și situațiile din afara casei. Există și o componentă culturală (obiectele diferă de la o cultură la alta).

**Efort în prototip.** ~5–8 ore **[estimare]**. Fișiere: `phone.html`/`phone.js` (cameră, buclă de detecție, comandă), `shared.js` (lista de obiecte în `pickPrompts`), `vendor/` (TF.js și COCO-SSD, mulți MB, care încetinesc încărcarea paginii de telefon).

**Punctaj.** Anti-AI 2 · UX 2 · Fezabilitate web 4 · Confidențialitate 3 · Accesibilitate 2 · Efort 3 → **Total 16/30**

---

## Test 7 (adăugat) – Consecvență vizual-inerțială: mișcarea din cameră trebuie să corespundă giroscopului

**Cum funcționează.** În timpul comenzilor aleatorii de înclinare deja existente, camera din spate filmează scena (ideal ecranul laptopului din Testul 5). Din cadre mici (de exemplu 64×48) se estimează fluxul optic, adică deplasarea globală a imaginii, iar aceasta se compară cu rotația măsurată de giroscop în aceleași momente. La o cameră reală, rotația telefonului cu un unghi θ produce o deplasare a imaginii proporțională cu θ, în sens invers și cu o întârziere fixă de câteva zeci de ms. Un video injectat sau o fermă care falsifică senzorii trebuie să producă **ambele fluxuri coerent și în timp real**.

**Ce dovedește.** Că **camera și senzorii aparțin aceluiași dispozitiv fizic real**, mișcat în spațiul 3D real. Cu tremurul existent, sugerează și o mână reală. Cu Testul 5, dovedește că telefonul e lângă calculator.

**Suport tehnic.** Merge din browser: `getUserMedia` plus `DeviceMotionEvent` simultan. Pe iOS sunt necesare ambele permisiuni (`DeviceMotionEvent.requestPermission()` și camera), cerute dintr-un gest al utilizatorului **[estimare, comportament cunoscut]**. Problema principală e sincronizarea temporală între cadre și evenimentele senzorilor. `requestVideoFrameCallback` dă momente precise pentru cadre în Chrome și Safari recente, dar nu am verificat suportul exact **[incert]**. Nu cere aplicație nativă.

**Beneficii.**
- Țintește exact punctul slab al testelor cu camera: **injecția video**. O cameră virtuală nu știe ce face giroscopul, iar senzorii falsificați nu știu ce arată video-ul.
- Nu folosește biometrie (camera din spate, fără față).
- Se suprapune peste fluxul existent, fără un pas nou pentru utilizator: comenzile de înclinare se fac cu camera pornită.

**Contra / Limitări.**
- Fluxul optic e zgomotos pe suprafețe uniforme (perete alb) și în lumină slabă, deci e nevoie de o scenă texturată, de exemplu ecranul cu QR.
- Obturatorul rolling și stabilizarea optică/electronică a imaginii (OIS/EIS) distorsionează relația, iar calibrarea diferă pe fiecare telefon **[estimare]**.
- Implementarea fluxului optic în JS pur e laborioasă (Lucas-Kanade sau corelație de fază pe imagini mici).

**Cum poate fi ocolit.**
- **Telefon real pe un braț robotic / gimbal motorizat** care execută comenzile: ambele fluxuri sunt reale și coerente. Costul hardware e de sute de lei, plus integrarea, deci nu scalează ieftin la mii de conturi **[estimare]**.
- **Telefon modificat** care sintetizează coerent și video, și senzori: cere instrumentare profundă a sistemului de operare. Cost ridicat **[estimare]**.
- **Om plătit:** trivial, ca la toate.

**Confidențialitate.** Foarte bună: camera din spate, fără față. Pot apărea elemente din mediu (birou, ecran), deci procesarea trebuie să fie locală și cadrele aruncate.

**Accesibilitate.** Aceeași ca la comenzile de înclinare existente: dificultăți pentru persoanele cu limitări motorii și pentru nevăzători (încadrare). Nu adaugă excluderi noi dacă e opțional.

**Efort în prototip.** ~10–16 ore, cu calibrare pe 2–3 telefoane **[estimare]**. Fișiere: `phone.js` (cameră pornită în timpul `runPrompts`, buclă de cadre cu marcaje de timp), `shared.js` (`opticalFlow()`, corelația încrucișată cu seria `gyro` și estimarea întârzierii în `analyzePrompts`), `phone.html` (previzualizare video mică).

**Punctaj.** Anti-AI 4 · UX 4 · Fezabilitate web 4 · Confidențialitate 4 · Accesibilitate 3 · Efort 2 → **Total 21/30**

---

## Tabel comparativ

| # | Test | Dovedește | Anti-AI | UX | Fezab. web | Confid. | Accesib. | Efort | **Total** |
|---|---|---|---|---|---|---|---|---|---|
| 5 | Cod dinamic de pe ecranul laptopului | Dispozitiv real + proximitate | 3 | 4 | 5 | 5 | 4 | 4 | **25** |
| 1 | PPG cu degetul și blițul | Corp viu + dispozitiv | 3 | 4 | 3 | 4 | 3 | 4 | **21** |
| 7 | Consecvență vizual-inerțială | Dispozitiv real (anti-injecție) | 4 | 4 | 4 | 4 | 3 | 2 | **21** |
| 3 | Liveness facial cu acțiuni aleatorii | Față reactivă în timp real | 2 | 4 | 4 | 3 | 3 | 3 | **19** |
| 4 | Flash colorat reflectat pe față | Obiect 3D în fața ecranului, acum | 3 | 3 | 3 | 3 | 2 | 3 | **17** |
| 6 | Obiect fizic aleator | Acces la mediu fizic | 2 | 2 | 4 | 3 | 2 | 3 | **16** |
| 2 | rPPG din video-ul feței | Corp viu (teoretic) | 2 | 4 | 3 | 2 | 2 | 2 | **15** |

Toate punctajele sunt **[estimare]**, făcute pe baza surselor de mai jos. Diferențele de 1–2 puncte nu sunt semnificative.

## Recomandarea mea

**1. Testul 5 – codul dinamic de pe ecranul laptopului (25/30). De făcut primul.** Nu e un test de „corp”, dar acoperă exact gaura declarată în README: legarea prin QR poate fi fotografiată, iar telefonul nu dovedește că e lângă calculator. Un cod rotativ semnat HMAC, citit live, transformă fiecare sesiune într-o dovadă de proximitate fizică. E ieftin, merge în orice browser, nu atinge date biometrice și refolosește HMAC-ul existent.

**2. Testul 1 – PPG cu degetul (21/30). Adaugă „corpul viu”.** E singurul test din listă care cere direct țesut perfuzat, are precizie documentată în studii și nu implică fața. Se poate face **în timpul** fazei de 4 s de nemișcare deja existente (degetul pe cameră ține oricum telefonul nemișcat), deci costul UX e aproape zero. Riscul principal e torch-ul pe iOS **[incert]**: pe iPhone, PPG trebuie tratat ca semnal bonus (crește scorul dacă e prezent, nu penalizează dacă lipsește).

**3. Testul 7 – consecvența vizual-inerțială (21/30). Dacă rămâne timp.** E singurul care atacă direct injecția video, adică punctul slab al tuturor testelor cu camera. E și cel mai scump de implementat, deci e „nice-to-have”.

**Combinația propusă (un singur flux, fără pași noi pentru utilizator):**
1. *Nemișcat 4 s* → degetul pe camera din spate, cu blițul aprins: **tremur + puls** simultan. Bonus: tremurul din accelerometru și micro-variațiile PPG trebuie să fie ale aceleiași mâini.
2. *3 comenzi de înclinare* → camera din spate îndreptată spre laptop: **cod rotativ (T5) + flux optic ↔ giroscop (T7)**.
3. Toate rezultatele intră în codul HMAC existent, legate de codurile văzute pe ecran.

Atacatorul ar trebui atunci să aibă, **simultan**: un telefon real lângă ecranul sesiunii, o mână care tremură fiziologic, un puls real și mișcări care corespund optic senzorilor. Un bot pur nu poate face asta. Un om plătit **poate**, iar asta rămâne limita fundamentală (corp ≠ proprietarul contului), pe care o acoperă straturile de Reputație și Integritate.

**De evitat în hackathon:** rPPG (T2), care e fragil, are bias de ten documentat și e deja păcălit de deepfake-urile cu puls, precum și liveness-ul facial (T3) ca test principal. Liveness-ul facial are sens doar când verifici identitatea, iar noi intenționat nu o verificăm. Pentru „există un om” aduce aceeași dovadă ca PPG-ul, dar cu mai multe probleme de confidențialitate și o vulnerabilitate cunoscută la deepfake-uri în timp real.

## Surse

**Torch / API-uri browser**
- WebKit Bug 243075 – torch ignorat pe iOS, suport adăugat în oct. 2023: https://bugs.webkit.org/show_bug.cgi?id=243075
- WebKit Bug 270779 – `getSupportedConstraints()` raportează greșit torch: https://bugs.webkit.org/show_bug.cgi?id=270779
- W3C public-webrtc-logs – torch pe Android prin `advanced`: https://lists.w3.org/Archives/Public/public-webrtc-logs/2019Jan/0051.html
- W3C Media Capture and Streams: https://w3.org/TR/mediacapture-streams/
- react-webcam-pro, tabel de compatibilitate torch (sursă terță): https://amareshsm.github.io/react-webcam-pro/docs/guides/torch
- caniuse – ImageCapture: https://caniuse.com/imagecapture
- caniuse – BarcodeDetector: https://caniuse.com/mdn-api_barcodedetector
- MDN – Barcode Detection API: https://developer.mozilla.org/docs/Web/API/Barcode_Detection_API
- MediaPipe Face Landmarker pentru Web: https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker/web_js
- TensorFlow.js COCO-SSD (README): https://unpkg.com/@tensorflow-models/coco-ssd@2.2.3/README.md

**PPG / rPPG – acuratețe**
- De Ridder et al., 2018, meta-analiză smartphone PPG (JMIR Cardio): https://cardio.jmir.org/2018/1/e4
- Mather et al., 2024, scoping review PPG cu contact vs. ECG (Frontiers in Digital Health): https://doi.org/10.3389/fdgth.2024.1326511
- Protocol de recenzie sistematică 2026 PPG vs. ECG: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12867510/
- Bias demografic în seturile de date rPPG (npj / PMC): https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12491395/
- Monitorizare pasivă a pulsului pe smartphone (preprint 2025): https://arxiv.org/abs/2503.03783
- Evaluarea condițiilor de măsurare rPPG pentru telemedicină: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8704576/
- Setul de date MMPD (EMBC 2023): https://ubicomplab.cs.washington.edu/pdfs/mmpd.pdf
- Diverse R-PPG (ten de piele): https://arxiv.org/pdf/2010.12769

**Atacuri / deepfake / liveness**
- Seibold et al., 2025, „High-quality deepfakes have a heart!”: https://www.frontiersin.org/articles/10.3389/fimag.2025.1504551/full
- Fraunhofer HHI – comunicat: https://www.hhi.fraunhofer.de/en/press/news/2025/deepfakes-now-have-a-heartbeat-challenging-current-detection-methods.html
- iProov / MITRE ATLAS – cameră virtuală pe Android fără root: https://www.iproov.com/press/mitre-atlas-publishes-critical-vulnerability-in-the-kyc-identity-process
- Biometric Update – unealtă de injecție deepfake pe iOS: https://www.biometricupdate.com/202509/iproov-warns-of-new-deepfake-injection-tool-for-ios
- eu-LISA / iProov 2023 – atacuri prin injecție: https://www.eulisa.europa.eu/sites/default/files/documents/ir-2023-06-iproov.pdf
- Detectarea camerelor virtuale (arXiv 2025): https://www.arxiv.org/pdf/2512.10653
- Deep-Live-Cam (face-swap în timp real dintr-o imagine): https://github.com/hacksider/Deep-Live-Cam
- Tang et al., NDSS 2018, „Face Flashing”: https://arxiv.org/abs/1801.01949
- Moiré ca indiciu pentru atacuri cu ecran: https://arxiv.org/pdf/2202.10187
- LiveScreen (limitări Face Flashing): https://par.nsf.gov/servlets/purl/10185968

**Economia atacurilor**
- Krebs on Security – ferme de rezolvat CAPTCHA: https://krebsonsecurity.com/2012/01/virtual-sweatshops-defeat-bot-or-not-tests/
- F5 Labs – „I was a human CAPTCHA solver”: https://www.f5.com/labs/articles/cisotociso/i-was-a-human-captcha-solver
- AIMultiple – prețuri pentru servicii de rezolvare: https://research.aimultiple.com/captcha-solving-services

**Confidențialitate / accesibilitate**
- ICO – date biometrice, concepte cheie: https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/guidance-on-biometric-data/key-data-protection-concepts
- EDPB – Biometrie: https://www.edpb.europa.eu/topics/ai-and-technology/biometrics_en
- Osborne Clarke – rezumatul Ghidului EDPB 05/2022: https://www.osborneclarke.com/insights/facial-recognition-and-data-protection-new-guidelines-european-union
- WCAG 2.1 – 2.3.1 Three Flashes or Below Threshold: https://www.w3.org/WAI/WCAG21/Understanding/three-flashes-or-below-threshold.html
