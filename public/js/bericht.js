// Bericht (Jahresbericht): Admin und Vorstand lesen. Zeitraum wählbar, Standard = aktuelles Kalenderjahr.
// Export: Drucken / PDF (Druckansicht) und CSV für Excel.
import { sb, $, el, meldung, fehlertext, anmeldungPruefen, rahmen, datum, t, tn, locale, STANDORTE } from './core.js';
import { berichtRechnen, csvZeilen } from './bericht-rechnen.js';

const { profil } = await anmeldungPruefen({ recht: 'bericht' });
rahmen(profil, 'bericht');
$('#inhalt').hidden = false;
const box = $('#meldung');

function heuteIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Alle Zeilen holen (Supabase liefert höchstens 1000 auf einmal)
async function alleLaden(abfrage) {
  const ergebnis = [];
  for (let ab = 0; ; ab += 1000) {
    const { data, error } = await abfrage().range(ab, ab + 999);
    if (error) throw error;
    ergebnis.push(...data);
    if (data.length < 1000) return ergebnis;
  }
}

// ---------- Daten (einmal laden, dann für jeden Zeitraum neu rechnen) ----------

let daten;
try {
  const [boxen, akquise, personen, verein] = await Promise.all([
    alleLaden(() => sb.from('boxes').select('id, code, title, location_type, city, placed_at, retired_at, interval_months, lat, lng').order('code')),
    alleLaden(() => sb.from('prospects').select('id, status, created_at, box_id').order('created_at')),
    sb.from('profiles').select('id, full_name').then((r) => { if (r.error) throw r.error; return r.data; }),
    sb.from('verein').select('name').maybeSingle().then((r) => r.data),
  ]);
  daten = { boxen, akquise, namen: new Map(personen.map((p) => [p.id, p.full_name || t('(ohne Namen)')])), verein: verein?.name || '' };
} catch (err) {
  meldung(box, 'fehler', fehlertext(err));
  throw err;
}

// ---------- Zeitraum ----------

const heute = heuteIso();
const diesesJahr = Number(heute.slice(0, 4));
const erstesJahr = Math.min(diesesJahr, ...daten.boxen.map((b) => Number(b.placed_at.slice(0, 4))));
for (let j = diesesJahr; j >= erstesJahr; j--) $('#jahr').append(el('option', { value: String(j) }, String(j)));
$('#jahr').append(el('option', { value: 'eigen' }, t('Eigener Zeitraum')));

const params = new URLSearchParams(location.search);
if (params.get('von') && params.get('bis')) {
  $('#jahr').value = 'eigen';
  $('#von').value = params.get('von');
  $('#bis').value = params.get('bis');
} else {
  const j = params.get('jahr') && $(`#jahr option[value="${CSS.escape(params.get('jahr'))}"]`) ? params.get('jahr') : String(diesesJahr);
  $('#jahr').value = j;
}

function zeitraum() {
  if ($('#jahr').value === 'eigen') return { von: $('#von').value, bis: $('#bis').value, jahr: null };
  const j = $('#jahr').value;
  return { von: `${j}-01-01`, bis: `${j}-12-31`, jahr: j };
}

// ---------- Darstellung ----------

const zahl = (n) => new Intl.NumberFormat(locale).format(n);
const prozent = (teil, ganz) => (ganz ? `${Math.round((teil / ganz) * 100)} %` : '–');

function kennzahl(wert, text, zusatz) {
  return el('div', { class: 'kennzahl' },
    el('span', { class: 'kennzahl-wert' }, wert),
    el('span', { class: 'kennzahl-text' }, text),
    zusatz ? el('span', { class: 'kennzahl-zusatz' }, zusatz) : null);
}

// Tabelle mit Balken: zeilen = [[Bezeichnung, Anzahl]]
function balkenTabelle(ziel, kopf, zeilen, { leerText = t('Keine Einträge.') } = {}) {
  const max = Math.max(1, ...zeilen.map((z) => z[1]));
  ziel.replaceChildren(
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, kopf[0]), el('th', { scope: 'col', class: 'zahl' }, kopf[1]), el('th', { scope: 'col', class: 'balken-spalte' }, el('span', { class: 'unsichtbar' }, t('Anteil'))))),
    el('tbody', {}, zeilen.length
      ? zeilen.map(([name, n]) => el('tr', {},
        el('td', {}, name),
        el('td', { class: 'zahl' }, zahl(n)),
        el('td', { class: 'balken-spalte', 'aria-hidden': 'true' }, el('span', { class: `balken b${Math.round((n / max) * 20) * 5}` }))))
      : el('tr', {}, el('td', { colspan: '3', class: 'leer' }, leerText))),
  );
}

function einfacheTabelle(ziel, zeilen) {
  ziel.replaceChildren(el('tbody', {}, zeilen.map(([name, wert]) => el('tr', {}, el('th', { scope: 'row' }, name), el('td', { class: 'zahl' }, wert)))));
}

let karte = null;
let kartenEbene = null;

function karteZeigen(punkte) {
  if (!karte) {
    karte = L.map('karte', { scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(karte);
    kartenEbene = L.layerGroup().addTo(karte);
    new ResizeObserver(() => karte.invalidateSize()).observe($('#karte'));
  }
  kartenEbene.clearLayers();
  for (const b of punkte) {
    L.circleMarker([b.lat, b.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#1f5c55', fillOpacity: 1 })
      .bindTooltip(`${b.code}`).addTo(kartenEbene);
  }
  if (punkte.length) karte.fitBounds(L.latLngBounds(punkte.map((b) => [b.lat, b.lng])), { padding: [24, 24], maxZoom: 15 });
  else karte.setView([51.16, 10.45], 6);
}

let letzterBericht = null;

async function zeigen() {
  const { von, bis, jahr } = zeitraum();
  if (!von || !bis || von > bis) {
    meldung(box, 'fehler', t('Bitte einen gültigen Zeitraum wählen (Von vor Bis).'));
    return;
  }
  meldung(box);
  $('#von').value = von;
  $('#bis').value = bis;
  $('#von').disabled = !!jahr;
  $('#bis').disabled = !!jahr;
  history.replaceState(null, '', jahr ? `/bericht?jahr=${jahr}` : `/bericht?von=${von}&bis=${bis}`);
  $('#bericht').setAttribute('aria-busy', 'true');

  let leerungen;
  try {
    leerungen = await alleLaden(() => sb.from('emptyings').select('box_id, emptied_at, emptied_by').lte('emptied_at', bis).order('emptied_at'));
  } catch (err) {
    meldung(box, 'fehler', fehlertext(err));
    return;
  }
  const r = berichtRechnen({ ...daten, leerungen, von, bis });
  letzterBericht = r;

  const laufend = bis > heute;
  const titel = jahr ? t('Jahresbericht {jahr}', { jahr }) : t('Bericht {von} bis {bis}', { von: datum(von), bis: datum(bis) });
  document.title = `${titel} – QutîyaXeri`;
  $('#berichtTitel').textContent = titel;
  $('#berichtUnter').textContent = [
    daten.verein,
    t('Zeitraum {von} bis {bis}', { von: datum(von), bis: datum(bis) }),
    laufend ? t('Stand {datum} (Zeitraum läuft noch)', { datum: datum(heute) }) : null,
  ].filter(Boolean).join(' · ');

  $('#kennzahlen').replaceChildren(
    kennzahl(zahl(r.aktiv), laufend ? t('aktive Boxen heute') : t('aktive Boxen am Ende'), r.ohneLeerung ? tn(r.ohneLeerung, 'davon {n} ohne Leerung im Zeitraum', 'davon {n} ohne Leerung im Zeitraum') : null),
    kennzahl(zahl(r.neu), t('neu aufgestellt')),
    kennzahl(zahl(r.eingezogen), t('eingezogen')),
    kennzahl(zahl(r.leerungen), t('Leerungen')),
    kennzahl(prozent(r.puenktlich, r.leerungen), t('pünktlich geleert'), r.leerungen ? t('{p} von {n}', { p: zahl(r.puenktlich), n: zahl(r.leerungen) }) : null),
    kennzahl(zahl(r.akquiseStatus.zugesagt), t('Zusagen (Akquise)'), r.akquiseNeu ? tn(r.akquiseNeu, 'von {n} Anfrage', 'von {n} Anfragen') : null),
  );

  balkenTabelle($('#nachArt'), [t('Art'), t('Boxen')], r.nachArt.map(([art, n]) => [STANDORTE[art] || art, n]));
  balkenTabelle($('#nachOrt'), [t('Ort'), t('Boxen')], r.nachOrt);
  balkenTabelle($('#proPerson'), [t('Person'), t('Leerungen')], r.proPerson.map((p) => [t(p.name), p.anzahl]), { leerText: t('Keine Leerungen im Zeitraum.') });
  einfacheTabelle($('#puenktlich'), [
    [t('Leerungen im Zeitraum'), zahl(r.leerungen)],
    [t('pünktlich'), `${zahl(r.puenktlich)} (${prozent(r.puenktlich, r.leerungen)})`],
    [t('verspätet'), `${zahl(r.verspaetet)} (${prozent(r.verspaetet, r.leerungen)})`],
    [t('im Schnitt verspätet um'), r.verspaetet ? tn(r.schnittSpaet, '{n} Tag', '{n} Tage') : '–'],
  ]);
  einfacheTabelle($('#akquise'), [
    [t('neu eingetragen'), zahl(r.akquiseNeu)],
    [t('Angefragt'), zahl(r.akquiseStatus.angefragt)],
    [t('Später nochmal'), zahl(r.akquiseStatus.spaeter)],
    [t('Zugesagt'), zahl(r.akquiseStatus.zugesagt)],
    [t('Abgelehnt'), zahl(r.akquiseStatus.abgelehnt)],
    [t('davon zur Box geworden'), zahl(r.akquiseUmgewandelt)],
  ]);

  const liste = (eintraege) => (eintraege.length
    ? el('ul', { class: 'bericht-liste' }, eintraege.map((b) => el('li', {}, el('span', { translate: 'no' }, `${b.code} ${b.title}`), ` (${datum(b.datum)})`)))
    : el('span', { class: 'leer' }, t('keine')));
  $('#wechsel').replaceChildren(el('tbody', {},
    el('tr', {}, el('th', { scope: 'row' }, t('Neu aufgestellt ({n})', { n: r.neu })), el('td', {}, liste(r.neuListe))),
    el('tr', {}, el('th', { scope: 'row' }, t('Eingezogen ({n})', { n: r.eingezogen })), el('td', {}, liste(r.eingezogenListe))),
  ));

  $('#proBox').replaceChildren(
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col' }, t('Code')), el('th', { scope: 'col' }, t('Name')), el('th', { scope: 'col' }, t('Ort')),
      el('th', { scope: 'col', class: 'zahl' }, t('Leerungen')), el('th', { scope: 'col', class: 'zahl' }, t('pünktlich')),
      el('th', { scope: 'col' }, t('Letzte Leerung')))),
    el('tbody', {}, r.proBox.length ? r.proBox.map((b) => el('tr', { class: b.aktiv ? '' : 'eingezogen' },
      el('td', {}, b.code),
      el('td', { translate: 'no' }, b.title, b.aktiv ? '' : el('span', { class: 'hinweis-klein' }, ` (${t('eingezogen')})`)),
      el('td', {}, b.city),
      el('td', { class: `zahl${b.aktiv && !b.leerungen ? ' warnung' : ''}` }, zahl(b.leerungen)),
      el('td', { class: 'zahl' }, b.leerungen ? zahl(b.puenktlich) : '–'),
      el('td', {}, b.letzte ? datum(b.letzte) : '–')))
      : el('tr', {}, el('td', { colspan: '6', class: 'leer' }, t('Keine Boxen im Zeitraum.')))),
  );

  karteZeigen(r.karte);
  $('#fuss').textContent = t('Erstellt am {datum} mit QutîyaXeri. Gelöschte Boxen und Leerungen sind nicht enthalten.', { datum: datum(heute) });
  $('#bericht').removeAttribute('aria-busy');
}

// ---------- Export ----------

$('#drucken').addEventListener('click', () => {
  if (karte) karte.invalidateSize();
  window.print();
});

$('#csv').addEventListener('click', () => {
  const r = letzterBericht;
  if (!r) return;
  const z = [];
  z.push([$('#berichtTitel').textContent], [daten.verein || ''], [t('Zeitraum'), r.von, r.bis], []);
  z.push([t('Kennzahlen')], [t('aktive Boxen am Ende'), r.aktiv], [t('neu aufgestellt'), r.neu], [t('eingezogen'), r.eingezogen],
    [t('Leerungen'), r.leerungen], [t('pünktlich'), r.puenktlich], [t('verspätet'), r.verspaetet],
    [t('im Schnitt verspätet um (Tage)'), r.schnittSpaet], [t('aktive Boxen ohne Leerung im Zeitraum'), r.ohneLeerung], []);
  z.push([t('Aktive Boxen nach Art des Standorts')], ...r.nachArt.map(([a, n]) => [STANDORTE[a] || a, n]), []);
  z.push([t('Aktive Boxen nach Ort')], ...r.nachOrt, []);
  z.push([t('Leerungen pro Vorstandsmitglied')], ...r.proPerson.map((p) => [t(p.name), p.anzahl]), []);
  z.push([t('Akquise')], [t('neu eingetragen'), r.akquiseNeu], [t('Angefragt'), r.akquiseStatus.angefragt], [t('Später nochmal'), r.akquiseStatus.spaeter],
    [t('Zugesagt'), r.akquiseStatus.zugesagt], [t('Abgelehnt'), r.akquiseStatus.abgelehnt], [t('davon zur Box geworden'), r.akquiseUmgewandelt], []);
  z.push([t('Neu aufgestellt')], ...r.neuListe.map((b) => [b.code, b.title, b.datum]), []);
  z.push([t('Eingezogen')], ...r.eingezogenListe.map((b) => [b.code, b.title, b.datum]), []);
  z.push([t('Leerungen pro Box')], [t('Code'), t('Name'), t('Ort'), t('Art'), t('Leerungen'), t('pünktlich'), t('Letzte Leerung'), t('Status')],
    ...r.proBox.map((b) => [b.code, b.title, b.city, STANDORTE[b.location_type] || b.location_type, b.leerungen, b.puenktlich, b.letzte || '', b.aktiv ? t('aktiv') : t('eingezogen')]));

  // BOM, damit Excel Umlaute richtig liest
  const blob = new Blob(['﻿', csvZeilen(z)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: `qutiyaxeri-bericht-${r.von}_${r.bis}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});

$('#jahr').addEventListener('change', zeigen);
$('#von').addEventListener('change', zeigen);
$('#bis').addEventListener('change', zeigen);
$('#wahl').addEventListener('submit', (e) => e.preventDefault());
await zeigen();
