import { sb, $, meldung, beschaeftigt, fehlertext, anmeldungPruefen, rahmen, sprache, spracheMerken, abmelden, darf } from './core.js';

const { profil } = await anmeldungPruefen();
rahmen(profil, 'profil');

const box = $('#meldung');
$('#email').textContent = profil.email;
$('#name').value = profil.full_name || '';
$('#telefon').value = profil.phone || '';
$('#mails').checked = profil.notify_email;
$('#sprache').value = profil.language || sprache;
$('#inhalt').hidden = false;
$('#abmelden').addEventListener('click', abmelden);
$('#berichtBereich').hidden = !darf(profil, 'bericht');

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

// ---------- Vereinsdaten (nur Admin) ----------

const VEREIN = ['name', 'strasse', 'plz_ort', 'email', 'telefon', 'webseite', 'register', 'vertreten_durch',
  'datenschutz_email', 'mail_anbieter', 'datenschutz_stand', 'aufsichtsbehoerde'];

if (profil.role === 'admin') {
  const form = $('#vereinForm');
  const vBox = $('#vereinMeldung');
  const { data: verein, error } = await sb.from('verein').select('*').maybeSingle();
  form.hidden = false;
  if (error || !verein) {
    meldung(vBox, 'fehler', error ? fehlertext(error) : 'Die Vereinsdaten konnten nicht geladen werden.');
  } else {
    for (const f of VEREIN) $(`#v_${f}`).value = verein[f] ?? '';
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!verein) return;
    for (const f of ['email', 'datenschutz_email']) {
      const feld = $(`#v_${f}`);
      const falsch = feld.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(feld.value.trim());
      feld.toggleAttribute('aria-invalid', falsch);
      if (falsch) { feld.focus(); meldung(vBox, 'fehler', 'Bitte eine gültige E-Mail-Adresse eingeben.'); return; }
    }
    const zeile = {};
    for (const f of VEREIN) zeile[f] = $(`#v_${f}`).value.trim() || null;
    await beschaeftigt(e.submitter || form.querySelector('button[type=submit]'), 'Speichern …', async () => {
      const { data, error: err } = await sb.from('verein').update(zeile).eq('id', verein.id).select('id');
      if (err || !data?.length) {
        meldung(vBox, 'fehler', err ? fehlertext(err) : 'Dafür fehlt dir die Berechtigung.');
        return;
      }
      meldung(vBox, 'ok', 'Vereinsdaten gespeichert.');
    });
  });
}
