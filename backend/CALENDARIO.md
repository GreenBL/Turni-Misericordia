# Attivazione Calendario

Nel progetto Apps Script esistente creare `Calendario.gs` e incollare il modulo. Non sostituire Code.gs con una versione vecchia.

In `doGet`, subito dopo `const p = (e && e.parameter) || {};`, aggiungere:

```js
if (p.azione === "calendario_lista") return risposta_(calendarioLista_(p));
```

In `doPost`, subito dopo `const dati = JSON.parse(e.postData.contents);` e dentro il lock esistente, prima di ogni instradamento agli avvisi o alle push, aggiungere:

```js
if (String(dati.azione || "").startsWith("calendario_")) return risposta_(calendarioAzione_(dati));
```

La scrittura rispetta la manutenzione; la lettura rimane disponibile. Il foglio Calendario viene creato al primo salvataggio. Ridistribuire la web app esistente mantenendo lo stesso URL. Nessuna modifica a Push.gs e nessuna chiamata al gateway push. L'identificazione per cognome non è autenticazione: l'autore è verificato rispetto alla lista, ma può essere impersonato.

Test: GET lista mese con volontario valido, creazione senza PIN, modifica/eliminazione autore, controllo che nessun push venga inviato. Il frontend rifiuta risposte che non contengono il payload calendario previsto.
