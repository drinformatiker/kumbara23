const express = require('express');
const { adminClient } = require('../supabase');
const { requireUser, requireAdmin } = require('../auth');
const { startPasswort } = require('../passwords');

const router = express.Router();
router.use(requireUser, requireAdmin);

const ROLLEN = ['admin', 'vorstand'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SPERRE = '876000h'; // ~100 Jahre = deaktiviert

function text(value, max) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s.length ? s.slice(0, max) : null;
}

// Neuen Benutzer anlegen
router.post('/', async (req, res, next) => {
  try {
    const email = text(req.body.email, 200)?.toLowerCase();
    const full_name = text(req.body.full_name, 100);
    const phone = text(req.body.phone, 40);
    const role = req.body.role || 'vorstand';

    if (!email || !EMAIL_RE.test(email)) return res.status(400).json({ fehler: 'Bitte eine gültige E-Mail-Adresse eingeben.' });
    if (!full_name) return res.status(400).json({ fehler: 'Bitte den Namen eingeben.' });
    if (!ROLLEN.includes(role)) return res.status(400).json({ fehler: 'Unbekannte Rolle.' });

    const password = startPasswort();
    const { data, error } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name, phone },
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) {
        return res.status(409).json({ fehler: 'Mit dieser E-Mail gibt es schon ein Konto.' });
      }
      throw error;
    }

    // Rolle und Telefon im Namen des Admins setzen → erscheint mit Namen im Protokoll
    const { error: updateError } = await req.db
      .from('profiles')
      .update({ role, phone, full_name })
      .eq('id', data.user.id);
    if (updateError) {
      await adminClient.auth.admin.deleteUser(data.user.id);
      throw updateError;
    }

    res.status(201).json({ id: data.user.id, email, full_name, role, startPasswort: password });
  } catch (err) {
    next(err);
  }
});

// Rolle, Status, Benachrichtigung, Name, Telefon ändern
router.patch('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ fehler: 'Ungültige Benutzer-ID.' });

    const changes = {};
    if (req.body.role !== undefined) {
      if (!ROLLEN.includes(req.body.role)) return res.status(400).json({ fehler: 'Unbekannte Rolle.' });
      changes.role = req.body.role;
    }
    if (req.body.active !== undefined) changes.active = Boolean(req.body.active);
    if (req.body.notify_email !== undefined) changes.notify_email = Boolean(req.body.notify_email);
    if (req.body.full_name !== undefined) {
      const name = text(req.body.full_name, 100);
      if (!name) return res.status(400).json({ fehler: 'Der Name darf nicht leer sein.' });
      changes.full_name = name;
    }
    if (req.body.phone !== undefined) changes.phone = text(req.body.phone, 40);
    for (const recht of ['darf_alle_boxen', 'darf_akquise', 'darf_bericht']) {
      if (req.body[recht] !== undefined) changes[recht] = Boolean(req.body[recht]);
    }

    if (!Object.keys(changes).length) return res.status(400).json({ fehler: 'Keine Änderung angegeben.' });

    if (id === req.user.id && (changes.role === 'vorstand' || changes.active === false)) {
      return res.status(400).json({ fehler: 'Du kannst dir die Admin-Rechte nicht selbst entziehen.' });
    }

    const { data, error } = await req.db
      .from('profiles')
      .update(changes)
      .eq('id', id)
      .select('id, full_name, email, phone, role, active, notify_email, darf_alle_boxen, darf_akquise, darf_bericht')
      .single();
    if (error) {
      if (error.code === 'PGRST116') return res.status(404).json({ fehler: 'Benutzer nicht gefunden.' });
      throw error;
    }

    if (changes.active !== undefined) {
      const { error: banError } = await adminClient.auth.admin.updateUserById(id, {
        ban_duration: changes.active ? 'none' : SPERRE,
      });
      if (banError) throw banError;
    }

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Neues Startpasswort vergeben (z. B. wenn jemand sein Passwort vergessen hat)
router.post('/:id/startpasswort', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ fehler: 'Ungültige Benutzer-ID.' });

    const password = startPasswort();
    const { error } = await adminClient.auth.admin.updateUserById(id, { password });
    if (error) {
      if (error.status === 404) return res.status(404).json({ fehler: 'Benutzer nicht gefunden.' });
      throw error;
    }
    const { error: updateError } = await req.db
      .from('profiles')
      .update({ must_change_password: true })
      .eq('id', id);
    if (updateError) throw updateError;

    res.json({ startPasswort: password });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
