// Automatischer Rechte-Test für Login, Rollen und Benutzerverwaltung.
// Startet den Server auf einem Testport, legt zwei Testkonten an, prüft alles
// und löscht die Testkonten am Ende wieder.
// Aufruf: npm run test:rechte

require('dotenv').config();
const { spawn } = require('child_process');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const PORT = 3199;
const BASE = `http://localhost:${PORT}`;
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, opts);

const kennung = crypto.randomBytes(4).toString('hex');
const adminMail = `test-admin-${kennung}@example.com`;
const vorstandMail = `test-vorstand-${kennung}@example.com`;
const angelegt = [];
let fehler = 0;

function pruefe(name, ok, info = '') {
  if (!ok) fehler++;
  console.log(`${ok ? 'OK    ' : 'FEHLER'}  ${name}${info ? `  (${info})` : ''}`);
}

async function anmelden(email, password) {
  const c = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, opts);
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  return { c, token: data?.session?.access_token, error };
}

async function call(pfad, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + pfad, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function serverStarten() {
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Server startet nicht')), 10000);
    proc.stdout.on('data', (d) => { if (String(d).includes('läuft')) { clearTimeout(t); resolve(); } });
    proc.stderr.on('data', (d) => process.stderr.write(d));
    proc.on('exit', (code) => reject(new Error(`Server beendet (${code})`)));
  });
  return proc;
}

async function main() {
  if (!SUPABASE_SERVICE_ROLE_KEY) throw new Error('SUPABASE_SERVICE_ROLE_KEY fehlt in .env');
  const server = await serverStarten();

  try {
    // Test-Admin direkt anlegen
    const adminPw = crypto.randomBytes(12).toString('base64url');
    const { data: a, error: aErr } = await service.auth.admin.createUser({
      email: adminMail, password: adminPw, email_confirm: true, user_metadata: { full_name: 'Test Admin' },
    });
    if (aErr) throw aErr;
    angelegt.push(a.user.id);
    await service.from('profiles').update({ role: 'admin', must_change_password: false }).eq('id', a.user.id);

    const admin = await anmelden(adminMail, adminPw);
    pruefe('Admin kann sich anmelden', !!admin.token, admin.error?.message);

    // Ohne Anmeldung
    const ohne = await call('/api/admin/users', { method: 'POST', body: { email: 'x@example.com', full_name: 'X' } });
    pruefe('Ohne Anmeldung: Benutzer anlegen verboten', ohne.status === 401, `Status ${ohne.status}`);

    // Admin legt Vorstand an
    const neu = await call('/api/admin/users', {
      method: 'POST', token: admin.token,
      body: { email: vorstandMail, full_name: 'Test Vorstand', phone: '0123', role: 'vorstand' },
    });
    pruefe('Admin legt Vorstand an', neu.status === 201 && !!neu.json.startPasswort, `Status ${neu.status}`);
    if (neu.json.id) angelegt.push(neu.json.id);

    const doppelt = await call('/api/admin/users', {
      method: 'POST', token: admin.token, body: { email: vorstandMail, full_name: 'Nochmal', role: 'vorstand' },
    });
    pruefe('Doppelte E-Mail wird abgelehnt', doppelt.status === 409, `Status ${doppelt.status}`);

    const { data: vp } = await service.from('profiles').select('role, phone, must_change_password').eq('id', neu.json.id).single();
    pruefe('Neues Profil: Rolle Vorstand, Telefon, Passwortwechsel nötig',
      vp?.role === 'vorstand' && vp?.phone === '0123' && vp?.must_change_password === true, JSON.stringify(vp));

    // Vorstand meldet sich an
    const vorstand = await anmelden(vorstandMail, neu.json.startPasswort);
    pruefe('Vorstand kann sich mit Startpasswort anmelden', !!vorstand.token, vorstand.error?.message);

    const vAnlegen = await call('/api/admin/users', {
      method: 'POST', token: vorstand.token, body: { email: 'y@example.com', full_name: 'Y' },
    });
    pruefe('Vorstand darf KEINE Benutzer anlegen', vAnlegen.status === 403, `Status ${vAnlegen.status}`);

    const vPatch = await call(`/api/admin/users/${neu.json.id}`, { method: 'PATCH', token: vorstand.token, body: { role: 'admin' } });
    pruefe('Vorstand kann sich NICHT per API zum Admin machen', vPatch.status === 403, `Status ${vPatch.status}`);

    const { error: direkt } = await vorstand.c.from('profiles').update({ role: 'admin' }).eq('id', neu.json.id);
    pruefe('Vorstand kann sich NICHT direkt in der Datenbank zum Admin machen', !!direkt, direkt?.message);

    const { data: eigen, error: eigenErr } = await vorstand.c.from('profiles')
      .update({ full_name: 'Test Vorstand Neu', must_change_password: false }).eq('id', neu.json.id).select();
    pruefe('Vorstand ändert eigenes Profil', !eigenErr && eigen?.length === 1, eigenErr?.message);

    const { data: fremd } = await vorstand.c.from('profiles').update({ full_name: 'Gehackt' }).eq('id', a.user.id).select();
    pruefe('Vorstand ändert fremdes Profil NICHT', (fremd || []).length === 0);

    const { data: protokoll } = await vorstand.c.from('audit_log').select('id');
    pruefe('Vorstand liest Protokoll NICHT', (protokoll || []).length === 0);

    // Admin: Rolle ändern + Protokoll
    const rolle = await call(`/api/admin/users/${neu.json.id}`, { method: 'PATCH', token: admin.token, body: { role: 'admin' } });
    pruefe('Admin ändert Rolle', rolle.status === 200 && rolle.json.role === 'admin', `Status ${rolle.status}`);
    await call(`/api/admin/users/${neu.json.id}`, { method: 'PATCH', token: admin.token, body: { role: 'vorstand' } });

    const { data: log } = await admin.c.from('audit_log')
      .select('changed_by, old_data, new_data').eq('table_name', 'profiles').eq('record_id', neu.json.id).eq('action', 'update');
    const rollenwechsel = (log || []).find((l) => l.old_data?.role === 'vorstand' && l.new_data?.role === 'admin');
    pruefe('Protokoll: Rollenwechsel mit Admin als Urheber', rollenwechsel?.changed_by === a.user.id, `${(log || []).length} Einträge`);

    const selbst = await call(`/api/admin/users/${a.user.id}`, { method: 'PATCH', token: admin.token, body: { active: false } });
    pruefe('Admin kann sich NICHT selbst deaktivieren', selbst.status === 400, `Status ${selbst.status}`);

    // Neues Startpasswort
    const reset = await call(`/api/admin/users/${neu.json.id}/startpasswort`, { method: 'POST', token: admin.token });
    const mitNeu = await anmelden(vorstandMail, reset.json.startPasswort || 'x');
    pruefe('Neues Startpasswort funktioniert', reset.status === 200 && !!mitNeu.token, `Status ${reset.status}`);
    const mitAlt = await anmelden(vorstandMail, neu.json.startPasswort);
    pruefe('Altes Passwort gilt danach nicht mehr', !mitAlt.token);

    // Deaktivieren
    const aus = await call(`/api/admin/users/${neu.json.id}`, { method: 'PATCH', token: admin.token, body: { active: false } });
    pruefe('Admin deaktiviert Vorstand', aus.status === 200 && aus.json.active === false, `Status ${aus.status}`);
    const gesperrt = await anmelden(vorstandMail, reset.json.startPasswort);
    pruefe('Deaktivierter kann sich NICHT anmelden', !gesperrt.token, gesperrt.error?.message);
    const { data: nochDa } = await mitNeu.c.from('profiles').select('id');
    pruefe('Deaktivierter sieht mit alter Sitzung nichts mehr', (nochDa || []).length === 0);
    const api2 = await call('/api/admin/users', { method: 'POST', token: mitNeu.token, body: {} });
    pruefe('Deaktivierter wird von der API abgewiesen', api2.status === 401 || api2.status === 403, `Status ${api2.status}`);

    const wieder = await call(`/api/admin/users/${neu.json.id}`, { method: 'PATCH', token: admin.token, body: { active: true } });
    const wiederAn = await anmelden(vorstandMail, reset.json.startPasswort);
    pruefe('Wieder aktiviert: Anmeldung klappt', wieder.status === 200 && !!wiederAn.token, wiederAn.error?.message);

    // ---------- Boxen ----------
    const vorstandAktiv = await anmelden(vorstandMail, reset.json.startPasswort);
    const vId = neu.json.id;
    const gestern = new Date(Date.now() - 86400000 * 95).toISOString().slice(0, 10);
    const { data: neueBoxen, error: boxErr } = await admin.c.from('boxes').insert([
      { code: `TEST-${kennung}-1`, title: 'Testbox Vorstand', street: 'Teststr.', house_number: '1', zip: '12345', city: 'Teststadt', assigned_to: vId, placed_at: gestern },
      { code: `TEST-${kennung}-2`, title: 'Testbox fremd', street: 'Teststr.', house_number: '2', zip: '12345', city: 'Teststadt', placed_at: gestern },
    ]).select('id, code');
    pruefe('Admin legt Boxen an', !boxErr && neueBoxen?.length === 2, boxErr?.message);
    const [eigeneBox, fremdeBox] = neueBoxen || [];

    const { error: vNeuErr } = await vorstandAktiv.c.from('boxes').insert({ code: `TEST-${kennung}-3`, title: 'X', host_name: 'X', street: 'X', zip: '1', city: 'X' });
    pruefe('Vorstand legt KEINE Box an', !!vNeuErr, vNeuErr?.message);

    const { data: sieht } = await vorstandAktiv.c.from('boxes_overview').select('id, due_status').in('id', neueBoxen.map((b) => b.id));
    pruefe('Vorstand sieht alle Boxen in der Übersicht', sieht?.length === 2);
    pruefe('Fälligkeit: vor 95 Tagen aufgestellt = überfällig', sieht?.find((b) => b.id === eigeneBox.id)?.due_status === 'ueberfaellig');

    const { data: eigenOk, error: eigenBoxErr } = await vorstandAktiv.c.from('boxes').update({ notes: 'Schlüssel beim Nachbarn', house_number: '1a', lat: 52.5, lng: 13.4 }).eq('id', eigeneBox.id).select('id');
    pruefe('Vorstand bearbeitet eigene Box', !eigenBoxErr && eigenOk?.length === 1, eigenBoxErr?.message);

    const { error: codeErr } = await vorstandAktiv.c.from('boxes').update({ code: 'GEHACKT' }).eq('id', eigeneBox.id);
    pruefe('Vorstand ändert Code NICHT', !!codeErr, codeErr?.message);

    const { error: abgebenErr } = await vorstandAktiv.c.from('boxes').update({ assigned_to: null }).eq('id', eigeneBox.id);
    pruefe('Vorstand gibt Box NICHT ab', !!abgebenErr, abgebenErr?.message);

    const { data: fremdOk } = await vorstandAktiv.c.from('boxes').update({ notes: 'gehackt' }).eq('id', fremdeBox.id).select('id');
    pruefe('Vorstand bearbeitet fremde Box NICHT', (fremdOk || []).length === 0);

    const { error: doppelErr } = await admin.c.from('boxes').insert({ code: eigeneBox.code, title: 'X', host_name: 'X', street: 'X', zip: '1', city: 'X' });
    pruefe('Doppelter Code wird abgelehnt', doppelErr?.code === '23505', doppelErr?.code);

    const { data: boxLog } = await admin.c.from('audit_log').select('changed_by').eq('table_name', 'boxes').eq('record_id', eigeneBox.id).eq('action', 'update');
    pruefe('Protokoll: Box-Änderung mit Vorstand als Urheber', (boxLog || []).some((l) => l.changed_by === vId));

    const geoOhne = await call('/api/geocode?q=Marienplatz%201%2C%2080331%20M%C3%BCnchen');
    pruefe('Adresssuche nur angemeldet', geoOhne.status === 401, `Status ${geoOhne.status}`);
    const geo = await call('/api/geocode?q=Marienplatz%201%2C%2080331%20M%C3%BCnchen', { token: vorstandAktiv.token });
    const m = geo.json.treffer?.[0];
    pruefe('Adresssuche findet Marienplatz München', geo.status === 200 && m && Math.abs(m.lat - 48.137) < 0.01 && Math.abs(m.lng - 11.575) < 0.01, m ? `${m.lat}, ${m.lng}` : `Status ${geo.status} ${geo.json.fehler || ''}`);
    const plzOhne = await call('/api/geocode/plz?plz=35576');
    pruefe('PLZ-Suche nur angemeldet', plzOhne.status === 401, `Status ${plzOhne.status}`);
    const plz = await call('/api/geocode/plz?plz=35576', { token: vorstandAktiv.token });
    if (plz.json.quelle === 'photon') {
      pruefe('PLZ 35576 ergibt einen Ort (Ausweichsuche, Nominatim war zu langsam)', plz.status === 200 && !!plz.json.ort, plz.json.ort);
      console.log('HINWEIS Nominatim war zu langsam, PLZ-Test lief über die Ausweichsuche (Photon).');
    } else {
      pruefe('PLZ 35576 ergibt Wetzlar (Stadt, nicht Ortsteil)', plz.status === 200 && plz.json.ort === 'Wetzlar', `Status ${plz.status} ${plz.json.ort || plz.json.fehler || ''}`);
    }
    const vorOhne = await call('/api/geocode/vorschlag?q=Hohe%20Stra%C3%9Fe');
    pruefe('Adressvorschläge nur angemeldet', vorOhne.status === 401, `Status ${vorOhne.status}`);
    const vor = await call('/api/geocode/vorschlag?q=Hohe%20Stra%C3%9Fe%2012&ort=K%C3%B6ln&plz=50667&lat=50.94&lng=6.95', { token: vorstandAktiv.token });
    const v1 = vor.json.vorschlaege?.[0];
    pruefe('Vorschlag „Hohe Straße 12“ in 50667 Köln', vor.status === 200 && v1?.strasse === 'Hohe Straße' && v1?.nr === '12' && v1?.plz === '50667', v1 ? JSON.stringify(v1) : `Status ${vor.status}`);
    const lk = (u) => call(`/api/geocode/link?url=${encodeURIComponent(u)}`, { token: vorstandAktiv.token });
    const linkOhne = await call('/api/geocode/link?url=https%3A%2F%2Fshare.google%2Fx');
    pruefe('Maps-Link nur angemeldet', linkOhne.status === 401, `Status ${linkOhne.status}`);
    const linkFremd = await lk('https://example.com/maps/place/X/@50.9,6.9,17z');
    pruefe('Maps-Link: fremde Adresse wird abgelehnt', linkFremd.status === 400, `Status ${linkFremd.status}`);
    const dom = await lk('https://www.google.com/maps/place/K%C3%B6lner+Dom/@50.9413,6.9583,17z/data=!3d50.9412784!4d6.9582814');
    pruefe('Maps-Link Kölner Dom: Name, Position, Köln 50667',
      dom.status === 200 && dom.json.name === 'Kölner Dom' && Math.abs(dom.json.lat - 50.9413) < 0.001 && dom.json.ort === 'Köln' && dom.json.plz === '50667' && dom.json.strasse === 'Domkloster' && dom.json.nr === '4',
      JSON.stringify(dom.json));
    const nurKennung = await lk('https://www.google.com/maps/place//data=!4m2!3m1!1s0x47963323cefea021:0x371a33a0c3890d6f?sa=X&ictx=111');
    pruefe('Maps-Link nur mit Google-Kennung: verständliche Meldung', nurKennung.status === 422 && /Adresse als Text/.test(nurKennung.json.fehler || ''), `Status ${nurKennung.status}`);
    const koord = await lk('50.9344, 6.9564');
    pruefe('Eingefügte Koordinaten ergeben Adresse', koord.status === 200 && koord.json.ort === 'Köln' && !!koord.json.strasse, JSON.stringify(koord.json));
    const share = await lk('https://share.google/3hig0EH6xV0MZMdmo');
    if (share.status === 200 && share.json.name === 'ŞOK Supermarkt' && share.json.lat === null) {
      pruefe('share.google-Link: nur Name (ŞOK Supermarkt)', true);
    } else {
      console.log(`HINWEIS share.google-Link liefert anderes Ergebnis (Google ändert das evtl.): ${share.status} ${JSON.stringify(share.json)}`);
    }
    const plzFalsch = await call('/api/geocode/plz?plz=123', { token: vorstandAktiv.token });
    pruefe('Ungültige PLZ wird abgelehnt', plzFalsch.status === 400, `Status ${plzFalsch.status}`);

    // ---------- Leerungen ----------
    const { data: heuteZeile } = await admin.c.from('boxes_overview').select('today').eq('id', eigeneBox.id).single();
    const heute = heuteZeile.today;
    const tagVersetzt = (tage) => new Date(Date.parse(`${heute}T12:00:00Z`) + tage * 86400000).toISOString().slice(0, 10);

    const { data: leer1, error: leer1Err } = await vorstandAktiv.c.from('emptyings')
      .insert({ box_id: eigeneBox.id, emptied_at: heute, emptied_by: a.user.id }).select('id, emptied_by');
    pruefe('Vorstand leert eigene Box', !leer1Err && leer1?.length === 1, leer1Err?.message);
    pruefe('Leerung: Urheber setzt die Datenbank (nicht fälschbar)', leer1?.[0]?.emptied_by === vId);

    const { data: nachLeeren } = await vorstandAktiv.c.from('boxes_overview').select('due_status, last_emptied_at, next_due_at').eq('id', eigeneBox.id).single();
    pruefe('Nach dem Leeren: nicht mehr überfällig', nachLeeren?.due_status === 'spaeter' && nachLeeren?.last_emptied_at === heute, JSON.stringify(nachLeeren));

    const { error: doppelLeerErr } = await vorstandAktiv.c.from('emptyings').insert({ box_id: eigeneBox.id, emptied_at: heute });
    pruefe('Zweite Leerung am selben Tag wird abgelehnt', doppelLeerErr?.code === '23505', doppelLeerErr?.code);

    const { error: zukunftErr } = await vorstandAktiv.c.from('emptyings').insert({ box_id: eigeneBox.id, emptied_at: tagVersetzt(1) });
    pruefe('Leerung in der Zukunft wird abgelehnt', zukunftErr?.code === '23514', zukunftErr?.code);

    const { error: vorherErr } = await admin.c.from('emptyings').insert({ box_id: eigeneBox.id, emptied_at: tagVersetzt(-200) });
    pruefe('Leerung vor dem Aufstelldatum wird abgelehnt', vorherErr?.code === '23514', vorherErr?.code);

    const { error: fremdLeerErr } = await vorstandAktiv.c.from('emptyings').insert({ box_id: fremdeBox.id, emptied_at: heute });
    pruefe('Vorstand leert fremde Box NICHT', !!fremdLeerErr, fremdLeerErr?.message);

    const { data: adminLeer } = await admin.c.from('emptyings').insert({ box_id: eigeneBox.id, emptied_at: tagVersetzt(-30) }).select('id');
    const { data: fremdWeg } = await vorstandAktiv.c.from('emptyings').delete().eq('id', adminLeer?.[0]?.id).select('id');
    pruefe('Vorstand löscht Leerung eines anderen NICHT', (fremdWeg || []).length === 0);

    const { data: eigenWeg } = await vorstandAktiv.c.from('emptyings').delete().eq('id', leer1?.[0]?.id).select('id');
    pruefe('Vorstand nimmt eigene Leerung zurück (24 Stunden)', eigenWeg?.length === 1);

    const { data: leerLog } = await admin.c.from('audit_log').select('changed_by, action').eq('table_name', 'emptyings').eq('record_id', leer1?.[0]?.id);
    pruefe('Protokoll: Leerung und Rücknahme mit Vorstand als Urheber',
      ['insert', 'delete'].every((act) => (leerLog || []).some((l) => l.action === act && l.changed_by === vId)), `${(leerLog || []).length} Einträge`);

    // ---------- Notizen ----------
    const { data: notiz, error: notizErr } = await vorstandAktiv.c.from('box_notes')
      .insert({ box_id: eigeneBox.id, text: 'Box hat einen Riss', is_problem: true, resolved: true, author_id: a.user.id })
      .select('id, author_id, resolved');
    pruefe('Vorstand meldet Problem an eigener Box', !notizErr && notiz?.length === 1, notizErr?.message);
    pruefe('Notiz: Urheber und „offen“ setzt die Datenbank', notiz?.[0]?.author_id === vId && notiz?.[0]?.resolved === false);

    const { data: mitProblem } = await vorstandAktiv.c.from('boxes_overview').select('open_problems').eq('id', eigeneBox.id).single();
    pruefe('Offenes Problem erscheint in der Übersicht', mitProblem?.open_problems === 1);

    const { data: dashProbleme, error: dashErr } = await vorstandAktiv.c.from('box_notes')
      .select('id, text, box_id, boxes!inner(title, assigned_to, status)')
      .eq('is_problem', true).eq('resolved', false).eq('boxes.status', 'aktiv').eq('box_id', eigeneBox.id);
    pruefe('Dashboard: offene Probleme mit Box-Namen lesbar', !dashErr && dashProbleme?.length === 1 && dashProbleme[0].boxes?.title === 'Testbox Vorstand', dashErr?.message);

    const { error: fremdNotizErr } = await vorstandAktiv.c.from('box_notes').insert({ box_id: fremdeBox.id, text: 'Hallo' });
    pruefe('Vorstand schreibt KEINE Notiz an fremde Box', !!fremdNotizErr, fremdNotizErr?.message);

    const { error: textErr } = await vorstandAktiv.c.from('box_notes').update({ text: 'geändert' }).eq('id', notiz?.[0]?.id);
    pruefe('Vorstand ändert Notiztext NICHT', textErr?.code === '42501', textErr?.code);

    const { data: erledigt, error: erledigtErr } = await vorstandAktiv.c.from('box_notes').update({ resolved: true }).eq('id', notiz?.[0]?.id).select('resolved_by, resolved_at');
    pruefe('Vorstand markiert Problem als erledigt', !erledigtErr && erledigt?.[0]?.resolved_by === vId && !!erledigt?.[0]?.resolved_at, erledigtErr?.message);

    const { data: ohneProblem } = await vorstandAktiv.c.from('boxes_overview').select('open_problems').eq('id', eigeneBox.id).single();
    pruefe('Erledigtes Problem verschwindet aus der Übersicht', ohneProblem?.open_problems === 0);

    const { data: adminNotiz } = await admin.c.from('box_notes').insert({ box_id: eigeneBox.id, text: 'Notiz vom Admin' }).select('id');
    const { data: adminNotizWeg } = await vorstandAktiv.c.from('box_notes').delete().eq('id', adminNotiz?.[0]?.id).select('id');
    pruefe('Vorstand löscht fremde Notiz NICHT', (adminNotizWeg || []).length === 0);

    // ---------- Gemeinsames Eintragen-Modul (Box-Seite + Rechtsklick-Menü der Karte) ----------
    const eintragenText = require('fs').readFileSync(path.join(__dirname, '../public/js/eintragen.js'), 'utf8');
    const { leerungSpeichern, leerungZuruecknehmen, notizSpeichern } = await import(`data:text/javascript,${encodeURIComponent(eintragenText)}`);
    const vc = vorstandAktiv.c;
    const kLeer = await leerungSpeichern(vc, { boxId: eigeneBox.id, tag: heute, profilId: vId });
    pruefe('Modul: Vorstand trägt Leerung an eigener Box ein', kLeer.ok && !!kLeer.id, kLeer.error?.message);
    const kDoppelt = await leerungSpeichern(vc, { boxId: eigeneBox.id, tag: heute, profilId: vId });
    pruefe('Modul: zweite Leerung am selben Tag → Hinweis „schon eingetragen“', !kDoppelt.ok && kDoppelt.art === 'info' && kDoppelt.error?.code === '23505', kDoppelt.error?.code);
    const kFremd = await leerungSpeichern(vc, { boxId: fremdeBox.id, tag: heute, profilId: vId });
    pruefe('Modul: Leerung an fremder Box abgelehnt', !kFremd.ok && kFremd.art === 'fehler', kFremd.error?.code);
    const kZukunft = await leerungSpeichern(vc, { boxId: eigeneBox.id, tag: tagVersetzt(2), profilId: vId });
    pruefe('Modul: Leerung in der Zukunft abgelehnt (23514)', !kZukunft.ok && kZukunft.error?.code === '23514', kZukunft.error?.code);
    const kZurueck = await leerungZuruecknehmen(vc, kLeer.id);
    pruefe('Modul: Rückgängig nimmt eigene Leerung zurück', kZurueck.ok, kZurueck.text || kZurueck.error?.message);
    const kFremdZurueck = await leerungZuruecknehmen(vc, adminLeer?.[0]?.id);
    pruefe('Modul: Leerung des Admins lässt sich NICHT zurücknehmen', !kFremdZurueck.ok && /24 Stunden/.test(kFremdZurueck.text || ''));
    const kNotiz = await notizSpeichern(vc, { boxId: eigeneBox.id, text: 'Problem von der Karte', istProblem: true, profilId: vId });
    pruefe('Modul: Vorstand meldet Problem an eigener Box', kNotiz.ok && !!kNotiz.id, kNotiz.error?.message);
    const kNotizFremd = await notizSpeichern(vc, { boxId: fremdeBox.id, text: 'Hallo', istProblem: true, profilId: vId });
    pruefe('Modul: Problem an fremder Box abgelehnt', !kNotizFremd.ok && kNotizFremd.text === 'Dafür fehlt dir die Berechtigung.', kNotizFremd.error?.code);
    if (kNotiz.id) await admin.c.from('box_notes').delete().eq('id', kNotiz.id);

    // ---------- Dankeschön an Gastgeber ----------
    const { data: dankVorher } = await vorstandAktiv.c.from('boxes_overview').select('dank_faellig, last_thanked_at').eq('id', eigeneBox.id).single();
    pruefe('Dank: neue Box ist „Dank fällig“', dankVorher?.dank_faellig === true && dankVorher?.last_thanked_at === null, JSON.stringify(dankVorher));
    const { data: dankEigen, error: dankEigenErr } = await vorstandAktiv.c.from('boxes').update({ last_thanked_at: heute }).eq('id', eigeneBox.id).select('last_thanked_at');
    pruefe('Dank: Vorstand trägt „Dank erledigt“ an eigener Box ein', !dankEigenErr && dankEigen?.[0]?.last_thanked_at === heute, dankEigenErr?.message);
    const { data: dankNach } = await vorstandAktiv.c.from('boxes_overview').select('dank_faellig').eq('id', eigeneBox.id).single();
    pruefe('Dank: danach nicht mehr fällig', dankNach?.dank_faellig === false);
    const { data: dankFremd } = await vorstandAktiv.c.from('boxes').update({ last_thanked_at: heute }).eq('id', fremdeBox.id).select('id');
    pruefe('Dank: Vorstand trägt an fremder Box NICHTS ein', (dankFremd || []).length === 0);
    const { error: dankZukunftErr } = await admin.c.from('boxes').update({ last_thanked_at: tagVersetzt(5) }).eq('id', eigeneBox.id);
    pruefe('Dank: Datum in der Zukunft abgelehnt (23514)', dankZukunftErr?.code === '23514', dankZukunftErr?.code);
    const { data: dankAlt } = await admin.c.from('boxes').update({ last_thanked_at: tagVersetzt(-320) }).eq('id', eigeneBox.id).select('id');
    const { data: dankAltSicht } = await admin.c.from('boxes_overview').select('dank_faellig').eq('id', eigeneBox.id).single();
    pruefe('Dank: letzter Dank vor über 10 Monaten → wieder fällig', dankAlt?.length === 1 && dankAltSicht?.dank_faellig === true);
    const { data: dankLog } = await admin.c.from('audit_log').select('changed_by').eq('table_name', 'boxes').eq('record_id', eigeneBox.id)
      .not('new_data->>last_thanked_at', 'is', null).order('changed_at', { ascending: true }).limit(1);
    pruefe('Dank: Eintrag steht im Protokoll mit Vorstand als Urheber', dankLog?.[0]?.changed_by === vId);
    await admin.c.from('boxes').update({ last_thanked_at: null }).eq('id', eigeneBox.id);
    const { error: dankLaufV } = await vorstandAktiv.c.from('dank_laeufe').insert({ jahr: 2000 });
    const { error: dankLaufA } = await admin.c.from('dank_laeufe').insert({ jahr: 2000 });
    pruefe('Dank: Versand-Sperre nur über den Server beschreibbar', !!dankLaufV && !!dankLaufA);

    // ---------- Änderungsprotokoll: Filter nach Box ----------
    const boxFilter = `and(table_name.eq.boxes,record_id.eq.${eigeneBox.id}),new_data->>box_id.eq.${eigeneBox.id},old_data->>box_id.eq.${eigeneBox.id}`;
    const { data: boxLogAlle, error: boxLogErr } = await admin.c.from('audit_log').select('table_name').or(boxFilter);
    const bereiche = new Set((boxLogAlle || []).map((l) => l.table_name));
    pruefe('Protokoll-Filter „Box“ findet Box, Leerungen und Notizen', !boxLogErr && ['boxes', 'emptyings', 'box_notes'].every((t) => bereiche.has(t)), boxLogErr?.message || [...bereiche].join(', '));
    const { data: vBoxLog } = await vorstandAktiv.c.from('audit_log').select('id').or(boxFilter);
    pruefe('Vorstand sieht den Box-Verlauf NICHT', (vBoxLog || []).length === 0);

    // ---------- Datenschutz: Einwilligung, Anonymisierung, Auskunft ----------
    const { data: ohneEinw } = await vorstandAktiv.c.from('boxes_overview').select('consent_given').eq('id', eigeneBox.id).single();
    pruefe('Neue Box: Einwilligung zunächst nicht eingetragen', ohneEinw?.consent_given === false);
    const { data: einw, error: einwErr } = await vorstandAktiv.c.from('boxes')
      .update({ consent_given: true, consent_date: heute, consent_note: 'unterschrieben' }).eq('id', eigeneBox.id).select('consent_given, consent_date');
    pruefe('Zuständiger trägt Einwilligung ein', !einwErr && einw?.[0]?.consent_given === true && einw?.[0]?.consent_date === heute, einwErr?.message);
    const { error: einwZukunftErr } = await admin.c.from('boxes').update({ consent_date: tagVersetzt(30) }).eq('id', eigeneBox.id);
    pruefe('Einwilligungsdatum in der Zukunft wird abgelehnt', einwZukunftErr?.code === '23514', einwZukunftErr?.code);
    const { error: einwFremdErr, data: einwFremd } = await vorstandAktiv.c.from('boxes').update({ consent_given: true }).eq('id', fremdeBox.id).select('id');
    pruefe('Vorstand trägt bei fremder Box KEINE Einwilligung ein', !!einwFremdErr || (einwFremd || []).length === 0);
    const { error: anonSetzenErr } = await admin.c.from('boxes').update({ anonymized_at: new Date().toISOString() }).eq('id', eigeneBox.id);
    pruefe('Anonymisierungsdatum kann auch der Admin nicht setzen', anonSetzenErr?.code === '42501', anonSetzenErr?.code);
    const { error: rpcErr } = await admin.c.rpc('boxen_anonymisieren', { stichtag: '2100-01-01' });
    pruefe('Anonymisierung lässt sich nicht über die API auslösen', !!rpcErr, rpcErr?.message);

    // Unterschrift am Handy
    const bild = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const { data: sig, error: sigErr } = await vorstandAktiv.c.from('consent_signatures')
      .upsert({ box_id: eigeneBox.id, signer_name: 'Gastgeber Test', place: 'Köln', signature: bild, text_html: '<p>Text</p>', text_language: 'tr', created_by: a.user.id })
      .select('created_by, signer_name').single();
    pruefe('Zuständiger speichert Unterschrift, Urheber setzt die Datenbank', !sigErr && sig?.created_by === vId, sigErr?.message || JSON.stringify(sig));
    const { error: sigFremdErr } = await vorstandAktiv.c.from('consent_signatures').insert({ box_id: fremdeBox.id, signer_name: 'X', signature: bild });
    pruefe('Vorstand speichert KEINE Unterschrift bei fremder Box', !!sigFremdErr, sigFremdErr?.message);
    const { error: sigFalschErr } = await admin.c.from('consent_signatures').insert({ box_id: fremdeBox.id, signer_name: 'X', signature: '<svg onload=alert(1)>' });
    pruefe('Unterschrift nur als PNG-Bild', sigFalschErr?.code === '23514', sigFalschErr?.code);
    await admin.c.from('consent_signatures').insert({ box_id: fremdeBox.id, signer_name: 'Fremd', signature: bild });
    const { data: sigSicht } = await vorstandAktiv.c.from('consent_signatures').select('box_id');
    pruefe('Vorstand sieht nur Unterschriften seiner eigenen Boxen', (sigSicht || []).every((r) => r.box_id !== fremdeBox.id) && (sigSicht || []).some((r) => r.box_id === eigeneBox.id));
    const { data: sigLog } = await admin.c.from('audit_log').select('new_data, changed_by').eq('table_name', 'consent_signatures').eq('record_id', eigeneBox.id);
    pruefe('Protokoll: Unterschrift erfasst, aber ohne Bild und Text', sigLog?.length >= 1 && sigLog.every((l) => !('signature' in (l.new_data || {})) && !('text_html' in (l.new_data || {}))) && sigLog[0].changed_by === vId);
    const anonUnterschrift = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, opts);
    const { data: sigAnon } = await anonUnterschrift.from('consent_signatures').select('box_id');
    pruefe('Ohne Anmeldung keine Unterschriften lesbar', (sigAnon || []).length === 0);

    const exportOhne = await call(`/api/export/box/${eigeneBox.id}`);
    pruefe('Auskunft (Export) nur angemeldet', exportOhne.status === 401, `Status ${exportOhne.status}`);
    const exportV = await call(`/api/export/box/${eigeneBox.id}`, { token: vorstandAktiv.token });
    pruefe('Vorstand darf KEINE Auskunft herunterladen', exportV.status === 403, `Status ${exportV.status}`);
    const exportVB = await call(`/api/export/benutzer/${a.user.id}`, { token: vorstandAktiv.token });
    pruefe('Vorstand darf KEINE Benutzer-Auskunft herunterladen', exportVB.status === 403, `Status ${exportVB.status}`);
    const exportBox = await fetch(`${BASE}/api/export/box/${eigeneBox.id}`, { headers: { Authorization: `Bearer ${admin.token}` } });
    const exportBoxJson = await exportBox.json().catch(() => ({}));
    pruefe('Admin lädt Auskunft zur Box (Box, Leerungen, Notizen, Protokoll)',
      exportBox.status === 200 && /attachment; filename="qutiyaxeri-auskunft-/.test(exportBox.headers.get('content-disposition') || '')
      && exportBoxJson.box?.id === eigeneBox.id && exportBoxJson.notizen?.length >= 1 && exportBoxJson.aenderungsprotokoll?.length >= 1
      && exportBoxJson.einwilligung_unterschrift?.signature?.startsWith('data:image/png'),
      `Status ${exportBox.status}`);
    const exportBen = await call(`/api/export/benutzer/${vId}`, { token: admin.token });
    pruefe('Admin lädt Auskunft zum Vorstand (Profil, Boxen, Leerungen, Notizen)',
      exportBen.status === 200 && exportBen.json.profil?.id === vId && exportBen.json.zustaendig_fuer_boxen?.length >= 1 && exportBen.json.geschriebene_notizen?.length >= 1,
      `Status ${exportBen.status} ${exportBen.json.fehler || ''}`);
    const exportKaputt = await call('/api/export/box/abc', { token: admin.token });
    pruefe('Auskunft: ungültige Kennung wird abgelehnt', exportKaputt.status === 400, `Status ${exportKaputt.status}`);

    // ---------- Akquise ----------
    const { data: pV, error: pVErr } = await vorstandAktiv.c.from('prospects')
      .insert({ name: `Test-Laden ${kennung}`, location_type: 'laden', city: 'Köln', assigned_to: vId, next_contact: heute, created_by: a.user.id })
      .select('id, created_by, status').single();
    pruefe('Akquise: Vorstand schlägt Standort vor (Urheber setzt die Datenbank)', !pVErr && pV?.created_by === vId && pV?.status === 'angefragt', pVErr?.message);
    const { error: pFremdErr } = await vorstandAktiv.c.from('prospects').insert({ name: 'Für andere', assigned_to: a.user.id });
    pruefe('Akquise: Vorstand legt KEINEN Eintrag für andere an', !!pFremdErr, pFremdErr?.message);
    const { data: pVUpd, error: pVUpdErr } = await vorstandAktiv.c.from('prospects').update({ status: 'spaeter', notes: 'Inhaber im Urlaub' }).eq('id', pV?.id).select('status');
    pruefe('Akquise: Vorstand bearbeitet eigenen Eintrag', !pVUpdErr && pVUpd?.[0]?.status === 'spaeter', pVUpdErr?.message);
    const { error: pZustErr } = await vorstandAktiv.c.from('prospects').update({ assigned_to: a.user.id }).eq('id', pV?.id);
    pruefe('Akquise: Vorstand ändert die Zuständigkeit NICHT', pZustErr?.code === '42501', pZustErr?.code);
    const { error: pBoxErr } = await vorstandAktiv.c.from('prospects').update({ box_id: eigeneBox.id }).eq('id', pV?.id);
    pruefe('Akquise: Vorstand verknüpft KEINE Box', pBoxErr?.code === '42501', pBoxErr?.code);
    const { data: pA } = await admin.c.from('prospects').insert({ name: `Admin-Laden ${kennung}`, assigned_to: a.user.id, status: 'zugesagt' }).select('id').single();
    const { data: pFremdUpd } = await vorstandAktiv.c.from('prospects').update({ notes: 'gehackt' }).eq('id', pA?.id).select('id');
    pruefe('Akquise: Vorstand ändert fremden Eintrag NICHT', (pFremdUpd || []).length === 0);
    const { data: pSicht } = await vorstandAktiv.c.from('prospects').select('id').in('id', [pV?.id, pA?.id]);
    pruefe('Akquise: Vorstand sieht alle Einträge', pSicht?.length === 2);
    const { data: pVWeg } = await vorstandAktiv.c.from('prospects').delete().eq('id', pV?.id).select('id');
    pruefe('Akquise: Vorstand löscht NICHT', (pVWeg || []).length === 0);
    const { data: pUmw, error: pUmwErr } = await admin.c.from('prospects').update({ box_id: fremdeBox.id }).eq('id', pA?.id).select('box_id');
    pruefe('Akquise: Admin verknüpft zugesagten Standort mit neuer Box', !pUmwErr && pUmw?.[0]?.box_id === fremdeBox.id, pUmwErr?.message);
    const { data: pLog } = await admin.c.from('audit_log').select('action, changed_by').eq('table_name', 'prospects').eq('record_id', pV?.id);
    pruefe('Akquise: Änderungen stehen im Protokoll', (pLog || []).length >= 2 && pLog.every((l) => l.changed_by === vId));
    const { data: pAnon } = await createClient(SUPABASE_URL, SUPABASE_ANON_KEY, opts).from('prospects').select('id');
    pruefe('Akquise: ohne Anmeldung nichts lesbar', (pAnon || []).length === 0);
    const { data: pAWeg } = await admin.c.from('prospects').delete().in('id', [pV?.id, pA?.id]).select('id');
    pruefe('Akquise: Admin löscht Einträge', pAWeg?.length === 2);

    // ---------- Rechte pro Benutzer (Schalter auf der Benutzer-Seite) ----------
    const { error: selbstRechtErr } = await vorstandAktiv.c.from('profiles').update({ darf_alle_boxen: false }).eq('id', vId);
    pruefe('Rechte: Vorstand ändert eigene Rechte NICHT', selbstRechtErr?.code === '42501', selbstRechtErr?.code);
    const vRechtApi = await call(`/api/admin/users/${vId}`, { method: 'PATCH', token: vorstandAktiv.token, body: { darf_akquise: true } });
    pruefe('Rechte: Vorstand kann Rechte nicht über den Server setzen', vRechtApi.status === 403, `Status ${vRechtApi.status}`);

    const { data: rechtProspekt } = await admin.c.from('prospects').insert({ name: `Rechte-Test ${kennung}`, assigned_to: a.user.id }).select('id').single();
    const rechteAus = await call(`/api/admin/users/${vId}`, { method: 'PATCH', token: admin.token, body: { darf_alle_boxen: false, darf_akquise: false, darf_bericht: false } });
    pruefe('Rechte: Admin schaltet Bereiche aus', rechteAus.status === 200 && rechteAus.json.darf_alle_boxen === false && rechteAus.json.darf_akquise === false && rechteAus.json.darf_bericht === false, `Status ${rechteAus.status} ${rechteAus.json.fehler || ''}`);

    const { data: nurEigene } = await vorstandAktiv.c.from('boxes').select('id').in('id', [eigeneBox.id, fremdeBox.id]);
    pruefe('Rechte: ohne „Alle Boxen“ nur die eigene Box', nurEigene?.length === 1 && nurEigene[0].id === eigeneBox.id, JSON.stringify(nurEigene));
    const { data: nurEigeneSicht } = await vorstandAktiv.c.from('boxes_overview').select('id').in('id', [eigeneBox.id, fremdeBox.id]);
    pruefe('Rechte: auch in der Übersicht nur die eigene Box', nurEigeneSicht?.length === 1);
    const { data: fremdeLeerungen } = await vorstandAktiv.c.from('emptyings').select('id, box_id').eq('box_id', fremdeBox.id);
    const { data: fremdeLeerungenAdmin } = await admin.c.from('emptyings').select('id').eq('box_id', fremdeBox.id);
    pruefe('Rechte: Leerungen fremder Boxen unsichtbar', (fremdeLeerungen || []).length === 0, `Admin sieht ${fremdeLeerungenAdmin?.length}`);
    const { data: eigeneNotizen } = await vorstandAktiv.c.from('box_notes').select('id').eq('box_id', eigeneBox.id);
    pruefe('Rechte: eigene Notizen bleiben sichtbar', (eigeneNotizen || []).length >= 1);
    const { data: ohneAkquise } = await vorstandAktiv.c.from('prospects').select('id');
    pruefe('Rechte: ohne „Akquise“ keine Akquise-Einträge', (ohneAkquise || []).length === 0);
    const { error: ohneAkquiseNeu } = await vorstandAktiv.c.from('prospects').insert({ name: 'Darf nicht', assigned_to: vId });
    pruefe('Rechte: ohne „Akquise“ kein Vorschlagen', !!ohneAkquiseNeu, ohneAkquiseNeu?.message);
    const { data: adminSiehtAlles } = await admin.c.from('boxes').select('id').in('id', [eigeneBox.id, fremdeBox.id]);
    pruefe('Rechte: Admin sieht weiterhin alles', adminSiehtAlles?.length === 2);

    const rechteAn = await call(`/api/admin/users/${vId}`, { method: 'PATCH', token: admin.token, body: { darf_alle_boxen: true, darf_akquise: true, darf_bericht: true } });
    const { data: wiederAlle } = await vorstandAktiv.c.from('boxes').select('id').in('id', [eigeneBox.id, fremdeBox.id]);
    const { data: wiederAkquise } = await vorstandAktiv.c.from('prospects').select('id').eq('id', rechtProspekt?.id);
    pruefe('Rechte: wieder eingeschaltet → alles sichtbar', rechteAn.status === 200 && wiederAlle?.length === 2 && wiederAkquise?.length === 1);
    await admin.c.from('prospects').delete().eq('id', rechtProspekt?.id);

    // ---------- Archiv und Löschen ----------
    const { error: vArchivErr } = await vorstandAktiv.c.from('boxes').update({ status: 'eingezogen' }).eq('id', eigeneBox.id);
    pruefe('Vorstand archiviert KEINE Box', !!vArchivErr, vArchivErr?.message);
    const { data: archiviert, error: archivErr } = await admin.c.from('boxes').update({ status: 'eingezogen' }).eq('id', eigeneBox.id).select('retired_at');
    pruefe('Admin archiviert Box, Datum wird gesetzt', !archivErr && archiviert?.[0]?.retired_at === heute, archivErr?.message || JSON.stringify(archiviert));
    const { data: archivSicht } = await vorstandAktiv.c.from('boxes_overview').select('due_status, retired_at').eq('id', eigeneBox.id).single();
    pruefe('Archivierte Box: Status „eingezogen“ in der Übersicht', archivSicht?.due_status === 'eingezogen' && archivSicht?.retired_at === heute);
    const { data: datumFest } = await admin.c.from('boxes').update({ retired_at: '2000-01-01' }).eq('id', eigeneBox.id).select('retired_at');
    pruefe('Archiv-Datum lässt sich nicht von Hand ändern', datumFest?.[0]?.retired_at === heute, JSON.stringify(datumFest));
    const { error: archivLeerErr } = await vorstandAktiv.c.from('emptyings').insert({ box_id: eigeneBox.id, emptied_at: tagVersetzt(-1) });
    pruefe('Archivierte Box kann der Vorstand nicht leeren', !!archivLeerErr, archivLeerErr?.message);
    const { data: reaktiviert } = await admin.c.from('boxes').update({ status: 'aktiv' }).eq('id', eigeneBox.id).select('retired_at, status');
    pruefe('Wieder aktiviert: Archiv-Datum entfernt', reaktiviert?.[0]?.status === 'aktiv' && reaktiviert?.[0]?.retired_at === null);
    const { data: vWeg } = await vorstandAktiv.c.from('boxes').delete().eq('id', eigeneBox.id).select('id');
    pruefe('Vorstand löscht KEINE Box', (vWeg || []).length === 0);
    const { data: aWeg } = await admin.c.from('boxes').delete().eq('id', fremdeBox.id).select('id');
    const { data: logWeg } = await admin.c.from('audit_log').select('action, changed_by').eq('table_name', 'boxes').eq('record_id', fremdeBox.id).eq('action', 'delete');
    pruefe('Admin löscht Box, Löschung steht im Protokoll', aWeg?.length === 1 && logWeg?.[0]?.changed_by === a.user.id);

    await admin.c.from('boxes').delete().in('id', neueBoxen.map((b) => b.id));

    // Registrierung über die Supabase-API
    const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, opts);
    const { data: su, error: suErr } = await anon.auth.signUp({ email: `test-signup-${kennung}@example.com`, password: crypto.randomBytes(12).toString('hex') });
    if (su?.user?.id) angelegt.push(su.user.id);
    pruefe('Registrierung über die Supabase-API ist gesperrt', !!suErr && !su?.user, suErr?.message || 'Registrierung ging durch!');

    // ---------- E-Mail-Erinnerung ----------
    const { mailsBauen, erinnerungSenden } = require('../src/notify');
    const { dankMailsBauen, dankStichtag } = require('../src/notify');
    {
      const leuteD = [
        { id: 'A', full_name: 'Anna Admin', email: 'a@example.com', role: 'admin', notify_email: true, active: true, language: 'de' },
        { id: 'T', full_name: 'Tarik Admin', email: 't@example.com', role: 'admin', notify_email: true, active: true, language: 'tr' },
        { id: 'X', full_name: 'Aus Admin', email: 'x@example.com', role: 'admin', notify_email: false, active: true },
        { id: 'V', full_name: 'Veli Vorstand', email: 'v@example.com', role: 'vorstand', notify_email: true, active: true },
      ];
      const db = (id, extra) => ({ id, code: id, title: `Laden ${id}`, street: 'Weg', house_number: '1', zip: '50667', city: 'Köln', status: 'aktiv', assigned_name: null, ...extra });
      const dm = dankMailsBauen({
        heute: '2026-12-15', appUrl: 'https://app.example', personen: leuteD,
        boxen: [db('D1', { dank_faellig: true, last_thanked_at: null }), db('D2', { dank_faellig: true, last_thanked_at: '2025-12-01' }), db('D3', { dank_faellig: false, last_thanked_at: '2026-06-01' })],
      });
      const dmDe = dm.find((m) => m.an === 'a@example.com');
      const dmTr = dm.find((m) => m.an === 't@example.com');
      pruefe('Dank-Mail: nur an Admins mit Erinnerung, Vorstand bekommt keine', dm.length === 2 && !dm.some((m) => m.an === 'v@example.com' || m.an === 'x@example.com'));
      pruefe('Dank-Mail: listet nur fällige Boxen, mit „noch nie“ und letztem Datum',
        dmDe?.text.includes('Laden D1') && dmDe.text.includes('noch nie bedankt') && dmDe.text.includes('1.12.2025') && !dmDe.text.includes('Laden D3')
        && dmDe.html.includes('/boxen?dank=1') && dmDe.betreff.includes('2 Boxen'));
      pruefe('Dank-Mail: auf Türkisch für türkische Admins', dmTr?.betreff.includes('Teşekkür') && dmTr.text.includes('hiç teşekkür edilmedi'));
      pruefe('Dank-Mail: keine Mail, wenn nichts fällig ist', dankMailsBauen({ heute: '2026-12-15', appUrl: 'x', personen: leuteD, boxen: [db('D3', { dank_faellig: false })] }).length === 0);
      pruefe('Dank-Stichtag: am Tag und bis 30 Tage danach, nicht davor, ohne Datum nie',
        dankStichtag('2025-12-15', '2026-12-15').faellig && dankStichtag('2025-12-15', '2027-01-14').faellig === false
        && dankStichtag('2025-12-15', '2026-12-14').faellig === false && dankStichtag('2025-12-15', '2026-12-31').faellig
        && dankStichtag(null, '2026-12-15').faellig === false && dankStichtag('2024-02-29', '2026-02-28').faellig);
    }
    const box = (id, status, wer, extra = {}) => ({
      id, code: id, title: `Box ${id}`, street: 'Teststr.', house_number: '1', zip: '12345', city: 'Teststadt',
      lat: 50, lng: 7, assigned_to: wer, assigned_name: wer ? `Person ${wer}` : null,
      next_due_at: status === 'ueberfaellig' ? '2026-11-10' : '2026-11-20', due_status: status, status: 'aktiv', open_problems: 0, ...extra,
    });
    const leute = [
      { id: 'A', full_name: 'Anna Admin', email: 'a@example.com', role: 'admin', notify_email: true, active: true },
      { id: 'V', full_name: 'Veli Vorstand', email: 'v@example.com', role: 'vorstand', notify_email: true, active: true },
      { id: 'O', full_name: 'Olga Ohne', email: 'o@example.com', role: 'vorstand', notify_email: false, active: true },
      { id: 'X', full_name: 'Xaver Aus', email: 'x@example.com', role: 'vorstand', notify_email: true, active: false },
    ];
    const testMails = mailsBauen({
      heute: '2026-11-16', appUrl: 'https://app.example',
      boxen: [box('B1', 'ueberfaellig', 'V'), box('B2', 'diese_woche', 'V'), box('B3', 'diese_woche', null), box('B4', 'diese_woche', 'O'), box('B5', 'diese_woche', 'X'), box('B6', 'spaeter', 'V')],
      personen: leute,
      probleme: [{ text: 'Deckel <kaputt>', created_at: '2026-11-15', box: { id: 'B3', title: 'Box B3', code: 'B3' } }],
    });
    const anV = testMails.find((m) => m.an === 'v@example.com');
    const anA = testMails.find((m) => m.an === 'a@example.com');
    pruefe('Mail: Vorstand bekommt nur seine fälligen Boxen', anV && anV.boxen === 2 && anV.text.includes('Box B1') && !anV.text.includes('Box B6') && !anV.text.includes('Box B3'));
    pruefe('Mail: Betreff nennt überfällig und diese Woche', anV?.betreff === 'QutîyaXeri: 2 Boxen leeren (1 überfällig, 1 diese Woche)', anV?.betreff);
    pruefe('Mail: ohne Haken oder deaktiviert keine Mail', !testMails.some((m) => ['o@example.com', 'x@example.com'].includes(m.an)));
    pruefe('Mail: Admin-Übersicht mit allen fälligen, Niemand-Hinweis und Problem',
      anA && anA.boxen === 5 && anA.text.includes('niemanden zugewiesen') && anA.text.includes('Deckel <kaputt>') && anA.html.includes('Deckel &lt;kaputt&gt;') && !anA.html.includes('<kaputt>'));
    pruefe('Mail: Google-Maps-Link und Link zur Box', anV?.text.includes('https://www.google.com/maps/search/?api=1&query=50%2C7') && anV?.html.includes('https://app.example/box?id=B1'));
    const ruhig = mailsBauen({ heute: '2026-11-16', appUrl: 'x', boxen: [box('B6', 'spaeter', 'V')], personen: leute, probleme: [] });
    pruefe('Mail: nichts fällig, keine Probleme = keine Mail', ruhig.length === 0);
    const trMails = mailsBauen({
      heute: '2026-11-16', appUrl: 'https://app.example',
      boxen: [box('B1', 'ueberfaellig', 'V'), box('B2', 'diese_woche', 'V')],
      personen: leute.map((x) => (x.id === 'V' || x.id === 'A' ? { ...x, language: 'tr' } : x)),
      probleme: [],
    });
    const trV = trMails.find((m) => m.an === 'v@example.com');
    const trA = trMails.find((m) => m.an === 'a@example.com');
    pruefe('Mail auf Türkisch, wenn im Profil Türkçe gewählt', trV?.sprache === 'tr' && trV.betreff === 'QutîyaXeri: 2 kutu boşaltılacak (1 gecikmiş, 1 bu hafta)' && trV.text.includes('Merhaba Veli') && trV.html.includes('lang="tr"') && trA?.betreff.includes('haftalık özet'), trV?.betreff);

    const kontakt = (id, wer, next_contact, extra = {}) => ({
      id, name: `Laden ${id}`, city: 'Köln', contact_person: 'Herr K', phone: '0221 1', status: 'angefragt',
      next_contact, assigned_to: wer, assigned_name: wer ? `Person ${wer}` : null, ...extra,
    });
    const akqMails = mailsBauen({
      heute: '2026-11-16', appUrl: 'https://app.example', personen: leute, probleme: [],
      boxen: [box('B6', 'spaeter', 'V')],
      kontakte: [kontakt('K1', 'V', '2026-11-12'), kontakt('K2', 'V', '2026-11-22'), kontakt('K3', 'V', '2026-11-23'),
        kontakt('K4', 'V', '2026-11-18', { status: 'abgelehnt' }), kontakt('K5', null, '2026-11-17')],
    });
    const akqV = akqMails.find((m) => m.an === 'v@example.com');
    const akqA = akqMails.find((m) => m.an === 'a@example.com');
    pruefe('Mail: nur Akquise-Kontakte fällig → eigene Mail mit Kontakten bis Sonntag',
      akqV?.kontakte === 2 && akqV.betreff === 'QutîyaXeri: 2 Akquise-Kontakte diese Woche' && akqV.text.includes('Laden K1') && akqV.text.includes('Laden K2')
      && !akqV.text.includes('Laden K3') && !akqV.text.includes('Laden K4') && akqV.html.includes('https://app.example/standort?id=K1'), akqV?.betreff);
    pruefe('Mail: Admin-Übersicht nennt alle Akquise-Kontakte', akqA?.kontakte === 3 && akqA.text.includes('Laden K5') && akqA.betreff.includes('3 Akquise-Kontakte'), akqA?.betreff);
    const mitBeidem = mailsBauen({
      heute: '2026-11-16', appUrl: 'x', personen: leute, probleme: [],
      boxen: [box('B1', 'ueberfaellig', 'V')], kontakte: [kontakt('K1', 'V', '2026-11-16')],
    }).find((m) => m.an === 'v@example.com');
    const ohneRechtMail = mailsBauen({
      heute: '2026-11-16', appUrl: 'x', probleme: [],
      personen: leute.map((x) => (x.id === 'V' ? { ...x, darf_akquise: false } : x)),
      boxen: [box('B1', 'ueberfaellig', 'V')], kontakte: [kontakt('K1', 'V', '2026-11-16')],
    }).find((m) => m.an === 'v@example.com');
    pruefe('Mail: ohne Akquise-Recht keine Akquise-Kontakte', ohneRechtMail?.kontakte === 0 && !ohneRechtMail.text.includes('Laden K1'));
    pruefe('Mail: Boxen und Akquise zusammen in einer Mail', mitBeidem?.betreff === 'QutîyaXeri: 1 Box leeren (1 überfällig), 1 Akquise-Kontakt' && mitBeidem.text.includes('AKQUISE: BITTE MELDEN'), mitBeidem?.betreff);

    const probe = await erinnerungSenden({ probelauf: true, log: () => {} });
    pruefe('Probelauf mit echten Daten läuft ohne Versand', probe.probelauf === true && Array.isArray(probe.mails));

    const { error: vMailRunErr } = await vorstandAktiv.c.from('mail_runs').insert({ week_start: '2000-01-03' });
    pruefe('Vorstand kann keinen Versand-Eintrag anlegen', !!vMailRunErr, vMailRunErr?.message);
    const { error: aMailRunErr } = await admin.c.from('mail_runs').insert({ week_start: '2000-01-03' });
    pruefe('Auch Admin kann Versand-Eintrag nur über den Server anlegen', !!aMailRunErr, aMailRunErr?.message);

    // ---------- Bericht (Berechnung aus dem Browser-Modul) ----------
    const berichtText = require('fs').readFileSync(path.join(__dirname, '../public/js/bericht-rechnen.js'), 'utf8');
    const { berichtRechnen, monatePlus, csvZelle } = await import(`data:text/javascript,${encodeURIComponent(berichtText)}`);
    pruefe('Bericht: Monate wie in der Datenbank (31.01. + 1 = 28.02.)', monatePlus('2026-01-31', 1) === '2026-02-28' && monatePlus('2024-11-30', 3) === '2025-02-28' && monatePlus('2026-03-15', 3) === '2026-06-15');
    const bb = (id, extra) => ({ id, code: id, title: `Box ${id}`, location_type: 'laden', city: 'Köln', interval_months: 3, lat: 50, lng: 7, retired_at: null, ...extra });
    const rb = berichtRechnen({
      von: '2026-01-01', bis: '2026-12-31',
      namen: new Map([['V', 'Veli'], ['A', 'Anna']]),
      boxen: [
        bb('A1', { placed_at: '2025-10-01' }),                                         // alt, aktiv
        bb('A2', { placed_at: '2026-03-01', location_type: 'privat', city: 'Bonn' }),  // neu 2026
        bb('A3', { placed_at: '2025-01-01', retired_at: '2026-06-30' }),               // 2026 eingezogen
        bb('A4', { placed_at: '2027-01-05' }),                                         // erst danach
      ],
      leerungen: [
        { box_id: 'A1', emptied_at: '2025-12-20', emptied_by: 'V' },  // vor dem Zeitraum (zählt nicht, ist aber Grundlage)
        { box_id: 'A1', emptied_at: '2026-03-20', emptied_by: 'V' },  // fällig 20.03. → pünktlich
        { box_id: 'A1', emptied_at: '2026-07-01', emptied_by: 'A' },  // fällig 20.06. → 11 Tage zu spät
        { box_id: 'A2', emptied_at: '2026-06-01', emptied_by: 'V' },  // fällig 01.06. → pünktlich
        { box_id: 'A3', emptied_at: '2026-02-01', emptied_by: null }, // fällig 01.04.2025 (ohne frühere) → spät
        { box_id: 'A1', emptied_at: '2027-01-02', emptied_by: 'V' },  // danach
      ],
      akquise: [
        { status: 'zugesagt', created_at: '2026-05-01T10:00:00Z', box_id: 'A2' },
        { status: 'abgelehnt', created_at: '2026-06-01T10:00:00Z', box_id: null },
        { status: 'angefragt', created_at: '2025-06-01T10:00:00Z', box_id: null },
      ],
    });
    pruefe('Bericht: aktive, neue und eingezogene Boxen', rb.aktiv === 2 && rb.neu === 1 && rb.eingezogen === 1, JSON.stringify([rb.aktiv, rb.neu, rb.eingezogen]));
    pruefe('Bericht: Leerungen und Pünktlichkeit', rb.leerungen === 4 && rb.puenktlich === 2 && rb.verspaetet === 2, JSON.stringify([rb.leerungen, rb.puenktlich, rb.verspaetet]));
    pruefe('Bericht: Leerungen pro Person', rb.proPerson.find((x) => x.name === 'Veli')?.anzahl === 2 && rb.proPerson.find((x) => x.name === 'Anna')?.anzahl === 1 && rb.proPerson.find((x) => x.name === 'Ohne Person (z. B. Import)')?.anzahl === 1);
    pruefe('Bericht: nach Art und Ort (nur aktive)', JSON.stringify(rb.nachOrt) === JSON.stringify([['Bonn', 1], ['Köln', 1]]) && rb.nachArt.length === 2);
    pruefe('Bericht: Akquise im Zeitraum', rb.akquiseNeu === 2 && rb.akquiseStatus.zugesagt === 1 && rb.akquiseStatus.abgelehnt === 1 && rb.akquiseUmgewandelt === 1);
    pruefe('Bericht: pro Box mit eingezogener Box, ohne spätere Box', rb.proBox.map((b) => b.code).join() === 'A1,A2,A3' && rb.proBox[0].leerungen === 2 && rb.proBox[2].aktiv === false);
    pruefe('CSV: Formeln werden entschärft, Semikolon in Anführungszeichen', csvZelle('=HYPERLINK(1)') === "'=HYPERLINK(1)" && csvZelle('a;b') === '"a;b"' && csvZelle('Sag "Hallo"') === '"Sag ""Hallo"""' && csvZelle('Köln') === 'Köln' && csvZelle('x"; y') === '"x""; y"');

    // Adresse zerlegen (Modul aus dem Browser)
    const modulText = require('fs').readFileSync(path.join(__dirname, '../public/js/adresse-teilen.js'), 'utf8');
    const { adresseTeilen } = await import(`data:text/javascript,${encodeURIComponent(modulText)}`);
    const faelle = [
      ['Max-Muster-Straße 29 A, 50667 Köln', 'Max-Muster-Straße|29 A|50667|Köln'],
      ['Hohe Straße 12, 50667 Köln', 'Hohe Straße|12|50667|Köln'],
      ['50667 Köln, Hohe Straße 12a', 'Hohe Straße|12a|50667|Köln'],
      ['Venloer Str. 300\n50823 Köln\nDeutschland', 'Venloer Str.|300|50823|Köln'],
      ['Am Hof 3-5, D-50667 Köln', 'Am Hof|3-5|50667|Köln'],
      ['Hohe Straße 12, Altstadt-Süd, 50667 Köln', 'Hohe Straße|12|50667|Köln'],
    ];
    const falsch = faelle.filter(([t, soll]) => { const r = adresseTeilen(t); return !r || [r.strasse, r.nr, r.plz, r.ort].join('|') !== soll; });
    pruefe('Komplette Adresse wird in Straße, Nr., PLZ, Ort zerlegt', !falsch.length, falsch.map((f) => f[0]).join('; '));

    // App aufs Handy (PWA)
    const manifest = await fetch(`${BASE}/manifest.webmanifest`);
    const mJson = await manifest.json().catch(() => ({}));
    pruefe('Manifest: Name, Start, Symbole', manifest.headers.get('content-type')?.includes('manifest+json') && mJson.name === 'QutîyaXeri' && mJson.display === 'standalone' && mJson.icons?.length === 3);
    const sw = await fetch(`${BASE}/sw.js`);
    pruefe('Service Worker wird nicht zwischengespeichert', sw.status === 200 && sw.headers.get('cache-control') === 'no-cache' && sw.headers.get('content-type')?.includes('javascript'));
    for (const bild of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']) {
      const r = await fetch(`${BASE}/icons/${bild}`);
      pruefe(`Symbol ${bild} vorhanden`, r.status === 200 && r.headers.get('content-type') === 'image/png');
    }

    // Seiten
    const cfg = await fetch(`${BASE}/config.js`).then((r) => r.text());
    pruefe('config.js enthält keinen Secret Key', !cfg.includes(SUPABASE_SERVICE_ROLE_KEY) && cfg.includes(SUPABASE_ANON_KEY));
    // Vereinsdaten (Stammdaten): nur Admin ändert, Werte landen in den Texten
    const { data: vereinVorher } = await service.from('verein').select('*').single();
    const { data: vVerein, error: vVereinErr } = await vorstandAktiv.c.from('verein').update({ name: 'Gehackt' }).eq('id', vereinVorher.id).select('id');
    pruefe('Vorstand ändert die Vereinsdaten NICHT', !!vVereinErr || (vVerein || []).length === 0);
    const { data: vVereinLesen } = await vorstandAktiv.c.from('verein').select('name');
    pruefe('Vorstand kann die Vereinsdaten lesen', vVereinLesen?.length === 1);
    const { data: anonVerein } = await createClient(SUPABASE_URL, SUPABASE_ANON_KEY, opts).from('verein').select('id');
    pruefe('Ohne Anmeldung keine Vereinsdaten über die API', (anonVerein || []).length === 0);
    const testName = `Testverein ${kennung} <b>`;
    const { data: aVerein, error: aVereinErr } = await admin.c.from('verein')
      .update({ name: testName, email: `info-${kennung}@example.com`, datenschutz_email: null }).eq('id', vereinVorher.id).select('id');
    pruefe('Admin ändert die Vereinsdaten', !aVereinErr && aVerein?.length === 1, aVereinErr?.message);
    const mitVerein = await call('/api/inhalt/datenschutz');
    pruefe('Vereinsdaten werden in die Datenschutzerklärung eingesetzt (sicher, mit E-Mail-Link)',
      mitVerein.json.html?.includes(`Testverein ${kennung} &lt;b&gt;`) && !mitVerein.json.html.includes('[Vereinsname]')
      && mitVerein.json.html.includes(`href="mailto:info-${kennung}@example.com"`) && !mitVerein.json.html.includes('[E-Mail-Adresse für Datenschutzfragen]'));
    const mitVereinTr = await call('/api/inhalt/einwilligung?sprache=tr');
    pruefe('Vereinsname auch im türkischen Formular', mitVereinTr.json.html?.includes(`Testverein ${kennung}`) && !mitVereinTr.json.html.includes('[Derneğin adı]'));
    const { data: vereinLog } = await admin.c.from('audit_log').select('changed_by').eq('table_name', 'verein').order('changed_at', { ascending: false }).limit(1);
    pruefe('Änderung der Vereinsdaten steht im Protokoll', vereinLog?.[0]?.changed_by === a.user.id);
    const { data: vDank } = await vorstandAktiv.c.from('verein').update({ dank_datum: '2026-12-15', logo: 'data:image/png;base64,AAAA' }).eq('id', vereinVorher.id).select('id');
    pruefe('Vereinsdaten: Vorstand ändert Dank-Datum und Logo NICHT', (vDank || []).length === 0);
    const { error: logoSvgErr } = await admin.c.from('verein').update({ logo: '<svg onload=alert(1)>' }).eq('id', vereinVorher.id);
    const { error: logoDataSvgErr } = await admin.c.from('verein').update({ logo: 'data:image/svg+xml;base64,PHN2Zz4=' }).eq('id', vereinVorher.id);
    pruefe('Vereinsdaten: Logo nur als PNG/JPEG-Bild', !!logoSvgErr && !!logoDataSvgErr);
    const { data: aDank, error: aDankErr } = await admin.c.from('verein')
      .update({ dank_datum: '2026-12-15', logo: 'data:image/png;base64,iVBORw0KGgo=' }).eq('id', vereinVorher.id).select('dank_datum');
    pruefe('Vereinsdaten: Admin setzt Dank-Datum und Logo', !aDankErr && aDank?.[0]?.dank_datum === '2026-12-15', aDankErr?.message);
    const brief = await call('/api/inhalt/dankesbrief');
    const briefTr = await call('/api/inhalt/dankesbrief?sprache=tr');
    pruefe('Dankesbrief-Text (DE/TR) mit Vereinsname, Boxname bleibt Platzhalter',
      brief.status === 200 && brief.json.html?.includes(`Testverein ${kennung}`) && brief.json.html.includes('[Name der Box]')
      && briefTr.json.sprache === 'tr' && briefTr.json.html?.includes('[Kutunun adı]'), `Status ${brief.status}`);
    const { id: _id, einzeln: _e, updated_at: _u, ...vereinAlt } = vereinVorher;
    await service.from('verein').update(vereinAlt).eq('id', vereinVorher.id);

    const ds = await call('/api/inhalt/datenschutz');
    pruefe('Datenschutzerklärung ohne Anmeldung abrufbar', ds.status === 200 && ds.json.html?.includes('<h1>') && !ds.json.html.includes('<script'), `Status ${ds.status}`);
    const dsTr = await call('/api/inhalt/einwilligung?sprache=tr');
    pruefe('Einwilligungstext auf Türkisch', dsTr.status === 200 && dsTr.json.sprache === 'tr', `Status ${dsTr.status}`);
    const dsFremd = await call('/api/inhalt/..%2F.env');
    pruefe('Inhalte: nur erlaubte Texte, keine anderen Dateien', dsFremd.status === 404 && !JSON.stringify(dsFremd.json).includes('SUPABASE'), `Status ${dsFremd.status}`);
    const { markdownZuHtml } = require('../src/markdown');
    pruefe('Markdown: HTML und javascript:-Links werden nicht ausgeführt',
      !markdownZuHtml('<img src=x onerror=alert(1)> [x](javascript:alert(1))').match(/<img|href="javascript/));
    for (const seite of ['/login', '/passwort', '/', '/profil', '/benutzer', '/datenschutz', '/js/datenschutz.js', '/bericht', '/js/bericht.js', '/js/bericht-rechnen.js', '/akquise', '/js/akquise.js', '/js/akquise-text.js', '/standort', '/js/standort.js', '/einwilligung', '/js/einwilligung.js', '/boxen', '/box', '/js/box-aktivitaet.js', '/dankesbrief', '/js/dankesbrief.js', '/js/eintragen.js', '/js/karten-menue.js', '/js/adresse-teilen.js', '/protokoll', '/js/protokoll.js', '/js/protokoll-text.js', '/offline', '/vendor/markercluster/leaflet.markercluster.js', '/vendor/leaflet/leaflet.js']) {
      const r = await fetch(BASE + seite);
      pruefe(`Seite ${seite} lädt`, r.status === 200 && Boolean(r.headers.get('content-security-policy')), `Status ${r.status}`);
    }
  } finally {
    for (const id of angelegt) await service.auth.admin.deleteUser(id);
    console.log(`\nTestkonten gelöscht: ${angelegt.length}`);
    server.kill();
  }

  console.log(fehler ? `\n${fehler} Test(s) FEHLGESCHLAGEN` : '\nAlle Tests bestanden.');
  process.exit(fehler ? 1 : 0);
}

main().catch(async (err) => {
  console.error('Abbruch:', err.message || err);
  for (const id of angelegt) await service.auth.admin.deleteUser(id).catch(() => {});
  process.exit(1);
});
