# DB-Hackathon: BIOSEAL · Active Biophysical Liveness & Continuity

> Hackathon 2080 · *Ești uman? CAPTCHA a murit, dovedește-o altfel.*
> BIOSEAL e **succesorul CAPTCHA**: o **metodă științifică de atestare bio-fizică a unui om viu**.
> CAPTCHA întreba dacă *vezi* ca un om; BIOSEAL certifică faptul că *ești* un om viu:
> orice laptop sau telefon devine un instrument de măsură care dovedește că în fața lui se află un **organism uman viu**
> (nu un AI, un deepfake în timp real sau un agent autonom) și că este **același om** în timp.
> Măsurăm fizică pe care un model nu o poate genera: condensul respirației, reflexul pupilar și felul în care un sistem nervos simte un ritm.

**Online:** https://db-captcha.vercel.app (HTTPS, merge pe orice rețea, inclusiv pe date mobile).

Acest document descrie **ce e implementat acum**. Istoricul complet al schimbărilor e în `git log`.

---

## Cuprins

1. [Pe scurt](#pe-scurt)
2. [Fluxul unei atestări](#fluxul-unei-atestări)
3. [Cele 3 teste](#cele-3-teste)
4. [Telefonul: legare, verificare periodică, coduri semnate](#telefonul-legare-verificare-periodică-coduri-semnate)
5. [Conturi, reputație, comparația cu istoricul](#conturi-reputație-comparația-cu-istoricul)
6. [Profilul 3D (manechinul)](#profilul-3d-manechinul)
7. [Panoul de admin](#panoul-de-admin)
8. [Setul de date și calibrarea pe teste reale](#setul-de-date-și-calibrarea-pe-teste-reale)
9. [Demo de integrare DB Vault (`/db`)](#demo-de-integrare-db-vault-db)
10. [Politica de atestare](#politica-de-atestare-câte-teste-și-cât-de-strict-policyjs)
11. [Frontend și backend](#frontend-și-backend-unde-se-calculează-scorul)
12. [Rulare și deploy](#rulare-și-deploy)
13. [Structura codului](#structura-codului)
14. [Limite cunoscute și idei următoare](#limite-cunoscute-și-idei-următoare)

---

## Pe scurt

| Ce | Cum |
|---|---|
| **Teste** | 3 teste fizice: **Aburire** (gură), **Ochi viu** (ochi), **Ritm tactil** (palmă). Câte se cer depinde de importanța operațiunii și de încrederea în cont (1–3, `policy.js`). Adminul alege care sunt în ciclu. |
| **Unde** | Pe camera laptopului (aburire, ochi viu) sau pe telefon, prin cod QR (toate trei; ritmul merge și pe calculator, cu sunet și click / Space). |
| **Verdict** | Indice de certitudine biologică 0–100: **≥ 65 om viu**, 40–64 incert, < 40 sintetic. Fiecare semnal are o explicație, deci verdictul nu e o cutie neagră; rezultatul e un certificat tehnic de atestare. |
| **Confirmare** | Dacă primul scor e sub pragul contului sau diferă mult de istoricul lui, se cere automat un al doilea test. |
| **Reputație** | Crește încet cu testele reușite și scade repede la un verdict „sintetic”; pragul de convingere depinde de nivel. |
| **Telefon** | Legat de cont o singură dată, reverificat la 7 zile. Rezultatele de pe telefon ajung pe laptop printr-un cod semnat de 12 caractere. |
| **Profil 3D** | Un manechin cu zone (ochi, gură, palmă) care arată ultimul rezultat al fiecărui test și se transformă spre **om** sau spre **cyborg**. |
| **Scor pe server** | Browserul și telefonul trimit doar datele brute; algoritmii și pragurile rulează pe server (`/api/score`). |
| **Date reale** | Fiecare test real se salvează pe server (Vercel Blob), iar pragurile au fost recalibrate pe ele. |

---

## Fluxul unei atestări

1. **Contul.** Primul ecran, pe laptop și pe telefon: utilizator + parolă sau cont nou.
2. **Legarea telefonului** (obligatorie pentru utilizatorii obișnuiți; adminii pot testa și fără). QR-ul de legare apare direct pe ecranul principal cât timp contul nu are telefon. Testul făcut la legare **se salvează ca test normal** (istoric + zona lui pe manechin).
3. **Verificarea periodică a telefonului**, la 7 zile (`PHONE.checkEveryDays`): același test pe telefon, plus verificarea senzorilor și a dispozitivului. Și acest test se salvează în istoric.
4. **Testul.** Planul (`policy.js`) stabilește câte teste trebuie trecute; fiecare test se alege din ciclu: întâi testele pe care contul nu are încă profil, apoi variat (`pickTestForAccount`). Se face pe camera laptopului sau, prin QR, pe telefon.
5. **Confirmarea.** Sub pragul de convingere sau cu un rezultat foarte diferit de obiceiul contului → al doilea test, cu `nonce` nou.
6. **Raportul** pe laptop: ID, graficele (curba aburirii, pupila, ritmul), rundele, efectul asupra reputației și parametrii măsurați. Se descarcă în **Markdown** sau se tipărește ca **PDF**. Adminii văd și secțiunea **Diagnostic**, cu valorile interne și datele brute (`.json`).

Rezultatul final se scrie în `profile.zoneLast[test]`, de unde îl citește manechinul.

---

## Cele 3 teste

Registrul testelor e `CC.TESTS` în `shared.js`. Un test nou se adaugă acolo cu `ready: true` când are implementare (`newton` apare ca „În lucru”).

### 1. Aburirea camerei (`breath` → gură)

- **Ce face utilizatorul:** la semnal, expiră aer **cald** cu gura deschisă („haaa”, ca pe ochelari) pe camera frontală sau pe webcam.
- **Principiul fizic:** aerul din plămâni (~36 °C, ~100% umiditate) condensează pe lentila mai rece, apoi se evaporă treptat, exponențial, în 1–6 s.
- **Ce măsurăm** (160×120 px, ~30 cadre/s, totul relativ la cadrele de calibrare):
  - **claritatea** S/S₀ (diferențele dintre pixeli vecini): aburul o scade cu 12–80%;
  - **luminozitatea** B/B₀: aburul o păstrează sau o crește (imagine lăptoasă), un deget o scade (sub 82% → respins);
  - **curba de revenire** `s(t) = S₀ − (S₀ − s_min)·e^(−t/τ)`: constanta τ, calitatea potrivirii R² și consecvența cu durata expirației; o revenire bruscă înseamnă un obiect îndepărtat;
  - **durata expirației**, din microfon (turbulență) sau optic; minimul e 2 s sau ~70% din obiceiul contului;
  - **sincronizarea audio → optic**: turbulența din microfon trebuie să preceadă scăderea clarității.
- **Temperatura și umiditatea:** vremea de afară (Open-Meteo, locație rotunjită la ~10 km, cu permisiune) și alegerea „În interior / Afară” dau τ așteptat (formula Magnus). Laptopul trimite condițiile telefonului prin QR. Fără locație: 21 °C, 45%.
- **Cazuri reale tratate:** cadrele goale ale camerei sunt eliminate (mediană pe 5 cadre); telefonul apropiat de gură înainte de semnal nu mai e penalizat dacă lentila se limpezește apoi lent și continuu.
- **Telefon lipit de gură:** cât timp lentila e acoperită (imagine întunecată), expirația nu se consideră încheiată. Dacă după îndepărtare imaginea e clară în cel mult 1 s, nu s-a depus abur: testul cere **reluare cu sfaturi** (3–5 cm de gură, fără să atingi lentila), nu dă verdict. Un deget pe lentilă primește tot reluare, deci nu trece.

### 2. Ochi viu (`iris` → ochi)

- **Ce face utilizatorul:** ține un ochi la ~10–20 cm de cameră. La un moment aleatoriu (din `nonce`) ecranul devine **alb**, apoi **negru**; ecranul e sursa de lumină.
- **Cheia anti-fals:** o poză urmează doar luminozitatea globală. O pupilă vie **continuă să se contracte după ce lumina s-a stabilizat** (latență ~0,2–0,9 s) și se dilată din nou la întuneric. Se măsoară doar schimbarea treptată, fără primele ~90 ms după fiecare salt de lumină.
- **Lumina din încăpere** (măsurată la fiecare test): ponderea ecranului S / (A + S) arată cât de luminoasă e camera, independent de expunerea camerei: ≥ 45% întunecată, 25–45% normală, 12–25% luminoasă, sub 12% foarte luminoasă (`ROOM` în `api/_lib/scoring.js`).
  - Reacția așteptată scalează cu ln((A + S) / A), deci pragurile coboară în încăperile luminoase.
  - Sub 8% lumină de la ecran, reflexul e sub zgomotul camerei: testul cere **reluare cu sfaturi**, nu dă verdict de robot.
  - **Încăpere luminoasă** (reacție așteptată sub 50%, `ROOM.brightExpected`), ca pe o scenă: pupila e deja strânsă și abia reacționează (în testele reale din 5–6 dec., contracția a fost 0–1%). Pragurile coboară la nivelul zgomotului (3–8%), iar **reflexia ecranului pe corneea vie** ajunge pentru „om” (scor 72–84). Fără reflexie și fără reacție, testul cere reluare, nu dă verdict de robot. Pozele rămân respinse (regresie sintetică: 0 din 200 trec).
- **Detalii reale:** momentul flash-ului se ia din cadrele camerei (telefoanele întârzie 120–230 ms); reflexia ecranului pe cornee e o dovadă în plus de ochi viu; peste 28% cadre cu pupila „sărită” → reluare (imagine instabilă).
- **Pupilă prea mică în imagine** (sub 1,2% din zona centrală, `ROOM.smallPupil`): ochiul e prea departe sau încăperea luminoasă a strâns deja pupila, iar un pixel de margine schimbă suprafața cu zeci de procente. Dacă rezultatul n-ar trece sau reacția e neplauzibil de mare pentru lumina dată, testul cere **reluare cu sfaturi** (ochiul la ~8 cm, lumină mai slabă).
- **Profilul ochiului:** culoarea irisului, nuanța și contrastul pupilă–iris se compară cu istoricul contului. O culoare foarte diferită cere confirmare. Culoarea din ultimul test apare și pe ochii manechinului.
- **Confidențialitate:** nu salvăm imaginea ochiului și nu facem recunoaștere de identitate, doar seria temporală a mărimii pupilei și culoarea medie a irisului.

### 3. Ritm tactil (`rhythm` → palmă, pe telefon sau calculator, ~25 s)

> *Un AI poate bate orice ritm perfect. Tocmai asta îl trădează: omul simte muzica, nu o măsoară.*

- **Ce face utilizatorul:** telefonul transmite un ritm prin **vibrație** (Android) sau **clicuri** (iPhone), cu puls vizual ca rezervă.
  1. **Sincronizare:** bate odată cu ritmul; la o bătaie aleatoare tempo-ul sau faza se schimbă.
  2. **Reproducere:** ascultă de două ori un ritm cu proporții „ciudate” și îl repetă din memorie (2 ritmuri).
- **Semnale:** simplificarea spre proporții muzicale simple (cel mai important), corecția treptată după perturbare (α), eroarea care crește cu intervalul, anticiparea, șocul fizic al fiecărei atingeri (accelerometru + giroscop).
- **Reguli dure → BOT:** atingeri fără niciun șoc fizic, `pointerType ≠ touch`, proporții reproduse perfect. Senzorii lipsă înseamnă verificare sărită, nu penalizată.
- **Pe calculator** (`device: 'desktop'`): ritmul vine prin sunet, iar bătăile se dau cu mouse-ul, touchpad-ul, ecranul tactil sau tasta Space. Se acceptă doar evenimente `isTrusted`. Fără accelerometru, verificarea șocului fizic e sărită și rămâne doar semnătura ritmului, deci varianta de pe calculator e mai slabă: un bot care imită ritmul uman și trimite click-uri la nivel de sistem (de exemplu prin automatizarea browserului) poate trece. Pe telefon, același bot e prins de lipsa șocului fizic.
- **Vibrația e verificată cu accelerometrul;** dacă motorul nu apare în senzor, testul trece pe sunet.
- **Boți pentru demo:** `phone.html?bot=perfect|reactive|noisy|injectedTaps|simhuman#x=rhythm`.
- Pragurile și ponderile scorului sunt în `CONFIG` din `api/_lib/scoring.js` (pe server); `rhythm.js` păstrează doar duratele și captura.

---

## Telefonul: legare, verificare periodică, coduri semnate

- **Moduri ale paginii `phone.html`:**
  - `#pair=<cont>.<secret>.<nonce>&acc=…` – legare (salvează secretul și datele contului fără parolă), apoi test;
  - `#c=<cont>.<nonce>&x=<test>` – test cerut de laptop;
  - fără fragment – **mod solo**: alegi testul direct pe telefon. Rezultatele solo rămân **doar pe telefon** (conturile sunt locale pe fiecare dispozitiv).
- **Codul de 12 caractere** (`XXXX-XXXX-XXXX`, cratima se pune singură) conține, semnate cu HMAC (32 de biți) cu secretul telefonului și `nonce`-ul QR-ului: scorul, senzorii disponibili, amprenta scurtă a dispozitivului și telemetria testului (durata expirației, τ, alertele; la Ochi viu și culoarea irisului). Nonce-ul nou la fiecare QR împiedică refolosirea unui cod.
- **Schimbarea telefonului** costă reputație: același model cu datele șterse −2, alt telefon −5, al doilea telefon diferit în 30 de zile −12 și cont în observație (`PHONE` în `app.js`).
- **Pe telefon, după test,** „Vezi profilul 3D” deschide `profile.html` cu codul, care se verifică automat și se adaugă la profil.

---

## Conturi, reputație, comparația cu istoricul

### Conturi (`auth.js`)

- Parola nu e salvată nicăieri: rămâne doar un hash **PBKDF2-SHA256** (150.000 de iterații, sare aleatorie). 5 parole greșite → blocare 30 s. Sesiunea ține cât e deschis tab-ul.
- Conturile și istoricul stau în `localStorage`, **separat pe fiecare dispozitiv**. Telefonul primește contul doar prin QR-ul de legare.
- **Conturi prezente pe orice dispozitiv** (`SEED_ACCOUNTS`, doar hash-ul parolei):
  - **`stefan`, `rares`, `tavi`** – admini principali: rolul nu li se poate retrage, conturile nu pot fi șterse;
  - **`robot`** și **`om`** – conturi **doar de vizualizare**: nu pot face teste, deschid direct profilul 3D cu manechinul complet cyborg, respectiv complet om. Nu pot fi șterse sau resetate, nici de admini.
- **Contul de prezentare `demo`** (parola `123456`, admin) e **păstrat pe server**, nu în `localStorage` (`SERVER_ACCOUNTS` în `auth.js`, `api/account.js`, stocare în Blob privat la `conturi/demo.json`; local, în `date-calibrare/local/conturi/`):
  - parola se verifică pe server (hash PBKDF2, ca la celelalte conturi), iar profilul, reputația, istoricul și telefonul legat se salvează acolo, deci contul arată la fel pe orice laptop sau telefon;
  - pornește cu **reputația 95** și **istoric gol**: istoricul se adună doar din teste reale. Ca politica să ceară cât mai puține teste, înainte de prezentare leagă telefonul și fă cel puțin 2 atestări reușite (KYC scade atunci la 1 test, transferul și agentul AI la 2);
  - fiecare dispozitiv trimite doar câmpurile schimbate, iar serverul le combină; rolul de admin și parola nu se pot schimba din browser;
  - e un **cont comun**: oricine (de exemplu juriul) poate scana QR-ul de test de pe laptop cu **propriul telefon**, fără legare și fără parolă. QR-ul duce contul și secretul telefonului legat (deci oricine vede ecranul poate genera un cod: e un cont de prezentare, nu unul personal). Schimbarea telefonului nu costă reputație, iar comparația cu istoricul e oprită, fiindcă testează oameni diferiți;
  - se creează sau se resetează cu `node tools/creeaza-cont-server.mjs demo 123456 --rep 95` (pe Vercel, cu cheia `DATASET_KEY` din `.env.local`) sau cu `--local` pentru serverul local.

### Reputație și praguri

| Nivel | Reputație | Prag de convingere |
|---|---|---|
| Nou | 0–29 | 65 |
| Cunoscut | 30–59 | 62 |
| De încredere / Verificat | 60+ | 58 |
| În observație | – | 72 |

- **Câștig** proporțional cu scorul (×0,6 dacă a fost nevoie de confirmare, ×1,2 pe telefonul legat), cu randament descrescător, spațiere în timp (sub o oră 15%, sub o zi 50%) și plafon zilnic de +15.
- **Pierdere:** −5 la „incert”, −25 și cont în observație la „bot”; erodare după 7 zile de inactivitate.

### Comparația cu istoricul contului

După primele teste, fiecare rezultat e comparat cu obiceiul contului, separat pe telefon și pe laptop (`PERSONAL` în `app.js`): la aburire durata expirației, τ (normalizat la temperatură) și scăderea clarității; la Ochi viu reacția pupilei și culoarea irisului. Un rezultat foarte diferit cere confirmare și nu intră în profil.

---

## Profilul 3D (manechinul)

`profile.html` + `body3d.js` + `bodymesh.js` + `bodydata.js`, cu Three.js inclus local.

- **Manechinul** e o singură suprafață netedă (funcție de distanță + Surface Nets, generată în browser în ~0,2 s), cu schelet intern; se rotește prin tragere.
- **Zonele:** ochi ← Ochi viu, gură ← aburirea, palmă / antebraț ← ritmul. Hover = contur și scor; click = zoom, animație (scanarea irisului cu reflexul pupilar, respirația care rămâne în aer, pulsurile de atingere) și panoul cu statisticile ultimului test.
- **Culoarea ochilor** e cea măsurată la ultimul test Ochi viu (din orice sursă: laptop, telefon legat, profil); fără test, animația implicită.
- **Factorul de încredere** (scorurile pe zone + reputația) transformă manechinul parte cu parte spre **cyborg** (metal, vizieră roșie) sau spre **om** (piele, haine, păr).
- **„▶ Fă testul …”** din panoul unei zone pornește exact testul acelei zone (ascuns pentru conturile doar de vizualizare).
- **Pe telefon** manechinul ocupă tot ecranul, iar factorul de încredere devine o bară jos.
- **Demo:** `profile.html?demo=human|cyborg|mixed` (date marcate „Date demo”).

---

## Panoul de admin

`admin.html` (link „Admin” în antet, doar pentru admini):

- **Teste:** fiecare test din `CC.TESTS` are „▶ Rulează acum” (pe laptop sau pe telefon, testul ales ajunge și în QR) și „Adaugă în / Scoate din ciclu” (cel puțin unul rămâne activ).
- **Utilizatori:** pentru fiecare cont de pe dispozitiv: fă / retrage admin, leagă un telefon simulat sau dezleagă telefonul, cere verificarea telefonului acum, avansează timpul cu o zi, resetează profilul, șterge contul. Conturile `robot` și `om` apar cu eticheta „Protejat · doar vizualizare”, fără acțiuni.
- **Adminii pot testa fără telefon** și pot simula telefoane (același, altul, emulator) și testele (om / bot) pentru demo.
- Rolurile sunt salvate local, în browser: potrivite pentru demo, nu ca protecție reală.

---

## Setul de date și calibrarea pe teste reale

- **Salvare automată:** fiecare test real (inclusiv încercările cu reluare) se trimite la `/api/dataset` cu datele brute, condițiile, rezultatul și dispozitivul (platformă, model, ecran, camera și setările ei). Pe Vercel ajunge într-un Blob store privat (`cc-teste`); local, în `date-calibrare/local/`. Fără rețea, testul se retrimite la următoarea deschidere.
- **Etichete:** sub rezultat se alege om real / poză / deget / altceva și o notă.
- **Citirea** cere cheia `DATASET_KEY` (variabilă de mediu pe Vercel, copie în `.env.local`, exclus din git). `node tools/descarca-teste.mjs` aduce testele în `date-calibrare/vercel/` (exclus din git).

**Rezultatele calibrărilor din 5 decembrie** (testele folosite au fost apoi șterse de pe server, ca runda următoare să pornească pe date noi):

| Test | Înainte | După |
|---|---|---|
| Aburire (prima rundă, 25 de teste) | 4 din 24 oameni trec | 19 din 24; degetul 31 → 21 |
| Aburire (a doua rundă, 43 de teste) | 34 din 41 oameni trec | 38 din 41; degetul și simulările rămân respinse |
| Ritm (14 teste) | 6 din 12 oameni rămâneau la 58 | 12 din 12 trec (67–100); boții au aceleași verdicte |
| Ochi viu (25 de teste, toate în încăperi luminoase) | 6 oameni primeau „robot” | 5 trec, 3 cer confirmare, 15 cer reluare cu motivul corect, inclusiv proba cu poza |

**Calibrarea din 6 decembrie** (10 teste noi, toate cu oameni, pe un telefon Android; rămân pe server):

| Test | Înainte | După |
|---|---|---|
| Aburire (5 teste) | 3 trec; 2 cu telefonul lipit de gură primeau „sintetic” (33) și „incert” (48) | 3 trec (unul urcă de la 68 la 91, expirația se măsoară corect); cei 2 primesc reluare cu sfaturi |
| Ochi viu (3 teste, pupila de 0,7–0,8% din imagine) | „sintetic” (25), „incert” (56) și „om” (67) pe baza unui salt al petei, nu a reflexului | toate 3 cer reluare cu sfaturi (ochiul mai aproape, lumină mai slabă) |
| Ritm (2 teste) | ambele trec (72, 67) | neschimbat |

Pe generatorii sintetici din `shared.js` (200 de cazuri de fiecare, aceeași sămânță aleatoare): niciun om sintetic nu pierde trecerea, iar nicio poză sau deget nu trece (o parte primesc acum reluare în loc de „sintetic”).

Analiza se poate repeta în Node pe câmpul `brut` al fiecărui test descărcat: `require('./anti-ai-captcha/api/_lib/scoring.js').score('breath' | 'pupil' | 'rhythm', brut)`.

---

## Demo de integrare DB Vault (`/db`)

`/` deschide ecranul de conectare BIOSEAL. Demo-ul DB Vault e la **`/db`** (pe Vercel printr-un rewrite din `anti-ai-captcha/vercel.json`, local prin `start.mjs`): https://db-captcha.vercel.app/db
Pagina arată cum o bancă (DB Vault, fictivă) integrează atestarea bio-fizică în trei operațiuni critice: **deschidere de cont (KYC anti-deepfake)**, **transfer către un beneficiar nou** și **aprobarea unui ordin pregătit de un agent AI** (supraveghere umană, EU AI Act art. 14).
Butonul operațiunii deschide un dialog care trimite la `index.html?from=bank`; după verdict, certificatul are butonul „Trimite certificatul la DB Vault”, iar operațiunea apare aprobată (om viu) sau respinsă (sintetic / incert), cu câmpurile reale ale certificatului. Doar un verdict obținut după plecarea din bancă contează, nu un certificat vechi.
Contractul cu `app.js` e descris în comentariul de la începutul fișierului.

## Politica de atestare: câte teste și cât de strict (`policy.js`)

Numărul de teste nu mai e fix: depinde de **importanța cererii** (ce vrea utilizatorul să facă) și de **încrederea în cont**. Cu cât operațiunea cere mai multă certitudine că persoana e titularul actual, cu atât cerem mai multe teste trecute, **pe modalități diferite**, și un prag mai sus.

| Importanță | Exemple (`purpose`) | Teste de bază | Minim | Prag |
|---|---|---|---|---|
| Standard | fără cerere (aplicația deschisă direct) | 1 | 1 | pragul contului |
| Scăzută | `public_form` | 1 | 1 | pragul contului |
| Medie | `suspicious_login` | 1 | 1 | +2 |
| Ridicată | `account_recovery`, `new_device`, `kyc_onboarding` | 2 | 1 | +4 |
| Critică | `high_value_transfer`, `ai_agent_human_oversight` | 3 | 2 | +7 |

Ajustări, de la importanță medie în sus:
- **+1 test** dacă: contul e în observație (verdict sintetic recent), nu are telefon legat, nu are destul istoric pentru comparația cu titularul (sub 2 atestări reușite, la importanță ridicată sau critică) ori n-a avut o atestare reușită de 30 de zile;
- **−1 test** pentru un cont de încredere (reputație ≥ 60, sau ≥ 85 la operațiunile critice), cu telefon legat și folosit recent.

Plafonul e de 3 teste, iar o singură încercare ratată e tolerată. Dacă cerința nu mai poate fi atinsă, sesiunea se oprește devreme, cu verdict incert sau sintetic. Certificatul arată nivelul cererii, testele trecute din cele cerute și motivele.

**Legătura cu o pagină care cere atestarea:** DB Vault folosește deja `cc-bank-gate` (vezi mai sus). O altă pagină pune `sessionStorage['bioseal-request'] = { purpose, label?, returnUrl?, startedAt }` și trimite la `index.html`. Utilizatorul se conectează, apoi planul se calculează la primul test. Pentru probe merge și `index.html?purpose=account_recovery`. Demo-ul DB Vault e deja mapat: `kyc` = ridicată, `transfer` și `agent` = critică.

## Frontend și backend: unde se calculează scorul

Aplicația e împărțită în două:
- **Frontend (browser și telefon):** capturează semnalele brute (cadrele camerei, sunetul, atingerile, mișcarea), afișează testul, graficele și certificatul. Nu conține algoritmii de scor.
- **Backend (`/api/score`):** primește datele brute și întoarce scorul, caracteristicile, telemetria și diagnosticul. Algoritmii și pragurile sunt în `api/_lib/scoring.js`. Pe Vercel rulează ca funcție serverless (`api/score.js`); local, același modul e servit de `start.mjs`. Fișierele din `api/` nu se pot descărca din browser.

Scorurile sunt identice cu cele de dinainte de separare (verificat automat pe peste 200 de cazuri sintetice). Fără server, testele nu pot primi verdict: aplicația spune că serverul de verificare nu răspunde. Rămân pe client politica de atestare (`policy.js`), reputația și verdictul final, pentru că depind de contul păstrat local; următorul pas e ca serverul să semneze rezultatul, ca să nu poată fi falsificat în browser.

## Rulare și deploy

### Online

Push pe `main` → Vercel publică automat în producție (proiectul `db-hackathon`, adresa `db-captcha.vercel.app`). Proiectul are `rootDirectory = anti-ai-captcha`, iar `.vercelignore` încarcă doar folderul aplicației. Manual, din rădăcina repo-ului: `vercel deploy --prod`.

### Local (fără internet)

Windows: dublu-click pe **`Deschide aplicatia.bat`** (deschide ecranul de conectare; demo-ul bancar e la `/db`), sau:

```bash
node start.mjs            # server HTTPS pe IP-ul laptopului (https://<IP>:8443) și deschide aplicația
node start.mjs --qr       # deschide qr.html, cu codul QR mare pentru telefon
node start.mjs --page db  # deschide direct demo-ul DB Vault
node start.mjs --port 9443
```

- HTTPS e obligatoriu (senzorii și criptografia nu merg pe `http://`). Laptopul își creează o autoritate de certificare locală în `.certs/` (exclus din git); certificatul se instalează pe telefon de la `http://<IP>:8080`.
- Laptopul și telefonul trebuie să fie în aceeași rețea (sau hotspot de pe telefon).
- Testele trimise local ajung în `date-calibrare/local/`.

---

## Structura codului

```
Deschide aplicatia.bat     # dublu-click: pornește start.mjs
start.mjs                  # server HTTPS local + certificat + /api/dataset și /api/score locale
tools/descarca-teste.mjs   # descarcă testele salvate pe Vercel în date-calibrare/vercel/
tools/creeaza-cont-server.mjs  # creează / resetează un cont păstrat pe server (ex. demo)
anti-ai-captcha/           # aplicația (doar acest folder ajunge pe Vercel)
├── despre.html            # pagina „Despre noi”
├── bank.html              # demo-ul DB Vault (servit la /db), demo de integrare a atestării în 3 operațiuni
├── policy.js              # politica de atestare: câte teste și ce prag, după cerere și încrederea în cont
├── index.html / app.js    # laptop: cont, legare, testul, confirmare, reputație, raport
├── phone.html / phone.js  # telefon: legare, test cerut de laptop, mod solo, cod semnat
├── shared.js              # comun: coduri HMAC, registrul testelor, captura (aburire, Ochi viu), grafice, date sintetice, setul de date
├── rhythm.js              # testul cu ritm: generare, transmitere, captură, boți, grafic (analiza e pe server)
├── auth.js                # conturi (PBKDF2), conturile echipei și cele doar de vizualizare, roluri
├── profile.html / profile.js  # profilul 3D, preluarea codului venit de pe telefon
├── body3d.js              # scena 3D: manechinul, zonele, animațiile, transformarea cyborg ↔ om
├── bodymesh.js            # corpul neted (SDF + Surface Nets) și greutățile pe schelet
├── bodydata.js            # datele pe zone și factorul de încredere
├── admin.html / admin.js  # panoul de admin
├── api/dataset.js         # funcția Vercel care salvează testele în Blob
├── api/score.js           # funcția Vercel care calculează scorul testelor (POST { kind, data })
├── api/account.js         # funcția Vercel pentru conturile păstrate pe server (login, salvare), în Blob
├── api/_lib/accounts.js   # logica acelor conturi, comună cu serverul local
├── api/_lib/scoring.js    # algoritmii și pragurile testelor: doar pe server, nu sunt livrați browserului
├── qr.html                # cod QR mare pentru telefon (folosit de start.mjs --qr)
├── ui2080.js              # efectele vizuale comune (doar prezentare)
├── style.css              # temă luminoasă / întunecată, interfața de telefon
└── vendor/                # qrcode-generator 1.4.4 și three.js r170 (MIT), incluse local
```

Configurarea e la începutul fișierelor: `THRESHOLDS`, `TIERS`, `REP`, `PHONE`, `PERSONAL` în `app.js`; `BREATH` (captură) în `shared.js`; pragurile de scor (`BREATH`, `ROOM`, `CONFIG` al ritmului) în `api/_lib/scoring.js`.

---

## Limite cunoscute și idei următoare

**Limite:**
- **Aproape totul e local.** Conturile și profilurile stau în `localStorage` (în afară de contul `demo`, păstrat pe server); pot fi șterse sau copiate. În producție: backend cu conturi pe server și passkeys.
- **Codul de pe telefon e semnat cu secretul din QR-ul de legare.** Scorul vine de la server, dar cine are secretul poate genera un cod valid. Varianta corectă: rezultatul semnat de server și legat de o cheie hardware (passkey / WebAuthn).
- **Politica, reputația și verdictul final rulează încă în browser,** pentru că și conturile sunt locale.
- **Un om plătit, cu un telefon real,** trece testele fizice. Corpul dovedit nu e neapărat proprietarul contului; asta acoperă doar parțial reputația și comparația cu istoricul.
- **Pragurile sunt calibrate pe puține teste reale** (zeci, nu mii) și pe câteva telefoane.
- **Lumina și camera contează:** Ochi viu cere reluare în încăperile foarte luminoase; ochelarii cu reflexii adaugă zgomot.
- **Date biometrice:** seriile pupilei, culoarea irisului și senzorii cer consimțământ explicit și GDPR.
- **Accesibilitate:** persoanele care nu pot face un anumit test au nevoie de alternative (de aceea există mai multe teste în ciclu).

**Idei următoare:**
- Rezultatul semnat de server și conturile ținute pe server, ca verdictul să nu mai poată fi modificat în browser.
- **Passkey (WebAuthn)** în locul secretului din QR; atestarea dispozitivului (Play Integrity / App Attest), ca nici datele brute să nu poată fi fabricate ușor.
- **Pulsul prin cameră (PPG):** degetul pe camera din spate, cu blițul aprins.
- **Dovadă zero-knowledge cu actul de identitate electronic** (de exemplu zkPassport): un om = un cont, fără date personale.
- Rezultatul de pe telefon trimis automat la laptop (backend / WebSocket) în locul codului tastat; sincronizarea conturilor între dispozitive.
- Testul **Newton** (reculul telefonului la atingere), deja în registru ca „În lucru”.
- Comenzi sau stimuli afișați pe laptop la care reacționează telefonul, ca să se dovedească faptul că mâna e lângă calculatorul sesiunii.
- Mai multe date reale pentru calibrare, pe mai multe modele de telefon.
