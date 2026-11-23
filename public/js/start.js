// Übersicht: Liste links (Handy: unten), Karte rechts (Handy: oben) – beide gekoppelt
import { sb, $, el, meldung, fehlertext, anmeldungPruefen, rahmen, faelligkeit, adresse, datum, STANDORTE, t, tn, locale, darf } from './core.js';
import { heute, leerungSpeichern, leerungZuruecknehmen, notizSpeichern } from './eintragen.js';
import { menueOeffnen, fensterOeffnen, hinweisZeigen } from './karten-menue.js';

const { profil } = await anmeldungPruefen();
rahmen(profil, 'start');
const istAdmin = profil.role === 'admin';

const vorname = (profil.full_name || '').split(' ')[0];
$('#gruss').textContent = vorname ? t('Hallo {name}', { name: vorname }) : t('Hallo');
$('#inhalt').hidden = false;

const box = $('#meldung');
const REIHENFOLGE = { ueberfaellig: 0, diese_woche: 1, spaeter: 2 };
const handy = window.matchMedia('(max-width: 899px)');

// ---------- Symbole ----------

const PFADE = {
  uhr: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  person: 'M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  route: 'M5 4v7a4 4 0 0 0 4 4h10M15 11l4 4-4 4',
  telefon: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z',
  oeffnen: 'M9 18l6-6-6-6',
  warn: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
};

function symbol(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'ue-symbol');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', PFADE[name]);
  svg.append(p);
  return svg;
}

// ---------- Daten ----------

const BOX_SPALTEN = 'id, code, title, location_type, street, house_number, zip, city, lat, lng, host_phone, assigned_to, assigned_name, next_due_at, due_status, today, last_emptied_at, open_problems';
const [boxenAntwort, problemAntwort] = await Promise.all([
  sb.from('boxes_overview').select(BOX_SPALTEN).eq('status', 'aktiv'),
  sb.from('box_notes')
    .select('box_id, text, created_at, boxes!inner(assigned_to, status)')
    .eq('is_problem', true)
    .eq('resolved', false)
    .eq('boxes.status', 'aktiv')
    .order('created_at', { ascending: false }),
]);

const fehler = boxenAntwort.error || problemAntwort.error;
if (fehler) {
  meldung(box, 'fehler', fehlertext(fehler));
  throw fehler;
}

const boxen = boxenAntwort.data;
// Problemtexte: Admin sieht alle, Vorstand die seiner Boxen
const problemText = new Map();
for (const p of problemAntwort.data) {
  if (!istAdmin && p.boxes.assigned_to !== profil.id) continue;
  if (!problemText.has(p.box_id)) problemText.set(p.box_id, p.text);
}

const hatPosition = (b) => Number.isFinite(b.lat) && Number.isFinite(b.lng);

// ---------- Zustand ----------

const zustand = { filter: 'alle', nurMeine: false, q: '', standort: null, gewaehlt: null };
let meine = boxen.filter((b) => b.assigned_to === profil.id);
$('#nurMeineSchalter').hidden = !meine.length;
try {
  zustand.nurMeine = meine.length > 0 && localStorage.getItem('qx-nur-meine') === '1';
} catch { /* ohne Speicher */ }
$('#nurMeine').checked = zustand.nurMeine;

// ---------- Zusammenfassung ----------

const zahl = (liste, status) => liste.filter((b) => b.due_status === status).length;
function zusammenfassungZeigen() {
  if (meine.length) {
    const teile = [];
    if (zahl(meine, 'ueberfaellig')) teile.push(t('{n} überfällig', { n: zahl(meine, 'ueberfaellig') }));
    if (zahl(meine, 'diese_woche')) teile.push(t('{n} diese Woche fällig', { n: zahl(meine, 'diese_woche') }));
    $('#zusammenfassung').textContent = teile.length
      ? tn(meine.length, 'Du bist für {n} Box zuständig, davon {teile}.', 'Du bist für {n} Boxen zuständig, davon {teile}.', { teile: teile.join(t(' und ')) })
      : tn(meine.length, 'Du bist für {n} Box zuständig. Alles im Plan.', 'Du bist für {n} Boxen zuständig. Alles im Plan.');
  } else {
    $('#zusammenfassung').textContent = tn(boxen.length, '{n} aktive Box im Verein.', '{n} aktive Boxen im Verein.');
  }
}
zusammenfassungZeigen();

if (!boxen.length) {
  $('#leer').hidden = false;
  $('#leer').replaceChildren(istAdmin
    ? el('span', {}, t('Noch keine Boxen.'), ' ', el('a', { href: '/box?neu' }, t('Erste Box anlegen')))
    : 'Noch keine Boxen. Sobald der Admin Boxen einträgt, erscheinen sie hier und auf der Karte.');
  $('#kartenbereich').hidden = true;
  document.body.classList.add('ohne-karte');
} else {
  uebersichtAufbauen();
}

function uebersichtAufbauen() {
  // ---------- Karte ----------

  const karte = L.map('karte', { scrollWheelZoom: true, zoomControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(karte);

  const gruppe = L.markerClusterGroup({
    showCoverageOnHover: false,
    maxClusterRadius: 44,
    spiderfyOnMaxZoom: true,
    iconCreateFunction: (cluster) => {
      const status = cluster.getAllChildMarkers().map((m) => m.options.status);
      const klasse = status.includes('ueberfaellig') ? 'rot' : status.includes('diese_woche') ? 'orange' : '';
      return L.divIcon({
        html: `<span class="ue-gruppe ${klasse}">${cluster.getChildCount()}</span>`,
        className: 'ue-gruppe-icon',
        iconSize: [44, 44],
      });
    },
  });
  karte.addLayer(gruppe);

  // ---------- Akquise auf der Karte (an-/abschaltbar, eigenes Symbol) ----------

  const akquiseEbene = L.layerGroup();
  const akquiseSchalter = $('#akquiseZeigen');
  let akquiseGeladen = false;

  async function akquiseLaden() {
    if (akquiseGeladen) return;
    akquiseGeladen = true;
    const { data, error } = await sb.from('prospects')
      .select('id, name, status, box_id, lat, lng, street, house_number, zip, city, next_contact')
      .in('status', ['angefragt', 'spaeter', 'zugesagt']).is('box_id', null)
      .not('lat', 'is', null);
    if (error) { meldung(box, 'fehler', fehlertext(error)); return; }
    for (const p of data || []) {
      const icon = L.divIcon({
        className: 'ue-akquise-icon',
        html: `<span class="ue-akquise-pin status-${p.status}"></span>`,
        iconSize: [26, 26], iconAnchor: [13, 13],
      });
      const STATUS = { angefragt: t('Angefragt'), spaeter: t('Später nochmal'), zugesagt: t('Zugesagt') };
      const inhalt = el('div', { class: 'ue-akquise-popup' },
        el('strong', { translate: 'no' }, p.name),
        el('span', {}, `${t('Akquise')}: ${STATUS[p.status]}`),
        el('span', {}, adresse(p)),
        el('a', { href: `/standort?id=${p.id}` }, t('Ansehen')),
      );
      L.marker([p.lat, p.lng], { icon, title: `${t('Akquise')}: ${p.name}`, alt: `${t('Akquise')}: ${p.name}`, keyboard: true, zIndexOffset: -100 })
        .bindPopup(inhalt)
        .on('contextmenu', (e) => akquiseMenue(p, e))
        .addTo(akquiseEbene);
    }
  }

  async function akquiseUmschalten() {
    if (akquiseSchalter.checked) {
      await akquiseLaden();
      akquiseEbene.addTo(karte);
    } else {
      akquiseEbene.remove();
    }
    try { localStorage.setItem('qx-akquise-karte', akquiseSchalter.checked ? '1' : '0'); } catch { /* egal */ }
  }
  try { akquiseSchalter.checked = localStorage.getItem('qx-akquise-karte') === '1'; } catch { /* egal */ }
  if (!darf(profil, 'akquise')) {
    akquiseSchalter.checked = false;
    akquiseSchalter.closest('li').hidden = true;
  }
  akquiseSchalter.addEventListener('change', akquiseUmschalten);
  if (akquiseSchalter.checked) akquiseUmschalten();

  function pinIcon(b, gewaehlt = false) {
    const f = faelligkeit(b);
    return L.divIcon({
      className: 'ue-pin-icon',
      html: `<span class="ue-pin ${f.klasse}${gewaehlt ? ' gewaehlt' : ''}">`
        + '<svg viewBox="0 0 34 44" aria-hidden="true">'
        + '<path class="ue-pin-form" d="M17 1.5C8.4 1.5 1.5 8.3 1.5 16.8 1.5 28.4 17 42.5 17 42.5S32.5 28.4 32.5 16.8C32.5 8.3 25.6 1.5 17 1.5z"/>'
        + '<circle cx="17" cy="16.5" r="10" fill="#fff"/>'
        + '<rect x="10.5" y="13" width="13" height="5" rx="2.5" fill="#17302c"/>'
        + '<rect x="11.5" y="18.6" width="11" height="1.8" rx=".9" fill="#c4912f"/>'
        + '</svg>'
        + `${b.open_problems ? '<span class="ue-pin-warn">!</span>' : ''}</span>`,
      iconSize: [34, 44],
      iconAnchor: [17, 43],
    });
  }

  const marker = new Map();
  for (const b of boxen.filter(hatPosition)) {
    const f = faelligkeit(b);
    const m = L.marker([b.lat, b.lng], {
      icon: pinIcon(b),
      status: b.due_status,
      title: `${b.title}: ${f.lang}`,
      alt: `${b.title}: ${f.lang}`,
      keyboard: true,
      riseOnHover: true,
    });
    m.on('click', () => waehlen(b.id, { quelle: 'karte' }));
    m.on('contextmenu', (e) => boxMenue(b.id, e));
    marker.set(b.id, m);
  }

  let standortPunkt = null;

  // ---------- Filter ----------

  const FILTER = [
    { id: 'alle', text: 'Alle', passt: () => true },
    { id: 'ueberfaellig', text: 'Überfällig', klasse: 'rot', passt: (b) => b.due_status === 'ueberfaellig' },
    { id: 'diese_woche', text: 'Diese Woche', klasse: 'orange', passt: (b) => b.due_status === 'diese_woche' },
    { id: 'spaeter', text: 'In Ordnung', klasse: 'gruen', passt: (b) => b.due_status === 'spaeter' },
    { id: 'probleme', text: 'Mit Problem', klasse: 'problem', passt: (b) => b.open_problems > 0 },
  ];

  function basis() {
    return zustand.nurMeine ? meine : boxen;
  }

  function filterZeigen() {
    const liste = basis();
    $('#filter').replaceChildren(...FILTER
      .filter((f) => f.id !== 'probleme' || liste.some(f.passt))
      .map((f) => el('button', {
        type: 'button',
        class: `ue-chip ${f.klasse || ''}`,
        'aria-pressed': String(zustand.filter === f.id),
        onclick: () => {
          zustand.filter = f.id;
          zustand.gewaehlt = null;
          allesZeigen({ karteAnpassen: true });
        },
      }, f.klasse && f.klasse !== 'problem' ? el('span', { class: `ue-punkt ${f.klasse}`, 'aria-hidden': 'true' }) : null,
      f.text, el('span', { class: 'ue-chip-zahl' }, String(liste.filter(f.passt).length)))));
  }

  // ---------- Liste ----------

  function entfernungKm(b) {
    if (!zustand.standort || !hatPosition(b)) return null;
    const r = 6371;
    const dLat = ((b.lat - zustand.standort.lat) * Math.PI) / 180;
    const dLng = ((b.lng - zustand.standort.lng) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2
      + Math.cos((zustand.standort.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    return 2 * r * Math.asin(Math.sqrt(a));
  }

  function kmText(km) {
    if (km === null) return '';
    return km < 1 ? `${Math.round(km * 100) * 10} m` : `${km.toLocaleString(locale, { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;
  }

  function sichtbar() {
    const f = FILTER.find((x) => x.id === zustand.filter) || FILTER[0];
    const q = zustand.q.toLowerCase();
    const liste = basis().filter(f.passt).filter((b) => !q
      || [b.title, b.code, adresse(b), b.assigned_name].join(' ').toLowerCase().includes(q));
    if (zustand.standort) {
      return liste.sort((a, b) => (entfernungKm(a) ?? 1e9) - (entfernungKm(b) ?? 1e9));
    }
    return liste.sort((a, b) => REIHENFOLGE[a.due_status] - REIHENFOLGE[b.due_status]
      || a.next_due_at.localeCompare(b.next_due_at) || a.title.localeCompare(b.title, 'de'));
  }

  function routeLink(b) {
    const ziel = hatPosition(b) ? `${b.lat},${b.lng}` : adresse(b);
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(ziel)}`;
  }

  function eintrag(b) {
    const f = faelligkeit(b);
    const km = entfernungKm(b);
    return el('li', { class: `ue-eintrag${zustand.gewaehlt === b.id ? ' gewaehlt' : ''}`, 'data-id': b.id },
      el('button', {
        type: 'button',
        class: 'ue-eintrag-haupt',
        'aria-pressed': String(zustand.gewaehlt === b.id),
        onclick: () => waehlen(b.id, { quelle: 'liste' }),
      },
      el('span', { class: 'ue-titelzeile' },
        el('span', { class: 'ue-titel' }, b.title),
        km !== null ? el('span', { class: 'ue-km' }, kmText(km)) : null),
      el('span', { class: 'ue-adresse' }, adresse(b)),
      el('span', { class: 'ue-chips' },
        el('span', { class: 'ue-marke' }, STANDORTE[b.location_type] || 'Box'),
        el('span', { class: 'ue-marke leise' }, b.code),
        b.assigned_to === profil.id ? el('span', { class: 'ue-marke meine' }, 'Meine') : null),
      el('span', { class: `ue-zeile faellig ${f.klasse}` }, symbol('uhr'), f.lang),
      el('span', { class: 'ue-zeile leise' }, symbol('person'),
        b.assigned_name ? b.assigned_name : el('em', {}, 'niemand zugewiesen')),
      b.open_problems
        ? el('span', { class: 'ue-zeile ue-problem' }, symbol('warn'),
          problemText.get(b.id) || tn(b.open_problems, '{n} offenes Problem', '{n} offene Probleme'))
        : null,
      !hatPosition(b) ? el('span', { class: 'ue-zeile leise' }, 'Noch keine Position, nicht auf der Karte') : null),
      el('div', { class: 'ue-aktionen' },
        el('a', { class: 'ue-route', href: routeLink(b), target: '_blank', rel: 'noopener noreferrer' }, symbol('route'), 'Route'),
        b.host_phone
          ? el('a', { class: 'ue-icon', href: `tel:${b.host_phone.replace(/[^\d+]/g, '')}`, 'aria-label': t('{name} anrufen', { name: b.title }), title: 'Anrufen' }, symbol('telefon'))
          : null,
        el('a', { class: 'ue-oeffnen', href: `/box?id=${b.id}` }, 'Öffnen', symbol('oeffnen'))),
    );
  }

  function allesZeigen({ karteAnpassen = false } = {}) {
    filterZeigen();
    const liste = sichtbar();
    $('#liste').replaceChildren(...liste.map(eintrag));
    $('#leer').hidden = liste.length > 0;
    $('#leer').textContent = 'Keine Box passt zu Suche und Filter.';

    // Karte: nur sichtbare Boxen
    gruppe.clearLayers();
    gruppe.addLayers(liste.filter(hatPosition).map((b) => marker.get(b.id)));
    if (karteAnpassen) karteEinpassen(liste);
    auswahlZeigen();
  }

  function karteEinpassen(liste) {
    const punkte = liste.filter(hatPosition).map((b) => [b.lat, b.lng]);
    if (zustand.standort) punkte.push([zustand.standort.lat, zustand.standort.lng]);
    if (punkte.length) karte.fitBounds(punkte, { padding: [40, 40], maxZoom: 15 });
    else karte.setView([51.16, 10.45], 6);
  }

  // ---------- Auswahl ----------

  function waehlen(id, { quelle }) {
    const alt = zustand.gewaehlt;
    zustand.gewaehlt = alt === id && quelle === 'liste' ? null : id;
    if (alt && marker.has(alt)) marker.get(alt).setIcon(pinIcon(boxen.find((b) => b.id === alt))).setZIndexOffset(0);

    for (const li of $('#liste').children) {
      const an = li.dataset.id === zustand.gewaehlt;
      li.classList.toggle('gewaehlt', an);
      li.querySelector('.ue-eintrag-haupt')?.setAttribute('aria-pressed', String(an));
    }
    auswahlZeigen();
    if (!zustand.gewaehlt) return;

    const b = boxen.find((x) => x.id === id);
    const m = marker.get(id);
    if (m) {
      const hervorheben = () => m.setIcon(pinIcon(b, true)).setZIndexOffset(1000);
      if (quelle === 'liste') {
        gruppe.zoomToShowLayer(m, () => {
          karte.flyTo([b.lat, b.lng], Math.max(karte.getZoom(), 16), { duration: 0.6 });
          hervorheben();
        });
        if (handy.matches) $('#kartenbereich').scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        hervorheben();
      }
    }
    if (quelle === 'karte' && !handy.matches) {
      $(`#liste li[data-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  // Handy: kurze Info unten auf der Karte, statt die Seite wegzuscrollen
  function auswahlZeigen() {
    const feld = $('#auswahl');
    const b = boxen.find((x) => x.id === zustand.gewaehlt);
    if (!b) { feld.hidden = true; return; }
    const f = faelligkeit(b);
    feld.replaceChildren(
      el('button', { type: 'button', class: 'ue-auswahl-zu', 'aria-label': 'Auswahl schließen', onclick: () => waehlen(b.id, { quelle: 'liste' }) }, '×'),
      el('strong', {}, b.title),
      el('span', { class: 'ue-adresse' }, adresse(b)),
      el('span', { class: `faellig ${f.klasse}` }, f.lang),
      el('div', { class: 'ue-aktionen' },
        el('a', { class: 'ue-route', href: routeLink(b), target: '_blank', rel: 'noopener noreferrer' }, symbol('route'), 'Route'),
        el('a', { class: 'ue-oeffnen', href: `/box?id=${b.id}` }, 'Öffnen', symbol('oeffnen'))),
    );
    feld.hidden = false;
  }

  karte.on('click', () => {
    if (zustand.gewaehlt) waehlen(zustand.gewaehlt, { quelle: 'liste' });
  });

  // ---------- Bedienung ----------

  let suchTimer;
  $('#suche').addEventListener('input', (e) => {
    clearTimeout(suchTimer);
    suchTimer = setTimeout(() => {
      zustand.q = e.target.value.trim();
      allesZeigen({ karteAnpassen: true });
    }, 150);
  });

  $('#nurMeine').addEventListener('change', (e) => {
    zustand.nurMeine = e.target.checked;
    try { localStorage.setItem('qx-nur-meine', zustand.nurMeine ? '1' : '0'); } catch { /* egal */ }
    zustand.gewaehlt = null;
    allesZeigen({ karteAnpassen: true });
  });

  function standortHinweis(text, mitAufheben) {
    const p = $('#standortHinweis');
    p.hidden = !text;
    p.replaceChildren(text || '', mitAufheben ? el('button', {
      type: 'button',
      class: 'textknopf klein',
      onclick: () => {
        zustand.standort = null;
        if (standortPunkt) { standortPunkt.remove(); standortPunkt = null; }
        $('#orten').setAttribute('aria-pressed', 'false');
        standortHinweis('');
        allesZeigen({ karteAnpassen: true });
      },
    }, 'Aufheben') : '');
  }

  $('#orten').setAttribute('aria-pressed', 'false');
  $('#orten').addEventListener('click', () => {
    if (!navigator.geolocation) {
      standortHinweis('Dein Gerät kann den Standort nicht bestimmen.');
      return;
    }
    standortHinweis('Standort wird bestimmt …');
    navigator.geolocation.getCurrentPosition((pos) => {
      zustand.standort = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      if (standortPunkt) standortPunkt.remove();
      standortPunkt = L.circleMarker([zustand.standort.lat, zustand.standort.lng], {
        radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1,
      }).addTo(karte).bindTooltip('Du bist hier');
      $('#orten').setAttribute('aria-pressed', 'true');
      standortHinweis('Nach Entfernung sortiert. ', true);
      allesZeigen({ karteAnpassen: true });
    }, () => {
      standortHinweis('Standort nicht verfügbar. Bitte im Browser erlauben oder später noch einmal.');
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  });

  // ---------- Rechtsklick-Menü (Handy: langes Drücken) ----------

  const kartenbereich = $('#kartenbereich');
  const kartenEl = karte.getContainer();
  let letzterZeiger = 'mouse';
  kartenEl.addEventListener('pointerdown', (e) => { letzterZeiger = e.pointerType; }, true);
  // Nur auf der Karte das Browser-Menü abschalten; Liste und Textfelder behalten es
  kartenEl.addEventListener('contextmenu', (e) => e.preventDefault());

  const alsLeiste = () => handy.matches || letzterZeiger === 'touch';
  const koord = (zahl) => zahl.toFixed(5);

  function imKartenfeld(o) {
    const r = kartenEl.getBoundingClientRect();
    return Boolean(o) && o.clientX > r.left && o.clientX < r.right && o.clientY > r.top && o.clientY < r.bottom;
  }

  // Bildschirmpunkt fürs Menü: Mausposition, bei Tastatur (ohne Koordinaten) neben dem Pin bzw. Kartenmitte
  function menuePunkt(e, element) {
    const o = e.originalEvent;
    if (imKartenfeld(o)) return { x: o.clientX, y: o.clientY };
    const z = (element || kartenEl).getBoundingClientRect();
    return element ? { x: z.right, y: z.top + z.height / 2 } : { x: z.left + z.width / 2, y: z.top + z.height / 2 };
  }

  function menueZeigen(e, element, daten) {
    e.originalEvent?.preventDefault();
    const { x, y } = menuePunkt(e, element);
    menueOeffnen({ container: kartenbereich, x, y, unten: alsLeiste(), karte, ausloeser: element || kartenEl, ...daten });
  }

  function boxMenue(id, e) {
    const b = boxen.find((x) => x.id === id);
    if (!b) return;
    const f = faelligkeit(b);
    const darfEintragen = istAdmin || b.assigned_to === profil.id;
    const heuteSchon = Boolean(b.last_emptied_at) && b.last_emptied_at === b.today;
    let hinweis = null;
    if (!darfEintragen) {
      hinweis = b.assigned_name
        ? t('Eintragen kann nur {name} (zuständig) oder der Admin.', { name: b.assigned_name })
        : t('Eintragen kann nur der Admin, die Box ist niemandem zugewiesen.');
    }
    menueZeigen(e, marker.get(id)?.getElement(), {
      kopf: { titel: b.title, zeilen: [{ text: `${b.code} · ${adresse(b)}`, uebersetzen: false }, { text: f.lang, klasse: `faellig ${f.klasse}` }] },
      hinweis,
      eintraege: [
        { text: heuteSchon ? t('Heute schon geleert') : t('Jetzt geleert'), betont: true, aus: !darfEintragen || heuteSchon, aktion: () => leerungEintragen(b, heute()) },
        { text: t('Geleert an anderem Tag …'), aus: !darfEintragen, aktion: () => andererTag(b) },
        { text: t('Problem melden / Notiz …'), aus: !darfEintragen, aktion: () => notizFenster(b) },
        { text: t('Route'), href: routeLink(b), extern: true },
        b.host_phone ? { text: t('Anrufen'), href: `tel:${b.host_phone.replace(/[^\d+]/g, '')}` } : null,
        { text: t('Box öffnen'), href: `/box?id=${b.id}` },
      ],
    });
  }

  function akquiseMenue(p, e) {
    const STATUS = { angefragt: t('Angefragt'), spaeter: t('Später nochmal'), zugesagt: t('Zugesagt') };
    menueZeigen(e, e.target?.getElement?.(), {
      kopf: { titel: p.name, zeilen: [`${t('Akquise')}: ${STATUS[p.status] || ''}`, { text: adresse(p), uebersetzen: false }] },
      eintraege: [
        { text: t('Öffnen'), href: `/standort?id=${p.id}`, betont: true },
        { text: t('Route'), href: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${p.lat},${p.lng}`)}`, extern: true },
      ],
    });
  }

  function freiMenue(e) {
    const latlng = imKartenfeld(e.originalEvent) ? e.latlng : karte.getCenter();
    const lat = koord(latlng.lat);
    const lng = koord(latlng.lng);
    menueZeigen(e, null, {
      kopf: { titel: t('Diese Stelle'), zeilen: [{ text: `${lat}, ${lng}`, uebersetzen: false }] },
      eintraege: [
        istAdmin ? { text: t('Neue Box hier anlegen'), href: `/box?neu&lat=${lat}&lng=${lng}`, betont: true } : null,
        darf(profil, 'akquise') ? { text: t('Neuen Standort hier vorschlagen'), href: `/standort?neu&lat=${lat}&lng=${lng}`, betont: !istAdmin } : null,
        karte.getZoom() < karte.getMaxZoom()
          ? { text: t('Hier hineinzoomen'), aktion: () => karte.setView(latlng, Math.min(karte.getZoom() + 2, karte.getMaxZoom())) }
          : null,
      ],
    });
  }

  karte.on('contextmenu', freiMenue);

  // Tastatur: Kontextmenü-Taste oder Umschalt+F10 auf einem Pin, einer Raute oder der Karte
  kartenEl.addEventListener('keydown', (e) => {
    if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return;
    e.preventDefault();
    const ziel = e.target;
    for (const [id, m] of marker) {
      if (m.getElement() === ziel) { boxMenue(id, { target: m }); return; }
    }
    let raute = null;
    akquiseEbene.eachLayer((m) => { if (m.getElement() === ziel) raute = m; });
    if (raute) { raute.fire('contextmenu', { target: raute }); return; }
    if (ziel === kartenEl) freiMenue({ latlng: karte.getCenter() });
  });
  gruppe.on('clustercontextmenu', (e) => {
    menueZeigen(e, e.layer.getElement?.(), {
      kopf: { titel: tn(e.layer.getChildCount(), '{n} Box', '{n} Boxen') },
      eintraege: [{ text: t('Hier hineinzoomen'), betont: true, aktion: () => e.layer.zoomToBounds({ padding: [40, 40] }) }],
    });
  });

  // Nach dem Eintragen: Box neu laden → Pin, Liste, Zähler und Zusammenfassung aktualisieren
  async function boxNeuLaden(id) {
    const { data, error } = await sb.from('boxes_overview').select(BOX_SPALTEN).eq('id', id).maybeSingle();
    if (error || !data) return;
    const i = boxen.findIndex((x) => x.id === id);
    if (i >= 0) boxen[i] = data;
    meine = boxen.filter((x) => x.assigned_to === profil.id);
    if (!data.open_problems) problemText.delete(id);
    const m = marker.get(id);
    if (m) {
      const f = faelligkeit(data);
      m.options.status = data.due_status;
      m.options.title = `${data.title}: ${f.lang}`;
      m.options.alt = m.options.title;
      m.setIcon(pinIcon(data, zustand.gewaehlt === id));
      m.getElement()?.setAttribute('title', m.options.title);
      gruppe.refreshClusters(m);
    }
    zusammenfassungZeigen();
    allesZeigen();
  }

  const rueckmeldung = (art, text, extra) => hinweisZeigen(kartenbereich, art, text, extra);

  async function leerungEintragen(b, tag, notiz = '') {
    const r = await leerungSpeichern(sb, { boxId: b.id, tag, notiz, profilId: profil.id });
    if (!r.ok) {
      rueckmeldung(r.art, r.text ? t(r.text, { datum: datum(tag) }) : fehlertext(r.error));
      return;
    }
    await boxNeuLaden(b.id);
    const text = tag === heute()
      ? t('Leerung eingetragen: {name}', { name: b.title })
      : t('Leerung vom {datum} eingetragen: {name}', { datum: datum(tag), name: b.title });
    rueckmeldung('ok', text, {
      rueckgaengig: async () => {
        const z = await leerungZuruecknehmen(sb, r.id);
        if (!z.ok) { rueckmeldung('fehler', z.text ? t(z.text) : fehlertext(z.error)); return; }
        await boxNeuLaden(b.id);
        rueckmeldung('ok', t('Leerung zurückgenommen.'));
      },
    });
  }

  async function andererTag(b) {
    const werte = await fensterOeffnen({
      titel: b.title,
      text: t('Wann wurde die Box geleert?'),
      felder: [
        { typ: 'datum', name: 'tag', label: t('Datum der Leerung'), max: heute(), wert: heute(), pflicht: true },
        { typ: 'text', name: 'notiz', label: t('Anmerkung (optional)') },
      ],
      knopf: t('Leerung eintragen'),
    });
    if (!werte) return;
    if (werte.tag > heute()) { rueckmeldung('fehler', t('Das Datum darf nicht in der Zukunft liegen.')); return; }
    await leerungEintragen(b, werte.tag, werte.notiz);
  }

  async function notizFenster(b) {
    const werte = await fensterOeffnen({
      titel: b.title,
      felder: [
        { typ: 'mehrzeilig', name: 'text', label: t('Notiz'), pflicht: true },
        { typ: 'haken', name: 'problem', label: t('Das ist ein Problem (z. B. Box beschädigt, Laden geschlossen)') },
      ],
      knopf: t('Speichern'),
    });
    if (!werte?.text) return;
    const r = await notizSpeichern(sb, { boxId: b.id, text: werte.text, istProblem: werte.problem, profilId: profil.id });
    if (!r.ok) { rueckmeldung('fehler', r.text ? t(r.text) : fehlertext(r.error)); return; }
    if (werte.problem) {
      problemText.set(b.id, werte.text);
      await boxNeuLaden(b.id);
    }
    rueckmeldung('ok', werte.problem ? t('Problem gespeichert.') : t('Notiz gespeichert.'));
  }

  // Karte an ihre echte Größe anpassen (Layout steht erst nach dem ersten Zeichnen fest)
  let ersteGroesse = true;
  let groesseTimer;
  new ResizeObserver(() => {
    karte.invalidateSize();
    // Fehlende Kacheln für die neue Größe nachladen
    clearTimeout(groesseTimer);
    groesseTimer = setTimeout(() => { karte.invalidateSize(); karte.fire('moveend'); }, 150);
    if (ersteGroesse) {
      ersteGroesse = false;
      karteEinpassen(sichtbar());
    }
  }).observe($('#karte'));

  allesZeigen({ karteAnpassen: true });
}
