// Datenexport für Betroffene (Auskunftsrecht, Art. 15 DSGVO): nur Admin.
// Liest im Namen des Admins (RLS gilt) und liefert eine JSON-Datei zum Herunterladen.
const express = require('express');
const { requireUser, requireAdmin } = require('../auth');

const router = express.Router();
router.use(requireUser, requireAdmin);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pruefen(r) {
  if (r.error) throw r.error;
  return r.data;
}

function dateiname(teil) {
  const sicher = String(teil).normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'export';
  return `qutiyaxeri-auskunft-${sicher}-${new Date().toISOString().slice(0, 10)}.json`;
}

function senden(res, name, inhalt) {
  res.set({
    'Content-Disposition': `attachment; filename="${dateiname(name)}"`,
    'Cache-Control': 'no-store',
  });
  res.type('application/json').send(JSON.stringify(inhalt, null, 2));
}

// Alles zu einem Standort / Gastgeber
router.get('/box/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!UUID.test(id)) return res.status(400).json({ fehler: 'Ungültige Box' });
    const db = req.db;
    const box = pruefen(await db.from('boxes').select('*').eq('id', id).maybeSingle());
    if (!box) return res.status(404).json({ fehler: 'Diese Box gibt es nicht (mehr).' });

    const [leerungen, notizen, unterschrift, protokoll] = await Promise.all([
      db.from('emptyings').select('emptied_at, note, created_at').eq('box_id', id).order('emptied_at'),
      db.from('box_notes').select('text, is_problem, resolved, created_at, resolved_at').eq('box_id', id).order('created_at'),
      db.from('consent_signatures').select('signer_name, place, signed_at, text_language, text_html, signature').eq('box_id', id).maybeSingle(),
      db.from('audit_log').select('changed_at, table_name, action, old_data, new_data')
        .or(`and(table_name.eq.boxes,record_id.eq.${id}),new_data->>box_id.eq.${id},old_data->>box_id.eq.${id}`)
        .order('changed_at'),
    ]).then((r) => r.map(pruefen));

    senden(res, box.code, {
      art: 'Auskunft über gespeicherte Daten zu einem Spendenbox-Standort',
      erstellt_am: new Date().toISOString(),
      hinweis: 'Enthält alle Angaben zur Box, die Leerungen, Notizen, die digitale Unterschrift (Bild als data-URL) und das Änderungsprotokoll dieser Box. Namen von Vorstandsmitgliedern sind nicht enthalten.',
      box,
      leerungen,
      notizen,
      einwilligung_unterschrift: unterschrift,
      aenderungsprotokoll: protokoll,
    });
  } catch (err) {
    next(err);
  }
});

// Alles zu einem Benutzer (Vorstandsmitglied)
router.get('/benutzer/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!UUID.test(id)) return res.status(400).json({ fehler: 'Ungültiger Benutzer' });
    const db = req.db;
    const profil = pruefen(await db.from('profiles').select('*').eq('id', id).maybeSingle());
    if (!profil) return res.status(404).json({ fehler: 'Diesen Benutzer gibt es nicht (mehr).' });

    const [boxen, leerungen, notizen, protokollUeber, protokollVon] = await Promise.all([
      db.from('boxes').select('code, title, city, status').eq('assigned_to', id).order('code'),
      db.from('emptyings').select('emptied_at, note, created_at, boxes(code, title)').eq('emptied_by', id).order('emptied_at'),
      db.from('box_notes').select('text, is_problem, resolved, created_at, boxes(code, title)').eq('author_id', id).order('created_at'),
      db.from('audit_log').select('changed_at, action, old_data, new_data')
        .eq('table_name', 'profiles').eq('record_id', id).order('changed_at'),
      db.from('audit_log').select('changed_at, table_name, record_id, action')
        .eq('changed_by', id).order('changed_at'),
    ]).then((r) => r.map(pruefen));

    senden(res, profil.full_name || profil.email, {
      art: 'Auskunft über gespeicherte Daten zu einem Benutzer der App',
      erstellt_am: new Date().toISOString(),
      profil,
      zustaendig_fuer_boxen: boxen,
      eingetragene_leerungen: leerungen,
      geschriebene_notizen: notizen,
      aenderungen_am_profil: protokollUeber,
      eigene_aenderungen: protokollVon,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
