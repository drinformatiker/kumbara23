// Texte aus content/*.md (vom Verein ohne Programmieren änderbar), als HTML.
// Öffentlich (ohne Anmeldung), weil die Datenschutzerklärung immer erreichbar sein muss.
const fs = require('fs/promises');
const path = require('path');
const express = require('express');
const { markdownZuHtml } = require('../markdown');

const router = express.Router();
const ORDNER = path.join(__dirname, '..', '..', 'content');
const ERLAUBT = new Set(['datenschutz', 'einwilligung']);

async function lesen(datei) {
  try { return await fs.readFile(path.join(ORDNER, datei), 'utf8'); } catch { return null; }
}

router.get('/:name', async (req, res, next) => {
  try {
    const name = req.params.name;
    if (!ERLAUBT.has(name)) return res.status(404).json({ fehler: 'Nicht gefunden' });
    const gewuenscht = req.query.sprache === 'tr' ? 'tr' : 'de';

    let sprache = gewuenscht;
    let text = gewuenscht === 'tr' ? await lesen(`${name}.tr.md`) : null;
    if (text === null) { sprache = 'de'; text = await lesen(`${name}.md`); }
    if (text === null) return res.status(404).json({ fehler: 'Text noch nicht angelegt' });

    res.set('Cache-Control', 'no-cache');
    res.json({ sprache, html: markdownZuHtml(text) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
