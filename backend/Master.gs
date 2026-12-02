// Password Master: distinta dal PIN. Nessun segreto nel frontend o nelle celle.
// La verifica viene chiamata solo da doPost mentre detiene lo script lock.
const MASTER_MAX_TENTATIVI = 5;
const MASTER_ATTESA_MS = 15 * 60 * 1000;
function masterHash_(password, sale) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    sale + ':' + password, Utilities.Charset.UTF_8)
    .map(b => (b & 255).toString(16).padStart(2, '0')).join('');
}
function masterUguali_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
// Solo dall'editor del foglio (menu Turni); non esposto dal dispatcher web.
function impostaPasswordMaster() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Imposta password Master', 'Usa una password unica e casuale di almeno 16 caratteri (massimo 128). Non usare la password del tuo account Google. Il campo di questo dialogo non è mascherato.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const password = r.getResponseText();
  if (password.length < 16 || password.length > 128 || !password.trim()) {
    ui.alert('Password non valida: da 16 a 128 caratteri.'); return;
  }
  const conferma = ui.prompt('Conferma password Master', 'Ripeti esattamente la password.', ui.ButtonSet.OK_CANCEL);
  if (conferma.getSelectedButton() !== ui.Button.OK || conferma.getResponseText() !== password) {
    ui.alert('Password non modificata: conferma annullata o diversa.'); return;
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const p = proprieta_(), sale = Utilities.getUuid() + Utilities.getUuid();
    p.setProperties({MASTER_SALE: sale, MASTER_HASH: masterHash_(password, sale)});
    p.deleteProperty('MASTER_TENTATIVI');
  } finally { lock.releaseLock(); }
  ui.alert('Password Master impostata. Il PIN ordinario non è stato modificato.');
}
function verificaMaster_(password) {
  const p = proprieta_(), hash = p.getProperty('MASTER_HASH'), sale = p.getProperty('MASTER_SALE');
  if (!hash || !sale) throw new Error('Password Master non configurata. Apri Google Sheets > Turni > Imposta password Master.');
  const now = Date.now();
  let stato = {n: 0, fino: 0};
  try { stato = JSON.parse(p.getProperty('MASTER_TENTATIVI') || '{"n":0,"fino":0}'); } catch (_) {}
  if (stato.fino <= now) stato = {n:0, fino:0};
  if (stato.n >= MASTER_MAX_TENTATIVI) throw new Error('Troppi tentativi Master. Riprova tra 15 minuti.');
  if (typeof password === 'string' && password.length >= 16 && password.length <= 128 && masterUguali_(masterHash_(password, sale), hash)) {
    p.deleteProperty('MASTER_TENTATIVI'); return;
  }
  stato.n++;
  stato.fino = now + MASTER_ATTESA_MS;
  p.setProperty('MASTER_TENTATIVI', JSON.stringify(stato));
  throw new Error(stato.n >= MASTER_MAX_TENTATIVI ? 'Troppi tentativi Master. Riprova tra 15 minuti.' : 'Password Master non corretta. Tentativi rimasti: ' + (MASTER_MAX_TENTATIVI - stato.n) + '.');
}
