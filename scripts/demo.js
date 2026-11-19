// Demo-Daten zum Ausprobieren: ein Test-Vorstand und Demo-Boxen in Köln.
//   npm run demo -- anlegen    legt Konto + Boxen an, Zugang steht danach in TESTZUGANG.txt (nicht im Git)
//   npm run demo -- loeschen   entfernt alles wieder (Boxen mit Code DEMO-…, das Testkonto, TESTZUGANG.txt)
// Einträge im Änderungsprotokoll bleiben (so gewollt).

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { adminClient } = require('../src/supabase');
const { startPasswort } = require('../src/passwords');

const EMAIL = 'test-vorstand@qutiyaxeri.test';
const DATEI = path.join(__dirname, '..', 'TESTZUGANG.txt');

const tag = (d) => d.toISOString().slice(0, 10);
const vorTagen = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return tag(d); };
const vorMonaten = (m, plusTage = 0) => { const d = new Date(); d.setMonth(d.getMonth() - m); d.setDate(d.getDate() + plusTage); return tag(d); };

// [Titel, Art, Straße, Nr., PLZ, Ort, lat, lng, Fälligkeit, Test-Vorstand zuständig?, Telefon, Problem]
const BOXEN = [
  ['Kiosk Ehrenfeld', 'laden', 'Venloer Straße', '300', '50823', 'Köln', 50.9487, 6.9198, 'ueber', true, '0221 123456', null],
  ['Moschee Kalk', 'sonstiges', 'Kalker Hauptstraße', '100', '51103', 'Köln', 50.9380, 7.0060, 'ueber', false, null, 'Box ist beschädigt, Deckel lässt sich nicht mehr schließen.'],
  ['Bäckerei am Dom', 'laden', 'Hohe Straße', '12', '50667', 'Köln', 50.9344, 6.9564, 'woche', true, '0221 987654', null],
  ['Familie Demir', 'privat', 'Severinstraße', '50', '50678', 'Köln', 50.9265, 6.9590, 'woche', false, null, null],
  ['Supermarkt Nippes', 'laden', 'Neusser Straße', '200', '50733', 'Köln', 50.9585, 6.9560, 'spaeter', true, null, null],
  ['Café Deutz', 'laden', 'Deutzer Freiheit', '70', '50679', 'Köln', 50.9370, 6.9750, 'spaeter', false, '0221 555000', null],
  ['Friseur Sülz', 'laden', 'Berrenrather Straße', '200', '50937', 'Köln', 50.9220, 6.9220, 'spaeter', true, null, null],
  ['Imbiss Altstadt', 'laden', 'Heumarkt', '5', '50667', 'Köln', 50.9360, 6.9600, 'spaeter', false, null, null],
];

async function anlegen() {
  const { data: vorhanden } = await adminClient.from('profiles').select('id').eq('email', EMAIL).maybeSingle();
  if (vorhanden) throw new Error('Das Testkonto gibt es schon. Erst `npm run demo -- loeschen`.');

  const passwort = startPasswort(14);
  const { data, error } = await adminClient.auth.admin.createUser({
    email: EMAIL, password: passwort, email_confirm: true, user_metadata: { full_name: 'Test Vorstand' },
  });
  if (error) throw error;
  const id = data.user.id;
  // Erste Anmeldung ohne Passwortwechsel; keine Montags-Mails an die Test-Adresse
  const { error: pErr } = await adminClient.from('profiles')
    .update({ full_name: 'Test Vorstand', role: 'vorstand', must_change_password: false, notify_email: false })
    .eq('id', id);
  if (pErr) throw pErr;

  let nr = 1;
  for (const [titel, art, strasse, hausnr, plz, ort, lat, lng, faellig, meine, telefon, problem] of BOXEN) {
    const { data: b, error: bErr } = await adminClient.from('boxes').insert({
      code: `DEMO-${String(nr++).padStart(2, '0')}`,
      title: `Demo ${titel}`, location_type: art, host_name: null, host_phone: telefon,
      street: strasse, house_number: hausnr, zip: plz, city: ort, lat, lng,
      placed_at: vorTagen(400), interval_months: 3, assigned_to: meine ? id : null,
      status: 'aktiv', notes: 'Demo-Box zum Ausprobieren. Wird mit `npm run demo -- loeschen` entfernt.',
    }).select('id').single();
    if (bErr) throw bErr;

    const letzte = faellig === 'ueber' ? vorTagen(110) : faellig === 'woche' ? vorMonaten(3, 3) : vorTagen(15);
    const leerungen = [vorTagen(380), vorTagen(290), vorTagen(200), letzte]
      .filter((d, i, a) => a.indexOf(d) === i && d <= letzte)
      .map((d) => ({ box_id: b.id, emptied_at: d, emptied_by: meine ? id : null, note: null }));
    const { error: lErr } = await adminClient.from('emptyings').insert(leerungen);
    if (lErr) throw lErr;
    if (problem) {
      await adminClient.from('box_notes').insert({ box_id: b.id, author_id: meine ? id : null, text: problem, is_problem: true, resolved: false });
    }
  }

  fs.writeFileSync(DATEI, [
    'QutîyaXeri – Testzugang (nur zum Ausprobieren, nicht weitergeben)',
    '',
    'Adresse:  http://localhost:3100/login',
    `E-Mail:   ${EMAIL}`,
    `Passwort: ${passwort}`,
    'Rolle:    Vorstand (zuständig für 5 der 10 Demo-Boxen)',
    '',
    'Alles wieder entfernen:  npm run demo -- loeschen',
    '',
  ].join('\n'));
  console.log(`Testkonto und ${BOXEN.length} Demo-Boxen angelegt. Zugangsdaten stehen in TESTZUGANG.txt.`);
}

async function loeschen() {
  const { data: weg, error } = await adminClient.from('boxes').delete().like('code', 'DEMO-%').select('id');
  if (error) throw error;
  const { data: konto } = await adminClient.from('profiles').select('id').eq('email', EMAIL).maybeSingle();
  if (konto) await adminClient.auth.admin.deleteUser(konto.id);
  if (fs.existsSync(DATEI)) fs.unlinkSync(DATEI);
  console.log(`Gelöscht: ${weg.length} Demo-Boxen${konto ? ' und das Testkonto' : ''}.`);
}

const befehl = process.argv[2];
(befehl === 'anlegen' ? anlegen() : befehl === 'loeschen' ? loeschen() : Promise.reject(new Error('Aufruf: npm run demo -- anlegen | loeschen')))
  .catch((err) => { console.error('Abbruch:', err.message || err); process.exit(1); });

