import { sb, $, el, meldung, fehlertext, anmeldungPruefen, rahmen, faelligkeit, adresse } from './core.js';

const { profil } = await anmeldungPruefen();
rahmen(profil, 'start');
const istAdmin = profil.role === 'admin';

const vorname = (profil.full_name || '').split(' ')[0];
$('#gruss').textContent = vorname ? `Hallo ${vorname}` : 'Hallo';
$('#inhalt').hidden = false;

const box = $('#meldung');
const ANZAHL = 5;
const REIHENFOLGE = { ueberfaellig: 0, diese_woche: 1, spaeter: 2 };

// ---------- Daten ----------

const [boxenAntwort, problemAntwort, personenAntwort] = await Promise.all([
  sb.from('boxes_overview')
    .select('id, code, title, street, house_number, zip, city, lat, lng, assigned_to, assigned_name, next_due_at, due_status, today, last_emptied_at, open_problems')
    .eq('status', 'aktiv'),
  sb.from('box_notes')
    .select('id, text, created_at, author_id, box_id, boxes!inner(title, code, assigned_to, status)')
    .eq('is_problem', true)
    .eq('resolved', false)
    .eq('boxes.status', 'aktiv')
    .order('created_at', { ascending: false }),
  sb.from('profiles').select('id, full_name'),
]);

const fehler = boxenAntwort.error || problemAntwort.error;
if (fehler) {
  meldung(box, 'fehler', fehlertext(fehler));
  throw fehler;
}
const boxen = boxenAntwort.data;
const namen = new Map((personenAntwort.data || []).map((p) => [p.id, p.full_name || '(ohne Namen)']));
const meine = boxen.filter((b) => b.assigned_to === profil.id);

// ---------- Zusammenfassung ----------

if (!boxen.length) {
  $('#ohneBoxen').hidden = false;
  $('#ohneBoxenText').replaceChildren(istAdmin
    ? el('span', {}, 'Leg die erste Box unter ', el('a', { href: '/box?neu' }, 'Box anlegen'), ' an. Dann erscheinen hier die Karte und die nächsten Leerungen.')
    : 'Sobald der Admin Boxen einträgt, erscheinen hier die Karte und die nächsten Leerungen.');
} else {
  dashboardAufbauen();
}

function dashboardAufbauen() {

  const zahl = (status, liste = boxen) => liste.filter((b) => b.due_status === status).length;
  const ueber = zahl('ueberfaellig');
  const woche = zahl('diese_woche');
  const ok = zahl('spaeter');

  if (meine.length) {
    const meineUeber = zahl('ueberfaellig', meine);
    const meineWoche = zahl('diese_woche', meine);
    const teile = [];
    if (meineUeber) teile.push(`${meineUeber} überfällig`);
    if (meineWoche) teile.push(`${meineWoche} diese Woche fällig`);
    $('#zusammenfassung').textContent = `Du bist für ${meine.length} ${meine.length === 1 ? 'Box' : 'Boxen'} zuständig${teile.length ? `, davon ${teile.join(' und ')}.` : '. Alles im Plan.'}`;
  } else {
    $('#zusammenfassung').textContent = `${boxen.length} aktive ${boxen.length === 1 ? 'Box' : 'Boxen'} im Verein.`;
  }

  const zaehler = $('#zaehler');
  zaehler.replaceChildren(
    ...[
      ['ueberfaellig', 'rot', ueber, 'überfällig'],
      ['diese_woche', 'orange', woche, 'diese Woche'],
      ['spaeter', 'gruen', ok, 'in Ordnung'],
    ].map(([status, klasse, n, text]) => el('li', {},
      el('a', { class: `zaehl ${klasse}${n ? '' : ' null'}`, href: `/boxen?faellig=${status}` },
        el('span', { class: 'zaehl-zahl' }, String(n)),
        el('span', { class: 'zaehl-text' }, text),
      ),
    )),
  );
  zaehler.hidden = false;
  $('#dashboard').hidden = false;

  // ---------- Hilfen ----------

  function mapsLink(b) {
    const ziel = Number.isFinite(b.lat) ? `${b.lat},${b.lng}` : adresse(b);
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ziel)}`;
  }

  function routeLink(b) {
    return el('a', { class: 'route', href: mapsLink(b), target: '_blank', rel: 'noopener noreferrer' }, 'In Google Maps öffnen');
  }

  const nachFaelligkeit = (a, b) =>
    REIHENFOLGE[a.due_status] - REIHENFOLGE[b.due_status] || a.next_due_at.localeCompare(b.next_due_at);

  // ---------- Nächste Leerungen ----------

  const nurMeine = $('#nurMeine');
  $('#nurMeineSchalter').hidden = !meine.length;
  try {
    nurMeine.checked = meine.length > 0 && localStorage.getItem('qx-nur-meine') === '1';
  } catch { /* ohne Speicher geht es auch */ }

  function naechsteZeigen() {
    const quelle = nurMeine.checked ? meine : boxen;
    const liste = [...quelle].sort(nachFaelligkeit).slice(0, ANZAHL);
    $('#naechste').replaceChildren(...liste.map((b) => {
      const f = faelligkeit(b);
      return el('li', { class: 'naechste-zeile' },
        el('span', { class: `ampel ${f.klasse}`, 'aria-hidden': 'true' }),
        el('div', { class: 'naechste-haupt' },
          el('a', { class: 'naechste-titel', href: `/box?id=${b.id}` }, b.title),
          el('span', { class: 'naechste-info' }, adresse(b)),
          el('span', { class: 'naechste-info' },
            b.assigned_name || el('em', {}, 'niemand zugewiesen'),
            b.assigned_to === profil.id ? ' (du)' : ''),
          el('span', { class: `faellig ${f.klasse}` }, f.lang),
          b.open_problems ? el('span', { class: 'problem' }, b.open_problems === 1 ? '1 offenes Problem' : `${b.open_problems} offene Probleme`) : null,
          routeLink(b),
        ),
      );
    }));
    $('#naechste').hidden = !liste.length;
    $('#naechsteLeer').hidden = liste.length > 0;
    $('#naechsteLeer').textContent = 'Keine Boxen.';
  }

  nurMeine.addEventListener('change', () => {
    try { localStorage.setItem('qx-nur-meine', nurMeine.checked ? '1' : '0'); } catch { /* egal */ }
    naechsteZeigen();
  });
  naechsteZeigen();

  // ---------- Karte ----------

  const karte = L.map('karte', { scrollWheelZoom: false });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(karte);

  const mitPosition = boxen.filter((b) => Number.isFinite(b.lat) && Number.isFinite(b.lng));
  const punkte = [];
  // Überfällige zuletzt zeichnen, damit sie oben liegen
  for (const b of [...mitPosition].sort((x, y) => REIHENFOLGE[y.due_status] - REIHENFOLGE[x.due_status])) {
    const f = faelligkeit(b);
    const icon = L.divIcon({
      className: 'kartenpunkt-icon',
      html: `<span class="kartenpunkt ${f.klasse}${b.open_problems ? ' mit-problem' : ''}"></span>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13],
      popupAnchor: [0, -12],
    });
    const popup = el('div', { class: 'kartenpopup' },
      el('a', { class: 'naechste-titel', href: `/box?id=${b.id}` }, b.title),
      el('span', {}, adresse(b)),
      el('span', { class: `faellig ${f.klasse}` }, f.lang),
      el('span', { class: 'naechste-info' }, b.assigned_name || 'niemand zugewiesen'),
      b.open_problems ? el('span', { class: 'problem' }, b.open_problems === 1 ? '1 offenes Problem' : `${b.open_problems} offene Probleme`) : null,
      routeLink(b),
    );
    L.marker([b.lat, b.lng], { icon, title: `${b.title}: ${f.lang}`, alt: `${b.title}: ${f.lang}`, keyboard: true })
      .bindPopup(popup)
      .addTo(karte);
    punkte.push([b.lat, b.lng]);
  }

  if (punkte.length) {
    karte.fitBounds(punkte, { padding: [30, 30], maxZoom: 15 });
  } else {
    karte.setView([51.16, 10.45], 6);
  }
  setTimeout(() => karte.invalidateSize(), 0);

  const ohne = boxen.length - mitPosition.length;
  if (ohne) {
    $('#ohnePosition').hidden = false;
    $('#ohnePosition').textContent = `${ohne} ${ohne === 1 ? 'Box hat' : 'Boxen haben'} noch keine Position und ${ohne === 1 ? 'fehlt' : 'fehlen'} auf der Karte.`;
  }

  // ---------- Offene Probleme ----------
  // Admin sieht alle, Vorstand die seiner eigenen Boxen

  const probleme = problemAntwort.data.filter((p) => istAdmin || p.boxes.assigned_to === profil.id);
  if (probleme.length) {
    $('#probleme').hidden = false;
    $('#problemeTitel').textContent = probleme.length === 1 ? '1 offenes Problem' : `${probleme.length} offene Probleme`;
    $('#problemliste').replaceChildren(...probleme.map((p) => el('li', {},
      el('a', { class: 'naechste-titel', href: `/box?id=${p.box_id}#notizen` }, p.boxes.title),
      el('p', { class: 'notiz-text' }, p.text),
      el('span', { class: 'naechste-info' },
        `${namen.get(p.author_id) || 'Unbekannt'}, ${new Date(p.created_at).toLocaleDateString('de-DE')}`),
    )));
  }
}
