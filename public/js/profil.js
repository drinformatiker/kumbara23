import { sb, $, meldung, beschaeftigt, fehlertext, anmeldungPruefen, rahmen, sprache, spracheMerken, abmelden, darf, t } from './core.js';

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
  'datenschutz_email', 'mail_anbieter', 'datenschutz_stand', 'aufsichtsbehoerde', 'dank_datum'];

// Logo auf max. 600 px verkleinern → data-URL (PNG bleibt PNG wegen Transparenz, sonst JPEG)
function logoVerkleinern(datei) {
  return new Promise((fertig, fehler) => {
    const url = URL.createObjectURL(datei);
    const bild = new Image();
    bild.onload = () => {
      URL.revokeObjectURL(url);
      const faktor = Math.min(1, 600 / Math.max(bild.width, bild.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bild.width * faktor));
      c.height = Math.max(1, Math.round(bild.height * faktor));
      c.getContext('2d').drawImage(bild, 0, 0, c.width, c.height);
      fertig(datei.type === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.85));
    };
    bild.onerror = () => { URL.revokeObjectURL(url); fehler(new Error('Dieses Bild lässt sich nicht lesen. Bitte PNG oder JPG wählen.')); };
    bild.src = url;
  });
}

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

  // Logo: Vorschau, neu wählen, entfernen (gespeichert wird mit „Vereinsdaten speichern“)
  let logo = verein?.logo || null;
  const logoZeigen = () => {
    $('#logoVorschau').hidden = !logo;
    if (logo) $('#logoBild').src = logo;
  };
  logoZeigen();
  $('#v_logo_datei').addEventListener('change', async (e) => {
    const datei = e.target.files[0];
    if (!datei) return;
    try {
      if (!['image/png', 'image/jpeg'].includes(datei.type)) throw new Error('Bitte ein Bild als PNG oder JPG wählen.');
      let neu = await logoVerkleinern(datei);
      if (neu.length > 300000 && datei.type === 'image/png') neu = await logoVerkleinern(new File([datei], 'logo.jpg', { type: 'image/jpeg' }));
      if (neu.length > 300000) throw new Error('Das Logo ist zu groß. Bitte ein kleineres Bild wählen.');
      logo = neu;
      logoZeigen();
      meldung(vBox, 'info', 'Logo gewählt. Zum Übernehmen „Vereinsdaten speichern“ tippen.');
    } catch (err) {
      e.target.value = '';
      meldung(vBox, 'fehler', t(err.message));
    }
  });
  $('#logoEntfernen').addEventListener('click', () => {
    logo = null;
    $('#v_logo_datei').value = '';
    logoZeigen();
    meldung(vBox, 'info', 'Logo entfernt. Zum Übernehmen „Vereinsdaten speichern“ tippen.');
  });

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
    zeile.logo = logo;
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
