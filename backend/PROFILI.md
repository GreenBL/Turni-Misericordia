# Installazione profili
Prima di qualsiasi prova, salva una copia delle Script Properties (in particolare SERVIZI_V1) e del foglio. Non cancellare SERVIZI_V1.
1. Aggiungi Profili.gs al progetto Apps Script.
2. Sostituisci Servizi.gs con questa versione: archivia prima di eliminare.
3. In Code.gs, dentro doPost, subito dopo `const dati = JSON.parse(e.postData.contents);`, aggiungi:
```js
if (String(dati.azione || "").startsWith("profili_")) return risposta_(profAzione_(dati));
```
Non sostituire Code.gs interamente: conserva calendario, push e altre modifiche.
4. Aggiorna il deployment esistente con una nuova versione. I fogli StoricoServizi e SaldiServizi nascono automaticamente.
5. Le statistiche sono riservate a PIN + password Master finché non esiste autenticazione personale. Nessun endpoint pubblico dello storico, nessun push. Non distribuire la password Master ai volontari.
6. Importa solo servizi non già archiviati; saldo iniziale esclusivamente per servizi non dettagliati. I servizi già cancellati non sono recuperabili automaticamente.
