import { sb, $, meldung, beschaeftigt, fehlertext, anmeldungPruefen, rahmen, sprache, spracheMerken } from './core.js';

const { profil } = await anmeldungPruefen();
rahmen(profil, 'profil');

const box = $('#meldung');
$('#email').textContent = profil.email;
$('#name').value = profil.full_name || '';
$('#telefon').value = profil.phone || '';
$('#mails').checked = profil.notify_email;
$('#sprache').value = profil.language || sprache;
$('#inhalt').hidden = false;

$('#formular').addEventListener('submit', async (e) => {
  e.preventDefault();
  const full_name = $('#name').value.trim();
  if (!full_name) {
    $('#name').setAttribute('aria-invalid', 'true');
    meldung(box, 'fehler', 'Bitte deinen Namen eingeben.');
    return;
  }
  $('#name').removeAttribute('aria-invalid');

  await beschaeftigt(e.target.querySelector('button[type=submit]'), 'Speichern …', async () => {
    const { error } = await sb
      .from('profiles')
      .update({ full_name, phone: $('#telefon').value.trim() || null, notify_email: $('#mails').checked, language: $('#sprache').value })
      .eq('id', profil.id);
    if (error) {
      meldung(box, 'fehler', fehlertext(error));
      return;
    }
    if ($('#sprache').value !== sprache) {
      spracheMerken($('#sprache').value);
      location.reload();
      return;
    }
    $('.kopf .wer strong').textContent = full_name;
    meldung(box, 'ok', 'Profil gespeichert.');
  });
});
