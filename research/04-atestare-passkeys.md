# 04 — Verificări bazate pe hardware-ul securizat al telefonului

> Cercetare pentru **Consciousness CAPTCHA**. Subiect: ce putem obține din hardware-ul securizat al telefonului (Secure Enclave, TEE, StrongBox) în locul secretului HMAC trimis prin QR din prototipul actual, sau pe lângă el.
> Data: decembrie 2026. Faptele verificate au sursa în secțiunea „Surse”. Tot ce e **[estimat]** sau **[incert]** e marcat explicit.

## Context: ce avem acum și unde e punctul slab

Acum, la legare, telefonul primește prin QR un secret simetric (`phone.html#pair=<cont>.<secret>.<nonce>`). Rezultatul testului de senzori devine un cod de 8 caractere: 7 biți scor și 33 de biți HMAC-SHA256 peste `cc1|nonce|scor` (vezi `anti-ai-captcha/shared.js`, `makeCode` / `verifyCode`). Problemele sunt trei:

1. **Secretul circulă în clar prin QR.** Oricine fotografiază codul poate genera coduri valide fără telefon.
2. **Secretul stă în `localStorage` pe ambele dispozitive**, nu într-un cip securizat. Se poate copia.
3. **Verificarea rulează pe calculatorul pe care îl controlează chiar atacatorul.** Fără backend, orice verificare criptografică făcută în pagină poate fi sărită de un bot care controlează browserul.

**Observație de fond, valabilă pentru tot documentul:** hardware-ul securizat dovedește **existența unui dispozitiv real** și **posesia unei chei**. Nu dovedește că în spatele lui stă un om. Un agent AI care rulează pe un Mac sau un telefon real trece de majoritatea acestor verificări. Rolul lor în proiect e să **scumpească scalarea** (un dispozitiv fizic per cont) și să **securizeze canalul** dintre telefon și cont, nu să înlocuiască testele de corp.

---

## Test 1 — Passkey (WebAuthn) pe telefonul legat, în locul secretului din QR

**Cum funcționează.** La legare, `phone.html` apelează `navigator.credentials.create()` cu `authenticatorAttachment: "platform"`. Telefonul generează o pereche de chei ECDSA P-256, păstrată de autentificatorul platformei (Secure Enclave pe iPhone, Keystore/TEE pe Android). Calculatorul primește o singură dată doar **cheia publică** și ID-ul credențialei. La fiecare test, telefonul semnează un challenge (nonce-ul sesiunii) cu `navigator.credentials.get()`, iar calculatorul verifică semnătura cu cheia publică. Nu mai circulă niciun secret.

**Ce dovedește.** Că răspunsul vine de la **același deținător al credențialei** care a legat contul (același dispozitiv sau același cont iCloud/Google, vezi „Limitări”). **Nu** dovedește un corp viu, un dispozitiv fizic real sau identitatea.

**Suport tehnic.** Merge din browser: WebAuthn în Safari iOS 16+, Chrome Android 9+ și toate browserele moderne de desktop. Cere HTTPS și un RP ID egal cu domeniul (de exemplu domeniul Vercel). Ca să fie corect, challenge-ul trebuie generat și verificat de un **server**. Într-o demonstrație statică, challenge-ul se poate genera în pagina de pe calculator, cu limita de la punctul 3 de mai sus.

**Beneficii / Pro**
- Elimină complet punctul slab cunoscut: un QR fotografiat nu mai conține nimic secret.
- Cheia privată nu poate fi citită de JavaScript și nu părăsește autentificatorul în clar.
- Standard matur (W3C WebAuthn Level 3 e Recommendation), cu UX cunoscut („Folosește Face ID / amprenta”).
- Cheie separată pentru fiecare site, deci fără tracking între site-uri.

**Contra / Limitări**
- **Passkey-urile de consum sunt sincronizate**: iCloud Keychain și Google Password Manager le copiază, criptate end-to-end, pe toate dispozitivele contului. „Același dispozitiv” devine „același cont Apple/Google”. Flagurile `BE`/`BS` (backup eligible / backup state) din `authenticatorData` arată dacă o credențială e sincronizabilă, dar pe iOS nu se poate cere din web un passkey care să rămână doar pe telefon.
- **Fără atestare** (vezi Testul 3), serverul nu poate ști dacă cheia e în hardware. Un bot își poate crea passkey-uri **software** (de exemplu autentificatorul virtual din Chrome DevTools sau un manager de parole) pe orice mașină, fără telefon.
- Răspunsul e mare: authenticatorData (~37 B), semnătură DER (~70 B) și clientDataJSON (~150–250 B). **Nu încape într-un cod de 8 caractere** tastat de mână, deci e nevoie de alt canal telefon → calculator (vezi „Efort”).

**Cum poate fi ocolit.**
- *Bot cu passkey software*: cost aproape zero, pentru că nu se cere atestare. Asta e ocolirea principală.
- *Passkey sincronizat*: un singur cont iCloud/Google pe mai multe dispozitive dintr-o fermă împarte aceeași credențială. Costul e mic.
- *Telefon rootat sau emulator*: semnează orice challenge, deci testul de senzori trebuie păcălit separat.
- *Om plătit*: poate apăsa „aprob” pe un telefon real. **[estimat]** Costul e de ordinul cenților per aprobare la serviciile de tip „click farm”.

**Confidențialitate.** Foarte bună. Cheia publică și ID-ul credențialei sunt identificatori persistenți **doar pentru site-ul nostru**, ceea ce e chiar scopul legării. Nu se transmit date biometrice. Pentru GDPR e un identificator pseudonim.

**Accesibilitate.** Exclude persoanele fără smartphone recent sau cu browsere vechi. Face ID și amprenta au alternativă prin PIN/parolă, deci persoanele cu dizabilități motorii nu sunt blocate de biometrie.

**Efort de implementare.** **[estimat] 5–8 ore**:
- `shared.js`: înlocuirea `makeCode`/`verifyCode` (HMAC) cu verificare ECDSA prin `crypto.subtle.verify`. Semnătura DER trebuie convertită în formatul raw r‖s pe care îl cere WebCrypto, iar cheia COSE trebuie parsată din attestationObject (CBOR minimal).
- `phone.js` / `phone.html`: `create()` la legare și `get()` la test.
- `app.js`: păstrează cheia publică în `profile.phone`, nu secretul.
- **Canalul de întoarcere**: (a) telefonul afișează rezultatul ca **QR**, iar calculatorul îl scanează cu webcam-ul (`BarcodeDetector`, disponibil doar în unele browsere, sau o bibliotecă precum jsQR adăugată în `vendor/`), **sau** (b) un mic releu serverless (funcție Vercel și KV), adică backend.

**Punctaj:** Anti-AI 2 · UX 4 · Fezabilitate web 5 · Confidențialitate 4 · Accesibilitate 3 · Efort 4 → **Total 22/30**

---

## Test 2 — Fluxul cross-device „hybrid” (QR + Bluetooth): telefonul confirmă lângă laptop

**Cum funcționează.** Pagina de pe **calculator** apelează direct `navigator.credentials.get()` (sau `create()` la legare), cu `hints: ["hybrid"]` din WebAuthn L3. Browserul sau sistemul de operare afișează un QR propriu. Telefonul îl scanează cu camera, apoi emite un **anunț BLE** pe care laptopul trebuie să-l recepționeze. Bluetooth-ul servește doar la confirmarea proximității: datele trec printr-un tunel criptat prin internet (WebSocket, CTAP 2.2). FIDO Alliance a redenumit recent protocolul „Proximity Exchange Protocol” și separă explicit proximitatea de transport.

**Ce dovedește.** **Prezență lângă calculator**: un telefon cu radio BLE funcțional e, fizic, la câțiva metri de laptop în acel moment. Dovedește și posesia credențialei (ca la Testul 1). Nu dovedește corp viu și nici identitate.

**Suport tehnic.** Merge din browser, fără API Bluetooth în pagină: totul e gestionat de browser sau de OS. Pe desktop: Chrome/Edge (Windows, macOS, ChromeOS, Linux), Safari pe macOS și Windows 11 nativ. **[incert]** Suportul Firefox pe toate platformele și cerințele exacte de versiune Windows nu au fost verificate. Pe telefon: iOS 16+ și Android 9+ cu Google Play Services. Laptopul trebuie să aibă **Bluetooth pornit**, iar ambele dispozitive au nevoie de internet. Server pentru challenge: recomandat, ca la Testul 1.

**Beneficii / Pro**
- Rezolvă **canalul de întoarcere**: rezultatul semnat ajunge direct în pagina de pe calculator, fără cod tastat și fără webcam.
- Singurul semnal din acest document care **leagă fizic telefonul de calculatorul folosit**, iar proximitatea BLE e garantată de protocol, nu de codul nostru.
- Se poate combina cu codul de 8 caractere: challenge = `SHA-256(nonce ‖ codul afișat de telefon după testul de senzori)`. Telefonul real și apropiat „contrasemnează” astfel rezultatul senzorilor.

**Contra / Limitări**
- Utilizatorul poate alege un passkey de **pe laptop** (de exemplu iCloud Keychain sincronizat pe Mac), caz în care telefonul nu mai intervine. `hints` e doar o sugestie. Câmpul `authenticatorAttachment` din răspuns („cross-platform”) e raportat de client, deci un browser compromis îl poate falsifica.
- Legătura dintre dispozitivul care face testul de senzori și cel care aprobă hybrid **nu e criptografică**. Atacatorul poate rula senzorii pe un emulator și aproba cu un telefon real.
- Fricțiune: încă un QR, permisiuni Bluetooth, eșecuri pe laptopuri fără BT (pe Windows 10 fluxul se poate bloca).

**Cum poate fi ocolit.**
- *Fermă*: are nevoie de un telefon fizic lângă fiecare calculator sau VM. Cu un hub de telefoane lângă un server, costul e **[estimat]** 30–100 USD per telefon Android folosit, amortizat pe multe conturi, plus manipularea automată a ecranului.
- *Releu BLE*: teoretic posibil (atacurile de tip releu sunt cunoscute la cheile de mașină), dar e nevoie de hardware dedicat. **[incert]** Nu am găsit atacuri publice demonstrate pe hybrid.
- *Om plătit*: scanează și aprobă de la distanță doar dacă are și laptopul lângă el. Proximitatea scumpește clar externalizarea.

**Confidențialitate.** Bună. Anunțul BLE e efemer și criptat. Site-ul nu află nimic despre telefon în plus față de Testul 1.

**Accesibilitate.** Exclude utilizatorii fără Bluetooth pe calculator (multe desktopuri), pe cei fără cameră funcțională și persoanele cu deficiențe de vedere, pentru care scanarea unui QR e dificilă. E nevoie de cale alternativă.

**Efort de implementare.** **[estimat] 4–6 ore** dacă Testul 1 e deja făcut (aceeași verificare ECDSA):
- `app.js`: apel `get()` cu `hints:["hybrid"]` și verificare locală.
- `index.html`: buton „Confirmă cu telefonul de lângă tine”.
- Fără backend în demo. Pentru producție: server pentru challenge și verificare.

**Punctaj:** Anti-AI 3 · UX 3 · Fezabilitate web 4 · Confidențialitate 4 · Accesibilitate 2 · Efort 4 → **Total 20/30**

---

## Test 3 — Atestarea WebAuthn (`attestation: "direct"` / `"enterprise"`)

**Cum funcționează.** La `create()`, site-ul poate cere `attestation: "direct"`. Autentificatorul semnează atunci noua cheie publică cu o cheie de atestare a producătorului, iar serverul verifică lanțul de certificate și AAGUID-ul (de exemplu prin FIDO Metadata Service). În teorie, așa afli „cheia stă într-un Secure Enclave Apple / un YubiKey certificat”.

**Ce dovedește.** Atunci când există: **dispozitiv fizic real** de un anumit model sau tip de hardware. Nu dovedește corp, identitate sau proximitate.

**Suport tehnic (starea reală azi).**
- **Apple (iCloud Keychain)**: passkey-urile de consum întorc atestare **„none”**, cu AAGUID numai zerouri. În perioada beta, Apple a trimis un format „apple”, la care a renunțat la lansare. **Excepție:** pe dispozitive **gestionate prin MDM** (iOS 17+, macOS 14+), configurația *Passkey Attestation* oferă atestare pentru domeniile listate. E relevant doar pentru companii.
- **Google (Password Manager pe Android)**: Google a declarat că passkey-urile sincronizate nu vor avea atestare inițial. Documentația actuală folosește `"attestation": "none"` în exemple. **[incert]** Nu am găsit documentație din 2025–2026 care să confirme un nou format de atestare de consum.
- **Chei hardware (YubiKey etc.)**: oferă atestare „packed” verificabilă.
- Verificarea lanțului cere server (sau cod mare de parsare X.509 în client).

**Beneficii / Pro**
- Pe chei hardware sau dispozitive gestionate, e singurul mod standard prin care WebAuthn dovedește că cheia nu e software.
- Ar închide ocolirea „passkey software” de la Testul 1.

**Contra / Limitări**
- **Pentru publicul larg (iPhone/Android) nu primești practic nimic**, deci testul nu se aplică exact dispozitivelor pe care se bazează proiectul.
- Dacă ceri atestare și respingi „none”, excluzi aproape toți utilizatorii obișnuiți.
- Atestarea dovedește modelul, nu omul. Un YubiKey se cumpără cu 25–55 USD și poate fi apăsat de un robot fizic simplu.

**Cum poate fi ocolit.** Pe consumer nu e nevoie de ocolire: lipsa atestării e normă. Pe chei hardware, atacul e cumpărarea de chei (**[estimat]** ~25 USD per cont), plus un servomotor care atinge senzorul.

**Confidențialitate.** Atestarea „direct” poate dezvălui modelul și lotul de fabricație. FIDO cere loturi de cel puțin 100.000 de unități pentru atestare de bază, ca să limiteze identificarea. Atestarea „enterprise” poate conține un identificator unic. Aici ar fi nevoie de justificare GDPR.

**Accesibilitate.** Foarte slabă dacă e obligatorie: exclude pe oricine nu are cheie hardware sau dispozitiv de firmă.

**Efort de implementare.** **[estimat] 8–12 ore** (parsare CBOR și X.509, rădăcini de încredere, MDS), practic **cu backend**. Valoare mică pentru demo.

**Punctaj:** Anti-AI 2 · UX 4 · Fezabilitate web 2 · Confidențialitate 3 · Accesibilitate 2 · Efort 2 → **Total 15/30**

---

## Test 4 — User verification (UV) cu biometrie locală (Face ID / amprentă)

**Cum funcționează.** Cu `userVerification: "required"`, autentificatorul cere deblocarea locală (Face ID, amprentă sau PIN/cod al dispozitivului) înainte să semneze, și setează flagul `UV=1` în `authenticatorData`, care e semnat. Biometria nu părăsește niciodată telefonul: site-ul primește doar bitul.

**Ce dovedește.** Că **cineva care cunoaște codul sau are biometria înregistrată pe acel dispozitiv** a aprobat acum. Nu dovedește că a fost biometrie (poate fi PIN-ul), nici că e un om viu „acum” (biometria e înregistrată de proprietar, care poate fi oricine), nici identitatea. Flagul vine de la autentificator: fără atestare, nu poți ști că un autentificator software nu l-a setat singur.

**Suport tehnic.** Un singur parametru WebAuthn, în toate browserele care suportă passkeys. Nu cere server suplimentar față de Testul 1.

**Beneficii / Pro**
- Cost de implementare aproape zero.
- Pe un telefon real, cere o **interacțiune fizică** (privire spre cameră, deget pe senzor), ceea ce adaugă un pas uman simplu la fiecare test.
- Confidențialitate excelentă: zero date biometrice la noi.

**Contra / Limitări**
- Nu poate fi folosit ca test de sine stătător. E doar un modificator al Testului 1.
- Fallback-ul pe PIN e intenționat, ca să nu fie excluși oamenii, dar îl face automatizabil pe telefoane rootate sau prin autentificatoare software.
- Flagurile `UP`/`UV` au fost raportate și ca `false` în fluxuri automate ale Apple (de exemplu „automatic passkey upgrade”), deci serverul trebuie să le trateze explicit.

**Cum poate fi ocolit.** Autentificator software care raportează `UV=1`: cost zero. Pe telefon real dintr-o fermă: PIN cunoscut, introdus automat (ADB pe Android, cost mic). Om plătit: apasă amprenta.

**Confidențialitate.** Cea mai bună din listă: nicio dată biometrică nu ajunge la noi. Nu intră sub art. 9 GDPR pentru operatorul site-ului, fiindcă biometria e procesată local de OS.

**Accesibilitate.** Bună, datorită fallback-ului pe PIN/cod. Biometria singură ar exclude persoanele cu amprente greu de citit sau cu diferențe faciale.

**Efort de implementare.** **[estimat] 0,5–1 oră** peste Testul 1: un parametru în `phone.js` și verificarea bitului UV în `shared.js`.

**Punctaj:** Anti-AI 2 · UX 4 · Fezabilitate web 5 · Confidențialitate 5 · Accesibilitate 4 · Efort 5 → **Total 25/30**
> Totalul e mare pentru că testul e ieftin și blând, nu pentru că e puternic. Valoarea lui anti-AI e mică luată singură.

---

## Test 5 — Android Play Integrity API și Apple App Attest / DeviceCheck (aplicație nativă)

**Cum funcționează.**
- **Play Integrity**: aplicația Android cere un token de integritate. Serverul nostru îl trimite la Google pentru decriptare și primește verdicte: `MEETS_BASIC/DEVICE/STRONG_INTEGRITY`, dacă aplicația e cea originală, licența și, opțional, „device recall” (câțiva biți per dispozitiv, păstrați de Google, în beta). Din mai 2025 toate integrările au trecut pe verdicte noi, care cer semnale **susținute de hardware**. Pe Android 13+, verdictul „strong” cere și **un patch de securitate recent**.
- **App Attest**: aplicația iOS generează o cheie în Secure Enclave (`DCAppAttestService.generateKey`), Apple o atestă (`attestKey`), iar apoi fiecare cerere poartă o aserțiune semnată (`generateAssertion`). Serverul poate cere de la Apple un **fraud risk metric**: numărul aproximativ de chei atestate pe acel dispozitiv în ~30 de zile, un semnal direct contra fermelor care refolosesc dispozitive. **DeviceCheck** oferă în plus 2 biți per dispozitiv, păstrați de Apple.

**Ce dovedește.** **Dispozitiv fizic real, nemodificat** (fără root sau jailbreak, în cazurile bune), plus că rulează aplicația noastră originală. Cu device recall sau DeviceCheck: **același dispozitiv** de-a lungul timpului, chiar după reinstalare. Nu dovedește corp viu sau identitate.

**Suport tehnic.** **Exclusiv aplicație nativă**, deci nu merge din browser. Google a propus o variantă web (*Web Environment Integrity*), dar a abandonat-o în noiembrie 2023 după critici masive. Singurul rest e un API îngust pentru WebView-uri media. Ambele cer **backend obligatoriu** (Google decriptează tokenul pe server, iar App Attest se verifică pe server).

**Beneficii / Pro**
- Cel mai puternic semnal de „telefon real, nealterat” disponibil azi pe scară largă.
- Ar face credibile datele de senzori, fiindcă vin de la un binar nealterat de pe un dispozitiv neemulat.
- Metricul de risc App Attest și device recall atacă direct modelul economic al fermelor (multe conturi pe același dispozitiv).

**Contra / Limitări**
- Cere aplicație în App Store / Play Store, cu publicare și review. Nu e realist într-un hackathon.
- Ne leagă de Google și Apple ca arbitri. Exclude Android fără Google Play (Huawei, GrapheneOS, LineageOS).
- Telefoanele rootate trec încă uneori de verdictele de bază cu module care falsifică atestarea. Verdictul „strong” e mult mai greu, dar a scăzut cu ~14,5% și pentru utilizatorii legitimi.

**Cum poate fi ocolit.**
- *Ferme de telefoane reale, nerootate*, controlate prin accesibilitate sau automatizare externă: trec de verificare. **[estimat]** 50–150 USD per dispozitiv, amortizat. Metricul de risc și device recall limitează câte conturi poate avea un dispozitiv, deci cresc costul per cont.
- *Root cu falsificarea atestării*: joc de-a șoarecele și pisica, cu verdictul „strong” greu de obținut.
- *Om plătit*: trece oricum.

**Confidențialitate.** Mai slabă: Google și Apple văd că aplicația noastră verifică dispozitivul. Device recall și DeviceCheck sunt identificatori persistenți ai dispozitivului (chiar dacă nu sunt expuși direct), deci ar fi nevoie de bază legală și informare GDPR. Google susține că verdictele noi sunt „low entropy”.

**Accesibilitate.** Exclude dispozitivele vechi fără patch-uri recente (adesea utilizatori cu venituri mici), Android fără Google și utilizatorii care nu vor să instaleze o aplicație.

**Efort de implementare.** **[estimat] 25–40+ ore**: o aplicație nativă nouă (sau un wrapper Capacitor/React Native), conturi de dezvoltator, backend pentru verificare și publicare. Nu se integrează în fișierele actuale. Ar înlocui `phone.html`/`phone.js`.

**Punctaj:** Anti-AI 4 · UX 3 · Fezabilitate web 1 · Confidențialitate 2 · Accesibilitate 2 · Efort 1 → **Total 13/30**

---

## Test 6 — Private Access Tokens / Privacy Pass (Apple) ca semnal anti-bot

**Cum funcționează.** Serverul răspunde cu un header `WWW-Authenticate: PrivateToken ...` (RFC 9577). Safari cere **atestatorului Apple** să confirme că dispozitivul e legitim (cu ajutorul Secure Enclave și al verificărilor de dispozitiv), apoi un **emitent** (de exemplu Cloudflare sau Fastly) emite un token cu semnătură oarbă. Site-ul verifică doar că tokenul e valid. Semnăturile sunt **nelegabile**: serverul nu poate recunoaște clientul în timp. Cloudflare Turnstile folosește aceste tokenuri ca unul dintre semnalele prin care decide dacă arată o provocare.

**Ce dovedește.** Că cererea vine de la **un dispozitiv Apple real, nealterat** (și, după unele surse, cu cont Apple ID logat, **[incert]**). Nu dovedește corp, nu dovedește că e același dispozitiv (fiind nelegabil prin design) și nici identitate.

**Suport tehnic.** Din browser, dar **doar Safari pe iOS 16+, iPadOS 16+ și macOS 13+**. Cloudflare a menționat că alți producători „vor urma”, dar nu am găsit suport în Chrome sau Firefox. **[incert]** Situația la sfârșitul lui 2026 nu a fost verificată. Cere control asupra headerelor HTTP și un emitent: practic **server** (middleware Vercel) sau integrare Turnstile, care cere verificare server-side cu cheie secretă.

**Beneficii / Pro**
- **UX perfect**: invizibil pentru utilizator.
- Confidențialitate exemplară: e un standard IETF construit tocmai ca să nu permită tracking.
- Bun ca semnal pozitiv care **scurtează testul** pentru utilizatorii Apple, în spiritul stratului de Reputație.

**Contra / Limitări**
- **Un agent AI care rulează pe un Mac real primește tokenuri**: dovada e „dispozitiv Apple”, nu „om”. Pentru amenințarea noastră principală (agenți AI în browser) valoarea e mică.
- Acoperă doar ecosistemul Apple. Ceilalți utilizatori nu primesc nimic, deci rămâne doar un semnal opțional.
- Nelegabil, deci nu ajută la Integritate (același om, același cont).

**Cum poate fi ocolit.** Mac-uri sau iPhone-uri reale folosite ca „generatoare” de tokenuri (inclusiv Mac-uri închiriate în cloud). **[estimat]** De la câțiva USD pe zi per Mac în cloud. Atestatorul aplică limitări de rată per dispozitiv (**[incert]**, detaliile nu sunt publice), ceea ce limitează volumul per dispozitiv.

**Confidențialitate.** Cea mai bună din categoria atestărilor: site-ul vede doar validitatea tokenului. Apple vede cererea de atestare, dar nu și site-ul (rolurile sunt separate prin design).

**Accesibilitate.** Nu exclude pe nimeni direct, fiind doar un bonus. Indirect, utilizatorii non-Apple au mai multă fricțiune.

**Efort de implementare.** **[estimat] 6–10 ore** prin Turnstile (widget în `index.html`, plus o funcție serverless Vercel pentru `siteverify`), deci **backend obligatoriu**. Implementarea directă a protocolului PAT cu un emitent propriu ar cere mult mai mult.

**Punctaj:** Anti-AI 2 · UX 5 · Fezabilitate web 2 · Confidențialitate 5 · Accesibilitate 3 · Efort 2 → **Total 19/30**

---

## Test 7 — Rezultatul senzorilor semnat cu o cheie din hardware (în locul HMAC)

**Cum funcționează.** Acesta e Testul 1 aplicat exact pe fluxul nostru. După testul de senzori, `phone.js` calculează `h = SHA-256("cc2|" + nonce + "|" + scor + "|" + hash(caracteristici senzori))` și apelează `navigator.credentials.get({ challenge: h, userVerification: "required" })`. Cheia passkey-ului (în Secure Enclave pe iOS, în TEE/StrongBox pe Android, **[incert]** depinde de dispozitiv și de furnizorul de passkey) semnează `authenticatorData ‖ SHA-256(clientDataJSON)`, iar clientDataJSON conține challenge-ul. Calculatorul refăce `h` din nonce-ul propriu și din scorul primit, apoi verifică semnătura cu cheia publică înregistrată la legare.

Variante analizate:
- **WebCrypto cu cheie non-extractabilă** (`generateKey(..., extractable:false)` în IndexedDB): **nu** e susținută de hardware în browsere, ci e doar o cheie software care nu poate fi exportată prin API. E mai bună decât HMAC (asimetrică, fără secret în QR), dar fără garanții hardware.
- **Extensia WebAuthn PRF**: derivă un secret de 32 B legat de autentificator, dar octeții trec prin memoria JavaScript, deci nu oferă o garanție reală de non-extractabilitate.
- **Cheie Keystore/StrongBox cu Key Attestation sau Secure Enclave cu App Attest**: singura variantă cu cheie *nesincronizată* și *atestată*, dar cere **aplicație nativă** (vezi Testul 5).

**Ce dovedește.** Că **rezultatul exact** (scor și caracteristici, legate de nonce) a fost aprobat de deținătorul credențialei legate, cu interacțiune locală. Elimină falsificarea și reutilizarea codului. **Nu** dovedește că senzorii au fost reali: cheia semnează orice îi dă JavaScript-ul, iar un emulator cu passkey real poate trimite date de senzori sintetice.

**Suport tehnic.** Din browser (WebAuthn pe Safari iOS și Chrome Android). Calculatorul verifică cu `crypto.subtle.verify("ECDSA", ...)`. Server: recomandat pentru challenge, dar demonstrația poate rula static, cu limita de la începutul documentului.

**Beneficii / Pro**
- Repară exact punctul slab declarat în README („secretul ajunge pe telefon prin QR”).
- Aceeași sesiune Face ID / amprentă adaugă și UV (Testul 4) fără pas suplimentar.
- Reutilizează integral logica de nonce existentă: nonce nou la fiecare test, deci un cod vechi nu poate fi refolosit.
- Se combină natural cu Testul 2: aceeași verificare, alt canal.

**Contra / Limitări**
- **Problema canalului de întoarcere**: semnătura (~300–400 B) nu încape în 8 caractere. Soluțiile sunt un QR pe telefon scanat de webcam (fricțiune, cere cameră pe laptop), un releu serverless (backend) sau Testul 2 (hybrid inițiat de laptop).
- Passkey sincronizat: aceeași limită ca la Testul 1.
- Nu e o atestare a senzorilor. Pentru „senzorii au fost reali” e nevoie de cod nativ verificat prin Play Integrity / App Attest.

**Cum poate fi ocolit.** Emulator sau telefon rootat cu passkey legitim și date de senzori sintetizate: **[estimat]** efort mediu (zile de dezvoltare), apoi cost marginal mic. Autentificator software din start (fără atestare): cost zero la legare, dacă atacatorul controlează legarea. Om plătit: ține telefonul și aprobă, la fel ca acum.

**Confidențialitate.** Bună. Se transmit doar scorul și un hash al caracteristicilor, nu datele brute de senzori. Cheia e per site.

**Accesibilitate.** La fel ca Testul 1. În plus, varianta cu webcam exclude laptopurile fără cameră.

**Efort de implementare.** **[estimat] 6–10 ore**, inclusiv Testul 1:
- `shared.js`: `makeCode`/`verifyCode` devin `buildChallenge()` și `verifySignedResult()` (ECDSA, DER→raw, CBOR minimal pentru cheia COSE). HMAC rămâne ca fallback de simulare.
- `phone.js`: `create()` la legare, `get()` după test, afișarea rezultatului ca QR (`vendor/qrcode.min.js` există deja).
- `app.js`: `profile.phone = { credId, publicKey, ... }`, plus scanare QR prin webcam (bibliotecă nouă în `vendor/`) sau apel hybrid.
- `phone.html` / `index.html`: butoane și mesaje.
- Fără backend pentru demo. Cu backend pentru producție.

**Punctaj:** Anti-AI 3 · UX 4 · Fezabilitate web 4 · Confidențialitate 4 · Accesibilitate 3 · Efort 3 → **Total 21/30**

---

## Tabel comparativ

| # | Test | Ce dovedește în principal | Browser? | Backend? | Anti-AI | UX | Fezab. web | Confid. | Accesib. | Efort | **Total** |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 4 | UV biometric (Face ID / amprentă / PIN) | interacțiune locală pe dispozitiv | da | nu (în plus față de T1) | 2 | 4 | 5 | 5 | 4 | 5 | **25** |
| 1 | Passkey pe telefonul legat | același deținător al credențialei | da | recomandat | 2 | 4 | 5 | 4 | 3 | 4 | **22** |
| 7 | Rezultat senzori semnat cu cheie hardware | rezultatul exact, aprobat de deținător | da | recomandat | 3 | 4 | 4 | 4 | 3 | 3 | **21** |
| 2 | Hybrid QR + BLE de pe laptop | **proximitate** telefon ↔ calculator | da (BT pe laptop) | recomandat | 3 | 3 | 4 | 4 | 2 | 4 | **20** |
| 6 | Private Access Tokens (Apple) | dispozitiv Apple real | doar Safari/Apple | da | 2 | 5 | 2 | 5 | 3 | 2 | **19** |
| 3 | Atestare WebAuthn „direct” | model hardware (rar disponibil) | da, dar „none” pe consumer | da | 2 | 4 | 2 | 3 | 2 | 2 | **15** |
| 5 | Play Integrity / App Attest | dispozitiv real, nealterat, același dispozitiv | **nu**, aplicație nativă | da | 4 | 3 | 1 | 2 | 2 | 1 | **13** |

> Punctajele sunt judecăți proprii, cu ponderi egale. Un total mare nu înseamnă protecție mare: UV are cel mai mare total pentru că e ieftin și blând, iar Play Integrity / App Attest, cel mai puternic semnal anti-fermă, are cel mai mic total din cauza efortului și a dependenței de aplicația nativă. **Niciun test din listă nu dovedește un corp viu.** Asta rămâne treaba testelor de senzori existente.

---

## Recomandarea mea

**1. Test 7 + Test 4 (o singură implementare): rezultatul senzorilor semnat cu passkey-ul telefonului, cu `userVerification: "required"`.** Repară exact punctul slab declarat (secretul HMAC din QR), costă în jur de o zi de lucru și păstrează arhitectura actuală (nonce per test, telefon legat). Fluxul ar fi: tremur 4 s → 3 comenzi aleatorii → consecvență giroscop↔orientare → Face ID → semnătură peste `nonce ‖ scor ‖ hash(caracteristici)`. Senzorii aduc dovada de **corp**, iar semnătura aduce dovada că e **același telefon legat** și că rezultatul n-a fost modificat. Păstrați simularea HMAC ca fallback pentru demo fără telefon.

**2. Test 2 (hybrid) ca pas de „prezență lângă calculator”, folosit doar la scoruri incerte sau la alarme de Integritate.** E singurul semnal care leagă fizic telefonul de laptopul de pe care se face login, deci face mult mai scumpă externalizarea către un om plătit aflat în altă parte. Bonus practic: rezolvă canalul de întoarcere fără webcam. Combinație concretă: telefonul afișează codul de 8 caractere după testul de senzori, iar laptopul face `get()` hybrid cu challenge = `SHA-256(nonce ‖ cod)`. Din cauza fricțiunii (Bluetooth, al doilea QR), nu l-aș pune în fluxul implicit.

**3. (Doar ca direcție pentru producție, nu pentru hackathon) Test 5: aplicație nativă cu Play Integrity / App Attest.** E singura cale prin care **datele de senzori** devin credibile (binar nealterat, dispozitiv neemulat) și prin care metricul de risc App Attest și device recall limitează numărul de conturi per dispozitiv. Merită menționat în pitch ca „pasul următor”, cu costurile de confidențialitate și accesibilitate asumate.

**Ce n-aș face:** atestarea „direct” (Testul 3), fiindcă pe iPhone și Android de consum întoarce „none”, și PAT (Testul 6) ca test principal, fiindcă un agent AI pe un Mac real trece de el. PAT poate fi cel mult un semnal pozitiv care scurtează testul.

**Mesaj onest pentru juriu:** hardware-ul securizat face atacul **mai scump per cont** (un telefon fizic, lângă calculator, cu aprobare locală), dar nu poate distinge singur un om de un agent AI care controlează un dispozitiv real. De aceea îl combinăm cu testele de corp și de comportament, nu îl folosim în locul lor. Iar fără backend, toate verificările rămân demonstrative.

---

## Surse

**WebAuthn, passkeys, atestare**
- W3C, *Web Authentication Level 3* (Recommendation): https://www.w3.org/TR/webauthn/
- web.dev, *Simpler WebAuthn feature detection with getClientCapabilities()*: https://web.dev/articles/webauthn-client-capabilities
- MDN, `PublicKeyCredential.getClientCapabilities()`: https://developer.mozilla.org/docs/Web/API/PublicKeyCredential/getClientCapabilities_static
- Apple Developer Forums, AAGUID / atestare passkeys iCloud Keychain: https://developer.apple.com/forums/thread/739004 și https://developer.apple.com/forums/thread/726208
- FIDO dev group, Apple „apple” attestation → „none” la lansare: https://groups.google.com/a/fidoalliance.org/g/fido-dev/c/YOlzLJC-FVc
- FIDO dev group, *Details on Google's implementation of passkeys* (fără atestare inițial, devicePubKey): https://groups.google.com/a/fidoalliance.org/g/fido-dev/c/nhpxExcofb8
- W3C public-webauthn-adoption, Adam Langley (Google), 2022: https://lists.w3.org/Archives/Public/public-webauthn-adoption/2022Jun/0001.html
- Android Developers, *Create a passkey* (exemple cu `attestation: "none"`): https://developer.android.com/identity/passkeys/create-passkeys
- Google, *Security of passkeys in Google Password Manager*: https://developers-jp.googleblog.com/2022/11/security-of-passkeys.html
- Apple, *About the security of passkeys*: https://support.apple.com/en-gb/102195
- Apple Platform Deployment, *Passkey Attestation* pe dispozitive gestionate: https://support.apple.com/en-au/guide/deployment/depd218e61b5/web
- Apple, *Managed Device Attestation*: https://support.apple.com/en-za/guide/deployment/managed-device-attestation-dep28afbde6a/1/web/1.0
- WWDC23, *Deploy passkeys at work*: https://developer.apple.com/videos/play/wwdc2023/10263/
- FIDO dev group, flaguri UP/UV false la Apple Automatic Passkey Upgrade: https://groups.google.com/a/fidoalliance.org/g/fido-dev/c/WAaopDGjgaI
- MojoAuth, *WebAuthn Attestation: Why "none" is the right default* (sursă secundară, vendor): https://mojoauth.com/blog/webauthn-attestation-why-none-is-the-right-default.md

**Hybrid / cross-device**
- FIDO Alliance, *Proximity Exchange Protocol v1.0* (working draft, 2026): https://fidoalliance.org/specs/hybrid/proximity-exchange-protocol-v1.0-wd-20260717.pdf
- Yubico, *CTAP 2.3* (tunel WebSocket în CTAP 2.2 hybrid): https://developers.yubico.com/CTAP/CTAP2.3.html
- Yubico, *High assurance hybrid flows*: https://developers.yubico.com/WebAuthn/Concepts/Hybrid_Flows/High_assurance_hybrid_flows/
- Thales, *Hybrid transport*: https://thalesdocs.com/oip/fido2-sdk/fido2-sdk-hybrid-transport/index.html
- Corbado, *WebAuthn passkey QR code* și *Why Bluetooth is used* (surse secundare, vendor): https://www.corbado.com/blog/webauthn-passkey-qr-code și https://www.corbado.com/blog/webauthn-passkey-qr-code/why-bluetooth-used-no-passkey-transmission

**PRF / chei în browser**
- Yubico, *Developer's Guide to PRF*: https://developers.yubico.com/WebAuthn/Concepts/PRF_Extension/Developers_Guide_to_PRF.html
- W3C issue #1895, CryptoKey non-extractabil din PRF (propunere): https://lists.w3.org/Archives/Public/public-webauthn/2023Jun/0000.html

**Play Integrity / App Attest / Web Environment Integrity**
- Android Developers, *Improved verdicts in Android 13 and later devices*: https://developer.android.com/google/play/integrity/improvements
- Android Developers Blog, *Making the Play Integrity API faster, more resilient, and more private* (dec. 2024): https://android-developers.googleblog.com/2024/12/making-play-integrity-api-faster-resilient-private.html
- Apple, *Establishing your app's integrity*: https://developer.apple.com/documentation/devicecheck/establishing-your-app-s-integrity
- Apple, *Assessing fraud risk*: https://developer.apple.com/documentation/devicecheck/assessing-fraud-risk
- Apple, *DCAppAttestService*: https://developer.apple.com/documentation/devicecheck/dcappattestservice
- WWDC21, *Mitigate fraud with App Attest and DeviceCheck*: https://developer.apple.com/wwdc21/10244
- Bibliotecă server App Attest (referință): https://github.com/veehaitch/devicecheck-appattest
- Android Developers Blog, *Increasing trust for embedded media* (abandonarea WEI, nov. 2023): https://android-developers.googleblog.com/2023/11/increasing-trust-for-embedded-media.html
- Wikipedia, *Web Environment Integrity*: https://en.wikipedia.org/wiki/Web_Environment_Integrity

**Private Access Tokens / Privacy Pass**
- Cloudflare, *Private Access Tokens: eliminating CAPTCHAs on iPhones and Macs*: https://blog.cloudflare.com/eliminating-captchas-on-iphones-and-macs-using-new-standard
- WWDC22, *Replace CAPTCHAs with Private Access Tokens*: https://developer.apple.com/videos/play/wwdc2022/10077/
- RFC 9577, *The Privacy Pass HTTP Authentication Scheme*: https://www.rfc-editor.org/rfc/rfc9577.html
- Cloudflare, documentație Privacy Pass: https://developers.cloudflare.com/privacy-pass/
- Fastly, *Private Access Tokens: A CAPTCHA-less future*: https://www.fastly.com/blog/private-access-tokens-stepping-into-the-privacy-respecting-captcha-less

> **Note de incertitudine:** (1) N-am găsit documentație Google din 2025–2026 despre un eventual nou format de atestare pentru passkey-urile sincronizate. (2) Starea extensiei `devicePubKey` (anunțată de Google în 2022) e neclară: **[incert]**, posibil retrasă din specificație. (3) Versiunile minime exacte pentru hybrid pe Windows/Firefox și suportul PAT în afara Safari nu au fost confirmate. (4) Toate costurile de atac și orele de implementare sunt estimări proprii.
