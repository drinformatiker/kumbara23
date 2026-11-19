// Änderungsprotokoll (nur Admin): wer hat wann was geändert, filterbar
import { sb, $, el, meldung, fehlertext, beschaeftigt, anmeldungPruefen, rahmen, t, locale } from './core.js';
import { eintragElement } from './protokoll-text.js';

const { profil } = await anmeldungPruefen({ nurAdmin: true });
rahmen(profil, 'protokoll');
$('#inhalt').hidden = false;

const box = $('#meldung');
const SEITE = 50;
const FELDER = ['bereich', 'box', 'person', 'von', 'bis'];

// ---------- Namen für Personen und Boxen ----------

const [personen, boxen] = await Promise.all([
  sb.from('profiles').select('id, full_name, email').order('full_name'),
  sb.from('boxes').select('id, title, code, status').order('title'),
]);
if (personen.error || boxen.error) {
  meldung(box, 'fehler', fehlertext(personen.error || boxen.error));
  throw personen.error || boxen.error;
}
const personName = new Map(personen.data.map((p) => [p.id, p.full_name || p.email || t('Unbekannt')]));
const boxName = new Map(boxen.data.map((b) => [b.id, b.title]));
const namen = {
  person: (id) => personName.get(id) || t('Gelöschtes Konto'),
  box: (id) => boxName.get(id),
};

for (const p of personen.data) $('#person').append(el('option', { value: p.id }, p.full_name || p.email));
for (const b of boxen.data) {
  $('#box').append(el('option', { value: b.id }, `${b.title} (${b.code})${b.status === 'eingezogen' ? `, ${t('archiviert')}` : ''}`));
}

// Filter aus der Adresszeile (z. B. Link von der Box-Seite: /protokoll?box=…)
const params = new URLSearchParams(location.search);
for (const f of FELDER) if (params.get(f)) $(`#${f}`).value = params.get(f);

// ---------- Laden ----------

let geladen = 0;
let letzterTag = '';
let ladeNr = 0;

const fmtTag = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function tagVon(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function abfrage() {
  let q = sb.from('audit_log')
    .select('id, table_name, record_id, action, changed_by, changed_at, old_data, new_data')
    .order('changed_at', { ascending: false })
    .order('id', { ascending: false })
    .range(geladen, geladen + SEITE - 1);
  const bereich = $('#bereich').value;
  const boxId = $('#box').value;
  const person = $('#person').value;
  const von = $('#von').value;
  const bis = $('#bis').value;
  if (bereich) q = q.eq('table_name', bereich);
  if (person === 'system') q = q.is('changed_by', null);
  else if (person) q = q.eq('changed_by', person);
  // Datum in deutscher Ortszeit: Beginn des Von-Tags bis Ende des Bis-Tags
  if (von) q = q.gte('changed_at', new Date(`${von}T00:00:00`).toISOString());
  if (bis) { const ende = new Date(`${bis}T00:00:00`); ende.setDate(ende.getDate() + 1); q = q.lt('changed_at', ende.toISOString()); }
  if (boxId) {
    q = q.or(`and(table_name.eq.boxes,record_id.eq.${boxId}),new_data->>box_id.eq.${boxId},old_data->>box_id.eq.${boxId}`);
  }
  return q;
}

async function laden({ neu }) {
  const nr = ++ladeNr;
  if (neu) {
    geladen = 0;
    letzterTag = '';
    $('#liste').replaceChildren();
  }
  const { data, error } = await abfrage();
  if (nr !== ladeNr) return; // inzwischen anderer Filter
  if (error) {
    meldung(box, 'fehler', fehlertext(error));
    return;
  }
  meldung(box);
  for (const e of data) {
    const tag = tagVon(e.changed_at);
    if (tag !== letzterTag) {
      letzterTag = tag;
      $('#liste').append(el('li', { class: 'protokoll-tag' }, fmtTag.format(new Date(e.changed_at))));
    }
    $('#liste').append(eintragElement(e, namen));
  }
  geladen += data.length;
  $('#leer').hidden = geladen > 0;
  $('#liste').hidden = geladen === 0;
  $('#mehr').hidden = data.length < SEITE;
}

function filterMerken() {
  const neu = new URLSearchParams();
  for (const f of FELDER) if ($(`#${f}`).value) neu.set(f, $(`#${f}`).value);
  history.replaceState(null, '', neu.toString() ? `?${neu}` : location.pathname);
}

$('#filter').addEventListener('change', () => { filterMerken(); laden({ neu: true }); });
$('#filter').addEventListener('submit', (e) => e.preventDefault());
$('#zuruecksetzen').addEventListener('click', () => {
  $('#filter').reset();
  filterMerken();
  laden({ neu: true });
});
$('#mehr').addEventListener('click', (e) => beschaeftigt(e.currentTarget, 'Lade …', () => laden({ neu: false })));

await laden({ neu: true });
