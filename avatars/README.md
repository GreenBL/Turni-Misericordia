# Avatar personalizzati

## Aggiungere un avatar

1. Carica un file PNG nella cartella `avatars/`, ad esempio `phoenix.png`.
2. Modifica `catalog.json`: aggiungi una voce all'array `avatars`, separandola dalle altre con una virgola.
   ```json
   {
     "id": "phoenix",
     "name": "Fenice",
     "level": 15,
     "file": "phoenix.png"
   }
   ```
3. Pubblica entrambi i file nello stesso commit su `main`.

Consigliati 256×256 px, soggetto centrato, PNG trasparente se necessario.
L'ID deve essere unico, 1–48 caratteri minuscoli, cifre, trattini o underscore.
Non usare `initial`, `__proto__`, `constructor`, `prototype`.
Il nome visualizzato può avere fino a 60 caratteri; il livello è un intero 1–100.
Il nome del PNG deve corrispondere esattamente al file, senza spazi o sottocartelle.

## Automazione

Il workflow **Apps Script deployment** si attiva anche sulle modifiche a questa cartella.
Prima del deployment esegue `python3 .github/scripts/sync-avatars.py`:
valida il catalogo e i PNG e genera l'allowlist del backend in una copia di lavoro temporanea.
Non modificare manualmente `AVATAR_LEVELS_`, né `sw.js`, né il numero di build per aggiungere avatar.
L'audit riproduce la stessa generazione prima del confronto con Apps Script.

GitHub Pages pubblica il catalogo e le immagini. Il Service Worker legge il catalogo dinamicamente
e mette in cache i PNG mancanti in background. L'app rilegge periodicamente il catalogo
quando ritorna in primo piano o si apre Aspetto. Dopo il completamento di entrambi i deployment,
chiudi e riapri la PWA (oppure attendi un minuto e riapri Aspetto).
Non serve reinstallare.

I due deployment sono indipendenti: attendi che siano entrambi verdi nella sezione Actions.
Se il catalogo è errato, il workflow blocca il deployment Apps Script e indica l'errore nel log;
la pubblicazione Pages, gestita separatamente da GitHub, non è bloccata dal controllo backend.
Mantieni gli ID già assegnati stabili; rimuovere un ID dal catalogo disabilita quell'avatar.
