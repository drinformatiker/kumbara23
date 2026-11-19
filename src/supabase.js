const { createClient } = require('@supabase/supabase-js');

const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error('SUPABASE_URL und SUPABASE_ANON_KEY müssen in .env stehen.');
}

const serverOptions = { auth: { autoRefreshToken: false, persistSession: false } };

// Nur serverseitig! Umgeht RLS – ausschließlich für Auth-Verwaltung und Jobs benutzen.
const adminClient = SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, serverOptions)
  : null;

// Client im Namen des angemeldeten Nutzers: RLS gilt, und das Änderungsprotokoll
// erfasst diese Person als changed_by.
function userClient(accessToken) {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    ...serverOptions,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

module.exports = { SUPABASE_URL, SUPABASE_ANON_KEY, adminClient, userClient };
