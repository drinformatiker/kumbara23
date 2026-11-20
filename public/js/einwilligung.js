// Einwilligungsformular: drucken oder direkt am Handy mit dem Finger unterschreiben lassen.
// Mit ?id= werden die Angaben der Box eingesetzt, sonst leere Linien.
// Der Text kommt aus content/einwilligung(.tr).md; die Sprache des Formulars ist frei wählbar.
// Eine gespeicherte Unterschrift zeigt immer den Text, der beim Unterschreiben zu sehen war.
import { sb, $, el, meldung, beschaeftigt, fehlertext, anmeldungPruefen, sprache, adresse, datum, t } from './core.js';

const { profil } = await anmeldungPruefen();
const istAdmin = profil.role === 'admin';
const box = $('#meldung');
const padMeldung = $('#padMeldung');
const boxId = new URLSearchParams(location.search).get('id');

const BESCHRIFTUNG = {
  de: {
    titel: 'Einwilligung zur Speicherung meiner Angaben (Spendenbox)',
    name: 'Name / Laden', adresse: 'Adresse', telefon: 'Telefon', code: 'Box',
    ort: 'Ort, Datum', unterschrift: 'Unterschrift',
    vermerk: 'Digital unterschrieben von {name} am {datum} um {zeit} Uhr in der App QutîyaXeri.',
  },
  tr: {
    titel: 'Bilgilerimin kaydedilmesine onay (bağış kutusu / kumbara)',
    name: 'İsim / Dükkan', adresse: 'Adres', telefon: 'Telefon', code: 'Kutu',
    ort: 'Yer, tarih', unterschrift: 'İmza',
    vermerk: '{name} tarafından {datum} saat {zeit} itibarıyla QutîyaXeri uygulamasında dijital olarak imzalandı.',
  },
};

function heute() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- Daten ----------

let daten = null;
let signatur = null;
if (boxId) {
  const { data, error } = await sb.from('boxes')
    .select('id, code, title, street, house_number, zip, city, host_phone, assigned_to, status').eq('id', boxId).maybeSingle();
  if (error || !data) meldung(box, 'fehler', error ? fehlertext(error) : 'Diese Box gibt es nicht (mehr). Es wird ein leeres Formular gezeigt.');
  else {
    daten = data;
    $('#zurueck').href = `/box?id=${boxId}`;
    $('#zurueck').textContent = 'Zurück zur Box';
    $('#leer').hidden = false;
    const { data: s } = await sb.from('consent_signatures').select('*').eq('box_id', boxId).maybeSingle();
    signatur = s || null;
  }
}
const darfUnterschreiben = !!daten && (istAdmin || daten.assigned_to === profil.id);

// ---------- Formular anzeigen ----------

async function textLaden(formSprache) {
  const res = await fetch(`/api/inhalt/einwilligung?sprache=${formSprache}`);
  if (!res.ok) throw new Error();
  return res.json();
}

async function zeigen(formSprache) {
  const b = BESCHRIFTUNG[formSprache];
  $('#formblatt').lang = formSprache;
  $('#fbTitel').textContent = b.titel;
  $('#fbCode').textContent = daten ? `${b.code}: ${daten.code}` : '';
  $('#fbOrt').textContent = b.ort;
  $('#fbUnterschrift').textContent = b.unterschrift;

  const zeilen = [
    [b.name, daten?.title],
    [b.adresse, daten ? adresse(daten) : ''],
    [b.telefon, daten?.host_phone],
  ];
  $('#fbFelder').replaceChildren(...zeilen.flatMap(([titel, wert]) => [
    el('dt', {}, titel),
    el('dd', { class: wert ? '' : 'leerlinie' }, wert || ''),
  ]));

  // Unterschrift
  $('#fbBild').hidden = !signatur;
  $('#fbVermerk').hidden = !signatur;
  if (signatur) {
    const tag = new Date(signatur.signed_at);
    const iso = `${tag.getFullYear()}-${String(tag.getMonth() + 1).padStart(2, '0')}-${String(tag.getDate()).padStart(2, '0')}`;
    $('#fbBild').src = signatur.signature;
    $('#fbBild').alt = t('Unterschrift von {name}', { name: signatur.signer_name });
    $('#fbOrtWert').textContent = [signatur.place, datum(iso)].filter(Boolean).join(', ');
    $('#fbVermerk').textContent = b.vermerk
      .replace('{name}', signatur.signer_name)
      .replace('{datum}', datum(iso))
      .replace('{zeit}', tag.toLocaleTimeString(formSprache === 'tr' ? 'tr-TR' : 'de-DE', { hour: '2-digit', minute: '2-digit' }));
  } else {
    $('#fbOrtWert').textContent = '';
  }

  try {
    if (signatur?.text_html) {
      $('#fbText').lang = signatur.text_language;
      $('#fbText').innerHTML = signatur.text_html; // gespeicherter Text (vom Server erzeugt und entschärft)
    } else {
      const { html, sprache: textSprache } = await textLaden(formSprache);
      $('#fbText').lang = textSprache;
      $('#fbText').innerHTML = html; // vom Server aus Markdown erzeugt und entschärft
    }
  } catch {
    $('#fbText').textContent = '';
    meldung(box, 'fehler', 'Der Text konnte nicht geladen werden. Bitte später noch einmal versuchen.');
  }
}

function spracheFestlegen() {
  // Nach dem Unterschreiben gilt die Sprache, in der unterschrieben wurde
  $('#formSprache').value = signatur ? signatur.text_language : $('#formSprache').value;
  $('#formSprache').disabled = !!signatur;
}

$('#formSprache').value = sprache;
spracheFestlegen();
$('#formSprache').addEventListener('change', () => zeigen($('#formSprache').value));
$('#drucken').addEventListener('click', () => window.print());
await zeigen($('#formSprache').value);
$('#inhalt').hidden = false;

// ---------- Unterschreiben am Handy ----------

const canvas = $('#pad');
const ctx = canvas.getContext('2d');
let striche = 0;
let malt = false;
let letzter = null;

function padGroesse() {
  if (striche) return; // vorhandene Unterschrift nicht verlieren
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = '#17302c';
}

function punkt(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function padLeeren() {
  striche = 0;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
  canvas.parentElement.classList.remove('hat-strich');
  padGroesse();
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  malt = true;
  letzter = punkt(e);
  ctx.beginPath();
  ctx.arc(letzter.x, letzter.y, ctx.lineWidth / 2, 0, Math.PI * 2);
  ctx.fillStyle = ctx.strokeStyle;
  ctx.fill();
  striche++;
  canvas.parentElement.classList.add('hat-strich');
});
canvas.addEventListener('pointermove', (e) => {
  if (!malt) return;
  e.preventDefault();
  const ereignisse = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  for (const ev of ereignisse.length ? ereignisse : [e]) {
    const p = punkt(ev);
    const mitte = { x: (letzter.x + p.x) / 2, y: (letzter.y + p.y) / 2 };
    ctx.beginPath();
    ctx.moveTo(letzter.mx ?? letzter.x, letzter.my ?? letzter.y);
    ctx.quadraticCurveTo(letzter.x, letzter.y, mitte.x, mitte.y);
    ctx.stroke();
    letzter = { ...p, mx: mitte.x, my: mitte.y };
  }
});
for (const typ of ['pointerup', 'pointercancel', 'pointerleave']) {
  canvas.addEventListener(typ, () => {
    // Letztes Stück bis zum Endpunkt zeichnen (die Kurve endet sonst in der Mitte)
    if (malt && letzter?.mx !== undefined) {
      ctx.beginPath();
      ctx.moveTo(letzter.mx, letzter.my);
      ctx.lineTo(letzter.x, letzter.y);
      ctx.stroke();
    }
    malt = false;
    letzter = null;
  });
}

// Bild verkleinern (max. 800 px breit), damit die Datenbank klein bleibt
function bildDaten() {
  const breite = Math.min(canvas.width, 800);
  const hoehe = Math.round(canvas.height * (breite / canvas.width));
  const klein = document.createElement('canvas');
  klein.width = breite;
  klein.height = hoehe;
  klein.getContext('2d').drawImage(canvas, 0, 0, breite, hoehe);
  return klein.toDataURL('image/png');
}

function bereichZeigen() {
  const signiert = !!signatur;
  $('#signiertInfo').hidden = !signiert;
  $('#unterschriftForm').hidden = signiert;
  if (signiert) {
    const tag = new Date(signatur.signed_at);
    $('#signiertText').textContent = t('Unterschrieben von {name} am {datum}. Die Unterschrift steht im Formular oben und wird mit gedruckt.', {
      name: signatur.signer_name,
      datum: tag.toLocaleString(sprache === 'tr' ? 'tr-TR' : 'de-DE', { dateStyle: 'short', timeStyle: 'short' }),
    });
  } else {
    requestAnimationFrame(padGroesse);
  }
}

if (darfUnterschreiben) {
  $('#unterschreiben').hidden = false;
  $('#handyHinweis').hidden = !!signatur;
  if (daten.status !== 'aktiv' && !istAdmin) $('#unterschreiben').hidden = true;
  $('#unterzeichner').value = '';
  $('#ort').value = daten.city || '';
  bereichZeigen();
  new ResizeObserver(() => padGroesse()).observe(canvas);

  $('#padLeeren').addEventListener('click', padLeeren);
  $('#neuUnterschreiben').addEventListener('click', () => {
    $('#signiertInfo').hidden = true;
    $('#unterschriftForm').hidden = false;
    $('#formSprache').disabled = false;
    padLeeren();
    $('#unterzeichner').focus();
  });

  $('#unterschriftLoeschen').addEventListener('click', async () => {
    if (!confirm(t('Unterschrift von {name} wirklich löschen? Die Einwilligung an der Box wird dann auf „nicht eingetragen“ gesetzt.', { name: signatur.signer_name }))) return;
    const { data, error } = await sb.from('consent_signatures').delete().eq('box_id', boxId).select('box_id');
    if (error || !data?.length) { meldung(padMeldung, 'fehler', error ? fehlertext(error) : t('Dafür fehlt dir die Berechtigung.')); return; }
    await sb.from('boxes').update({ consent_given: false, consent_date: null, consent_note: null }).eq('id', boxId);
    signatur = null;
    spracheFestlegen();
    await zeigen($('#formSprache').value);
    bereichZeigen();
    $('#handyHinweis').hidden = false;
    meldung(padMeldung, 'ok', t('Unterschrift gelöscht.'));
  });

  $('#unterschriftForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#unterzeichner').value.trim();
    if (!name) {
      $('#unterzeichner').setAttribute('aria-invalid', 'true');
      $('#unterzeichner').focus();
      meldung(padMeldung, 'fehler', t('Bitte den Namen der Person eintragen, die unterschreibt.'));
      return;
    }
    $('#unterzeichner').removeAttribute('aria-invalid');
    if (striche < 2) {
      meldung(padMeldung, 'fehler', t('Bitte zuerst im Feld unterschreiben.'));
      return;
    }
    await beschaeftigt($('#unterschriftSpeichern'), t('Speichern …'), async () => {
      const formSprache = $('#formSprache').value;
      let textHtml = $('#fbText').innerHTML;
      let textSprache = $('#fbText').lang || formSprache;
      if (!textHtml.trim()) {
        try { const t2 = await textLaden(formSprache); textHtml = t2.html; textSprache = t2.sprache; } catch { /* ohne Text */ }
      }
      const { data, error } = await sb.from('consent_signatures').upsert({
        box_id: boxId,
        signer_name: name,
        place: $('#ort').value.trim() || null,
        signature: bildDaten(),
        text_html: textHtml || null,
        text_language: textSprache === 'tr' ? 'tr' : 'de',
      }).select('*').single();
      if (error || !data) { meldung(padMeldung, 'fehler', error ? fehlertext(error) : t('Dafür fehlt dir die Berechtigung.')); return; }

      const { error: boxErr } = await sb.from('boxes').update({
        consent_given: true,
        consent_date: heute(),
        consent_note: t('digital in der App unterschrieben ({name})', { name }),
      }).eq('id', boxId);
      signatur = data;
      spracheFestlegen();
      await zeigen(signatur.text_language);
      striche = 0;
      bereichZeigen();
      $('#handyHinweis').hidden = true;
      meldung(padMeldung, boxErr ? 'info' : 'ok', boxErr
        ? t('Unterschrift gespeichert, aber die Einwilligung an der Box konnte nicht eingetragen werden: {fehler}', { fehler: fehlertext(boxErr) })
        : t('Unterschrift gespeichert. Die Einwilligung ist an der Box eingetragen.'));
      $('#formblatt').scrollIntoView({ behavior: 'smooth', block: 'end' });
    });
  });
}
