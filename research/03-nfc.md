# 03 — Teste fizice cu NFC pentru Consciousness CAPTCHA

> Context: prototipul are deja un telefon legat de cont (tremur fiziologic 4 s, 3 comenzi de înclinare, consecvență giroscop↔orientare, rezultat semnat HMAC și transmis ca cod de 8 caractere). Aici analizez ce ar adăuga **NFC**: o dovadă că există un **obiect fizic real** atins de un telefon real, eventual un **document de identitate real**, eventual o **persoană unică**.
>
> Legendă: **[verificat]** = confirmat dintr-o sursă din secțiunea „Surse”; **[estimat]** = estimarea mea; **[incert]** = n-am găsit confirmare clară.

## 0. Constrângerea care decide aproape tot: ce poate face browserul

- **Web NFC** (`NDEFReader`) există **doar în Chrome pe Android, din versiunea 89** [verificat, developer.chrome.com]. Nu există în Safari/iOS, nici în Chrome desktop, nici în Firefox [verificat MDN: „limited availability”, experimental].
- Merge doar pe **HTTPS**, doar în frame-ul principal, doar cu pagina **vizibilă** și ecranul deblocat, cu permisiunea „nfc” cerută la un gest al utilizatorului [verificat].
- Poate citi/scrie **doar mesaje NDEF** (text, URL, MIME, JSON etc.) și poate bloca tag-ul (`makeReadOnly()`, Chrome 100+). **Operațiile de nivel jos (ISO-DEP, NFC-A/B/F, adică APDU-uri ISO 7816) sunt excluse explicit** [verificat]. Asta înseamnă: **nu** se poate citi din browser un pașaport, o CEI, un card bancar sau o cheie FIDO prin Web NFC.
- `serialNumber` (UID-ul tag-ului) este expus, dar **UID-ul nu e o dovadă**: se clonează ușor pe carduri „magic” ieftine [estimat, practică cunoscută], iar documentele ICAO folosesc de regulă UID aleator [incert pentru CEI].
- Pe **iOS**, citirea APDU (pașaport, ISO 7816) cere **aplicație nativă CoreNFC** cu entitlement-ul `com.apple.developer.nfc.readersession.iso7816.select-identifiers` și AID-urile declarate; **AID-urile de plată sunt blocate** pentru aplicații obișnuite [verificat, forumuri Apple]. În schimb, iPhone-urile recente (XS și mai noi) citesc **în fundal** tag-urile NDEF cu URL și deschid link-ul în Safari, fără aplicație [estimat, comportament documentat de Apple dar nerecitit aici].
- **WebAuthn** (chei FIDO2) este altă poartă: browserul vorbește cu cheia NFC prin sistemul de operare, nu prin Web NFC, deci merge și pe iPhone (Safari, iOS 13.3+) [verificat, Yubico].

Consecință practică pentru o aplicație statică: singurele teste NFC „pur web” sunt (a) **tag-uri NDEF** (inclusiv NTAG 424 DNA cu URL autentificat, care merge chiar și pe iPhone prin citirea în fundal) și (b) **chei FIDO2 prin WebAuthn**. Tot restul cere aplicație nativă.

---

## Testul 1 — Cipul din pașaport / CEI românească, cu dovadă zero-knowledge (fără date personale)

**Cum funcționează.** Utilizatorul introduce/scanează MRZ-ul (pașaport) sau CAN-ul de 6 cifre tipărit pe față (CEI) [verificat: CAN-ul e pe față], care servește drept cheie pentru BAC/PACE. Aplicația nativă citește prin NFC grupurile de date (DG1 = datele MRZ, DG2 = fotografia) și SOD-ul semnat de statul emitent; **Passive Authentication** verifică semnătura statului (lanț CSCA → DSC → hash-uri), iar **Active Authentication** sau **Chip Authentication** face un challenge-response cu o cheie privată care nu poate fi extrasă din cip, ca să demonstreze că cipul e original, nu o copie [verificat, ICAO 9303 p.11 și Signicat]. Varianta care protejează confidențialitatea (zkPassport, Self/OpenPassport) face toate acestea **pe telefon** și trimite site-ului doar o dovadă ZK („document valid, emis de un stat, majoră”) plus un **nullifier/identificator unic** = hash(date cip, domeniu, scop), același pentru același document pe același site, diferit între site-uri [verificat, FAQ zkPassport; Self docs].

**Ce dovedește.** Document real emis de un stat; cu nullifier, **unicitatea persoanei** per serviciu (anti-Sybil: un document = un cont). Nu dovedește corp viu sau că posesorul e titularul (fără face-match). Nu dovedește prezența lângă calculator.

**Suport tehnic.** **Nu merge din browser** (cere ISO-DEP/APDU, exclus din Web NFC). Cere aplicație nativă: Android (`IsoDep`, biblioteci JMRTD) sau iOS CoreNFC cu entitlement ISO 7816 și AID-ul ICAO `A0000002471001` declarat [verificat parțial: există NFCPassportReader open source pentru iOS cu BAC + DG1/DG2]. Integrarea realistă pentru noi: pagina web afișează un QR/deep-link, utilizatorul folosește aplicația **zkPassport** sau **Self**, iar pagina primește dovada. CEI: conformă ICAO 9303, ISO 14443, cip EAL6+ [verificat, documente SPCLEP]; obligația UE (Reg. 2019/1157) impune cip contactless ICAO pentru cărțile de identitate noi [estimat, din cunoștințe generale]. **Dacă zkPassport/Self acceptă efectiv CEI-ul românesc este [incert]**: zkPassport spune că suportă „majoritatea” pașapoartelor și buletinelor ICAO 9303, iar Self vorbește de pașapoarte biometrice din peste 60 de țări.

**Beneficii.**
- Este singurul test din listă care atinge **unicitatea persoanei** (proof of personhood) fără un operator central de biometrie.
- Nu se poate falsifica de un AI: semnătura statului nu se poate genera.
- Cu ZK, site-ul nu vede niciun nume și niciun CNP.

**Contra / Limitări.**
- Fricțiune: MRZ/CAN, apoi telefonul ținut nemișcat pe document 5–20 s (pe iPhone antena e sus, la pașapoarte și mai pretențios) [estimat].
- Dependență de o aplicație terță și, la Self, de un registru on-chain (Celo) [verificat, documentația Celo].
- Passive Authentication singură **nu** prinde clonele: datele SOD se pot copia pe alt cip. Fără AA/CA, „document real” devine doar „date reale”. Documentele vechi pot să nu aibă deloc AA/CA [verificat, Signicat]. Nu am găsit dacă zkPassport face AA/CA [incert].
- Nu dovedește că persoana din fața ecranului e titularul (de aici face-match-ul opțional, care e biometrie).

**Cum poate fi ocolit.**
- **Document împrumutat, furat sau cumpărat**: cel mai ieftin atac, zeci până la sute de euro pe piața neagră [estimat]. Nullifier-ul limitează la un cont per document, deci atacul scalează liniar cu numărul de documente.
- **Relay** (telefonul atacatorului lângă documentul altcuiva, legat prin internet): fezabil tehnic, dar cere complice fizic [estimat].
- **Clonarea datelor pe alt cip**: funcționează doar dacă verificatorul nu face AA/CA.
- **Om plătit**: își vinde nullifier-ul unei ferme. Acesta e riscul rezidual cel mai mare.

**Confidențialitate.** Fără ZK, DG1 conține nume, data nașterii și număr de document, iar la CEI probabil și CNP-ul (MRZ-ul buletinelor românești includea o parte din CNP) [incert pentru CEI]. DG2 are fotografia, adică **date biometrice** (art. 9 GDPR, categorie specială). Prelucrarea CNP e restricționată și în legislația națională. **Varianta corectă**: totul local pe telefon, site-ul primește doar dovada ZK + nullifier per domeniu. Chiar și așa, nullifier-ul e un identificator persistent (pseudonim, deci tot dată personală în sens GDPR) și cere bază legală și informare.

**Accesibilitate.** Exclude cine nu are pașaport sau CEI cu cip (în România mulți au încă buletinul vechi, fără cip; CEI se emite generalizat abia din 2025 [estimat]), minorii, telefoanele fără NFC și cei care nu pot instala o aplicație. Pe iPhone merge doar prin aplicație nativă.

**Efort în prototip.** Fără aplicație proprie: integrare SDK zkPassport/Self în `app.js` + ecran nou în `index.html`, cu QR și așteptarea dovezii, **8–16 h [estimat, incert]**. Verificarea dovezii poate cere un backend sau un apel on-chain, ceea ce contrazice „static”. Aplicație nativă proprie: zile, nu ore.

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 5 | 2 | 2 | 4 (cu ZK; 1 fără) | 2 | 2 | **17** |

---

## Testul 2 — Tap cu un card bancar contactless (EMV)

**Cum funcționează.** Aplicația selectează aplicația de plată (PPSE → AID Visa/Mastercard) prin APDU și citește înregistrările publice: PAN (numărul cardului), data expirării, uneori istoric de tranzacții. Numele titularului lipsește de obicei pe cardurile emise recent [estimat]. CVV-ul tipărit **nu** se citește prin NFC (cardul generează în schimb un cryptogram dinamic, verificabil doar de emitent) [estimat, standard EMV]. „Dovada” ar fi: un card fizic real a atins telefonul.

**Ce dovedește.** Posesia unui card fizic, nimic despre identitate (fără emitent nu poți verifica cryptogram-ul) și nimic despre unicitate (un om are mai multe carduri).

**Suport tehnic.** **Imposibil din browser** (ISO-DEP). Android nativ: posibil (`IsoDep`). iOS: **AID-urile de plată sunt blocate pentru CoreNFC** [verificat, forumuri Apple]. Există `NFCPaymentTagReaderSession`, dar e destinat aplicațiilor aprobate de Apple [verificat că există; condițiile de acces sunt incerte]. Calea legitimă e alta: o autorizare de 0 lei / 3-D Secure printr-un procesator de plăți, dar aceea nu e NFC.

**Beneficii.** Aproape toată lumea are un card contactless; gestul e familiar.

**Contra / Limitări.**
- Citirea PAN-ului te aduce în **scopul PCI DSS** (chiar și dacă doar îl hash-uiești).
- Nu poți verifica autenticitatea cardului fără emitent: un telefon cu HCE poate juca rolul unui card.
- Creează o impresie proastă („site-ul îmi citește cardul”), deci încredere scăzută.

**Cum poate fi ocolit.** **Emulare HCE** pe un Android (gratuit, aplicații existente), carduri prepaid sau virtuale ieftine, **relay** cu două telefoane obișnuite [verificat, Black Hat Asia 2015, Birmingham]. Cost: practic zero pentru cine are un al doilea telefon.

**Confidențialitate.** Cea mai proastă din listă: PAN-ul este dată de plată protejată, iar stocarea sau transmiterea lui cere conformitate PCI și GDPR. Nu se justifică pentru un CAPTCHA (principiul minimizării datelor).

**Accesibilitate.** Exclude utilizatorii de iPhone (fără aplicație aprobată), persoanele fără card bancar (sau cu card fără contactless) și pe cei care, pe bună dreptate, refuză.

**Efort în prototip.** Necesită aplicație Android nativă separată, ~10–20 h [estimat]. Nu se potrivește cu arhitectura statică.

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 2 | 4 | 1 | 1 | 2 | 1 | **11** |

**Verdict: nu recomand.**

---

## Testul 3 — Tag NTAG 424 DNA cu SUN (mesaj autentificat la fiecare atingere), lipit lângă calculator / la ghișeu

**Cum funcționează.** NTAG 424 DNA este un tag NFC NXP cu AES-128, contor monoton ireversibil și **SUN/SDM** (Secure Unique NFC / Secure Dynamic Messaging): la fiecare citire, cipul construiește singur un URL NDEF în care oglindește UID-ul și contorul (criptate sau în clar) plus un **CMAC AES calculat cu o cheie secretă** [verificat, NXP AN12196 și pagina de produs]. Exemplu: `https://app/phone.html?picc=<enc>&cmac=<8 octeți>`. Verificatorul (care știe cheia) recalculează CMAC-ul și verifică faptul că **contorul a crescut** față de ultima valoare văzută. Tag-ul are și o semnătură de originalitate NXP pe curbe eliptice (ECC) [verificat]. Îl lipim pe rama monitorului, pe birou sau la un ghișeu (bancă, birou, eveniment).

**Ce dovedește.** Că un **telefon real cu NFC** a atins **acel tag fizic** (nu poate fi falsificat fără cheie sau fără tag). Indirect, prezența fizică într-un loc cunoscut (dacă tag-ul e fix și controlat). **Nu** dovedește corp viu sau identitate.

**Suport tehnic.** **Cel mai bun din listă pentru web.** Citirea e o citire NDEF obișnuită:
- Chrome Android: prin Web NFC în pagina noastră (`reading` → `message.records[0]` = URL-ul cu `picc`/`cmac`) [verificat că Web NFC citește NDEF].
- **iPhone: fără aplicație**, citirea în fundal deschide URL-ul în Safari [estimat, funcție iOS standard; NTAG 424 se prezintă ca tag Type 4 NDEF].
- Orice Android: dispatch-ul NDEF al sistemului deschide URL-ul.

Configurarea inițială a tag-ului (chei, SDM, offset-uri) cere o aplicație (NXP TagXplorer/TagWriter sau un script) [verificat, forum NXP, Medium androidcrypto]. **Problema „fără backend”**: verificarea CMAC cere cheia. Dacă o punem în `shared.js`, oricine o poate citi și poate forja URL-uri. Pentru demo e acceptabil cu avertisment; în producție, verificarea trebuie făcută pe server (de exemplu o funcție serverless pe Vercel). Atenție: WebCrypto nu are AES-CMAC nativ, deci trebuie implementat peste AES-CBC (~80 de linii) [estimat].

**Beneficii.**
- Fricțiune minimă (un tap, ~0,5 s) și funcționează pe **ambele platforme fără aplicație**.
- Nu implică date personale.
- Tag ieftin: ~1–3 € bucata [estimat; NXP nu publică prețuri pe pagină].
- Se leagă natural de mecanismul existent: URL-ul deschide `phone.html`, care pornește testul de tremur.

**Contra / Limitări.**
- **SUN nu e challenge-response**: tag-ul nu semnează nonce-ul sesiunii noastre. Un atacator poate atinge tag-ul de 50 de ori, poate **stoca 50 de URL-uri valide** cu contoare consecutive și le poate folosi pe rând mai târziu. Verificatorul acceptă orice contor mai mare decât ultimul văzut [estimat, consecință directă a designului]. Prospețimea trebuie adusă din altă parte (vezi Testul 7). Challenge-response real cu NTAG 424 se face doar prin APDU (`AuthenticateEV2First`), adică aplicație nativă.
- Dovedește proximitatea față de tag, nu față de calculator: tag-ul se poate dezlipi și duce oriunde.
- Logistică: cineva trebuie să programeze și să distribuie tag-urile.

**Cum poate fi ocolit.**
- **Recoltarea de URL-uri** (vezi mai sus): cost zero dacă ai acces o dată la tag.
- **Relay**: URL-ul e doar text, poate fi trimis prin internet. Un om dintr-o fermă atinge tag-ul pentru 100 de conturi.
- **Furtul cheii** dacă verificarea e în JS-ul public.
- **Clonarea** fără cheie: impracticabilă [verificat indirect: AES-128 + originality check].
- Om plătit: trivial, dacă are acces la tag.

**Confidențialitate.** Excelentă. UID-ul poate fi oglindit criptat. Nu există date personale, doar un contor. Singurul risc este corelarea „acest tag = acest loc”.

**Accesibilitate.** Necesită telefon cu NFC (majoritatea telefoanelor de după ~2018; iPhone 7+ pentru NDEF, XS+ pentru citirea în fundal [estimat]) și acces fizic la tag. Nu e nevoie de document.

**Efort în prototip.** ~6–10 h [estimat]:
- `phone.js`: parsarea `picc`/`cmac` din URL și scanarea Web NFC;
- `shared.js`: AES-CMAC peste WebCrypto, verificarea contorului (salvat în `localStorage`), includerea în payload-ul semnat HMAC;
- `app.js`: semnalul nou în scor și în explicații;
- câteva tag-uri cumpărate și programate.

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 3 | 5 | 4 | 5 | 4 | 3 | **24** |

---

## Testul 4 — Tag NTAG 424 DNA personal, trimis prin poștă și legat de cont

**Cum funcționează.** Același cip ca la Testul 3, dar fiecare cont primește prin poștă propriul tag (sticker sau card), cu chei unice per tag (derivate dintr-o cheie master + UID). La înrolare, contul se leagă de UID; la verificările ulterioare, utilizatorul atinge „tag-ul lui”. Model similar cu cardurile NFC Bolt Card pentru Lightning [estimat; modelul de chei per tag e descris în AN12196].

**Ce dovedește.** Că deținătorul contului are un obiect fizic **livrat la o adresă poștală reală**. Asta adaugă cost per cont (expediere, adresă, timp), deci o barieră anti-Sybil moderată. Nu dovedește identitate sau corp viu.

**Suport tehnic.** Identic cu Testul 3 (NDEF, merge din browser și pe iPhone prin citire în fundal). Logistica e în afara web-ului.

**Beneficii.** Creează un „al doilea factor fizic” care nu poate fi descărcat de un bot. Costul unei ferme crește liniar cu numărul de conturi (adrese, colete). Lucrează bine cu stratul **Integritate** din README: la o abatere comportamentală, ceri tag-ul personal.

**Contra / Limitări.**
- Zile de așteptare la înrolare.
- Costă bani: ~1–3 € tag-ul + 1–3 € expedierea [estimat].
- Pierderea tag-ului cere un flux de recuperare.
- Aceeași problemă de recoltare a URL-urilor ca la Testul 3.

**Cum poate fi ocolit.** Adrese multiple sau de tip „drop” (căsuțe poștale, prieteni), revânzarea tag-urilor odată cu conturile, recoltarea de URL-uri. Costul crește cu fiecare cont (~5–10 € și o adresă per cont) [estimat], deci fermele mari devin scumpe, dar nu imposibile.

**Confidențialitate.** Mai slabă decât la Testul 3: serviciul află o **adresă poștală** (dată personală). Se poate atenua cu un terț care face expedierea și uită legătura adresă↔cont, sau cu ridicare de la puncte fizice.

**Accesibilitate.** Exclude pe cei fără adresă stabilă, din afara zonei de livrare sau fără telefon cu NFC.

**Efort în prototip.** Codul e același ca la Testul 3, plus legarea UID↔cont în `app.js` (~2 h în plus). Logistica nu se poate demonstra real la hackathon (se simulează cu 2–3 tag-uri predate juriului).

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 4 | 3 | 4 | 3 | 3 | 3 | **20** |

---

## Testul 5 — Tap telefon-la-telefon (garantare între doi oameni)

**Cum funcționează.** Un utilizator deja verificat („garant”) își atinge telefonul de cel al unui utilizator nou. Unul dintre telefoane emulează un tag (HCE) care răspunde cu o semnătură peste un nonce primit de la celălalt. Rezultatul este o atestare „doi oameni cu două telefoane reale au fost fizic împreună”, ca bază pentru un graf social de tip proof-of-personhood (BrightID, ceremonii de verificare față în față) [estimat; analogie].

**Ce dovedește.** Co-prezența fizică a **două dispozitive reale** și, implicit, a doi oameni, plus garanția socială a unui om deja verificat.

**Suport tehnic.** **Nu merge din browser**: Web NFC nu face peer-to-peer și nici emulare de card. Android Beam a fost eliminat în Android 10 [estimat, cunoaștere generală]. Android nativ: HCE (`HostApduService`) pe un telefon, `IsoDep` pe celălalt. iOS: emularea de card de către terți a apărut întâi în SEE (iOS 17.4) și apoi, din iOS 18.1, prin API-urile NFC & SE, dar doar cu **acord comercial cu Apple, entitlement aprobat individual și taxe** [verificat, Apple Newsroom aug. 2024]. Practic, inaccesibil la un hackathon.

**Beneficii.** Se leagă de reputație: garanții devin o resursă limitată. E greu de automatizat la scară (cere întâlniri fizice).

**Contra / Limitări.** Ambii trebuie să aibă aplicația și NFC. Fricțiunea socială e mare (trebuie să cunoști pe cineva verificat). Fermele de telefoane pot face tap-uri între propriile dispozitive.

**Cum poate fi ocolit.** **Fermă de telefoane** (un operator atinge două telefoane ale lui între ele), garanți corupți plătiți, relay între două locuri. Cost: un al doilea telefon Android (~50 €) [estimat], deci ieftin dacă garantul nu e și el filtrat.

**Confidențialitate.** Bună tehnic (se schimbă doar chei publice/semnături), dar graful social („cine a garantat pentru cine”) este o dată sensibilă.

**Accesibilitate.** Exclude utilizatorii de iPhone (practic) și oamenii izolați social.

**Efort în prototip.** Aplicație Android nativă cu HCE + citire IsoDep: **15–25 h [estimat]**. Fișierele web nu ajută. Nerealist pentru hackathon.

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 3 | 2 | 1 | 4 | 2 | 1 | **13** |

---

## Testul 6 — Cheie hardware FIDO2 / passkey atinsă prin NFC (WebAuthn)

**Cum funcționează.** La înrolare, pagina cheamă `navigator.credentials.create()` cu `attestation: "direct"`. Utilizatorul atinge cheia (de exemplu YubiKey NFC) de telefon; cheia generează o pereche de chei per site și returnează o atestare semnată cu certificatul producătorului (AAGUID = modelul cheii). La verificare, `navigator.credentials.get()` cu un **challenge** proaspăt (putem folosi nonce-ul sesiunii) necesită **atingere fizică (user presence)**. Răspunsul e semnat de cheia hardware.

**Ce dovedește.** Posesia unui **autentificator hardware real**, prezență la momentul cererii (challenge-response adevărat, spre deosebire de SUN) și, cu atestare, că e un model certificat, nu un emulator software. Nu dovedește corp viu sau identitate. Nu dovedește unicitatea persoanei (un om poate avea 10 chei).

**Suport tehnic.** **Merge din browser fără Web NFC**: WebAuthn e suportat de toate browserele mari. Pe iPhone, cheile NFC funcționează în Safari din iOS 13.3 (iPhone 7+) [verificat, Yubico]. Pe Android situația e mai complicată: surse mai vechi spun că Android acceptă prin NFC doar CTAP1/U2F sau nu acceptă PIN și chei descoperibile prin NFC, iar tabelul Microsoft Entra marchează NFC ca nesuportat pentru Chrome Android în scenariul lor [verificat că sursele se contrazic; **starea actuală e incertă**]. Pentru challenge-response simplu (cheie nedescoperibilă, fără PIN) e foarte probabil să meargă. Atestarea poate fi parsată în JS (CBOR), dar fără server verificarea e doar „de încredere” pe client.

**Beneficii.**
- Standard matur și **anti-phishing**; e exact soluția recomandată deja în README pentru producție („passkey / WebAuthn cu atestare hardware”).
- Challenge-response real, legat de nonce-ul nostru, deci fără problema recoltării.
- Fără date personale.

**Contra / Limitări.**
- **Puțini oameni au o cheie fizică** (25–60 € [estimat]).
- Un passkey din telefon (platform authenticator) e mult mai accesibil, dar nu e NFC și poate fi sincronizat în cloud (atestare slabă).
- Atestarea pe loturi (certificat comun pentru ≥100 000 de chei, conform recomandărilor FIDO [estimat]) nu identifică exemplarul.

**Cum poate fi ocolit.**
- Fără atestare obligatorie: **autentificator software** (gratuit).
- Cu atestare: un om cumpără multe chei. Fiecare cont costă o cheie (~25 €), deci farmarea e scumpă.
- Atingerea poate fi automatizată mecanic (solenoid pe buton sau ținerea cheii permanent pe cititor; unele chei NFC consideră prezența în câmp drept „user presence”) [estimat].
- Om plătit: ușor, cheia se predă odată cu contul.

**Confidențialitate.** Foarte bună: cheie per site, fără date personale. Atestarea dezvăluie doar modelul.

**Accesibilitate.** Exclude majoritatea utilizatorilor (nu au cheie), dar oferă un fallback natural: passkey-ul din telefon. Pe Android, NFC e de verificat pe dispozitiv.

**Efort în prototip.** ~4–6 h [estimat]:
- `phone.js` sau `app.js`: `credentials.create/get` cu challenge = nonce-ul sesiunii, salvarea `credentialId` + cheie publică în profilul local;
- `shared.js`: verificarea semnăturii ECDSA P-256 prin WebCrypto (posibil client-side).

Fără backend, verificarea rămâne demonstrativă.

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 3 | 4 | 4 | 5 | 2 | 4 | **22** |

---

## Testul 7 — „Ține telefonul pe tag” + senzorii de mișcare (corelare NFC↔accelerometru)

**Cum funcționează.** Combină infrastructura existentă (`DeviceMotion` în `phone.js`) cu un tag (NTAG 424 SUN sau chiar un NTAG213 simplu). Fluxul:
1. Pagina cere „apropie telefonul de tag”, iar momentul evenimentului Web NFC `reading` e marcat cu timestamp.
2. Verificăm că **exact în acea fereastră** (±150 ms [estimat]) accelerometrul arată o **decelerare bruscă** (impactul mișcării spre tag) urmată de stabilizare.
3. Utilizatorul ține telefonul lipit/aproape de tag X secunde (cu tag-ul pe rama monitorului, telefonul e ținut în mână, nu pus pe masă). În timpul ăsta măsurăm **tremurul fiziologic 8–12 Hz** existent, care trebuie să fie prezent (mâna) dar mic (nemișcat).
4. La final, o comandă aleatorie: „ridică telefonul și atinge din nou”. Al doilea `reading` (cu contor SUN incrementat cu exact +1) trebuie să coincidă cu al doilea vârf de accelerație.

**Ce dovedește.**
- **Dispozitiv fizic real** (emulatoarele nu au NFC hardware);
- **corp viu** (tremur + mișcare naturală spre tag);
- **prospețime**: contorul +1 la momentul cerut aleatoriu închide gaura de „recoltare” din Testul 3;
- **prezență lângă un loc**, dacă tag-ul e fix.

Nu dovedește identitate sau unicitate.

**Suport tehnic.**
- **Chrome Android**: complet din browser (Web NFC + DeviceMotion în aceeași pagină, HTTPS) [verificat pentru ambele API-uri]. Atenție: Web NFC emite `reading` o dată per apropiere, nu continuu. „Ținerea” se verifică prin senzori, nu prin NFC [estimat, comportament de verificat pe dispozitiv].
- **iPhone**: fără Web NFC. Al doilea tap deschide URL-ul într-un tab nou, deci corelarea în timp e grosieră (secunde, nu milisecunde). Varianta posibilă: pagina rulează senzorii, utilizatorul atinge tag-ul, Safari deschide `phone.html?picc&cmac` într-un tab nou, care comunică cu primul prin `BroadcastChannel`/`localStorage` [incert, depinde de comportamentul Safari].

**Beneficii.** Folosește la maximum ce avem deja (tremur, comenzi aleatorii, HMAC). Este **cross-modal**: atacatorul trebuie să sincronizeze în același timp un eveniment NFC real și o semnătură inerțială realistă. Fără date personale. E foarte demonstrabil în fața juriului.

**Contra / Limitări.**
- Calibrarea ferestrei de timp (latența Web NFC variază între telefoane) [estimat].
- Pe iPhone, testul e degradat.
- Un om plătit trece ușor.
- Pragurile sunt euristice, ca restul proiectului.

**Cum poate fi ocolit.**
- Telefon Android rootat cu senzori injectați + tag real: atacatorul trebuie să genereze traiectoria corectă, sincronizată cu un NFC real. Fezabil pentru un atacator dedicat, dar nu scalează fără hardware fizic per sesiune.
- **Braț robotic/mecanism** care mișcă un telefon real spre tag: tremurul uman ar lipsi sau ar trebui simulat cu vibrații [estimat].
- **Om plătit**: cel mai ieftin (cenți per sesiune în fermele de rezolvare CAPTCHA [estimat]).

**Confidențialitate.** Excelentă la NFC. Datele de mișcare sunt deja tratate în README ca potențial biometrice. Se trimite doar scorul semnat, nu seriile brute.

**Accesibilitate.** Exclude persoanele cu tremor patologic sever sau mobilitate redusă (cerința „ține nemișcat X secunde”), telefoanele fără NFC și, parțial, iPhone. Necesită cale alternativă.

**Efort în prototip.** ~4–8 h [estimat]:
- `phone.js`: `NDEFReader.scan()`, timestamp-uri, detecția vârfului de accelerație, a doua atingere la comandă;
- `phone.html`: instrucțiuni noi;
- `shared.js`: câmpuri noi în payload-ul HMAC (delta tap↔vârf, contor);
- `app.js`: semnal nou + explicație.

Cu NTAG 424 SUN se adaugă efortul din Testul 3.

| Anti-AI | UX | Fezabilitate web | Confidențialitate | Accesibilitate | Efort | **Total** |
|---|---|---|---|---|---|---|
| 4 | 4 | 3 | 5 | 3 | 4 | **23** |

---

## Tabel comparativ

| # | Test | Anti-AI | UX | Fezab. web | Confid. | Accesib. | Efort | **Total /30** |
|---|---|---|---|---|---|---|---|---|
| 3 | NTAG 424 DNA SUN lângă calculator/ghișeu | 3 | 5 | 4 | 5 | 4 | 3 | **24** |
| 7 | Ține telefonul pe tag + corelare cu senzorii | 4 | 4 | 3 | 5 | 3 | 4 | **23** |
| 6 | Cheie FIDO2 prin NFC (WebAuthn) | 3 | 4 | 4 | 5 | 2 | 4 | **22** |
| 4 | Tag NTAG 424 personal, trimis prin poștă | 4 | 3 | 4 | 3 | 3 | 3 | **20** |
| 1 | Pașaport/CEI cu dovadă ZK + nullifier | 5 | 2 | 2 | 4 | 2 | 2 | **17** |
| 5 | Telefon-la-telefon (garantare) | 3 | 2 | 1 | 4 | 2 | 1 | **13** |
| 2 | Card bancar contactless | 2 | 4 | 1 | 1 | 2 | 1 | **11** |

Notă: punctajele sunt judecata mea, nu măsurători. Totalul favorizează fezabilitatea la hackathon. Dacă ponderezi doar „Anti-AI + unicitate”, Testul 1 iese primul.

## Recomandarea mea

1. **Testul 7 + Testul 3 combinate („tap autentificat și sincronizat cu mișcarea”) — de construit la hackathon.** Un sticker NTAG 424 DNA pe rama monitorului. Telefonul legat face tap-ul, iar SUN dovedește că e *acel* tag real. Corelarea tap↔vârful de accelerație și al doilea tap la o comandă aleatorie (contor +1) aduc prospețimea care lipsește din SUN, iar tremurul din timpul ținerii dovedește mâna. Toate rezultatele intră în payload-ul HMAC existent. Merge pe Chrome Android complet și degradat pe iPhone. Riscuri de spus deschis: cheia SUN în JS public e doar pentru demo; un om plătit trece testul.
2. **Testul 6 (WebAuthn/FIDO2) ca legătură criptografică telefon/cheie↔cont, în locul secretului din QR.** Rezolvă limitarea notată deja în README („secretul ajunge pe telefon printr-un QR, poate fi fotografiat”). În practică, pentru majoritate ar fi **passkey-ul din telefon**, iar cheia NFC ar fi o opțiune pentru cine are una. Efort mic, challenge-response real.
3. **Testul 1 (document electronic cu ZK) ca „nivel înalt de încredere”, opțional, prezentat ca roadmap, nu construit.** E singurul care atacă **unicitatea persoanei**, adică problema pe care README o recunoaște ca nerezolvată („în producție e nevoie de proof of personhood”). Trebuie integrat prin zkPassport/Self (aplicație nativă terță), cu verificare AA/CA cerută explicit și cu suportul CEI de confirmat. De declanșat doar la scoruri „incert” repetate sau pentru acțiuni cu miză mare.

De evitat: **cardul bancar** (PCI, fără valoare anti-AI reală) și **telefon-la-telefon** (cere aplicații native pe ambele părți, iar pe iOS e practic blocat).

Combinația ideală pe straturi: **Corp** = tremur + comenzi + corelare cu tag-ul (7+3); **Legătura cu contul** = passkey/FIDO2 (6); **Unicitate** (opțional) = nullifier ZK din pașaport/CEI (1). Niciun strat NFC nu rezolvă „omul plătit”. Acesta rămâne acoperit doar de straturile de reputație și integritate.

## Surse

- Web NFC, suport și limitări (Chrome 89 Android, doar NDEF, ISO-DEP exclus, HTTPS, pagină vizibilă): https://developer.chrome.com/docs/capabilities/nfc
- MDN Web NFC API (experimental, „low-level operations not supported”): https://developer.mozilla.org/en-US/docs/Web/API/Web_NFC_API
- Specificația Web NFC (W3C Community Group): https://w3c-cg.github.io/web-nfc/
- ICAO Doc 9303 Part 11 — Security Mechanisms for MRTDs (PA, AA, CA, PACE): https://icao.int/sites/default/files/publications/DocSeries/9303_p11_cons_en.pdf
- Prezentare a mecanismelor de securitate din pașapoartele electronice (PA nu prinde clonele; AA/CA opționale): https://www.signicat.com/blog/overview-security-mechanisms-in-epassports
- CEI România (ICAO 9303, ISO 14443, EAL6+, certificate): https://spclep.primariacalarasi.ro/images/Despre_CEI_compressed.pdf
- CEI România — generalități (CAN pe față, ștergerea datelor): https://www.djep-iasi.ro/wp-content/uploads/2025/08/GENERALITATI-CEI.pdf
- PRADO — CEI ROU-BO-05002 (date pe cip, amprente de la 12 ani): https://www.consilium.europa.eu/PRADO/EN/ROU-BO-05002/index.html
- zkPassport FAQ (ICAO 9303, identificator unic per domeniu, date locale): https://docs.zkpassport.id/faq
- Self Protocol / OpenPassport (documentația Celo): https://docs.celo.org/build-on-celo/build-with-self
- Self case study (nullifier din secret + scop, registru): https://services.google.com/fh/files/misc/self_case_study.pdf
- ZK Open Passport (ethereum.org): https://www.ethereum.org/apps/zk-open-passport
- NXP NTAG 424 DNA (SUN, AES-128, originality signature): https://www.nxp.com/products/rfid-nfc/nfc-hf/NTAG424DNA
- NXP AN12196 — NTAG 424 DNA features and hints (SDM/SUN): https://www.nxp.jp/docs/en/application-note/AN12196.pdf
- Datasheet NTAG 424 DNA (NT4H2421Gx): https://docs.ampnuts.ru/nxp.com.datasheet/NT4H2421Gx.pdf
- Configurare SDM în practică (comunitate): https://medium.com/@androidcrypto/demystify-the-secure-dynamic-message-with-ntag-424-dna-nfc-tags-android-java-part-1-b947c482913c
- CoreNFC: entitlement ISO 7816 pentru AID-ul de pașaport: https://developer.apple.com/forums/thread/817267
- CoreNFC: citirea cardurilor de plată nu e suportată: https://developer.apple.com/forums/thread/688199
- Apple — NFC & SE pentru dezvoltatori din iOS 18.1 (acord comercial, taxe, aprobare): https://www.apple.com/newsroom/2024/08/developers-can-soon-offer-in-app-nfc-transactions-using-the-secure-element/
- Yubico — WebAuthn pe iPhone/iPad (NFC din iOS 13.3): https://yubico.com/blog/native-support-for-webauthn-and-fido-is-finally-here-on-iphones-and-ipads
- Yubico — compatibilitate WebAuthn pe browsere: https://developers.yubico.com/WebAuthn/WebAuthn_Browser_Support/
- Microsoft Entra — compatibilitate FIDO2 (Android/NFC): https://learn.microsoft.com/en-us/entra/identity/authentication/fido2-compatibility
- Relay EMV contactless cu telefoane Android obișnuite (Black Hat Asia 2015): https://www.blackhat.com/docs/asia-15/materials/asia-15-VandenBreekel-Relaying-EMV-Contactless-Transactions-Using-Off-The-Shelf-Android-Devices-wp.pdf
- Atacuri practice de relay EMV (Univ. Birmingham): https://research.birmingham.ac.uk/files/183658106/practical_emv_rp.pdf
