// Wöchentliche Erinnerung von Hand auslösen.
//   npm run notify -- --dry-run                 nur anzeigen, nichts senden
//   npm run notify -- --test-an=ich@example.de  alle Mails nur an diese Adresse (zum Ausprobieren)
//   npm run notify                              echter Versand (einmal pro Woche)
//   npm run notify -- --erzwingen               echter Versand, auch wenn diese Woche schon gesendet wurde
//   npm run notify -- --dank [--dry-run|--test-an=…|--erzwingen]
//                                               jährliche Dank-Erinnerung an die Admins statt der Wochen-Mail
//   npm run notify -- --dank --wenn-faellig     nur senden, wenn der Stichtag aus den Vereinsdaten erreicht ist
//                                               (für einen täglichen Cron-Job; einmal pro Jahr über dank_laeufe)
// Für den Cron-Job auf Hostinger: montags 7:00 `npm run notify` (ohne Optionen).

require('dotenv').config();
const { erinnerungSenden, dankErinnerungSenden, dankStichtag, berlinHeute } = require('../src/notify');
const { adminClient } = require('../src/supabase');

const args = process.argv.slice(2);
const probelauf = args.includes('--dry-run') || args.includes('--probelauf');
const erzwingen = args.includes('--erzwingen');
const dank = args.includes('--dank');
const wennFaellig = args.includes('--wenn-faellig');
const testAn = (args.find((a) => a.startsWith('--test-an=')) || '').split('=')[1] || '';

if (testAn && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testAn)) {
  console.error('Bitte eine gültige Adresse angeben: --test-an=name@example.de');
  process.exit(1);
}

async function starten() {
  if (!dank) return erinnerungSenden({ probelauf, testAn, erzwingen });
  if (wennFaellig) {
    const { data, error } = await adminClient.from('verein').select('dank_datum').maybeSingle();
    if (error) throw error;
    const s = dankStichtag(data?.dank_datum, berlinHeute());
    if (!s.faellig) {
      console.log(s.stichtag ? `Stichtag ${s.stichtag} nicht erreicht (oder länger als 30 Tage vorbei). Nichts zu tun.` : 'Kein Datum für die Dank-Erinnerung eingetragen. Nichts zu tun.');
      return {};
    }
  }
  return dankErinnerungSenden({ probelauf, testAn, erzwingen });
}

starten()
  .then((r) => {
    if (r.fehler?.length) process.exit(1);
  })
  .catch((err) => {
    console.error('Abbruch:', err.message || err);
    process.exit(1);
  });
