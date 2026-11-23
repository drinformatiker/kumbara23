// Gemeinsame Funktionen für alle Seiten: Supabase-Client, Anmeldeprüfung, App-Rahmen.
import { t, tn, sprache, locale, spracheMerken, SPRACHEN } from './i18n.js';

export { t, tn, sprache, locale, spracheMerken };

const { supabaseUrl, supabaseKey } = window.APP_CONFIG;
export const sb = window.supabase.createClient(supabaseUrl, supabaseKey);

// App aufs Handy (PWA): Service Worker anmelden
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

// ---------- Hilfen ----------

export function $(sel, root = document) { return root.querySelector(sel); }

export function el(tag, attrs = {}, ...kinder) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinder.flat()) {
    if (kind !== null && kind !== undefined && kind !== false) node.append(kind);
  }
  return node;
}

export function meldung(ziel, art, text) {
  ziel.replaceChildren();
  if (!text) { ziel.hidden = true; return; }
  ziel.hidden = false;
  ziel.className = `meldung ${art}`;
  ziel.setAttribute('role', art === 'fehler' ? 'alert' : 'status');
  ziel.textContent = text;
}

export async function beschaeftigt(knopf, text, fn) {
  const alt = knopf.textContent;
  knopf.disabled = true;
  knopf.textContent = text;
  try { return await fn(); } finally { knopf.disabled = false; knopf.textContent = alt; }
}

// Fehlermeldungen verständlich (Supabase-Englisch → Deutsch/Türkisch; Server-/Datenbanktexte über das Wörterbuch)
export function fehlertext(err) {
  const m = (err && (err.message || err.fehler || String(err))) || '';
  if (/invalid login credentials/i.test(m)) return t('E-Mail oder Passwort stimmt nicht.');
  if (/banned/i.test(m)) return t('Dieses Konto ist deaktiviert. Bitte wende dich an den Admin.');
  if (/email not confirmed/i.test(m)) return t('Die E-Mail-Adresse ist noch nicht bestätigt.');
  if (/rate limit|security purposes|too many/i.test(m)) return t('Zu viele Versuche. Bitte in ein paar Minuten noch einmal.');
  if (/should be different/i.test(m)) return t('Das neue Passwort muss sich vom alten unterscheiden.');
  if (/password should be at least|weak/i.test(m)) return t('Das Passwort ist zu kurz oder zu einfach.');
  if (/failed to fetch|network/i.test(m)) return t('Keine Verbindung zum Server. Bitte Internet prüfen.');
  if (/jwt|session|not authenticated/i.test(m)) return t('Sitzung abgelaufen. Bitte neu anmelden.');
  if (/row-level security|permission denied/i.test(m)) return t('Dafür fehlt dir die Berechtigung.');
  return m ? t(m) : t('Unbekannter Fehler.');
}

// Aufruf der eigenen Server-API mit Anmelde-Token
export async function api(pfad, { method = 'GET', body } = {}) {
  const { data } = await sb.auth.getSession();
  const res = await fetch(pfad, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.fehler ? t(json.fehler) : t('Fehler {n}', { n: res.status }));
  return json;
}

// Datei von der eigenen API herunterladen (mit Anmelde-Token)
export async function herunterladen(pfad) {
  const { data } = await sb.auth.getSession();
  const res = await fetch(pfad, { headers: data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {} });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.fehler ? t(json.fehler) : t('Fehler {n}', { n: res.status }));
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'download';
  const url = URL.createObjectURL(await res.blob());
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------- Boxen: Texte und Daten ----------

export const STANDORTE = { privat: t('Privat'), laden: t('Laden'), sonstiges: t('Sonstiges') };

const fmtDatum = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fmtWochentag = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });

// Datumswerte aus der Datenbank sind "YYYY-MM-DD" (ohne Uhrzeit) → als UTC lesen, damit nichts verrutscht
export function datum(iso, mitWochentag = false) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00Z`);
  return (mitWochentag ? fmtWochentag : fmtDatum).format(d);
}

function tageZwischen(a, b) {
  return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
}

/** Fälligkeit einer Zeile aus boxes_overview → { klasse, kurz, lang } */
export function faelligkeit(box) {
  const tage = tageZwischen(box.today, box.next_due_at);
  switch (box.due_status) {
    case 'ueberfaellig':
      return {
        klasse: 'rot',
        kurz: t('Überfällig'),
        lang: tage === -1 ? t('Seit gestern überfällig') : t('Seit {n} Tagen überfällig', { n: -tage }),
      };
    case 'diese_woche':
      return {
        klasse: 'orange',
        kurz: t('Diese Woche'),
        lang: tage === 0 ? t('Heute fällig') : tage === 1 ? t('Morgen fällig') : t('Fällig {datum}', { datum: datum(box.next_due_at, true) }),
      };
    case 'eingezogen':
      return { klasse: 'grau', kurz: t('Eingezogen'), lang: t('Eingezogen') };
    default:
      return { klasse: 'gruen', kurz: t('In Ordnung'), lang: t('Fällig am {datum}', { datum: datum(box.next_due_at) }) };
  }
}

export function adresse(box) {
  const strasse = [box.street, box.house_number].filter(Boolean).join(' ');
  return [strasse, [box.zip, box.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

// ---------- Anmeldung ----------

export async function ladeProfil(userId) {
  const { data, error } = await sb
    .from('profiles')
    .select('id, full_name, email, phone, role, active, notify_email, must_change_password, language, darf_alle_boxen, darf_akquise, darf_bericht')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * Prüft die Anmeldung und leitet bei Bedarf um.
 * @param {{ nurAdmin?: boolean, passwortSeite?: boolean }} opt
 * @returns {Promise<{ session, profil }>} – oder leitet um und gibt nie zurück
 */
export async function anmeldungPruefen(opt = {}) {
  const { data } = await sb.auth.getSession();
  const session = data.session;
  if (!session) return weiter('/login');

  let profil;
  try {
    profil = await ladeProfil(session.user.id);
  } catch {
    return weiter('/login');
  }
  if (!profil || !profil.active) {
    await sb.auth.signOut();
    return weiter('/login?grund=inaktiv');
  }
  // Sprache aus dem Profil übernehmen (gilt auf jedem Gerät, auf dem man sich anmeldet)
  if (profil.language && profil.language !== sprache) {
    spracheMerken(profil.language);
    location.reload();
    return new Promise(() => {});
  }
  if (profil.must_change_password && !opt.passwortSeite) return weiter('/passwort');
  if (opt.nurAdmin && profil.role !== 'admin') return weiter('/');
  if (opt.recht && !darf(profil, opt.recht)) return weiter('/');
  return { session, profil };
}

/** Darf die Person diesen Bereich sehen? Admins immer. recht = 'alle_boxen' | 'akquise' | 'bericht' */
export function darf(profil, recht) {
  return profil.role === 'admin' || profil[`darf_${recht}`] !== false;
}

function weiter(ziel) {
  location.replace(ziel);
  return new Promise(() => {}); // Seite wird verlassen
}

export async function abmelden() {
  await sb.auth.signOut();
  location.replace('/login');
}

// ---------- App-Rahmen ----------

const ICONS = {
  start: 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5',
  boxen: 'M4 8h16v12H4zM9 12h6M2.5 8 4 4h16l1.5 4',
  akquise: 'M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21ZM12 7.5v6M9 10.5h6',
  benutzer: 'M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM20 19v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.15a3.5 3.5 0 0 1 0 6.7',
  profil: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20a7.5 7.5 0 0 1 15 0',
  protokoll: 'M12 8v4l3 2M3.5 12a8.5 8.5 0 1 0 2.5-6M3 4v4h4',
  bericht: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  abmelden: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10',
};

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

/** Baut Kopfzeile und Navigation. aktiv = 'start' | 'boxen' | 'akquise' | 'benutzer' | 'protokoll' | 'bericht' | 'profil' */
export function rahmen(profil, aktiv) {
  const punkte = [
    { id: 'start', href: '/', text: 'Übersicht' },
    { id: 'boxen', href: '/boxen', text: 'Boxen' },
    darf(profil, 'akquise') && { id: 'akquise', href: '/akquise', text: 'Akquise' },
    profil.role === 'admin' && { id: 'benutzer', href: '/benutzer', text: 'Benutzer' },
    profil.role === 'admin' && { id: 'protokoll', href: '/protokoll', text: 'Protokoll' },
    // Bericht auf dem Handy über Boxen-Seite und Profil erreichbar (unten ist kein Platz)
    darf(profil, 'bericht') && { id: 'bericht', href: '/bericht', text: 'Bericht', klasse: 'nur-gross' },
    { id: 'profil', href: '/profil', text: 'Profil' },
  ].filter(Boolean);

  const nav = el('nav', { class: 'navigation', 'aria-label': 'Hauptmenü' },
    punkte.map((p) => el('a', { href: p.href, class: p.klasse || null, 'aria-current': p.id === aktiv ? 'page' : null }, icon(p.id), p.text)),
    // Auf dem Handy steht „Abmelden“ auf der Profil-Seite (sonst zu viele Punkte unten)
    el('button', { type: 'button', class: 'nur-gross', onclick: abmelden }, icon('abmelden'), 'Abmelden'),
  );

  const kopf = el('header', { class: 'kopf' },
    el('a', { class: 'marke', href: '/' }, el('span', { class: 'schlitz', 'aria-hidden': 'true' }), 'QutîyaXeri'),
    nav,
    el('div', { class: 'kopf-rechts' },
      sprachwahl(profil),
      el('div', { class: 'wer' },
        el('strong', { translate: 'no' }, profil.full_name || profil.email),
        profil.role === 'admin' ? 'Admin' : 'Vorstand',
      ),
    ),
  );

  document.body.prepend(kopf);
}

/** Sprachumschalter. Mit Profil: Sprache wird dort gespeichert (auch für die Montags-Mail). */
export function sprachwahl(profil) {
  const auswahl = el('select', { class: 'sprachwahl', 'aria-label': 'Sprache', title: 'Sprache' },
    ...Object.entries(SPRACHEN).map(([code, name]) => el('option', { value: code, selected: code === sprache, translate: 'no' }, name)));
  auswahl.addEventListener('change', async () => {
    const neu = auswahl.value;
    auswahl.disabled = true;
    if (profil) {
      await sb.from('profiles').update({ language: neu }).eq('id', profil.id);
    } else {
      try { sessionStorage.setItem('qx-sprache-gewaehlt', '1'); } catch { /* egal */ }
    }
    spracheMerken(neu);
    location.reload();
  });
  return auswahl;
}
