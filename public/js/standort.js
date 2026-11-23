// Akquise: einen möglichen Standort anlegen oder bearbeiten (/standort?neu oder ?id=)
import { sb, $, el, meldung, beschaeftigt, fehlertext, api, anmeldungPruefen, rahmen, adresse, t } from './core.js';
import { adresseTeilen } from './adresse-teilen.js';
import { statusText } from './akquise-text.js';

const params = new URLSearchParams(location.search);
const istNeu = params.has('neu');
const id = params.get('id');
if (!istNeu && !id) location.replace('/akquise');

const { profil } = await anmeldungPruefen({ recht: 'akquise' });
const istAdmin = profil.role === 'admin';
rahmen(profil, 'akquise');
$('#inhalt').hidden = false;

const box = $('#meldung');
const form = $('#formular');
const FELDER = ['name', 'location_type', 'contact_person', 'phone', 'street', 'house_number', 'zip', 'city', 'status', 'assigned_to', 'next_contact', 'notes'];

if (params.get('gespeichert')) {
  meldung(box, 'ok', params.get('gespeichert') === 'neu' ? 'Standort eingetragen.' : 'Änderungen gespeichert.');
  history.replaceState(null, '', `/standort?id=${id}`);
}
if (document.referrer.startsWith(`${location.origin}/akquise`)) {
  $('#zurueck').href = document.referrer;
  $('#abbrechen').href = document.referrer;
}

// ---------- Daten ----------

const { data: personen } = await sb.from('profiles').select('id, full_name, active').order('full_name');
for (const p of personen || []) {
  if (p.active) $('#assigned_to').append(el('option', { value: p.id, translate: 'no' }, p.full_name || t('(ohne Namen)')));
}

let daten = null;
if (id) {
  const { data, error } = await sb.from('prospects').select('*').eq('id', id).maybeSingle();
  if (error || !data) {
    meldung(box, 'fehler', error ? fehlertext(error) : 'Diesen Eintrag gibt es nicht (mehr).');
    form.hidden = true;
    throw error || new Error('nicht gefunden');
  }
  daten = data;
}
const darfBearbeiten = istNeu || istAdmin || daten.assigned_to === profil.id;

if (istNeu) {
  document.title = t('Neuer Standort – QutîyaXeri');
  $('#titel').textContent = 'Neuer Standort';
  $('#untertitel').textContent = 'Pflichtfeld ist nur der Name. Adresse, sobald bekannt.';
  $('#assigned_to').value = profil.id;
  $('#speichern').textContent = 'Standort eintragen';
} else {
  document.title = `${daten.name} – QutîyaXeri`;
  $('#titel').textContent = daten.name;
  $('#titel').setAttribute('translate', 'no');
  $('#untertitel').textContent = adresse(daten);
  $('#statusAnzeige').hidden = false;
  $('#statusAnzeige').textContent = statusText(daten);
  $('#statusAnzeige').classList.add(`status-${daten.status}`);
  for (const f of FELDER) {
    const feld = $(`#${f}`);
    if (f === 'assigned_to' && daten.assigned_to && ![...feld.options].some((o) => o.value === daten.assigned_to)) {
      feld.append(el('option', { value: daten.assigned_to }, t('(deaktiviert)')));
    }
    feld.value = daten[f] ?? '';
  }
}

// Rechte in der Oberfläche (die Datenbank prüft selbst)
if (!darfBearbeiten) {
  for (const fs of form.querySelectorAll('fieldset')) fs.disabled = true;
  $('#nurLesen').hidden = false;
  form.querySelector('.formular-fuss').hidden = true;
} else if (!istAdmin) {
  $('#assigned_to').disabled = true;
  $('#zustaendigHinweis').textContent = istNeu ? 'Du wirst automatisch zuständig.' : 'Nur der Admin kann die Zuständigkeit ändern.';
}

// Zugesagt → In Box umwandeln (Boxen legt nur der Admin an)
if (daten?.box_id) {
  $('#boxHinweis').hidden = false;
  $('#boxLink').href = `/box?id=${daten.box_id}`;
} else if (daten?.status === 'zugesagt') {
  $('#umwandelnBereich').hidden = false;
  if (istAdmin) {
    $('#umwandeln').href = `/box?neu&akquise=${daten.id}`;
  } else {
    $('#umwandeln').hidden = true;
    $('#umwandelnText').textContent = 'Der Admin legt daraus die Spendenbox an.';
  }
}

if (istAdmin && !istNeu) {
  $('#loeschen').hidden = false;
  $('#loeschen').addEventListener('click', async () => {
    if (!confirm(t('„{name}“ wirklich löschen? Das lässt sich nicht rückgängig machen. Im Änderungsprotokoll bleibt vermerkt, wer den Eintrag gelöscht hat.', { name: daten.name }))) return;
    const { data, error } = await sb.from('prospects').delete().eq('id', id).select('id');
    if (error || !data?.length) {
      meldung(box, 'fehler', error ? fehlertext(error) : t('Dafür fehlt dir die Berechtigung.'));
      return;
    }
    location.replace(`/akquise?geloescht=${encodeURIComponent(daten.name)}`);
  });
}

// ---------- Karte ----------

const pinIcon = L.divIcon({ className: 'pin-icon', html: '<span class="pin pin-akquise"></span>', iconSize: [28, 40], iconAnchor: [14, 38] });
const karte = L.map('karte', { scrollWheelZoom: false });
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(karte);

let pin = null;
let position = daten && Number.isFinite(daten.lat) ? { lat: daten.lat, lng: daten.lng } : null;
let adresseGeaendert = false;

function hinweis(text, art = '') {
  $('#kartenHinweis').textContent = text;
  $('#kartenHinweis').className = `kartenhinweis ${art}`;
}

function setzePin(lat, lng, zoom) {
  position = { lat, lng };
  if (!pin) {
    pin = L.marker([lat, lng], { icon: pinIcon, draggable: darfBearbeiten, keyboard: true, title: t('Position'), alt: t('Position') }).addTo(karte);
    pin.on('dragend', () => {
      const p = pin.getLatLng();
      position = { lat: p.lat, lng: p.lng };
      adresseGeaendert = false;
      hinweis('Position von Hand gesetzt.');
    });
  } else {
    pin.setLatLng([lat, lng]);
  }
  karte.setView([lat, lng], zoom ?? Math.max(karte.getZoom() || 0, 17));
}

if (position) setzePin(position.lat, position.lng, 17);
else karte.setView([51.16, 10.45], 6);
new ResizeObserver(() => karte.invalidateSize()).observe($('#karte'));

if (darfBearbeiten) {
  karte.on('click', (e) => {
    setzePin(e.latlng.lat, e.latlng.lng, karte.getZoom());
    adresseGeaendert = false;
    hinweis('Position von Hand gesetzt.');
  });
}

for (const f of ['street', 'house_number', 'zip', 'city']) {
  $(`#${f}`).addEventListener('input', () => { adresseGeaendert = true; });
  if (f !== 'zip') $(`#${f}`).addEventListener('change', () => adresseSuchen({ still: true }));
}

function suchtext() {
  const strasseNr = [$('#street').value.trim(), $('#house_number').value.trim()].filter(Boolean).join(' ');
  return `${strasseNr}, ${$('#zip').value.trim()} ${$('#city').value.trim()}`;
}

let suchNr = 0;
async function adresseSuchen({ still = false } = {}) {
  if (!$('#street').value.trim() || !$('#city').value.trim()) {
    if (!still) hinweis('Bitte zuerst PLZ, Ort und Straße eintragen.', 'warnung');
    return false;
  }
  const nr = ++suchNr;
  hinweis('Suche die Adresse auf der Karte …');
  try {
    const { treffer } = await api(`/api/geocode?q=${encodeURIComponent(suchtext())}`);
    if (nr !== suchNr) return false;
    if (!treffer.length) {
      hinweis('Adresse nicht gefunden. Prüfe die Schreibweise oder tippe auf die Karte, um den Pin selbst zu setzen.', 'warnung');
      return false;
    }
    setzePin(treffer[0].lat, treffer[0].lng, 17);
    adresseGeaendert = false;
    hinweis('Adresse gefunden. Pin verschieben, falls die Position nicht genau stimmt.');
    return true;
  } catch (err) {
    if (nr === suchNr) hinweis(fehlertext(err), 'warnung');
    return false;
  }
}

$('#suchen').addEventListener('click', (e) => beschaeftigt(e.currentTarget, t('Suche …'), () => adresseSuchen()));

// PLZ → Ort
let letztePlz = daten?.zip || '';
$('#zip').addEventListener('input', async () => {
  const feld = $('#zip');
  const plz = feld.value.replace(/\D/g, '').slice(0, 5);
  if (feld.value !== plz) feld.value = plz;
  if (plz.length !== 5 || plz === letztePlz) return;
  letztePlz = plz;
  try {
    const { ort, lat, lng } = await api(`/api/geocode/plz?plz=${plz}`);
    if ($('#zip').value !== plz || !ort) return;
    $('#city').value = ort;
    if ($('#street').value.trim()) await adresseSuchen({ still: true });
    else if (!pin) karte.setView([lat, lng], 14);
  } catch { /* Ort dann von Hand */ }
});

// Komplette Adresse oder Google-Maps-Link
const LINK_TEXT = $('#linkHinweis').textContent;
function linkMeldung(text, art = '') {
  $('#linkHinweis').textContent = text || LINK_TEXT;
  $('#linkHinweis').className = art ? `link-meldung ${art}` : '';
}
function felderSetzen({ strasse, nr, plz, ort }) {
  if (plz) { $('#zip').value = plz; letztePlz = plz; }
  if (ort) $('#city').value = ort;
  if (strasse) $('#street').value = strasse;
  $('#house_number').value = nr || '';
}

async function linkUebernehmen() {
  let wert = $('#mapsLink').value.trim();
  if (!wert) { linkMeldung('Bitte zuerst eine Adresse oder einen Link einfügen.', 'warnung'); return; }
  const istLink = /^(https?:\/\/|www\.|share\.google|maps\.app\.goo\.gl|goo\.gl)/i.test(wert);
  const istKoord = /^\s*-?\d{1,2}\.\d+\s*[,;]\s*-?\d{1,3}\.\d+\s*$/.test(wert);
  if (!istLink && !istKoord) {
    const teile = adresseTeilen(wert);
    if (!teile) { linkMeldung('Darin wurde keine Adresse erkannt. Beispiel: „Max-Muster-Straße 29 A, 50667 Köln“.', 'warnung'); return; }
    felderSetzen(teile);
    linkMeldung('Adresse übernommen und aufgeteilt. Bitte kurz prüfen.', 'ok');
    adresseGeaendert = true;
    await adresseSuchen({ still: true });
    return;
  }
  if (/^(www\.|share\.google|maps\.app|goo\.gl)/i.test(wert)) wert = `https://${wert}`;
  await beschaeftigt($('#linkUebernehmen'), t('Lese Link …'), async () => {
    try {
      const d = await api(`/api/geocode/link?url=${encodeURIComponent(wert)}`);
      if (d.name && !$('#name').value.trim()) $('#name').value = d.name;
      if (d.art && istNeu) $('#location_type').value = d.art;
      if (d.lat !== null) {
        felderSetzen(d);
        setzePin(d.lat, d.lng, 18);
        adresseGeaendert = false;
        linkMeldung('Übernommen. Bitte kurz prüfen.', 'ok');
      } else {
        linkMeldung('Dieser Link enthält keine Adresse. Bitte PLZ und Straße eintragen.', 'warnung');
      }
    } catch (err) {
      linkMeldung(fehlertext(err), 'warnung');
    }
  });
}
$('#linkUebernehmen').addEventListener('click', linkUebernehmen);
$('#mapsLink').addEventListener('paste', () => setTimeout(linkUebernehmen, 0));

// ---------- Speichern ----------

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!darfBearbeiten) return;
  if (!$('#name').value.trim()) {
    $('#name').setAttribute('aria-invalid', 'true');
    $('#name').focus();
    meldung(box, 'fehler', 'Bitte einen Namen eingeben.');
    return;
  }
  $('#name').removeAttribute('aria-invalid');

  await beschaeftigt($('#speichern'), t('Speichern …'), async () => {
    if (adresseGeaendert) await adresseSuchen({ still: true });
    const zeile = {};
    for (const f of FELDER) {
      const wert = $(`#${f}`).value.trim();
      zeile[f] = wert === '' ? null : wert;
    }
    zeile.lat = position ? position.lat : null;
    zeile.lng = position ? position.lng : null;
    if (!istAdmin) {
      if (istNeu) zeile.assigned_to = profil.id;
      else delete zeile.assigned_to;
    }
    // Erledigte Anfragen brauchen keinen Kontakttermin mehr
    if (zeile.status === 'zugesagt' || zeile.status === 'abgelehnt') zeile.next_contact = null;

    const anfrage = istNeu
      ? sb.from('prospects').insert(zeile).select('id')
      : sb.from('prospects').update(zeile).eq('id', id).select('id');
    const { data, error } = await anfrage;
    if (error || !data?.length) {
      meldung(box, 'fehler', error ? fehlertext(error) : t('Nicht gespeichert: Dafür fehlt dir die Berechtigung.'));
      return;
    }
    location.replace(`/standort?id=${data[0].id}&gespeichert=${istNeu ? 'neu' : '1'}`);
  });
});

// ---------- Von der Übersichtskarte: /standort?neu&lat=…&lng=… ----------
// Pin setzen und die Adresse per Rückwärtssuche vorausfüllen (Name bleibt leer).
{
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  const inDeutschland = lat > 47 && lat < 55.5 && lng > 5.5 && lng < 15.5;
  if (istNeu && params.has('lat') && inDeutschland) {
    setzePin(lat, lng, 18);
    adresseGeaendert = false;
    hinweis('Position von der Karte übernommen. Adresse wird gesucht …');
    api(`/api/geocode/link?url=${encodeURIComponent(`${lat},${lng}`)}`)
      .then((d) => {
        felderSetzen(d);
        adresseGeaendert = false;
        hinweis(d.strasse ? 'Position von der Karte übernommen. Bitte Adresse prüfen.' : 'Position übernommen. Zu dieser Stelle wurde keine Straße gefunden, bitte Adresse eintragen.', d.strasse ? '' : 'warnung');
      })
      .catch((err) => hinweis(`${t('Position übernommen.')} ${fehlertext(err)}`, 'warnung'));
    $('#name').focus();
  }
}
