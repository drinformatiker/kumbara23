// Einträge aus audit_log in verständliche Sätze übersetzen (Protokoll-Seite und Box-Seite)
import { el, datum, t, locale } from './core.js';

const NICHT_ZEIGEN = new Set(['id', 'created_at', 'updated_at', 'box_id', 'author_id', 'emptied_by', 'resolved_at', 'resolved_by', 'created_by']);

const FELDER = {
  boxes: {
    title: 'Name', code: 'Code', location_type: 'Art des Standorts', host_name: 'Gastgeber', host_phone: 'Telefon vor Ort',
    street: 'Straße', house_number: 'Nr.', zip: 'PLZ', city: 'Ort', lat: 'Position', lng: 'Position',
    placed_at: 'Aufgestellt am', interval_months: 'Leeren alle', assigned_to: 'Zuständig', status: 'Status',
    notes: 'Hinweise', retired_at: 'Eingezogen am',
    consent_given: 'Einwilligung', consent_date: 'Eingewilligt am', consent_note: 'Art der Einwilligung', anonymized_at: 'Anonymisiert am',
  },
  prospects: {
    name: 'Name', location_type: 'Art des Standorts', contact_person: 'Ansprechpartner', phone: 'Telefon',
    street: 'Straße', house_number: 'Nr.', zip: 'PLZ', city: 'Ort', lat: 'Position', lng: 'Position',
    status: 'Status', assigned_to: 'Zuständig', next_contact: 'Nächster Kontakt am', notes: 'Notizen', box_id: 'Box', anonymized_at: 'Anonymisiert am',
  },
  consent_signatures: { signer_name: 'Unterschrieben von', place: 'Ort', text_language: 'Sprache', signed_at: 'Unterschrieben am' },
  emptyings: { emptied_at: 'Geleert am', note: 'Anmerkung' },
  box_notes: { text: 'Text', is_problem: 'Problem', resolved: 'Erledigt' },
  profiles: {
    full_name: 'Name', email: 'E-Mail', phone: 'Telefon', role: 'Rolle', active: 'Aktiv',
    notify_email: 'Montags-Erinnerung', must_change_password: 'Passwortwechsel nötig', whatsapp_phone: 'WhatsApp', language: 'Sprache',
  },
};

const BEREICH = { boxes: 'Box', emptyings: 'Leerung', box_notes: 'Notiz', profiles: 'Benutzer', consent_signatures: 'Einwilligung', prospects: 'Akquise' };

function wert(tabelle, feld, v, namen) {
  if (v === null || v === undefined || v === '') return '–';
  if (typeof v === 'boolean') return v ? t('ja') : t('nein');
  if (feld === 'assigned_to') return namen.person(v);
  if (feld === 'location_type') return t({ privat: 'Privat', laden: 'Laden', sonstiges: 'Sonstiges' }[v] || v);
  if (feld === 'status') return t({ aktiv: 'aktiv', eingezogen: 'archiviert (eingezogen)', angefragt: 'Angefragt', zugesagt: 'Zugesagt', abgelehnt: 'Abgelehnt', spaeter: 'Später nochmal' }[v] || v);
  if (feld === 'box_id') return t('verknüpft');
  if (feld === 'role') return t(v === 'admin' ? 'Admin' : 'Vorstand');
  if (feld === 'language' || feld === 'text_language') return v === 'tr' ? 'Türkçe' : 'Deutsch';
  if (feld === 'interval_months') return t(Number(v) === 1 ? '{n} Monat' : '{n} Monate', { n: v });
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
    liste.push([t(labels[feld] || feld), wert(e.table_name, feld, alt[feld], namen), wert(e.table_name, feld, neu[feld], namen)]);
  }
  if (positionGeaendert) liste.push([t('Position'), t('alt'), t('auf der Karte neu gesetzt')]);
  return liste;
}

/**
 * @param e      Zeile aus audit_log
 * @param namen  { person(id) → Name, box(id) → Titel }
 * @returns { satz, bereich, details: [[feld, alt, neu]] }
 */
export function eintragBeschreiben(e, namen) {
  const d = e.new_data || e.old_data || {};
  const boxName = (id) => namen.box(id) || t('gelöschte Box');
  let satz;
  let details = [];
  const filtern = (weg) => aenderungen(e, namen).filter(([f]) => !weg.map((w) => t(w)).includes(f));

  switch (e.table_name) {
    case 'boxes': {
      const box = d.title || namen.box(e.record_id) || t('Box');
      if (e.action === 'insert') satz = t('hat die Box „{box}“ angelegt', { box });
      else if (e.action === 'delete') satz = t('hat die Box „{box}“ endgültig gelöscht', { box });
      else if (e.old_data?.status !== e.new_data?.status) {
        satz = e.new_data?.status === 'eingezogen' ? t('hat die Box „{box}“ archiviert', { box }) : t('hat die Box „{box}“ wieder aktiviert', { box });
        details = filtern(['Status', 'Eingezogen am']);
      } else {
        satz = t('hat die Box „{box}“ geändert', { box });
        details = aenderungen(e, namen);
      }
      break;
    }
    case 'emptyings': {
      const v = { box: boxName(d.box_id), datum: datum(d.emptied_at), notiz: d.note || '' };
      if (e.action === 'insert') satz = d.note ? t('hat die Leerung vom {datum} bei „{box}“ eingetragen („{notiz}“)', v) : t('hat die Leerung vom {datum} bei „{box}“ eingetragen', v);
      else if (e.action === 'delete') satz = t('hat die Leerung vom {datum} bei „{box}“ entfernt', v);
      else { satz = t('hat eine Leerung bei „{box}“ geändert', v); details = aenderungen(e, namen); }
      break;
    }
    case 'box_notes': {
      const v = { box: boxName(d.box_id), text: d.text };
      if (e.action === 'insert') satz = d.is_problem ? t('hat bei „{box}“ ein Problem gemeldet: „{text}“', v) : t('hat bei „{box}“ eine Notiz geschrieben: „{text}“', v);
      else if (e.action === 'delete') satz = d.is_problem ? t('hat bei „{box}“ eine Problem-Notiz gelöscht: „{text}“', v) : t('hat bei „{box}“ eine Notiz gelöscht: „{text}“', v);
      else if (e.old_data?.resolved !== e.new_data?.resolved) {
        satz = e.new_data?.resolved
          ? t('hat das Problem bei „{box}“ als erledigt markiert: „{text}“', v)
          : t('hat das Problem bei „{box}“ wieder geöffnet: „{text}“', v);
      } else { satz = t('hat eine Notiz bei „{box}“ geändert', v); details = aenderungen(e, namen); }
      break;
    }
    case 'profiles': {
      const name = d.full_name || d.email || t('Benutzer');
      if (e.action === 'insert') satz = t('hat das Konto von {name} angelegt', { name });
      else if (e.action === 'delete') satz = t('hat das Konto von {name} gelöscht', { name });
      else if (e.old_data?.active !== e.new_data?.active) {
        satz = e.new_data?.active ? t('hat {name} wieder aktiviert', { name }) : t('hat {name} deaktiviert', { name });
        details = filtern(['Aktiv']);
      } else { satz = t('hat das Profil von {name} geändert', { name }); details = aenderungen(e, namen); }
      break;
    }
    case 'prospects': {
      const v = { name: d.name || t('Standort') };
      if (e.action === 'insert') satz = t('hat den möglichen Standort „{name}“ eingetragen (Akquise)', v);
      else if (e.action === 'delete') satz = t('hat den Akquise-Eintrag „{name}“ gelöscht', v);
      else if (!e.old_data?.box_id && e.new_data?.box_id) { satz = t('hat aus „{name}“ eine Box angelegt', v); details = filtern(['Box', 'Status', 'Nächster Kontakt am']); }
      else { satz = t('hat den Akquise-Eintrag „{name}“ geändert', v); details = aenderungen(e, namen); }
      break;
    }
    case 'consent_signatures': {
      const v = { box: boxName(d.box_id), name: d.signer_name || t('Unbekannt') };
      if (e.action === 'delete') satz = t('hat die Unterschrift bei „{box}“ gelöscht', v);
      else satz = t('hat bei „{box}“ am Handy unterschreiben lassen ({name})', v);
      break;
    }
    default:
      satz = `${e.action} ${e.table_name}`;
  }
  return { satz, bereich: t(BEREICH[e.table_name] || e.table_name), details };
}

const fmtZeit = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Fertiges Listenelement für einen Eintrag */
export function eintragElement(e, namen, { mitBoxLink = true } = {}) {
  const { satz, bereich, details } = eintragBeschreiben(e, namen);
  const wer = e.changed_by ? namen.person(e.changed_by) : t('System');
  const boxId = e.table_name === 'boxes' ? e.record_id : (e.new_data || e.old_data || {}).box_id;
  return el('li', { class: `protokoll-eintrag aktion-${e.action}` },
    el('div', { class: 'protokoll-kopf' },
      el('span', { class: 'protokoll-bereich' }, bereich),
      el('time', { datetime: e.changed_at }, fmtZeit.format(new Date(e.changed_at))),
    ),
    el('p', { class: 'protokoll-satz', translate: 'no' }, el('strong', {}, wer), ` ${satz}.`),
    details.length ? el('dl', { class: 'protokoll-details', translate: 'no' },
      ...details.flatMap(([feld, alt, neu]) => [
        el('dt', {}, feld),
        el('dd', {}, el('span', { class: 'alt' }, alt), el('span', { class: 'pfeil', 'aria-label': t('geändert zu') }, ' → '), el('span', { class: 'neu' }, neu)),
      ])) : null,
    mitBoxLink && boxId && namen.box(boxId) && e.action !== 'delete'
      ? el('a', { class: 'protokoll-link', href: `/box?id=${boxId}` }, 'Zur Box') : null,
  );
}
