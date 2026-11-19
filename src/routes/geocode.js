// Adresse → Koordinaten über Nominatim (OpenStreetMap).
// Läuft über den Server statt direkt aus dem Browser:
// - Nominatim-Regeln: eindeutiger User-Agent, höchstens 1 Anfrage pro Sekunde, Ergebnisse cachen
// - Datenschutz: OSM sieht nur die Adresse, nicht die IP-Adresse der Vereinsmitglieder

const express = require('express');
const { requireUser } = require('../auth');

const router = express.Router();
router.use(requireUser);

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = `qutiyaxeri/0.1 (Vereins-App${process.env.GEOCODE_CONTACT ? `; ${process.env.GEOCODE_CONTACT}` : ''})`;
const MIN_ABSTAND_MS = 1100;
const cache = new Map();
const CACHE_MAX = 500;

const ADRESS_KATEGORIEN = new Set(['place', 'building', 'highway', 'boundary']);

function abstandMeter(a, b) {
  const dy = (a.lat - b.lat) * 110540;
  const dx = (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

let warteschlange = Promise.resolve();
let letzteAnfrage = 0;

// Anfragen nacheinander und mit Abstand ausführen
function gedrosselt(fn) {
  const lauf = warteschlange.then(async () => {
    const warten = letzteAnfrage + MIN_ABSTAND_MS - Date.now();
    if (warten > 0) await new Promise((r) => setTimeout(r, warten));
    letzteAnfrage = Date.now();
    return fn();
  });
  warteschlange = lauf.catch(() => {});
  return lauf;
}

router.get('/', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 200);
    if (q.length < 3) return res.status(400).json({ fehler: 'Bitte Straße, PLZ und Ort angeben.' });

    const schluessel = q.toLowerCase();
    if (cache.has(schluessel)) return res.json({ treffer: cache.get(schluessel) });

    const url = new URL(NOMINATIM);
    url.search = new URLSearchParams({
      q,
      format: 'jsonv2',
      addressdetails: '0',
      limit: '5',
      countrycodes: 'de',
      'accept-language': 'de',
    });

    const antwort = await gedrosselt(() =>
      fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(8000) })
    );
    if (!antwort.ok) {
      return res.status(502).json({ fehler: 'Die Adresssuche antwortet gerade nicht. Setz den Pin selbst auf der Karte.' });
    }
    const daten = await antwort.json();
    const roh = (Array.isArray(daten) ? daten : []).map((d) => ({
      label: String(d.display_name || '').replace(/, Deutschland$/, ''),
      lat: Number(d.lat),
      lng: Number(d.lon),
      adresse: ADRESS_KATEGORIEN.has(d.category),
    })).filter((t) => Number.isFinite(t.lat) && Number.isFinite(t.lng));

    // Echte Adressen zuerst, dann Geschäfte o. ä. an derselben Stelle
    roh.sort((a, b) => Number(b.adresse) - Number(a.adresse));
    // Treffer, die fast am selben Ort liegen, nur einmal zeigen
    const treffer = [];
    for (const t of roh) {
      if (!treffer.some((k) => abstandMeter(k, t) < 60)) treffer.push({ label: t.label, lat: t.lat, lng: t.lng });
    }

    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(schluessel, treffer);
    res.json({ treffer });
  } catch (err) {
    if (err.name === 'TimeoutError') {
      return res.status(504).json({ fehler: 'Die Adresssuche hat zu lange gebraucht. Setz den Pin selbst auf der Karte.' });
    }
    next(err);
  }
});

module.exports = router;
