// Dankesbrief an Gastgeber drucken: ?id= (eine Box), ?ids=a,b,c (Auswahl aus der Box-Liste) oder ?dank=1 (alle mit „Dank fällig“).
// Text aus content/dankesbrief(.tr).md, Absender und Logo aus den Vereinsdaten. Jede Box = ein A4-Blatt.
import { sb, $, el, meldung, fehlertext, anmeldungPruefen, rahmen, sprache, t, tn } from './core.js';

const { profil } = await anmeldungPruefen();
rahmen(profil, 'boxen');
$('#inhalt').hidden = false;

const box = $('#meldung');
const params = new URLSearchParams(location.search);
const UUID = /^[0-9a-f-]{36}$/i;
const BOX_NAME = ['Name der Box', 'Kutunun adı'];

// ---------- Daten ----------

let abfrage = sb.from('boxes_overview').select('id, code, title, street, house_number, zip, city, status, dank_faellig').order('title');
if (params.get('id')) {
  abfrage = abfrage.eq('id', params.get('id'));
  $('#zurueck').href = `/box?id=${params.get('id')}`;
  $('#zurueck').textContent = 'Zurück zur Box';
} else if (params.get('ids')) {
  abfrage = abfrage.in('id', params.get('ids').split(',').filter((x) => UUID.test(x)).slice(0, 500));
} else {
  abfrage = abfrage.eq('status', 'aktiv').eq('dank_faellig', true);
}

const [boxenAntwort, vereinAntwort] = await Promise.all([
  abfrage,
  sb.from('verein').select('name, strasse, plz_ort, telefon, email, webseite, logo').maybeSingle(),
]);
if (boxenAntwort.error) {
  meldung(box, 'fehler', fehlertext(boxenAntwort.error));
  throw boxenAntwort.error;
}
const boxen = boxenAntwort.data || [];
const verein = vereinAntwort.data || {};

if (boxen.length > 1) {
  $('#titel').textContent = tn(boxen.length, '{n} Dankesbrief', '{n} Dankesbriefe');
  $('#untertitel').textContent = 'Jeder Brief kommt auf ein eigenes Blatt. Danach in der Liste „Alle als bedankt markieren“ oder an jeder Box „Dank erledigt“ eintragen.';
}
if (!boxen.length) {
  meldung(box, 'info', 'Keine Box gefunden, für die ein Dankesbrief fällig ist.');
  $('#drucken').disabled = true;
}

// ---------- Text ----------

const textCache = {};
async function textLaden(briefSprache) {
  if (!textCache[briefSprache]) {
    const res = await fetch(`/api/inhalt/dankesbrief?sprache=${briefSprache}`);
    if (!res.ok) throw new Error();
    textCache[briefSprache] = await res.json();
  }
  return textCache[briefSprache];
}

function ortAusPlz(plzOrt) {
  return (plzOrt || '').replace(/^\s*\d{4,5}\s*/, '').trim();
}

function heuteText(briefSprache) {
  return new Intl.DateTimeFormat(briefSprache === 'tr' ? 'tr-TR' : 'de-DE', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
}

function kopf() {
  const marke = verein.logo
    ? el('img', { class: 'brief-logo', src: verein.logo, alt: verein.name ? `Logo ${verein.name}` : 'Logo' })
    : el('span', { class: 'marke' }, el('span', { class: 'schlitz', 'aria-hidden': 'true' }), verein.name || 'QutîyaXeri');
  const absender = [verein.name, verein.strasse, verein.plz_ort, verein.telefon, verein.email, verein.webseite].filter(Boolean);
  return el('header', { class: 'brief-kopf' },
    marke,
    el('div', { class: 'brief-absender' }, ...absender.map((z) => el('span', {}, z))));
}

function blatt(b, html, briefSprache) {
  const textEl = el('div', { class: 'rechtstext brief-text' });
  textEl.innerHTML = html; // vom Server aus Markdown erzeugt und entschärft
  // [Name der Box] einsetzen
  for (const m of textEl.querySelectorAll('mark.platzhalter')) {
    if (BOX_NAME.includes(m.textContent.replace(/^\[|\]$/g, ''))) m.replaceWith(document.createTextNode(b.title));
  }
  const ruecksendezeile = [verein.name, verein.strasse, verein.plz_ort].filter(Boolean).join(' · ');
  const ort = ortAusPlz(verein.plz_ort);
  return el('article', { class: 'dankesbrief', lang: briefSprache, translate: 'no' },
    kopf(),
    el('div', { class: 'brief-anschrift' },
      ruecksendezeile ? el('span', { class: 'brief-ruecksende' }, ruecksendezeile) : null,
      el('strong', {}, b.title),
      el('span', {}, [b.street, b.house_number].filter(Boolean).join(' ')),
      el('span', {}, [b.zip, b.city].filter(Boolean).join(' '))),
    el('p', { class: 'brief-datum' }, [ort, heuteText(briefSprache)].filter(Boolean).join(', ')),
    textEl);
}

async function zeigen(briefSprache) {
  try {
    const { html } = await textLaden(briefSprache);
    $('#briefe').replaceChildren(...boxen.map((b) => blatt(b, html, briefSprache)));
  } catch {
    meldung(box, 'fehler', 'Der Text konnte nicht geladen werden. Bitte später noch einmal versuchen.');
  }
}

$('#briefSprache').value = sprache;
$('#briefSprache').addEventListener('change', () => zeigen($('#briefSprache').value));
$('#drucken').addEventListener('click', () => window.print());
if (boxen.length) await zeigen($('#briefSprache').value);
document.title = `${t('Dankesbrief')} – QutîyaXeri`;
