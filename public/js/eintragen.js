// Leerungen und Notizen eintragen – gemeinsam für Box-Seite und Übersichtskarte.
// Ohne Imports, damit der Rechte-Test (Node) dieses Modul direkt laden kann.
// Rückgabe immer { ok: true, ... } oder { ok: false, art: 'info'|'fehler', text, error }.
// text ist der deutsche Text (ggf. mit {datum}) (Schlüssel für t()); fehlt text, zeigt der Aufrufer fehlertext(error).

/** Heutiges Datum (Ortszeit) als JJJJ-MM-TT. */
export function heute() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Leerung eintragen. tag = 'JJJJ-MM-TT'. emptied_by setzt bei Nicht-Admins ohnehin die Datenbank. */
export async function leerungSpeichern(sb, { boxId, tag, notiz = '', profilId }) {
  const { data, error } = await sb.from('emptyings')
    .insert({ box_id: boxId, emptied_at: tag, note: notiz || null, emptied_by: profilId })
    .select('id').single();
  if (!error) return { ok: true, id: data.id };
  if (error.code === '23505') {
    return { ok: false, art: 'info', text: 'Für den {datum} ist schon eine Leerung eingetragen.', error };
  }
  if (error.code === '23514' || error.code === '42501') {
    return { ok: false, art: 'fehler', text: error.message, error };
  }
  return { ok: false, art: 'fehler', text: null, error };
}

/** Eigene Leerung zurücknehmen (Zuständiger 24 h, Admin immer – prüft die Datenbank). */
export async function leerungZuruecknehmen(sb, id) {
  const { data, error } = await sb.from('emptyings').delete().eq('id', id).select('id');
  if (error) return { ok: false, art: 'fehler', text: null, error };
  if (!data?.length) return { ok: false, art: 'fehler', text: 'Nicht gelöscht: Zurücknehmen geht nur innerhalb von 24 Stunden.' };
  return { ok: true };
}

/** Notiz oder Problem speichern. */
export async function notizSpeichern(sb, { boxId, text, istProblem = false, profilId }) {
  const { data, error } = await sb.from('box_notes')
    .insert({ box_id: boxId, text, is_problem: istProblem, resolved: false, author_id: profilId })
    .select('id').single();
  if (!error) return { ok: true, id: data.id };
  if (error.code === '42501') return { ok: false, art: 'fehler', text: 'Dafür fehlt dir die Berechtigung.', error };
  return { ok: false, art: 'fehler', text: null, error };
}
