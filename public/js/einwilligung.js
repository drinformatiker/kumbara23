// Einwilligungsformular zum Drucken. Mit ?id= werden die Angaben der Box eingesetzt, sonst leere Linien.
// Der Text kommt aus content/einwilligung(.tr).md; die Sprache des Formulars ist frei wählbar
// (z. B. Oberfläche Deutsch, Gastgeber liest lieber Türkisch).
import { sb, $, el, meldung, fehlertext, anmeldungPruefen, sprache, adresse } from './core.js';

await anmeldungPruefen();
const box = $('#meldung');
const boxId = new URLSearchParams(location.search).get('id');

const BESCHRIFTUNG = {
  de: {
    titel: 'Einwilligung zur Speicherung meiner Angaben (Spendenbox)',
    name: 'Name / Laden', adresse: 'Adresse', telefon: 'Telefon', code: 'Box',
    ort: 'Ort, Datum', unterschrift: 'Unterschrift',
  },
  tr: {
    titel: 'Bilgilerimin kaydedilmesine onay (bağış kutusu / kumbara)',
    name: 'İsim / Dükkan', adresse: 'Adres', telefon: 'Telefon', code: 'Kutu',
    ort: 'Yer, tarih', unterschrift: 'İmza',
  },
};

let daten = null;
if (boxId) {
  const { data, error } = await sb.from('boxes').select('code, title, street, house_number, zip, city, host_phone').eq('id', boxId).maybeSingle();
  if (error || !data) meldung(box, 'fehler', error ? fehlertext(error) : 'Diese Box gibt es nicht (mehr). Es wird ein leeres Formular gezeigt.');
  else {
    daten = data;
    $('#zurueck').href = `/box?id=${boxId}`;
    $('#zurueck').textContent = 'Zurück zur Box';
    $('#leer').hidden = false;
  }
}

async function zeigen(formSprache) {
  const b = BESCHRIFTUNG[formSprache];
  document.querySelector('#formblatt').lang = formSprache;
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

  try {
    const res = await fetch(`/api/inhalt/einwilligung?sprache=${formSprache}`);
    if (!res.ok) throw new Error();
    const { html, sprache: textSprache } = await res.json();
    $('#fbText').lang = textSprache;
    $('#fbText').innerHTML = html; // vom Server aus Markdown erzeugt und entschärft
  } catch {
    $('#fbText').textContent = '';
    meldung(box, 'fehler', 'Der Text konnte nicht geladen werden. Bitte später noch einmal versuchen.');
  }
}

$('#formSprache').value = sprache;
$('#formSprache').addEventListener('change', () => zeigen($('#formSprache').value));
$('#drucken').addEventListener('click', () => window.print());
await zeigen(sprache);
$('#inhalt').hidden = false;
