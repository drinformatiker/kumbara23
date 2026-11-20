require('dotenv').config();

const path = require('path');
const express = require('express');
const { SUPABASE_URL, SUPABASE_ANON_KEY } = require('./supabase');
const adminUsers = require('./routes/admin-users');
const geocode = require('./routes/geocode');
const inhalt = require('./routes/inhalt');
const datenexport = require('./routes/export');

const app = express();
const PORT = Number(process.env.PORT) || 3100;
const ROOT = path.join(__dirname, '..');

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

// Sicherheits-Header
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "font-src 'self'",
      "img-src 'self' data: https://tile.openstreetmap.org",
      `connect-src 'self' ${SUPABASE_URL}`,
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    // OSM-Kartenkacheln verlangen einen Referer; es wird nur die Domain gesendet, kein Pfad
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
  });
  next();
});

// Öffentliche Konfiguration fürs Frontend (nur URL + öffentlicher Schlüssel, nie der Secret Key)
app.get('/config.js', (req, res) => {
  res.type('application/javascript').set('Cache-Control', 'no-store');
  res.send(`window.APP_CONFIG = ${JSON.stringify({ supabaseUrl: SUPABASE_URL, supabaseKey: SUPABASE_ANON_KEY })};`);
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, zeit: new Date().toISOString() });
});

app.use('/api/admin/users', adminUsers);
app.use('/api/geocode', geocode);
app.use('/api/inhalt', inhalt);
app.use('/api/export', datenexport);

// Unbekannte API-Pfade → 404 als JSON
app.use('/api', (req, res) => {
  res.status(404).json({ fehler: 'Nicht gefunden' });
});

// Bibliotheken aus node_modules (kein CDN → keine Daten an Dritte)
app.use('/vendor/leaflet', express.static(path.join(ROOT, 'node_modules/leaflet/dist'), { maxAge: '30d' }));
app.use('/vendor/markercluster', express.static(path.join(ROOT, 'node_modules/leaflet.markercluster/dist'), { maxAge: '30d' }));
app.use('/vendor/supabase', express.static(path.join(ROOT, 'node_modules/@supabase/supabase-js/dist/umd')));
app.use('/vendor/fonts', express.static(path.join(ROOT, 'node_modules/@fontsource/atkinson-hyperlegible-next/files'), { maxAge: '30d' }));

// PWA: Manifest mit richtigem Typ, Service Worker nie aus dem Browser-Cache
app.get('/manifest.webmanifest', (req, res) => {
  res.type('application/manifest+json').sendFile(path.join(ROOT, 'public', 'manifest.webmanifest'));
});
app.get('/sw.js', (req, res) => {
  res.set('Cache-Control', 'no-cache').type('application/javascript').sendFile(path.join(ROOT, 'public', 'sw.js'));
});

// Frontend
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));

// Fehlerbehandlung: keine internen Details an den Browser
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ fehler: 'Interner Fehler. Bitte später noch einmal versuchen.' });
});

app.listen(PORT, (err) => {
  if (err) {
    console.error(
      err.code === 'EADDRINUSE'
        ? `Port ${PORT} ist schon belegt. Anderen Port in .env setzen (PORT=...).`
        : err
    );
    process.exit(1);
  }
  console.log(`QutîyaXeri läuft auf http://localhost:${PORT}`);
  if (process.env.ERINNERUNG_ZEITPLAN === 'an') {
    require('./notify').zeitplanStarten();
  }
});
