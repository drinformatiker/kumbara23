// Einträge aus audit_log in verständliche Sätze übersetzen (Protokoll-Seite und Box-Seite)
import { el, datum } from './core.js';

const NICHT_ZEIGEN = new Set(['id', 'created_at', 'updated_at', 'box_id', 'author_id', 'emptied_by', 'resolved_at', 'resolved_by']);

const FELDER = {
  boxes: {
    title: 'Name', code: 'Code', location_type: 'Art des Standorts', host_name: 'Gastgeber', host_phone: 'Telefon vor Ort',
    street: 'Straße', house_number: 'Nr.', zip: 'PLZ', city: 'Ort', lat: 'Position', lng: 'Position',
    placed_at: 'Aufgestellt am', interval_months: 'Leeren alle', assigned_to: 'Zuständig', status: 'Status',
    notes: 'Hinweise', retired_at: 'Eingezogen am',
  },
  emptyings: { emptied_at: 'Geleert am', note: 'Anmerkung' },
  box_notes: { text: 'Text', is_problem: 'Problem', resolved: 'Erledigt' },
  profiles: {
    full_name: 'Name', email: 'E-Mail', phone: 'Telefon', role: 'Rolle', active: 'Aktiv',
    notify_email: 'Montags-Erinnerung', must_change_password: 'Passwortwechsel nötig', whatsapp_phone: 'WhatsApp',
  },
};

const BEREICH = { boxes: 'Box', emptyings: 'Leerung', box_notes: 'Notiz', profiles: 'Benutzer' };

function wert(tabelle, feld, v, namen) {
  if (v === null || v === undefined || v === '') return '–';
  if (typeof v === 'boolean') return v ? 'ja' : 'nein';
  if (feld === 'assigned_to') return namen.person(v);
  if (feld === 'location_type') return { privat: 'Privat', laden: 'Laden', sonstiges: 'Sonstiges' }[v] || v;
  if (feld === 'status') return { aktiv: 'aktiv', eingezogen: 'archiviert (eingezogen)' }[v] || v;
  if (feld === 'role') return v === 'admin' ? 'Admin' : 'Vorstand';
  if (feld === 'interval_months') return `${v} ${Number(v) === 1 ? 'Monat' : 'Monate'}`;
  if (/_at$/.test(feld) && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) return datum(v);
  return String(v);
}

/** Geänderte Felder: [[Bezeichnung, alt, neu]] */
function aenderungen(e, namen) {
  const alt = e.old_data || {};
  const neu = e.new_data || {};
  const labels = FELDER[e.table_name] || {};
  const liste = [];
  let positionGeaendert = false;
  for (const feld of Object.keys({ ...alt, ...neu })) {
    if (NICHT_ZEIGEN.has(feld)) continue;
    if (JSON.stringify(alt[feld]) === JSON.stringify(neu[feld])) continue;
    if (feld === 'lat' || feld === 'lng') { positionGeaendert = true; continue; }
    liste.push([labels[feld] || feld, wert(e.table_name, feld, alt[feld], namen), wert(e.table_name, feld, neu[feld], namen)]);
  }
  if (positionGeaendert) liste.push(['Position', 'alt', 'auf der Karte neu gesetzt']);
  return liste;
}

/**
 * @param e      Zeile aus audit_log
 * @param namen  { person(id) → Name, box(id) → Titel }
 * @returns { satz, bereich, details: [[feld, alt, neu]] }
 */
export function eintragBeschreiben(e, namen) {
  const d = e.new_data || e.old_data || {};
  const boxName = (id) => `„${namen.box(id) || 'gelöschte Box'}“`;
  let satz;
  let details = [];

  switch (e.table_name) {
    case 'boxes': {
      const titel = `„${d.title || namen.box(e.record_id) || 'Box'}“`;
      if (e.action === 'insert') satz = `hat die Box ${titel} angelegt`;
      else if (e.action === 'delete') satz = `hat die Box ${titel} endgültig gelöscht`;
      else if (e.old_data?.status !== e.new_data?.status) {
        satz = e.new_data?.status === 'eingezogen' ? `hat die Box ${titel} archiviert` : `hat die Box ${titel} wieder aktiviert`;
        details = aenderungen(e, namen).filter(([f]) => !['Status', 'Eingezogen am'].includes(f));
      } else {
        satz = `hat die Box ${titel} geändert`;
        details = aenderungen(e, namen);
      }
      break;
    }
    case 'emptyings':
      if (e.action === 'insert') satz = `hat die Leerung vom ${datum(d.emptied_at)} bei ${boxName(d.box_id)} eingetragen${d.note ? ` („${d.note}“)` : ''}`;
      else if (e.action === 'delete') satz = `hat die Leerung vom ${datum(d.emptied_at)} bei ${boxName(d.box_id)} entfernt`;
      else { satz = `hat eine Leerung bei ${boxName(d.box_id)} geändert`; details = aenderungen(e, namen); }
      break;
    case 'box_notes':
      if (e.action === 'insert') satz = `hat bei ${boxName(d.box_id)} ${d.is_problem ? 'ein Problem gemeldet' : 'eine Notiz geschrieben'}: „${d.text}“`;
      else if (e.action === 'delete') satz = `hat bei ${boxName(d.box_id)} eine ${d.is_problem ? 'Problem-Notiz' : 'Notiz'} gelöscht: „${d.text}“`;
      else if (e.old_data?.resolved !== e.new_data?.resolved) {
        satz = e.new_data?.resolved
          ? `hat das Problem bei ${boxName(d.box_id)} als erledigt markiert: „${d.text}“`
          : `hat das Problem bei ${boxName(d.box_id)} wieder geöffnet: „${d.text}“`;
      } else { satz = `hat eine Notiz bei ${boxName(d.box_id)} geändert`; details = aenderungen(e, namen); }
      break;
    case 'profiles': {
      const name = d.full_name || d.email || 'Benutzer';
      if (e.action === 'insert') satz = `hat das Konto von ${name} angelegt`;
      else if (e.action === 'delete') satz = `hat das Konto von ${name} gelöscht`;
      else if (e.old_data?.active !== e.new_data?.active) {
        satz = e.new_data?.active ? `hat ${name} wieder aktiviert` : `hat ${name} deaktiviert`;
        details = aenderungen(e, namen).filter(([f]) => f !== 'Aktiv');
      } else { satz = `hat das Profil von ${name} geändert`; details = aenderungen(e, namen); }
      break;
    }
    default:
      satz = `${e.action} in ${e.table_name}`;
  }
  return { satz, bereich: BEREICH[e.table_name] || e.table_name, details };
}

const fmtZeit = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Fertiges Listenelement für einen Eintrag */
export function eintragElement(e, namen, { mitBoxLink = true } = {}) {
  const { satz, bereich, details } = eintragBeschreiben(e, namen);
  const wer = e.changed_by ? namen.person(e.changed_by) : 'System';
  const boxId = e.table_name === 'boxes' ? e.record_id : (e.new_data || e.old_data || {}).box_id;
  return el('li', { class: `protokoll-eintrag aktion-${e.action}` },
    el('div', { class: 'protokoll-kopf' },
      el('span', { class: 'protokoll-bereich' }, bereich),
      el('time', { datetime: e.changed_at }, fmtZeit.format(new Date(e.changed_at))),
    ),
    el('p', { class: 'protokoll-satz' }, el('strong', {}, wer), ` ${satz}.`),
    details.length ? el('dl', { class: 'protokoll-details' },
      ...details.flatMap(([feld, alt, neu]) => [
        el('dt', {}, feld),
        el('dd', {}, el('span', { class: 'alt' }, alt), el('span', { class: 'pfeil', 'aria-label': 'geändert zu' }, ' → '), el('span', { class: 'neu' }, neu)),
      ])) : null,
    mitBoxLink && boxId && namen.box(boxId) && e.action !== 'delete'
      ? el('a', { class: 'protokoll-link', href: `/box?id=${boxId}` }, 'Zur Box') : null,
  );
}
