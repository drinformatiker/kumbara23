require('dotenv').config();

const path = require('path');
const express = require('express');

const app = express();
const PORT = Number(process.env.PORT) || 3100;

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

// Einfacher Gesundheitscheck (z. B. für Hostinger oder zum Testen)
app.get('/api/health', (req, res) => {
  res.json({ ok: true, zeit: new Date().toISOString() });
});

// Unbekannte API-Pfade → 404 als JSON
app.use('/api', (req, res) => {
  res.status(404).json({ fehler: 'Nicht gefunden' });
});

// Frontend (statische Dateien)
app.use(express.static(path.join(__dirname, '..', 'public')));

// Fehlerbehandlung: keine internen Details an den Browser
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ fehler: 'Interner Fehler' });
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
  console.log(`Spendenboxen läuft auf http://localhost:${PORT}`);
});
