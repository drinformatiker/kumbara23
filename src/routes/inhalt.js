// Texte aus content/*.md (vom Verein ohne Programmieren änderbar), als HTML.
// Öffentlich (ohne Anmeldung), weil die Datenschutzerklärung immer erreichbar sein muss.
const fs = require('fs/promises');
const path = require('path');
const express = require('express');
const { markdownZuHtml, esc } = require('../markdown');
const { adminClient } = require('../supabase');

const router = express.Router();
const ORDNER = path.join(__dirname, '..', '..', 'content');
const ERLAUBT = new Set(['datenschutz', 'einwilligung', 'dankesbrief']);

// Platzhalter in den Texten → Feld in der Tabelle „verein“ (vom Admin im Profil gepflegt).
// [Name der Box] / [Kutunun adı] im Dankesbrief setzt die Druckseite ein.
const PLATZHALTER = {
  'Vereinsname': 'name', 'Derneğin adı': 'name',
  'Straße und Hausnummer': 'strasse',
  'PLZ und Ort': 'plz_ort',
  'Namen der vertretungsberechtigten Vorstandsmitglieder': 'vertreten_durch',
  'Vertreten durch': 'vertreten_durch', 'Temsilci': 'vertreten_durch',
  'E-Mail-Adresse des Vereins': 'email', 'derneğin e-posta adresi': 'email',
  'E-Mail-Adresse für Datenschutzfragen': 'datenschutz_email',
  'Adresse der Webseite': 'webseite', 'web sitesinin adresi': 'webseite',
  'E-Mail-Anbieter': 'mail_anbieter',
  'Name und Adresse der Datenschutzaufsicht des Bundeslandes': 'aufsichtsbehoerde',
  'Datum': 'datenschutz_stand',
};
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

async function vereinLesen() {
  if (!adminClient) return {};
  const { data } = await adminClient.from('verein').select('*').maybeSingle();
  return data || {};
}

function einsetzen(html, verein, sprache) {
  return html.replace(/<mark class="platzhalter">\[([^\]<]+)\]<\/mark>/g, (ganz, schluessel) => {
    const feld = PLATZHALTER[schluessel];
    let wert = feld ? verein[feld] : null;
    if (feld === 'datenschutz_email' && !wert) wert = verein.email;
    if (!wert) return ganz;
    wert = String(wert).trim();
    if (feld === 'datenschutz_stand') {
      const [j, m, t] = wert.split('-');
      return esc(sprache === 'tr' ? `${t}.${m}.${j}` : `${Number(t)}.${Number(m)}.${j}`);
    }
    if (feld === 'webseite') wert = wert.replace(/\/+$/, '');
    if ((feld === 'email' || feld === 'datenschutz_email') && EMAIL.test(wert)) {
      return `<a href="mailto:${esc(wert)}">${esc(wert)}</a>`;
    }
    return esc(wert).replace(/\r?\n/g, '<br>\n');
  });
}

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
    const verein = await vereinLesen();
    res.json({ sprache, html: einsetzen(markdownZuHtml(text), verein, sprache) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
