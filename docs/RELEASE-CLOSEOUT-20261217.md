# 17 decembrie 2026 · Report & Track Commercial C+ și Barrels DEV

**Product Owner a acceptat ambele lansări Web.** Toate cele 45 de verificări aplicabile au trecut pe dispozitive fizice. Nu au rămas observații sau puncte aplicabile nebifate. Verificarea interfeței AI nu a inclus generare facturabilă.

| Lansare | Android | iPhone | Total |
|---|---:|---:|---:|
| [A · Report & Track Commercial](RELEASE-A-COMMERCIAL-20261217.md) | 14/14 | 13/13 | 27/27 |
| [B · Barrels DEV](RELEASE-B-DEVTEST-20261217.md) | 9/9 | 9/9 | 18/18 |
| **Acceptare fizică** | **23/23** | **22/22** | **45/45** |

În Commercial s-au verificat deschiderea și actualizarea, autentificarea și sesiunea, Reper și R&Track, Dark și Light, schimbarea și păstrarea temei, Acasă și navigarea pentru Executive și Staff, Inbox și Taskuri, Informări, cereri și aprobări, prezentarea Asistentului AI și conversațiile salvate, Push și destinația notificării, primirea prin Share Target pe Android și absența instalărilor duplicate neintenționate. Pe iPhone s-au confirmat toate punctele aplicabile. **Share Target în Safari iPhone este N/A**. Rămâne disponibil [importul manual](PWA-SHARE-TARGET.md). Pentru DEV, fișa B detaliază verificările. Nu se acordă rezultate noi pentru Client Production sau pentru scenarii distincte din laborator.

## Referințe active

Railway a raportat SUCCESS pentru toate cele șase servicii la verificarea de închidere. SHA-urile corespund surselor GitHub publicate și identificatorii corespund rapoartelor de lansare. Zero declanșatoare automate la controlul anterior publicării. Aceste referințe identifică artefactele instalate independent de ramura conectată, de câmpul `source.commitSha` și de capul documentar `main`.

| Serviciu | SHA Git | Deployment Railway |
|---|---|---|
| Commercial Web | `10a0700247cdd8dd4a3bc68cbcbea07a20a47d67` | `b170f8b2-5682-41c8-a189-744cd04d135a` |
| Commercial API | `15b7d8248f90f263287b12a4d5f9136f2ada17d6` | `f0b1779e-9e71-485b-85c1-705f0ee81059` |
| Development/Test Web | `d405938c1dd534a96cf27a1ed7f637c1988928ba` | `6b593c70-129e-43ea-9fd4-ce18b948ab98` |
| Development/Test API | `2e0a47da8849cd07a2f1415a9368b4d47400aebf` | `b4d993e0-f98c-422d-9f55-58ca8c5fa914` |
| Client Production Web | `b7c985693b5d104fe18ed4701637bf0cb5d6e559` | `ec0525e2-7930-4820-9732-b45929017def` |
| Client Production API | `445e9276343d9b71a57b539c1259b5bd4742fd16` | `afeea7e5-e91c-4b98-9659-249a61845907` |

## Identitate și izolare permanentă

**COMMERCIAL EXCLUSIVE REDESIGN.** Un singur produs, cu logică de business comună, instanțe și selectoare de prezentare separate. C+ aparține exclusiv Commercial. Nu se întrețin forkuri permanente. Păstrați CSS, activele, tema Ant Design, AppShell, logo-urile, pictogramele, structura paginilor, navigarea și experiența Barrels Hub în profilul legacy. Izolați tokenurile, componentele și navigarea C+ prin profil. Orice schimbare Web comună viitoare trebuie să demonstreze local, vizual și funcțional, compatibilitatea implicită și explicită Barrels Hub, fără modificarea instanțelor găzduite.

| Instanță | Configurație Web verificată | Prezentare și instalare |
|---|---|---|
| Commercial | `VITE_BRAND_PROFILE=report-track` | Report & Track · C+ Premium Intelligent Command Center · Logo 02 Reper · Dark la prima deschidere, Light disponibil, preferință locală · nume scurt R&Track |
| Development/Test | `VITE_BRAND_PROFILE=barrel-hub-dev` | Excepție limitată la identitatea PWA. Nume complet și scurt Barrels DEV și pictogramă DEV distinctă. Interfața, runtime-ul și service workerul păstrează Barrels Hub și `barrel-hub`. Nicio extindere la alte controale sau fluxuri. |
| Client Production | `VITE_BRAND_PROFILE` absent | Profil implicit Barrels Hub. Numele de instalare, pictogramele, interfața și navigarea originale rămân intacte. Nicio reproiectare, schimbare de configurație sau lansare. |

A și B au păstrat fiecare originea, `id`, `start_url` și `scope` la `/` pe originea respectivă, înregistrarea `/sw.js` și contractul de partajare. Schimbarea metadatelor nu cere o instalare paralelă sau ștergerea datelor.

## De la prototip la livrare

1. Laboratorul izolat a utilizat [UI/UX Pro Max Basic 2.15.0](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/tree/b8120d26abb98dd435d8fdc47f780e44475b357b), revizia locală analizată `b8120d26abb98dd435d8fdc47f780e44475b357b`. Comparația `db0cd53e` a acoperit A Executive Precision, B Human Operations și C Intelligent Command Center. Product Owner a ales C. Literele conceptelor sunt independente de literele lansărilor.
2. Rafinarea `a38c91e3` a explorat C+ Dark și Light și trei simboluri. Decizia locală `503f2e9e7b0184157ffff74f7a877d5436b22997` păstrează numele Report & Track și selectează Reper 02. Planul de arhitectură aprobat `51b94e2a5489afe792b0bd05c2c90983700b7fb1` delimitează componentele comune și profilul Commercial. Aceste repere aparțin laboratorului local.
3. [Calificarea C+](https://github.com/BogdanCruceru/barrels-hub/blob/10a0700247cdd8dd4a3bc68cbcbea07a20a47d67/docs/COMMERCIAL-CPLUS-QUALIFICATION.md) la `236eb806` a acoperit 144 de capturi Chrome și câte 68/68 comparații identice pentru referințele DEV, Client și profilul implicit. REG-01 a acoperit atașamente și PDF, REG-02 schițe și operații consecutive, REG-03 autorizare, tranziții, recitire și export, în limitele probelor descrise. A urmat acceptarea vizuală locală și [finalizarea Reper](https://github.com/BogdanCruceru/barrels-hub/blob/10a0700247cdd8dd4a3bc68cbcbea07a20a47d67/docs/COMMERCIAL-PWA-IDENTITY.md).
4. Candidații au istorii independente în același depozit. [Barrels DEV](https://github.com/BogdanCruceru/barrels-hub/blob/d405938c1dd534a96cf27a1ed7f637c1988928ba/docs/DEVTEST-PWA-IDENTITY.md) a ajuns primul pe Web Development/Test din `work/devtest-pwa-identity`. Commercial C+ a urmat exclusiv pe Web Commercial din `work/commercial-cplus-implementation`. Ghidurile de [branding A](https://github.com/BogdanCruceru/barrels-hub/blob/10a0700247cdd8dd4a3bc68cbcbea07a20a47d67/docs/BRANDING.md) și [arhitectură B](https://github.com/BogdanCruceru/barrels-hub/blob/d405938c1dd534a96cf27a1ed7f637c1988928ba/docs/INSTANCE-AND-BRANDING-ARCHITECTURE.md) descriu etapele locale. Tabelul de mai sus prevalează pentru starea instalată. Publicarea documentelor nu integrează implementările în `main` și nu implică selectoare identice în ambele snapshoturi.

| Istoric față de Web anterior | Diferențe cumulative | Modificarea specifică lansării |
|---|---|---|
| B · `c9927d79…d405938c` | 7 commituri, 29 fișiere, inclusiv 10 fișiere API AI din istoric | De la `2e0a47da`, un commit și 13 fișiere Web și documente |
| A · `09784bc4…10a07002` | 13 commituri, 63 fișiere, inclusiv 6 fișiere API AI din hotfix | De la `15b7d824`, 12 commituri și 57 fișiere Web și documente |

[AI v3.1 și Share Target din 13 decembrie](RELEASE-CLOSEOUT-20261213.md) rămân active. Se păstrează disponibilitatea generală pentru conturile autentificate autorizate, citirile semantice în limitele permisiunilor și Management Scopes, validarea probelor, finalizarea în bugetul rezervat și jurnalul financiar. Plafoane UTC în USD pe zi/lună, 5/20 în Development/Test și Commercial, 5/50 în Client Production. Fără schimbări ale politicilor, API-urilor sau bazelor de date. Nu s-au reverificat prin consum plătit plafoanele sau acceptarea distinctă a hotfixului.

## Recuperare și probe rămase

[Procedurile pentru imaginile și configurațiile precedente](RELEASE-ROLLBACK.md) completează rapoartele A și B. [Registrul tehnic](TECHNICAL-DEBT-20261217.md) separă rezultatele fizice de probele eșuate, omise sau indisponibile. [Planul de consolidare](RELEASE-AB-CLOSEOUT-PLAN-20261217.md) păstrează ordinea publicării și a verificărilor. Istoricul documentar pornește din `7a5380b53418cb6a8bd7e3ccf5d4909c8a317236`, cu reperele `a752691c` și `90038a1e`. Nu s-a executat nicio revenire sau restaurare.
