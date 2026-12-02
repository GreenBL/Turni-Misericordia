# Turni 2.0 — Installazione backend

## Moduli

Sostituire in Apps Script i sorgenti esistenti (il file `Code.gs` corrisponde al file `codice.gs` del progetto):

- Code.gs
- Blocco.gs
- Control.gs
- Richieste.gs
- Auth.gs
- Stampa.gs

Aggiungere **Settimane.gs**. Non creare un secondo file Code.gs se esiste già codice.gs. Gli altri moduli, incluso Push.gs, restano invariati. Nessun segreto va nel repository.

## Prima della distribuzione

1. Creare una copia di sicurezza del Google Sheet e annotare le proprietà di configurazione. Il rollover sostituisce definitivamente il contenuto della scheda Turni, quindi verificare le date prima di attivarlo.
2. Copiare tutti i sorgenti modificati nel progetto e salvare. Non distribuire una combinazione parziale dei moduli.
3. Dall'editor eseguire `verificaMigrazioneSettimane`: la funzione è in sola lettura. Controllare che settimanaSalvata e settimanaReale coincidano (lunedì della settimana corrente). Se differiscono e ci sono turni attivi da conservare, non eseguire il rollover finché la data non è verificata. Se la scheda Prenotazioni esiste già e contiene dati senza una settimana associata, la migrazione si ferma.
4. Eseguire `aggiornaFormuleStampaInSedeV2` per adattare le formule note FILTER(...;Turni!...="X") di Stampa e Stampa in Sede. La funzione modifica esclusivamente le formule riconosciute, non il layout. Con `diagnosticaStampaInSedeV2` si possono controllare anche formule differenti e date. Verificare la stampa prima di utilizzarla operativamente.
5. Eseguire `inizializzaSettimane` una volta per inizializzare Prenotazioni e le proprietà di settimana, dopo aver verificato il punto 3. Non creare la scheda a mano.
6. Facoltativo ma consigliato: eseguire `installaRolloverSettimane` una volta dall'editor per creare un trigger giornaliero nella prima mezz'ora dopo mezzanotte. Apps Script non garantisce esecuzione esatta alle 00:00; tutte le letture/scritture del programma controllano comunque la data Europe/Rome prima di utilizzare i turni. Se il manifest contiene scope espliciti, può servire lo scope https://www.googleapis.com/auth/script.scriptapp oltre agli scope esistenti.
7. Gestisci deployment → modifica il deployment web esistente → nuova versione → distribuisci, conservando lo stesso URL e le autorizzazioni già configurate. Non lasciare accessibili vecchie distribuzioni che consentono scritture sullo stesso foglio.
8. Aggiornare la PWA alla build 2.0.20261202.r0200. Il frontend riconosce il nuovo backend dal campo versione (settimane-2); finché è installato il backend precedente, conserva l'interfaccia legacy e non finge di aprire le nuove prenotazioni.

## Regole

- Turni è il programma attivo; Prenotazioni è la settimana successiva. Apertura venerdì alle 00:00 (Europe/Rome) oppure apertura anticipata da Area riservata con PIN già acquisito. Lunedì il nuovo programma viene promosso senza archiviare quello precedente; le richieste della vecchia settimana sono cancellate. Se mancano prenotazioni, il nuovo programma è vuoto.
- Il rollover usa uno script lock e un journal delle fasi copy/cleanup; la scheda sorgente viene svuotata solo dopo il completamento della copia. Se un'esecuzione si interrompe, la successiva riprende la fase interrotta. Non modificare manualmente i fogli durante un rollover in corso.
- La X resta la prenotazione standard, senza durata presunta. Le celle con un intervallo HH:mm–HH:mm indicano orari personalizzati; validazione a scatti di 15 minuti, fine successiva all'inizio, niente sovrapposizione di due intervalli espliciti dello stesso volontario nello stesso giorno. La capienza resta per fascia M/P, non per ora. Non si sommano le ore standard prenotate alle ore effettivamente svolte.
- La settimana corrente è consultabile, con richieste di variazione e interventi amministrativi. Il Master Override può operare su entrambe le settimane. Gli snapshot amministrativi sono mantenuti come funzione separata (nessuno snapshot automatico al rollover); i ripristini v2 sono limitati alle due settimane correnti. Gli snapshot preesistenti non vengono cancellati.
- Un ospite vede solo il programma attivo; il server usa l'identità autenticata per le prenotazioni. Un salvataggio contiene settimana e baseline, quindi non può sovrascrivere una settimana scaduta o una prenotazione modificata su un altro dispositivo.
- Se le push sono configurate, l'apertura genera un tentativo di notifica per settimana (deduplicato). Nessun cambiamento a Push.gs o al gateway.
- Gli scambi preservano gli orari dei turni non toccati; i due nuovi slot dello scambio tornano standard, perché l'orario personalizzato apparteneva alla fascia precedente.

## Collaudo consigliato

- Aprire anticipatamente, prenotare un turno standard e uno personalizzato, controllare che Turni non cambi; verificare da un altro dispositivo e dal profilo.
- Controllare capienza, rimozione, reset orario standard e richieste della settimana corrente.
- Verificare un PDF con un orario personalizzato; controllare eventuali formule personalizzate non riconosciute.
- Non simulare il cambio data alterando SETTIMANA_ATTIVA sul foglio di produzione: eseguire prove di rollover su una copia del progetto e dei fogli.
- Validazioni eseguite nello sviluppo: sintassi di tutti i moduli GS e JavaScript; simulazioni di apertura, capienza, autenticazione, salvataggi, transizione settimanale e ripresa dopo interruzioni. Verifica su Apps Script reale e Safari/iOS da effettuare dopo la distribuzione.
