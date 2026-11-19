import { sb, $, el, meldung, fehlertext, anmeldungPruefen, rahmen, faelligkeit, adresse, STANDORTE, datum } from './core.js';

const { profil } = await anmeldungPruefen();
rahmen(profil, 'boxen');
const archiv = new URLSearchParams(location.search).get('archiv') === '1';
$('#neu').hidden = profil.role !== 'admin' || archiv;
$('#inhalt').hidden = false;

const box = $('#meldung');
const geloescht = new URLSearchParams(location.search).get('geloescht');
if (geloescht) meldung(box, 'ok', `„${geloescht}“ wurde endgültig gelöscht.`);

if (archiv) {
  document.title = 'Archiv – QutîyaXeri';
  $('#titel').textContent = 'Archiv';
  $('#faelligFeld').hidden = true;
  $('#archivLink').href = '/boxen';
  $('#archivLink').textContent = 'Zurück zu den aktiven Boxen';
}
const felder = ['q', 'faellig', 'person', 'typ', 'stadt', 'sort', 'probleme'];
const REIHENFOLGE = { ueberfaellig: 0, diese_woche: 1, spaeter: 2, eingezogen: 3 };

const { data, error } = await sb
  .from('boxes_overview')
  .select('id, code, title, location_type, street, house_number, zip, city, assigned_to, assigned_name, next_due_at, due_status, today, open_problems, lat, lng, retired_at')
  .eq('status', archiv ? 'eingezogen' : 'aktiv');

// Anzahl im Archiv für den Link unter der Liste
if (!archiv) {
  const { count } = await sb.from('boxes').select('id', { count: 'exact', head: true }).eq('status', 'eingezogen');
  $('#archivLink').textContent = count ? `Archiv ansehen (${count} ${count === 1 ? 'eingezogene Box' : 'eingezogene Boxen'})` : 'Archiv ansehen (leer)';
}

if (error) {
  meldung(box, 'fehler', fehlertext(error));
  throw error;
}
const alle = data;

// Auswahllisten aus den vorhandenen Daten füllen
const personen = [...new Map(alle.filter((b) => b.assigned_to).map((b) => [b.assigned_to, b.assigned_name])).entries()]
  .sort((a, b) => (a[1] || '').localeCompare(b[1] || '', 'de'));
for (const [id, name] of personen) $('#person').append(el('option', { value: id }, name || '(ohne Namen)'));
for (const stadt of [...new Set(alle.map((b) => b.city).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'))) {
  $('#stadt').append(el('option', { value: stadt }, stadt));
}

// Filter aus der Adresszeile übernehmen (bleibt beim Zurückgehen erhalten)
const params = new URLSearchParams(location.search);
for (const f of felder) {
  if (!params.has(f)) continue;
  const feld = $(`#${f}`);
  if (feld.type === 'checkbox') feld.checked = params.get(f) === '1';
  else if ([...(feld.options || [])].some((o) => o.value === params.get(f)) || feld.tagName === 'INPUT') feld.value = params.get(f);
}

function werte() {
  return {
    q: $('#q').value.trim().toLowerCase(),
    faellig: $('#faellig').value,
    person: $('#person').value,
    typ: $('#typ').value,
    stadt: $('#stadt').value,
    sort: $('#sort').value,
    probleme: $('#probleme').checked,
  };
}

function passt(b, w) {
  if (w.q) {
    const text = [b.code, b.title, b.street, b.house_number, b.zip, b.city, b.assigned_name].join(' ').toLowerCase();
    if (!text.includes(w.q)) return false;
  }
  if (w.faellig && b.due_status !== w.faellig) return false;
  if (w.person === 'ich' && b.assigned_to !== profil.id) return false;
  if (w.person === 'keine' && b.assigned_to) return false;
  if (w.person && !['ich', 'keine'].includes(w.person) && b.assigned_to !== w.person) return false;
  if (w.typ && b.location_type !== w.typ) return false;
  if (w.stadt && b.city !== w.stadt) return false;
  if (w.probleme && !b.open_problems) return false;
  return true;
}

const vergleich = {
  faellig: (a, b) => REIHENFOLGE[a.due_status] - REIHENFOLGE[b.due_status] || a.next_due_at.localeCompare(b.next_due_at),
  name: (a, b) => a.title.localeCompare(b.title, 'de'),
  ort: (a, b) => (a.city || '').localeCompare(b.city || '', 'de') || a.title.localeCompare(b.title, 'de'),
  code: (a, b) => a.code.localeCompare(b.code, 'de', { numeric: true }),
};

function zeile(b) {
  const f = faelligkeit(b);
  return el('li', {},
    el('a', { class: 'boxzeile', href: `/box?id=${b.id}` },
      el('span', { class: `ampel ${f.klasse}`, 'aria-hidden': 'true' }),
      el('span', { class: 'boxzeile-haupt' },
        el('span', { class: 'boxzeile-titel' }, b.title),
        el('span', { class: 'boxzeile-info' }, adresse(b)),
        el('span', { class: 'boxzeile-info' },
          `${b.code}, ${STANDORTE[b.location_type]}, `,
          b.assigned_name ? b.assigned_name : el('em', {}, 'niemand zugewiesen'),
        ),
      ),
      el('span', { class: 'boxzeile-status' },
        el('span', { class: `faellig ${f.klasse}` }, archiv && b.retired_at ? `Eingezogen am ${datum(b.retired_at)}` : f.lang),
        b.open_problems
          ? el('span', { class: 'problem' }, b.open_problems === 1 ? '1 offenes Problem' : `${b.open_problems} offene Probleme`)
          : null,
        !Number.isFinite(b.lat) ? el('span', { class: 'hinweis-klein' }, 'Nicht auf der Karte') : null,
      ),
    ),
  );
}

function zeigen() {
  const w = werte();
  const treffer = alle.filter((b) => passt(b, w)).sort(vergleich[w.sort] || vergleich.faellig);

  $('#liste').replaceChildren(...treffer.map(zeile));
  $('#liste').hidden = treffer.length === 0;

  const leer = $('#leer');
  if (!alle.length && archiv) {
    leer.hidden = false;
    leer.textContent = 'Im Archiv ist keine Box. Archivieren kannst du eine Box ganz unten auf ihrer Seite.';
  } else if (!alle.length) {
    leer.hidden = false;
    leer.textContent = profil.role === 'admin'
      ? 'Noch keine Boxen angelegt. Leg die erste Box über „Box anlegen“ an.'
      : 'Noch keine Boxen angelegt. Der Admin trägt sie ein.';
  } else if (!treffer.length) {
    leer.hidden = false;
    leer.textContent = 'Keine Box passt zu Suche und Filter.';
  } else {
    leer.hidden = true;
  }

  const ueber = alle.filter((b) => b.due_status === 'ueberfaellig').length;
  $('#anzahl').textContent = !alle.length ? '' : treffer.length === alle.length
    ? (archiv ? `${alle.length} ${alle.length === 1 ? 'eingezogene Box' : 'eingezogene Boxen'}` : `${alle.length} aktive ${alle.length === 1 ? 'Box' : 'Boxen'}${ueber ? `, davon ${ueber} überfällig` : ''}`)
    : `${treffer.length} von ${alle.length} Boxen`;

  const aktiveFilter = ['faellig', 'person', 'typ', 'stadt'].filter((f) => w[f]).length + (w.probleme ? 1 : 0);
  $('#filterAnzahl').textContent = aktiveFilter ? `(${aktiveFilter} aktiv)` : '';

  // Filter in der Adresszeile merken
  const neu = new URLSearchParams();
  if (archiv) neu.set('archiv', '1');
  for (const f of felder) {
    const feld = $(`#${f}`);
    const v = feld.type === 'checkbox' ? (feld.checked ? '1' : '') : feld.value.trim();
    if (v && !(f === 'sort' && v === 'faellig')) neu.set(f, v);
  }
  history.replaceState(null, '', neu.toString() ? `?${neu}` : location.pathname);
}

$('#filter').addEventListener('input', zeigen);
$('#filter').addEventListener('submit', (e) => e.preventDefault());
$('#zuruecksetzen').addEventListener('click', () => {
  $('#filter').reset();
  zeigen();
});
if ([...params.keys()].some((k) => !['q', 'archiv', 'geloescht'].includes(k))) $('#mehr').open = true;

zeigen();
