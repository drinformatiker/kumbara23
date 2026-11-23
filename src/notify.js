// Wöchentliche E-Mail-Erinnerung (Montag 7:00, Europe/Berlin)
// - Jede zuständige Person: ihre Boxen, die bis Sonntag fällig oder überfällig sind
// - Admin: Gesamtübersicht inkl. nicht zugewiesener Boxen und offener Probleme
// - Akquise: geplante Kontakte bis Sonntag (eigene bzw. beim Admin alle)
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

// ---------- Sprache der Mail (aus dem Profil des Empfängers) ----------

const TEXTE = {
  de: {
    locale: 'de-DE',
    seitGestern: 'seit gestern überfällig', seitTagen: 'seit {n} Tagen überfällig', heute: 'heute fällig', morgen: 'morgen fällig', faelligAm: 'fällig {datum}',
    zustaendig: 'zuständig', niemandGross: 'NIEMAND', niemand: 'niemand', zustaendigGross: 'Zuständig',
    problem1: 'offenes Problem', problemN: 'offene Probleme', karte: 'Karte', maps: 'In Google Maps öffnen', alsGeleert: 'In der App als geleert eintragen',
    fuss: 'Diese Erinnerung kommt jeden Montag. Abbestellen: in der App unter {profil} den Haken „Montags per E-Mail erinnern“ entfernen.', profil: 'Profil',
    fussText: 'Abbestellen: in der App unter Profil den Haken „Montags per E-Mail erinnern“ entfernen.',
    box1: 'Box', boxN: 'Boxen', leeren: '{anzahl} leeren ({teile})', ueber: '{n} überfällig', woche: '{n} diese Woche',
    hallo: 'Hallo {name}', hallo0: 'Hallo',
    einleitung1: 'diese Box ist bis Sonntag, {datum}, zu leeren:', einleitungN: 'diese {n} Boxen sind bis Sonntag, {datum}, zu leeren:',
    nachLeeren: 'Nach dem Leeren bitte in der App „Jetzt geleert“ tippen', gruss: 'Viele Grüße', appOeffnen: 'App öffnen',
    wochenBetreff: '{app} Wochenübersicht: {anzahl} fällig{probleme}', wochenTitel: 'Wochenübersicht', wochenBis: 'Wochenübersicht bis Sonntag, {datum}.',
    bisSonntag0: 'bis Sonntag, {datum}, ist keine Box fällig.', bisSonntag1: 'bis Sonntag, {datum}, ist eine Box fällig.', bisSonntagN: 'bis Sonntag, {datum}, sind {n} Boxen fällig.',
    ohne1: '{n} fällige Box hat niemanden zugewiesen.', ohneN: '{n} fällige Boxen haben niemanden zugewiesen.', achtung: 'ACHTUNG',
    abUeber: 'Überfällig', abWoche: 'Diese Woche fällig', abProbleme: 'Offene Probleme', keineFaellig: 'Diese Woche ist keine Box fällig.',
    abAkquise: 'Akquise: bitte melden', kontakt1: 'Akquise-Kontakt', kontaktN: 'Akquise-Kontakte',
    kontaktBetreff: '{app}: {anzahl} diese Woche', kontaktEinleitung: 'bei diesen möglichen neuen Standorten ist bis Sonntag, {datum}, ein Kontakt geplant:',
    kontaktSeit: 'Kontakt geplant seit {datum}', kontaktAm: 'Kontakt geplant am {datum}', ansprechpartner: 'Ansprechpartner',
    kontaktNachher: 'Nach dem Gespräch bitte in der App unter „Akquise“ den Stand eintragen',
    dankBetreff: '{app}: Zeit für ein Dankeschön ({anzahl})', dankTitel: 'Zeit für ein Dankeschön',
    dankEinleitung1: 'bei dieser Box ist ein Dankeschön an den Gastgeber fällig (noch nie bedankt oder zuletzt vor mehr als 10 Monaten):',
    dankEinleitungN: 'bei diesen {n} Boxen ist ein Dankeschön an die Gastgeber fällig (noch nie bedankt oder zuletzt vor mehr als 10 Monaten):',
    dankNie: 'noch nie bedankt', dankZuletzt: 'zuletzt bedankt am {datum}',
    dankTipp: 'In der App unter „Boxen“ den Filter „Dank fällig“ wählen: dort Dankesbriefe drucken und „Dank erledigt“ eintragen.',
    dankListe: 'Liste öffnen',
    dankFuss: 'Diese Erinnerung kommt einmal im Jahr. Das Datum stellt der Admin unter {profil} → Vereinsdaten ein.',
  },
  tr: {
    locale: 'tr-TR',
    seitGestern: 'dünden beri gecikmiş', seitTagen: '{n} gündür gecikmiş', heute: 'bugün zamanı geldi', morgen: 'yarın zamanı geliyor', faelligAm: 'zamanı: {datum}',
    zustaendig: 'sorumlu', niemandGross: 'KİMSE', niemand: 'kimse', zustaendigGross: 'Sorumlu',
    problem1: 'açık sorun', problemN: 'açık sorun', karte: 'Harita', maps: 'Google Maps’te aç', alsGeleert: 'Uygulamada boşaltıldı olarak kaydet',
    fuss: 'Bu hatırlatma her pazartesi gelir. Almak istemiyorsan: uygulamada {profil} sayfasında „Pazartesi günleri … hatırlat“ işaretini kaldır.', profil: 'Profil',
    fussText: 'Almak istemiyorsan: uygulamada Profil sayfasında „Pazartesi günleri … hatırlat“ işaretini kaldır.',
    box1: 'kutu', boxN: 'kutu', leeren: '{anzahl} boşaltılacak ({teile})', ueber: '{n} gecikmiş', woche: '{n} bu hafta',
    hallo: 'Merhaba {name}', hallo0: 'Merhaba',
    einleitung1: 'bu kutunun pazar gününe ({datum}) kadar boşaltılması gerekiyor:', einleitungN: 'bu {n} kutunun pazar gününe ({datum}) kadar boşaltılması gerekiyor:',
    nachLeeren: 'Boşalttıktan sonra lütfen uygulamada „Şimdi boşaltıldı“ düğmesine bas', gruss: 'Selamlar', appOeffnen: 'Uygulamayı aç',
    wochenBetreff: '{app} haftalık özet: {anzahl} zamanı geldi{probleme}', wochenTitel: 'Haftalık özet', wochenBis: 'Pazar gününe ({datum}) kadar haftalık özet.',
    bisSonntag0: 'pazar gününe ({datum}) kadar zamanı gelen kutu yok.', bisSonntag1: 'pazar gününe ({datum}) kadar bir kutunun zamanı geliyor.', bisSonntagN: 'pazar gününe ({datum}) kadar {n} kutunun zamanı geliyor.',
    ohne1: 'Zamanı gelen {n} kutuya kimse atanmamış.', ohneN: 'Zamanı gelen {n} kutuya kimse atanmamış.', achtung: 'DİKKAT',
    abUeber: 'Gecikmiş', abWoche: 'Bu hafta zamanı gelen', abProbleme: 'Açık sorunlar', keineFaellig: 'Bu hafta zamanı gelen kutu yok.',
    abAkquise: 'Yeni yerler: lütfen iletişime geç', kontakt1: 'yeni yer görüşmesi', kontaktN: 'yeni yer görüşmesi',
    kontaktBetreff: '{app}: bu hafta {anzahl}', kontaktEinleitung: 'bu olası yeni yerlerle pazar gününe ({datum}) kadar görüşme planlandı:',
    kontaktSeit: '{datum} tarihinden beri görüşme bekliyor', kontaktAm: 'Planlanan görüşme: {datum}', ansprechpartner: 'İlgili kişi',
    kontaktNachher: 'Görüşmeden sonra lütfen uygulamada „Akquise“ altında durumu kaydet',
    dankBetreff: '{app}: Teşekkür zamanı ({anzahl})', dankTitel: 'Teşekkür zamanı',
    dankEinleitung1: 'bu kutunun ev sahibine teşekkür etme zamanı geldi (hiç teşekkür edilmedi veya son teşekkür 10 aydan eski):',
    dankEinleitungN: 'bu {n} kutunun ev sahiplerine teşekkür etme zamanı geldi (hiç teşekkür edilmedi veya son teşekkür 10 aydan eski):',
    dankNie: 'hiç teşekkür edilmedi', dankZuletzt: 'son teşekkür: {datum}',
    dankTipp: 'Uygulamada „Kutular“ altında „Teşekkür zamanı“ filtresini seç: oradan teşekkür mektuplarını yazdır ve „Teşekkür edildi“ olarak kaydet.',
    dankListe: 'Listeyi aç',
    dankFuss: 'Bu hatırlatma yılda bir kez gelir. Tarihi yönetici {profil} → Dernek bilgileri altında ayarlar.',
  },
};

function sprachText(sprache) {
  const T = TEXTE[sprache] || TEXTE.de;
  const tx = (k, vars = {}) => T[k].replace(/\{(\w+)\}/g, (_, v) => (vars[v] ?? ''));
  return { T, tx };
}

function datumMitTag(iso, T) {
  return new Intl.DateTimeFormat(T.locale, { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`));
}

function datumOhneTag(iso, T) {
  return new Intl.DateTimeFormat(T.locale, { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' })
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

function faelligText(b, heute, s) {
  const tage = tageZwischen(heute, b.next_due_at);
  if (tage < 0) return tage === -1 ? s.tx('seitGestern') : s.tx('seitTagen', { n: -tage });
  if (tage === 0) return s.tx('heute');
  if (tage === 1) return s.tx('morgen');
  return s.tx('faelligAm', { datum: datumMitTag(b.next_due_at, s.T) });
}

const nachFaelligkeit = (a, b) => a.next_due_at.localeCompare(b.next_due_at) || a.title.localeCompare(b.title, 'de');

function anzahl(n, eins, viele) {
  return `${n} ${n === 1 ? eins : viele}`;
}

// ---------- Mail-Bausteine ----------

function boxText(b, heute, s, { mitPerson = false } = {}) {
  const zeilen = [
    `- ${b.title} (${b.code})`,
    `  ${adresse(b)}`,
    `  ${faelligText(b, heute, s)}${mitPerson ? `, ${s.T.zustaendig}: ${b.assigned_name || s.T.niemandGross}` : ''}`,
  ];
  if (b.open_problems) zeilen.push(`  ⚠ ${anzahl(b.open_problems, s.T.problem1, s.T.problemN)}`);
  zeilen.push(`  ${s.T.karte}: ${mapsLink(b)}`);
  return zeilen.join('\n');
}

function boxHtml(b, heute, appUrl, s, { mitPerson = false } = {}) {
  const rot = b.due_status === 'ueberfaellig';
  return `
  <tr><td style="padding:14px 0;border-top:1px solid #cbd6d0;">
    <div style="font-weight:700;font-size:17px;"><a href="${esc(`${appUrl}/box?id=${b.id}`)}" style="color:#17302c;">${esc(b.title)}</a>
      <span style="font-weight:400;color:#4a5f5a;font-size:14px;"> ${esc(b.code)}</span></div>
    <div style="color:#4a5f5a;">${esc(adresse(b))}</div>
    <div style="font-weight:700;color:${rot ? '#b42318' : '#b54708'};">${esc(faelligText(b, heute, s))}</div>
    ${mitPerson ? `<div style="color:#4a5f5a;">${esc(s.T.zustaendigGross)}: ${b.assigned_name ? esc(b.assigned_name) : `<strong style="color:#b42318;">${esc(s.T.niemand)}</strong>`}</div>` : ''}
    ${b.open_problems ? `<div style="color:#b42318;font-weight:700;">⚠ ${esc(anzahl(b.open_problems, s.T.problem1, s.T.problemN))}</div>` : ''}
    <div style="margin-top:4px;"><a href="${esc(mapsLink(b))}" style="color:#1f5c55;">${esc(s.T.maps)}</a></div>
    <div><a href="${esc(`${appUrl}/box?id=${b.id}`)}" style="color:#1f5c55;">${esc(s.T.alsGeleert)}</a></div>
  </td></tr>`;
}

function rahmenHtml(titel, inhalt, appUrl, s, sprache, fuss = s.T.fuss) {
  const profilLink = `<a href="${esc(`${appUrl}/profil`)}" style="color:#1f5c55;">${esc(s.T.profil)}</a>`;
  return `<!doctype html><html lang="${sprache === 'tr' ? 'tr' : 'de'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titel)}</title></head><body style="margin:0;background:#eef3f0;font-family:'Segoe UI',Roboto,Arial,sans-serif;color:#17302c;font-size:16px;line-height:1.5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f0;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #cbd6d0;border-radius:16px;">
<tr><td style="padding:20px 24px 8px;">
  <div style="font-weight:700;color:#1f5c55;">${APP_NAME}</div>
  <div style="width:44px;height:6px;border-radius:3px;background:#17302c;border-bottom:2px solid #c4912f;margin:6px 0 14px;"></div>
  <h1 style="font-size:22px;margin:0 0 8px;">${esc(titel)}</h1>
</td></tr>
<tr><td style="padding:0 24px 20px;">${inhalt}</td></tr>
<tr><td style="padding:14px 24px 20px;border-top:1px solid #cbd6d0;font-size:13px;color:#4a5f5a;">
  ${esc(fuss).replace('{profil}', profilLink)}
</td></tr></table></td></tr></table></body></html>`;
}

function betreffPerson(boxen, s) {
  const ueber = boxen.filter((b) => b.due_status === 'ueberfaellig').length;
  const woche = boxen.length - ueber;
  const teile = [];
  if (ueber) teile.push(s.tx('ueber', { n: ueber }));
  if (woche) teile.push(s.tx('woche', { n: woche }));
  return `${APP_NAME}: ${s.tx('leeren', { anzahl: anzahl(boxen.length, s.T.box1, s.T.boxN), teile: teile.join(', ') })}`;
}

function kontaktZeit(k, heute, s) {
  return k.next_contact < heute
    ? s.tx('kontaktSeit', { datum: datumOhneTag(k.next_contact, s.T) })
    : s.tx('kontaktAm', { datum: datumMitTag(k.next_contact, s.T) });
}

function kontaktWer(k, s) {
  return [k.contact_person && `${s.T.ansprechpartner}: ${k.contact_person}`, k.phone].filter(Boolean).join(', ');
}

function kontaktText(k, heute, appUrl, s, { mitPerson = false } = {}) {
  const zeilen = [`- ${k.name}${k.city ? ` (${k.city})` : ''}`];
  if (kontaktWer(k, s)) zeilen.push(`  ${kontaktWer(k, s)}`);
  zeilen.push(`  ${kontaktZeit(k, heute, s)}${mitPerson ? `, ${s.T.zustaendig}: ${k.assigned_name || s.T.niemandGross}` : ''}`);
  zeilen.push(`  ${appUrl}/standort?id=${k.id}`);
  return zeilen.join('\n');
}

function kontaktHtml(k, heute, appUrl, s, { mitPerson = false } = {}) {
  const wer = kontaktWer(k, s);
  return `
  <tr><td style="padding:12px 0;border-top:1px solid #cbd6d0;">
    <div style="font-weight:700;"><a href="${esc(`${appUrl}/standort?id=${k.id}`)}" style="color:#17302c;">${esc(k.name)}</a>${k.city ? `<span style="font-weight:400;color:#4a5f5a;font-size:14px;"> ${esc(k.city)}</span>` : ''}</div>
    ${wer ? `<div style="color:#4a5f5a;">${esc(wer)}</div>` : ''}
    <div style="font-weight:700;color:${k.next_contact < heute ? '#b42318' : '#b54708'};">${esc(kontaktZeit(k, heute, s))}</div>
    ${mitPerson ? `<div style="color:#4a5f5a;">${esc(s.T.zustaendigGross)}: ${k.assigned_name ? esc(k.assigned_name) : `<strong style="color:#b42318;">${esc(s.T.niemand)}</strong>`}</div>` : ''}
  </td></tr>`;
}

const knopf = (appUrl, s) => `<p style="margin:16px 0 0;"><a href="${esc(appUrl)}" style="display:inline-block;background:#1f5c55;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px;">${esc(s.T.appOeffnen)}</a></p>`;

// ---------- Mails bauen (ohne Datenbank, gut testbar) ----------

/**
 * @param {object} d
 * @param {Array} d.boxen      Zeilen aus boxes_overview (nur aktive)
 * @param {Array} d.personen   Profile (id, full_name, email, role, notify_email, active, language)
 * @param {Array} d.probleme   offene Probleme { text, created_at, box: { id, title, code } }
 * @param {string} d.heute     YYYY-MM-DD (Berlin)
 * @param {string} d.appUrl
 * @returns {Array<{an, name, art, sprache, betreff, text, html, boxen}>}
 */
function mailsBauen({ boxen, personen, probleme, kontakte = [], heute, appUrl }) {
  const faellige = boxen.filter((b) => b.status === 'aktiv' && FAELLIG.includes(b.due_status)).sort(nachFaelligkeit);
  const empfaenger = personen.filter((p) => p.active && p.notify_email && p.email);
  const mails = [];
  const sonntag = tagPlus(wochenMontag(heute), 6);
  // Akquise: offene Anfragen mit Kontakt bis Sonntag
  const offeneKontakte = kontakte
    .filter((k) => (k.status === 'angefragt' || k.status === 'spaeter') && k.next_contact && k.next_contact <= sonntag)
    .sort((a, b) => a.next_contact.localeCompare(b.next_contact) || a.name.localeCompare(b.name, 'de'));

  // Persönliche Mails (Admins bekommen stattdessen die Übersicht)
  for (const p of empfaenger.filter((x) => x.role !== 'admin')) {
    const eigene = faellige.filter((b) => b.assigned_to === p.id);
    // Ohne Akquise-Recht keine Kontakte in der Mail
    const eigeneKontakte = p.darf_akquise === false ? [] : offeneKontakte.filter((k) => k.assigned_to === p.id);
    if (!eigene.length && !eigeneKontakte.length) continue;
    const sprache = p.language === 'tr' ? 'tr' : 'de';
    const s = sprachText(sprache);
    const vorname = (p.full_name || '').split(' ')[0];
    const hallo = vorname ? s.tx('hallo', { name: vorname }) : s.tx('hallo0');
    const sonntagText = datumOhneTag(sonntag, s.T);
    const einleitung = eigene.length === 1 ? s.tx('einleitung1', { datum: sonntagText }) : s.tx('einleitungN', { n: eigene.length, datum: sonntagText });
    const kontaktAnzahl = anzahl(eigeneKontakte.length, s.T.kontakt1, s.T.kontaktN);
    const betreff = eigene.length
      ? betreffPerson(eigene, s) + (eigeneKontakte.length ? `, ${kontaktAnzahl}` : '')
      : s.tx('kontaktBetreff', { app: APP_NAME, anzahl: kontaktAnzahl });
    const boxTeilText = eigene.length
      ? `${einleitung}\n\n${eigene.map((b) => boxText(b, heute, s)).join('\n\n')}\n\n${s.T.nachLeeren}: ${appUrl}\n\n`
      : '';
    const kontaktKopfText = eigene.length
      ? s.T.abAkquise.toLocaleUpperCase(s.T.locale)
      : s.tx('kontaktEinleitung', { datum: sonntagText });
    const kontaktTeilText = eigeneKontakte.length
      ? `${kontaktKopfText}\n\n${eigeneKontakte.map((k) => kontaktText(k, heute, appUrl, s)).join('\n\n')}\n\n${s.T.kontaktNachher}.\n\n`
      : '';
    const boxTeilHtml = eigene.length ? `
        <p style="margin:0 0 12px;">${esc(einleitung)}</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${eigene.map((b) => boxHtml(b, heute, appUrl, s)).join('')}</table>
        <p style="margin:16px 0 0;">${esc(s.T.nachLeeren)}.</p>` : '';
    const kontaktKopfHtml = eigene.length
      ? `<h2 style="font-size:18px;margin:20px 0 4px;color:#1f5c55;">${esc(s.T.abAkquise)} (${eigeneKontakte.length})</h2>`
      : `<p style="margin:0 0 12px;">${esc(s.tx('kontaktEinleitung', { datum: sonntagText }))}</p>`;
    const kontaktTeilHtml = eigeneKontakte.length ? `
        ${kontaktKopfHtml}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${eigeneKontakte.map((k) => kontaktHtml(k, heute, appUrl, s)).join('')}</table>
        <p style="margin:12px 0 0;">${esc(s.T.kontaktNachher)}.</p>` : '';
    mails.push({
      an: p.email,
      name: p.full_name,
      art: 'person',
      sprache,
      boxen: eigene.length,
      kontakte: eigeneKontakte.length,
      betreff,
      text: `${hallo},\n\n${boxTeilText}${kontaktTeilText}${s.T.gruss}\n${APP_NAME}\n\n${s.T.fussText}`,
      html: rahmenHtml(betreff.replace(`${APP_NAME}: `, ''), `
        <p style="margin:0 0 8px;">${esc(hallo)},</p>
        ${boxTeilHtml}
        ${kontaktTeilHtml}
        ${knopf(appUrl, s)}`, appUrl, s, sprache),
    });
  }

  // Übersicht für Admins
  const ohne = faellige.filter((b) => !b.assigned_to);
  for (const p of empfaenger.filter((x) => x.role === 'admin')) {
    if (!faellige.length && !probleme.length && !offeneKontakte.length) continue;
    const sprache = p.language === 'tr' ? 'tr' : 'de';
    const s = sprachText(sprache);
    const ueber = faellige.filter((b) => b.due_status === 'ueberfaellig');
    const woche = faellige.filter((b) => b.due_status === 'diese_woche');
    const betreff = s.tx('wochenBetreff', {
      app: APP_NAME,
      anzahl: anzahl(faellige.length, s.T.box1, s.T.boxN),
      probleme: (probleme.length ? `, ${anzahl(probleme.length, s.T.problem1, s.T.problemN)}` : '')
        + (offeneKontakte.length ? `, ${anzahl(offeneKontakte.length, s.T.kontakt1, s.T.kontaktN)}` : ''),
    });
    const vorname = (p.full_name || '').split(' ')[0];
    const hallo = vorname ? s.tx('hallo', { name: vorname }) : s.tx('hallo0');
    const sonntagText = datumOhneTag(sonntag, s.T);
    const ohneText = ohne.length === 1 ? s.tx('ohne1', { n: 1 }) : s.tx('ohneN', { n: ohne.length });

    const textTeile = [`${hallo},\n\n${s.tx('wochenBis', { datum: sonntagText })}`];
    if (ohne.length) textTeile.push(`${s.T.achtung}: ${ohneText}`);
    if (ueber.length) textTeile.push(`${s.T.abUeber.toLocaleUpperCase(s.T.locale)} (${ueber.length})\n\n${ueber.map((b) => boxText(b, heute, s, { mitPerson: true })).join('\n\n')}`);
    if (woche.length) textTeile.push(`${s.T.abWoche.toLocaleUpperCase(s.T.locale)} (${woche.length})\n\n${woche.map((b) => boxText(b, heute, s, { mitPerson: true })).join('\n\n')}`);
    if (!faellige.length) textTeile.push(s.T.keineFaellig);
    if (probleme.length) {
      textTeile.push(`${s.T.abProbleme.toLocaleUpperCase(s.T.locale)} (${probleme.length})\n\n${probleme.map((x) => `- ${x.box.title} (${x.box.code}): ${x.text}\n  ${appUrl}/box?id=${x.box.id}#notizen`).join('\n\n')}`);
    }
    if (offeneKontakte.length) {
      textTeile.push(`${s.T.abAkquise.toLocaleUpperCase(s.T.locale)} (${offeneKontakte.length})\n\n${offeneKontakte.map((k) => kontaktText(k, heute, appUrl, s, { mitPerson: true })).join('\n\n')}`);
    }
    textTeile.push(`App: ${appUrl}\n\n${s.T.gruss}\n${APP_NAME}`);

    const abschnitt = (titel, farbe, liste) => liste.length ? `
      <h2 style="font-size:18px;margin:20px 0 4px;color:${farbe};">${esc(titel)} (${liste.length})</h2>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${liste.map((b) => boxHtml(b, heute, appUrl, s, { mitPerson: true })).join('')}</table>` : '';
    const bisSonntag = faellige.length === 0 ? s.tx('bisSonntag0', { datum: sonntagText })
      : faellige.length === 1 ? s.tx('bisSonntag1', { datum: sonntagText })
        : s.tx('bisSonntagN', { datum: sonntagText, n: faellige.length });

    mails.push({
      an: p.email,
      name: p.full_name,
      art: 'admin',
      sprache,
      boxen: faellige.length,
      kontakte: offeneKontakte.length,
      betreff,
      text: textTeile.join('\n\n'),
      html: rahmenHtml(s.T.wochenTitel, `
        <p style="margin:0 0 8px;">${esc(hallo)},</p>
        <p style="margin:0 0 8px;">${esc(bisSonntag)}</p>
        ${ohne.length ? `<p style="margin:8px 0;padding:10px 12px;background:#fdecea;border-left:4px solid #b42318;border-radius:0 10px 10px 0;"><strong>${esc(ohneText)}</strong></p>` : ''}
        ${abschnitt(s.T.abUeber, '#b42318', ueber)}
        ${abschnitt(s.T.abWoche, '#b54708', woche)}
        ${probleme.length ? `
        <h2 style="font-size:18px;margin:20px 0 8px;color:#b42318;">${esc(s.T.abProbleme)} (${probleme.length})</h2>
        ${probleme.map((x) => `<div style="padding:10px 12px;margin-bottom:8px;background:#fdecea;border-left:4px solid #b42318;border-radius:0 10px 10px 0;">
          <a href="${esc(`${appUrl}/box?id=${x.box.id}#notizen`)}" style="font-weight:700;color:#17302c;">${esc(x.box.title)}</a> <span style="color:#4a5f5a;font-size:14px;">${esc(x.box.code)}</span>
          <div>${esc(x.text)}</div></div>`).join('')}` : ''}
        ${offeneKontakte.length ? `
        <h2 style="font-size:18px;margin:20px 0 4px;color:#1f5c55;">${esc(s.T.abAkquise)} (${offeneKontakte.length})</h2>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${offeneKontakte.map((k) => kontaktHtml(k, heute, appUrl, s, { mitPerson: true })).join('')}</table>` : ''}
        ${knopf(appUrl, s).replace('margin:16px', 'margin:20px')}`, appUrl, s, sprache),
    });
  }
  return mails;
}

// ---------- Dankeschön an Gastgeber (einmal im Jahr, nur an Admins) ----------

/**
 * @param {object} d
 * @param {Array} d.boxen     Zeilen aus boxes_overview mit dank_faellig = true
 * @param {Array} d.personen  Profile
 * @param {string} d.heute
 * @param {string} d.appUrl
 */
function dankMailsBauen({ boxen, personen, heute, appUrl }) {
  const faellig = boxen.filter((b) => b.status === 'aktiv' && b.dank_faellig)
    .sort((a, b) => (a.last_thanked_at || '').localeCompare(b.last_thanked_at || '') || a.title.localeCompare(b.title, 'de'));
  if (!faellig.length) return [];
  const listeUrl = `${appUrl}/boxen?dank=1`;
  const mails = [];
  for (const p of personen.filter((x) => x.active && x.notify_email && x.email && x.role === 'admin')) {
    const sprache = p.language === 'tr' ? 'tr' : 'de';
    const s = sprachText(sprache);
    const vorname = (p.full_name || '').split(' ')[0];
    const hallo = vorname ? s.tx('hallo', { name: vorname }) : s.tx('hallo0');
    const einleitung = faellig.length === 1 ? s.tx('dankEinleitung1') : s.tx('dankEinleitungN', { n: faellig.length });
    const zuletzt = (b) => (b.last_thanked_at ? s.tx('dankZuletzt', { datum: datumOhneTag(b.last_thanked_at, s.T) }) : s.T.dankNie);
    const wer = (b) => `${s.T.zustaendig}: ${b.assigned_name || s.T.niemand}`;

    const text = [
      `${hallo},\n\n${einleitung}`,
      faellig.map((b) => `- ${b.title} (${b.code})\n  ${adresse(b)}\n  ${zuletzt(b)}, ${wer(b)}`).join('\n\n'),
      s.T.dankTipp,
      `${s.T.dankListe}: ${listeUrl}\n\n${s.T.gruss}\n${APP_NAME}`,
    ].join('\n\n');

    const zeilen = faellig.map((b) => `
  <tr><td style="padding:12px 0;border-top:1px solid #cbd6d0;">
    <div style="font-weight:700;"><a href="${esc(`${appUrl}/box?id=${b.id}`)}" style="color:#17302c;">${esc(b.title)}</a>
      <span style="font-weight:400;color:#4a5f5a;font-size:14px;"> ${esc(b.code)}</span></div>
    <div style="color:#4a5f5a;">${esc(adresse(b))}</div>
    <div style="color:${b.last_thanked_at ? '#4a5f5a' : '#b54708'};font-weight:700;">${esc(zuletzt(b))}</div>
    <div style="color:#4a5f5a;">${esc(wer(b))}</div>
  </td></tr>`).join('');

    mails.push({
      an: p.email,
      name: p.full_name,
      art: 'dank',
      sprache,
      boxen: faellig.length,
      betreff: s.tx('dankBetreff', { app: APP_NAME, anzahl: anzahl(faellig.length, s.T.box1, s.T.boxN) }),
      text,
      html: rahmenHtml(s.T.dankTitel, `
        <p style="margin:0 0 8px;">${esc(hallo)},</p>
        <p style="margin:0 0 8px;">${esc(einleitung)}</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${zeilen}</table>
        <p style="margin:16px 0 0;padding:10px 12px;background:#f6ead2;border-left:4px solid #c4912f;border-radius:0 10px 10px 0;">${esc(s.T.dankTipp)}</p>
        <p style="margin:20px 0 0;"><a href="${esc(listeUrl)}" style="display:inline-block;background:#1f5c55;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px;">${esc(s.T.dankListe)}</a></p>`,
      appUrl, s, sprache, s.T.dankFuss),
    });
  }
  return mails;
}

/**
 * Stichtag der Dank-Erinnerung in diesem Jahr (nur Tag und Monat von dankDatum zählen).
 * Gibt zurück, ob heute gesendet werden soll: Stichtag erreicht und höchstens 30 Tage vorbei.
 */
function dankStichtag(dankDatum, heute) {
  if (!dankDatum) return { faellig: false, stichtag: null };
  const jahr = Number(heute.slice(0, 4));
  let mmtt = dankDatum.slice(5, 10);
  const schaltjahr = (jahr % 4 === 0 && jahr % 100 !== 0) || jahr % 400 === 0;
  if (mmtt === '02-29' && !schaltjahr) mmtt = '02-28';
  const stichtag = `${jahr}-${mmtt}`;
  const tage = tageZwischen(stichtag, heute);
  return { faellig: tage >= 0 && tage <= 30, stichtag, jahr };
}

// ---------- Daten laden (service_role, nur serverseitig) ----------

async function datenLaden() {
  const [boxen, personen, probleme, kontakte] = await Promise.all([
    adminClient.from('boxes_overview')
      .select('id, code, title, street, house_number, zip, city, lat, lng, assigned_to, assigned_name, next_due_at, due_status, status, open_problems')
      .eq('status', 'aktiv')
      .in('due_status', FAELLIG),
    adminClient.from('profiles').select('id, full_name, email, role, notify_email, active, language, darf_akquise'),
    adminClient.from('box_notes')
      .select('text, created_at, box:boxes!inner(id, title, code, status)')
      .eq('is_problem', true).eq('resolved', false).eq('box.status', 'aktiv')
      .order('created_at'),
    adminClient.from('prospects')
      .select('id, name, city, contact_person, phone, status, next_contact, assigned_to, assigned:profiles!prospects_assigned_to_fkey(full_name)')
      .in('status', ['angefragt', 'spaeter'])
      .not('next_contact', 'is', null),
  ]);
  const fehler = boxen.error || personen.error || probleme.error || kontakte.error;
  if (fehler) throw fehler;
  return {
    boxen: boxen.data,
    personen: personen.data,
    probleme: probleme.data,
    kontakte: kontakte.data.map(({ assigned, ...k }) => ({ ...k, assigned_name: assigned?.full_name || null })),
  };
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

/**
 * Jährliche Dank-Erinnerung an die Admins.
 * Ohne `jahr` gilt das laufende Jahr. Sperre: Tabelle dank_laeufe (ein Eintrag pro Jahr).
 */
async function dankErinnerungSenden({ probelauf = false, testAn = '', erzwingen = false, log = console.log, jetzt = new Date() } = {}) {
  const appUrl = (process.env.APP_URL || 'http://localhost:3100').replace(/\/$/, '');
  const heute = berlinHeute(jetzt);
  const jahr = Number(heute.slice(0, 4));
  const echt = !probelauf && !testAn;

  if (!probelauf) smtpPruefen();

  if (echt) {
    const { error } = await adminClient.from('dank_laeufe').insert({ jahr });
    if (error) {
      if (error.code === '23505' && !erzwingen) {
        log(`Die Dank-Erinnerung für ${jahr} wurde schon gesendet. Nichts zu tun (mit --erzwingen trotzdem senden).`);
        return { uebersprungen: true, mails: [] };
      }
      if (error.code !== '23505') throw error;
    }
  }
  const freigeben = async () => {
    if (echt) await adminClient.from('dank_laeufe').delete().eq('jahr', jahr).is('finished_at', null);
  };

  let mails;
  try {
    const [boxen, personen] = await Promise.all([
      adminClient.from('boxes_overview')
        .select('id, code, title, street, house_number, zip, city, assigned_to, assigned_name, status, last_thanked_at, dank_faellig')
        .eq('status', 'aktiv').eq('dank_faellig', true),
      adminClient.from('profiles').select('id, full_name, email, role, notify_email, active, language'),
    ]);
    if (boxen.error || personen.error) throw boxen.error || personen.error;
    mails = dankMailsBauen({ boxen: boxen.data, personen: personen.data, heute, appUrl });
  } catch (err) {
    await freigeben();
    throw err;
  }
  log(`${mails.length} Dank-Erinnerung(en) für ${jahr} (heute ${heute}).`);

  if (probelauf) {
    for (const m of mails) {
      log(`\n==================== An: ${m.name} <${m.an}> (${m.art}) ====================\nBetreff: ${m.betreff}\n\n${m.text}`);
    }
    return { probelauf: true, mails };
  }

  const ergebnis = { gesendet: [], fehler: [] };
  if (mails.length) {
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
  }
  if (echt) {
    await adminClient.from('dank_laeufe').update({ finished_at: new Date().toISOString(), result: ergebnis }).eq('jahr', jahr);
  }
  return { ...ergebnis, mails };
}

// ---------- Zeitplan in der App (Montag ab 7:00 Berlin; Dank-Erinnerung am Stichtag ab 7:00) ----------

function zeitplanStarten({ log = console.log } = {}) {
  let laeuft = false;
  let dankGeprueft = ''; // Tag, an dem die Dank-Erinnerung zuletzt geprüft wurde
  const pruefen = async () => {
    const z = berlinZeit();
    if (z.stunde < 7 || laeuft) return;
    laeuft = true;
    try {
      // Montag ab 7:00 bis Mitternacht: falls der Server um 7 Uhr aus war, wird nachgeholt.
      // Doppelversand verhindert die Tabelle mail_runs.
      if (z.wochentag === 'Mon') {
        try {
          await erinnerungSenden({ log: (t) => log(`[Erinnerung] ${t}`) });
        } catch (err) {
          log(`[Erinnerung] FEHLER: ${err.message}`);
        }
      }
      // Dank-Erinnerung: einmal am Tag prüfen, ob der Stichtag erreicht ist (bis 30 Tage nachholen).
      const heute = berlinHeute();
      if (dankGeprueft !== heute) {
        dankGeprueft = heute;
        try {
          const { data: verein } = await adminClient.from('verein').select('dank_datum').maybeSingle();
          if (dankStichtag(verein?.dank_datum, heute).faellig) {
            await dankErinnerungSenden({ log: (t) => log(`[Dank] ${t}`) });
          }
        } catch (err) {
          dankGeprueft = ''; // beim nächsten Durchlauf erneut versuchen
          log(`[Dank] FEHLER: ${err.message}`);
        }
      }
    } finally {
      laeuft = false;
    }
  };
  const timer = setInterval(pruefen, 5 * 60 * 1000);
  timer.unref();
  setTimeout(pruefen, 10 * 1000).unref();
  log('Zeitplan für die Erinnerungen ist aktiv (Montag ab 7:00 Uhr, Dankeschön am Stichtag aus den Vereinsdaten).');
}

module.exports = {
  mailsBauen, erinnerungSenden, dankMailsBauen, dankStichtag, dankErinnerungSenden, zeitplanStarten, berlinHeute, wochenMontag,
};
