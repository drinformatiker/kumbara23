import { sb, $, meldung, beschaeftigt, fehlertext, ladeProfil, sprachwahl, sprache, spracheMerken, t } from './core.js';

$('#sprachwahl').append(sprachwahl(null));

const box = $('#meldung');
const formAnmelden = $('#anmelden');
const formVergessen = $('#vergessen');

if (new URLSearchParams(location.search).get('grund') === 'inaktiv') {
  meldung(box, 'fehler', 'Dieses Konto ist deaktiviert. Bitte wende dich an den Admin.');
}

// Schon angemeldet? Dann direkt weiter.
const { data: start } = await sb.auth.getSession();
if (start.session) location.replace('/');

$('#zuVergessen').addEventListener('click', () => {
  formAnmelden.hidden = true;
  formVergessen.hidden = false;
  $('#email2').value = $('#email').value;
  meldung(box);
  $('#email2').focus();
});

$('#zuAnmelden').addEventListener('click', () => {
  formVergessen.hidden = true;
  formAnmelden.hidden = false;
  meldung(box);
  $('#email').focus();
});

formAnmelden.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#email').value.trim();
  const password = $('#passwort').value;
  if (!email || !password) {
    meldung(box, 'fehler', 'Bitte E-Mail und Passwort eingeben.');
    return;
  }
  await beschaeftigt(e.submitter || formAnmelden.querySelector('button[type=submit]'), 'Anmelden …', async () => {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      meldung(box, 'fehler', fehlertext(error));
      $('#passwort').select();
      return;
    }
    const profil = await ladeProfil(data.user.id).catch(() => null);
    if (!profil || !profil.active) {
      await sb.auth.signOut();
      meldung(box, 'fehler', t('Dieses Konto ist deaktiviert. Bitte wende dich an den Admin.'));
      return;
    }
    // Sprache: hier ausdrücklich gewählt → ins Profil; sonst die Sprache aus dem Profil nehmen
    let gewaehlt = false;
    try { gewaehlt = sessionStorage.getItem('qx-sprache-gewaehlt') === '1'; } catch { /* egal */ }
    if (gewaehlt && profil.language !== sprache) {
      await sb.from('profiles').update({ language: sprache }).eq('id', profil.id);
    } else if (profil.language) {
      spracheMerken(profil.language);
    }
    location.replace(profil.must_change_password ? '/passwort' : '/');
  });
});

formVergessen.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#email2').value.trim();
  if (!email) {
    meldung(box, 'fehler', 'Bitte deine E-Mail-Adresse eingeben.');
    return;
  }
  await beschaeftigt(e.submitter || formVergessen.querySelector('button[type=submit]'), 'Senden …', async () => {
    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/passwort`,
    });
    if (error) {
      meldung(box, 'fehler', fehlertext(error));
      return;
    }
    // Absichtlich gleiche Antwort, ob die Adresse existiert oder nicht
    meldung(box, 'ok', 'Wenn es ein Konto mit dieser Adresse gibt, ist der Link jetzt unterwegs. Schau auch im Spam-Ordner nach.');
  });
});
