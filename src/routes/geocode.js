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

// Ort zu einer Postleitzahl: GET /api/geocode/plz?plz=80331
// 1. PLZ-Mittelpunkt suchen, 2. dort auf Stadtebene zurückfragen
//    (die PLZ-Suche allein liefert oft nur den Ortsteil, z. B. „Hermannstein“ statt „Wetzlar“).
const REVERSE = 'https://nominatim.openstreetmap.org/reverse';
const ORT_FELDER = ['city', 'town', 'municipality', 'village', 'hamlet'];
const plzCache = new Map();

async function nominatim(basis, params) {
  const url = new URL(basis);
  url.search = new URLSearchParams({ format: 'jsonv2', 'accept-language': 'de', ...params });
  const antwort = await gedrosselt(() =>
    fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(8000) })
  );
  if (!antwort.ok) {
    const err = new Error(`Nominatim ${antwort.status}`);
    err.status = 502;
    throw err;
  }
  return antwort.json();
}

router.get('/plz', async (req, res, next) => {
  try {
    const plz = String(req.query.plz || '').trim();
    if (!/^\d{5}$/.test(plz)) return res.status(400).json({ fehler: 'Bitte eine fünfstellige PLZ eingeben.' });
    if (plzCache.has(plz)) return res.json(plzCache.get(plz));

    const treffer = await nominatim(NOMINATIM, { postalcode: plz, countrycodes: 'de', limit: '1' });
    const t = Array.isArray(treffer) ? treffer[0] : null;
    let ergebnis = { ort: null };
    if (t && Number.isFinite(Number(t.lat))) {
      const lat = Number(t.lat);
      const lng = Number(t.lon);
      const rueck = await nominatim(REVERSE, { lat, lon: lng, zoom: '10', addressdetails: '1' });
      const adr = rueck?.address || {};
      ergebnis = { ort: ORT_FELDER.map((f) => adr[f]).find(Boolean) || null, lat, lng };
    }

    if (plzCache.size >= CACHE_MAX) plzCache.delete(plzCache.keys().next().value);
    plzCache.set(plz, ergebnis);
    res.json(ergebnis);
  } catch (err) {
    if (err.name === 'TimeoutError' || err.status === 502) {
      return res.status(502).json({ fehler: 'Die PLZ-Suche antwortet gerade nicht. Bitte den Ort selbst eintragen.' });
    }
    next(err);
  }
});

// Vorschläge beim Tippen: GET /api/geocode/vorschlag?q=Hohe Str&ort=Köln&plz=50667&lat=..&lng=..
// Nominatim verbietet Suche-beim-Tippen → dafür Photon (komoot, ebenfalls OpenStreetMap-Daten).
const PHOTON = 'https://photon.komoot.io/api/';
const vorschlagCache = new Map();
let photonKette = Promise.resolve();
let photonLetzte = 0;

function photonGedrosselt(fn) {
  const lauf = photonKette.then(async () => {
    const warten = photonLetzte + 250 - Date.now();
    if (warten > 0) await new Promise((r) => setTimeout(r, warten));
    photonLetzte = Date.now();
    return fn();
  });
  photonKette = lauf.catch(() => {});
  return lauf;
}

router.get('/vorschlag', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 120);
    const ort = String(req.query.ort || '').trim().slice(0, 80);
    const plz = String(req.query.plz || '').trim();
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (q.length < 3) return res.json({ vorschlaege: [] });

    const schluessel = [q, ort, plz].join('|').toLowerCase();
    if (vorschlagCache.has(schluessel)) return res.json({ vorschlaege: vorschlagCache.get(schluessel) });

    const url = new URL(PHOTON);
    const params = new URLSearchParams({ q: ort ? `${q} ${ort}` : q, lang: 'de', limit: '15' });
    params.append('layer', 'house');
    params.append('layer', 'street');
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      params.set('lat', String(lat));
      params.set('lon', String(lng));
    }
    url.search = params;

    const antwort = await photonGedrosselt(() =>
      fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(5000) })
    );
    if (!antwort.ok) return res.status(502).json({ fehler: 'Keine Vorschläge verfügbar.' });
    const daten = await antwort.json();

    // Nur Vorschläge, die die getippten Wörter enthalten (Photon sucht sehr unscharf)
    const norm = (t) => t.toLowerCase().replace(/ß/g, 'ss').replace(/str\.?(?=\s|$)/g, 'strasse');
    const woerter = norm(q).split(/[\s,.-]+/).filter((w) => w.length >= 2 && !/^\d/.test(w) && w !== 'strasse');

    const liste = [];
    for (const f of daten?.features || []) {
      const p = f.properties || {};
      const [lon, la] = f.geometry?.coordinates || [];
      if (p.countrycode !== 'DE' || !Number.isFinite(la) || !Number.isFinite(lon)) continue;
      const stadt = p.city || p.town || p.village || p.county || '';
      if (ort && stadt && stadt.toLowerCase() !== ort.toLowerCase()) continue;
      let strasse;
      if (p.type === 'house' && p.street && p.housenumber) strasse = `${p.street} ${p.housenumber}`;
      else if (p.type === 'street' && p.name) strasse = p.name;
      else continue;
      if (!woerter.every((w) => norm(strasse).includes(w))) continue;
      const v = {
        strasse,
        hausnummer: Boolean(p.housenumber),
        plz: p.postcode || '',
        ort: stadt,
        teil: p.district || p.locality || '',
        lat: la,
        lng: lon,
      };
      if (!liste.some((x) => x.strasse === v.strasse && x.plz === v.plz)) liste.push(v);
    }
    // Gleiche PLZ zuerst
    if (plz) liste.sort((a, b) => Number(b.plz === plz) - Number(a.plz === plz));
    const vorschlaege = liste.slice(0, 6);

    if (vorschlagCache.size >= CACHE_MAX) vorschlagCache.delete(vorschlagCache.keys().next().value);
    vorschlagCache.set(schluessel, vorschlaege);
    res.json({ vorschlaege });
  } catch (err) {
    if (err.name === 'TimeoutError') return res.status(504).json({ fehler: 'Keine Vorschläge verfügbar.' });
    next(err);
  }
});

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
