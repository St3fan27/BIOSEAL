# 00 · Sinteză: ce teste fizice cu telefonul / NFC merită făcute

Cinci agenți au analizat independent câte o familie de teste, cu aceeași structură și aceeași grilă (6 criterii × 5 puncte = 30):

| Raport | Familie | Teste analizate |
|---|---|---|
| [01](01-senzori-miscare.md) | Senzori de mișcare | 8 |
| [02](02-camera-puls.md) | Cameră și puls | 7 |
| [03](03-nfc.md) | NFC | 7 |
| [04](04-atestare-passkeys.md) | Atestare hardware și passkeys | 7 |
| [05](05-proximitate-audio.md) | Proximitate, audio, atingere | 8 |

## 1. Verificarea rapoartelor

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

## 2. Problemă critică găsită în prototip (raportul 01)

> **Scorul e calculat și semnat pe telefon.** Cine are secretul din QR-ul de legare poate apela `CC.makeCode(secret, nonce, 1.0)` și obține un cod valid cu scor 100, fără niciun senzor.

Rapoartele 01, 03, 04 și 05 ajung independent la aceeași concluzie: **fără verificare pe server și fără o cheie hardware, niciun test de senzori nu rezistă unui atacator care țintește anume sistemul.** Repararea are două părți:

1. **Telefonul trimite caracteristicile brute, iar analiza o face verificatorul** (calculatorul acum, serverul în producție). Codul de 8 caractere nu are loc pentru ele, deci e nevoie de alt canal: QR afișat pe telefon și citit de webcam, sunet, sau backend.
2. **Semnătura se face cu un passkey sau o cheie din Secure Enclave / StrongBox** (cipul securizat al telefonului) în locul secretului HMAC din QR. Vezi raportul 04, testul 7.

## 3. Clasament comun (doar candidații de top din fiecare raport)

| Test | Raport | Anti-AI | Total /30 | Ponderat /35 | Merge din browser | Ce adaugă |
|---|---|---|---|---|---|---|
| Cod dinamic de pe ecranul laptopului, citit cu camera telefonului | 02 | 3 | 25 | **28** | da | proximitate față de calculatorul sesiunii |
| Consecvență fizică între senzori (întărită) | 01 | 3 | 25 | **28** | da (există parțial) | fizică reală, invizibil pentru utilizator |
| Comenzi aleatorii de înclinare | 01 | 3 | 24 | 27 | da (există) | challenge-response |
| Ritm de atingeri sincronizat cu laptopul | 05 (+01) | 3–4 | 23–24 | **27** | da | aceeași mână reacționează la ecranul laptopului |
| Tag NTAG 424 DNA (SUN) + corelare cu senzorii | 03 | 3–4 | 23–24 | 27 | doar Android complet | obiect fizic real lângă calculator |
| Face ID / amprentă (user verification) | 04 | 2 | 25 | 27 | da | interacțiune locală, ieftin |
| Passkey hybrid (QR + Bluetooth de la laptop la telefon) | 04/05 | 3–4 | 20–21 | 23–25 | da (Bluetooth pe laptop) | proximitate verificată de sistemul de operare |
| Consecvență între mișcarea văzută de cameră și giroscop | 02 | 4 | 21 | 25 | da | contra video injectat |
| Rezultatul senzorilor semnat cu cheie hardware | 04 | 3 | 21 | 24 | da (cere domeniu fix) | **repară falsificarea scorului** |
| Puls cu degetul pe cameră și blițul aprins | 02 | 3 | 21 | 24 | Android da, iOS incert | țesut viu |
| Pașaport / CEI cu dovadă zero-knowledge | 03 | 5 | 17 | 22 | **nu** (aplicație nativă) | **persoană unică** |
| Play Integrity / App Attest | 04 | 4 | 13 | 17 | **nu** (aplicație nativă) | dispozitiv real, nealterat |

**Respinse în unanimitate sau aproape:**
- **Vocea:** se clonează ușor și e biometrie.
- **Pulsul din video-ul feței:** are bias de ten, iar deepfake-urile au deja puls.
- **Mersul (gait):** exclude utilizatorii de scaun cu rotile.
- **Barometrul:** nu are API web.
- **Cardul bancar:** cade sub regulile PCI (securitatea datelor de card) și nu aduce valoare anti-AI.
- **Tap-ul telefon-la-telefon:** cere aplicații native pe ambele dispozitive.
- **UWB:** merge doar în aplicații native.
- **Atestarea „direct”:** pe telefoanele obișnuite întoarce `none`.

## 4. Concluzia: ce lipsește de fapt

Patru din cinci rapoarte au ajuns independent la **aceeași gaură**: telefonul dovedește că există o mână, dar **nu că mâna e lângă calculatorul de pe care se face sesiunea**. Cel mai realist atac rămâne:

> un om plătit ține telefonul în altă parte, iar botul face restul pe desktop.

Testele care închid această gaură (codul de pe ecranul laptopului, ritmul sincronizat, tag-ul NFC lângă monitor, passkey-ul hybrid) au în comun un lucru: **telefonul trebuie să reacționeze la ceva ce apare acum pe calculatorul sesiunii.** Aceasta e direcția cu cel mai mare câștig.

## 5. Recomandarea finală

### Cea mai bună implementare pentru hackathon: un test de 15 s cu telefonul lângă calculator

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

### Ce rămâne nerezolvat, orice am alege
**Un om plătit, cu un telefon real, așezat lângă laptop, trece toate testele fizice.** Corp nu înseamnă proprietarul contului și nici intenția lui. Acest caz e acoperit doar parțial, de straturile de Reputație și Integritate. Spuneți-o deschis juriului.
