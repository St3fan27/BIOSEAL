# 01 · Teste fizice cu senzorii de mișcare ai telefonului

> Cercetare pentru stratul **Corp** din Consciousness CAPTCHA. Analizăm 8 teste cu accelerometrul, giroscopul, magnetometrul și barometrul telefonului legat de cont. Pentru fiecare: cât de greu e de păcălit, cât costă utilizatorul și cât de realist e într-un prototip web static.
>
> Legendă: **[verificat]** = confirmat de o sursă citată; **[estimat]** = judecata mea, fără sursă directă; **[incert]** = surse contradictorii sau vechi.

---

## 0. Observație transversală (valabilă pentru toate testele)

Înainte de teste, o limitare structurală a prototipului actual, care contează mai mult decât alegerea senzorului:

- **Scorul se calculează pe telefon, în JavaScript-ul paginii** (`CC.analyzeBody` în `anti-ai-captcha/shared.js`), apoi se semnează cu HMAC (`makeCode`: 7 biți scor + 33 biți MAC = 8 caractere). Cine are secretul din QR și citește codul sursă poate genera un cod valid pentru scorul 100 **fără niciun senzor**. Semnătura dovedește că a semnat cineva care are secretul, nu că datele au venit de la un senzor real.
- Deci, în forma actuală, orice test de mai jos oprește doar atacatorii care **nu** fac reverse engineering pe pagină: scripturi generice, emulatoare fără senzori, oameni grăbiți. Un atacator care țintește anume sistemul nostru ocolește toate testele dintr-odată.
- În producție, testele de senzori câștigă valoare reală doar dacă: (a) datele brute sau trăsăturile ajung la un **server** care face analiza; (b) dispozitivul e atestat (App Attest pe iOS, Play Integrity pe Android, sau passkey/WebAuthn cu atestare, cum spune deja README-ul); (c) provocările vin de la server și nu pot fi prezise. Fără (b), un emulator cu senzori injectați rămâne posibil. **[estimat, pe baza codului]**
- **Rata de eșantionare.** `devicemotion` vine în practică la ~60 Hz pe Chrome/Android și iOS Safari (Chrome raportează `interval` ≈ 16,6 ms). Sursele sunt rapoarte de bug și forumuri, nu documentație oficială. **[verificat parțial / incert]** La 60 Hz, frecvența Nyquist e 30 Hz, deci banda tremurului (≈ 6–12 Hz) e acoperită.
- **Permisiuni iOS.** Din iOS 13, `DeviceMotionEvent.requestPermission()` și `DeviceOrientationEvent.requestPermission()` trebuie apelate dintr-un gest al utilizatorului (click) și doar în context securizat (HTTPS). Altfel cererea e refuzată automat. Prototipul face deja asta corect (`requestSensors` în `phone.js`). **[verificat]**
- **Amprentare (fingerprinting).** Accelerometrul și giroscopul au erori de calibrare unice per dispozitiv. Ele pot identifica telefonul din < 1 s de date, chiar după resetarea din fabrică (Zhang et al., IEEE S&P 2019), și web-ul le poate citi. **[verificat]** Asta e simultan un **risc GDPR** pentru toate testele și o **oportunitate**: am putea verifica că e *același* telefon legat (vezi Recomandarea).

---

## Test 1 · Tremor fiziologic și spectrul lui *(există în prototip)*

**Cum funcționează.** Utilizatorul ține telefonul nemișcat 4 s. Accelerometrul înregistrează micro-oscilațiile mâinii. Prototipul filtrează componenta lentă (high-pass), calculează RMS-ul și caută vârful spectral în banda 3–14 Hz. Tremorul fiziologic normal e multifactorial: rezonanță mecanică a membrului, bucla reflexă și o componentă centrală de ~8–12 Hz, cu amplitudine mică.

**Ce dovedește.** Că dispozitivul e **ținut de ceva care oscilează ca o mână** și nu stă pe masă sau într-un emulator cu semnal plat. Slab: un corp viu e plauzibil, dar nu e dovedit. Nu dovedește identitatea și nici prezența lângă calculator.

**Suport tehnic.** Merge din browser: evenimentul `devicemotion` (`accelerationIncludingGravity` / `acceleration`), pe Chrome/Edge/Samsung Internet/Firefox pe Android și Safari pe iOS. HTTPS obligatoriu; pe iOS trebuie `requestPermission()` dintr-un click. **[verificat]**

**Beneficii / Pro**
- Deja implementat și rapid (4 s), fără nicio acțiune activă.
- Prinde emulatoarele naive: un emulator Android implicit nu simulează mișcare, iar un accelerometru constant e un semn clasic de emulare. **[verificat]**
- Literatura arată că accelerometrul unui smartphone măsoară tremorul destul de fiabil (validat față de EMG / accelerometre de laborator). **[verificat]**

**Contra / Limitări**
- **Masa telefonului modifică spectrul.** Un smartphone de 169 g dă alt vârf în 5–12 Hz decât un senzor de 6 g, deci pragurile nu se transferă între dispozitive grele și ușoare. **[verificat]**
- Amplitudinea e foarte mică (de ordinul 0,01 m/s²) și comparabilă cu zgomotul senzorilor ieftini. Unele telefoane filtrează sau cuantizează agresiv. **[estimat]**
- Cafeaua, oboseala, frigul și emoțiile modifică tremorul. Mâna sprijinită pe masă îl atenuează puternic, deci apar respingeri false. **[estimat]**
- Implementarea actuală face spectrul doar pe axa X (`hx.slice(-256)`) și folosește 256 de eșantioane (~4 s la 60 Hz), deci o rezoluție de ~0,25 Hz. Merge, dar e fragil. **[din cod]**

**Cum poate fi ocolit**
- **Injecție / replay:** zgomot sintetic filtrat trece-bandă 8–12 Hz, sau o înregistrare de 4 s de la un om real. Cost: câteva ore pentru cineva care știe JS, practic zero după aceea. Ăsta e atacul principal.
- **Fizic:** telefonul pe un motor de vibrații sau pe un difuzor cu ton de 10 Hz. Cost: < 20 €.
- **Om plătit:** trivial, dar oricum trece orice test de corp.
- Concluzie: e un filtru anti-emulator, nu un test anti-AI serios.

**Confidențialitate.** Tremorul e **dată de sănătate**: amplitudinea și frecvența pot indica Parkinson (4–6 Hz), tremor esențial, efecte ale medicamentelor sau alcool. Intră sub GDPR art. 9 (categorii speciale) dacă e folosit pentru identificare sau dacă poate dezvălui starea de sănătate. Recomandare: procesare locală, păstrarea doar a scorului, nu a semnalului brut, și consimțământ explicit. Mai e și riscul de amprentare a dispozitivului (secțiunea 0).

**Accesibilitate.** Persoanele cu tremor patologic (Parkinson, tremor esențial) au amplitudine mare și vârf la 4–8 Hz. Prototipul dă 0,5 la RMS > 1,5 m/s². Persoanele cu proteze sau fără mâini, și cele care țin telefonul într-un suport (dizabilități motorii), sunt excluse. **[estimat]**

**Efort în prototip.** Există. Îmbunătățiri (2–3 h): spectrul pe magnitudinea celor 3 axe în loc de X; verificarea jitter-ului de timp între eșantioane (un semnal injectat cu `setInterval` poate avea alt profil decât senzorul real **[incert]**); măsurarea tremorului și în timpul comenzilor, nu doar în faza statică. Fișier: `shared.js` (`analyzeTremor`).

**Punctaj**

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 2 | 4 | 4 | 3 | 3 | 5 | **21** |

---

## Test 2 · Comenzi aleatorii de înclinare/rotire (challenge-response) *(există în prototip)*

**Cum funcționează.** Telefonul afișează 3 comenzi aleatorii („înclină spre stânga”, „ridică vertical” etc.), cu ambele axe reprezentate. Măsurăm latența de la afișare până la prima mișcare de peste 8° (un om are ~150–400 ms), direcția corectă și atingerea pragului de 20°. Răspunsurile sub 120 ms sunt penalizate ca inumane.

**Ce dovedește.** Că un **agent reacționează în timp real** la un stimul imprevizibil, cu latență umană, și mișcă un obiect fizic (dacă e combinat cu Testul 3). Moderat pentru „corp viu”. Nu dovedește identitatea și nici prezența lângă calculator (comenzile apar pe telefon, nu pe desktop).

**Suport tehnic.** Din browser: `deviceorientation` (beta/gamma) + `devicemotion`. Același suport și aceleași permisiuni ca la Testul 1. Funcționează și pe telefoane fără giroscop (orientarea vine atunci din accelerometru, mai zgomotos). **[verificat]**

**Beneficii / Pro**
- Imprevizibil, deci nu poate fi pregătit dinainte un replay fix.
- Latența umană e un semnal robust și ușor de explicat juriului.
- Fricțiune mică (~6–10 s) și intuitiv.

**Contra / Limitări**
- **Comenzile sunt afișate pe aceeași pagină pe care o controlează atacatorul.** Un script injectat citește comanda din DOM și generează o traiectorie cu o întârziere aleatorie de 200–400 ms. Aleatorul nu ajută dacă provocarea și răspunsul trec prin același client compromis.
- Doar 4 comenzi posibile × 3 = 4·3·3 = 36 de secvențe. Puțină entropie. **[din cod]**
- Pragurile beta/gamma depind de cum ține omul telefonul. Lângă beta = 90° apare gimbal lock: gamma devine instabil. **[estimat]**

**Cum poate fi ocolit**
- **Injecție de evenimente** (suprascrierea `DeviceOrientationEvent` sau Frida pe Android, care injectează fluxuri de senzori în aplicații nemodificate **[verificat]**), plus parsarea comenzii din DOM. Cost: 1–2 zile de muncă o singură dată, apoi scalabil.
- **Chrome DevTools → Sensors** permite setarea manuală a orientării. Bun pentru demonstrații, nu pentru scară.
- **Robot fizic / braț:** un servo cu 2 axe + cameră care citește ecranul telefonului. Cost: 50–200 €, nescalabil. Atacuri robotice pe biometria comportamentală (Lego pe touchscreen, braț robotic pe semnături în aer) sunt demonstrate în literatură. **[verificat]**
- **Om plătit:** trece.

**Confidențialitate.** Mică: latența de reacție și unghiurile. Latența poate fi totuși un semnal cognitiv/medical slab. Păstrăm doar scorul. **[estimat]**

**Accesibilitate.** Exclude persoanele cu mobilitate redusă la încheietură și utilizatorii cu deficiențe de vedere (comenzi doar vizuale; se pot adăuga comenzi audio/vibrație, dar `navigator.vibrate` **nu există pe iOS Safari** **[verificat]**). Latența mai mare la vârstnici trebuie tolerată (pragul actual de 3 s e rezonabil).

**Efort în prototip.** Există. Îmbunătățiri (2–4 h): mai multe tipuri de comenzi (rotire în jurul axei Z/alpha, „ține 1 s la 30°”, ritm); **afișarea comenzii pe desktop, nu pe telefon** (leagă testul de calculator și scoate provocarea din clientul telefonului). Fișiere: `shared.js` (`PROMPTS`, `pickPrompts`, `analyzePrompts`), `phone.js`, `app.js`.

**Punctaj**

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 3 | 4 | 5 | 4 | 3 | 5 | **24** |

---

## Test 3 · Consecvență fizică între senzori (sensor fusion check) *(parțial în prototip)*

**Cum funcționează.** Un obiect fizic real respectă legi simple între senzori: rotația integrată din giroscop trebuie să explice schimbarea de orientare (prototipul verifică asta pe axa comenzii, cu raportul 0,5–1,8); direcția gravitației din `accelerationIncludingGravity` trebuie să corespundă cu beta/gamma; `accelerationIncludingGravity − acceleration` trebuie să aibă modulul ≈ 9,81 m/s²; tremorul trebuie să apară corelat pe accelerometru și pe giroscop. Testul e invizibil: rulează pe datele celorlalte teste.

**Ce dovedește.** Că fluxurile de date provin dintr-un **dispozitiv fizic coerent**, nu din valori generate independent. Nu dovedește corpul viu, nici prezența, nici identitatea.

**Suport tehnic.** Din browser: `devicemotion.rotationRate` + `deviceorientation`. Atenție la unități: specificația cere grade/s, dar unele implementări Android au raportat rad/s (prototipul are deja o euristică pentru asta). Unele telefoane ieftine nu au giroscop, iar pe iOS 13.4 a existat un bug cu `rotationRate` = null. **[verificat / incert pentru versiunile actuale]** Generic Sensor API (`Gyroscope`, `Accelerometer`) există doar în Chromium. **[verificat]**

**Beneficii / Pro**
- Zero fricțiune: refolosește datele.
- Oprește injecția naivă (cineva care falsifică doar beta/gamma și uită de giroscop, sau un emulator care setează doar orientarea, cum face DevTools).
- Bun de explicat: „fizica nu minte”.

**Contra / Limitări**
- Un atacator competent generează **o singură traiectorie de cuaternion** și derivă din ea toate fluxurile consecvente (orientare, viteză unghiulară, gravitație proiectată). Costă o zi de muncă. Consecvența nu e greu de simulat, e doar ușor de uitat.
- Variabilitate între dispozitive: lipsa giroscopului, fuziunea făcută diferit de fiecare sistem de operare, drift. Pragurile trebuie să fie largi. **[estimat]**

**Cum poate fi ocolit.** Simulare fizică completă (IMU sintetic), cost mic-mediu, o singură dată. Replay de la un telefon real: trece automat, pentru că datele sunt reale. Practic, apără doar în combinație cu provocări imprevizibile (Testul 2/4) și cu atestare.

**Confidențialitate.** Mică pentru scor. Aceleași date brute permit însă amprentarea calibrării (secțiunea 0). Nu le stocăm și nu le trimitem.

**Accesibilitate.** Nu exclude pe nimeni în plus (e pasiv). La telefoanele fără giroscop prototipul dă scor neutru 0,5, ceea ce e corect.

**Efort în prototip.** 3–4 h: verificarea gravitației față de orientare, a modulului gravitației și corelația tremorului între accelerometru și giroscop. Fișiere: `shared.js` (`analyzePrompts`, eventual o funcție nouă `analyzePhysics`), `phone.js` (`onMotion` trebuie să salveze și `accelerationIncludingGravity` + `rotationRate` în faza statică).

**Punctaj**

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 3 | 5 | 4 | 4 | 5 | 4 | **25** |

---

## Test 4 · „Atinge calculatorul cu telefonul”: ritm de impact corelat cu desktopul *(nou)*

**Cum funcționează.** Desktopul cere: „Apasă tasta Space **cu colțul telefonului** de 5 ori, în ce ritm vrei tu.” Fiecare apăsare produce simultan un `keydown` pe desktop și un vârf de impact (> 15–20 m/s², câteva ms) în accelerometrul telefonului. Intervalele dintre impacturi, măsurate pe telefon (fără sincronizare de ceas, doar diferențe relative), se compară cu intervalele dintre `keydown`-uri, măsurate pe desktop. Ritmul îl alege omul, deci nu e cunoscut dinainte de niciuna dintre părți. O variantă mai simplă: desktopul dictează un ritm aleator scurt/lung, iar telefonul îl decodează din impacturi.

**Ce dovedește.** **Prezența fizică a telefonului lângă tastatura calculatorului pe care rulează sesiunea**, în același moment. E singurul test din listă care leagă cele două dispozitive între ele. Dovedește și dispozitivul fizic real (impacturile au o semnătură mecanică distinctă). Nu dovedește identitatea.

**Suport tehnic.** Din browser. Desktop: `keydown` cu `event.timeStamp` (precizie ~1 ms, uneori redusă intenționat de browser). Telefon: `devicemotion` la ~60 Hz, adică rezoluție de ~17 ms per impact. Suficient pentru intervale de 200–800 ms. **[estimat]** Mai e o problemă de canal: codul actual are 8 caractere (40 biți), iar 4 intervale cuantizate la 50 ms în 0–1,5 s cer ~20 de biți în plus. Variante: cod de 12 caractere, al doilea cod sau varianta cu ritm dictat (5 biți). Fără backend nu există alt canal telefon → desktop. Pe iOS, `navigator.vibrate` nu există, deci nu se poate folosi vibrația telefonului ca semnal invers. **[verificat]**

**Beneficii / Pro**
- **Închide atacul „telefon la ferma de oameni, bot pe desktop”.** Omul plătit ține telefonul în alt oraș, iar botul pe desktop ar trebui să apese tastele exact în ritmul ales liber de om, ceea ce cere un canal în timp real între ei. Asta ridică costul și latența coordonării.
- Ușor de explicat și spectaculos la demo („ciocănești laptopul cu telefonul”).
- Nu are nevoie de API-uri noi. Ideea de a corela accelerometre pentru dispozitive aflate împreună e veche și studiată („Shake Well Before Use”, Bump). **[verificat]**

**Contra / Limitări**
- Riscul de a lovi telefonul sau tastatura. Laptopurile cu tastatură moale atenuează impactul. Cu o tastatură externă pe un birou moale vârful e mic. **[estimat]**
- **Bump a avut un atac MITM demonstrat** (ACSAC 2011). Lovirea poate fi falsificată mai ușor decât scuturarea comună (Findling et al. 2014). **[verificat]**
- Varianta cu ritm *dictat* de desktop **nu** dovedește coprezența: un om la distanță poate vedea ritmul prin partajarea ecranului și îl reproduce pe biroul lui, în timp ce botul apasă tastele în același ritm. Doar varianta cu ritm *liber* corelează cu adevărat cele două capete. **[estimat, analiză proprie]**
- Toleranța la cuantizare (±17 ms per eveniment) produce false negative. Trebuie o comparație cu toleranță, nu un hash exact.

**Cum poate fi ocolit**
- Atacatorul care controlează **ambele** capete (emulator pe telefon + script pe desktop) generează intervale identice pe ambele părți. Cost: mic după reverse engineering (vezi secțiunea 0). Fără atestare, testul nu oprește un atacator software complet.
- Om plătit **fizic lângă calculator**: trece. Costul crește însă (nu mai poate fi o fermă la distanță).
- Releu în timp real: omul la distanță transmite ritmul (de exemplu prin audio), iar botul apasă tastele. Fezabil, dar latența de rețea de 50–150 ms și jitter-ul ar trebui să strice corelația dacă toleranța e strânsă. **[estimat]**

**Confidențialitate.** Foarte mică: doar intervale de timp. Ritmul de tastare e biometrie comportamentală, dar 5 intervale alese pe loc nu identifică pe nimeni. **[estimat]**

**Accesibilitate.** Cere două mâini sau un telefon și o tastatură accesibile. Exclude persoanele cu tremor sever sau forță redusă și pe cele fără tastatură fizică (tabletă). Alternativă: apăsarea pe touchpad (`pointerdown`).

**Efort în prototip.** 6–10 h. `phone.js`: o fază nouă „impact”, cu detecție de vârfuri și extragerea intervalelor. `shared.js`: `analyzeImpacts`, plus extinderea `makeCode`/`verifyCode` cu biți de interval (sau un al doilea cod). `app.js` + `index.html`: un ecran nou pe desktop, captarea `keydown` și comparația. `phone.html`: ecranul nou.

**Punctaj**

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 4 | 4 | 4 | 5 | 3 | 3 | **23** |

---

## Test 5 · Mers / pași (gait)

**Cum funcționează.** Utilizatorul face 8–10 pași cu telefonul în mână sau în buzunar. Accelerometrul arată un semnal periodic la ~1,5–2,2 Hz (cadența pașilor), cu vârfuri la contactul călcâiului și o structură caracteristică pe ciclu. Ca **test de viață** verificăm doar periodicitatea, forma ciclului și variabilitatea de la pas la pas. Ca **test de identitate** comparăm cu un profil înrolat (DTW sau o rețea neuronală).

**Ce dovedește.** Ca test de viață: un corp care merge, deci un corp viu, moderat. Ca test de identitate: identitatea, slab. Nu dovedește prezența lângă calculator (utilizatorul trebuie să se îndepărteze de el).

**Suport tehnic.** Din browser (`devicemotion`), dar **pagina trebuie să rămână activă în prim-plan**. În buzunar, ecranul se poate stinge și browserul suspendă evenimentele. Aplicația nativă ar fi mai sigură (pedometrul de sistem, `CMPedometer` / `Sensor.TYPE_STEP_DETECTOR`). **[estimat; comportamentul exact diferă între browsere]**

**Beneficii / Pro**
- Cercetare bogată, cu seturi de date publice.
- Mersul e greu de imitat *exact* de un alt om, dar vezi mai jos.

**Contra / Limitări**
- **Precizie slabă ca identitate:** EER de ~7% (Mäntyjärvi) până la ~20% (Derawi, 51 de subiecți) cu accelerometrul telefonului. Rezultatele depind enorm de protocol (pantofi, suprafață, poziția telefonului). **[verificat]**
- **UX prost la birou:** utilizatorul trebuie să se ridice și să aibă spațiu. Cere două mâini dacă ține telefonul.
- Variabilitate legitimă: accidentări, oboseală, sarcină, încălțăminte.

**Cum poate fi ocolit**
- **Ca test de viață:** ușor. Scuturi telefonul ritmic în mână, sau un replay ori un model generativ antrenat pe seturi publice de mers. Cost: mic.
- **Ca identitate:** imitarea de către alt om e posibilă după antrenament. Există atacuri de tip „collusion” care antrenează atacatorii pe specificațiile exacte ale victimei și atacuri cu bandă de alergare (Treadmill Assisted Gait Spoofing). **[verificat]**
- Om plătit: trece testul de viață.

**Confidențialitate.** **Biometrie** (GDPR art. 9 dacă identifică) și potențial **dată de sănătate**: mersul dezvăluie boli neurologice, șchiopătat, vârstă, sarcină. Ridicat.

**Accesibilitate.** **Exclude utilizatorii de scaun cu rotile** și persoanele cu dizabilități locomotorii, plus pe oricine e într-un spațiu mic, în transport sau la birou. Cea mai excluzivă opțiune din listă.

**Efort în prototip.** Test de viață: 4–6 h (`phone.js` fază nouă, `shared.js` cu autocorelație pentru cadență). Identitate: 15+ h plus înrolare și stocarea profilului (`app.js`, profil în `localStorage`), nerealist la hackathon.

**Punctaj**

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 3 | 2 | 4 | 2 | 1 | 3 | **15** |

---

## Test 6 · Gest desenat în aer (formă aleatorie afișată pe desktop)

**Cum funcționează.** Desktopul afișează o formă aleatorie simplă (o cifră, un triunghi, „Z”, o spirală). Utilizatorul o „desenează” în aer folosind telefonul ca pe un pointer laser: orientarea (yaw/pitch) proiectată pe un plan, **nu** poziția integrată din accelerometru, care derivă după câteva sute de ms. Traiectoria se recunoaște cu un algoritm simplu (de exemplu $1 Unistroke Recognizer) și se verifică dinamica umană: viteză în formă de clopot, legea puterii 2/3 între viteză și curbură, micro-corecții. **[estimat pentru aplicabilitatea legii 2/3 la gesturi cu telefonul]**

**Ce dovedește.** Un agent care **vede ecranul desktopului** și controlează motor un obiect fizic. Moderat pentru corp viu. Prezența lângă calculator e dovedită slab (ecranul poate fi văzut și prin partajare). Ca semnătură înrolată în aer ar dovedi și identitatea, dar vezi mai jos.

**Suport tehnic.** Din browser: `deviceorientation` (alpha/beta/gamma; alpha e relativ, fără nord). Fără giroscop, orientarea e prea zgomotoasă pentru desen. Pe iOS, permisiunea standard.

**Beneficii / Pro**
- Mult mai multă entropie decât cele 4 comenzi de înclinare: forme nelimitate, generate pe loc.
- Comanda vine de pe **desktop**, deci un script de pe telefon nu o poate citi din DOM-ul paginii lui. Trebuie să „vadă” ecranul celălalt (OCR/cameră sau control al ambelor capete).
- Semnăturile în aer ca biometrie au EER de 2–5% în studii (AirSignatureDB: 4,7% pentru falsuri aleatorii, 2,3% pentru falsuri calificate, pe 108 utilizatori și 83 de modele de telefon). **[verificat]**

**Contra / Limitări**
- Recunoașterea e fragilă: oamenii desenează diferit, iar orientarea relativă derivă. Rata de eșec la oameni e probabil semnificativă fără calibrare. **[estimat]**
- Durează mai mult (5–10 s plus explicații) și e greu de înțeles la prima vedere.
- Varianta de identitate (semnătură înrolată) cere stocarea unui model biometric.

**Cum poate fi ocolit**
- Atacator care controlează ambele capete: citește forma din DOM-ul desktopului și generează o traiectorie IMU sintetică cu profil de viteză uman. Cost: 1–3 zile, apoi scalabil.
- Braț robotic + cameră: demonstrat pe semnături în aer (Glasgow). Cost: 200 €+. **[verificat]**
- Om plătit cu partajare de ecran: trece.

**Confidențialitate.** Mică pentru o formă aleatorie (nu e biometrie stocată). Ridicată dacă devine semnătură înrolată.

**Accesibilitate.** Exclude persoanele cu control motor fin redus, tremor sever și deficiențe de vedere. Necesită spațiu și coordonare.

**Efort în prototip.** 10–16 h: recunoaștere $1 + generare de forme + ecran pe desktop + codificarea rezultatului. Fișiere: `shared.js` (recognizer, forme), `phone.js`/`phone.html` (fază de desen cu feedback vizual), `app.js`/`index.html` (afișarea formei). Forma trebuie transmisă telefonului (prin QR/nonce) sau verificată pe desktop; asta complică protocolul.

**Punctaj**

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 3 | 3 | 4 | 4 | 2 | 2 | **18** |

---

## Test 7 · Barometru: „ridică telefonul 1 m”

**Cum funcționează.** Presiunea atmosferică scade cu ~12 Pa per metru urcat lângă nivelul mării. Telefonul măsoară presiunea la nivelul mesei, utilizatorul îl ridică deasupra capului (~1 m), apoi îl coboară. Căutăm o scădere și o revenire de ~10–12 Pa corelată temporal cu accelerația verticală (dublu integrată, pe intervale scurte).

**Ce dovedește.** Un **dispozitiv fizic real cu barometru**, mutat pe verticală. Nu dovedește corpul viu (o sfoară sau un lift ajung), nici prezența lângă calculator, nici identitatea.

**Suport tehnic.** **Nu merge din browser.** Nu există niciun API web livrat pentru barometru. Există doar o ciornă W3C (`BarometricSensor`, Generic Sensor), neimplementată în niciun browser din câte am găsit. **[verificat parțial: n-am găsit nicio implementare]** Necesită aplicație nativă (`CMAltimeter` pe iOS, `Sensor.TYPE_PRESSURE` pe Android). Multe telefoane Android ieftine nu au barometru. iPhone-urile au de la iPhone 6. **[estimat pentru acoperirea pe Android]**

**Beneficii / Pro**
- Senzor pe care emulatoarele obișnuite nu îl simulează realist (dar se poate injecta).
- Corelația presiune ↔ accelerometru e o verificare fizică elegantă între senzori diferiți.

**Contra / Limitări**
- **Imposibil în prototipul nostru web.**
- Valorile absolute diferă între telefoane, deci doar schimbările relative sunt utile. Floor detection-ul uzual lucrează la scara etajelor (2,5–6 m), iar la 1 m semnalul e aproape de zgomotul și drift-ul senzorului. Fluctuațiile din cameră (uși, ventilație, aer condiționat) produc variații comparabile. **[verificat pentru valorile absolute și etaje; estimat pentru 1 m]**

**Cum poate fi ocolit.** Injecție nativă (Frida / ROM modificat): ușor. Fizic: orice om sau un mecanism simplu de ridicare. Nu are componentă de „om”: e un test de dispozitiv, nu de corp.

**Confidențialitate.** Presiunea absolută dezvăluie altitudinea, deci etajul și indirect localizarea. Moderat. Folosim doar diferențe.

**Accesibilitate.** Exclude utilizatorii care nu pot ridica brațul (umăr, scaun cu rotile parțial) și pe cei fără barometru.

**Efort în prototip.** 20+ h: ar cere o aplicație nativă separată, în afara arhitecturii statice. Neadecvat pentru hackathon.

**Punctaj**

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 2 | 3 | 1 | 4 | 3 | 1 | **14** |

---

## Test 8 · Magnetometru: „apropie telefonul de laptop”

**Cum funcționează.** Laptopurile conțin magneți (difuzoare, balamale, senzorul de capac închis), iar câmpul local crește puternic la câțiva cm (de la ~50 µT, câmpul Pământului, la sute de µT). Utilizatorul apropie telefonul de colțul laptopului indicat pe ecran și vedem un vârf în modulul câmpului magnetic. Fără acces direct la magnetometru, se poate observa indirect perturbarea busolei (`webkitCompassHeading` pe iOS, `deviceorientationabsolute` pe Chrome/Android).

**Ce dovedește.** **Apropierea de un obiect magnetic.** Prezența lângă *un* laptop e dovedită slab: orice magnet de frigider trece. Nu dovedește corpul viu și nici identitatea.

**Suport tehnic.** Accesul direct la magnetometru există doar în Chromium, prin Generic Sensor `Magnetometer`, și e **ascuns în spatele unui flag** (`#enable-generic-sensor-extra-classes`), dezactivat implicit. **[verificat]** Indirect, prin heading absolut: merge pe Chrome Android și iOS Safari, dar e filtrat de fuziunea sistemului de operare, deci un vârf scurt poate fi netezit sau poate declanșa recalibrarea. **[incert]** Pentru acces sigur: aplicație nativă.

**Beneficii / Pro**
- Gest natural și rapid.
- Combinabil cu Testul 4: impactul și vârful magnetic în același loc.

**Contra / Limitări**
- Pozițiile magneților diferă enorm între modele de laptop. Desktopurile cu monitor extern pot să nu aibă nimic detectabil.
- Accesul indirect prin busolă e nefiabil. Accesul direct nu e disponibil utilizatorilor normali.
- Testul nu e specific: orice magnet produce același semnal.

**Cum poate fi ocolit.** Un magnet de 1 €, sau injecția unui vârf în fluxul de heading. Cost: aproape zero.

**Confidențialitate.** Mică. Datele magnetometrului pot contribui la amprentarea dispozitivului (calibrare de fabrică, Zhang et al.) și, teoretic, la localizarea în interior prin amprente magnetice. **[verificat pentru amprentare]**

**Accesibilitate.** Bună: un singur gest simplu. Nu merge pentru utilizatorii de desktop fără laptop.

**Efort în prototip.** 4–8 h pentru varianta indirectă prin busolă (`phone.js` + `shared.js`), cu rezultat nesigur. Varianta directă nu e utilizabilă fără flag.

**Punctaj**

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 2 | 4 | 2 | 4 | 4 | 3 | **19** |

---

## Tabel comparativ

Punctaj 1–5 per criteriu (5 = cel mai bun). „Ponderat” e o coloană adăugată de mine, cu Anti-AI × 2, pentru că e scopul proiectului (maxim 35).

| # | Test | Anti-AI | UX | Fezab. web | Confid. | Accesib. | Efort | **Total /30** | Ponderat /35 | Stare |
|---|---|---|---|---|---|---|---|---|---|---|
| 3 | Consecvență fizică între senzori | 3 | 5 | 4 | 4 | 5 | 4 | **25** | 28 | parțial |
| 2 | Comenzi aleatorii de înclinare | 3 | 4 | 5 | 4 | 3 | 5 | **24** | 27 | există |
| 4 | Atinge tastatura cu telefonul (ritm corelat) | 4 | 4 | 4 | 5 | 3 | 3 | **23** | 27 | nou |
| 1 | Tremor fiziologic | 2 | 4 | 4 | 3 | 3 | 5 | **21** | 23 | există |
| 8 | Magnetometru lângă laptop | 2 | 4 | 2 | 4 | 4 | 3 | **19** | 21 | nou |
| 6 | Gest desenat în aer (formă de pe desktop) | 3 | 3 | 4 | 4 | 2 | 2 | **18** | 21 | nou |
| 5 | Mers / pași (gait) | 3 | 2 | 4 | 2 | 1 | 3 | **15** | 18 | nou |
| 7 | Barometru: ridică 1 m | 2 | 3 | 1 | 4 | 3 | 1 | **14** | 16 | nativ |

Notă de onestitate: niciun test nu primește 5 la Anti-AI. Motivul e secțiunea 0: fără server și fără atestarea dispozitivului, un atacator software care controlează clientul poate falsifica orice flux de senzori. Diferențele de Anti-AI reflectă cât de mult *trebuie* să lucreze atacatorul, nu o garanție.

---

## Recomandarea mea

**1. Păstrați pachetul existent (Testele 1 + 2 + 3) ca un singur test de ~10 s și întăriți Testul 3 (3–4 h).** Consecvența fizică e invizibilă pentru utilizator și obligă atacatorul să simuleze o fizică completă, nu doar unghiuri. Tremorul rămâne util ca filtru anti-emulator, dar n-ar trebui să aibă cea mai mare pondere (azi are 0,3 + 0,1 din `BODY_WEIGHTS`). Eu i-aș muta o parte din pondere spre consecvența fizică.

**2. Adăugați Testul 4, „atinge tastatura cu telefonul”, cu ritm ales liber (6–10 h). E cea mai valoroasă extensie nouă.** E singurul test care leagă *fizic* telefonul de *calculatorul sesiunii*. Lovește direct cel mai realist atac împotriva stratului Corp: un om plătit ține telefonul, iar botul face restul pe desktop. Merge 100% din browser, nu atinge date sensibile și arată foarte bine la demo. Dacă timpul e scurt, faceți varianta cu ritm dictat (mai simplă, 5 biți în cod), dar spuneți explicit că ea nu dovedește coprezența.

**3. Mutați afișarea comenzilor de înclinare (Testul 2) pe desktop (1–2 h).** E o schimbare mică. Telefonul primește comanda prin ochii omului, nu prin propriul DOM. Astfel un script de pe telefon nu mai poate citi provocarea, iar testul începe să dovedească și „vede ecranul calculatorului”. Aceeași idee e baza Testului 6 (gest în aer), care rămâne un stretch goal dacă mai e timp.

**Combinația propusă:** tremor (pasiv) → 3 comenzi afișate **pe desktop** → 5 atingeri ale tastei Space cu telefonul. Tot fluxul durează ~15 s. Consecvența fizică se verifică pe toate datele. Fiecare componentă acoperă o slăbiciune a celorlalte: tremorul prinde emulatoarele plate, comenzile prind replay-ul fix, atingerile prind telefonul aflat departe de calculator, iar consecvența prinde fluxurile falsificate separat.

**Nerecomandate pentru hackathon:** barometrul (nu există API web), gait-ul (exclude utilizatorii de scaun cu rotile, UX prost la birou, biometrie sensibilă) și magnetometrul (accesul direct e ascuns în spatele unui flag, iar orice magnet trece).

**De menționat juriului (onestitate):** cel mai mare câștig de securitate nu vine dintr-un senzor în plus, ci din (a) analiza datelor pe server, (b) atestarea dispozitivului (passkey/App Attest/Play Integrity) și (c) eventual verificarea că e *același* telefon legat, prin amprenta de calibrare a senzorilor. Ultima variantă e însă exact tehnica de urmărire criticată în literatură, deci cere consimțământ explicit.

---

## Surse

**Suport browser și permisiuni**
- MDN, `DeviceMotionEvent.requestPermission()`: https://developer.mozilla.org/en-US/docs/Web/API/DeviceMotionEvent/requestPermission_static
- MDN, `DeviceOrientationEvent.requestPermission()`: https://developer.mozilla.org/en-US/docs/Web/API/DeviceOrientationEvent/requestPermission_static
- WebKit Bug 203287 (permisiune giroscop, HTTPS pe iOS 13): https://bugs.webkit.org/show_bug.cgi?id=203287
- Apple Developer Forums, `rotationRate` null pe iOS 13.4: https://developer.apple.com/forums/thread/131856
- MDN, `DeviceMotionEvent.interval`: https://developer.mozilla.org/en-US/docs/Web/API/DeviceMotionEvent/interval
- Mozilla Bugzilla 1217942 (Chrome `interval` 16,6 ms față de Firefox 100 ms): https://bugzilla.mozilla.org/show_bug.cgi?id=1217942
- W3C sensors issue #98 (frecvențe maxime): https://github.com/w3c/sensors/issues/98
- Chrome Developers, „Sensors for the web” (Generic Sensor; Magnetometer în spatele flag-ului): https://developer.chrome.com/docs/capabilities/web-apis/generic-sensor
- Can I use, Magnetometer API: https://caniuse.com/mdn-api_magnetometer
- W3C Generic Sensor API: https://www.w3.org/TR/generic-sensor/
- Ciornă Barometric Sensor (neimplementată): https://kenchris.github.io/barometer
- Can I use, `navigator.vibrate` (fără suport iOS Safari): https://caniuse.com/mdn-api_navigator_vibrate
- Raport de implementare W3C Vibration: https://w3c.github.io/vibration/reports/implementation.html

**Tremor**
- Deuschl et al., „Overview of human tremor physiology” (Mov Disord 1998): https://pubmed.ncbi.nlm.nih.gov/9827594/
- McAuley & Marsden, „Physiological and pathological tremors and rhythmic central motor control” (Brain 2000): https://academic.oup.com/brain/article/123/8/1545/303550
- Halliday et al. 1999, componente independente de sarcină ale tremorului fiziologic: https://discovery.ucl.ac.uk/10217777/1/halliday-et-al-1999-load-independent-contributions-from-motor-unit-synchronization-to-human-physiological-tremor.pdf
- „The hand tremor spectrum is modified by the inertial sensor mass…” (Sci Rep 2022): https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9547012/
- „Tremor evaluation using smartphone accelerometry in standardized settings” (Front Neurosci 2022): https://pmc.ncbi.nlm.nih.gov/articles/PMC9376601
- Validarea unei aplicații smartphone pentru tremor: https://pmc.ncbi.nlm.nih.gov/articles/PMC3548411

**Gait**
- Abuhamad et al., „Sensor-based Continuous Authentication of Smartphones' Users Using Behavioral Biometrics: A Contemporary Survey”: https://arxiv.org/pdf/2001.08578
- Derawi et al. / Mäntyjärvi et al. (EER 20% / 7%), citate în: https://link.springer.com/content/pdf/10.1155%2F2009%2F415817.pdf
- „Continuous Authentication against Collusion Attacks” (Sensors 2022): https://doi.org/10.3390/s22134711
- Abdrabou et al. 2018, imitarea mersului: https://www.unibw.de/usable-security-and-privacy/publikationen/pdf/abdrabou2018africhi.pdf/@@download/file/abdrabou2018africhi.pdf
- Atacuri de dicționar pe autentificarea prin mers cu IMU: https://arxiv.org/html/2309.11766v2

**Gesturi și semnături în aer**
- AirSignatureDB (2025): https://arxiv.org/html/2508.08502v1
- Studiu de semnătură în aer cu telefon (EER 3,42% / 2,5%): https://pmc.ncbi.nlm.nih.gov/articles/PMC7796059
- Li & Sato, IEEE Access 2022 (smartwatch): https://doaj.org/article/08a16a74d539481d8c0e6cc574b08e47

**Coprezență prin mișcare (shake/bump)**
- Mayrhofer & Gellersen, „Shake Well Before Use” (Pervasive 2007): https://eprints.lancs.ac.uk/id/eprint/12925
- Atacul MITM pe Bump și protocolul Shot (ACSAC 2011): https://acsac.org/2011/program-files/s85.html
- ShakeMe, generarea de chei din mișcare comună: https://arxiv.org/abs/1507.06353v2
- Findling et al. 2014 (shake față de bump): https://ins.jku.at/publications/2014/Findling_2014_MoMM.pdf

**Barometru**
- Microsoft Research (HotMobile 2014), presiune relativă și detecția etajului: https://microsoft.com/en-us/research/wp-content/uploads/2016/02/hotmobile14b.pdf
- „Using Multiple Barometers to Detect the Floor Location of Smart Phones…”: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4431287/

**Atacuri, emulatoare, amprentare**
- „Rage Against the Virtual Machine” (EuroSec 2014), detecția emulatoarelor prin senzori: https://www3.cs.stonybrook.edu/~mikepo/papers/ratvm.eurosec14.pdf
- Brevet USPTO 9667613, „Detecting mobile device emulation”: https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/9667613
- Injectarea de fluxuri de senzori cu Frida (PriviSense) / emulatoare în ad fraud: https://arxiv.org/html/2601.22414v1
- „Robotic Robbery on the Touch Screen” (Lego), via Vice: https://www.vice.com/en/article/lego-driven-robot-programmed-to-hack-touch-screen-authentication-systems/
- Braț robotic care reproduce semnături în aer (Univ. Glasgow): https://eprints.gla.ac.uk/382853/3/382853.pdf
- Zhang, Beresford, Sheret, „SensorID: Sensor Calibration Fingerprinting for Smartphones” (IEEE S&P 2019): https://www.ieee-security.org/TC/SP2019/papers/405.pdf
- Das et al., „Tracking Mobile Web Users Through Motion Sensors” (NDSS 2017): https://www.ndss-symposium.org/wp-content/uploads/2017/09/tracking-mobile-web-users-through-motion-sensors-attacks-defenses.pdf
- Bojinov et al., „Mobile Device Identification via Sensor Fingerprinting”: https://ar5iv.arxiv.org/html/1408.1416

*Notă: majoritatea surselor academice au fost consultate prin rezumate și fragmente, nu în text integral. Cifrele (EER, frecvențe) trebuie verificate în lucrările originale înainte de a fi citate în prezentare.*
