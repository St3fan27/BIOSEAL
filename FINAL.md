# BIOSEAL (atestare bio-fizică) — puncte forte & idei pentru prezentare

> *Hackathon 2080 · „Ești uman? CAPTCHA a murit, dovedește-o altfel.”*
>
> Rezumatul de prezentare al proiectului: ce arătăm juriului, de ce e greu de păcălit,
> ce urmează (inclusiv protecția codului / „encoder”) și ideile „wow” pe care le putem adăuga.

---

## 1. Pitch-ul în 30 de secunde

CAPTCHA-urile clasice testau dacă **vezi** ca un om (litere distorsionate, semafoare). AI-ul le rezolvă azi mai bine decât noi. Noi nu construim un alt CAPTCHA, ci o **metodă de atestare bio-fizică**: **dovedește că exiști fizic, ca organism viu, și că ești același om în timp.**

Nu un singur test, ci un **sistem pe straturi** legat de un **cont cu reputație**: cu cât contul se comportă mai uman în timp, cu atât frecarea scade — de la test complet, la un singur gest.

---

## 2. Puncte forte de arătat (demo)

| # | Ce arătăm | De ce impresionează |
|---|---|---|
| 1 | **Testul aburirii camerei** (condens termodinamic) | Fizică reală: aerul cald și umed din plămâni condensează pe lentila rece și se evaporă exponențial. Un bot **nu are plămâni**; un deepfake video **nu produce condens pe o lentilă reală**. |
| 2 | **Curba de evaporare live + raportul pe laptop** | Grafic în timp real al clarității, ajustare de curbă exponențială (τ, R²), raport descărcabil PDF/Markdown. Arată „sub capotă”, foarte convingător vizual. |
| 3 | **Calibrare după temperatură și umiditate** | Iarna aburul se evaporă altfel decât vara; afară față de interior. Folosim vremea reală (Open-Meteo) + interior/afară. „Ne pasă de fizică, nu de praguri fixe.” |
| 4 | **Teste specifice fiecărui cont** | După câteva teste, fiecare rezultat e comparat cu *felul tău obișnuit* de a respira/mișca. Prinde conturile preluate sau vândute, nu doar boții. |
| 5 | **Reputație + verificare periodică a telefonului** | Testul devine tot mai scurt pe măsură ce ai reputație. Periodic reverificăm că e **același telefon** și că senzorii merg; schimbarea dispozitivului scade reputația. |
| 6 | **Panou de admin + teste modulare** | Alegem din panou ce test rulăm acum și ce teste intră în ciclu. Testele noi se adaugă într-un registru și apar automat. Extensibil. |
| 7 | **Merge pe telefonul juriului, pe loc** | Scanezi un QR → faci testul pe telefonul tău → introduci un cod scurt semnat. Online pe `db-captcha.vercel.app` sau local prin `Deschide aplicatia.bat`. |
| 8 | **Zero dependențe, zero framework** | Totul e Vanilla JS: analiză de imagine 160×120 @30 FPS, audio, criptografie (HMAC). Rulează și offline. Ușor de auditat, greu de „umflat”. |

**Fir narativ recomandat pentru demo:** (1) „un bot nu poate trece asta” → aburire pe webcam live; (2) „nici măcar un deepfake” → explici condensul; (3) „și știm dacă ești *tu*” → cont + reputație + comparație personală; (4) „și e gata de folosit” → telefonul juriului scanează QR-ul.

---

## 3. De ce e greu de păcălit (slide „anti-AI”)

- **Fiecare strat lovește altă slăbiciune a AI-ului:** un LLM imită textul, dar are un profil moral previzibil; un script imită clicuri, dar nu are o mână care tremură; un AI **nu are corp**, iar aburirea cere fizică reală, nu doar date plauzibile.
- **Atacatorul trebuie să le păcălească pe toate deodată și consecvent în timp** — ca proprietarul contului, sesiune după sesiune. Un strat se poate păcăli; toate împreună, costisitor.
- **Imprevizibil:** semnalul de suflare vine la un moment aleatoriu derivat din `nonce`; comenzile și testele variază. Nu pot fi pregătite dinainte.
- **Fizica e greu de simulat:** condens difuz vs. lentilă acoperită (luminozitate, culoare), evaporare exponențială vs. obiect îndepărtat brusc (τ, R²), sincronizarea suflu-cameră.

---

## 4. Protecția codului / „encoder”

> **Stare (6 dec. 2026): pasul 1 e făcut.** Algoritmii și pragurile testelor (aburire, Ochi viu, ritm, comparația cu istoricul) rulează pe server (`/api/score`, cod în `api/_lib/scoring.js`); browserul și telefonul trimit doar datele brute. Rămân pe client politica, reputația și verdictul final (conturile sunt locale).

**Problema reală:** acum toată logica testelor e în JavaScript-ul din browser. Oricine o poate citi — și un AI poate învăța *exact* criteriile de trecere.

**Ce NU rezolvă problema (dar sună bine):**
- **Obfuscare / minificare / „encoder” pe client** — e doar un obstacol, un *speed bump*. Codul rulează tot în browser, deci poate fi observat, pus pe breakpoint și reconstruit. **Nu** oprește antrenarea unui AI. De spus onest la Q&A dacă e întrebat.

**Ce REZOLVĂ cu adevărat (planul pentru final):**
1. **Separare backend / frontend.** Mutăm *scorarea și pragurile* pe server (funcție serverless pe Vercel + aceeași funcție în serverul local). Browserul trimite doar semnalele brute (cadre, sunet); serverul întoarce verdictul semnat. Astfel **algoritmul nu mai e livrat niciodată clientului** — exact ce cere „să nu poată fi antrenat un AI pe cod”.
2. **Obfuscare ca strat secundar** peste puținul cod client rămas (doar captură + afișare), cu mențiunea onestă că e complementară, nu principală.
3. **Atestare de dispozitiv** (passkey / Play Integrity / App Attest) ca pas următor, ca nici datele brute trimise să nu poată fi fabricate ușor.

> **Mesaj de pitch:** „Securitatea reală nu vine din a ascunde codul, ci din a ține logica pe server și a lega testul de un dispozitiv real. Obfuscarea e doar vopseaua de deasupra.”

---

## 5. Idei „wow” de adăugat (roadmap)

Ordonate după raport impact / efort.

- **Proof of personhood cu passkey (WebAuthn).** Înlocuiește secretul din QR cu o cheie din hardware-ul securizat al telefonului; sistemul de operare confirmă și proximitatea (QR + Bluetooth). Dovadă puternică „același dispozitiv, aici, acum”. *Efort mediu, impact mare.*
- **Pulsul prin cameră (PPG).** Degetul pe camera din spate cu blițul aprins → se vede bătaia inimii. „Țesut viu” — un bot nu are puls. Se poate combina cu aburirea. *Efort mediu.*
- **Pașaport / carte de identitate electronică cu dovadă zero-knowledge.** Singura metodă care dovedește că persoana e **unică**, fără a dezvălui date personale (nullifier). Prin aplicații gen zkPassport. „Un om = un cont.” *Efort mare, dar e slide-ul de viitor cel mai tare.*
- **Ritm de atingeri sincronizat cu ecranul laptopului.** Leagă fizic telefonul de calculatorul sesiunii; lovește direct atacul „om plătit ține telefonul în altă parte”. *Efort mic.*
- **Scor de risc adaptiv + „challenge” doar când e nevoie.** Un utilizator curat trece aproape instant; cineva suspect primește teste în plus. UX bun + securitate. *Deja parțial implementat prin reputație.*
- **Mod „capcană” pentru boți.** Semnale invizibile omului (câmpuri ascunse, timing) care prind boții naivi fără nicio frecare pentru oameni. *Efort mic, bun de arătat.*
- **Dashboard de atacuri.** O pagină care arată, pe date simulate, câți „boți” ar fi fost opriți și de ce strat. Foarte vizual pentru juriu. *Efort mic–mediu.*

---

## 6. Limite (de spus onest dacă ești întrebat)

- **Un om plătit, cu un telefon real, lângă laptop, trece testele fizice.** Corp ≠ proprietarul contului ≠ intenție bună. Acoperim parțial prin reputație + integritate + comparație personală.
- **Pragurile sunt euristice,** calibrate pe date sintetice; cifrele din simulări sunt optimiste.
- **Scorul testelor e pe server**, dar reputația, politica și verdictul final sunt încă pe client, iar rezultatul nu e semnat de server (vezi secțiunea 4).
- **Conturile sunt locale**, nu sincronizate (fără backend încă). Datele biometrice (amprenta comportamentală, senzori) ar cere consimțământ și GDPR în producție.
- **Accesibilitate:** testele fizice trebuie să aibă mereu o alternativă pentru persoane cu dizabilități.

---

## 7. Stare actuală

- **Live:** https://db-captcha.vercel.app · cod pe GitHub (branch `main` și `stefan`).
- **Active acum:** Aburire, Ochi viu, Ritm tactil; numărul de teste cerute depinde de operațiune (`policy.js`). Demo bancar: `/db`. **În lucru:** Newton.
- **Rulare locală:** `Deschide aplicatia.bat` (server HTTPS + QR pentru telefon).
