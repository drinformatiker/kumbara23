import { sb, $, meldung, beschaeftigt, fehlertext, anmeldungPruefen, abmelden } from './core.js';

// Funktioniert für beide Fälle: erstes Login mit Startpasswort und Link aus "Passwort vergessen".
// Beim Link meldet supabase-js den Nutzer automatisch aus der URL an.
const box = $('#meldung');
const form = $('#formular');

$('#abmelden').addEventListener('click', abmelden);

const { data } = await sb.auth.getSession();
if (!data.session) {
  meldung(box, 'fehler', 'Der Link ist abgelaufen oder wurde schon benutzt. Fordere auf der Anmeldeseite einen neuen an.');
} else {
  const { profil } = await anmeldungPruefen({ passwortSeite: true });
  $('#benutzername').value = profil.email || '';
  if (profil.must_change_password) {
    meldung(box, 'info', 'Du meldest dich zum ersten Mal an. Bitte ersetze das Startpasswort durch ein eigenes.');
  }
  form.hidden = false;
  $('#neu').focus();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const neu = $('#neu').value;
  const wdh = $('#wdh').value;
  $('#neu').removeAttribute('aria-invalid');
  $('#wdh').removeAttribute('aria-invalid');

  if (neu.length < 10) {
    $('#neu').setAttribute('aria-invalid', 'true');
    meldung(box, 'fehler', 'Das Passwort braucht mindestens 10 Zeichen.');
    return;
  }
  if (neu !== wdh) {
    $('#wdh').setAttribute('aria-invalid', 'true');
    meldung(box, 'fehler', 'Die beiden Passwörter sind nicht gleich.');
    return;
  }

  await beschaeftigt(form.querySelector('button[type=submit]'), 'Speichern …', async () => {
    const { data: u, error } = await sb.auth.updateUser({ password: neu });
    if (error) {
      meldung(box, 'fehler', fehlertext(error));
      return;
    }
    const { error: pErr } = await sb.from('profiles').update({ must_change_password: false }).eq('id', u.user.id);
    if (pErr) {
      meldung(box, 'fehler', fehlertext(pErr));
      return;
    }
    meldung(box, 'ok', 'Passwort gespeichert. Du wirst weitergeleitet …');
    form.hidden = true;
    setTimeout(() => location.replace('/'), 1200);
  });
});
