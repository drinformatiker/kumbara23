import { sb, $, el, meldung, beschaeftigt, fehlertext, api, anmeldungPruefen, rahmen } from './core.js';

const { profil: ich } = await anmeldungPruefen({ nurAdmin: true });
rahmen(ich, 'benutzer');
$('#inhalt').hidden = false;

const box = $('#meldung');
const liste = $('#liste');
const formNeu = $('#neu');
const knopfNeu = $('#neuOeffnen');

// ---------- Liste ----------

async function laden() {
  const { data, error } = await sb
    .from('profiles')
    .select('id, full_name, email, phone, role, active, notify_email, must_change_password')
    .order('active', { ascending: false })
    .order('full_name');
  if (error) {
    meldung(box, 'fehler', fehlertext(error));
    return;
  }
  liste.replaceChildren(...data.map(zeile));
}

function zeile(p) {
  const selbst = p.id === ich.id;

  const rolle = el('select', { 'aria-label': `Rolle von ${p.full_name}`, disabled: selbst || !p.active },
    el('option', { value: 'vorstand', selected: p.role === 'vorstand' }, 'Vorstand'),
    el('option', { value: 'admin', selected: p.role === 'admin' }, 'Admin'),
  );
  rolle.addEventListener('change', () => aendern(p, { role: rolle.value }, `${p.full_name} ist jetzt ${rolle.value === 'admin' ? 'Admin' : 'Vorstand'}.`));

  const mails = el('input', { type: 'checkbox', checked: p.notify_email, disabled: !p.active });
  mails.addEventListener('change', () => aendern(p, { notify_email: mails.checked },
    mails.checked ? `${p.full_name} bekommt wieder Erinnerungen.` : `${p.full_name} bekommt keine Erinnerungen mehr.`));

  const status = p.active
    ? el('button', { type: 'button', class: 'textknopf', disabled: selbst, onclick: () => {
        if (confirm(`${p.full_name} deaktivieren? Die Person kann sich dann nicht mehr anmelden. Ihre Einträge bleiben erhalten.`)) {
          aendern(p, { active: false }, `${p.full_name} ist deaktiviert.`);
        }
      } }, 'Deaktivieren')
    : el('button', { type: 'button', class: 'textknopf', onclick: () => aendern(p, { active: true }, `${p.full_name} ist wieder aktiv.`) }, 'Wieder aktivieren');

  const neuesPw = p.active && !selbst
    ? el('button', { type: 'button', class: 'textknopf', onclick: () => startpasswort(p) }, 'Neues Startpasswort')
    : null;

  return el('li', { class: `person${p.active ? '' : ' inaktiv'}` },
    el('div', { class: 'person-kopf' },
      el('div', {},
        el('div', { class: 'person-name' }, p.full_name || '(ohne Namen)', selbst ? ' (du)' : ''),
        el('div', { class: 'person-mail' }, [p.email, p.phone].filter(Boolean).join(', ')),
        p.must_change_password && p.active ? el('small', { class: 'leer' }, 'Hat sich noch nicht mit eigenem Passwort angemeldet') : null,
      ),
      p.active
        ? el('span', { class: `marker ${p.role}` }, p.role === 'admin' ? 'Admin' : 'Vorstand')
        : el('span', { class: 'marker aus' }, 'Deaktiviert'),
    ),
    el('div', { class: 'person-aktionen' },
      p.active ? rolle : null,
      p.active ? el('label', { class: 'schalter' }, mails, 'Erinnerungen') : null,
      status,
      neuesPw,
    ),
  );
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

async function startpasswort(p) {
  if (!confirm(`Neues Startpasswort für ${p.full_name} erzeugen? Das alte Passwort gilt dann nicht mehr.`)) return;
  try {
    const { startPasswort } = await api(`/api/admin/users/${p.id}/startpasswort`, { method: 'POST' });
    zeigePasswort(`Neues Startpasswort für ${p.full_name}`, `Anmelden mit ${p.email} und diesem Passwort:`, startPasswort);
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
      zeigePasswort(`${res.full_name} ist angelegt`, `Anmelden mit ${res.email} und diesem Startpasswort:`, res.startPasswort);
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
