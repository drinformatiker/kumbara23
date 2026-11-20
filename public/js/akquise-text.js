// Gemeinsame Texte und Hilfen für die Akquise (Liste, Formular, Karte)
import { t, datum } from './core.js';

export const AKQUISE_STATUS = {
  angefragt: 'Angefragt',
  spaeter: 'Später nochmal',
  zugesagt: 'Zugesagt',
  abgelehnt: 'Abgelehnt',
};

/** Offene Anfragen: noch nicht entschieden, oder zugesagt aber noch keine Box */
export function istOffen(p) {
  return p.status === 'angefragt' || p.status === 'spaeter' || (p.status === 'zugesagt' && !p.box_id);
}

function heuteIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function tagePlus(iso, n) {
  return new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

/** Nächster Kontakt → { klasse, text } oder null */
export function kontaktInfo(p) {
  if (!p.next_contact || !(p.status === 'angefragt' || p.status === 'spaeter')) return null;
  const heute = heuteIso();
  if (p.next_contact < heute) return { klasse: 'rot', text: t('Kontakt überfällig (seit {datum})', { datum: datum(p.next_contact) }) };
  if (p.next_contact === heute) return { klasse: 'orange', text: t('Heute melden') };
  if (p.next_contact <= tagePlus(heute, 7)) return { klasse: 'orange', text: t('Melden am {datum}', { datum: datum(p.next_contact, true) }) };
  return { klasse: 'gruen', text: t('Melden am {datum}', { datum: datum(p.next_contact) }) };
}

export function statusText(p) {
  if (p.status === 'zugesagt' && p.box_id) return t('Zugesagt – Box angelegt');
  return t(AKQUISE_STATUS[p.status] || p.status);
}
