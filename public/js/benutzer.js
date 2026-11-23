import { sb, $, el, meldung, beschaeftigt, fehlertext, api, herunterladen, anmeldungPruefen, rahmen, t, tn } from './core.js';

const { profil: ich } = await anmeldungPruefen({ nurAdmin: true });
rahmen(ich, 'benutzer');
$('#inhalt').hidden = false;

const box = $('#meldung');
const liste = $('#liste');
const formNeu = $('#neu');
const knopfNeu = $('#neuOeffnen');

// ---------- Liste ----------

let alle = [];
const offen = new Set(); // aufgeklappte Personen bleiben nach Änderungen offen

async function laden() {
  const { data, error } = await sb
    .from('profiles')
    .select('id, full_name, email, phone, role, active, notify_email, must_change_password, darf_alle_boxen, darf_akquise, darf_bericht')
    .order('active', { ascending: false })
    .order('full_name');
  if (error) {
    meldung(box, 'fehler', fehlertext(error));
    return;
  }
  alle = data;
  zeigen();
}

function zeigen() {
  const q = $('#suche').value.trim().toLowerCase();
  const treffer = alle.filter((p) => !q || [p.full_name, p.email, p.phone].join(' ').toLowerCase().includes(q));
  liste.replaceChildren(...treffer.map(zeile));
  liste.hidden = !treffer.length;
  $('#leer').hidden = treffer.length > 0;
  const aktiv = alle.filter((p) => p.active).length;
  $('#anzahl').textContent = treffer.length === alle.length
    ? (aktiv < alle.length
      ? tn(alle.length, '{n} Benutzer, davon {d} deaktiviert', '{n} Benutzer, davon {d} deaktiviert', { d: alle.length - aktiv })
      : tn(alle.length, '{n} Benutzer', '{n} Benutzer'))
    : t('{a} von {b} Benutzern', { a: treffer.length, b: alle.length });
}

$('#suche').addEventListener('input', zeigen);

function pfeil() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'person-pfeil');
  const pfad = document.createElementNS(ns, 'path');
  pfad.setAttribute('d', 'M6 9l6 6 6-6');
  svg.append(pfad);
  return svg;
}

// Was darf die Person sehen? (nur Vorstand; Admins sehen immer alles)
const RECHTE = [
  { feld: 'darf_alle_boxen', text: 'Alle Boxen sehen', hilfe: 'Aus: sieht nur die Boxen, für die er/sie zuständig ist.' },
  { feld: 'darf_akquise', text: 'Akquise', hilfe: 'Neue Standorte sehen und vorschlagen, Kontakte in der Montags-Mail.' },
  { feld: 'darf_bericht', text: 'Bericht', hilfe: 'Jahresbericht mit allen Zahlen.' },
];

function rechteBereich(p) {
  if (p.role === 'admin') {
    return el('p', { class: 'person-rechte-hinweis' }, 'Admins sehen und dürfen alles.');
  }
  return el('fieldset', { class: 'person-rechte', disabled: !p.active },
    el('legend', {}, t('Was darf {name} sehen?', { name: p.full_name || p.email })),
    RECHTE.map((r) => {
      const schalter = el('input', { type: 'checkbox', checked: p[r.feld] !== false });
      schalter.addEventListener('change', () => aendern(p, { [r.feld]: schalter.checked },
        schalter.checked
          ? t('{name}: „{recht}“ eingeschaltet.', { name: p.full_name, recht: t(r.text) })
          : t('{name}: „{recht}“ ausgeschaltet.', { name: p.full_name, recht: t(r.text) })));
      return el('label', { class: 'schalter recht' }, schalter,
        el('span', {}, el('strong', {}, r.text), el('small', {}, r.hilfe)));
    }),
  );
}

function zeile(p) {
  const selbst = p.id === ich.id;

  const rolle = el('select', { 'aria-label': t('Rolle von {name}', { name: p.full_name }), disabled: selbst || !p.active },
    el('option', { value: 'vorstand', selected: p.role === 'vorstand' }, 'Vorstand'),
    el('option', { value: 'admin', selected: p.role === 'admin' }, 'Admin'),
  );
  rolle.addEventListener('change', () => aendern(p, { role: rolle.value }, t('{name} ist jetzt {rolle}.', { name: p.full_name, rolle: t(rolle.value === 'admin' ? 'Admin' : 'Vorstand') })));

  const mails = el('input', { type: 'checkbox', checked: p.notify_email, disabled: !p.active });
  mails.addEventListener('change', () => aendern(p, { notify_email: mails.checked },
    mails.checked ? t('{name} bekommt wieder Erinnerungen.', { name: p.full_name }) : t('{name} bekommt keine Erinnerungen mehr.', { name: p.full_name })));

  const status = p.active
    ? el('button', { type: 'button', class: 'textknopf', disabled: selbst, onclick: () => {
        if (confirm(t('{name} deaktivieren? Die Person kann sich dann nicht mehr anmelden. Ihre Einträge bleiben erhalten.', { name: p.full_name }))) {
          aendern(p, { active: false }, t('{name} ist deaktiviert.', { name: p.full_name }));
        }
      } }, 'Deaktivieren')
    : el('button', { type: 'button', class: 'textknopf', onclick: () => aendern(p, { active: true }, t('{name} ist wieder aktiv.', { name: p.full_name })) }, 'Wieder aktivieren');

  const neuesPw = p.active && !selbst
    ? el('button', { type: 'button', class: 'textknopf', onclick: () => startpasswort(p) }, 'Neues Startpasswort')
    : null;

  const istOffen = offen.has(p.id);
  const detailId = `person-${p.id}`;
  const details = el('div', { class: 'person-details', id: detailId, hidden: !istOffen },
    el('dl', { class: 'person-daten' },
      el('dt', {}, 'E-Mail'), el('dd', {}, p.email ? el('a', { href: `mailto:${p.email}` }, p.email) : '–'),
      el('dt', {}, 'Telefon'), el('dd', {}, p.phone ? el('a', { href: `tel:${p.phone.replace(/[^\d+]/g, '')}` }, p.phone) : '–'),
      el('dt', {}, 'Anmeldung'), el('dd', {}, p.must_change_password && p.active ? 'Hat sich noch nicht mit eigenem Passwort angemeldet' : 'Eigenes Passwort gesetzt'),
    ),
    rechteBereich(p),
    el('div', { class: 'person-aktionen' },
      p.active ? rolle : null,
      p.active ? el('label', { class: 'schalter' }, mails, 'Erinnerungen') : null,
      status,
      neuesPw,
      el('button', { type: 'button', class: 'textknopf', onclick: (e) => auskunft(p, e.currentTarget) }, 'Daten herunterladen (Auskunft)'),
    ),
  );

  const kopf = el('button', {
    type: 'button',
    class: 'person-zeile',
    'aria-expanded': String(istOffen),
    'aria-controls': detailId,
    onclick: (e) => {
      const auf = e.currentTarget.getAttribute('aria-expanded') !== 'true';
      e.currentTarget.setAttribute('aria-expanded', String(auf));
      details.hidden = !auf;
      if (auf) offen.add(p.id); else offen.delete(p.id);
    },
  },
  el('span', { class: 'person-name' }, el('span', { translate: 'no' }, p.full_name || t('(ohne Namen)')), selbst ? ` ${t('(du)')}` : ''),
  p.active
    ? el('span', { class: `marker ${p.role}` }, p.role === 'admin' ? 'Admin' : 'Vorstand')
    : el('span', { class: 'marker aus' }, 'Deaktiviert'),
  p.active && p.role !== 'admin' && RECHTE.some((r) => p[r.feld] === false)
    ? el('span', { class: 'recht-marke', title: t('Sieht nicht alles') }, 'eingeschränkt')
    : null,
  pfeil());

  return el('li', { class: `person${p.active ? '' : ' inaktiv'}` }, kopf, details);
}

async function aendern(p, changes, okText) {
  try {
    await api(`/api/admin/users/${p.id}`, { method: 'PATCH', body: changes });
    meldung(box, 'ok', okText);
  } catch (err) {
    meldung(box, 'fehler', fehlertext(err));
  }
  await laden();
}

async function auskunft(p, knopf) {
  await beschaeftigt(knopf, t('Wird erstellt …'), async () => {
    try {
      await herunterladen(`/api/export/benutzer/${p.id}`);
    } catch (err) {
      meldung(box, 'fehler', fehlertext(err));
    }
  });
}

async function startpasswort(p) {
  if (!confirm(t('Neues Startpasswort für {name} erzeugen? Das alte Passwort gilt dann nicht mehr.', { name: p.full_name }))) return;
  try {
    const { startPasswort } = await api(`/api/admin/users/${p.id}/startpasswort`, { method: 'POST' });
    zeigePasswort(t('Neues Startpasswort für {name}', { name: p.full_name }), t('Anmelden mit {email} und diesem Passwort:', { email: p.email }), startPasswort);
    meldung(box);
  } catch (err) {
    meldung(box, 'fehler', fehlertext(err));
  }
  await laden();
}

// ---------- Neu anlegen ----------

function neuZeigen(offen) {
  formNeu.hidden = !offen;
  knopfNeu.setAttribute('aria-expanded', String(offen));
  if (offen) {
    $('#ergebnis').hidden = true;
    $('#nName').focus();
  }
}

knopfNeu.addEventListener('click', () => neuZeigen(formNeu.hidden));
$('#neuAbbrechen').addEventListener('click', () => { formNeu.reset(); neuZeigen(false); });

formNeu.addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    full_name: $('#nName').value.trim(),
    email: $('#nEmail').value.trim(),
    phone: $('#nTelefon').value.trim(),
    role: $('#nRolle').value,
  };
  if (!body.full_name || !body.email) {
    meldung(box, 'fehler', 'Bitte Name und E-Mail eingeben.');
    return;
  }
  await beschaeftigt(formNeu.querySelector('button[type=submit]'), 'Anlegen …', async () => {
    try {
      const res = await api('/api/admin/users', { method: 'POST', body });
      formNeu.reset();
      neuZeigen(false);
      meldung(box);
      zeigePasswort(t('{name} ist angelegt', { name: res.full_name }), t('Anmelden mit {email} und diesem Startpasswort:', { email: res.email }), res.startPasswort);
      await laden();
    } catch (err) {
      meldung(box, 'fehler', fehlertext(err));
    }
  });
});

// ---------- Startpasswort einmalig anzeigen ----------

function zeigePasswort(titel, text, passwort) {
  $('#ergebnisTitel').textContent = titel;
  $('#ergebnisText').textContent = text;
  $('#ergebnisPasswort').textContent = passwort;
  $('#ergebnis').hidden = false;
  $('#ergebnis').focus();
}

$('#kopieren').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#ergebnisPasswort').textContent);
    $('#kopieren').textContent = 'Kopiert';
  } catch {
    $('#kopieren').textContent = 'Bitte abschreiben';
  }
  setTimeout(() => { $('#kopieren').textContent = 'Kopieren'; }, 2000);
});

$('#ergebnisFertig').addEventListener('click', () => {
  $('#ergebnisPasswort').textContent = '';
  $('#ergebnis').hidden = true;
});

await laden();
