import { sb, $, el, meldung, beschaeftigt, fehlertext, anmeldungPruefen, rahmen, faelligkeit, adresse, STANDORTE, datum, t, tn, darf } from './core.js';

const { profil } = await anmeldungPruefen();
rahmen(profil, 'boxen');
$('#berichtLink').hidden = !darf(profil, 'bericht');
const archiv = new URLSearchParams(location.search).get('archiv') === '1';
$('#neu').hidden = profil.role !== 'admin' || archiv;
$('#inhalt').hidden = false;

const box = $('#meldung');
const geloescht = new URLSearchParams(location.search).get('geloescht');
if (geloescht) meldung(box, 'ok', t('„{name}“ wurde endgültig gelöscht.', { name: geloescht }));

if (archiv) {
  document.title = 'Archiv – QutîyaXeri';
  $('#titel').textContent = 'Archiv';
  $('#faelligFeld').hidden = true;
  $('#archivLink').href = '/boxen';
  $('#archivLink').textContent = 'Zurück zu den aktiven Boxen';
}
const felder = ['q', 'faellig', 'person', 'typ', 'stadt', 'sort', 'probleme', 'einwilligung', 'dank'];
const REIHENFOLGE = { ueberfaellig: 0, diese_woche: 1, spaeter: 2, eingezogen: 3 };

const { data, error } = await sb
  .from('boxes_overview')
  .select('id, code, title, location_type, street, house_number, zip, city, assigned_to, assigned_name, next_due_at, due_status, today, open_problems, lat, lng, retired_at, consent_given, last_thanked_at, dank_faellig')
  .eq('status', archiv ? 'eingezogen' : 'aktiv');

// Anzahl im Archiv für den Link unter der Liste
if (!archiv) {
  const { count } = await sb.from('boxes').select('id', { count: 'exact', head: true }).eq('status', 'eingezogen');
  $('#archivLink').textContent = count ? tn(count, 'Archiv ansehen ({n} eingezogene Box)', 'Archiv ansehen ({n} eingezogene Boxen)') : t('Archiv ansehen (leer)');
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
    einwilligung: $('#einwilligung').checked,
    dank: $('#dank').checked,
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
  if (w.einwilligung && b.consent_given) return false;
  if (w.dank && !b.dank_faellig) return false;
  return true;
}

const vergleich = {
  faellig: (a, b) => REIHENFOLGE[a.due_status] - REIHENFOLGE[b.due_status] || a.next_due_at.localeCompare(b.next_due_at),
  name: (a, b) => a.title.localeCompare(b.title, 'de'),
  ort: (a, b) => (a.city || '').localeCompare(b.city || '', 'de') || a.title.localeCompare(b.title, 'de'),
  code: (a, b) => a.code.localeCompare(b.code, 'de', { numeric: true }),
};

function zeile(b, w) {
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
        el('span', { class: `faellig ${f.klasse}` }, archiv && b.retired_at ? t('Eingezogen am {datum}', { datum: datum(b.retired_at) }) : f.lang),
        b.open_problems
          ? el('span', { class: 'problem' }, tn(b.open_problems, '{n} offenes Problem', '{n} offene Probleme'))
          : null,
        !Number.isFinite(b.lat) ? el('span', { class: 'hinweis-klein' }, 'Nicht auf der Karte') : null,
        !b.consent_given && !archiv ? el('span', { class: 'hinweis-klein einwilligung-fehlt' }, 'Einwilligung fehlt') : null,
        w.dank ? el('span', { class: 'hinweis-klein' }, b.last_thanked_at ? t('Zuletzt bedankt: {datum}', { datum: datum(b.last_thanked_at) }) : t('Noch nie bedankt')) : null,
      ),
    ),
  );
}

function zeigen() {
  const w = werte();
  const treffer = alle.filter((b) => passt(b, w)).sort(vergleich[w.sort] || vergleich.faellig);

  $('#liste').replaceChildren(...treffer.map((b) => zeile(b, w)));
  dankLeisteZeigen(w, treffer);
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
    ? (archiv ? tn(alle.length, '{n} eingezogene Box', '{n} eingezogene Boxen')
      : ueber ? tn(alle.length, '{n} aktive Box, davon {u} überfällig', '{n} aktive Boxen, davon {u} überfällig', { u: ueber })
        : tn(alle.length, '{n} aktive Box', '{n} aktive Boxen'))
    : t('{a} von {b} Boxen', { a: treffer.length, b: alle.length });

  const aktiveFilter = ['faellig', 'person', 'typ', 'stadt'].filter((f) => w[f]).length + (w.probleme ? 1 : 0) + (w.einwilligung ? 1 : 0) + (w.dank ? 1 : 0);
  $('#filterAnzahl').textContent = aktiveFilter ? t('({n} aktiv)', { n: aktiveFilter }) : '';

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

// ---------- Dankeschön: Briefe drucken und alle als bedankt markieren (nur bei Filter „Dank fällig“) ----------

let dankTreffer = [];
function dankLeisteZeigen(w, treffer) {
  dankTreffer = treffer;
  const an = w.dank && !archiv && treffer.length > 0;
  $('#dankLeiste').hidden = !an;
  if (!an) return;
  $('#dankDrucken').href = `/dankesbrief?ids=${treffer.map((b) => b.id).join(',')}`;
  $('#dankDrucken').textContent = tn(treffer.length, 'Dankesbrief drucken', 'Dankesbriefe für alle {n} drucken');
  $('#dankAlle').hidden = profil.role !== 'admin';
  $('#dankAlle').textContent = tn(treffer.length, 'Als bedankt markieren', 'Alle {n} als bedankt markieren');
}

function heuteIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

$('#dankAlle').addEventListener('click', async (e) => {
  const ids = dankTreffer.map((b) => b.id);
  if (!ids.length) return;
  if (!confirm(tn(ids.length, 'Für diese Box „Dank erledigt“ mit dem heutigen Datum eintragen?', 'Für alle {n} angezeigten Boxen „Dank erledigt“ mit dem heutigen Datum eintragen?'))) return;
  const tag = heuteIso();
  await beschaeftigt(e.currentTarget, t('Speichern …'), async () => {
    const { data: ok, error: err } = await sb.from('boxes').update({ last_thanked_at: tag }).in('id', ids).select('id');
    if (err) { meldung(box, 'fehler', fehlertext(err)); return; }
    const erledigt = new Set((ok || []).map((x) => x.id));
    for (const b of alle) {
      if (erledigt.has(b.id)) { b.last_thanked_at = tag; b.dank_faellig = false; }
    }
    meldung(box, 'ok', tn(erledigt.size, 'Dank für {n} Box eingetragen.', 'Dank für {n} Boxen eingetragen.'));
  });
  zeigen();
});

$('#filter').addEventListener('input', zeigen);
$('#filter').addEventListener('submit', (e) => e.preventDefault());
$('#zuruecksetzen').addEventListener('click', () => {
  $('#filter').reset();
  zeigen();
});
if ([...params.keys()].some((k) => !['q', 'archiv', 'geloescht'].includes(k))) $('#mehr').open = true;

zeigen();
