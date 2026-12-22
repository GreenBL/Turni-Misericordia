# Registro personale — import da carta (r0362)

Aprire Utilità → Registro personale oppure Profilo → Registro personale con ruolo admin.
Selezionare il volontario, aprire **Importa JSON**, incollare il testo o caricare un file .json, verificare l'anteprima e confermare. I membri, moderatori e ospiti non possono leggere o scrivere il registro; i supervisori possono soltanto firmare la presenza odierna tramite l’azione dedicata, senza consultare o importare l’archivio; la modifica degli orari del turno rimane separata.

Formato: un volontario per file, massimo 366 date distinte. Usare il cognome esatto del roster e date ISO. Non inserire dati inventati quando la carta non è leggibile; lasciare fuori le giornate dubbie e verificarle prima di importarle.

```json
{
  "volontario": "PARISI",
  "giornate": [
    {
      "data": "2026-12-21",
      "tipo": "Servizio",
      "intervalli": [["09:00", "13:00"]],
      "oreFirmate": "04:00",
      "note": ""
    },
    {
      "data": "2026-12-22",
      "tipo": "Riposo",
      "intervalli": [],
      "oreFirmate": null,
      "note": ""
    }
  ]
}
```

Tipi: Servizio, Formazione (almeno un intervallo completo), Riposo, Festivo, Permesso, Malattia (nessun intervallo). Intervalli HH:MM ordinati, non sovrapposti, nello stesso giorno; 24:00 è ammesso come uscita. Ore firmate opzionali in HH:MM, oppure null se non riportate; note opzionali, massimo 300 caratteri. Il totale registrato è la somma esatta degli intervalli, separato dalle ore firmate. Eventuali differenze non modificano automaticamente il saldo ore da recuperare.

L'import non cancella le giornate assenti dal file. Se una giornata esiste con valori diversi, la sostituzione richiede conferma; le revisioni proteggono da modifiche concorrenti. Una giornata identica viene ignorata anche in caso di retry. Per correggere una giornata, aprirla dal riepilogo e modificare il JSON precompilato.

Il foglio RegistroPersonale e i dati già sincronizzati restano invariati fino a un import esplicito. Non vengono lette o eliminate le vecchie bozze locali. Il nuovo registro funziona online; non effettua timbrature automatiche.

## Regolarità

Controllo dal primo giorno del mese precedente (non prima dell’avvio del progetto, 18/09/2026) fino a ieri, nel fuso di Roma. Ogni data deve avere una voce: servizio, formazione, riposo, festivo, permesso o malattia. Servizio e formazione richiedono ore firmate esplicite da 3 a 5 ore incluse; le giornate senza attività non richiedono una firma né il minimo giornaliero, ma le eventuali ore positive entrano nel conteggio. Le settimane vanno da lunedì a domenica e sommano le ore firmate anche tra mesi diversi: limite inclusivo di 25 ore. Oggi e le date future non contribuiscono al controllo. Il totale non sostituisce le firme mancanti con la durata degli intervalli.

Non regolare indica almeno un superamento o un minimo giornaliero non rispettato; Da completare indica date o firme mancanti senza violazioni già rilevate; Regolare indica nessuna anomalia. Il controllo è informativo: non blocca l'import di anomalie reali e non modifica il saldo ore da recuperare.

Lo storico prima del mese precedente resta consultabile senza anomalie o date mancanti generate. Nella settimana iniziale il conteggio parte dal primo giorno incluso nel periodo di controllo; le settimane successive comprendono entrambi i mesi quando necessario.

Il selettore dei volontari mostra 🔴 Irregolare quando almeno un limite viene violato (anche in presenza di incompletezze) oppure 🟠 Incompleto in presenza di giornate/firme mancanti senza violazioni. Le opzioni regolari non hanno icone. Il riepilogo viene restituito dal backend admin insieme al registro e ricalcolato dopo ogni import, senza richieste aggiuntive per i singoli volontari.

Azione rapida + Giornata: selezionare la data, il tipo, gli intervalli effettivi e le ore firmate (facoltative se assenti sulla carta). Toccando un giorno nell'agenda si apre lo stesso modulo per aggiungerlo o correggerlo. Il modulo non presume ore firmate né orari: usa la medesima validazione e la revisione dell'import JSON, con conferma per sostituire una giornata esistente.

## Firma rapida del supervisore desktop

Nel desktop UI4 (larghezza minima 1000 px e puntatore fine), il supervisore dispone dell'azione Firma presenza nella navigazione laterale. Seleziona un volontario e gli orari di entrata/uscita per la data odierna di Roma. Il backend autorizza esclusivamente il ruolo supervisore autenticato, salva il servizio e la durata firmata dichiarata, senza restituire l'archivio. Una firma identica è idempotente; un record non firmato con lo stesso intervallo può essere completato, senza perdere note o tipo. Dati diversi richiedono correzione amministrativa. Il limite desktop è di interfaccia: la dimensione dello schermo non è un attributo di sicurezza verificabile dal server.
