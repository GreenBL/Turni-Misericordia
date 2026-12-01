# Attivazione serial key — build 1.75
## Installazione (un solo nuovo deployment, stesso URL)
Il frontend conserva la compatibilità con il backend precedente fino alla pubblicazione del protocollo auth. Questo NON protegge il vecchio endpoint. Dopo che un dispositivo ha rilevato il protocollo, non accetta un downgrade. Non pubblicare deployment separati che lascino attiva la vecchia API pubblica.
1. Fai una copia del progetto Apps Script, del foglio e delle Script Properties (non condividere segreti). Verifica che Servizi.gs e Profili.gs della build 1.72 siano già presenti.
2. Crea Auth.gs e il file **HTML** Licenze (senza aggiungere .html due volte). Sostituisci Push.gs con la versione qui inclusa. Il vecchio registro push viene ignorato; gli utenti dovranno riattivare le notifiche. Non cancellare SERVIZI_V1, PUSH_TOKEN, PIN o Master.
3. In Code.gs rinomina l'attuale `function doGet(e)` in `function authDatiGet_(e)`. Non cancellare il suo corpo (incluse calendario e stampa). Il nuovo doGet pubblico è in Auth.gs.
4. In Code.gs modifica risposta_ in modo che tutte le risposte includano authProtocol:
```js
function risposta_(obj) {
  return ContentService.createTextOutput(JSON.stringify(Object.assign({}, obj, {authProtocol:1}))).setMimeType(ContentService.MimeType.JSON);
}
```
5. Dentro doPost, subito dopo `const dati = JSON.parse(e.postData.contents);`, **prima di qualsiasi altro handler**, inserisci:
```js
const auth = authGate_(dati);
if (auth.reply) return risposta_(auth.reply);
if (auth.guestRead) {
  lock.releaseLock(); preso = false;
  const out = JSON.parse(authDatiGet_({parameter:{}}).getContent());
  return risposta_(authGuestState_(out));
}
if (auth.read) {
  lock.releaseLock(); preso = false;
  const out = JSON.parse(authDatiGet_({parameter:auth.read}).getContent());
  if (out.ok) out.authNome = auth.actor;
  return risposta_(out);
}
```
Mantieni i rami calendario e profili precedentemente aggiunti. Se non c'è ancora il ramo profili aggiungi dopo questo blocco:
```js
if (String(dati.azione || "").startsWith("profili_")) return risposta_(profAzione_(dati));
```
6. Nel menu onOpen() di Code.gs aggiungi, prima di .addToUi():
```js
.addItem("Licenze dispositivi", "authApriLicenze")
```
7. Salva. Ricarica Google Sheets, apri Turni > Licenze dispositivi, genera la tua prima chiave (anche prima del nuovo deployment). Distribuisci poi una chiave per ciascun volontario/dispositivo. Per gli ospiti seleziona Ospite · sola lettura.
8. Gestisci deployment: modifica il deployment esistente, Nuova versione, salva, esegui come proprietario, accesso chiunque. Archivia ogni altro vecchio deployment pubblico che raggiunge gli stessi dati. Non cambiare URL_SCRIPT se l'URL è invariato.
9. Apri la PWA aggiornata. Controlla che l'URL /exec in un browser senza sessione restituisca soltanto {"ok":true,"authReady":true,"authProtocol":1}, e che POST senza token non restituisca dati.
## Sicurezza e comportamento
- Chiavi generate dal browser con Web Crypto, 120 bit; monouso 24h. Sessione 256 bit; hash SHA-256 lato server, inattività 30 giorni (aggiornata al massimo ogni ora). Tre dispositivi per volontario incluse chiavi pendenti. Revoca individuale. Nessun token in query string.
- Dopo il cutover anche gli ospiti devono attivarsi con una chiave monouso. Le licenze ospite non sono associate a un volontario; consentono solo turni, servizi programmati e prospetto locale. Nessun avviso, calendario, storico, classifica, push, PDF server o area riservata. Limite tecnico di 30 licenze ospite attive o pendenti complessive, revocabili singolarmente. I vecchi profili locali non costituiscono autenticazione. Il logout revoca la sessione e richiede una nuova chiave.
- Se hai già installato la versione 1.74, sostituisci Auth.gs e Licenze.html, aggiorna il blocco authGate_ in Code.gs come sopra e pubblica una nuova versione del deployment.
- I PIN/Master restano obbligatori per le operazioni amministrative che li richiedevano. Solo l'autore può modificare/eliminare avvisi e richieste personali; i vecchi avvisi senza cognome riconoscibile vanno corretti dal foglio.
- Le statistiche dettagliate dei servizi sono visibili ai soli membri autenticati; non sono attestazioni di presenza. Non inserire dati di pazienti. Condivisione autorizzata dall'ente.
- Nessuna autenticazione è reale se un vecchio deployment continua a esporre i dati. Le chiavi non sono vincolate fisicamente all'hardware; il token è un bearer credential conservato nel browser. La revoca non annulla richieste già in corso o notifiche già consegnate.
