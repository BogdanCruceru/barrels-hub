# Registru tehnic · 17 decembrie 2026

## Web Push · 17 decembrie 2026

[Raportul Push](PUSH-LIFECYCLE-20261217.md) păstrează rezultatele pe profiluri. Aliniați testele de titlu Push și instalare la identitatea Commercial. În DEV, patru scenarii de autentificare presupun modul implicit și eșuează cu reînnoire activă și pe referința precedentă. Cele 62 de probe focalizate au trecut. Rămâne posibilă atingerea limitei de 20 când nu există dovadă de expirare sau invalidare. Monitorizați refuzurile agregat. Nu deduceți expirarea din vechime. Product Owner a confirmat separat acceptarea fizică Push, 12/12 PASS pentru cele trei instanțe. Limitările istorice de testare de mai sus rămân documentate.

[Acceptarea fizică A și B](RELEASE-CLOSEOUT-20261217.md) este completă. Elementele de mai jos își păstrează rezultatul propriu. Nicio modificare de cod sau de infrastructură în etapa documentară.

| Arie | Rezultat păstrat | Dovadă disponibilă și criteriu de închidere |
|---|---|---|
| WebKit | 9 teste neexecutate, lipsește WebKit 2336 | Chrome și verificarea fizică iPhone au acoperire distinctă. Rulați `ios-input-zoom.browser.spec.ts` cu executabilul compatibil. |
| Comparații AI | 2 teste omise, artefacte istorice Windows/Linux indisponibile | Recuperați și validați fixture-urile `BH_BLOCK1_FINAL_UI_DIR` înainte de comparație. |
| Buget AI | 21 de scenarii opționale neexecutate | Rulați separat matricea în mediu izolat cu simulare și verificați contabilizarea. Acceptarea din 17 decembrie nu include generare AI facturabilă. |
| PostgreSQL | Un timeout istoric la sincronizarea ACKNOWLEDGE | Proba separată a confirmat 409 și persistența ADMIN_CLOSED. Revizuiți ordinea blocărilor și sincronizarea testului istoric, apoi reproduceți-l. |
| [Inbox DEV](RELEASE-B-DEVTEST-20261217.md) | 134/135, aserțiune istorică eșuată | Fixture-ul omite confirmarea transmisă deja. Proba distinctă cu trei argumente a trecut 11/11. Aliniați aserțiunea la contract și reluați suita originală. |
| [Push Commercial](RELEASE-A-COMMERCIAL-20261217.md) | 199/200, titlu Barrels Hub impus indiferent de profil | Simularea separată a workerilor a confirmat Report & Track și destinațiile. Testați explicit ambele profiluri în `push-payload.spec.ts:157` și reluați suita. |
| [Recuperare DEV](BACKUP-RESTORE.md) | Copie externă independentă neverificată | Cele 7/7 seturi izolate și metadatele au acoperire limitată. Verificați separat integritatea și restaurarea izolată din copia externă autorizată. Nicio afirmație de recuperare integrală. |
| Verificare Railway | Agentul Cloud DEV indisponibil la B. Commercial este în afara automatizării autorizate. | Controalele directe nu constituie aviz independent. Păstrați această distincție și nu redirecționați agentul DEV. |

[Calificarea locală și limitele originale](https://github.com/BogdanCruceru/barrels-hub/blob/10a0700247cdd8dd4a3bc68cbcbea07a20a47d67/docs/COMMERCIAL-CPLUS-QUALIFICATION.md) descriu și probele complementare. Share Target pe iPhone Safari este N/A, o limită de platformă.
