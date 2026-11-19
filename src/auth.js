const { adminClient, userClient } = require('./supabase');

// Prüft das Supabase-Token aus "Authorization: Bearer …" und lädt das Profil.
async function requireUser(req, res, next) {
  try {
    if (!adminClient) {
      return res.status(500).json({ fehler: 'Server nicht vollständig eingerichtet (Secret Key fehlt).' });
    }
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ fehler: 'Bitte anmelden.' });

    const { data, error } = await adminClient.auth.getUser(token);
    if (error || !data?.user) return res.status(401).json({ fehler: 'Sitzung abgelaufen. Bitte neu anmelden.' });

    const { data: profile, error: profileError } = await adminClient
      .from('profiles')
      .select('id, full_name, email, role, active, must_change_password')
      .eq('id', data.user.id)
      .single();
    if (profileError || !profile || !profile.active) {
      return res.status(403).json({ fehler: 'Dieses Konto ist deaktiviert.' });
    }

    req.user = data.user;
    req.profile = profile;
    req.db = userClient(token);
    next();
  } catch (err) {
    next(err);
  }
}

function requireAdmin(req, res, next) {
  if (req.profile?.role !== 'admin') {
    return res.status(403).json({ fehler: 'Nur für Admins.' });
  }
  next();
}

module.exports = { requireUser, requireAdmin };
