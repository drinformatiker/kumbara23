// Akquise-Liste: mögliche neue Standorte mit Status und nächstem Kontakt
import { sb, $, el, meldung, fehlertext, anmeldungPruefen, rahmen, adresse, t, tn, STANDORTE } from './core.js';
import { AKQUISE_STATUS, istOffen, kontaktInfo, statusText } from './akquise-text.js';

const { profil } = await anmeldungPruefen({ recht: 'akquise' });
rahmen(profil, 'akquise');
$('#inhalt').hidden = false;
const box = $('#meldung');

const params = new URLSearchParams(location.search);
if (params.get('geloescht')) {
  meldung(box, 'ok', t('„{name}“ wurde gelöscht.', { name: params.get('geloescht') }));
  params.delete('geloescht');
}

const { data, error } = await sb.from('prospects')
  .select('id, name, location_type, contact_person, phone, street, house_number, zip, city, status, assigned_to, next_contact, box_id, created_at, assigned:profiles!prospects_assigned_to_fkey(full_name)')
  .order('created_at', { ascending: false });
if (error) {
  meldung(box, 'fehler', fehlertext(error));
  throw error;
}
const alle = data || [];

const FILTER = [
  { wert: 'offen', text: 'Offen', passt: istOffen },
  { wert: 'angefragt', text: AKQUISE_STATUS.angefragt, passt: (p) => p.status === 'angefragt' },
  { wert: 'spaeter', text: AKQUISE_STATUS.spaeter, passt: (p) => p.status === 'spaeter' },
  { wert: 'zugesagt', text: AKQUISE_STATUS.zugesagt, passt: (p) => p.status === 'zugesagt' },
  { wert: 'abgelehnt', text: AKQUISE_STATUS.abgelehnt, passt: (p) => p.status === 'abgelehnt' },
  { wert: 'alle', text: 'Alle', passt: () => true },
];

let filter = FILTER.some((f) => f.wert === params.get('status')) ? params.get('status') : 'offen';
$('#meine').checked = params.get('meine') === '1';
$('#q').value = params.get('q') || '';

const chips = FILTER.map((f) => el('button', {
  type: 'button', class: 'ue-chip', 'data-wert': f.wert,
  onclick: () => { filter = f.wert; zeigen(); },
}, t(f.text), ' ', el('span', { class: 'ue-chip-zahl' }, '')));
$('#chips').append(...chips);

// Fällige Kontakte zuerst, dann nach Datum, ohne Datum zuletzt
function sortieren(a, b) {
  const ka = a.next_contact && istOffen(a) ? a.next_contact : '9999';
  const kb = b.next_contact && istOffen(b) ? b.next_contact : '9999';
  return ka.localeCompare(kb) || a.name.localeCompare(b.name, 'de');
}

function zeile(p) {
  const kontakt = kontaktInfo(p);
  return el('li', {},
    el('a', { class: 'boxzeile', href: `/standort?id=${p.id}` },
      el('span', { class: `ampel akquise-punkt status-${p.status}`, 'aria-hidden': 'true' }),
      el('span', { class: 'boxzeile-haupt' },
        el('span', { class: 'boxzeile-titel', translate: 'no' }, p.name),
        el('span', { class: 'boxzeile-info' }, adresse(p) || t('Keine Adresse')),
        el('span', { class: 'boxzeile-info' },
          `${STANDORTE[p.location_type]}`,
          p.contact_person ? el('span', { translate: 'no' }, `, ${p.contact_person}`) : null,
          ', ',
          p.assigned?.full_name ? el('span', { translate: 'no' }, p.assigned.full_name) : el('em', {}, t('niemand zugewiesen')),
        ),
      ),
      el('span', { class: 'boxzeile-status' },
        el('span', { class: `akquise-status status-${p.status}` }, statusText(p)),
        kontakt ? el('span', { class: `faellig ${kontakt.klasse}` }, kontakt.text) : null,
      ),
    ),
  );
}

function zeigen() {
  const q = $('#q').value.trim().toLowerCase();
  const nurMeine = $('#meine').checked;
  const basis = alle.filter((p) => {
    if (nurMeine && p.assigned_to !== profil.id) return false;
    if (q) {
      const text = [p.name, p.contact_person, p.street, p.zip, p.city, p.assigned?.full_name].join(' ').toLowerCase();
      if (!text.includes(q)) return false;
    }
    return true;
  });
  const passt = FILTER.find((f) => f.wert === filter).passt;
  const treffer = basis.filter(passt).sort(sortieren);

  for (const c of chips) {
    const f = FILTER.find((x) => x.wert === c.dataset.wert);
    c.setAttribute('aria-pressed', String(f.wert === filter));
    c.querySelector('.ue-chip-zahl').textContent = basis.filter(f.passt).length;
  }

  $('#liste').replaceChildren(...treffer.map(zeile));
  $('#liste').hidden = !treffer.length;
  const leer = $('#leer');
  leer.hidden = !!treffer.length;
  leer.textContent = alle.length
    ? t('Keine Einträge für diese Auswahl.')
    : t('Noch keine Standorte eingetragen. Über „Standort vorschlagen“ den ersten anlegen.');

  const faellig = alle.filter((p) => kontaktInfo(p)?.klasse === 'rot' && (!nurMeine || p.assigned_to === profil.id)).length;
  $('#anzahl').textContent = [
    tn(alle.filter(istOffen).length, '{n} offene Anfrage', '{n} offene Anfragen'),
    faellig ? tn(faellig, 'davon {n} Kontakt überfällig', 'davon {n} Kontakte überfällig') : null,
  ].filter(Boolean).join(', ');

  // Auswahl in der Adresszeile merken
  const p = new URLSearchParams();
  if (filter !== 'offen') p.set('status', filter);
  if (nurMeine) p.set('meine', '1');
  if (q) p.set('q', $('#q').value.trim());
  history.replaceState(null, '', `/akquise${p.toString() ? `?${p}` : ''}`);
}

$('#filter').addEventListener('input', zeigen);
$('#filter').addEventListener('submit', (e) => e.preventDefault());
zeigen();
