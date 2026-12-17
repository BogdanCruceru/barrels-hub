# Instance registry

## Web Push · 17 decembrie 2026

| Instanță | Commit API și Web | Deployment API | Deployment Web |
|---|---|---|---|
| DEV | [2de0785ae14d39f057118b500f4744f9ad06b45a](https://github.com/BogdanCruceru/barrels-hub/commit/2de0785ae14d39f057118b500f4744f9ad06b45a) | `c62569e1-f1f2-4ea0-a1e2-1c547579b88c` | `289f0fb0-332a-47df-a40a-77e945bd3e80` |
| Commercial | [a599223dacde776943d4de9ef7251df23d26d9eb](https://github.com/BogdanCruceru/barrels-hub/commit/a599223dacde776943d4de9ef7251df23d26d9eb) | `10bb52c6-0ad4-4a49-bea0-a55adf339863` | `a19942b9-d291-4c73-8855-a57c7b1c1350` |
| Barrels | [181b88449c7178b323086a39b3d98b9d5e2ef915](https://github.com/BogdanCruceru/barrels-hub/commit/181b88449c7178b323086a39b3d98b9d5e2ef915) | `ac222c8f-014a-40df-898d-0f7cda4088db` | `76deb5e9-71c3-43da-9756-76ad42119768` |

Plafonul comun este de 20 de abonamente active neexpirate per cont. DEV Android 4/4 PASS confirmat de Product Owner. Commercial și Barrels au trecut verificările tehnice. Acceptarea fizică Push rămâne în așteptare pentru ambele. [Raportul Push](PUSH-LIFECYCLE-20261217.md) actualizează doar versiunile instalate. Proiectele, mediile, serviciile, domeniile, profilurile și rutarea rămân cele documentate mai jos.

## Proiecte Railway · 17 decembrie 2026

| Instanță logică | Etichetă Railway | Alias anterior | ID proiect |
|---|---|---|---|
| Development/Test | **Report & Track — DEV** | `talented-wisdom` | `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941` |
| Commercial | **Report & Track — Commercial** | `report-track-commercial` | `e46cb947-e96d-4fbe-8812-cefb98b64425` |
| Client Production | **Report & Track — Barrels** | `barrels-hub-owners` | `a8c01a79-56d9-4e44-a50b-b9f5d406b381` |

[Convenție, servicii, verificări și revenire](RAILWAY-PROJECT-NAMES-20261217.md). Numele din înregistrările anterioare sunt aliasuri istorice. Folosiți ID-urile pentru automatizări.

## Commercial C+ · acceptare fizică · 17 decembrie 2026

Commercial Web `10a0700247cdd8dd4a3bc68cbcbea07a20a47d67` · `b170f8b2-5682-41c8-a189-744cd04d135a` · build `374d40d0-7f7a-492a-ba82-c10dcd719b7d`. API `15b7d8248f90f263287b12a4d5f9136f2ada17d6` · `f0b1779e-9e71-485b-85c1-705f0ee81059` păstrat. [Raportul tehnic Release A](RELEASE-A-COMMERCIAL-20261217.md). Acceptare 27/27. [Bilanțul din 17 decembrie](RELEASE-CLOSEOUT-20261217.md) include cele șase perechi SHA și ID, selectorii report-track și barrel-hub-dev și absența selectorului Client.

## Barrels DEV · acceptare fizică · 17 decembrie 2026

Development/Test Web `d405938c1dd534a96cf27a1ed7f637c1988928ba` · `6b593c70-129e-43ea-9fd4-ce18b948ab98` · build `351b4057-2a3b-4f77-9691-6c538e94316d`. API `2e0a47da8849cd07a2f1415a9368b4d47400aebf` · `b4d993e0-f98c-422d-9f55-58ca8c5fa914` păstrat. [Dosarul Release B](RELEASE-B-DEVTEST-20261217.md).

## AI v3.1 și PWA Share Target · baseline-uri 13 decembrie 2026

Cele șase deploymenturi au status SUCCESS în Railway. AI v3.1 este activ permanent în fiecare instanță. API și Web folosesc sursele distincte de mai jos. Toate bazele păstrează LEGACY v24, ledger 1–24 și revizia financiară 1 cu extensia semantică. Plafoanele folosesc ferestre UTC.

| Instanță | API SHA · deployment | Web SHA · deployment | USD zi / lună |
| --- | --- | --- | --- |
| Development/Test | `2e0a47da8849cd07a2f1415a9368b4d47400aebf` · `b4d993e0-f98c-422d-9f55-58ca8c5fa914` | `c9927d79e4215616d2983e845c68196ecde9c445` · `30e89bef-ebac-4529-b417-913c189af754` | 5 / 20 |
| Commercial | `15b7d8248f90f263287b12a4d5f9136f2ada17d6` · `f0b1779e-9e71-485b-85c1-705f0ee81059` | `09784bc4a9beb73e12a7e8ac5c094b9e483bb748` · `60b3b484-ef9c-40fc-9285-0d238cd76510` | 5 / 20 |
| Client Production | `445e9276343d9b71a57b539c1259b5bd4742fd16` · `afeea7e5-e91c-4b98-9659-249a61845907` | `b7c985693b5d104fe18ed4701637bf0cb5d6e559` · `ec0525e2-7930-4820-9732-b45929017def` | 5 / 50 |

Buildurile Share Target sunt `af3c1f59-33db-4935-8bd7-e58e72e19ee0` în Development/Test, `c27ffd2b-afbc-40d8-acf8-9e8c5b75f7f3` în Commercial și `20b8a92b-1243-4f0d-b5ef-df04b7bad329` în Client Production. [Acceptări și limite](RELEASE-CLOSEOUT-20261213.md) · [Imagini de revenire](RELEASE-ROLLBACK.md#revenire-ai-v31-și-share-target)


## AI v2.2 — baseline-uri acceptate

| Instanță | API și deployment | Web și deployment | Buget UTC |
| --- | --- | --- | --- |
| [Development/Test](AI-ASSISTANT-V22-DEVTEST-WEB-RELEASE.md) | `8c9bd36c82d02d5880ef53a95f651d493c5fa90a`<br>`3b5682f6-1b70-45bd-a5b4-1535360a04d2` | `e3026fb4c227f96cbee99d0c6764ea8c8cd5d24c`<br>`e85ee759-46e1-412f-a030-babffe249a12` | 5 USD/zi · 20 USD/lună |
| [Commercial](AI-ASSISTANT-V22-COMMERCIAL-RELEASE.md) | `af43899aeb066eb1ed80b80a25079cea1309e5db`<br>`92919f48-aabf-47ed-baa4-51d1c061cc8e` | `af43899aeb066eb1ed80b80a25079cea1309e5db`<br>`411ed1bc-bf3b-434c-b4f3-0aed5a82cef7` | 5 USD/zi · 20 USD/lună |
| [Client Production](AI-ASSISTANT-V22-CLIENT-PRODUCTION-RELEASE.md) | `74ae849eee68e1a1eb57ec143ea40371fa6209f5`<br>`661ba1c3-9533-47d4-ab5d-1b268a930ce4` | `74ae849eee68e1a1eb57ec143ea40371fa6209f5`<br>`58580ee0-f697-4b7e-87ef-8cf2b17078d6` | 5 USD/zi · 50 USD/lună |

AI este ON în fiecare instanță. Tabelul identifică SHA-urile instalate și deploymenturile. Commiturile documentare sunt consemnate separat. [Trasabilitate AI și commituri documentare](AI-PROJECT-CONTEXT.md#trasabilitate-ai-v11v22)

Product Owner a confirmat **59/59 verificări fizice**. Development/Test are 33/33, dintre care 17/17 AI v2.1 și 16/16 AI v2.2. Commercial are 12/12, 6/6 Android și 6/6 iPhone. Client Production are 14/14, 7/7 Android și 7/7 iPhone. Ultimele verificări Client acoperă interfața și navigarea conform Rule 14.

## Historical AI v1 assistant releases · 12 December 2026

Client Production API and Web run `a4e7e53c471e34fec3e0076456bf1365f1176f6e`. API `74c7d6d7-1277-4dd7-9c49-f72cdea9e8f5` and Web `9d87d78b-3770-4477-994c-ac3386e9c81d` are SUCCESS. AI is ON for active, authorized accounts, with Executive-only formal reports and shared 5 USD/day and 50 USD/month caps. LEGACY v24 and ledger 1–24 remain in place. The private `ai_help` schema uses revision 1. The UX v26 table below preserves its earlier acceptance record. [Exact releases, recovery and rollback](AI-ASSISTANT-CLIENT-PRODUCTION-20261212.md)

Commercial API and Web run `afbeb9be99d7f1d6b6909ca6af6f001c5a161ebd`. API `74b2a7b4-ee7c-49c7-8311-0f5fac4891e7` and Web `e5f61990-9477-4ad3-8dcf-020963b5d1fb` are SUCCESS. AI is ON with shared 5 USD/day and 20 USD/month caps. The PostgreSQL LEGACY v24 ledger remains 1–24 and the private AI ledger uses revision 1. [Commercial AI release](AI-ASSISTANT-COMMERCIAL-20261212.md)

## UX v26 accepted baselines

UX v26 — Manager Authority & Administration is physically accepted on all three isolated instances. Each remains on PostgreSQL LEGACY v24, ledger 1–24. This table records the delivered state from the release receipts and the closing read-only Railway verification of 10 December 2026.

| Instance | Web and API source SHA | API deployment | Web deployment | Compatible API fallback SHA and deployment |
| --- | --- | --- | --- | --- |
| Development/Test | `bf0b346a54305fd3e0c5c183a7e4082c7f683040` | `39b4cdbe-c09d-4db0-841c-9687f3014e1f` | `ae0bf5d5-3504-4417-a126-f10c8a6c2ff1` | `fefb6a673523d2db937c74cacc7560bd9d204a62` / `5cd9652f-d34d-4bfb-8850-f61ffc03ed0e` |
| Commercial | `ac182a3ddf51ae191ec8caf76da4b6d0f455be99` | `3a16b689-cf43-49ab-9422-ad81044e45fb` | `d9f62a1e-8828-4686-979c-65c386619163` | `696a111d7da577d884c5c781778d4baabeaa44fe` / `a39b7480-664a-4d48-919c-29a063109d75` |
| Client Production | `deda110a861dbb46115435090d527bb86e252859` | `a3f33c50-82da-40e5-b6cd-fb6696676b93` | `a669457b-3ca7-407e-b3af-4e973691fc03` | `303fbb03c4f55bb065232f4c7690af380b58d749` / `1bcb85eb-2936-4089-a2c7-208030e91f84` |

| Instance | Railway project | Provider environment | API service | Web service |
| --- | --- | --- | --- | --- |
| Development/Test | `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941` | `d1e67287-4880-47c7-aae5-f98f48141298` | `c1bb2912-88df-49d1-9d47-d8de2338050c` | `424378c4-f2a9-48b1-a95c-620871339aa8` |
| Commercial | `e46cb947-e96d-4fbe-8812-cefb98b64425` | `05f0f479-ad4a-4594-a747-465f008784bb` | `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d` | `a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1` |
| Client Production | `a8c01a79-56d9-4e44-a50b-b9f5d406b381` | `864f7470-3b98-467a-9f60-e0042c87df99` | `c0e77764-8416-4994-8c87-d42384cc60f8` | `e0d6b60a-98f9-443a-a48d-e12c2acf970e` |

For the six services, autodeploy was off and there were zero deployment triggers at the closing verification. The fallback deployments remained available for rollback. Development/Test and Client Production retain Barrels Hub branding. Commercial retains Report & Track. Keep provider targets, data, Storage and custody separate. [Acceptance](UX-V26-MANAGER-AUTHORITY-CLOSEOUT-20261210.md) · [Rollback](RELEASE-ROLLBACK.md#ux-v26-release-fără-migrare) · [Recovery points](BACKUP-RESTORE.md#ux-v26-legacy-v24-recovery-points)

The baselines below record earlier checkpoints.

## UX v25.1 Informări accepted baselines

| Instance | Active Web SHA / deployment | Active API SHA / deployment | Physical acceptance |
| --- | --- | --- | --- |
| Development/Test | `a5bff1d7942f45b6a467ce2a2fb5d2b03a298c7d` · `d1318abc-2e36-48fc-b718-e4e1b7ca1fb5` | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` · `15e06003-db32-42f7-808b-1b69ea5315b7` | 8/8 |
| Commercial | `58a71d5ae941f9e99dde34bf97aadbe145b47d09` · `371b27e7-ca37-4f44-be3b-14b6ae62135e` | `5aa5c87acbb42dfd24f5c31c686e3beb5d3ab9d2` · `410aeb22-8954-4d49-9a5a-97ebed606f3d` | 4/4, fixture limits accepted |
| Client Production | `a0e12758275815e94f435f07719c9c760d3e26ff` · `d1b16085-3c0c-4be0-ad1a-14026bfc2c5f` | `ff9762e5bde3d376f12ddaf4666e99f67e190a56` · `fc6d6749-c755-4d50-bff8-1aa7cf88bc97` | 4/4, rule 14 read-only |

The six active deployments reported SUCCESS independently at close-out. The hotfix left all three LEGACY v24 databases and ledgers 1–24 in place. The earlier UX v25 baselines below record the original release.

| Instance | Active Web image | Active API image |
| --- | --- | --- |
| Development/Test | `sha256:9fd5965e7ccbf88cadfe5320f5b92ff43cc59f90f0808a54c3f1b7b91a840581` | `sha256:a7d396ddae206e39364d26671a020cf73604dc6b88c1479cb67348bb5d167a06` |
| Commercial | `sha256:f1525f65aeb1afc672551d984d14204c040a9fc26065216437e741ac436c0dce` | `sha256:144f20292e4a3d15a6baa5d575bf0b1b9d8447af25b9a8f239211fc6f10191fe` |
| Client Production | `sha256:c2ddd95e4e111fb30f2caaecdb392512c8e93c8bad6eb88cea98a509080e0384` | `sha256:4afa86e3735ce1d80283991d83a19aa42e20016ffbc26dad4fcf16c6b173e559` |

[Hotfix release record](UX-V25.1-INFORMARI-RELEASES-20261208.md) · [UX v25.1 Web rollback](RELEASE-ROLLBACK.md#ux-v251-informări-web-rollback)

## UX v25 accepted baselines

| Instance | API and Web source | API deployment | Web deployment | Physical acceptance |
| --- | --- | --- | --- | --- |
| Development/Test | `083b355464c9dfb6022f87cd3b9f9147c3b65ec4` | `15e06003-db32-42f7-808b-1b69ea5315b7` | `edca7b0c-d146-4569-8fa0-88de7166b3dc` | 32/32, including PERF-01 16/16 |
| Commercial | `5aa5c87acbb42dfd24f5c31c686e3beb5d3ab9d2` | `410aeb22-8954-4d49-9a5a-97ebed606f3d` | `34b9781b-2ccc-4dce-9b67-ac2971500f6b` | 12/12, limitations accepted |
| Client Production | `ff9762e5bde3d376f12ddaf4666e99f67e190a56` | `fc6d6749-c755-4d50-bff8-1aa7cf88bc97` | `492b5d8d-81b0-4bf6-a264-c042997ab718` | 12/12, read-only under rule 14 |

All six deployments were `SUCCESS` in the read-only close-out snapshot. The three isolated databases were verified as LEGACY v24, ledger 1–24, with exactly one v24 entry each. This table records the original UX v25 close-out. See the UX v25.1 table above for the accepted Informări hotfix.

| Instance | Active API image | Active Web image |
| --- | --- | --- |
| Development/Test | `sha256:a7d396ddae206e39364d26671a020cf73604dc6b88c1479cb67348bb5d167a06` | `sha256:b18b8d24371d2acffc5f468d005ccddfdd35440f16350c1ab48b0dd4ae16962e` |
| Commercial | `sha256:144f20292e4a3d15a6baa5d575bf0b1b9d8447af25b9a8f239211fc6f10191fe` | `sha256:b7d992f3ccf8982b019521de679b52fca7e26c4b3d8a52ff18706fb2fe8a21af` |
| Client Production | `sha256:4afa86e3735ce1d80283991d83a19aa42e20016ffbc26dad4fcf16c6b173e559` | `sha256:ee05133e23c62002060ed1cf696ec3f59a49cafdbd27904095e2f48b4f9debb5` |

[Acceptance and release evidence](UX-V25-CLOSEOUT-20261208.md) · [Compatible recovery images](RELEASE-ROLLBACK.md#ux-v25-rollback-on-legacy-v24)

## UX v25 PERF-01 · Development/Test · 8 decembrie 2026

API `2b77d25b-2af7-4535-b73b-91dbd2e70d08` și Web `233581a3-816d-4a9f-9cd3-1562067200fb` sunt SUCCESS pe `6af4dffbedcd82ec99fdcbda2494d8974a21e0aa`. Schema LEGACY v23 și ledger 1–23 au fost reconfirmate. PWA `d006ce07-fef4-4a66-8a48-1fda1499d200`. Acceptare fizică Product Owner 16/16 PASS, Android 8/8 și iPhone 8/8. Proba găzduită Staff pe Web exact rămâne neconfirmată. Deploymenturile Development/Test din secțiunea UX v24 sunt referințele istorice și de revenire. [Review, verificare și rollback](DEVTEST-PERF-01-RELEASE-20261208.md)

## UX v24 accepted baselines

Historical reference for UX v24 on LEGACY v23.

Railway readback on 6 December 2026 confirmed all six active deployments as SUCCESS. The three instances independently retain LEGACY v23, ledger 1–23, from their verified release records.

| Instance | API SHA and deployment at UX v24 | Web SHA and deployment at UX v24 | Evidence |
| --- | --- | --- | --- |
| Development/Test | `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` · `7aef6566-0375-4653-9d29-4bf2aba20307` | `bb54fa3e027689334461573e301315cb9e7aa626` · `639b27a3-68e7-4703-aab0-eab52b998ca0` | [Release record](DEVTEST-UX-V24-RELEASE.md) |
| Commercial | `785d3c958e4508307bda2c51384b5c5c7fee1361` · `a15679d2-c4a3-4fca-baf6-cd055125ca48` | `d34b25bf6e8a49a85b6e3dda02e07db03b41fa72` · `a4b718ef-38d3-45a1-81ff-4da9e76c3a29` | [Release record](COMMERCIAL-UX-V24-RELEASE.md) |
| Client Production | `13c524828814c96efcdf08d3a1524c6ccb2b9e6b` · `a6419a97-382d-43da-a4ce-a1b6629eb39b` | `2044e92bda39110290e698e739ba7456a09f2ed9` · `7076b7bb-9055-41fa-9ac9-81f5c3db5ac9` | [Release record](CLIENT-UX-V24-RELEASE.md) |

| Instance | UX v24 Web image | PWA marker | Physical acceptance |
| --- | --- | --- | ---: |
| Development/Test | `sha256:87391e46fb1b1fb1660dfbeed23e04f6266596627070640871fd14da9abbaad6` | `0551fa26-8374-4a79-a40b-23d88ce93c68` | 44/44 PASS |
| Commercial | `sha256:b0b8c32c3097fcf5bbf5fda2e855e5c53250df09d481ea9459b035857178c986` | `9b6e3e64-6eca-4849-b3dd-0b4e53637a04` | 16/16 PASS |
| Client Production | `sha256:80d60312f748ed9592d7321011fbbdd172688914683c1df207a3e1c1109728cb` | `82433218-8979-4d01-b598-a29fd2ab9674` | 20/20 PASS |

The Commercial API deployment above is the exact Railway readback. The physical totals belong to UX v24. The Release B v23 table below records its prior Web deployments and acceptance. [Acceptance](PROJECT-CURRENT-STATE.md#ux-v24-across-all-three-instances) · [Rollback images and snapshots](RELEASE-ROLLBACK.md#ux-v24-web-rollback)

The [official backup locations](BACKUP-RESTORE.md#official-backup-locations) map each instance to its private Drive destination and verified Windows directory.

## Release B v23 final baseline

All three independently deployed instances run LEGACY v23, ledger 1–23, and have Product Owner acceptance.

| Instance | API SHA and deployment | Web SHA and deployment | Brand and physical acceptance |
| --- | --- | --- | --- |
| Development/Test | `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` · `fbe6244f-9cad-4f43-b777-bb4d0cefab35` | `6ae21fb154db5c7036dc28fcc461cc0152683ed1` · `69cfe0fc-6cb2-4feb-880c-8cb1ef46c429` | Barrel Hub · 60/60 PASS |
| Commercial | `785d3c958e4508307bda2c51384b5c5c7fee1361` · `a15679d2-c4a3-4fca-baf6-cd055125ca48` | `785d3c958e4508307bda2c51384b5c5c7fee1361` · `6797c470-32a8-4dc7-8b9e-86cb49e78a7b` | Report & Track · 36/36 PASS |
| Client Production | `13c524828814c96efcdf08d3a1524c6ccb2b9e6b` · `a6419a97-382d-43da-a4ce-a1b6629eb39b` | `13c524828814c96efcdf08d3a1524c6ccb2b9e6b` · `e210f16f-1382-49b2-8c06-2a5d342fdf12` | Barrels Hub · 22/22 PASS |

The release evidence records normal schema verify, TLS `verify-full`, native API drain of 60 seconds with zero overlap, private Storage, photos and Push delivery. Confirm the effective deployment snapshot during future promotion or rollback. [Technical evidence and acceptance](PROJECT-CURRENT-STATE.md#release-b-v23-across-all-three-instances)

## Client Production Release B v23 on 1 December 2026

The [Client Production Web](https://hub.foodstation.ro/) and API serve `13c524828814c96efcdf08d3a1524c6ccb2b9e6b` on LEGACY v23, ledger 1–23. API deployment `a6419a97-382d-43da-a4ce-a1b6629eb39b` and Web deployment `e210f16f-1382-49b2-8c06-2a5d342fdf12` are SUCCESS. The Barrels Hub PWA build is `5e6eaeb7-d6ab-42b5-9a18-1094f5bacb17`. TLS `verify-full`, photos, Push delivery and private Storage were verified. Physical acceptance passed 22/22. [Release record and image digests](CLIENT-RELEASE-B-v23.md)

## Release B in Development/Test

On 1 December 2026 the compact chat Web reached `6ae21fb154db5c7036dc28fcc461cc0152683ed1` in Railway deployment `69cfe0fc-6cb2-4feb-880c-8cb1ef46c429`, build `6fad3992-f2e1-49e2-8404-b87e0d951283`. API continues to serve the following 30 November deployment on LEGACY v23. [Compact chat checks](PROJECT-CURRENT-STATE.md#compact-mobile-chat-on-1-december-2026)

The Product Owner accepted Compact Mobile Chat on Android 9/9 and iPhone 9/9. Across the original release (14/14 per platform), the PDF and notification patch (7/7 per platform) and Compact Mobile Chat, Development/Test physical acceptance closed at **60/60 PASS**.

On 30 November 2026 the Development/Test API and Web reached `66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023` on LEGACY v23, ledger 1–23. The API deployment is `fbe6244f-9cad-4f43-b777-bb4d0cefab35` and the Web deployment is `e717d22b-646b-4a58-b0d1-06db35d1da35`. Each served one running replica. Web uses the Barrel Hub brand profile. [Verification](PROJECT-CURRENT-STATE.md#release-b-in-developmenttest) · [Rollback](RELEASE-ROLLBACK.md#developmenttest-after-the-v23-commit)

The original v23 installation served `22050325523fdcecf4e295b5493e9734e5027c8e` on API `d83350a3-b12e-4d68-8bc5-fc153efad484` and Web `6e020044-d370-46f4-a208-0a5d6c90ca8c`. The Product Owner confirmed Android 14/14 and iPhone 14/14 on that baseline.

## Release A Web deployments

Installed earlier on 30 November 2026. Each Web candidate retained its instance's baseline and shared the accepted Release A patch. At that time all three databases had LEGACY origin and consecutive ledger entries 1–22.

| Instance | Web branch and SHA | Web deployment | Existing API SHA and deployment |
| --- | --- | --- | --- |
| [Development/Test](https://barrelsweb-production.up.railway.app/) | `codex/mobile-ux-pwa` · `0678bd0990b4d041c753a7933d5aad99eb0081d7` | `1c5242c5-2c62-46f0-8990-262f0879e6e8` | `0930edb6e326443cc4f1fb0e26d32b3dfd4cd329` · `38454ef4-7a72-4fa5-8504-5d18a112c253` |
| [Report & Track Commercial](https://report-track-web-production.up.railway.app/) | `codex/release-a-commercial-web` · `c378f1c325088aebbd4d8bf90d7ba2c95c9ad579` | `9b5d6da3-b79b-45bb-9595-6d8152bce55e` | `e0043f14c74fee52c0c69ddc0ec856c1b4447601` · `f4c41e32-d8b8-4627-9351-c9d0b3f2e411` |
| [Client Production](https://hub.foodstation.ro/) | `codex/release-a-client-web` · `28688753ca37753cec33ba544311db09867b3d61` | `8cbe0415-b7fa-44b5-99c5-3c1b67453b27` | `c124459427a4f4f148cac948caa062fd93e7811c` · `ae4f0f8c-8e50-4f87-a71c-430840427aa8` |

[Release A verification](PROJECT-CURRENT-STATE.md#release-a-mobile-ux-and-pwa) · [Image recovery](RELEASE-ROLLBACK.md#release-a-web-rollback)

## Client Production on 30 November 2026

At this checkpoint Client Production served `hub.foodstation.ro` on LEGACY v22, ledger 1–22. API and Web used `c124459427a4f4f148cac948caa062fd93e7811c`. The API ran in normal/verify mode with TLS `verify-full`, drain 60 s and overlap 0 s. Both photo features, Push and delivery were enabled. The PWA identified itself as `Barrels Hub`. Each service had one running replica at verification.

| Service | Railway deployment | Image digest |
| --- | --- | --- |
| API | `ae4f0f8c-8e50-4f87-a71c-430840427aa8` | `sha256:af3fa551ef5774c927ed084936ee5bf9aab6a73229366d12f79d300a4f38f085` |
| Web | `5b516b59-01cb-48a8-9130-822600035d08` | `sha256:9cd55751f47a39308ffce92fcabd7b45171bdb737e9ba72310879cc7bc1a74cd` |

### Earlier v21 recovery, 00:40

At 00:40 Bucharest time, API and Web again served `dc4be4ae60378a02df18c39b08c6df72701ac74f`. The transition API deployment was `a43caa5a-6baa-4beb-a2b3-a677b5f9d634` and the Web deployment was `d0a2f2ff-dff6-4f5c-ac43-f92105a30dab`. The API used normal/verify, TLS `verify-full`, native drain 60 s and overlap 0 s. Push was on. Direct and same-origin readiness both returned HTTP 200. The independent database reconciliation found ledger entries 1–21 and verified the end of the guarded transaction. [Release record](PROJECT-CURRENT-STATE.md#client-production-release-attempt-on-30-november-2026)

## Commercial maintenance policy on 1 December 2026

The Product Owner confirmed that Report & Track Commercial has no active customers or users and is currently unused. While that condition holds, an authorized Commercial release can take the necessary technical downtime without a formal maintenance window, user notice, maintenance page, or additional downtime approval. Reconfirm the condition for future releases.

The deployment still requires native API drain, continuous writer exclusion, expiration of outstanding signed uploads when applicable, a consistent PostgreSQL and private Storage checkpoint, independent Google Drive download, verified isolated restoration, controlled migration, rollback readiness and post-deployment checks. This policy applies only to Report & Track Commercial.

## Commercial Release B v23 on 1 December 2026

The [Report & Track Commercial Web](https://report-track-web-production.up.railway.app/) and its API serve `785d3c958e4508307bda2c51384b5c5c7fee1361` on LEGACY v23, ledger 1–23. API deployment `a15679d2-c4a3-4fca-baf6-cd055125ca48` and Web deployment `6797c470-32a8-4dc7-8b9e-86cb49e78a7b` are SUCCESS. The PWA build is `e3d99894-ec79-4636-b635-e97a81d1e803`. TLS `verify-full`, Push, photographs and private Storage were verified. qpdf 12.3.2-r0 supports the PDF validator. Native drain remains 60 seconds with zero overlap. The Product Owner confirmed **36/36 PASS** on Android and iPhone. **Accepted and closed.** [Physical acceptance and recovery](COMMERCIAL-RELEASE-B-v23.md)

## Commercial v22 installation on 29 November 2026

Commercial API runs the signed-photo-URL cache fix at `e0043f14c74fee52c0c69ddc0ec856c1b4447601`. Web runs `6e1999e24e91611fb7051b8e064646bc13bc393a`. PostgreSQL runs LEGACY v22 with consecutive ledger entries 1–22. The API uses normal/verify and TLS `verify-full`. Both photo flags, Push and Push delivery are on.

The Commercial project `iejwixsxkesqyfrwscdr` uses the private `barrels-hub-attachments` bucket with a 10 MiB object limit. The dedicated S3 credential is held by `report-track-api`. The Product Owner accepted project-wide S3 access and the provider’s standard CORS. Hosted functional tests passed. The independent checkpoint restored 64 PostgreSQL datasets and all five private objects. [Photo activation and recovery](TASK-CONVERSATION-PHOTOS-V22.md#recuperarea-independentă-a-fotografiilor-commercial)

Railway accepted the explicit Commercial API SHA on 29 November. Readiness returned HTTP 200 with `photos-v22` both directly and through Web after the old API was removed. The outgoing API reported a complete drain with zero pending and unresolved operations. The following table gives the active deployments.

| Service | Railway deployment | Image digest |
|---|---|---|
| API | `f4c41e32-d8b8-4627-9351-c9d0b3f2e411` | `sha256:dbbff7407911443c7a4d7cd3760dec7f3ebcdab6b1e8808cc98669394ef58641` |
| Web | `93cba257-d319-4a2d-b8cf-1697163da3a5` | `sha256:ca47a4c9b20f29721bdb24c3f9fd9228eafd6e465eea5abb9d9d4d9833066476` |

At the earlier v22 schema installation, the Commercial manifest, page build and service worker agreed on PWA build `62994489-1955-4d10-8130-a3560e76d589`. That installation took 802.599 seconds from outgoing SIGTERM to observed normal readiness on both routes. [Recovery and migration record](COMMERCIAL-V22-CLOSEOUT.md#single-executor-installation)

## Commercial v21 service recovery on 29 November 2026

Railway rolled back the Commercial API to the normal deployment `df5f98fe-6acf-4e12-b4ff-1c2611cfc62d`. The replacement `1dcd521d-04a1-441e-b7ff-2042705394fe` runs `f66bd2f7153c7bf8a10af218435c17aca49dd99d`. Railway recorded the rollback at 14:23:59.593 UTC, SUCCESS at 14:24:10.573 and removal of the maintenance deployment `4b1436d1-9e00-4a03-8b0e-e22a94fd9f93` at 14:26:27.570. The Web deployment `0028ee49-1891-4a1a-8471-a2e524b64ed9` served the same v21 release. [API deployment](https://railway.com/project/e46cb947-e96d-4fbe-8812-cefb98b64425/service/bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d?environmentId=05f0f479-ad4a-4594-a747-465f008784bb&id=1dcd521d-04a1-441e-b7ff-2042705394fe)

Read-only SQL on `iejwixsxkesqyfrwscdr` confirmed LEGACY origin, the complete ledger 1–21 and row-level security on `public.task_conversation_messages`. The API verified v21 at startup. Its deployed configuration showed `normal/verify`, a 60-second drain and zero overlap. The service used TLS `verify-full`, with `WEB_PUSH_ENABLED=true`, `WEB_PUSH_DELIVERY_ENABLED=true` and `ATTACHMENTS_ENABLED=false`. The API and Web proxy both returned HTTP 200 and `ready` on `/api/v1/health/ready`.

## Development/Test API on 29 November 2026

Railway deployment `38454ef4-7a72-4fa5-8504-5d18a112c253` runs API `0930edb6e326443cc4f1fb0e26d32b3dfd4cd329` with TLS `verify-full` and the approved public Supabase CA. The previous v22 API `8267ea4d7d505472776fb83e1d50564a22656ed8` can be redeployed by explicit commit SHA with the corrected service startup settings. Web/PWA continues to run the build in the 26 November record. Readiness returned HTTP 200. The five authenticated photo-ticket routes returned `private, no-store`. Anonymous requests received 401 on all five. [Hosted validation](TASK-CONVERSATION-PHOTOS-V22.md#validarea-găzduită-și-recuperarea-commercial)

## Development/Test v22 on 26 November 2026

Railway project `talented-wisdom`, environment `d1e67287-4880-47c7-aae5-f98f48141298`, Supabase `ogjorcenpvkrknjvarve`. The project and service bindings appear in the table below. Both services have status SUCCESS. The database has LEGACY origin, consecutive ledger 1–22 and 24 application tables.

| Component | Git SHA | Active Railway deployment | Image digest |
| --- | --- | --- | --- |
| API | `8267ea4d7d505472776fb83e1d50564a22656ed8` | `7d4a0baa-5905-4138-9aa5-0a16f8848774` | `sha256:241dc61f0351de1085c954c35616a9cea3b0b9c13ffa3f8f60b36868639754fc` |
| Web/PWA | `e854184dc0ff35b646d9709d5935d4961cd4e00b` | `e6d12d42-2093-40ea-8f5a-3581d0815f2b` | `sha256:6f6336d929075bf6cb1155d40fdc7fcea2db6ea96369e3c9769be47389e9c90d` |

The final Web patch added automatic PWA updates, which accounts for the different SHAs. API runs in `normal/verify` with native draining 60 seconds and overlap zero. The environment had zero staged changes at close-out. The native-drain test established the transition through maintenance before the next normal writer started. [Railway evidence](RAILWAY-NATIVE-API-DRAIN.md)

On 26 November, Client Production and Commercial retained their respective v21 baselines. Each future promotion requires a fresh check of the target's API drain settings. The [29 November recovery](#commercial-v21-service-recovery-on-29-november-2026) records the subsequent Commercial configuration.

## Accepted v21 installations on 20 November 2026

Railway reported SUCCESS and one running replica for each deployment below. Each database reported PostgreSQL 17.6, the LEGACY migration ledger 1–21, and row-level security on all 24 application tables.

| Instance | Supabase project | Web commit / Railway deployment | API commit / Railway deployment | Effective features |
| --- | --- | --- | --- | --- |
| Development/Test | `ogjorcenpvkrknjvarve` | `858044309e0e24cac6034f5ceb71505ea3a49bd6` / `99dcba1f-cf9a-4d92-968b-bd4726a4812d` | `79c01fb178a66479c2ca0e54821401a21ba9aefc` / `0e619ebe-74f3-440f-9690-c88f0493498f` | Task conversation, photographs and Push delivery enabled |
| Client Production | `hvpvodjhmmqklrgshwsw` | `dc4be4ae60378a02df18c39b08c6df72701ac74f` / `d0a2f2ff-dff6-4f5c-ac43-f92105a30dab` | `dc4be4ae60378a02df18c39b08c6df72701ac74f` / `e11ce90a-67a1-4f23-8e94-194b66401bc8` | Client branding, Task conversation, photographs and Push delivery enabled |
| Commercial | `iejwixsxkesqyfrwscdr` | `f66bd2f7153c7bf8a10af218435c17aca49dd99d` / `0028ee49-1891-4a1a-8471-a2e524b64ed9` | `f66bd2f7153c7bf8a10af218435c17aca49dd99d` / `df5f98fe-6acf-4e12-b4ff-1c2611cfc62d` | Report & Track branding, Task conversation and Push delivery enabled, photos and demo disabled, PostgreSQL TLS `verify-full` |

Commercial uses the active project above in the Report & Track Supabase organization. The second project in that organization is the clean reference. The Client and Development/Test projects share a different organization's egress allowance. [Acceptance](PROJECT-CURRENT-STATE.md#accepted-task-workflows-on-20-november-2026) · [Recovery](RELEASE-ROLLBACK.md#v21-recovery-points-and-code-rollback)

## Update Manager distribution scope - 2026-11-14

Use Update Manager first only for supported, eligible updates under the [standard distribution workflow](RELEASE-ROLLBACK.md#update-manager-standard-distribution-workflow). Development/Test is the normal first validation instance. Its real Web operation and the exact Client iPhone Web operation have VERIFIED_SUCCESS records; these do not establish general eligibility. See [dated evidence and limits](PROJECT-CURRENT-STATE.md#recorded-operation-evidence).

## Distinct target bindings

The following nonsecret bindings are retained from the approved source documentation. They identify separate instances, not permission to read or mutate them. Verify current provider identity, source, environment and affected service before any separately authorized live operation; an environment name alone is insufficient.

| Instance | Project ID | Environment ID | API service ID | Web service ID |
| --- | --- | --- | --- | --- |
| Development/Test | `a7e9f609-19e0-43c6-bb00-0f2b0f3e6941` | `d1e67287-4880-47c7-aae5-f98f48141298` | `c1bb2912-88df-49d1-9d47-d8de2338050c` | `424378c4-f2a9-48b1-a95c-620871339aa8` |
| Client Production | `a8c01a79-56d9-4e44-a50b-b9f5d406b381` | `864f7470-3b98-467a-9f60-e0042c87df99` | `c0e77764-8416-4994-8c87-d42384cc60f8` | `e0d6b60a-98f9-443a-a48d-e12c2acf970e` |
| Commercial | `e46cb947-e96d-4fbe-8812-cefb98b64425` | `05f0f479-ad4a-4594-a747-465f008784bb` | `bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d` | `a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1` |

These instances retain separate deployments, databases, Storage, credentials and domains. Sharing source code does not authorize sharing data or release authority. Keep existing branding and security settings.

## Eligibility and protection

- **Development/Test:** validate the exact candidate, current configuration and applicable compatibility/recovery evidence; a prior success or unrelated CI result does not waive the gates.
- **Client Production** contains real employee data and private photographs. The independent v21 archive from 00:32 on 30 November restored 65 PostgreSQL datasets and all 33 private objects. New releases require a checkpoint at their own protected cutoff. [Client release record](PROJECT-CURRENT-STATE.md#client-production-release-attempt-on-30-november-2026)
- **Commercial:** the 14 November iPhone Web operation has a recorded VERIFIED_SUCCESS and separate physical iPhone PASS under its own Web rollback exception. See the v21 recovery record above for subsequent database restore evidence. Future changes require their own compatibility, recovery and approval checks.

## Commercial iPhone operation - recorded result, 2026-11-14

For the unchanged Commercial bindings above, Web deployment `f72bc053-5d42-47b0-8aeb-bfb9dd6dc6dd` is recorded SUCCESS at `1b91a58c6ec763222b8a13518cacca103efb5445`; API remains `e24a1e8c81245eeaf079917c59baa5cb4422b29b`. Operation `0c4abf54-72c2-42f3-9443-767e4a722203` reached VERIFIED_SUCCESS with one dispatch and one reconciliation event. The [canonical result](COMMERCIAL-IPHONE-WEB-PREPARATION.md#final-reconciliation-and-iphone-acceptance--2026-11-14) distinguishes journal evidence from operator-confirmed deployment/API status and physical acceptance. This dated Web-only record advances no schema, Storage, full-restore or other-instance status.

Current deployment SHAs must come from fresh target evidence. The dated Web/API identities in [current state](PROJECT-CURRENT-STATE.md) are historical operation records and must not be substituted for that check.
