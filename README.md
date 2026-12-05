# DB-Hackathon: Consciousness CAPTCHA

> CAPTCHA-urile clasice testau dacă **vezi** ca un om. AI-ul le rezolvă azi mai bine decât noi.
> Noi testăm dacă **decizi și exiști** ca un om și dacă ești **același om** care folosește de obicei contul.

Prototip de sistem anti-AI care combină trei idei:

1. **Alinierea valorilor.** Modelele aliniate au un profil moral previzibil: echilibrat, prudent, consecvent. Oamenii sunt rapizi, inconsecvenți, ezită la dilemele grele și iau poziții clare.
2. **Conștiința / prezența.** Conștiința nu se poate testa direct, dar se pot testa lucrurile care o însoțesc la oameni: un corp, timp real, micro-tremurul mâinii.
3. **Reputația și integritatea.** Un cont pseudonim câștigă reputație în timp, iar testul devine tot mai scurt. Fiecare sesiune e comparată cu istoricul contului, ca să fie prinse conturile preluate, vândute sau partajate.

## Rulare

Nu există dependențe și nu e nevoie de build:

```bash
# varianta 1: deschide direct fișierul
start anti-ai-captcha/index.html        # Windows

# varianta 2: server local
npx serve anti-ai-captcha
```

Înclinarea telefonului (`DeviceOrientation`) cere **HTTPS**. Pentru demo pe mobil, publicați aplicația (de exemplu pe Vercel). Pe desktop, bila se trage cu mouse-ul.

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

## Structura

```
anti-ai-captcha/
├── index.html   # ecranele: intro/profil, tastare, dileme, labirint, verdict, simulare
├── style.css    # temă luminoasă/întunecată, responsive
└── app.js       # straturi, scoruri, reputație, integritate, simulări
```

Tot ce ține de configurare e la începutul fișierului `app.js`: `DILEMMAS`, `WEIGHTS`, `THRESHOLDS`, `TIERS`, `REP`, `FINGERPRINT`, `INTEGRITY`.

## Limite cunoscute

- **Pragurile sunt euristice** și trebuie calibrate pe sesiuni reale.
- **Un bot construit special** pentru acest test poate imita semnalele. Orice test comportamental poate fi imitat în cele din urmă.
- **Profilul e salvat doar în browser** (`localStorage`). În producție e nevoie de un server, de legarea de dispozitiv (passkeys / attestation) și de proof of personhood.
- **Amprenta comportamentală e o dată biometrică.** Cere consimțământ explicit, stocare criptată și conformitate GDPR.
- **Accesibilitatea:** persoanele cu dizabilități motorii nu trebuie blocate de stratul „Corp”. Ar fi nevoie de o alternativă.

## Idei următoare

- Un „bot deștept”, care imită oamenii mai bine, ca să arătăm în demo unde se oprește detecția.
- Backend cu profiluri pe server și amprente separate pe tip de dispozitiv.
- Calibrarea pragurilor pe date reale de la utilizatori.
- Publicarea pe Vercel pentru demo pe mobil.
