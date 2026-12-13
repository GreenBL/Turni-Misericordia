// Servizi.gs — archivio separato dai turni.
const SERVIZI_KEY_ = "SERVIZI_V1";
function serviziOggi_() {
  return Utilities.formatDate(new Date(), "Europe/Rome", "yyyy-MM-dd");
}
function serviziLeggiSottoLock_() {
  const p = proprieta_();
  const raw = p.getProperty(SERVIZI_KEY_);
  const all = raw ? JSON.parse(raw) : [];
  if (!Array.isArray(all)) throw new Error("Archivio servizi non valido.");
  const oggi = serviziOggi_();
  const attivi = all.filter(s => s.data >= oggi);
  if (attivi.length !== all.length) {
    profArchivia_(all.filter(s => s.data < oggi));
    SpreadsheetApp.flush();
    p.setProperty(SERVIZI_KEY_, JSON.stringify(attivi));
  }
  return attivi;
}
// Chiamare da doGet, fuori da eventuali lock già acquisiti.
function serviziStato_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return serviziLeggiSottoLock_(); }
  finally { lock.releaseLock(); }
}
// Chiamare da doPost, che detiene già il lock.
function serviziAzione_(dati) {
  authRequireRole_(dati,['admin','moderator']);
  const settimana = validaSettimana_(dati.settimana);
  const attiva = settimanaAttiva_();
  if (settimana !== attiva && settimana !== settimanaDopo_(attiva)) throw new Error("Seleziona la settimana corrente o la prossima.");
  const data = String(dati.data || "");
  const d = new Date(data + "T12:00:00Z");
  const fine = new Date(settimana + "T12:00:00Z");
  fine.setUTCDate(fine.getUTCDate() + 6);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== data || data < settimana || data > fine.toISOString().slice(0,10) || data < serviziOggi_()) throw new Error("Data servizio non valida.");
  const lista = serviziLeggiSottoLock_();
  const id = String(dati.id || "");
  const i = lista.findIndex(s => s.id === id && s.data === data);
  if (dati.azione === "servizio_elimina") {
    if (i < 0) throw new Error("Servizio non trovato.");
    lista.splice(i, 1);
  } else if (dati.azione === "servizio_salva") {
    const ora = String(dati.ora || "");
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(ora)) throw new Error("Ora non valida.");
    if (!Array.isArray(dati.volontari) || !dati.volontari.length) throw new Error("Seleziona almeno un volontario.");
    const roster = ccConfig_().volontari;
    const nomi = [...new Set(dati.volontari.map(n => String(n).trim().toUpperCase()))];
    if (nomi.some(n => !roster.includes(n))) throw new Error("Volontario non valido.");
    if (id && i < 0) throw new Error("Servizio non trovato.");
    if (lista.some((s,j) => j !== i && s.data === data && s.ora === ora)) throw new Error("Esiste già un servizio a quest’ora: modifica quello esistente.");
    const s = {id:id || Utilities.getUuid(),data,ora,volontari:nomi};
    if (i < 0) lista.push(s); else lista[i] = s;
  } else throw new Error("Azione servizio non valida.");
  lista.sort((a,b) => (a.data+a.ora).localeCompare(b.data+b.ora));
  const json = JSON.stringify(lista);
  if (Utilities.newBlob(json).getBytes().length > 8500) throw new Error("Archivio servizi pieno.");
  proprieta_().setProperty(SERVIZI_KEY_,json);
  return {ok:true,servizi:lista};
}