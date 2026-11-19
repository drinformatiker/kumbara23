// Legt einmalig den ersten Admin an.
// Aufruf: npm run create-admin -- --email name@verein.de --name "Vorname Nachname"
// Das Startpasswort wird zufällig erzeugt und nur einmal angezeigt.
// Beim ersten Login muss es geändert werden (profiles.must_change_password).

require('dotenv').config();
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

function startPasswort() {
  // 16 Zeichen, gut abtippbar (ohne 0/O, 1/l/I)
  const zeichen = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(16), (b) => zeichen[b % zeichen.length]).join('');
}

async function main() {
  const email = arg('email');
  const name = arg('name');
  if (!email || !name) {
    console.error('Aufruf: npm run create-admin -- --email name@verein.de --name "Vorname Nachname"');
    process.exit(1);
  }

  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error('SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY müssen in .env stehen.');
    process.exit(1);
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { count, error: countError } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'admin');
  if (countError) throw countError;
  if (count > 0) {
    console.error('Es gibt schon einen Admin. Weitere Benutzer legt der Admin in der App an.');
    process.exit(1);
  }

  const password = startPasswort();
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: 'admin' },
    user_metadata: { full_name: name },
  });
  if (error) throw error;

  // Supabase setzt app_metadata erst nach dem Anlegen; der Profil-Trigger sieht die Rolle
  // deshalb noch nicht. Rolle hier ausdrücklich setzen.
  const { error: roleError } = await supabase
    .from('profiles')
    .update({ role: 'admin' })
    .eq('id', data.user.id);
  if (roleError) throw roleError;

  console.log('Admin angelegt:', data.user.email);
  console.log('Startpasswort (jetzt notieren, wird nicht gespeichert):', password);
  console.log('Beim ersten Login muss das Passwort geändert werden.');
}

main().catch((err) => {
  console.error('Fehler:', err.message || err);
  process.exit(1);
});
