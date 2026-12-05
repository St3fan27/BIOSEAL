# 05 – Teste fizice de proximitate, audio și atingere (telefon ↔ calculator ↔ om)

> Context: prototipul „Consciousness CAPTCHA” are deja un telefon legat de cont (QR + secret) care face tremur fiziologic (4 s nemișcat), 3 comenzi aleatorii de înclinare și verificarea consecvenței giroscop ↔ orientare. Rezultatul e semnat HMAC și ajunge pe calculator ca un cod de 8 caractere tastat de om. Aplicația e statică (HTML/JS, fără backend), în `anti-ai-captcha/` (`index.html`, `app.js`, `phone.html`, `phone.js`, `shared.js`).
>
> Întrebarea acestui document: **ce teste fizice suplimentare (sunet, radio, vibrație, atingere) ar dovedi că telefonul e lângă calculator, că îl ține un om și că omul se uită la ecranul calculatorului?** Și ce merge realist dintr-un browser.

**Convenții.** `[verificat]` = susținut de o sursă din secțiunea „Surse”. `[estimat]` = estimarea mea, fără măsurători. `[incert]` = sursele se contrazic sau sunt vechi, trebuie testat pe dispozitive reale. Orele de implementare sunt estimate pentru o persoană care cunoaște deja codul prototipului.

**Ce nu poate dovedi niciun test de aici:** că omul nu e plătit de altcineva (fermă de rezolvatori). Testele fizice ridică prețul atacului, dar un om real cu telefon real lângă calculator trece toate testele, indiferent pentru cine lucrează. Asta e deja menționat în README, la „Limitări”.

---

## 1. Cod acustic între laptop și telefon (audibil sau aproape ultrasonic)

**Cum funcționează.** Laptopul generează un nonce aleator (de exemplu 6–8 octeți) și îl redă prin difuzor ca semnal FSK de ~1–2 s (Web Audio `OscillatorNode` sau biblioteca ggwave). Telefonul ascultă cu `getUserMedia`, decodează nonce-ul și îl include în mesajul semnat HMAC. Varianta inversă: telefonul *emite* rezultatul semnat, iar laptopul îl ascultă, deci **nu mai trebuie tastat codul de 8 caractere**. Cele două direcții împreună formează un schimb provocare–răspuns de ~3–4 s.

**Ce dovedește.** Prezența telefonului **în aceeași cameră** cu calculatorul, *acum*, cu un dispozitiv fizic real (difuzor + microfon). Nu dovedește corpul viu și nici identitatea.

**Suport tehnic.**
- `getUserMedia` și Web Audio există în Chrome, Edge, Firefox și Safari (inclusiv iOS), doar în context securizat (HTTPS), cu permisiunea microfonului. Pe iOS sunetul pornește doar după un gest al utilizatorului (tap). Sunt fapte standard ale platformei, documentate pe MDN.
- **Filtrele audio ale browserului sunt principala problemă.** Constrângerile `echoCancellation`, `noiseSuppression` și `autoGainControl` trebuie puse pe `false`. Un raport WebKit (2018) spune că Safari tăia conținutul de 18 kHz chiar și cu `echoCancellation: false`, în timp ce Chrome îl păstra `[verificat, dar vechi → incert azi]`. Chrome nu mai atinge suprimarea de zgomot hardware dacă echo cancellation e oprit `[verificat]`.
- Banda 18–20 kHz merge pe multe laptopuri și telefoane (eșantionare ≥ 44,1 kHz), dar răspunsul în frecvență al hardware-ului e neuniform în zona asta `[verificat, arXiv 2103.11261]`.
- Biblioteca ggwave (C++/WASM, are pachet npm și exemplu web) transmite aproximativ 8–16 octeți/s, în modurile audibil și ultrasonic, cu corecție de erori Reed-Solomon `[verificat]`. 8–16 B/s ajung pentru un nonce + un MAC trunchiat.
- Nu cere aplicație nativă.

**Pro.**
- Înlocuiește tastarea codului, partea cea mai neplăcută a fluxului actual.
- Leagă temporal și spațial cele două dispozitive: nonce-ul există doar pe laptop, doar acum.
- Nu are nevoie de backend: nonce-ul pleacă de pe laptop și se întoarce semnat la laptop.
- Folosește hardware pe care îl are toată lumea.

**Contra / Limitări.**
- Ultrasunetele ajung slab prin difuzoarele ieftine de laptop. Pe Safari/iOS pot fi filtrate `[incert]`. Varianta **audibilă** (un „ciripit” de 1–2 s) e mult mai robustă, dar se aude.
- Zgomotul ambiental, căștile Bluetooth conectate la laptop (sunetul nu mai iese din difuzor) și volumul dat la zero strică testul.
- Direcția telefon → laptop cere permisiunea de microfon **și pe calculator**, iar multe desktopuri nu au microfon.
- Sunt necesare un fallback (tastarea codului rămâne) și un ecran care explică de ce cerem microfonul.

**Cum poate fi ocolit.**
- **Relay audio prin internet:** atacatorul pune lângă laptopul-bot un microfon și trimite sunetul (WebRTC) către un telefon aflat în altă parte, unde un om face testul. Costul e mic (două dispozitive + un apel), deci testul **nu oprește un atacator hotărât**. Ce ajută: (a) o fereastră de timp strânsă (relay-ul adaugă de obicei zeci sau sute de ms `[estimat]`); (b) ultrasunetele trec mai greu prin codecurile de apel optimizate pentru voce `[incert, de testat; Opus la 48 kHz poate transmite banda]`.
- **Emulator / bot fără telefon:** nu poate răspunde fără să emită și să recepționeze sunet real în camera laptopului, dar un bot software poate injecta direct semnalul într-un microfon virtual de pe același calculator. Combinat cu senzorii telefonului (tremur, comenzi), atacul software pur devine scump.
- **Om plătit cu telefon lângă calculator:** trece. Costul e cel al fermelor de rezolvatori.

**Confidențialitate.** Microfonul e activ doar câteva secunde. Procesarea se face local (decodare FSK, nu înregistrare de vorbire), iar nimic nu pleacă din dispozitiv. Totuși, permisiunea „microfon” sperie utilizatorii, iar un site care o cere des devine suspect. Ultrasunetele au reputație proastă: au fost folosite pentru urmărire cross-device (de aici SoniControl, un „firewall ultrasonic”, arXiv 1807.07617) `[verificat]`. Recomand modul audibil, ca utilizatorul să știe ce se întâmplă.

**Accesibilitate.** Utilizatorii surzi nu sunt dezavantajați: nu trebuie să audă nimic, dispozitivele „vorbesc” între ele. Nici utilizatorii muți nu sunt dezavantajați. Poate deranja persoanele cu hiperacuzie sau implanturi cohleare (modul audibil) `[estimat]`. Nu cere efort motor.

**Efort în prototip.** ~6–10 ore `[estimat]`. Fișiere: `vendor/ggwave.js` (nou) sau un modem FSK scris de mână (~150 de rânduri), `app.js` (emitere nonce, ascultare răspuns), `phone.js` (ascultare, includerea nonce-ului în HMAC, emitere), `shared.js` (formatul mesajului), `index.html`/`phone.html` (butoane, stări). Riscul principal e calibrarea pe dispozitive reale, nu codul.

**Punctaj.** Anti-AI 3 · UX 4 · Fezabilitate web 3 · Confidențialitate 3 · Accesibilitate 4 · Efort 3 → **Total 20/30**

---

## 2. Comparare de sunet ambiental (stil „Sound-Proof”)

**Cum funcționează.** Ambele dispozitive înregistrează simultan 2–3 s de zgomot ambiental, calculează o amprentă (energie pe benzi de frecvență în timp) și o compară. Dacă amprentele se corelează, dispozitivele sunt în aceeași cameră. Sistemul publicat Sound-Proof (USENIX Security 2015) face asta fără nicio acțiune din partea utilizatorului `[verificat]`.

**Ce dovedește.** Proximitatea dintre telefon și calculator. Nimic despre corp sau identitate.

**Suport tehnic.** Aceleași API-uri ca la testul 1 (`getUserMedia`, HTTPS, permisiune), plus microfon pe **ambele** dispozitive. Problema reală e alta: amprentele trebuie aduse în același loc și sincronizate la sub o secundă. Fără backend, nu există un canal telefon → laptop, în afară de codul tastat sau de canalul acustic de la testul 1.

**Pro.** Zero fricțiune pentru utilizator. Studiul autorilor l-a găsit mai ușor de folosit decât alternativele testate `[verificat]`.

**Contra / Limitări.** O cameră foarte liniștită nu dă semnal. Are nevoie de server sau de un canal de sincronizare. Studiul presupune un atacator la distanță, nu unul aflat în aceeași cameră `[verificat]`.

**Cum poate fi ocolit.** Un sondaj ulterior notează că amprenta ambientală e „ușor de modificat” și „previzibilă”: atacatorul poate reda sunet cunoscut în ambele locații `[verificat, arXiv 2001.02877]`. Relay-ul audio funcționează la fel ca la testul 1. Costul atacului e mic.

**Confidențialitate.** E mai invaziv decât testul 1: se înregistrează **orice** se aude în cameră, inclusiv conversații, chiar dacă doar ca amprentă. Conform GDPR trebuie justificat foarte bine.

**Accesibilitate.** Foarte bună: nu cere nicio acțiune.

**Efort în prototip.** ~12–16 ore `[estimat]`. Fără backend, ar trebui transmisă amprenta prin canalul acustic de la testul 1, deci îl presupune pe acesta. Fișiere: `app.js`, `phone.js`, `shared.js`.

**Punctaj.** Anti-AI 2 · UX 5 · Fezabilitate web 2 · Confidențialitate 2 · Accesibilitate 5 · Efort 2 → **Total 18/30**

---

## 3. Citirea cu voce tare a unei fraze aleatorii

**Cum funcționează.** Laptopul afișează o frază generată aleator (de exemplu 5 cuvinte dintr-o listă). Utilizatorul o citește în microfonul telefonului. Se verifică (a) că textul rostit corespunde (Web Speech API sau un model local) și (b) că vocea seamănă cu cea înregistrată la înrolare (opțional).

**Ce dovedește.** În teorie: un om viu care vorbește acum și vede ecranul laptopului. Cu verificarea de voce: identitate. **În practică, în 2026, nu mai dovedește în mod fiabil niciuna dintre ele** (vezi „Cum poate fi ocolit”).

**Suport tehnic.** Înregistrarea merge peste tot (`getUserMedia`, HTTPS). Recunoașterea vorbirii (`SpeechRecognition`) e disponibilă inegal: în Chrome trimite audio la serverele Google, iar pe alte browsere lipsește sau e parțială `[incert, nu am verificat tabelul de suport în această sesiune]`. Verificarea vocii (speaker verification) cere un model ML. Fără backend, ar trebui rulat un model WASM în browser, ceea ce e greu.

**Pro.** E intuitiv („citește fraza”). Fraza aleatorie împiedică înregistrările pregătite dinainte.

**Contra / Limitări.** Cere spațiu liniștit și privat (nu merge în birou sau în transport). Accentele și limba română reduc acuratețea recunoașterii `[estimat]`.

**Cum poate fi ocolit.** Clonarea vocii e ieftină: furnizori comerciali spun că pot clona o voce din câteva secunde de audio (afirmație de vânzător) `[verificat ca afirmație, nu ca benchmark]`. Jurnaliștii au trecut de autentificarea vocală a unor bănci cu voci clonate încă din 2023, iar OpenAI le-a recomandat public băncilor să renunțe la autentificarea prin voce `[verificat, presa de specialitate]`. Un TTS în timp real citește orice frază aleatorie în sub o secundă. **Pentru un AI acesta e unul dintre cele mai ușoare teste din listă.** Costul atacului e de la zero la câțiva dolari pe lună.

**Confidențialitate.** E cel mai slab punct: **vocea e dată biometrică** (GDPR art. 9, categorie specială când e folosită pentru identificare). Stocarea unei amprente vocale cere consimțământ explicit, criptare și o evaluare de impact (DPIA). Chiar și fără stocare, Web Speech din Chrome trimite audio la un terț.

**Accesibilitate.** Exclude persoanele mute, cu bâlbâială sau cu tulburări de vorbire și pe cele care nu pot vorbi în locul în care se află. Persoanele surde pot citi, dar unele au vorbire atipică, deci pot avea rate mari de respingere.

**Efort în prototip.** ~5 ore pentru „citește + transcriere Web Speech” (doar Chrome). Peste 20 de ore pentru verificarea vocii `[estimat]`. Fișiere: `phone.js`, `phone.html`, `app.js`.

**Punctaj.** Anti-AI 1 · UX 3 · Fezabilitate web 3 · Confidențialitate 1 · Accesibilitate 1 · Efort 3 → **Total 12/30**

---

## 4. Bluetooth Low Energy: Web Bluetooth sau passkey cross-device (WebAuthn „hybrid”)

**Cum funcționează.**
- **(a) Web Bluetooth direct:** laptopul caută telefonul prin BLE și citește o caracteristică GATT care conține un token. Problemă: Web Bluetooth poate face browserul doar **central** (client). Telefonul nu poate *advertiza* un serviciu GATT dintr-o pagină web, deci varianta browser ↔ browser nu funcționează fără aplicație nativă pe telefon `[estimat, pe baza designului API-ului; de confirmat]`.
- **(b) WebAuthn hybrid (fostul caBLE):** laptopul cere o semnătură cu un passkey. Browserul arată un QR, telefonul îl scanează, iar înainte de tunelul criptat telefonul emite o reclamă BLE pe care laptopul trebuie să o recepționeze. Asta e o verificare de proximitate făcută de sistemul de operare `[verificat]`. Aplicația web nu atinge Bluetooth: apelează doar `navigator.credentials.get()`.

**Ce dovedește.** (b) dovedește un **dispozitiv fizic real** cu cheie hardware (secure enclave), aflat în raza BLE a laptopului (câțiva metri), plus prezența utilizatorului prin deblocarea biometrică sau cu PIN pe telefon. Nu dovedește un corp care tremură, dar leagă contul de un dispozitiv concret mult mai bine decât secretul din QR folosit acum, pe care README-ul îl recunoaște ca punct slab.

**Suport tehnic.**
- Web Bluetooth: doar Chrome/Edge (desktop + Android). **Nu există în Safari/iOS și nici în Firefox**: WebKit invocă politica anti-fingerprinting, iar Mozilla are poziție negativă `[verificat]`. Pe iOS există doar browsere terțe (Bluefy) sau extensii.
- WebAuthn hybrid: funcționează pe Chrome, Edge și Safari, cu telefoane Android și iPhone, din browser, fără aplicație `[verificat ca mecanism; matricea exactă de suport e incertă]`. Cere HTTPS, Bluetooth pornit pe ambele dispozitive și un *relying party ID* (domeniu). FIDO lucrează la un succesor, „Proximity Exchange Protocol” (draft 2026) `[verificat, draft]`.

**Pro.**
- (b) e exact recomandarea „passkey / WebAuthn cu atestare hardware” din README, cu proximitatea inclusă.
- E un standard industrial, cu UX cunoscut și cu rezistență reală la phishing.

**Contra / Limitări.**
- Bluetooth oprit sau desktop fără Bluetooth înseamnă că testul cade.
- Fără backend, semnătura poate fi verificată doar în JS, local. Pentru demo e suficient, dar nu e securitate reală.
- Atestarea (dovada că cheia e într-un telefon real) e adesea „none” la passkey-urile sincronizate `[estimat]`.
- (a) e practic inutilizabil pentru scenariul nostru.

**Cum poate fi ocolit.**
- Relay BLE (prelungirea razei radio prin hardware dedicat) e posibil, dar cere echipament și pricepere `[estimat: zeci–sute de dolari + expertiză]`.
- Emulatorul nu are secure enclave, deci nu trece dacă se cere atestare.
- Omul plătit, cu telefonul lui lângă laptop, trece: passkey-ul dovedește dispozitivul, nu intenția.
- Un bot nu poate face scanarea QR + BLE fără un telefon fizic aflat lângă laptop.

**Confidențialitate.** Bună: nu există biometrie transmisă (amprenta sau fața rămân pe telefon) și nici microfon. Bluetooth expune puțin; WebKit refuză Web Bluetooth tocmai din motive de fingerprinting `[verificat]`, dar hybrid nu are această problemă.

**Accesibilitate.** Bună: deblocarea telefonului se face cum e obișnuit utilizatorul (Face ID, amprentă, PIN, cititor de ecran). Scanarea QR poate fi grea pentru nevăzători.

**Efort în prototip.** (b): ~6–10 ore pentru demo `[estimat]`. Pașii: înrolare `navigator.credentials.create()` în `app.js`, la „Leagă un telefon”; verificare `get()` cu verificarea semnăturii ES256 prin WebCrypto în `shared.js`; ajustări în `index.html`. Cere domeniu HTTPS fix (Vercel). (a): nu se recomandă.

**Punctaj** (pentru varianta b). Anti-AI 4 · UX 4 · Fezabilitate web 3 · Confidențialitate 4 · Accesibilitate 4 · Efort 2 → **Total 21/30**

---

## 5. UWB (Ultra-Wideband): distanță precisă telefon ↔ laptop

**Cum funcționează.** Două dispozitive cu cip UWB își măsoară distanța (cu precizie de ordinul centimetrilor) și, pe iPhone, direcția, prin timpul de zbor al impulsurilor radio. Testul ar cere ca telefonul să fie la cel mult ~1 m de laptop.

**Ce dovedește.** Proximitate fizică foarte precisă și greu de falsificat prin relay (timpul de zbor nu poate fi scurtat). Dispozitiv real.

**Suport tehnic.** **Doar nativ.** Pe iOS e framework-ul Nearby Interaction, accesat din aplicație. Plugin-urile Capacitor declară platforma web ca „parțială”, iar metodele principale sunt doar pentru iOS `[verificat]`. Nu am găsit un API web pentru UWB în niciun browser `[incert: absența nu e confirmată explicit de W3C/Apple, dar nu există niciun draft cunoscut]`. Puține laptopuri au UWB.

**Pro.** E singurul test din listă care rezistă bine la relay. UX-ul e excelent când funcționează (zero acțiuni).

**Contra / Limitări.** Cere aplicație nativă pe telefon **și** laptop cu UWB (rar). Apple cere în ghiduri să nu fie singura cale de a face o acțiune `[verificat]`.

**Cum poate fi ocolit.** Teoretic, prin atacuri de distanță asupra protocolului (cercetare de nișă, scumpe). Practic, prin omul plătit care stă lângă laptop.

**Confidențialitate.** Bună: nu există biometrie. Datele de localizare sunt fine, dar rămân locale.

**Accesibilitate.** Foarte bună: nu cere acțiuni.

**Efort în prototip.** Nefezabil la hackathon: aplicație iOS sau Android nativă plus hardware UWB pe laptop, peste 40 de ore `[estimat]`. Merită doar menționat ca direcție pentru producție.

**Punctaj.** Anti-AI 5 · UX 4 · Fezabilitate web 1 · Confidențialitate 4 · Accesibilitate 5 · Efort 1 → **Total 20/30**

---

## 6. Tipar de vibrație aleator

**Cum funcționează.** Sunt trei variante:
- **(a)** Telefonul vibrează un tipar aleator (de exemplu „lung-scurt-scurt-lung”), iar omul îl reproduce prin atingeri pe ecranul telefonului sau prin taste pe laptop. Canalul haptic ajunge doar la cine ține telefonul în mână.
- **(b)** Accelerometrul propriu al telefonului „simte” vibrația comandată. Un emulator care inventează date de senzori ar trebui să sintetizeze și semnătura vibrației, sincronizată.
- **(c)** Telefonul e pus pe laptop, dar laptopurile nu au, de regulă, accelerometru accesibil din browser. Varianta asta pică.

**Ce dovedește.** (a): corp viu (simțul tactil) + dispozitiv real ținut în mână. (b): dispozitiv fizic real (nu emulator naiv).

**Suport tehnic.** `navigator.vibrate()` merge în Chrome pe Android. **Nu merge pe iOS în niciun browser**: WebKit nu l-a implementat niciodată și se opune formal `[verificat, raportul de implementare W3C]`. Firefox l-a eliminat în versiunea 129 (2024) `[verificat]`. Cere activare de către utilizator (sticky activation). Pe unele telefoane Android API-ul există, dar nu vibrează nimic `[verificat ca afirmație]`.

**Pro.** Nu cere microfon și nici biometrie. Canalul tactil e privat: cineva care se uită la ecran nu vede tiparul. Implementarea e simplă.

**Contra / Limitări.** Pierde aproximativ jumătate dintre utilizatori (iPhone). Tiparul simțit cere atenție, iar oamenii greșesc des `[estimat]`.

**Cum poate fi ocolit.** (a): omul plătit care ține telefonul trece. Un bot ar trebui să aibă telefonul real și să citească accelerometrul (b) ca să „simtă” tiparul, deci un script nativ pe telefon înrădăcinat (root) l-ar putea ocoli `[estimat: efort mediu, cost mic]`. (b) singur e slab: un atacator care controlează telefonul injectează date.

**Confidențialitate.** Excelentă: nu se colectează nimic sensibil.

**Accesibilitate.** Bună pentru surzi și nevăzători. Problematică la neuropatie periferică sau la deficiențe motorii fine (reproducerea ritmului).

**Efort în prototip.** ~3–4 ore `[estimat]`. Fișiere: `phone.js` (tipar, `vibrate`, captarea atingerilor, citirea accelerometrului deja prezentă), `phone.html`, `shared.js` (includerea scorului în HMAC). Pe iOS e nevoie de fallback.

**Punctaj.** Anti-AI 3 · UX 3 · Fezabilitate web 2 · Confidențialitate 5 · Accesibilitate 3 · Efort 4 → **Total 20/30**

---

## 7. Ritm de atingeri pe telefon sincronizat cu un stimul de pe laptop

**Cum funcționează.** Laptopul afișează un stimul cu ritm aleator (un cerc care pulsează la intervale neregulate de 300–900 ms, opțional cu un sunet). Utilizatorul atinge ecranul telefonului „în ritm” timp de ~5 s. Pe telefon se înregistrează momentele atingerilor (`touchstart`, cu `performance.now()`) **și** micro-șocul simultan din accelerometru, pe care fiecare atingere reală îl produce. Se verifică: (1) atingerile urmează tiparul aleator, pe care telefonul nu îl cunoaște dinainte, deci omul se uită la laptop; (2) întârzierea și variabilitatea sunt umane (timp de reacție/anticipare de ~150–250 ms, jitter de zeci de ms `[estimat, ordin de mărime din literatura de sincronizare senzorimotorie, necitată aici]`); (3) fiecare atingere are un vârf corespunzător în accelerometru.

**Ce dovedește.** **Corp viu** (sincronizare senzorimotorie cu jitter natural, micro-șocul fizic al degetului) + **om care vede ecranul calculatorului** + **dispozitiv real**. Proximitatea nu e dovedită strict (un stream video ar transmite stimulul), dar e implicată.

**Suport tehnic.** Funcționează peste tot: touch events + `DeviceMotionEvent` (deja folosit în prototip, cu permisiune pe iOS și HTTPS). Problema e sincronizarea ceasurilor. Telefonul nu știe când a pornit stimulul pe laptop. Soluție fără backend: tiparul e derivat din nonce-ul de sesiune, telefonul trimite *intervalele dintre atingeri* (independente de ceas), iar laptopul le compară cu intervalele stimulului, toleranța la decalaj fiind tratată prin cross-corelare. Comparația se face fie pe telefon (dacă primește tiparul prin QR sau audio), fie pe laptop (dacă primește intervalele prin cod sau audio).

**Pro.**
- Fricțiune mică: 5 s, aproape un joc.
- Nu cere niciun permis nou: senzorii de mișcare sunt deja ceruți.
- Legătura atingere ↔ accelerometru e greu de imitat de un emulator naiv.
- Implementarea folosește infrastructura existentă.

**Contra / Limitări.**
- Rezultatul trebuie adus pe laptop: fie mai lungește codul tastat, fie cere canalul acustic (testul 1).
- Pragurile pentru „ritm uman” trebuie calibrate pe oameni reali. Cele de acum ar fi euristice, ca restul prototipului.
- Latența afișajului diferă între dispozitive (60/120 Hz, Bluetooth audio cu întârzieri de 100–300 ms dacă se folosește sunet `[estimat]`).

**Cum poate fi ocolit.**
- **Bot cu telefon emulat:** trebuie să genereze atingeri cu jitter uman plus vârfuri de accelerometru coerente. E posibil, dar cere un model al semnalelor, deci cost mediu.
- **Om plătit la distanță care vede laptopul prin streaming video:** trece. Latența streamului (~100–500 ms `[estimat]`) poate fi compensată prin anticipare, pentru că ritmul e vizibil.
- **Robot fizic care atinge ecranul:** costă sute de dolari și nu are jitter uman fără efort suplimentar.

**Confidențialitate.** Foarte bună: intervale de timp și accelerații scurte, fără microfon, fără voce. Datele de ritm pot fi considerate comportamentale. Se aplică aceleași cerințe ca pentru restul amprentei comportamentale din README.

**Accesibilitate.** Medie. Stimulul trebuie oferit pe mai multe canale: vizual pentru surzi, audio pentru nevăzători, vibrație (Android) pentru surdo-nevăzători. Persoanele cu tremor sever, Parkinson sau paralizie cerebrală pot pica, deci e nevoie de cale alternativă. Ritmul poate fi lent și cu toleranță mare.

**Efort în prototip.** ~5–7 ore `[estimat]`. Fișiere: `app.js` + `index.html` (stimul generat din nonce, animație), `phone.js` + `phone.html` (pas nou după comenzile de înclinare, captarea atingerilor, potrivirea vârfurilor din accelerometru), `shared.js` (scor de ritm în payload-ul HMAC, același generator pseudo-aleator din seed pe ambele părți).

**Punctaj.** Anti-AI 3 · UX 4 · Fezabilitate web 5 · Confidențialitate 5 · Accesibilitate 3 · Efort 4 → **Total 24/30**

---

## 8. Presiunea și zona de contact a degetului (`Touch.force`, `radiusX/Y`)

**Cum funcționează.** În timpul oricărui pas cu atingeri (de exemplu testul 7), se citesc pasiv `touch.radiusX`, `radiusY`, `rotationAngle` și `force`. Un deget real are o zonă de contact de câțiva milimetri care variază de la o atingere la alta, crește la apăsare și scade la ridicare. Atingerile sintetice (CDP, `adb input tap`, emulatoare) au adesea valori constante, zero sau implicite `[estimat, comportament tipic; de verificat pe unelte concrete]`.

**Ce dovedește.** Semnal slab de **corp viu** (deget, nu stylus sau eveniment sintetic) și de dispozitiv real. Singur nu dovedește aproape nimic. E un semnal suplimentar, nu un test.

**Suport tehnic.** Caniuse arată `Touch.force` suportat în Safari iOS ≥ 10, Chrome Android, Samsung Internet și Firefox Android `[verificat]`. `radiusX` e marcat „Limited availability” (nu e Baseline) pe MDN, cu suport iOS ≥ 10 pe caniuse `[verificat]`. **Atenție:** „API prezent” nu înseamnă „valoare utilă”. Dacă hardware-ul nu detectează presiunea, `force` e mereu 0 (MDN) `[verificat]`. Pe iPhone fără 3D Touch (din seria 11 încoace) `force` e probabil 0 sau constant pentru deget, iar multe Android-uri raportează 1 sau valori aproximate `[incert, cunoscut din practică, nu verificat în această sesiune]`. Cea mai utilă e probabil `radiusX/Y` pe Android `[incert]`. Nu cere permisiuni.

**Pro.** Invizibil pentru utilizator (UX 5), fără permisiuni, se implementează în câteva rânduri, fără date sensibile.

**Contra / Limitări.** Valorile diferă enorm între modele și nu pot fi comparate între dispozitive. Pe multe telefoane sunt constante și pentru degete reale, ceea ce produce alarme false dacă testul e sever.

**Cum poate fi ocolit.** Ușor pentru cine știe: evenimentele sintetice pot primi orice `radiusX`/`force` (constructorul `Touch()` le acceptă `[verificat, MDN Touch()]`), iar instrumentele de automatizare pot seta valori aleatorii. Costul e aproape zero pentru un atacator informat. Prinde doar boții naivi.

**Confidențialitate.** Bună. Mărimea degetului e totuși o trăsătură fizică ușor identificatoare, deci nu se stochează brut.

**Accesibilitate.** Bună dacă e folosit doar ca semnal pozitiv („bonus”), nu ca motiv de respingere. Stylusul și protezele ar fi penalizate pe nedrept.

**Efort în prototip.** ~1–2 ore `[estimat]`. Fișiere: `phone.js` (colectare + variație), `shared.js` (un câmp în plus în payload).

**Punctaj.** Anti-AI 2 · UX 5 · Fezabilitate web 3 · Confidențialitate 4 · Accesibilitate 4 · Efort 5 → **Total 23/30**

---

## Tabel comparativ

| # | Test | Anti-AI | UX | Fezab. web | Confid. | Accesib. | Efort | **Total** | Ce dovedește în principal |
|---|---|---|---|---|---|---|---|---|---|
| 7 | Ritm de atingeri sincronizat cu laptopul | 3 | 4 | 5 | 5 | 3 | 4 | **24** | corp viu + vede ecranul laptopului |
| 8 | `Touch.force` / `radiusX` (pasiv) | 2 | 5 | 3 | 4 | 4 | 5 | **23** | deget real (semnal slab) |
| 4 | Passkey cross-device (WebAuthn hybrid, BLE) | 4 | 4 | 3 | 4 | 4 | 2 | **21** | dispozitiv real în raza BLE |
| 1 | Cod acustic laptop ↔ telefon | 3 | 4 | 3 | 3 | 4 | 3 | **20** | aceeași cameră, acum |
| 5 | UWB | 5 | 4 | 1 | 4 | 5 | 1 | **20** | proximitate precisă (doar nativ) |
| 6 | Tipar de vibrație | 3 | 3 | 2 | 5 | 3 | 4 | **20** | corp + telefon în mână (nu pe iOS) |
| 2 | Sunet ambiental (Sound-Proof) | 2 | 5 | 2 | 2 | 5 | 2 | **18** | aceeași cameră |
| 3 | Frază citită cu voce tare | 1 | 3 | 3 | 1 | 1 | 3 | **12** | aproape nimic (voce clonabilă) |

Notă: totalul pune criteriile pe picior de egalitate. Pentru un sistem anti-AI, coloana **Anti-AI** ar trebui să conteze mai mult. Cu pondere dublă pe Anti-AI, ordinea devine: 7 (27), 4 (25), 5 (25), 8 (25), 1/6 (23), 2 (20), 3 (13).

---

## Recomandarea mea

**1. Ritm de atingeri sincronizat (testul 7) + presiune/zonă de contact (testul 8) în același pas. Total 24 + 23.**
Este cea mai bună valoare pentru un hackathon. Folosește senzorii pe care prototipul îi cere deja, nu cere permisiuni noi, merge pe iOS și Android și adaugă exact ce lipsește acum: **legătura dintre omul care ține telefonul și ecranul calculatorului.** Tremurul și comenzile de înclinare dovedesc o mână. Ritmul dovedește că aceeași mână reacționează în timp real la ce apare pe laptop. Testul 8 vine gratis, colectat în timpul atingerilor, ca semnal pozitiv cu pondere mică (niciodată motiv de respingere). Efort total: ~6–8 ore.

**2. Canal acustic care înlocuiește codul de 8 caractere (testul 1). Total 20.**
Câștigul principal e de UX, nu de securitate: dispare tastarea codului, iar nonce-ul audio emis de laptop leagă temporal telefonul de această sesiune pe acest calculator. Propunerea concretă:
1. Laptopul emite nonce-ul (audibil, ~1 s, ggwave sau FSK propriu).
2. Telefonul îl include în HMAC alături de scorurile de tremur, comenzi și ritm.
3. Telefonul emite înapoi payload-ul semnat (MAC trunchiat la ~8 octeți), iar laptopul îl ascultă.
4. **Tastarea codului rămâne ca fallback** pentru desktopuri fără microfon, camere zgomotoase sau Safari, dacă filtrele tai semnalul.

Onest: relay-ul audio prin internet îl ocolește ieftin, deci nu trebuie prezentat ca „dovadă de proximitate” solidă. Trebuie testat pe 3–4 dispozitive reale înainte de demo. Recomand modul audibil, nu ultrasonic.

**3. Pentru producție: passkey cross-device (testul 4). Total 21.**
Înlocuiește secretul din QR, punctul slab recunoscut de README, cu o cheie hardware, iar proximitatea BLE e verificată de sistemul de operare, fără Web Bluetooth (care oricum nu există pe iOS). Pentru hackathon se poate face un demo minimal cu verificare locală, dar efortul (~6–10 ore) și dependența de un domeniu fix îl fac candidatul „dacă rămâne timp” sau „slide de viitor”.

**Ce nu recomand:** citirea cu voce tare (testul 3). Pentru un AI e cel mai ușor test din listă (TTS și clonare în timp real), e cel mai invaziv pentru confidențialitate (biometrie vocală, GDPR art. 9) și exclude persoanele mute sau cu tulburări de vorbire. Testul 2 (sunet ambiental) e elegant în literatură, dar fără backend e greu și se ocolește ușor. UWB și vibrația de pe iOS nu sunt disponibile din browser.

**Combinația propusă pentru demo** (~12–16 ore în total, `[estimat]`):
`laptop emite nonce audio → telefon: tremur 4 s → 3 comenzi de înclinare → 5 s de ritm sincronizat (+ radiusX pasiv) → HMAC(nonce, scoruri) → telefonul emite răspunsul audio → laptopul verifică (fallback: codul tastat)`.
Un atacator trebuie acum să aibă simultan: un telefon fizic (senzori coerenți), o mână umană (tremur, jitter de ritm), vedere în timp real asupra ecranului laptopului (ritm aleator) și acces acustic la camera laptopului (nonce). Fiecare piesă e ocolibilă separat, dar costul combinat e mult mai mare decât astăzi. Rămâne valabilă limitarea de bază: **un om plătit, cu telefon, lângă laptop trece tot.**

---

## Surse

- Web Bluetooth, starea implementării (WHATWG): https://raw.githubusercontent.com/whatwg/bluetooth/main/implementation-status.md
- Can I use – Web Bluetooth: https://caniuse.com/web-bluetooth
- Web Features Explorer – Web Bluetooth: https://web-platform-dx.github.io/web-features-explorer/features/web-bluetooth
- WebKit Bug 101034 (Web Bluetooth): https://bugs.webkit.org/show_bug.cgi?id=101034
- WebKit Bug 192932 – nu se poate dezactiva procesarea audio (filtru trece-jos): https://bugs.webkit.org/show_bug.cgi?id=192932
- Chrome – Disabling hardware noise suppression: https://developer.chrome.com/blog/disabling-hardware-noise-suppression/
- Comunicare aproape ultrasonică pe hardware de consum (arXiv 2103.11261): https://arxiv.org/pdf/2103.11261
- SoniControl – A Mobile Ultrasonic Firewall (arXiv 1807.07617): https://arxiv.org/pdf/1807.07617
- ggwave – bibliotecă data-over-sound: https://github.com/ggerganov/ggwave · npm: https://npmjs.com/package/ggwave
- Karapanos et al., Sound-Proof (USENIX Security 2015): https://www.usenix.org/conference/usenixsecurity15/technical-sessions/presentation/karapanos · https://arxiv.org/abs/1503.03790
- Short-Range Audio Channels Security: Survey (arXiv 2001.02877): https://arxiv.org/pdf/2001.02877
- Voice cloning vs. autentificarea vocală bancară: https://www.bankinfosecurity.com/cloned-voice-tech-coming-for-bank-accounts-a-24850 · https://bankingjournal.aba.com/2026/08/the-voice-fraud-threat-to-banking/ · https://www.securityweek.com/openais-sam-altman-warns-of-ai-voice-fraud-crisis-in-banking/amp/ · https://www.americanbanker.com/news/banks-tighten-id-checks-as-ai-deepfakes-get-better · https://www.veriff.com/fraud/ai-voice-frauds (sursă de vânzător)
- Vibration API – raportul de implementare W3C: https://w3c.github.io/vibration/reports/implementation.html · Can I use: https://caniuse.com/vibration · MDN: https://developer.mozilla.org/en-US/docs/Web/API/Navigator/vibrate
- WebAuthn hybrid / QR + Bluetooth (Corbado, sursă de vânzător): https://www.corbado.com/blog/webauthn-passkey-qr-code
- FIDO Proximity Exchange Protocol (working draft 2026): https://fidoalliance.org/specs/hybrid/proximity-exchange-protocol-v1.0-wd-20260717.pdf
- Apple Nearby Interaction (UWB): https://developer.apple.com/nearby-interaction · Ghid HIG: https://developer.apple.com/design/human-interface-guidelines/nearby-interactions · Plugin Capacitor UWB: https://capgo.app/docs/plugins/uwb/
- Touch.force – Can I use: https://caniuse.com/mdn-api_touch_force · MDN: https://developer.mozilla.org/docs/Web/API/Touch/force
- Touch.radiusX – Can I use: https://caniuse.com/mdn-api_touch_radiusx · MDN: https://developer.mozilla.org/docs/Web/API/Touch/radiusX · Constructorul Touch(): https://developer.mozilla.org/en-US/docs/Web/API/Touch/Touch
