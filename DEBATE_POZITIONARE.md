# Poziționarea BIOSEAL: concluziile discuției din echipă

> Pentru colegul care face pitch-ul.
> **Pe scurt:** prezentăm BIOSEAL ca **succesorul CAPTCHA**, o certificare bio-fizică a omului viu.
> Securitatea pentru bancă apare doar ca **exemplu de aplicare**, la secțiunea de impact.

---

## 1. Cele două variante discutate

| | Varianta 1: soluție de securitate | Varianta 2: certificare bio-fizică, succesorul CAPTCHA |
|---|---|---|
| **Mesajul** | „Protejăm banca de atacurile făcute cu AI.” | „CAPTCHA a murit. BIOSEAL e următorul nivel: nu verifică dacă *vezi* ca un om, ci certifică faptul că *ești* un om viu.” |
| **Potrivirea cu tema** | Slabă: pare că ocolim tema. | Directă: răspunde exact la afiș. |
| **Riscul la juriu** | Inginerii de securitate DB ne judecă după standardele unui produs de securitate, iar acolo prototipul e cel mai slab (scorul se calculează în browser, nu avem atestare hardware a dispozitivului). | Limitele prototipului devin pași firești spre producție, nu găuri. |

**Decizia: varianta 2.**

---

## 2. De ce, pornind de la afișul hackathonului

- **Tema:** „Ești uman? CAPTCHA a murit – dovedește-o altfel.”
- **Contextul de pe afiș:** în 2080 AI-ul poate gândi, crea, comunica și imita comportamentul uman. Testele CAPTCHA tradiționale au devenit inutile, iar omenirea are nevoie de o nouă metodă prin care să distingă oamenii de mașini.
- **Misiunea:** o aplicație care să exploreze și să pună la încercare **granița dintre inteligența umană și cea artificială**.
- **Criteriile de jurizare (1–5 fiecare):**
  1. calitatea prototipului;
  2. **relevanța față de temă și UX**, adică cât de bine testează granița om / AI;
  3. originalitatea;
  4. **impact și extindere**;
  5. prezentarea finală.

**Concluzie:** DB cere un **înlocuitor al CAPTCHA**, nu un produs de securitate bancară. Miezul pitch-ului e noul test om / AI. Banca intră la criteriul 4, ca exemplu de impact.

---

## 3. Cum împăcăm cele două idei

Ambele au dreptate, dar despre părți diferite ale pitch-ului:
- **Ce este BIOSEAL:** succesorul CAPTCHA, o certificare bio-fizică.
- **Ce primește o bancă:** un strat nou de protecție împotriva AI-ului care se dă drept om.

Nu se contrazic: și CAPTCHA era un mecanism de securitate (anti-bot). BIOSEAL face același lucru, doar la alt nivel.

**Împărțirea timpului (din 6 minute):**
- **Aproximativ 5 minute:** succesorul CAPTCHA. De ce a murit CAPTCHA, fizica pe care AI-ul nu o poate genera, demo-ul live, degetul pe cameră respins, telefonul unui jurat, manechinul 3D.
- **30–45 de secunde:** „Unde se folosește: de exemplu într-o bancă.”

---

## 4. Unde s-ar folosi BIOSEAL într-o bancă

### 4.1. Unde banca are azi CAPTCHA (înlocuire directă) — cel mai puternic pentru temă
- **Recuperarea contului și resetarea parolei.** E ținta clasică a atacurilor automatizate. Contează și continuitatea: verificăm că e *același* om, nu doar *un* om.
- **Conectarea după încercări suspecte**, de exemplu multe parole greșite sau o locație nouă.
- **Formularele publice:** cereri de credit, programări în agenție, deschidere de cont.

### 4.2. Unde CAPTCHA n-a ajuns niciodată („alt nivel”)
- **Deschiderea de cont online (KYC).** Selfie-ul și video-ul „clipește / întoarce capul” sunt păcălite cu deepfake în timp real. Un deepfake nu aburește lentila reală și nu are reflex pupilar la lumina ecranului.
- **Legarea unui telefon nou de cont.** Prototipul face deja asta: legarea printr-un test, apoi reverificarea la 7 zile.

### 4.3. Doar la operațiuni cu miză mare
- **Transferuri mari către beneficiari noi** și **aprobarea unui ordin pregătit de un agent AI** (EU AI Act, art. 14: supraveghere umană reală).

### Unde NU l-am pune
- **La fiecare conectare sau plată.** Fricțiunea ar fi prea mare. Reputația contului din prototip e gândită tocmai ca un client consecvent să fie verificat cât mai rar.

**Fraza pentru pitch:**
> „Într-o bancă, BIOSEAL apare exact acolo unde azi apare CAPTCHA — recuperare de cont, login suspect, formulare publice — plus în locurile unde CAPTCHA n-a ajuns niciodată: deschiderea de cont și legarea unui telefon nou.”

---

## 5. Ce promitem și ce NU promitem (important la Q&A)

**Ce oprește BIOSEAL: AI-ul care se dă drept om.**
- deepfake la deschiderea de cont;
- preluarea contului de către altă persoană (prin continuitate: același om, aceeași culoare a irisului, același telefon legat);
- agenți AI sau scripturi care acționează fără un om;
- abuzul automatizat al formularelor.

**Ce NU oprește, și nu trebuie să pretindem:**
- **Breach-urile clasice:** servere sparte, baze de date furate, malware. Acolo nu intervenim.
- **Un om real care fraudează din proprie voință sau e plătit să treacă testul.** Un corp viu trece de orice test fizic. Continuitatea și reputația contului fac atacul mult mai scump, dar nu imposibil.

**Formularea sigură pentru juriul DB:**
> „Pentru o bancă, BIOSEAL e un strat nou în sistemul antifraudă: confirmă că în spatele unei operațiuni critice e un om viu, același titular ca până acum, nu un AI, un deepfake sau un agent autonom.”

„Un strat în plus” e mult mai credibil decât „soluția de securitate împotriva AI-ului”.

---

## 6. Structura propusă a pitch-ului

1. **Cârligul de pe afiș:** „Și mașinile bifează căsuța. CAPTCHA a murit.”
2. **Ideea:** „BIOSEAL nu e un CAPTCHA mai greu, e următorul nivel. CAPTCHA întreba dacă *vezi* ca un om. BIOSEAL certifică faptul că *ești* un om viu, prin fizică: condensul respirației, reflexul pupilar, ritmul sistemului nervos. Și că ești *același* om în timp.”
3. **Demo live:** testul pe laptop, degetul pe cameră respins, telefonul unui jurat, manechinul 3D.
4. **Impact (30–45 s):** unde se folosește într-o bancă (secțiunea 4), eventual cu demo-ul DB Vault.
5. **Închiderea:** „Inteligența devine ieftină. Dovada că în fața ta e un om viu devine fundația încrederii.”

---

## 7. Ce rămâne de decis sau de făcut

- ~~**Pagina inițială.**~~ Făcut: `/` deschide ecranul de conectare BIOSEAL, iar DB Vault e la `/db`.
- **Tab-urile DB Vault**, aliniate cu secțiunea 4:
  - recuperarea contului (înlocuire directă a CAPTCHA);
  - deschiderea de cont (KYC);
  - legarea unui telefon nou.
- ~~**Textele „nu propunem un alt CAPTCHA”**~~ Făcut în README: acum scrie „succesorul CAPTCHA”.
- **Comparația „Bot / Deepfake / Tu” de pe certificat** are valori scrise de mână (nu măsurate). Fie le scoatem, fie le marcăm clar ca exemplu, ca să nu fim prinși la Q&A.
