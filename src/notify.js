// Wöchentliche E-Mail-Erinnerung (Montag 7:00, Europe/Berlin)
// - Jede zuständige Person: ihre Boxen, die bis Sonntag fällig oder überfällig sind
// - Admin: Gesamtübersicht inkl. nicht zugewiesener Boxen und offener Probleme
// Wird vom Skript `npm run notify` und vom Zeitplan im Server benutzt.

const nodemailer = require('nodemailer');
const { adminClient } = require('./supabase');

const APP_NAME = 'QutîyaXeri';
const FAELLIG = ['ueberfaellig', 'diese_woche'];

// ---------- Datum (immer deutsche Zeit) ----------

function berlinHeute(jetzt = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(jetzt); // YYYY-MM-DD
}

function berlinZeit(jetzt = new Date()) {
  const teile = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(jetzt).map((p) => [p.type, p.value]));
  return { wochentag: teile.weekday, stunde: Number(teile.hour), minute: Number(teile.minute) };
}

function tagPlus(iso, tage) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

function wochenMontag(iso) {
  const tag = new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 = So
  return tagPlus(iso, -((tag + 6) % 7));
}

function datumDe(iso) {
  return new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`));
}

function datumOhneTag(iso) {
  return new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`));
}

function tageZwischen(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

// ---------- Texte ----------

function esc(t) {
  return String(t ?? '').replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[z]));
}

function adresse(b) {
  const strasse = [b.street, b.house_number].filter(Boolean).join(' ');
  return [strasse, [b.zip, b.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

function mapsLink(b) {
  const ziel = Number.isFinite(b.lat) && Number.isFinite(b.lng) ? `${b.lat},${b.lng}` : adresse(b);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ziel)}`;
}

function faelligText(b, heute) {
  const tage = tageZwischen(heute, b.next_due_at);
  if (tage < 0) return tage === -1 ? 'seit gestern überfällig' : `seit ${-tage} Tagen überfällig`;
  if (tage === 0) return 'heute fällig';
  if (tage === 1) return 'morgen fällig';
  return `fällig ${datumDe(b.next_due_at)}`;
}

const nachFaelligkeit = (a, b) => a.next_due_at.localeCompare(b.next_due_at) || a.title.localeCompare(b.title, 'de');

function anzahl(n, eins, viele) {
  return `${n} ${n === 1 ? eins : viele}`;
}

// ---------- Mail-Bausteine ----------

function boxText(b, heute, { mitPerson = false } = {}) {
  const zeilen = [
    `- ${b.title} (${b.code})`,
    `  ${adresse(b)}`,
    `  ${faelligText(b, heute)}${mitPerson ? `, zuständig: ${b.assigned_name || 'NIEMAND'}` : ''}`,
  ];
  if (b.open_problems) zeilen.push(`  ⚠ ${anzahl(b.open_problems, 'offenes Problem', 'offene Probleme')}`);
  zeilen.push(`  Karte: ${mapsLink(b)}`);
  return zeilen.join('\n');
}

function boxHtml(b, heute, appUrl, { mitPerson = false } = {}) {
  const rot = b.due_status === 'ueberfaellig';
  return `
  <tr><td style="padding:14px 0;border-top:1px solid #cbd6d0;">
    <div style="font-weight:700;font-size:17px;"><a href="${esc(`${appUrl}/box?id=${b.id}`)}" style="color:#17302c;">${esc(b.title)}</a>
      <span style="font-weight:400;color:#4a5f5a;font-size:14px;"> ${esc(b.code)}</span></div>
    <div style="color:#4a5f5a;">${esc(adresse(b))}</div>
    <div style="font-weight:700;color:${rot ? '#b42318' : '#b54708'};">${esc(faelligText(b, heute))}</div>
    ${mitPerson ? `<div style="color:#4a5f5a;">Zuständig: ${b.assigned_name ? esc(b.assigned_name) : '<strong style="color:#b42318;">niemand</strong>'}</div>` : ''}
    ${b.open_problems ? `<div style="color:#b42318;font-weight:700;">⚠ ${esc(anzahl(b.open_problems, 'offenes Problem', 'offene Probleme'))}</div>` : ''}
    <div style="margin-top:4px;"><a href="${esc(mapsLink(b))}" style="color:#1f5c55;">In Google Maps öffnen</a></div>
    <div><a href="${esc(`${appUrl}/box?id=${b.id}`)}" style="color:#1f5c55;">In der App als geleert eintragen</a></div>
  </td></tr>`;
}

function rahmenHtml(titel, inhalt, appUrl) {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titel)}</title></head><body style="margin:0;background:#eef3f0;font-family:'Segoe UI',Roboto,Arial,sans-serif;color:#17302c;font-size:16px;line-height:1.5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f0;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #cbd6d0;border-radius:16px;">
<tr><td style="padding:20px 24px 8px;">
  <div style="font-weight:700;color:#1f5c55;">${APP_NAME}</div>
  <div style="width:44px;height:6px;border-radius:3px;background:#17302c;border-bottom:2px solid #c4912f;margin:6px 0 14px;"></div>
  <h1 style="font-size:22px;margin:0 0 8px;">${esc(titel)}</h1>
</td></tr>
<tr><td style="padding:0 24px 20px;">${inhalt}</td></tr>
<tr><td style="padding:14px 24px 20px;border-top:1px solid #cbd6d0;font-size:13px;color:#4a5f5a;">
  Diese Erinnerung kommt jeden Montag. Abbestellen: in der App unter <a href="${esc(`${appUrl}/profil`)}" style="color:#1f5c55;">Profil</a> den Haken „Montags per E-Mail erinnern“ entfernen.
</td></tr></table></td></tr></table></body></html>`;
}

function betreffPerson(boxen) {
  const ueber = boxen.filter((b) => b.due_status === 'ueberfaellig').length;
  const woche = boxen.length - ueber;
  const teile = [];
  if (ueber) teile.push(`${ueber} überfällig`);
  if (woche) teile.push(`${woche} diese Woche`);
  return `${APP_NAME}: ${anzahl(boxen.length, 'Box', 'Boxen')} leeren (${teile.join(', ')})`;
}

// ---------- Mails bauen (ohne Datenbank, gut testbar) ----------

/**
 * @param {object} d
 * @param {Array} d.boxen      Zeilen aus boxes_overview (nur aktive)
 * @param {Array} d.personen   Profile (id, full_name, email, role, notify_email, active)
 * @param {Array} d.probleme   offene Probleme { text, created_at, box: { id, title, code } }
 * @param {string} d.heute     YYYY-MM-DD (Berlin)
 * @param {string} d.appUrl
 * @returns {Array<{an, name, art, betreff, text, html, boxen}>}
 */
function mailsBauen({ boxen, personen, probleme, heute, appUrl }) {
  const faellige = boxen.filter((b) => b.status === 'aktiv' && FAELLIG.includes(b.due_status)).sort(nachFaelligkeit);
  const empfaenger = personen.filter((p) => p.active && p.notify_email && p.email);
  const mails = [];
  const sonntag = tagPlus(wochenMontag(heute), 6);

  // Persönliche Mails (Admins bekommen stattdessen die Übersicht)
  for (const p of empfaenger.filter((x) => x.role !== 'admin')) {
    const eigene = faellige.filter((b) => b.assigned_to === p.id);
    if (!eigene.length) continue;
    const vorname = (p.full_name || '').split(' ')[0] || 'Hallo';
    const einleitung = `Hallo ${vorname},\n\ndiese ${anzahl(eigene.length, 'Box ist', 'Boxen sind')} bis Sonntag, ${datumOhneTag(sonntag)}, zu leeren:`;
    mails.push({
      an: p.email,
      name: p.full_name,
      art: 'person',
      boxen: eigene.length,
      betreff: betreffPerson(eigene),
      text: `${einleitung}\n\n${eigene.map((b) => boxText(b, heute)).join('\n\n')}\n\nNach dem Leeren bitte in der App „Jetzt geleert“ tippen: ${appUrl}\n\nViele Grüße\n${APP_NAME}\n\nAbbestellen: in der App unter Profil den Haken „Montags per E-Mail erinnern“ entfernen.`,
      html: rahmenHtml(betreffPerson(eigene).replace(`${APP_NAME}: `, ''), `
        <p style="margin:0 0 8px;">Hallo ${esc(vorname)},</p>
        <p style="margin:0 0 12px;">diese ${anzahl(eigene.length, 'Box ist', 'Boxen sind')} bis Sonntag, ${esc(datumOhneTag(sonntag))}, zu leeren:</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${eigene.map((b) => boxHtml(b, heute, appUrl)).join('')}</table>
        <p style="margin:16px 0 0;">Nach dem Leeren bitte in der App <strong>„Jetzt geleert“</strong> tippen.</p>
        <p style="margin:16px 0 0;"><a href="${esc(appUrl)}" style="display:inline-block;background:#1f5c55;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px;">App öffnen</a></p>`, appUrl),
    });
  }

  // Übersicht für Admins
  const ohne = faellige.filter((b) => !b.assigned_to);
  for (const p of empfaenger.filter((x) => x.role === 'admin')) {
    if (!faellige.length && !probleme.length) continue;
    const ueber = faellige.filter((b) => b.due_status === 'ueberfaellig');
    const woche = faellige.filter((b) => b.due_status === 'diese_woche');
    const betreff = `${APP_NAME} Wochenübersicht: ${anzahl(faellige.length, 'Box', 'Boxen')} fällig${probleme.length ? `, ${anzahl(probleme.length, 'offenes Problem', 'offene Probleme')}` : ''}`;
    const vorname = (p.full_name || '').split(' ')[0] || 'Hallo';

    const textTeile = [`Hallo ${vorname},\n\nWochenübersicht bis Sonntag, ${datumOhneTag(sonntag)}.`];
    if (ohne.length) textTeile.push(`ACHTUNG: ${anzahl(ohne.length, 'fällige Box hat', 'fällige Boxen haben')} niemanden zugewiesen.`);
    if (ueber.length) textTeile.push(`ÜBERFÄLLIG (${ueber.length})\n\n${ueber.map((b) => boxText(b, heute, { mitPerson: true })).join('\n\n')}`);
    if (woche.length) textTeile.push(`DIESE WOCHE FÄLLIG (${woche.length})\n\n${woche.map((b) => boxText(b, heute, { mitPerson: true })).join('\n\n')}`);
    if (!faellige.length) textTeile.push('Diese Woche ist keine Box fällig.');
    if (probleme.length) {
      textTeile.push(`OFFENE PROBLEME (${probleme.length})\n\n${probleme.map((x) => `- ${x.box.title} (${x.box.code}): ${x.text}\n  ${appUrl}/box?id=${x.box.id}#notizen`).join('\n\n')}`);
    }
    textTeile.push(`App: ${appUrl}\n\nViele Grüße\n${APP_NAME}`);

    const abschnitt = (titel, farbe, liste) => liste.length ? `
      <h2 style="font-size:18px;margin:20px 0 4px;color:${farbe};">${esc(titel)} (${liste.length})</h2>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${liste.map((b) => boxHtml(b, heute, appUrl, { mitPerson: true })).join('')}</table>` : '';

    mails.push({
      an: p.email,
      name: p.full_name,
      art: 'admin',
      boxen: faellige.length,
      betreff,
      text: textTeile.join('\n\n'),
      html: rahmenHtml('Wochenübersicht', `
        <p style="margin:0 0 8px;">Hallo ${esc(vorname)},</p>
        <p style="margin:0 0 8px;">bis Sonntag, ${esc(datumOhneTag(sonntag))}, ${faellige.length === 0 ? 'ist keine Box fällig.' : faellige.length === 1 ? 'ist eine Box fällig.' : `sind ${faellige.length} Boxen fällig.`}</p>
        ${ohne.length ? `<p style="margin:8px 0;padding:10px 12px;background:#fdecea;border-left:4px solid #b42318;border-radius:0 10px 10px 0;"><strong>${esc(anzahl(ohne.length, 'fällige Box hat', 'fällige Boxen haben'))} niemanden zugewiesen.</strong></p>` : ''}
        ${abschnitt('Überfällig', '#b42318', ueber)}
        ${abschnitt('Diese Woche fällig', '#b54708', woche)}
        ${probleme.length ? `
        <h2 style="font-size:18px;margin:20px 0 8px;color:#b42318;">Offene Probleme (${probleme.length})</h2>
        ${probleme.map((x) => `<div style="padding:10px 12px;margin-bottom:8px;background:#fdecea;border-left:4px solid #b42318;border-radius:0 10px 10px 0;">
          <a href="${esc(`${appUrl}/box?id=${x.box.id}#notizen`)}" style="font-weight:700;color:#17302c;">${esc(x.box.title)}</a> <span style="color:#4a5f5a;font-size:14px;">${esc(x.box.code)}</span>
          <div>${esc(x.text)}</div></div>`).join('')}` : ''}
        <p style="margin:20px 0 0;"><a href="${esc(appUrl)}" style="display:inline-block;background:#1f5c55;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px;">App öffnen</a></p>`, appUrl),
    });
  }
  return mails;
}

// ---------- Daten laden (service_role, nur serverseitig) ----------

async function datenLaden() {
  const [boxen, personen, probleme] = await Promise.all([
    adminClient.from('boxes_overview')
      .select('id, code, title, street, house_number, zip, city, lat, lng, assigned_to, assigned_name, next_due_at, due_status, status, open_problems')
      .eq('status', 'aktiv')
      .in('due_status', FAELLIG),
    adminClient.from('profiles').select('id, full_name, email, role, notify_email, active'),
    adminClient.from('box_notes')
      .select('text, created_at, box:boxes!inner(id, title, code, status)')
      .eq('is_problem', true).eq('resolved', false).eq('box.status', 'aktiv')
      .order('created_at'),
  ]);
  const fehler = boxen.error || personen.error || probleme.error;
  if (fehler) throw fehler;
  return { boxen: boxen.data, personen: personen.data, probleme: probleme.data };
}

// ---------- Versand ----------

function smtpPruefen() {
  const fehlt = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'].filter((k) => !process.env[k]);
  if (fehlt.length) throw new Error(`In .env fehlt noch: ${fehlt.join(', ')}`);
}

function transportAnlegen() {
  smtpPruefen();
  const port = Number(process.env.SMTP_PORT);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
}

/**
 * Erinnerung ausführen.
 * @param {object} opt
 * @param {boolean} opt.probelauf  nur ausgeben, nichts senden, nichts speichern
 * @param {string}  opt.testAn     alle Mails nur an diese Adresse (Betreff mit Hinweis), kein Wochen-Eintrag
 * @param {boolean} opt.erzwingen  auch senden, wenn diese Woche schon gesendet wurde
 * @param {(t:string)=>void} opt.log
 */
async function erinnerungSenden({ probelauf = false, testAn = '', erzwingen = false, log = console.log, jetzt = new Date() } = {}) {
  const appUrl = (process.env.APP_URL || 'http://localhost:3100').replace(/\/$/, '');
  const heute = berlinHeute(jetzt);
  const woche = wochenMontag(heute);
  const echt = !probelauf && !testAn;

  if (!probelauf) smtpPruefen();

  // Pro Woche nur einmal (schützt vor doppeltem Versand durch Cron + App-Zeitplan)
  if (echt) {
    const { error } = await adminClient.from('mail_runs').insert({ week_start: woche });
    if (error) {
      if (error.code === '23505' && !erzwingen) {
        log(`Für die Woche ab ${woche} wurde schon gesendet. Nichts zu tun (mit --erzwingen trotzdem senden).`);
        return { uebersprungen: true, mails: [] };
      }
      if (error.code !== '23505') throw error;
    }
  }

  // Schlägt der Lauf ganz fehl, Wochen-Eintrag wieder freigeben, damit der nächste Versuch sendet
  const freigeben = async () => {
    if (echt) await adminClient.from('mail_runs').delete().eq('week_start', woche).is('finished_at', null);
  };

  let mails;
  try {
    mails = mailsBauen({ ...(await datenLaden()), heute, appUrl });
  } catch (err) {
    await freigeben();
    throw err;
  }
  log(`${mails.length} Mail(s) für die Woche ab ${woche} (heute ${heute}).`);

  const ergebnis = { gesendet: [], fehler: [] };
  if (probelauf) {
    for (const m of mails) {
      log(`\n==================== An: ${m.name} <${m.an}> (${m.art}) ====================\nBetreff: ${m.betreff}\n\n${m.text}`);
    }
    return { probelauf: true, mails };
  }

  if (!mails.length) {
    if (echt) await adminClient.from('mail_runs').update({ finished_at: new Date().toISOString(), result: { gesendet: [], fehler: [] } }).eq('week_start', woche);
    return { ...ergebnis, mails };
  }

  const transport = transportAnlegen();
  for (const m of mails) {
    try {
      await transport.sendMail({
        from: process.env.MAIL_FROM,
        to: testAn || m.an,
        subject: testAn ? `[TEST für ${m.an}] ${m.betreff}` : m.betreff,
        text: m.text,
        html: m.html,
      });
      ergebnis.gesendet.push({ an: m.an, art: m.art, boxen: m.boxen });
      log(`Gesendet: ${m.betreff} → ${testAn || m.an}`);
    } catch (err) {
      ergebnis.fehler.push({ an: m.an, fehler: err.message });
      log(`FEHLER bei ${m.an}: ${err.message}`);
    }
  }
  transport.close();

  if (echt && !ergebnis.gesendet.length) {
    await freigeben();
    throw new Error(`Keine Mail konnte gesendet werden: ${ergebnis.fehler.map((f) => f.fehler).join('; ')}`);
  }
  if (echt) {
    await adminClient.from('mail_runs')
      .update({ finished_at: new Date().toISOString(), result: ergebnis })
      .eq('week_start', woche);
  }
  return { ...ergebnis, mails };
}

// ---------- Zeitplan in der App (Montag ab 7:00 Berlin) ----------

function zeitplanStarten({ log = console.log } = {}) {
  let laeuft = false;
  const pruefen = async () => {
    const z = berlinZeit();
    // Montag ab 7:00 bis Mitternacht: falls der Server um 7 Uhr aus war, wird nachgeholt.
    // Doppelversand verhindert die Tabelle mail_runs.
    if (z.wochentag !== 'Mon' || z.stunde < 7 || laeuft) return;
    laeuft = true;
    try {
      await erinnerungSenden({ log: (t) => log(`[Erinnerung] ${t}`) });
    } catch (err) {
      log(`[Erinnerung] FEHLER: ${err.message}`);
    } finally {
      laeuft = false;
    }
  };
  const timer = setInterval(pruefen, 5 * 60 * 1000);
  timer.unref();
  setTimeout(pruefen, 10 * 1000).unref();
  log('Zeitplan für die Montags-Erinnerung ist aktiv (Montag ab 7:00 Uhr).');
}

module.exports = { mailsBauen, erinnerungSenden, zeitplanStarten, berlinHeute, wochenMontag };
