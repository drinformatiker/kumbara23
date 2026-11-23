import { sb, $, el, meldung, beschaeftigt, fehlertext, api, herunterladen, anmeldungPruefen, rahmen, faelligkeit, adresse, datum, t, tn } from './core.js';
import { aktivitaetStarten } from './box-aktivitaet.js';
import { adresseTeilen, strasseTeilen } from './adresse-teilen.js';
import { eintragElement } from './protokoll-text.js';

const params = new URLSearchParams(location.search);
const istNeu = params.has('neu');
const boxId = params.get('id');

let akquise = null;
const { profil } = await anmeldungPruefen();
const istAdmin = profil.role === 'admin';
if (istNeu && !istAdmin) location.replace('/boxen');
if (!istNeu && !boxId) location.replace('/boxen');

rahmen(profil, 'boxen');
$('#inhalt').hidden = false;

const box = $('#meldung');
const form = $('#formular');
const FELDER = ['title', 'code', 'location_type', 'host_phone', 'street', 'house_number', 'zip', 'city', 'placed_at', 'interval_months', 'assigned_to', 'notes', 'consent_date', 'consent_note'];
const PFLICHT = ['title', 'code', 'zip', 'city', 'street', 'placed_at'];

// Zurück zur Liste mit den vorherigen Filtern
if (document.referrer.startsWith(`${location.origin}/boxen`)) {
  $('#zurueck').href = document.referrer;
  $('#abbrechen').href = document.referrer;
}

if (params.get('gespeichert')) {
  const TEXTE = { neu: 'Box angelegt.', archiv: 'Box archiviert.', aktiv: 'Box ist wieder aktiv.' };
  meldung(box, 'ok', TEXTE[params.get('gespeichert')] || 'Änderungen gespeichert.');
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
  $('#status').textContent = daten.last_emptied_at ? f.lang : t('{text} (noch nie geleert)', { text: f.lang });
  const p = daten.open_problems;
  $('#problemStatus').hidden = !p;
  $('#problemStatus').textContent = tn(p, '{n} offenes Problem', '{n} offene Probleme');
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
  $('#untertitel').textContent = 'Pflichtfelder sind Name, Code und Adresse.';
  $('#code').value = await naechsterCode();
  $('#placed_at').value = heute();
  $('#interval_months').value = '3';
  $('#speichern').textContent = 'Box anlegen';

  // Aus der Akquise: zugesagten Standort als neue Box übernehmen (/box?neu&akquise=ID)
  if (params.get('akquise')) {
    const { data: a } = await sb.from('prospects').select('*').eq('id', params.get('akquise')).maybeSingle();
    if (a && !a.box_id) {
      akquise = a;
      $('#titel').textContent = t('Neue Box aus der Akquise');
      $('#untertitel').textContent = t('Übernommen aus „{name}“. Bitte prüfen, Code und Zuständigkeit festlegen und speichern.', { name: a.name });
      $('#title').value = a.name;
      $('#location_type').value = a.location_type;
      $('#host_phone').value = a.phone || '';
      for (const f of ['street', 'house_number', 'zip', 'city']) $(`#${f}`).value = a[f] || '';
      if (a.contact_person) $('#notes').value = t('Ansprechpartner: {name}', { name: a.contact_person });
      if (a.assigned_to && [...$('#assigned_to').options].some((o) => o.value === a.assigned_to)) $('#assigned_to').value = a.assigned_to;
      $('#zurueck').href = `/standort?id=${a.id}`;
      $('#zurueck').textContent = t('Zurück zur Akquise');
      $('#abbrechen').href = `/standort?id=${a.id}`;
    } else if (a?.box_id) {
      meldung(box, 'info', 'Aus diesem Standort wurde schon eine Box angelegt.');
    }
  }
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
      feld.append(el('option', { value: wert }, t('{name} (deaktiviert)', { name: daten.assigned_name || t('Unbekannt') })));
    }
    feld.value = wert ?? '';
  }
  $('#consent_given').checked = !!daten.consent_given;
  const formularLink = `/einwilligung?id=${boxId}`;
  $('#formularDrucken').href = formularLink;
  $('#hinweisDrucken').href = formularLink;
  $('#einwilligungHinweis').hidden = daten.consent_given || daten.status !== 'aktiv';
  $('#zurEinwilligung').hidden = !darfBearbeiten;
  if (istAdmin) {
    $('#auskunft').hidden = false;
    $('#auskunft').addEventListener('click', () => beschaeftigt($('#auskunft'), t('Wird erstellt …'), async () => {
      try { await herunterladen(`/api/export/box/${boxId}`); } catch (err) { meldung(box, 'fehler', fehlertext(err)); }
    }));
  }
}

// Einwilligung: Datum vorschlagen, wenn der Haken gesetzt wird
$('#consent_given').addEventListener('change', () => {
  if ($('#consent_given').checked && !$('#consent_date').value) $('#consent_date').value = heute();
});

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

// ---------- Änderungsverlauf dieser Box (nur Admin, lädt beim Aufklappen) ----------

if (!istNeu && istAdmin) {
  const verlauf = $('#aenderungsverlauf');
  verlauf.hidden = false;
  $('#verlaufLink').href = `/protokoll?box=${boxId}`;
  let geladen = false;
  verlauf.addEventListener('toggle', async () => {
    if (!verlauf.open || geladen) return;
    geladen = true;
    const [log, leute] = await Promise.all([
      sb.from('audit_log')
        .select('id, table_name, record_id, action, changed_by, changed_at, old_data, new_data')
        .or(`and(table_name.eq.boxes,record_id.eq.${boxId}),new_data->>box_id.eq.${boxId},old_data->>box_id.eq.${boxId}`)
        .order('changed_at', { ascending: false })
        .limit(30),
      sb.from('profiles').select('id, full_name, email'),
    ]);
    if (log.error) {
      $('#verlaufListeLeer').hidden = false;
      $('#verlaufListeLeer').textContent = fehlertext(log.error);
      return;
    }
    const personName = new Map((leute.data || []).map((p) => [p.id, p.full_name || p.email]));
    const namen = { person: (id) => personName.get(id) || t('Gelöschtes Konto'), box: (id) => (id === boxId ? daten.title : null) };
    $('#verlaufListe').replaceChildren(...log.data.map((e) => eintragElement(e, namen, { mitBoxLink: false })));
    $('#verlaufListeLeer').hidden = log.data.length > 0;
    $('#verlaufListe').hidden = !log.data.length;
  });
}

// ---------- Archivieren, löschen, wieder aktivieren (nur Admin) ----------

const dialog = $('#dialog');

/**
 * Zeigt eine Rückfrage. Gibt den Wert des gewählten Knopfs zurück, '' bei Abbrechen/Esc.
 * wahl: große Auswahlknöpfe mit Erklärung; knoepfe: normale Knöpfe
 */
function frage({ titel, texte = [], wahl = [], knoepfe = [] }) {
  return new Promise((fertig) => {
    const form = el('form', { method: 'dialog', class: 'dialog-inhalt' },
      el('h2', { id: 'dialogTitel' }, titel),
      ...texte.map((t) => el('p', {}, t)),
      wahl.length ? el('div', { class: 'dialog-wahl' }, ...wahl.map((w) => el('button', {
        type: 'submit', value: w.wert, class: `wahl${w.gefahr ? ' gefahr' : ''}`,
      }, el('strong', {}, w.titel), el('span', {}, w.text)))) : null,
      el('div', { class: 'dialog-fuss' },
        ...knoepfe.map((k) => el('button', { type: 'submit', value: k.wert, class: `knopf${k.gefahr ? ' gefahr' : ''}` }, k.text)),
        el('button', { type: 'submit', value: '', class: 'textknopf' }, 'Abbrechen')),
    );
    dialog.replaceChildren(form);
    dialog.returnValue = '';
    let erledigt = false;
    const ende = (wert) => {
      if (erledigt) return;
      erledigt = true;
      if (dialog.open) dialog.close(wert);
      fertig(wert);
    };
    // Wahl direkt beim Absenden auswerten (verlässlicher als nur das close-Ereignis)
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      ende(e.submitter?.value || '');
    });
    // Esc. Kein close-Ereignis benutzen: das verspätete close der vorigen Frage würde die nächste sofort schließen.
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); ende(''); }, { once: true });
    dialog.showModal();
    // Fokus auf die sichere Wahl (Abbrechen bzw. erste Option), nicht auf „Löschen“
    (form.querySelector('.wahl:not(.gefahr)') || form.querySelector('.textknopf')).focus();
  });
}

async function anzahlEintraege() {
  const [l, n] = await Promise.all([
    sb.from('emptyings').select('id', { count: 'exact', head: true }).eq('box_id', boxId),
    sb.from('box_notes').select('id', { count: 'exact', head: true }).eq('box_id', boxId),
  ]);
  return { leerungen: l.count || 0, notizen: n.count || 0 };
}

async function statusSetzen(status) {
  const { data, error } = await sb.from('boxes').update({ status }).eq('id', boxId).select('id');
  if (error || !data?.length) {
    meldung(box, 'fehler', error ? fehlertext(error) : 'Dafür fehlt dir die Berechtigung.');
    return false;
  }
  return true;
}

if (!istNeu && daten.status === 'eingezogen') {
  $('#archivHinweis').hidden = false;
  $('#archivText').textContent = `${daten.retired_at ? t('Diese Box ist archiviert (eingezogen am {datum}).', { datum: datum(daten.retired_at) }) : t('Diese Box ist archiviert.')} `
    + t('Sie erscheint nicht auf der Karte, in der Liste oder in den Erinnerungen. Leerungen und Notizen bleiben erhalten.');
  if (daten.anonymized_at) {
    $('#archivText').textContent += ' ' + t('Die Angaben zum Gastgeber wurden am {datum} anonymisiert (12 Monate nach dem Einziehen).', { datum: datum(daten.anonymized_at.slice(0, 10)) });
  } else if (daten.retired_at) {
    const [j, m, tag] = daten.retired_at.split('-').map(Number);
    const frist = new Date(Date.UTC(j + 1, m - 1, tag)).toISOString().slice(0, 10);
    $('#archivText').textContent += ' ' + t('Ab dem {datum} werden Name, Telefon und Hinweise des Gastgebers automatisch entfernt (Datenschutz).', { datum: datum(frist) });
  }
  $('#reaktivieren').hidden = !istAdmin;
  $('#zurueck').href = '/boxen?archiv=1';
  $('#zurueck').textContent = 'Archiv';
}

$('#reaktivieren').addEventListener('click', async () => {
  const ok = await frage({
    titel: 'Box wieder aktivieren?',
    texte: [t('„{name}“ erscheint dann wieder auf der Karte, in der Liste und in den Erinnerungen.', { name: daten.title })],
    knoepfe: [{ wert: 'ja', text: 'Ja, wieder aktivieren' }],
  });
  if (ok === 'ja' && await statusSetzen('aktiv')) location.replace(`/box?id=${boxId}&gespeichert=aktiv`);
});

if (!istNeu && istAdmin) {
  const archiviert = daten.status === 'eingezogen';
  $('#entfernen').hidden = false;
  $('#entfernen').textContent = archiviert ? 'Endgültig löschen …' : 'Archivieren oder löschen …';

  $('#entfernen').addEventListener('click', async () => {
    const wahl = archiviert ? 'loeschen' : await frage({
      titel: 'Box entfernen',
      texte: [t('Was soll mit „{name}“ passieren?', { name: daten.title })],
      wahl: [
        { wert: 'archiv', titel: 'Archivieren (empfohlen)', text: 'Die Box gilt als eingezogen: weg von Karte, Liste und Erinnerungen. Leerungen und Notizen bleiben erhalten. Du kannst sie jederzeit wieder aktivieren.' },
        { wert: 'loeschen', titel: 'Endgültig löschen', text: 'Die Box wird mit allen Leerungen und Notizen gelöscht. Das lässt sich nicht rückgängig machen.', gefahr: true },
      ],
    });

    if (wahl === 'archiv') {
      const ok = await frage({
        titel: 'Box archivieren?',
        texte: [t('Bist du sicher? „{name}“ wird archiviert. Du findest sie danach in der Box-Liste unter „Archiv“.', { name: daten.title })],
        knoepfe: [{ wert: 'ja', text: 'Ja, archivieren' }],
      });
      if (ok === 'ja' && await statusSetzen('eingezogen')) location.replace(`/box?id=${boxId}&gespeichert=archiv`);
    }

    if (wahl === 'loeschen') {
      const { leerungen, notizen } = await anzahlEintraege();
      const ok = await frage({
        titel: 'Wirklich endgültig löschen?',
        texte: [
          t('„{name}“ ({code}) wird mit {leerungen} und {notizen} gelöscht.', {
            name: daten.title, code: daten.code,
            leerungen: tn(leerungen, '{n} Leerung', '{n} Leerungen'), notizen: tn(notizen, '{n} Notiz', '{n} Notizen'),
          }),
          'Das kann nicht rückgängig gemacht werden. Im Änderungsprotokoll bleibt vermerkt, wer die Box gelöscht hat.',
        ],
        knoepfe: [{ wert: 'ja', text: 'Ja, endgültig löschen', gefahr: true }],
      });
      if (ok !== 'ja') return;
      const { data, error } = await sb.from('boxes').delete().eq('id', boxId).select('id');
      if (error || !data?.length) {
        meldung(box, 'fehler', error ? fehlertext(error) : 'Nicht gelöscht: Dafür fehlt dir die Berechtigung.');
        return;
      }
      location.replace(`/boxen?geloescht=${encodeURIComponent(daten.title)}`);
    }
  });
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
const startPunkt = daten || akquise;
let position = startPunkt && Number.isFinite(startPunkt.lat) ? { lat: startPunkt.lat, lng: startPunkt.lng } : null;
let adresseGeaendert = istNeu && !position;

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
  hinweis(istNeu ? 'Mit der PLZ anfangen: Ort und Karte füllen sich dann von selbst.' : 'Diese Box hat noch keine Position und erscheint nicht auf der Karte.', istNeu ? '' : 'warnung');
}
setTimeout(() => karte.invalidateSize(), 0);

if (darfBearbeiten) {
  karte.on('click', (e) => {
    setzePin(e.latlng.lat, e.latlng.lng, karte.getZoom());
    adresseGeaendert = false;
    hinweis('Position von Hand gesetzt.');
  });
}

for (const name of ['street', 'house_number', 'zip', 'city']) {
  $(`#${name}`).addEventListener('input', () => {
    adresseGeaendert = true;
    if (position) hinweis('Adresse geändert. Die Karte sucht neu, sobald du das Feld verlässt (spätestens beim Speichern).');
  });
}

function suchtext() {
  const strasseNr = [$('#street').value.trim(), $('#house_number').value.trim()].filter(Boolean).join(' ');
  return `${strasseNr}, ${$('#zip').value.trim()} ${$('#city').value.trim()}`;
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

let suchNr = 0;

// Volle Adresse auf der Karte suchen. still = automatisch ausgelöst (keine Warnung bei fehlender Straße)
async function adresseSuchen({ still = false } = {}) {
  if (!$('#street').value.trim() || !$('#city').value.trim()) {
    if (!still) hinweis('Bitte zuerst PLZ, Ort und Straße eintragen.', 'warnung');
    return;
  }
  const nr = ++suchNr;
  hinweis('Suche die Adresse auf der Karte …');
  try {
    const treffer = await geocode();
    if (nr !== suchNr) return; // inzwischen neuere Suche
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
    if (nr === suchNr) hinweis(fehlertext(err), 'warnung');
  }
}

$('#suchen').addEventListener('click', async (e) => {
  await beschaeftigt(e.currentTarget, 'Suche …', () => adresseSuchen());
});

// PLZ eingeben → Ort ausfüllen → Karte dorthin → mit Straße automatisch suchen
let letztePlz = daten ? daten.zip : '';
let plzMitte = null; // Mittelpunkt der zuletzt gesuchten PLZ (für bessere Vorschläge)
const plzHinweis = $('#plzHinweis');

function plzMeldung(text, art = '') {
  plzHinweis.hidden = !text;
  plzHinweis.textContent = text;
  plzHinweis.className = `kartenhinweis plz-hinweis ${art}`;
}

async function plzSuchen(plz) {
  plzMeldung('Suche den Ort zur PLZ …');
  try {
    const { ort, lat, lng } = await api(`/api/geocode/plz?plz=${plz}`);
    if ($('#zip').value.trim() !== plz) return; // PLZ inzwischen geändert
    if (!ort) {
      plzMeldung('Zu dieser PLZ wurde kein Ort gefunden. Bitte den Ort selbst eintragen.', 'warnung');
      return;
    }
    plzMitte = { lat, lng };
    $('#city').value = ort;
    $('#orte').replaceChildren(el('option', { value: ort }));
    $('#city').removeAttribute('aria-invalid');
    plzMeldung('');
    if ($('#street').value.trim()) {
      await adresseSuchen({ still: true });
    } else {
      if (!pin) karte.setView([lat, lng], 14);
      hinweis('Jetzt Straße und Hausnummer eintragen. Die Karte sucht dann automatisch.');
      $('#street').focus();
    }
  } catch (err) {
    if ($('#zip').value.trim() === plz) plzMeldung(fehlertext(err), 'warnung');
  }
}

$('#zip').addEventListener('input', () => {
  const feld = $('#zip');
  const nurZiffern = feld.value.replace(/\D/g, '').slice(0, 5);
  if (feld.value !== nurZiffern) feld.value = nurZiffern;
  if (nurZiffern.length === 5 && nurZiffern !== letztePlz) {
    letztePlz = nurZiffern;
    plzSuchen(nurZiffern);
  } else if (nurZiffern.length < 5) {
    letztePlz = '';
    plzMeldung('');
  }
});

// ---------- Google-Maps-Link übernehmen ----------

const linkFeld = $('#mapsLink');
const linkHinweis = $('#linkHinweis');
const LINK_TEXT = linkHinweis.textContent;
let letzterLink = '';

function linkMeldung(text, art = '') {
  linkHinweis.textContent = text || LINK_TEXT;
  linkHinweis.className = art ? `link-meldung ${art}` : '';
}

function adressfelderSetzen({ strasse, nr, plz, ort }) {
  if (plz) { $('#zip').value = plz; letztePlz = plz; }
  if (ort) $('#city').value = ort;
  if (strasse) $('#street').value = strasse;
  $('#house_number').value = nr || '';
  for (const id of ['zip', 'city', 'street']) $(`#${id}`).removeAttribute('aria-invalid');
  $('#trefferWahl').hidden = true;
  plzMeldung('');
}

const IST_LINK = /^(https?:\/\/|www\.|share\.google|maps\.app\.goo\.gl|goo\.gl)/i;
const IST_KOORD = /^\s*-?\d{1,2}\.\d+\s*[,;]\s*-?\d{1,3}\.\d+\s*$/;

async function linkUebernehmen() {
  let wert = linkFeld.value.trim();
  if (!wert) { linkMeldung('Bitte zuerst eine Adresse oder einen Link einfügen.', 'warnung'); return; }
  if (wert === letzterLink) return;
  letzterLink = wert;

  // Keine URL und keine Koordinaten → als Adresse zerlegen
  if (!IST_LINK.test(wert) && !IST_KOORD.test(wert)) {
    const teile = adresseTeilen(wert);
    if (!teile) {
      letzterLink = '';
      linkMeldung('Darin wurde keine Adresse erkannt. Beispiel: „Max-Muster-Straße 29 A, 50667 Köln“.', 'warnung');
      return;
    }
    adressfelderSetzen(teile);
    adresseGeaendert = true;
    const fehlt = [!teile.plz && 'PLZ', !teile.ort && 'Ort', !teile.nr && 'Hausnummer'].filter(Boolean);
    linkMeldung(fehlt.length ? t('Übernommen. Bitte noch ergänzen: {felder}.', { felder: fehlt.map((f) => t(f)).join(', ') }) : t('Adresse übernommen und aufgeteilt. Bitte kurz prüfen.'), fehlt.length ? 'warnung' : 'ok');
    if (teile.strasse && teile.ort) await adresseSuchen({ still: true });
    return;
  }

  if (/^(www\.|share\.google|maps\.app|goo\.gl)/i.test(wert)) wert = `https://${wert}`;
  await beschaeftigt($('#linkUebernehmen'), 'Lese Link …', async () => {
    try {
      const d = await api(`/api/geocode/link?url=${encodeURIComponent(wert)}`);
      const uebernommen = [];
      if (d.name && !$('#title').value.trim()) {
        $('#title').value = d.name;
        $('#title').removeAttribute('aria-invalid');
        uebernommen.push('Name');
      }
      if (d.art && istNeu) $('#location_type').value = d.art;

      if (d.lat !== null) {
        adressfelderSetzen(d);
        setzePin(d.lat, d.lng, 18);
        adresseGeaendert = false;
        uebernommen.push(d.strasse ? 'Adresse' : 'Ort', 'Position');
        hinweis('Position übernommen. Pin verschieben, falls sie nicht genau stimmt.');
        linkMeldung(t('Übernommen: {felder}. Bitte kurz prüfen.', { felder: uebernommen.map((f) => t(f)).join(', ') }), 'ok');
        if (!d.strasse) $('#street').focus();
        else if (!d.nr) $('#house_number').focus();
      } else {
        linkMeldung(`${d.name ? `${t('Name „{name}“ übernommen.', { name: d.name })} ` : ''}${t('Dieser Link enthält keine Adresse. Bitte PLZ und Straße eintragen. Tipp: Links aus der Google-Maps-App („Teilen“ → „Link kopieren“) enthalten meist die genaue Position.')}`, 'warnung');
        $('#zip').focus();
      }
    } catch (err) {
      letzterLink = '';
      linkMeldung(fehlertext(err), 'warnung');
    }
  });
}

if (darfBearbeiten) {
  linkFeld.addEventListener('paste', (e) => {
    // Einzeilige Felder verschlucken Zeilenumbrüche („Str. 300⏎50823“ → „Str. 30050823“) → selbst einfügen
    const text = e.clipboardData?.getData('text');
    if (text && /\n/.test(text)) {
      e.preventDefault();
      linkFeld.value = text.replace(/\s*\r?\n\s*/g, ', ').replace(/^,\s*|,\s*$/g, '').trim();
    }
    setTimeout(linkUebernehmen, 0);
  });
  linkFeld.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); linkUebernehmen(); }
  });
  linkFeld.addEventListener('input', () => { if (!linkFeld.value.trim()) { letzterLink = ''; linkMeldung(''); } });
  $('#linkUebernehmen').addEventListener('click', () => { letzterLink = ''; linkUebernehmen(); });
} else {
  $('#linkBereich').hidden = true;
}

// ---------- Vorschläge beim Tippen der Straße ----------

const strasse = $('#street');
const liste = $('#vorschlaege');
let vorschlaege = [];
let markiert = -1;
let vorschlagNr = 0;
let vorschlagTimer = null;

function listeSchliessen() {
  liste.hidden = true;
  liste.replaceChildren();
  vorschlaege = [];
  markiert = -1;
  strasse.setAttribute('aria-expanded', 'false');
  strasse.removeAttribute('aria-activedescendant');
}

function markieren(i) {
  markiert = i;
  [...liste.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === i)));
  if (i >= 0 && liste.children[i]) {
    strasse.setAttribute('aria-activedescendant', liste.children[i].id);
    liste.children[i].scrollIntoView({ block: 'nearest' });
  } else {
    strasse.removeAttribute('aria-activedescendant');
  }
}

function listeZeigen(eintraege) {
  vorschlaege = eintraege;
  markiert = -1;
  if (!eintraege.length) {
    liste.replaceChildren(el('li', { class: 'vorschlag-leer', role: 'option', 'aria-disabled': 'true' }, 'Keine Vorschläge. Einfach weitertippen.'));
  } else {
    liste.replaceChildren(...eintraege.map((v, i) => el('li', {
      id: `vorschlag-${i}`,
      role: 'option',
      'aria-selected': 'false',
      onmousedown: (e) => { e.preventDefault(); waehle(v); },
    },
    el('span', { class: 'vorschlag-haupt' }, v.nr ? `${v.strasse} ${v.nr}` : v.strasse),
    el('span', { class: 'vorschlag-info' }, [`${v.plz} ${v.ort}`.trim(), v.teil].filter(Boolean).join(', ')),
    )));
  }
  liste.hidden = false;
  strasse.setAttribute('aria-expanded', 'true');
}

function waehle(v) {
  listeSchliessen();
  adressfelderSetzen({ strasse: v.strasse, nr: v.nr, plz: v.plz, ort: v.ort });

  if (v.nr) {
    setzePin(v.lat, v.lng, 18);
    adresseGeaendert = false;
    hinweis('Adresse übernommen. Pin verschieben, falls die Position nicht genau stimmt.');
  } else {
    // Nur Straße gewählt → Hausnummer eintragen, dann sucht die Karte beim Verlassen des Felds
    adresseGeaendert = true;
    if (!pin) karte.setView([v.lat, v.lng], 17);
    hinweis('Jetzt noch die Hausnummer eintragen.');
    $('#house_number').focus();
  }
}

async function vorschlaegeHolen() {
  const q = strasse.value.trim();
  if (q.length < 3) { listeSchliessen(); return; }
  const nr = ++vorschlagNr;
  const mitte = plzMitte || position;
  const params = new URLSearchParams({ q });
  if ($('#city').value.trim()) params.set('ort', $('#city').value.trim());
  if (/^\d{5}$/.test($('#zip').value.trim())) params.set('plz', $('#zip').value.trim());
  if (mitte) { params.set('lat', mitte.lat.toFixed(4)); params.set('lng', mitte.lng.toFixed(4)); }
  try {
    const { vorschlaege: neu } = await api(`/api/geocode/vorschlag?${params}`);
    if (nr !== vorschlagNr || document.activeElement !== strasse) return;
    listeZeigen(neu);
  } catch {
    if (nr === vorschlagNr) listeSchliessen(); // ohne Vorschläge geht es auch
  }
}

if (darfBearbeiten) {
  strasse.addEventListener('input', () => {
    clearTimeout(vorschlagTimer);
    vorschlagTimer = setTimeout(vorschlaegeHolen, 300);
  });
  strasse.addEventListener('keydown', (e) => {
    if (liste.hidden || !vorschlaege.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); markieren((markiert + 1) % vorschlaege.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); markieren(markiert <= 0 ? vorschlaege.length - 1 : markiert - 1); }
    else if (e.key === 'Enter' && markiert >= 0) { e.preventDefault(); waehle(vorschlaege[markiert]); }
    else if (e.key === 'Escape') { e.preventDefault(); listeSchliessen(); }
  });
  strasse.addEventListener('blur', () => setTimeout(listeSchliessen, 150));

  // Komplette Adresse ins Straßenfeld eingefügt → aufteilen
  strasse.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text') || '';
    const teile = /\d{5}|,|\n/.test(text) ? adresseTeilen(text) : null;
    if (!teile || (!teile.plz && !teile.ort)) return;
    e.preventDefault();
    clearTimeout(vorschlagTimer);
    listeSchliessen();
    adressfelderSetzen(teile);
    adresseGeaendert = true;
    if (teile.ort) adresseSuchen({ still: true });
  });

  // „Hohe Straße 12“ ins Straßenfeld getippt → Hausnummer ins eigene Feld
  strasse.addEventListener('change', () => {
    if ($('#house_number').value.trim()) return;
    const { strasse: name, nr } = strasseTeilen(strasse.value);
    if (nr) { strasse.value = name; $('#house_number').value = nr; }
  });
}

// Straße oder Ort fertig eingegeben (Feld verlassen) → automatisch suchen
for (const name of ['street', 'house_number', 'city']) {
  $(`#${name}`).addEventListener('change', () => {
    if (adresseGeaendert && /^\d{5}$/.test($('#zip').value.trim())) adresseSuchen({ still: true });
  });
}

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
    zeile.consent_given = $('#consent_given').checked;
    if (!zeile.consent_given) zeile.consent_date = null;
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
        meldung(box, 'fehler', t('Den Code {code} gibt es schon. Bitte einen anderen wählen.', { code: zeile.code }));
      } else if (error.code === '23514' && /consent/.test(error.message)) {
        $('#consent_date').setAttribute('aria-invalid', 'true');
        meldung(box, 'fehler', 'Das Datum der Einwilligung darf nicht in der Zukunft liegen.');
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

    // Akquise-Eintrag mit der neuen Box verknüpfen
    if (istNeu && akquise) {
      await sb.from('prospects').update({ box_id: data[0].id, status: 'zugesagt', next_contact: null }).eq('id', akquise.id);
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

// ---------- Von der Übersichtskarte: /box?neu&lat=…&lng=… ----------
// Pin setzen und die Adresse per Rückwärtssuche vorausfüllen (Name bleibt leer).
{
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  const inDeutschland = lat > 47 && lat < 55.5 && lng > 5.5 && lng < 15.5;
  if (istNeu && !akquise && params.has('lat') && inDeutschland) {
    setzePin(lat, lng, 18);
    adresseGeaendert = false;
    hinweis('Position von der Karte übernommen. Adresse wird gesucht …');
    api(`/api/geocode/link?url=${encodeURIComponent(`${lat},${lng}`)}`)
      .then((d) => {
        adressfelderSetzen(d);
        adresseGeaendert = false;
        hinweis(d.strasse ? 'Position von der Karte übernommen. Bitte Adresse prüfen.' : 'Position übernommen. Zu dieser Stelle wurde keine Straße gefunden, bitte Adresse eintragen.', d.strasse ? '' : 'warnung');
      })
      .catch((err) => hinweis(`${t('Position übernommen.')} ${fehlertext(err)}`, 'warnung'));
  }
}

// ---------- Dankeschön an den Gastgeber ----------
// Letzter Dank (boxes.last_thanked_at) eintragen: Admin oder Zuständiger, nur aktive Boxen.
if (daten && daten.status === 'aktiv') {
  const dankMeldung = $('#dankMeldung');
  $('#dankBereich').hidden = false;
  $('#dankBrief').href = `/dankesbrief?id=${daten.id}`;
  $('#dankKnoepfe').hidden = !darfBearbeiten;
  $('#dankNurLesen').hidden = darfBearbeiten;
  $('#dankDatum').max = heute();

  const dankZeigen = () => {
    $('#dankStand').textContent = daten.last_thanked_at
      ? t('Zuletzt bedankt am {datum}.', { datum: datum(daten.last_thanked_at) })
      : t('Noch nie bedankt.');
    $('#dankMarke').hidden = !daten.dank_faellig;
    $('#dankDatum').value = daten.last_thanked_at || heute();
  };

  const dankSpeichern = async (knopf, tag) => {
    if (!tag) { meldung(dankMeldung, 'fehler', t('Bitte ein Datum wählen.')); return; }
    if (tag > heute()) { meldung(dankMeldung, 'fehler', t('Das Datum darf nicht in der Zukunft liegen.')); return; }
    await beschaeftigt(knopf, t('Speichern …'), async () => {
      const { data, error } = await sb.from('boxes').update({ last_thanked_at: tag }).eq('id', daten.id).select('id');
      if (error || !data?.length) {
        meldung(dankMeldung, 'fehler', error ? fehlertext(error) : t('Dafür fehlt dir die Berechtigung.'));
        return;
      }
      await statusNeuLaden();
      dankZeigen();
      $('#dankAnders').hidden = true;
      $('#dankAndersZeigen').setAttribute('aria-expanded', 'false');
      meldung(dankMeldung, 'ok', t('Dank vom {datum} eingetragen.', { datum: datum(tag) }));
    });
  };

  $('#dankHeute').addEventListener('click', (e) => dankSpeichern(e.currentTarget, heute()));
  $('#dankAndersZeigen').addEventListener('click', (e) => {
    const zu = !$('#dankAnders').hidden;
    $('#dankAnders').hidden = zu;
    e.currentTarget.setAttribute('aria-expanded', String(!zu));
    if (!zu) $('#dankDatum').focus();
  });
  $('#dankDatumSpeichern').addEventListener('click', (e) => dankSpeichern(e.currentTarget, $('#dankDatum').value));
  dankZeigen();
}
