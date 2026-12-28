# Radio SCU Marineo

## Attivazione dal browser sul Worker esistente

In Cloudflare apri Workers & Pages → misericordia-push → Settings → Builds → Connect. Collega solo il repository GreenBL/Turni-Misericordia.

- Branch di produzione `main`
- Root directory `integrations/radio`
- Build command vuoto
- Deploy command `npx --yes wrangler@4.177.0 deploy --keep-vars`
- Per evitare deploy a ogni modifica della PWA, limita i percorsi osservati a `integrations/radio/*`. Disabilita le anteprime se non servono.

Mantieni le variabili e i segreti di runtime esistenti PUSH_TOKEN, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT. Nessun valore deve essere inserito nel codice o nelle variabili di build. Il primo deploy configura RadioRoom e il binding RADIO nello stesso Worker e distribuisce il gateway push.js per /send. Dopo il collegamento modifica il codice nel repository, perché un nuovo deploy da Git sostituisce le modifiche fatte dall’editor online.

Controlla https://misericordia-push.bd7wkb7dgy.workers.dev/radio/ready e segui il collaudo sotto.

## Alternativa da terminale, solo prima dell'attivazione

Con Node.js 22.12 o 24 e npm, apri un terminale nella cartella del repository ed esegui

```sh
node integrations/radio/attiva.mjs
```

Wrangler chiede l'accesso Cloudflare nel browser se necessario. Usa l'account di misericordia-push.bd7wkb7dgy.workers.dev con permessi di modifica Workers e Durable Objects. Lo script scarica il Worker, controlla il modulo originale, ne conserva una copia privata nella cartella utente e prova il pacchetto. Dopo il controllo, conferma con **s**. Per la sola verifica aggiungi `--dry-run`. Non pubblicare il backup, che può contenere configurazioni private.

Il Worker continua a gestire /send con il codice che era già sul server. L'estensione aggiunge /radio e /radio/ready, la classe RadioRoom e il binding RADIO nello stesso servizio. Servono lo stesso PUSH_TOKEN di Apps Script e le chiavi VAPID già configurate. Nessuna chiave va copiata nel repository. L'installazione iniziale non va ripetuta su un Worker che ha già una migrazione. Per aggiornamenti usa la cartella radio del backup mantenendo le migrazioni.

## Collaudo

1. Verifica che /radio/ready restituisca `{"radio":1,"background":1,"multiDevice":3}` e che la normale schermata Notifiche funzioni.
2. Entra con due volontari diversi. Abilita il microfono su uno, tieni premuto il tasto centrale, attendi il bip e parla. L'altro deve sentire la voce e vedere il canale occupato. Rilascia e inverti i ruoli.
3. Chiudi la pagina durante una trasmissione. Il canale deve liberarsi. Per provare l'invito serve un altro volontario fuori dal canale con notifiche già attive. L'invito apre la schermata senza attivare il microfono.
4. Per sospendere la Radio mantenendo la migrazione, distribuisci nella cartella radio il solo modulo push come entrypoint predefinito mantenendo l'export RadioRoom, il binding e la cronologia migrazioni. Non eliminare la classe.

5. Con lo stesso profilo su due dispositivi, entra da entrambi. Il profilo compare una volta. Trasmetti dal primo, verifica la ricezione sul secondo e inverti i ruoli. Usa cuffie per evitare il rientro audio. Il canale resta condiviso con gli altri partecipanti.

## Limiti

Fino a tre connessioni radio per nome, connessione di 30 minuti, massimo 45 secondi consecutivi per intervento. Trasmissione solo in primo piano. Una chiamata push collettiva ogni due minuti. Audio PCM mono 16 kHz a blocchi di 80 ms, trasporto WSS fino al Worker e da lì ai destinatari. Il Worker gestisce l'audio in memoria, senza registrazioni e senza cifratura da utente a utente. Evita dati sanitari o identificativi dei pazienti. Per le emergenze usa i canali operativi ufficiali.

Il traffico usa Workers e Durable Objects. Controlla l'utilizzo nel pannello Cloudflare, soprattutto per sessioni prolungate. Le quote Cloudflare Realtime SFU/TURN non si applicano.

## Ascolto in background (beta)

Entra nel canale, attiva Ascolto in background e premi Prova a schermo spento. Blocca il telefono e attendi almeno due minuti prima di sbloccare. Il Worker invia un segnale privato dopo circa 90–120 secondi. Il dispositivo genera un bip locale. Verifica di sentirlo prima dello sblocco, il messaggio sul display da solo conferma soltanto la ricezione del segnale.

La scelta vale per la sessione corrente. Passando in background il microfono si spegne. Il server tollera 180 secondi senza heartbeat invece di 65. Il sistema operativo può sospendere audio o rete, soprattutto durante il silenzio. Chiudendo la schermata Radio si esce dal canale.

## Supervisore desktop (r0381)

Distribuire il Worker aggiornato e verificare che /radio/ready restituisca supervisorRx pari a 1. Aggiornare Auth.gs e Push.gs nella stessa distribuzione Apps Script. Il Worker riconosce il nome riservato supervisor dal ticket firmato e accetta solo listen e ping.

Sotto Avvisi e richieste selezionare Ascolta radio. Provare una trasmissione durante lo screensaver della PWA, poi chiudere gli avvisi e verificare che l’ascolto continui. Ogni nuova connessione richiede un ticket valido. Un secondo clic, la disconnessione dal profilo o il ricaricamento interrompono l’ascolto.

## Radio multicanale r0383

Il controllo /radio/ready espone channels con valore 4. I client precedenti restano sul canale Generale. Un messaggio tune:2:0 seleziona Ambulanza 1, tune:0:1 attiva la scansione in solo ascolto. Gli indici da 0 a 3 corrispondono a Generale, Sede, Ambulanza 1 e Ambulanza 2. Ogni canale accetta un solo trasmettitore. La scansione segue la prima trasmissione attiva fino al rilascio, poi passa alla successiva. I canali sono condivisi fra i profili autorizzati.

La chiamata diretta a un utente collegato produce un segnale locale e indica il canale. Per un destinatario offline si usa la notifica push, se abilitata. Il limite per le chiamate in diretta è di una ogni 30 secondi per connessione. Le notifiche condividono il limite esistente di due minuti. Nessuna chiamata attiva il microfono.

Il registro conserva al massimo 40 interventi nella sessione corrente. Riduci mantiene la ricezione nella PWA e disattiva il microfono. La prova locale usa il microfono per tre secondi a radio disconnessa e cancella i campioni al termine. I profili VHF e DMR sono effetti sonori. Per verificare instradamento e compatibilità eseguire node scripts/check-radio.mjs.
