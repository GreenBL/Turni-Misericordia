// Blocco.gs: blocco dei turni con PIN. File separato dentro lo stesso progetto Apps Script.
// Il PIN non sta mai nel codice né nella pagina: nel progetto si salva solo un'impronta (hash) con un sale.
// Quando i turni sono bloccati la pagina è in sola lettura e il server rifiuta ogni modifica.

const MAX_TENTATIVI_PIN = 5;      // errori consentiti...
const ATTESA_PIN_SECONDI = 600;   // ...poi i tentativi si fermano per 10 minuti

function proprieta_() { return PropertiesService.getScriptProperties(); }
// Compatibility flag: active programme is always read-only to ordinary members.
function turniBloccati_() { return true; }
function bloccoQuando_() { return ""; }

function hashPin_(pin, sale) {
  const byte = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sale + ":" + pin, Utilities.Charset.UTF_8);
  return byte.map(b => ((b < 0 ? b + 256 : b)).toString(16).padStart(2, "0")).join("");
}

// Menu del foglio: Turni > Imposta PIN
function impostaPin() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt("Imposta PIN", "Scegli un PIN di 4-8 cifre. Serve per bloccare e sbloccare i turni dal sito.", ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const pin = r.getResponseText().trim();
  if (!/^\d{4,8}$/.test(pin)) { ui.alert("Il PIN deve avere da 4 a 8 cifre, solo numeri."); return; }
  const sale = Utilities.getUuid();
  proprieta_().setProperty("PIN_SALE", sale);
  proprieta_().setProperty("PIN_HASH", hashPin_(pin, sale));
  CacheService.getScriptCache().remove("pin_falliti");
  ui.alert("PIN impostato. Usalo dal sito per bloccare e sbloccare i turni.");
}

// Controlla il PIN. Dopo troppi errori ferma i tentativi per un po': impedisce di indovinarlo a forza.
function verificaPin_(pin) {
  const hash = proprieta_().getProperty("PIN_HASH");
  const sale = proprieta_().getProperty("PIN_SALE");
  if (!hash || !sale) throw new Error("Il PIN non è stato ancora impostato. Impostalo dal foglio: menu Turni, Imposta PIN.");
  const cache = CacheService.getScriptCache();
  const falliti = Number(cache.get("pin_falliti") || 0);
  if (falliti >= MAX_TENTATIVI_PIN) throw new Error("Troppi tentativi sbagliati. Riprova tra 10 minuti.");
  const testo = String(pin == null ? "" : pin);
  if (/^\d{4,8}$/.test(testo) && hashPin_(testo, sale) === hash) { cache.remove("pin_falliti"); return; }
  cache.put("pin_falliti", String(falliti + 1), ATTESA_PIN_SECONDI);
  const restanti = MAX_TENTATIVI_PIN - falliti - 1;
  throw new Error(restanti > 0 ? "PIN non corretto. Tentativi rimasti: " + restanti + "." : "PIN non corretto. Troppi tentativi: riprova tra 10 minuti.");
}

