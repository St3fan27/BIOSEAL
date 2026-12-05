# DB-Hackathon: Consciousness CAPTCHA

> Hackathon 2080 · *Ești uman? CAPTCHA a murit, dovedește-o altfel.*
> CAPTCHA-urile clasice testau dacă **vezi** ca un om. AI-ul le rezolvă azi mai bine decât noi.
> Noi testăm dacă **decizi și exiști** ca un om și dacă ești **același om** care folosește de obicei contul.

## Pe scurt

### Cum se verifică

| # | Verificare | Întrebarea la care răspunde | Ce semnale folosește |
|---|---|---|---|
| 1 | **Prezență** | Se mișcă și tastează ca un om? | Ritmul neregulat al tastării, curbura și accelerațiile mouse-ului, textul lipit |
| 2 | **Valori** | Decide ca un om sau ca un model aliniat? | Micro-dileme morale: ezitare mai mare la cele grele, poziții clare (nu „50/50”), consecvență imperfectă la o întrebare reformulată |
| 3 | **Corp** | Există un corp fizic în spatele ecranului? | Telefon: tremur, 3 comenzi, recul la atingeri (Newton) + microfon palmă/masă, redesenare pe întuneric (propriocepție) și aburirea camerei (condens termodinamic). Pe calculator: labirint sau aburire pe webcam |
| 4 | **Reputație** | Contul s-a comportat uman în timp? | Istoricul testelor. Testul se scurtează de la complet la un singur click; protecții anti-farmare |
| 5 | **Integritate** | E același om care folosește de obicei contul? | Amprenta comportamentală din ultimele 8 sesiuni (scor z pe 11 metrici). La abateri, teste suplimentare și cererea telefonului legat |

Fiecare sesiune primește un scor (≥ 65 **om**, 40–64 **incert**, < 40 **bot**). Fiecare semnal e explicat, deci verdictul nu e o cutie neagră. Fluxul principal este **calculator → cod QR → test pe telefon** (inclusiv legare automată la prima scanare), iar `phone.html` poate fi rulat și în **mod solo**, direct pe telefon, fără cod de pairing.

### Verificări propuse (din cercetare, încă neimplementate)

| Prioritate | Verificare | Ce dovedește | Pro | Contra | Efort |
|---|---|---|---|---|---|
| **1** | **Comenzile de înclinare afișate pe laptop**, nu pe telefon | Cine ține telefonul vede ecranul calculatorului sesiunii | Cea mai ieftină schimbare; un script de pe telefon nu mai poate citi provocarea | Un om plătit, așezat lângă laptop, trece testul | 1–2 h |
| **2** | **Ritm de atingeri pe telefon, sincronizat cu un stimul de pe laptop** | Aceeași mână reacționează în timp real la ecranul sesiunii | Fără permisiuni noi; merge pe iOS și Android | Exclude parțial persoanele cu deficiențe motorii; `force`/`radiusX` sunt ușor de falsificat, deci doar bonus | 6–8 h |
| **3** | **Consecvență fizică întărită** (gravitație + giroscop + orientare) | Un obiect fizic real, nu date generate | Invizibilă pentru utilizator; atacatorul trebuie să simuleze fizică completă | Diferențe mari de senzori între telefoane | 3–4 h |
| **4** | **Passkey în locul secretului din QR** | Același telefon legat; rezultat nemodificat | Repară problema critică (azi scorul poate fi falsificat de cine are secretul) | Cere deploy pe un domeniu fix; nu dovedește un corp, doar un dispozitiv | ~1 zi |
| bonus | **Puls cu degetul pe cameră + bliț**, în cele 4 s de nemișcare | Țesut viu | Fără pas nou pentru utilizator; nu implică fața | Blițul pe iPhone e incert; date biometrice | 4–6 h |
| viitor | **Pașaport / CEI cu dovadă zero-knowledge** | Persoană **unică** | Singura soluție pentru unicitate; fără a păstra date personale | Cere aplicație nativă (zkPassport / Self); suportul CEI neconfirmat | mare |
| viitor | **Play Integrity / App Attest** | Dispozitiv real, nealterat | Face credibile datele senzorilor | Cere aplicație nativă și backend | mare |

**Respinse:**
- **vocea:** se clonează ușor și e biometrie;
- **pulsul din video-ul feței:** are bias de ten, iar deepfake-urile au deja puls;
- **mersul:** exclude utilizatorii de scaun cu rotile;
- **barometrul:** nu există API web;
- **cardul bancar:** cade sub regulile PCI și nu aduce valoare anti-AI.

Detalii și clasamentul complet sunt în secțiunea [Cercetare](#cercetare-alte-teste-fizice-cu-telefonul--nfc).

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

Sinteza completă e în secțiunea [Cercetare](#cercetare-alte-teste-fizice-cu-telefonul--nfc). Concluzia pe scurt:
- **cel mai mare câștig** vine din a lega telefonul de **calculatorul sesiunii**: comenzile afișate pe laptop, ritmul de atingeri sincronizat, consecvența fizică;
- urmează **înlocuirea secretului din QR cu un passkey**, pentru că azi scorul poate fi falsificat de cine are secretul.

## Fluxul modular (1 test pe verificare, ciclare + raport pe laptop)

1. **Cont & Admini:** primul ecran, pe laptop și pe telefon. Te conectezi cu utilizator și parolă (hash PBKDF2 local). **`stefan`**, **`rares`** și **`tavi`** sunt admini permanenți (`ROOT_ADMINS` în `auth.js`), au acces direct la `admin.html` și pot testa și fără telefon legat. Conturile lor există pe **orice dispozitiv** (inclusiv pe Vercel): în `auth.js` (`SEED_ACCOUNTS`) e doar hash-ul PBKDF2 al parolei, nu parola; istoricul fiecărui cont rămâne local, în browser.
2. **Teste separate, 1 singur test pe verificare (`CC.TESTS`):**
   - Testele sunt module separate în registrul `CC.TESTS` (`shared.js`): **`breath`** (aburirea, laptop + telefon), **`iris`** („Ochi viu”, laptop + telefon), **`rhythm`** (ritm tactil, doar telefon) și `newton` (în lucru). Propriocepția și tremurul au fost scoase din registru.
   - **Implicit e activ în ciclu doar `breath`**; adminul adaugă celelalte teste în ciclu din panou. Pe măsură ce se activează noi teste (`active: true`), sistemul ciclează automat între ele (`profile.testCursor`), rulând **1 singur test per verificare**.
   - Verificarea poate fi făcută direct pe **camera laptopului** sau pe **telefon** (prin cod QR → cod semnat de 12 caractere `XXXX-XXXX-XXXX` care include scorul, senzorii, amprenta dispozitivului și telemetria aburirii).
3. **Re-verificare automată când nu e convins & adaptarea reputației:**
   - Pragul de convingere se adaptează la reputația contului: `65/100` (`Nou`), `62/100` (`Cunoscut`), `58/100` (`De încredere` / `Verificat`), respectiv `72/100` dacă contul e `în observație`.
   - Dacă primul test obține sub pragul de convingere, aplicația cere automat **un al doilea test de confirmare** (cu `nonce` proaspăt).
   - **Reputația contului** crește pe baza scorului (câștig redus `×0,6` dacă a fost necesar al doilea test, bonus `×1,2` pentru verificare pe telefonul legat), scade ușor (`−5`) pe verdict `Incert` și scade sever (`−25` + `în observație`) pe verdict `Bot / Respins`.
4. **Raport de verificare pe laptop:**
   - După fiecare test (1 sau 2 runde), laptopul generează un **Raport complet**: ID raport, metadate sesiune, graficul curbei termodinamice ($S/S_0$ și $B/B_0$, live de pe webcam sau reconstruit din telemetria semnată de telefon), jurnalul rundelor, impactul asupra reputației și parametrii fizici măsurați.
   - Raportul poate fi descărcat cu un click în format **Markdown (`.md`)** sau tipărit / salvat **PDF**.

## Testele de pe telefon

Testul complet de pe telefon (~30 s) combină tremurul și comenzile de înclinare cu trei probe de fizică, memorie musculară și termodinamică (plus modul solo rapid „Doar testul aburirii” în ~8 s):

### Legea a III-a a lui Newton (Touch + Accelerometru pe axa Z)
- **Ce face utilizatorul:** atinge 5 puncte care apar la poziții și intervale aleatorii pe ecranul telefonului ținut în palmă.
- **Ce măsurăm:** la fiecare `touchstart` (și `touchmove` / `touchend`), citim simultan `DeviceMotion` pe axa Z și suprafața de contact (`radiusX × radiusY`). Un deget real transmite un recul fizic în 0–100 ms; măsurăm raportul semnal/zgomot (SNR) între fereastra post-atingere `[0, 100] ms` și fereastra pre-atingere `[-200, -20] ms`, comparat cu percentila 90 a 20 de ferestre de control aleatorii din aceeași fază. Verificăm și `isTrusted`, variația ariei între atingeri și aplatizarea perniței degetului (`areaMax / area0`).
- **De ce blochează AI-ul:** un script sau click injectat software are recul zero, suprafață constantă și adesea `isTrusted = false`.

### Microfon: palmă vs. masă
- **De ce funcționează:** când telefonul e ținut în palmă, carnea amortizează impactul atingerii (energie înaltă mică, ecou scurt). Când e sprijinit pe o masă sau pe un suport rigid, atingerea produce un „clic” dur cu energie înaltă și reverberație mai lungă, iar tremurul pre-atingere scade sub `0,004 m/s²`.
- **Confidențialitate:** sunetul este procesat în timp real în `AudioContext` (doar RMS și energie de înaltă frecvență); nu se înregistrează și nu se trimite nimic.

### Adaptare la vehicule (mașină, tren, mers)
- În faza de nemișcare (4 s), sistemul calculează vibrația de înaltă frecvență și balansul lent; dacă depășesc pragurile (`vib > 0,15` sau `sway > 0,35 m/s²`), mediul este marcat ca **vehicul / mers detectat**.
- Ponderea tremurului scade la 30% (scor neutru 0,5), reculul și microfonul se raportează dinamic la zgomotul local din ferestrele de control, iar benzile de eroare la desen se lărgesc cu `+0,10`.

### Propriocepție („Desenează pe întuneric”)
- **Ce face utilizatorul:** aplicația afișează 2 secunde o formă abstractă cu 6–7 colțuri (inclusiv colțuri concave) și un punct verde de pornire, apoi ecranul devine complet negru și utilizatorul redesenează forma din memoria musculară, fără să vadă urma.
- **Ce măsurăm (aliniere Procrustes):**
  - **Asemănarea cu forma:** un om real are o derivă naturală în **banda umană** de eroare `0,08–0,40` (`0,08–0,50` în vehicul). Prea perfect (`< 0,03`) trădează un bot care a copiat coordonatele; prea diferit (`> 0,65`) trădează zgomot aleatoriu.
  - **Închiderea formei:** fără feedback vizual, oamenii ratează punctul de pornire cu `6–35%` din diagonală.
  - **Încetinirea în colțuri:** conform legii puterii 2/3 a mișcării umane, mâna încetinește în colțurile cu curbură mare; un bot cu viteză constantă și zgomot random pică acest raport.

### Testul aburirii („Breath Condensation CAPTCHA”)

**Calibrare (actualizare):**
- **Durata expirației se măsoară automat:** din microfon (turbulența aerului) sau, fără microfon, din cameră (condensul se menține cât timp sufli). Faza de suflare durează cât expiri; minimul implicit e **2 s** (`BREATH.minExhaleMs` în `shared.js`), maximul 9 s. Sub minim, scorul e plafonat la „incert” și se cere un test de confirmare.
- **Curba de revenire:** după sfârșitul expirației se ajustează o curbă exponențială de evaporare `s(t) = S₀ − (S₀ − s_min)·e^(−t/τ)`. Se notează constanta de timp **τ** și calitatea potrivirii **R²**; revenirea bruscă (τ < 0,28 s) indică un obiect îndepărtat, iar o formă neexponențială (R² mic) e suspectă. τ trebuie să fie și consecventă cu durata expirației (mai mult abur ⇒ evaporare mai lentă). Evaporarea e urmărită până la revenirea de 90% (max. 9 s).

**Temperatura și umiditatea:**
- Browserul nu are senzor de temperatură, așa că aplicația folosește **vremea de afară** (Open-Meteo, după locația aproximativă rotunjită la ~10 km, cu permisiunea utilizatorului) și alegerea **„În interior / Afară”** din ecranul testului.
- **În interior:** temperatura ~21 °C, iar umiditatea din cameră se calculează din vaporii din aerul de afară. Iarna aerul încălzit e uscat, deci evaporarea e mai rapidă.
- **Afară:** se folosesc direct temperatura și umiditatea locală. La frig și umezeală evaporarea e de 2–3 ori mai lentă; sub 8 °C respirația face nor vizibil în aer, iar primele ~0,35 s după expirație sunt ignorate la analiza curbei.
- Din condiții rezultă temperatura estimată a lentilei și **τ așteptat** (formula Magnus pentru presiunea vaporilor). Laptopul trimite condițiile telefonului prin QR, iar comparația cu istoricul contului folosește τ normalizat la temperatură.
- Fără permisiune de locație se folosesc valori obișnuite de interior (21 °C, 45%).

**Teste specifice fiecărui cont:**
- După 3 teste reușite, fiecare rezultat e **comparat cu istoricul contului** (separat pe telefon și pe laptop): durata expirației, τ, scăderea clarității, luminozitatea. Un rezultat foarte diferit de obiceiul contului cere automat un test de confirmare și nu intră în profil.
- **Parametrii se adaptează contului:** minimul de expirație cerut devine ~70% din durata obișnuită a contului (între 2 și 4 s), trimis și telefonului prin QR. Când vor fi mai multe teste active, contul primește întâi testele pe care nu are încă profil, apoi teste variate.
- Codul de pe telefon are **12 caractere** (`XXXX-XXXX-XXXX`, cratima se pune automat). Telefonul și laptopul nu au legătură directă, deci tot ce află laptopul încape în cod: scorul calculat pe telefon, funcțiile telefonului (cameră, microfon, mișcare), amprenta dispozitivului, durata expirației, τ și două alerte, plus o semnătură HMAC de 32 de biți. Un cod de 8 caractere ar încăpea doar scorul și semnătura (fără detectarea schimbării telefonului și fără comparația personală).

- **Principiul fizic:** aerul cald și umed din plămâni (~36–37 °C, ~100% umiditate) condensează instant în micro-picături pe sticla mai rece a lentilei frontale, apoi se evaporă treptat în 1–6 secunde.
- **Ce măsurăm în Vanilla JS (160×120 px, ~30 FPS, praguri relative la baseline):**
  - **Claritatea ($S / S_0$):** media diferențelor absolute dintre pixeli vecini grayscale. La aburire scade cu 45–80% după un trigger aleatoriu derivat din `nonce` (după calibrarea de 1,5 s).
  - **Stabilitatea luminozității ($B / B_0$) + filtru de culoare:** condensul păstrează imaginea luminoasă și lăptoasă (`B / B₀ > 0,42`), pe când acoperirea lentilei cu un deget sau obiect opac prăbușește luminozitatea sau produce o nuanță roșiatică.
  - **Curba de evaporare:** revenirea bruscă (< 0,35 s) indică un obiect îndepărtat; evaporarea reală e continuă și exponențială pe parcursul a ~0,9–6,5 s (cu bonus când marginile se limpezesc înaintea centrului), afișată pe un grafic live în timp real.
  - **Sincronizare audio → optic (Web Audio API):** verifică dacă turbulența de aer din microfon precede scăderea clarității pe cameră (cu toleranță la zgomotul ambiental din sală).
- **UX critic:** ecranul cere explicit aer **cald** cu gura deschisă („haaa”, ca pe ochelari), nu suflu cu buzele țuguiate. Pe laptop (unde lentila e mai caldă) evaporarea e mai rapidă (~1–2 s), pragurile relative acoperind ambele cazuri.

### Ponderile testului de pe telefon

| Semnal | Pondere |
|---|---|
| Tremur fiziologic + frecvență (scade ×0,3 în vehicul) | 15% (11% + 4%) |
| 3 comenzi aleatorii (reacție, execuție, giroscop ↔ orientare) | 22% (8% + 7% + 7%) |
| Newton: recul axa Z (12%) + suprafață contact (5%) + microfon palmă/masă (6%) | 23% |
| Propriocepție: asemănare (7%) + închidere (5%) + încetinire în colțuri (6%) | 18% |
| Aburire (condens): claritate la semnal (8%) + luminozitate (5%) + evaporare (6%) + audio→optic (3%) | 22% |

---

Prototip de sistem anti-AI care combină trei idei:

1. **Alinierea valorilor.** Modelele aliniate au un profil moral previzibil: echilibrat, prudent, consecvent. Oamenii sunt rapizi, inconsecvenți, ezită la dilemele grele și iau poziții clare.
2. **Conștiința / prezența.** Conștiința nu se poate testa direct, dar se pot testa lucrurile care o însoțesc la oameni: un corp, timp real, micro-tremurul mâinii.
3. **Reputația și integritatea.** Un cont pseudonim câștigă reputație în timp, iar testul devine tot mai scurt. Fiecare sesiune e comparată cu istoricul contului, ca să fie prinse conturile preluate, vândute sau partajate.
4. **Un corp real, prin telefon.** Contul se leagă de un telefon. Un AI poate imita mouse-ul și tastatura, dar nu poate ține un telefon în mână: senzorii simt tremurul fiziologic, reacțiile la comenzi aleatorii și fizica mișcării.

## Rulare

### Online (recomandat pentru demo)

**https://db-captcha.vercel.app** — HTTPS real, fără avertismente, merge pe orice rețea (inclusiv date mobile). Juriul scanează QR-ul și testează pe telefonul propriu.

Republicare după modificări (din **rădăcina** repo-ului, cont Vercel conectat în CLI):

```bash
vercel deploy --prod
```

Proiectul Vercel are `rootDirectory = anti-ai-captcha`, iar `.vercelignore` din rădăcină încarcă **doar** folderul aplicației (fără `.certs/`, scripturi sau `design/`). Conturile rămân salvate în browser, dar pe o adresă fixă.

### Local (rezervă, fără internet)

**Windows:** dublu-click pe **`start.bat`**. Alternativ, din terminal:

```bash
node start.mjs            # pornește serverul HTTPS și deschide aplicația
node start.mjs --qr       # deschide pagina cu codul QR pentru telefon
node start.mjs --port 9443
```

- **Serverul** pornește pe IP-ul laptopului (`https://<IP>:8443`) și servește doar folderul `anti-ai-captcha/`. E nevoie doar de Node.js, fără alte dependențe.
- **HTTPS e obligatoriu.** Senzorii telefonului și criptografia conturilor nu merg pe `http://`. Laptopul își creează o **autoritate de certificare locală** în `.certs/` (exclus din git).
- **Pe telefon, ca să nu mai apară avertismentul „nesigur”,** instalezi o singură dată certificatul de la `http://<IP>:8080`. Pagina are instrucțiuni pentru iPhone și Android.
- **Laptopul și telefonul trebuie să fie în aceeași rețea.** Dacă rețeaua izolează dispozitivele, folosește hotspot de pe telefon. Dacă Windows întreabă de firewall pentru Node.js, permite „Rețele private”.

## Fluxul aplicației

1. **Cont:** primul ecran, pe laptop și pe telefon. Te conectezi cu utilizator și parolă sau creezi un cont nou.
2. **Legarea telefonului:** obligatorie. Fără telefon legat nu se poate face testul.
3. **Verificare periodică a telefonului:** implicit o dată la 7 zile. Telefonul reface testul de senzori, iar laptopul verifică trei lucruri:
   - dacă **senzorii necesari funcționează** (accelerometru și orientare; giroscopul, microfonul și zona de atingere sunt raportate în plus);
   - dacă **scorul senzorilor** arată un telefon ținut în mână;
   - dacă e **același dispozitiv**.

   Codul de pe telefon are 12 caractere (`XXXX-XXXX-XXXX`, cratima se pune automat). Conține, semnate, scorul, senzorii care au mers și o amprentă scurtă a dispozitivului.
4. **Schimbarea telefonului afectează reputația:**

   | Situație | Efect |
   |---|---|
   | același telefon | nimic |
   | același model, cu datele browserului șterse | −2 |
   | alt telefon | −5 |
   | al doilea telefon diferit în 30 de zile | −12 și cont în observație |

   Toate valorile sunt în `PHONE`, în `app.js`.
5. **Testul anti-robot** pornește de pe laptop: tastare, dileme și, deocamdată, labirintul la pasul „Corp”. Testele finale urmează să fie stabilite.

### Admin

### Testul „Ochi viu” (reflexul pupilar la lumină)

- **Ce face utilizatorul:** ține un ochi la ~15–20 cm de cameră (webcam-ul laptopului sau camera frontală a telefonului). La un moment aleatoriu (din `nonce`) ecranul devine **alb**, apoi **negru**; ecranul însuși e sursa de lumină.
- **Ce măsurăm:** într-o regiune centrală, fracția de pixeli întunecați (pupila) și luminozitatea imaginii, ~30 cadre/s.
- **Cheia anti-fals:** o poză sau un ecran urmează doar luminozitatea globală. O pupilă vie **continuă să se contracte după ce lumina s-a stabilizat** (latență fiziologică ~0,4–0,9 s) și **se dilată după ce întunericul s-a stabilizat**. Măsurăm doar schimbarea de după platoul de lumină, iar deriva luminozității (auto-expunerea camerei) scade încrederea.
- **Semnale:** contracția suplimentară a pupilei, latența (timpul până la 90% din contracție), dilatarea la întuneric. Comparația cu istoricul contului folosește aceleași trei măsurători.
- **În simulare (300 de rulări pe tip):** om în cameră normală 76–92 (median 92), om în cameră luminoasă median 82, reacție slabă median ~50 (cere confirmare); poză/ecran median 21–24, maxim 60 (nu trece).
- **Disponibil:** laptop (webcam) și telefon (QR). Pe telefon, scorul ajunge pe laptop prin codul semnat de 12 caractere. Apare în panoul de admin ca test **gata**: „Rulează acum” sau „Adaugă în ciclu”.
- **Limite:** depinde de lumina din cameră (testul o măsoară și se adaptează, dar sub ~12% lumină de la ecran cere reluare) și de calitatea camerei; ochelarii cu reflexii adaugă zgomot. Nu facem recunoaștere de identitate și nu stocăm imaginea ochiului — doar seria temporală a mărimii pupilei.

### Testul cu ritm („RitmCheck”, testul tactil)

> *„Un AI poate bate orice ritm perfect. Tocmai asta îl trădează: omul simte muzica, nu o măsoară.”*

- **Ce face utilizatorul (~25 s, doar pe telefon):** telefonul transmite un ritm prin **vibrație** (Android) sau prin **clicuri de sunet** (iPhone), cu puls vizual ca rezervă. Butoanele „N-am simțit nimic” / „N-am auzit nimic” schimbă canalul.
  1. **Sincronizare:** bate pe ecran odată cu ritmul (10–14 bătăi, 450–700 ms). La o bătaie aleatoare (după a 6-a) ritmul e perturbat: tempo ±10–15% sau decalaj ±50–80 ms.
  2. **Reproducere:** ascultă de două ori un ritm scurt cu proporții „ciudate” (între proporțiile simple, ex. 1 : 1,68 : 1,32 : 1) și repetă-l din memorie. Se face pentru 2 ritmuri.
- **Ce trădează un om:**

  | Semnal | Ce înseamnă | Bot |
  |---|---|---|
  | **Simplificarea ritmului** (`ratioPull`, cel mai important) | reproducerea e trasă spre proporții muzicale simple (1:1, 1:2, 2:3); măsurăm proiecția spre șablon și câte intervale se mișcă în direcția lui | reproduce exact proporțiile |
  | **Corecția după perturbare** (α) | omul corectează treptat, pe 2–4 bătăi (α ≈ 0,1–0,8, din regresia A[n+1] față de A[n]) | corecție instantă (α = 1) sau deloc |
  | **Eroarea crește cu intervalul** | greșeala e proporțională cu lungimea intervalului (legea scalară a timpului) | zgomot constant sau zero |
  | **Anticiparea și variabilitatea** | omul bate puțin înaintea bătăii, cu variație de zeci de ms | exact pe bătaie sau după ea (reactiv) |
  | **Șocul fizic la atingere** | fiecare atingere mișcă telefonul (accelerometru + giroscop, în 0–120 ms); ferestrele în care vibrează motorul sunt ignorate | atingerile injectate n-au niciun șoc |

- **Reguli dure (→ BOT):** atingeri fără niciun șoc fizic, `pointerType ≠ touch`, proporții reproduse perfect. Dacă senzorii lipsesc, verificarea fizică e **sărită, nu penalizată**.
- **Vibrația e verificată cu accelerometrul:** la început telefonul vibrează de 3 ori; dacă motorul nu apare în senzor (vibrații oprite, economisire baterie), testul trece automat pe sunet. Detectarea folosește salturile bruște dintre eșantioane (motorul la ~150–200 Hz), nu nivelul absolut, ca mișcarea mâinii să nu o ascundă.
- **Boți pentru demo / testare pe laptop:** `phone.html?bot=perfect|reactive|noisy|injectedTaps|simhuman#x=rhythm`. În simulare (200 de rulări): om sintetic 185 HUMAN / 15 incert / 0 BOT; `perfect`, `reactive`, `injectedTaps` 200/200 BOT; `noisy` (ritm exact + zgomot) e de obicei incert, dar trece în ~12% din cazuri — de aceea pe scenă folosim `perfect` sau `injectedTaps`.
- **Pe laptop:** testul apare doar cu QR (fără cameră); raportul are graficul asincroniei pe bătăi și al proporțiilor (stimul vs. reproducere). Adminul are 3 simulări (om, bot cu zgomot, atingeri injectate).
- **Cod:** `anti-ai-captcha/rhythm.js` (generare din `nonce`, transmitere, analiză pură, boți, grafic). Toate pragurile și ponderile sunt în `CONFIG`, la începutul fișierului.

### Calibrare pe dispozitive reale și diagnostic

- **Aburire:** pragul de abur e realist pentru camere reale (webcam: claritatea scade cu cel puțin ~12%, telefon ~16%), iar o expirație sub minim scade scorul ușor (×0,85), fără să-l blocheze sub prag.
- **Ochi viu:** pupila e urmărită ca pată întunecată compactă (nu toți pixelii întunecați), la 320×240; după calibrare se încearcă blocarea expunerii, focalizării și balansului de alb (unde camera permite).
- **„Nu pot măsura” ≠ „robot”:** dacă pupila nu e găsită sau flash-ul nu se vede peste fluctuațiile naturale ale luminii, testul cere reluarea, fără verdict și fără efect asupra reputației.
- **Diagnostic:** în raportul de pe laptop (pentru admin) secțiunea „Diagnostic” arată valorile interne și descarcă datele brute (`.json`); pe telefon, „Detalii tehnice” arată aceleași valori și le poate salva. Datele astea servesc la calibrarea pragurilor pe încercări reale.

### Ochi viu în încăperi luminoase, profilul ochiului și setul de date

- **Lumina din încăpere (măsurată la fiecare test):** la ecran negru pe ochi ajunge doar lumina camerei (A), la ecran alb se adaugă ecranul (S). **Ponderea ecranului** S / (A + S) nu depinde de expunerea camerei, deci arată direct cât de luminoasă e încăperea: ≥ 45% întunecată, 25–45% normală, 12–25% luminoasă, sub 12% foarte luminoasă. Unde camera le raportează, se salvează și timpul de expunere și ISO-ul.
- **Pragurile se scalează după lumină:** reflexul pupilar crește cu logaritmul schimbării de lumină, ln((A + S) / A). Reacția așteptată e 100% când ecranul cel puțin dublează lumina și scade proporțional în încăperi luminoase; pragul de reacție „plină” coboară de la 24% până la 10%. Sub 12% lumină de la ecran reflexul așteptat (< ~4% din aria pupilei) e sub zgomotul camerei, deci testul cere **reluare** cu sfaturi (micșorează lumina, luminozitate maximă, ochiul la 8–10 cm, sau alt test), nu dă verdict de robot.
- **Momentul real al flash-ului:** telefoanele livrează cadrele cu ~120–230 ms întârziere. Momentele de flash și de întuneric se iau din cadrele camerei, nu din ceas, iar primele ~90 ms după fiecare schimbare (saltul optic instantaneu) sunt excluse: se măsoară doar schimbarea **treptată** a pupilei (reflexul are latență ≥ 200 ms).
- **Reflexia ecranului pe cornee:** la mulți oameni ecranul alb se reflectă pe corneea umedă și curbată chiar peste pupilă: pata întunecată se micșorează instant cu 40–75%, de 2–4 ori mai mult decât crește lumina globală, și revine instant la negru. O poză mată se luminează doar proporțional. Reflexia e o dovadă în plus de cornee vie, cu pondere mai mare în încăperile luminoase. Când acoperă pupila, contracția nu se poate citi și se folosește dilatarea de la întuneric.
- **Imagine instabilă:** pupila e filtrată cu o mediană glisantă; dacă peste 28% din cadre au pupila „sărită” (gene, ochelari, reflexii), testul cere reluare.
- **Profilul ochiului:** culoarea irisului (inelul din jurul pupilei), nuanța, luminozitatea și contrastul pupilă–iris intră în istoricul contului și se compară la testele următoare; o culoare foarte diferită (ex. căprui → albastru) cere confirmare.
- **Set de date pentru calibrare:** fiecare test real (laptop sau telefon, inclusiv încercările cu reluare) se salvează local cu datele brute, condițiile, rezultatul și **dispozitivul folosit** (platformă, model, ecran, camera și setările ei). Sub rezultat se alege o **etichetă** (om real / poză / deget / altceva) și o notă, apoi „Exportă setul de date” descarcă un `.json`. Fișierele exportate se pun în `date-calibrare/` (exclus din git).
- **Salvare automată pe server:** fiecare test (și eticheta/nota) se trimite imediat la `/api/dataset`, fără export manual. Pe Vercel ajunge într-un Blob store privat (`cc-teste`); local (`start.bat`) în `date-calibrare/local/`. Fără rețea, testul rămâne marcat și se retrimite la următoarea deschidere. Citirea cere cheia `DATASET_KEY` (variabilă de mediu, copie în `.env.local`); `node tools/descarca-teste.mjs` aduce tot în `date-calibrare/vercel/`.

### Tuning pe testele reale salvate (5 decembrie)

Scorurile au fost recalibrate pe cele 40 de teste salvate automat pe server (etichetate „om” / „deget” din aplicație).

**Aburire (25 de teste de telefon):** oamenii reali care trec (≥ 65) au crescut de la **4 din 24 la 19 din 24**; testul cu degetul a scăzut de la 31 la 21; falsurile sintetice (deget, imagine statică) rămân sub 40.
- **Cadre stricate de la cameră:** telefoanele trimit uneori cadre goale (claritate ~0) care păreau abur sau o „reacție prea rapidă”. Acum se elimină cu o mediană glisantă pe 5 cadre (`despike` în `shared.js`).
- **Durata expirației:** pe multe telefoane microfonul e departe de camera frontală, deci o rafală scurtă (< 0,6 s) nu mai e luată drept expirație; durata se măsoară optic. La scor se cere jumătate din minimul cerut live (`BREATH.scoreExhaleFrac`).
- **Telefon apropiat devreme:** dacă imaginea era deja încețoșată la semnal (frecvent pe Android), sincronizarea e neutră (50), nu „fraudă” (5).
- **Curba de evaporare:** benzi mai largi pentru τ și R², potrivite curbelor reale de telefon.
- **Lentilă acoperită:** aburul păstrează sau crește luminozitatea (oameni 92–128%), un deget o scade (76%) → sub 82% (`BREATH.fingerBright`) testul e respins.

**Ritm (4 teste):** testele reale ale lui Ștefan au crescut de la 42 / 32 / 58 la **71 / 64 / 67**, boții simulați au rămas neschimbați. Oamenii reali bat mult mai liber decât în simulare (±90–130 ms), așa că atunci când zgomotul face măsurătorile fine imposibile (`sloppySd`, `sloppyRelErr`), α, simplificarea și eroarea scalară devin **neutre**, nu „ca un bot”; verificarea fizică (șocul atingerii) rămâne apărarea principală.

**Ochi viu (25 de teste reale, toate în încăperi luminoase: ecranul aducea 2–26% din lumina de pe ochi):** înainte, 6 teste reale primeau verdict de robot (scor 18–30), pentru că saltul optic de la flash și pragurile fixe pentru lumină normală dominau măsurătoarea. Acum: 5 trec (67–88), 3 cer confirmare (43–47, toate cu reflexie pe cornee), 2 rămân sub 40, iar 15 cer reluare cu motivul corect (10 „încăpere prea luminoasă”, 3 „imagine instabilă”, 2 „pupila negăsită”, inclusiv proba cu poza). Testele folosite ca referință au fost șterse după calibrare.

### A doua rundă de tuning (83 de teste de pe server, 5 decembrie seara)

**Aburire (43 de teste):** oamenii care trec (≥ 65) au crescut de la **34 din 41 la 38 din 41**; testul cu degetul rămâne respins (32), proba suspectă de pe laptop (lentilă acoperită) la 41, iar simulările (deget, imagine statică) nu se schimbă.
- **Telefon adus la gură înainte de semnal** (cel mai des întâlnit): claritatea e deja jos când apare semnalul, deci momentul suflului nu se vede. Înainte asta dădea automat 45 la „Condens la semnal”. Acum, dacă lentila se limpezește apoi **lent și continuu** (abur care se evaporă, nu revenire bruscă ca la un deget sau o defocalizare), condensul primește 75.
- În același caz, **durata expirației** și **sincronizarea audio** nu se pot măsura, deci sunt neutre, nu penalizate.
- **Curba de revenire:** o revenire lentă (τ ≥ 1,5 s) în care mediile pe 300 ms urcă aproape mereu e recunoscută ca evaporare chiar dacă începutul e zgomotos (mâna se mișcă) și R² iese mic.

**Ritm (14 teste):** toți cei 12 oameni reali trec acum (67–100); înainte 6 dintre ei rămâneau la 58 („incert”). Boții simulați au exact aceleași verdicte (perfect, reactive, injectedTaps: 200/200 BOT; noisy: 27 HUMAN / 165 incert / 8 BOT).
- Oamenii reali repetă ritmul cu 8–52% eroare (boții ≤ 6,3%). Peste 10% eroare, tragerea spre proporții simple se pierde în zgomot, deci e neutră (`sloppyRelErr` 0,22 → 0,10).
- Când lipsesc atingeri după perturbare (sub 4 perechi), corecția α e „nemăsurabilă” (neutră), nu „instantă ca un bot”.

Testele folosite la calibrare au fost apoi șterse de pe server (Blob `cc-teste`) și din `date-calibrare/vercel/`, ca următoarea rundă să pornească doar cu teste noi.

Analiza se poate repeta oricând: `node tools/descarca-teste.mjs` (cu `DATASET_KEY` în `.env.local`) aduce testele în `date-calibrare/vercel/`, iar `summarizeBreath` / `summarizePupil` (`shared.js`) și `Ritm.summarize` (`rhythm.js`) se pot rula în Node pe câmpul `brut` al fiecărui test.

### Contribuțiile lui Tavi (integrate)

- **Profilul 3D** (`profile.html`, `body3d.js`, `bodydata.js`, `bodymesh.js`, Three.js inclus local):
  - **Manechinul** e o singură suprafață netedă (funcție de distanță + Surface Nets, generată în browser în ~0,2 s), cu schelet intern, deci brațul și capul se mișcă natural. Se rotește prin tragere.
  - **Zonele:** ochi ← „Ochi viu”, gură ← aburirea, palmă / antebraț ← testul cu ritm. Hover = contur luminos, etichete cu scorul, click = zoom + animație (scanarea irisului cu reflexul pupilar; respirația care rămâne în aer, cu hologramă din linii; brațul ridicat cu pulsuri de atingere) și panoul cu statisticile ultimului test.
  - **Butonul „▶ Fă testul …”** din panoul fiecărei zone pornește exact testul zonei (pe laptop direct ecranul testului, pe telefon `phone.html#x=<test>`).
  - **Factorul de încredere** (scorurile pe zone + reputația) transformă manechinul parte cu parte: spre **cyborg** (metal, inele luminoase, vizieră roșie) sau spre **om** (piele, haine, ochi, sprâncene, păr).
  - **Pe telefon:** după test, „Vezi profilul 3D” duce codul semnat în `profile.html`, unde e verificat automat cu secretul telefonului și adăugat la profil. Pe ecranul îngust manechinul ocupă tot ecranul, iar factorul de încredere devine o bară jos.
  - **Demo:** `profile.html?demo=human|cyborg|mixed` (date marcate „Date demo”).
- **PursuitCheck** (`pursuitcheck/`, TypeScript + Vite): urmărești 12 s un cerc; iluzia de mișcare a fundalului face omul să devieze sistematic, un AI care citește poziția reală nu. Pe telefon, „Simon spune” (tremor + atingeri). Build-ul (`npm run build`) e copiat în `anti-ai-captcha/pursuit/`, deci rulează la `/pursuit/` (linkul a fost scos din panoul de admin, pagina rămâne accesibilă direct).

### Alegerea testelor (admin)

- În `admin.html`, secțiunea **Teste** listează toate testele din registrul `CC.TESTS` (`shared.js`). Fiecare are **„▶ Rulează acum”** (pornește o verificare cu acel test, pe contul adminului, pe laptop sau telefon — testul ales ajunge și pe telefon prin QR) și **„Adaugă în / Scoate din ciclu”** (ce teste primesc utilizatorii la verificările obișnuite; cel puțin unul rămâne activ).
- Un test nou se adaugă în `CC.TESTS` cu `ready: true` când are implementare; până atunci apare ca „În lucru”.


- **`admin.html`** (link „Admin” în antet, doar pentru admini). Conturile **`stefan`**, **`rares`** și **`tavi`** sunt admini principali: rolul nu li se poate retrage, iar conturile nu pot fi șterse.
- **Din panou:**
  - faci sau retragi alți admini;
  - legi un telefon simulat sau dezlegi telefonul;
  - ceri verificarea telefonului acum;
  - avansezi timpul (+1 zi);
  - resetezi profilul sau ștergi orice alt cont (inclusiv alți admini numiți din panou);
  - pornești demonstrațiile: graficul de farmare a reputației, preluarea contului altcuiva și profilul 3D.
- **Adminii pot face testul fără telefon** și pot simula telefoane (același, altul, emulator).
- **Rolurile, ca și conturile, sunt salvate local, în browser.** Sunt potrivite pentru demo, nu ca protecție reală.

## Cum funcționează

### Cele 3 straturi ale testului

| Strat | Ce face utilizatorul | Ce măsurăm | Pondere |
|---|---|---|---|
| **01 · Prezență** | Tastează o frază; restul e pasiv | Variația vitezei și curbura mouse-ului, ritmul tastării, textul lipit | 30% |
| **02 · Valori** | Răspunde la 4 micro-dileme pe un slider | Polarizarea, ezitarea (dileme grele față de ușoare), consecvența pe o întrebare reformulată cu scala inversată, ajustările slider-ului | 35% |
| **03 · Corp** | Duce o bilă printr-un labirint (mouse, deget sau înclinare) | Micro-tremurul, variația vitezei, micro-corecțiile, durata | 35% |

Scorul final dă trei verdicte: **Om** (≥ 65), **Incert** (40–64, care cere semnale suplimentare) sau **Bot probabil** (< 40). Fiecare semnal vine cu o explicație, ca verdictul să fie transparent.

### Conturi (utilizator + parolă)

**Primul ecran, și pe calculator, și pe telefon, e conectarea la cont.** Reputația, istoricul testelor, amprenta comportamentală și telefonul legat țin de cont.

- **Pe calculator:**
  - alegi un cont din listă (fiecare arată nivelul, reputația, numărul de teste și dacă are telefon legat), introduci parola și te conectezi;
  - sau creezi un **cont nou**;
  - pe același calculator pot exista mai multe conturi. Butonul **„Ieși”** din antet te duce înapoi la listă.
- **Legarea telefonului:** codul QR de legare trimite pe telefon și datele contului, **fără parolă** (`user.salt.hash.iter`). Pe telefon te conectezi cu **aceeași parolă**, apoi faci testul. După aceea, codurile QR pentru teste merg doar dacă pe telefon ești conectat la acel cont.
- **Pe telefon, în modul solo** (fără QR): alegi un cont de pe telefon sau creezi unul. Rezultatele testelor solo rămân în istoricul contului de pe telefon.
- **Securitate:**
  - parola nu e salvată nicăieri, rămâne doar un hash PBKDF2-SHA256 (150.000 de iterații, sare aleatorie);
  - după 5 parole greșite, contul se blochează 30 s;
  - sesiunea ține cât e deschis tab-ul.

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

**La fiecare test,** pasul „Corp” se face cu telefonul (inclusiv cu legare automată la prima scanare, dacă nu există deja un telefon legat):
1. Calculatorul afișează un cod QR cu un **nonce nou** (un număr de unică folosință).
2. Pe telefon, utilizatorul **ține telefonul nemișcat 4 secunde** (tremur + calibrare mediu), execută **3 comenzi aleatorii**, atinge **5 puncte** (Newton + microfon palmă/masă) și **redesenează pe întuneric** o formă memorată 2 s.
3. Telefonul analizează local datele și trimite doar **scorul, semnat**: `cod = scor (7 biți) + HMAC-SHA256(secret, nonce|scor)` trunchiat la 33 de biți, scris în base32 Crockford.
4. Calculatorul verifică semnătura. Un cod nu poate fi falsificat fără secret și nu poate fi refolosit, pentru că nonce-ul se schimbă.

| Semnal pe telefon | Ce prinde |
|---|---|
| Tremur fiziologic (RMS după filtru trece-sus) | Telefon pe masă (~0) sau emulator (exact 0) |
| Frecvența tremurului (vârf în 3–14 Hz) | Spectru atipic pentru o mână |
| Timp de reacție la comenzi | Reacții instantanee (< 120 ms), imposibile pentru un om |
| Comenzi aleatorii executate | Scripturi care nu pot ști ce urmează |
| Consecvență giroscop ↔ orientare | Orientare schimbată fără rotație fizică, tipic pentru emulatoare și date falsificate |
| Recul fizic pe axa Z + suprafață de contact (`radiusX × radiusY`) | Click-uri injectate software (`isTrusted = false`, recul 0, arie fixă) |
| Microfon palmă vs. masă | Telefon sprijinit pe o suprafață rigidă în loc să fie ținut în palmă |
| Propriocepție (Procrustes, închidere, încetinire în colțuri) | Boți care copiază coordonatele exacte sau adaugă zgomot artificial |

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

- **Simulează un bot naiv** (`index.html#admin=bot`, nu mai are link în panou): generează date de tip script (linii drepte, ritm constant, răspunsuri pe la 50%).
- **Boții pentru testul cu ritm:** `phone.html?bot=perfect|reactive|noisy|injectedTaps|simhuman#x=rhythm`.
- **Poate cineva să-și crească reputația pe nedrept?:** grafic cu 5 conturi simulate pe 20 de teste.
- **Avansează timpul cu o zi:** arată urcarea de nivel fără să aștepți.
- **Preia contul altcuiva:** încarcă un cont cu istoricul altei persoane. Faceți un test și sistemul ar trebui să ceară verificare de integritate.
- **Simulează un telefon / telefon real / emulator:** generează date de senzori sintetice (inclusiv atingeri Newton, microfon și desen pe întuneric) și un cod semnat real, ca fluxul cu telefon să poată fi arătat și fără hosting.

## Structura

```
start.bat / start.mjs  # pornire: server HTTPS local + certificat + deschide aplicația
anti-ai-captcha/
├── index.html         # calculator: profil, tastare, dileme, labirint/telefon, verdict, simulare
├── app.js             # straturi, scoruri, reputație, integritate, legarea telefonului
├── phone.html         # pagina de telefon: tremur + comenzi + atingeri Newton + desen pe întuneric → cod/verdict
├── phone.js           # senzori, microfon (palmă vs. masă), touch, canvas propriocepție
├── shared.js          # comun: HMAC/coduri, registrul de teste, aburire, Ochi viu, date sintetice, setul de date
├── rhythm.js          # testul cu ritm: generare, vibrație/sunet/puls vizual, atingeri, analiză, boți, grafic
├── auth.js            # conturi: user + parolă (PBKDF2), conturile echipei, sesiune, roluri admin, transfer prin QR
├── admin.html / admin.js  # panoul de admin
├── profile.html / profile.js  # profilul 3D (în special pe telefon), cu preluarea automată a codului
├── body3d.js          # scena 3D: manechinul, zonele, animațiile, panourile, transformarea cyborg ↔ om
├── bodymesh.js        # corpul neted (SDF + Surface Nets) și greutățile pe schelet
├── bodydata.js        # datele pe zone (ochi / gură / palmă) și factorul de încredere
├── api/dataset.js     # funcția Vercel care salvează testele în Blob (setul de date pentru calibrare)
├── qr.html            # cod QR mare pentru telefon
├── style.css          # temă luminoasă/întunecată, responsive
└── vendor/            # qrcode-generator 1.4.4 (MIT) și three.js r170 (MIT), incluse local
tools/descarca-teste.mjs  # descarcă testele salvate pe server în date-calibrare/vercel/
```

Tot ce ține de configurare e la începutul fișierului `app.js`: `DILEMMAS`, `WEIGHTS`, `THRESHOLDS`, `TIERS`, `REP`, `FINGERPRINT`, `INTEGRITY`.

## Limite cunoscute

- **Pragurile sunt euristice** și trebuie calibrate pe sesiuni reale.
- **Un bot construit special** pentru acest test poate imita semnalele. Orice test comportamental poate fi imitat în cele din urmă.
- **Profilul e salvat doar în browser** (`localStorage`). În producție e nevoie de un server, de legarea de dispozitiv (passkeys / attestation) și de proof of personhood.
- **Conturile sunt locale, nu sincronizate.** Fiecare dispozitiv are lista lui de conturi, iar telefonul primește contul doar prin QR-ul de legare. Hash-ul parolei din QR permite ghicirea offline a unei parole slabe, iar ștergerea datelor din browser șterge conturile. Nu există recuperare a parolei. Varianta corectă e un backend cu conturi pe server (sau passkeys).
- **Amprenta comportamentală e o dată biometrică.** Cere consimțământ explicit, stocare criptată și conformitate GDPR.
- **Accesibilitatea:** persoanele cu dizabilități motorii nu trebuie blocate de stratul „Corp”. Ar fi nevoie de o alternativă.
- **Telefon, microfon și senzori:** secretul ajunge pe telefon prin QR (oricine fotografiază codul îl poate copia) și stă în `localStorage`. Microfonul cere permisiune explicită de la utilizator, iar `Touch.radiusX` / `radiusY` pot lipsi pe unele iPhone-uri sau browsere. Pragurile pentru palmă/masă și detectarea vehiculelor sunt euristice, calibrate pe date sintetice. În producție, telefonul ar trebui să genereze o cheie proprie (WebAuthn / passkey, cu atestare hardware), iar rezultatul să ajungă la server direct. Un atacator cu un telefon real ținut de un om plătit trece în continuare testele fizice. Telefonul dovedește un corp, nu intenția lui.

## Cercetare: alte teste fizice cu telefonul / NFC

Cinci analize independente au comparat câte o familie de teste fizice, cu aceeași grilă (6 criterii × 5 puncte = 30): **senzori de mișcare** (8 teste), **cameră și puls** (7), **NFC** (7), **atestare hardware și passkeys** (7), **proximitate, audio și atingere** (8). Mai jos e sinteza lor.

### 1. Verificarea rapoartelor

- **Structură:** toate cele 5 respectă formatul cerut: secțiunile pe test, tabelul comparativ, recomandarea, sursele, iar faptele sunt marcate „verificat / estimat / incert”.
- **Fapte cheie verificate (corecte):**
  - Web NFC există doar în Chrome pe Android (≥ 89) și citește doar NDEF, nu APDU, deci **pașaportul sau CEI nu pot fi citite din browser**;
  - WebAuthn prin NFC merge și pe iPhone;
  - nu există API web pentru barometru, iar magnetometrul e ascuns în spatele unui flag în Chrome;
  - passkey-urile de pe telefoanele obișnuite întorc atestare `none`;
  - `Touch.force` e adesea 0 pe telefoanele fără senzor de presiune;
  - aprinderea blițului (torch) pe iOS Safari e corect marcată ca incertă.
- **De reținut:** punctajele sunt judecăți ale fiecărui agent, iar scala diferă puțin de la un raport la altul. Diferențele de 1–2 puncte nu contează. Totalul cu ponderi egale favorizează testele ieftine, așa că mai jos dublez ponderea criteriului **Anti-AI**, scopul proiectului (maxim 35).
- **Cifrele din studii** (acuratețe PPG, rate de eroare la mers) vin în mare parte din rezumate. Verificați-le în lucrarea originală înainte de a le pune pe un slide.

### 2. Problemă critică găsită în prototip

> **Scorul e calculat și semnat pe telefon.** Cine are secretul din QR-ul de legare poate apela `CC.makeCode(secret, nonce, 1.0)` și obține un cod valid cu scor 100, fără niciun senzor.

Patru din cinci rapoarte ajung independent la aceeași concluzie: **fără verificare pe server și fără o cheie hardware, niciun test de senzori nu rezistă unui atacator care țintește anume sistemul.** Repararea are două părți:

1. **Telefonul trimite caracteristicile brute, iar analiza o face verificatorul** (calculatorul acum, serverul în producție). Codul de 8 caractere nu are loc pentru ele, deci e nevoie de alt canal: QR afișat pe telefon și citit de webcam, sunet, sau backend.
2. **Semnătura se face cu un passkey sau o cheie din Secure Enclave / StrongBox** (cipul securizat al telefonului) în locul secretului HMAC din QR.

### 3. Clasament comun (doar candidații de top din fiecare raport)

| Test | Familie | Anti-AI | Total /30 | Ponderat /35 | Merge din browser | Ce adaugă |
|---|---|---|---|---|---|---|
| Cod dinamic de pe ecranul laptopului, citit cu camera telefonului | cameră | 3 | 25 | **28** | da | proximitate față de calculatorul sesiunii |
| Consecvență fizică între senzori (întărită) | mișcare | 3 | 25 | **28** | da (există parțial) | fizică reală, invizibil pentru utilizator |
| Comenzi aleatorii de înclinare | mișcare | 3 | 24 | 27 | da (există) | challenge-response |
| Ritm de atingeri sincronizat cu laptopul | proximitate (+mișcare) | 3–4 | 23–24 | **27** | da | aceeași mână reacționează la ecranul laptopului |
| Tag NTAG 424 DNA (SUN) + corelare cu senzorii | NFC | 3–4 | 23–24 | 27 | doar Android complet | obiect fizic real lângă calculator |
| Face ID / amprentă (user verification) | atestare | 2 | 25 | 27 | da | interacțiune locală, ieftin |
| Passkey hybrid (QR + Bluetooth de la laptop la telefon) | atestare/proximitate | 3–4 | 20–21 | 23–25 | da (Bluetooth pe laptop) | proximitate verificată de sistemul de operare |
| Consecvență între mișcarea văzută de cameră și giroscop | cameră | 4 | 21 | 25 | da | contra video injectat |
| Rezultatul senzorilor semnat cu cheie hardware | atestare | 3 | 21 | 24 | da (cere domeniu fix) | **repară falsificarea scorului** |
| Puls cu degetul pe cameră și blițul aprins | cameră | 3 | 21 | 24 | Android da, iOS incert | țesut viu |
| Pașaport / CEI cu dovadă zero-knowledge | NFC | 5 | 17 | 22 | **nu** (aplicație nativă) | **persoană unică** |
| Play Integrity / App Attest | atestare | 4 | 13 | 17 | **nu** (aplicație nativă) | dispozitiv real, nealterat |

**Respinse în unanimitate sau aproape:**
- **Vocea:** se clonează ușor și e biometrie.
- **Pulsul din video-ul feței:** are bias de ten, iar deepfake-urile au deja puls.
- **Mersul (gait):** exclude utilizatorii de scaun cu rotile.
- **Barometrul:** nu are API web.
- **Cardul bancar:** cade sub regulile PCI (securitatea datelor de card) și nu aduce valoare anti-AI.
- **Tap-ul telefon-la-telefon:** cere aplicații native pe ambele dispozitive.
- **UWB:** merge doar în aplicații native.
- **Atestarea „direct”:** pe telefoanele obișnuite întoarce `none`.

### 4. Concluzia: ce lipsește de fapt

Patru din cinci rapoarte au ajuns independent la **aceeași gaură**: telefonul dovedește că există o mână, dar **nu că mâna e lângă calculatorul de pe care se face sesiunea**. Cel mai realist atac rămâne:

> un om plătit ține telefonul în altă parte, iar botul face restul pe desktop.

Testele care închid această gaură (codul de pe ecranul laptopului, ritmul sincronizat, tag-ul NFC lângă monitor, passkey-ul hybrid) au în comun un lucru: **telefonul trebuie să reacționeze la ceva ce apare acum pe calculatorul sesiunii.** Aceasta e direcția cu cel mai mare câștig.

### 5. Recomandarea finală

#### Cea mai bună implementare pentru hackathon: un test de 15 s cu telefonul lângă calculator

```
calculator: arată nonce + comenzile (NU pe telefon)
  └─ telefon: 4 s nemișcat (tremur)                          ← există
  └─ telefon: execută 3 comenzi văzute pe ecranul laptopului ← 1–2 h
  └─ telefon: 5 atingeri în ritmul unui stimul de pe laptop  ← 6–8 h
  └─ consecvență fizică pe toate datele                      ← 3–4 h
  └─ cod semnat (nonce + secvența detectată + scor)
```

| Prioritate | Ce | De ce | Efort |
|---|---|---|---|
| **1** | **Comenzile de înclinare afișate pe calculator, nu pe telefon.** Telefonul raportează secvența detectată, iar calculatorul o compară cu cea afișată. | Cea mai ieftină schimbare cu cel mai mare efect: un script de pe telefon nu mai poate citi provocarea, iar testul dovedește că cine ține telefonul **vede ecranul calculatorului**. | 1–2 h |
| **2** | **Ritm de atingeri sincronizat cu un stimul de pe laptop**, plus `radiusX`/`force` citite pasiv, ca bonus. | Leagă în timp real mâna de ecranul sesiunii. Nu cere permisiuni noi și merge pe iOS și Android. Recomandat de 2 rapoarte independent. | 6–8 h |
| **3** | **Consecvența fizică întărită** (gravitație + giroscop + orientare), cu pondere mai mare decât tremurul. | Invizibilă pentru utilizator. Atacatorul trebuie să simuleze fizică completă, nu doar unghiuri. | 3–4 h |
| **4** | **Passkey în locul secretului HMAC** (după deploy, cere domeniu fix). | Repară problema critică din secțiunea 2. | ~1 zi |

**Dacă rămâne timp:** pulsul cu degetul pe cameră, făcut în aceleași 4 s de nemișcare (fără pas nou pentru utilizator). E doar un bonus, pentru că pe iPhone blițul e incert.

**Pentru pitch, ca planuri de viitor:**
- **Pașaport / CEI cu dovadă zero-knowledge** (zkPassport / Self): singura soluție pentru **unicitatea persoanei**, cerută doar pentru scoruri incerte repetate. Suportul pentru CEI e de confirmat.
- **Aplicație nativă cu Play Integrity / App Attest:** face credibile datele senzorilor.
- **Analiza pe server.**

#### Ce rămâne nerezolvat, orice am alege
**Un om plătit, cu un telefon real, așezat lângă laptop, trece toate testele fizice.** Corp nu înseamnă proprietarul contului și nici intenția lui. Acest caz e acoperit doar parțial, de straturile de Reputație și Integritate. Spuneți-o deschis juriului.

## Idei următoare

- Un „bot deștept”, care imită oamenii mai bine, ca să arătăm în demo unde se oprește detecția.
- Backend cu profiluri pe server și amprente separate pe tip de dispozitiv.
- Calibrarea pragurilor pe date reale de la utilizatori.
- Publicarea pe Vercel pentru demo pe mobil.
- Pulsul prin camera telefonului (PPG: degetul pe cameră, cu blițul aprins) ca semnal suplimentar al unui corp viu.
- Trimiterea automată a rezultatului de pe telefon (backend/WebSocket) în locul codului tastat.
