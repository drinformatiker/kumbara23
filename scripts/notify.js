// Wöchentliche Erinnerung von Hand auslösen.
//   npm run notify -- --dry-run                 nur anzeigen, nichts senden
//   npm run notify -- --test-an=ich@example.de  alle Mails nur an diese Adresse (zum Ausprobieren)
//   npm run notify                              echter Versand (einmal pro Woche)
//   npm run notify -- --erzwingen               echter Versand, auch wenn diese Woche schon gesendet wurde
// Für den Cron-Job auf Hostinger: montags 7:00 `npm run notify` (ohne Optionen).

require('dotenv').config();
const { erinnerungSenden } = require('../src/notify');

const args = process.argv.slice(2);
const probelauf = args.includes('--dry-run') || args.includes('--probelauf');
const erzwingen = args.includes('--erzwingen');
const testAn = (args.find((a) => a.startsWith('--test-an=')) || '').split('=')[1] || '';

if (testAn && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testAn)) {
  console.error('Bitte eine gültige Adresse angeben: --test-an=name@example.de');
  process.exit(1);
}

erinnerungSenden({ probelauf, testAn, erzwingen })
  .then((r) => {
    if (r.fehler?.length) process.exit(1);
  })
  .catch((err) => {
    console.error('Abbruch:', err.message || err);
    process.exit(1);
  });
