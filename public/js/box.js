import { sb, $, el, meldung, beschaeftigt, fehlertext, api, anmeldungPruefen, rahmen, faelligkeit, adresse } from './core.js';
import { aktivitaetStarten } from './box-aktivitaet.js';

const params = new URLSearchParams(location.search);
const istNeu = params.has('neu');
const boxId = params.get('id');

const { profil } = await anmeldungPruefen();
const istAdmin = profil.role === 'admin';
if (istNeu && !istAdmin) location.replace('/boxen');
if (!istNeu && !boxId) location.replace('/boxen');

rahmen(profil, 'boxen');
$('#inhalt').hidden = false;

const box = $('#meldung');
const form = $('#formular');
const FELDER = ['title', 'code', 'location_type', 'host_name', 'host_phone', 'street', 'zip', 'city', 'placed_at', 'interval_months', 'assigned_to', 'notes'];
const PFLICHT = ['title', 'code', 'host_name', 'street', 'zip', 'city', 'placed_at'];

// Zurück zur Liste mit den vorherigen Filtern
if (document.referrer.startsWith(`${location.origin}/boxen`)) {
  $('#zurueck').href = document.referrer;
  $('#abbrechen').href = document.referrer;
}

if (params.get('gespeichert')) {
  meldung(box, 'ok', params.get('gespeichert') === 'neu' ? 'Box angelegt.' : 'Änderungen gespeichert.');
  history.replaceState(null, '', `/box?id=${boxId}`);
}

// ---------- Daten laden ----------

const { data: personen } = await sb.from('profiles').select('id, full_name, active').order('full_name');
const namen = new Map((personen || []).map((p) => [p.id, p.full_name || '(ohne Namen)']));
for (const p of personen || []) {
  if (p.active) $('#assigned_to').append(el('option', { value: p.id }, p.full_name || '(ohne Namen)'));
}

let daten = null;
if (boxId) {
  const { data, error } = await sb.from('boxes_overview').select('*').eq('id', boxId).maybeSingle();
  if (error || !data) {
    meldung(box, 'fehler', error ? fehlertext(error) : 'Diese Box gibt es nicht (mehr).');
    form.hidden = true;
    throw error || new Error('nicht gefunden');
  }
  daten = data;
}

const darfBearbeiten = istAdmin || (daten && daten.assigned_to === profil.id);

// ---------- Formular füllen ----------

function zeigeStatus() {
  const f = faelligkeit(daten);
  $('#status').hidden = false;
  $('#status').className = `faellig gross ${f.klasse}`;
  $('#status').textContent = daten.last_emptied_at ? f.lang : `${f.lang} (noch nie geleert)`;
  const p = daten.open_problems;
  $('#problemStatus').hidden = !p;
  $('#problemStatus').textContent = p === 1 ? '1 offenes Problem' : `${p} offene Probleme`;
}

async function statusNeuLaden() {
  const { data } = await sb.from('boxes_overview').select('*').eq('id', boxId).maybeSingle();
  if (data) {
    Object.assign(daten, data);
    zeigeStatus();
  }
}

function heute() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function naechsterCode() {
  const { data } = await sb.from('boxes').select('code').ilike('code', 'BOX-%');
  const max = Math.max(0, ...(data || []).map((b) => Number(b.code.replace(/\D/g, '')) || 0));
  return `BOX-${String(max + 1).padStart(3, '0')}`;
}

if (istNeu) {
  document.title = 'Neue Box – QutîyaXeri';
  $('#titel').textContent = 'Neue Box';
  $('#untertitel').textContent = 'Pflichtfelder sind Name, Code, Gastgeber und Adresse.';
  $('#code').value = await naechsterCode();
  $('#placed_at').value = heute();
  $('#interval_months').value = '3';
  $('#speichern').textContent = 'Box anlegen';
} else {
  document.title = `${daten.title} – QutîyaXeri`;
  $('#titel').textContent = daten.title;
  $('#untertitel').textContent = `${daten.code}, ${adresse(daten)}`;
  zeigeStatus();

  for (const name of FELDER) {
    const feld = $(`#${name}`);
    const wert = daten[name];
    if (name === 'interval_months' && ![...feld.options].some((o) => o.value === String(wert))) {
      feld.append(el('option', { value: wert }, `${wert} Monate`));
    }
    if (name === 'assigned_to' && wert && ![...feld.options].some((o) => o.value === wert)) {
      feld.append(el('option', { value: wert }, `${daten.assigned_name || 'Unbekannt'} (deaktiviert)`));
    }
    feld.value = wert ?? '';
  }
}

// Rechte in der Oberfläche abbilden (die Datenbank prüft trotzdem selbst)
if (!darfBearbeiten) {
  for (const fs of form.querySelectorAll('fieldset')) fs.disabled = true;
  $('#nurLesen').hidden = false;
  $('#suchen').hidden = true;
  form.querySelector('.formular-fuss').hidden = true;
} else if (!istAdmin) {
  $('#code').disabled = true;
  $('#assigned_to').disabled = true;
  $('#zustaendigHinweis').textContent = 'Nur der Admin kann die Zuständigkeit ändern.';
}

// ---------- Leerungen und Notizen ----------

if (!istNeu) {
  aktivitaetStarten({ box: daten, profil, darfBearbeiten, namen, statusNeuLaden })
    .catch((err) => meldung(box, 'fehler', fehlertext(err)));
}

// ---------- Karte ----------

const pinIcon = L.divIcon({ className: 'pin-icon', html: '<span class="pin"></span>', iconSize: [28, 40], iconAnchor: [14, 38] });
const karte = L.map('karte', { scrollWheelZoom: false });
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(karte);

let pin = null;
let position = daten && Number.isFinite(daten.lat) ? { lat: daten.lat, lng: daten.lng } : null;
let adresseGeaendert = istNeu;

function hinweis(text, art = '') {
  const p = $('#kartenHinweis');
  p.textContent = text;
  p.className = `kartenhinweis ${art}`;
}

function setzePin(lat, lng, zoom) {
  position = { lat, lng };
  if (!pin) {
    pin = L.marker([lat, lng], { icon: pinIcon, draggable: darfBearbeiten, keyboard: true, title: 'Position der Box', alt: 'Position der Box' }).addTo(karte);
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

if (position) {
  setzePin(position.lat, position.lng, 17);
  hinweis(darfBearbeiten ? 'Stimmt die Position nicht genau? Pin verschieben oder auf die Karte tippen.' : '');
} else {
  karte.setView([51.16, 10.45], 6);
  hinweis(istNeu ? 'Nach dem Eintragen der Adresse „Adresse auf der Karte suchen“ tippen.' : 'Diese Box hat noch keine Position und erscheint nicht auf der Karte.', istNeu ? '' : 'warnung');
}
setTimeout(() => karte.invalidateSize(), 0);

if (darfBearbeiten) {
  karte.on('click', (e) => {
    setzePin(e.latlng.lat, e.latlng.lng, karte.getZoom());
    adresseGeaendert = false;
    hinweis('Position von Hand gesetzt.');
  });
}

for (const name of ['street', 'zip', 'city']) {
  $(`#${name}`).addEventListener('input', () => {
    adresseGeaendert = true;
    if (position) hinweis('Adresse geändert. Beim Speichern wird die Position neu gesucht, oder jetzt „Adresse auf der Karte suchen“ tippen.');
  });
}

function suchtext() {
  return `${$('#street').value.trim()}, ${$('#zip').value.trim()} ${$('#city').value.trim()}`;
}

async function geocode() {
  const { treffer } = await api(`/api/geocode?q=${encodeURIComponent(suchtext())}`);
  return treffer;
}

function zeigeTreffer(treffer) {
  const wahl = $('#trefferWahl');
  if (treffer.length < 2) { wahl.hidden = true; return; }
  wahl.replaceChildren(
    el('p', {}, 'Mehrere Treffer. Der erste ist gesetzt, oder wähle einen anderen:'),
    ...treffer.map((t, i) => el('button', {
      type: 'button',
      class: `treffer${i === 0 ? ' gewaehlt' : ''}`,
      onclick: (e) => {
        setzePin(t.lat, t.lng, 17);
        for (const b of wahl.querySelectorAll('.treffer')) b.classList.remove('gewaehlt');
        e.currentTarget.classList.add('gewaehlt');
        hinweis(`Gesetzt: ${t.label}`);
      },
    }, t.label)),
  );
  wahl.hidden = false;
}

$('#suchen').addEventListener('click', async (e) => {
  if (!$('#street').value.trim() || !$('#city').value.trim()) {
    hinweis('Bitte zuerst Straße und Ort eintragen.', 'warnung');
    return;
  }
  await beschaeftigt(e.currentTarget, 'Suche …', async () => {
    try {
      const treffer = await geocode();
      if (!treffer.length) {
        hinweis('Adresse nicht gefunden. Prüfe die Schreibweise oder tippe auf die Karte, um den Pin selbst zu setzen.', 'warnung');
        $('#trefferWahl').hidden = true;
        return;
      }
      setzePin(treffer[0].lat, treffer[0].lng, 17);
      adresseGeaendert = false;
      hinweis('Adresse gefunden. Pin verschieben, falls die Position nicht genau stimmt.');
      zeigeTreffer(treffer);
    } catch (err) {
      hinweis(fehlertext(err), 'warnung');
    }
  });
});

// ---------- Speichern ----------

function pruefen() {
  let erstes = null;
  for (const name of PFLICHT) {
    const feld = $(`#${name}`);
    const leer = !feld.value.trim();
    feld.toggleAttribute('aria-invalid', leer);
    if (leer) feld.setAttribute('aria-invalid', 'true');
    if (leer && !erstes) erstes = feld;
  }
  if (erstes) {
    erstes.focus();
    meldung(box, 'fehler', 'Bitte alle Pflichtfelder ausfüllen (rot markiert).');
    return false;
  }
  return true;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!darfBearbeiten || !pruefen()) return;

  await beschaeftigt($('#speichern'), 'Speichern …', async () => {
    let warnung = '';
    if (adresseGeaendert) {
      try {
        const treffer = await geocode();
        if (treffer.length) {
          setzePin(treffer[0].lat, treffer[0].lng, 17);
          adresseGeaendert = false;
        } else {
          warnung = 'Die Adresse wurde auf der Karte nicht gefunden. Bitte den Pin von Hand setzen.';
        }
      } catch {
        warnung = 'Die Adresssuche hat nicht geantwortet. Bitte den Pin von Hand setzen.';
      }
    }

    const zeile = {};
    for (const name of FELDER) {
      const wert = $(`#${name}`).value.trim();
      zeile[name] = wert === '' ? null : wert;
    }
    zeile.code = zeile.code?.toUpperCase();
    zeile.interval_months = Number(zeile.interval_months);
    zeile.lat = position ? position.lat : null;
    zeile.lng = position ? position.lng : null;
    if (!istAdmin) {
      delete zeile.code;
      delete zeile.assigned_to;
    }

    const anfrage = istNeu
      ? sb.from('boxes').insert(zeile).select('id')
      : sb.from('boxes').update(zeile).eq('id', boxId).select('id');
    const { data, error } = await anfrage;

    if (error) {
      if (error.code === '23505') {
        $('#code').setAttribute('aria-invalid', 'true');
        meldung(box, 'fehler', `Den Code ${zeile.code} gibt es schon. Bitte einen anderen wählen.`);
      } else if (error.code === '42501') {
        meldung(box, 'fehler', error.message || 'Dafür fehlt dir die Berechtigung.');
      } else {
        meldung(box, 'fehler', fehlertext(error));
      }
      return;
    }
    if (!data?.length) {
      meldung(box, 'fehler', 'Nicht gespeichert: Dafür fehlt dir die Berechtigung.');
      return;
    }

    if (warnung) {
      // Gespeichert, aber ohne passende Position → auf der Seite bleiben
      meldung(box, 'info', `Gespeichert. ${warnung}`);
      if (istNeu) history.replaceState(null, '', `/box?id=${data[0].id}`);
      return;
    }
    location.replace(`/box?id=${data[0].id}&gespeichert=${istNeu ? 'neu' : '1'}`);
  });
});
