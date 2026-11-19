// Leerungen und Notizen auf der Box-Seite
import { sb, $, el, meldung, beschaeftigt, fehlertext, datum, t, tn, locale } from './core.js';

const ZEIGEN_ANFANG = 5;
const TAG_MS = 24 * 60 * 60 * 1000;

function heute() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function zeitpunkt(iso) {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    .format(new Date(iso));
}

const fmtTagJahr = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
function tagMitJahr(iso) {
  return fmtTagJahr.format(new Date(`${iso}T00:00:00Z`));
}

function juenger24h(iso) {
  return Date.now() - new Date(iso).getTime() < TAG_MS;
}

/**
 * @param {object} opt
 * @param {object} opt.box         Zeile aus boxes_overview
 * @param {object} opt.profil      angemeldetes Profil
 * @param {boolean} opt.darfBearbeiten
 * @param {Map<string,string>} opt.namen  Profil-ID → Name
 * @param {() => Promise<void>} opt.statusNeuLaden
 */
export async function aktivitaetStarten({ box, profil, darfBearbeiten, namen, statusNeuLaden }) {
  const istAdmin = profil.role === 'admin';
  const name = (id) => (id ? namen.get(id) || t('Gelöschtes Konto') : t('Unbekannt'));

  $('#leerungen').hidden = false;
  $('#notizen').hidden = false;
  $('#formularTitel').hidden = false;

  // ---------- Leerungen ----------

  const leerMeldung = $('#leerMeldung');
  let leerungen = [];
  let alleZeigen = false;

  const darfLeeren = darfBearbeiten && box.status === 'aktiv';
  $('#leerenBereich').hidden = !darfLeeren;
  $('#leerDatum').max = heute();
  $('#leerDatum').min = box.placed_at;
  $('#leerDatum').value = heute();

  const darfLeerungLoeschen = (l) =>
    istAdmin || (darfBearbeiten && l.emptied_by === profil.id && juenger24h(l.created_at));

  async function leerungenLaden() {
    const { data, error } = await sb
      .from('emptyings')
      .select('id, emptied_at, emptied_by, note, created_at')
      .eq('box_id', box.id)
      .order('emptied_at', { ascending: false });
    if (error) {
      meldung(leerMeldung, 'fehler', fehlertext(error));
      return;
    }
    leerungen = data;
    leerungenZeigen();
  }

  function leerungenZeigen() {
    const sichtbar = alleZeigen ? leerungen : leerungen.slice(0, ZEIGEN_ANFANG);
    $('#verlauf').replaceChildren(...sichtbar.map((l) => el('li', {},
      el('div', { class: 'verlauf-kopf' },
        el('span', { class: 'verlauf-datum' }, tagMitJahr(l.emptied_at)),
        darfLeerungLoeschen(l)
          ? el('button', {
            type: 'button',
            class: 'textknopf klein',
            onclick: () => leerungLoeschen(l),
          }, istAdmin ? 'Löschen' : 'Rückgängig')
          : null,
      ),
      el('span', { class: 'verlauf-wer' }, t('Geleert von {name}', { name: name(l.emptied_by) })),
      l.note ? el('span', { class: 'verlauf-notiz', translate: 'no' }, l.note) : null,
    )));
    const heuteGeleert = leerungen.some((l) => l.emptied_at === heute());
    $('#jetztGeleert').disabled = heuteGeleert;
    $('#jetztGeleert').classList.toggle('erledigt', heuteGeleert);
    $('#jetztGeleert').textContent = heuteGeleert ? 'Heute schon geleert' : 'Jetzt geleert';
    $('#verlauf').hidden = !leerungen.length;
    $('#verlaufLeer').hidden = leerungen.length > 0;
    const verlaufAlle = $('#verlaufAlle');
    verlaufAlle.hidden = leerungen.length <= ZEIGEN_ANFANG;
    verlaufAlle.textContent = alleZeigen ? t('Weniger anzeigen') : t('Alle {n} Leerungen anzeigen', { n: leerungen.length });
  }

  $('#verlaufAlle').addEventListener('click', () => {
    alleZeigen = !alleZeigen;
    leerungenZeigen();
  });

  async function leerungEintragen(knopf, emptied_at, note) {
    await beschaeftigt(knopf, 'Wird eingetragen …', async () => {
      const zeile = { box_id: box.id, emptied_at, note: note || null, emptied_by: profil.id };
      const { error } = await sb.from('emptyings').insert(zeile);
      if (error) {
        if (error.code === '23505') {
          meldung(leerMeldung, 'info', t('Für den {datum} ist schon eine Leerung eingetragen.', { datum: datum(emptied_at) }));
        } else if (error.code === '23514' || error.code === '42501') {
          meldung(leerMeldung, 'fehler', error.message);
        } else {
          meldung(leerMeldung, 'fehler', fehlertext(error));
        }
        return;
      }
      $('#leerNotiz').value = '';
      $('#leerDatum').value = heute();
      $('#leerenMehr').open = false;
      await Promise.all([leerungenLaden(), statusNeuLaden()]);
      const naechste = box.next_due_at ? ` ${t('Nächste Leerung: {datum}', { datum: tagMitJahr(box.next_due_at) })}` : '';
      meldung(leerMeldung, 'ok', `${t('Leerung vom {datum} eingetragen.', { datum: datum(emptied_at) })}${naechste}`);
    });
    leerungenZeigen(); // Knopfzustand nach „beschäftigt“ wiederherstellen
  }

  $('#jetztGeleert').addEventListener('click', (e) => leerungEintragen(e.currentTarget, heute(), ''));
  $('#geleertAm').addEventListener('click', (e) => {
    const tag = $('#leerDatum').value;
    if (!tag) {
      meldung(leerMeldung, 'fehler', 'Bitte ein Datum wählen.');
      return;
    }
    if (tag > heute()) {
      meldung(leerMeldung, 'fehler', 'Das Datum darf nicht in der Zukunft liegen.');
      return;
    }
    leerungEintragen(e.currentTarget, tag, $('#leerNotiz').value.trim());
  });

  async function leerungLoeschen(l) {
    const frage = istAdmin
      ? t('Leerung vom {datum} löschen? Das steht danach im Änderungsprotokoll.', { datum: datum(l.emptied_at) })
      : t('Leerung vom {datum} zurücknehmen?', { datum: datum(l.emptied_at) });
    if (!confirm(frage)) return;
    const { data, error } = await sb.from('emptyings').delete().eq('id', l.id).select('id');
    if (error || !data?.length) {
      meldung(leerMeldung, 'fehler', error ? fehlertext(error) : 'Nicht gelöscht: Zurücknehmen geht nur innerhalb von 24 Stunden.');
      return;
    }
    await Promise.all([leerungenLaden(), statusNeuLaden()]);
    meldung(leerMeldung, 'ok', t('Leerung vom {datum} entfernt.', { datum: datum(l.emptied_at) }));
  }

  // ---------- Notizen ----------

  const notizMeldung = $('#notizMeldung');
  $('#notizForm').hidden = !darfBearbeiten;

  const darfNotizLoeschen = (n) =>
    istAdmin || (darfBearbeiten && n.author_id === profil.id && juenger24h(n.created_at));

  async function notizenLaden() {
    const { data, error } = await sb
      .from('box_notes')
      .select('id, author_id, text, is_problem, resolved, resolved_at, resolved_by, created_at')
      .eq('box_id', box.id)
      .order('created_at', { ascending: false });
    if (error) {
      meldung(notizMeldung, 'fehler', fehlertext(error));
      return;
    }
    // Offene Probleme zuerst, sonst neueste zuerst
    const offen = (n) => n.is_problem && !n.resolved;
    data.sort((a, b) => Number(offen(b)) - Number(offen(a)));
    notizenZeigen(data);
  }

  function notizenZeigen(notizen) {
    $('#notizliste').replaceChildren(...notizen.map((n) => {
      const offen = n.is_problem && !n.resolved;
      return el('li', { class: `notiz${offen ? ' offen' : ''}${n.is_problem && n.resolved ? ' erledigt' : ''}` },
        n.is_problem
          ? el('span', { class: offen ? 'problem' : 'erledigt-marke' }, offen ? 'Offenes Problem' : 'Problem erledigt')
          : null,
        el('p', { class: 'notiz-text', translate: 'no' }, n.text),
        el('span', { class: 'notiz-wer', translate: 'no' }, `${name(n.author_id)}, ${zeitpunkt(n.created_at)}`),
        n.is_problem && n.resolved
          ? el('span', { class: 'notiz-wer' }, t('Erledigt von {name}, {zeit}', { name: name(n.resolved_by), zeit: zeitpunkt(n.resolved_at) }))
          : null,
        el('div', { class: 'notiz-aktionen' },
          n.is_problem && darfBearbeiten
            ? el('button', {
              type: 'button',
              class: offen ? 'knopf klein' : 'textknopf klein',
              onclick: (e) => problemUmschalten(e.currentTarget, n),
            }, offen ? 'Als erledigt markieren' : 'Wieder öffnen')
            : null,
          darfNotizLoeschen(n)
            ? el('button', { type: 'button', class: 'textknopf klein', onclick: () => notizLoeschen(n) }, 'Löschen')
            : null,
        ),
      );
    }));
    $('#notizliste').hidden = !notizen.length;
    $('#notizenLeer').hidden = notizen.length > 0;
  }

  $('#notizForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('#notizText').value.trim();
    if (!text) {
      $('#notizText').setAttribute('aria-invalid', 'true');
      $('#notizText').focus();
      meldung(notizMeldung, 'fehler', 'Bitte einen Text eingeben.');
      return;
    }
    $('#notizText').removeAttribute('aria-invalid');
    const istProblem = $('#notizProblem').checked;
    await beschaeftigt($('#notizSpeichern'), 'Speichern …', async () => {
      const { error } = await sb.from('box_notes').insert({
        box_id: box.id, text, is_problem: istProblem, resolved: false, author_id: profil.id,
      });
      if (error) {
        meldung(notizMeldung, 'fehler', error.code === '42501' ? 'Dafür fehlt dir die Berechtigung.' : fehlertext(error));
        return;
      }
      $('#notizForm').reset();
      await notizenLaden();
      if (istProblem) await statusNeuLaden();
      meldung(notizMeldung, 'ok', istProblem ? 'Problem gespeichert. Es erscheint jetzt in der Box-Liste.' : 'Notiz gespeichert.');
    });
  });

  async function problemUmschalten(knopf, n) {
    await beschaeftigt(knopf, 'Speichern …', async () => {
      const { data, error } = await sb.from('box_notes').update({ resolved: !n.resolved }).eq('id', n.id).select('id');
      if (error || !data?.length) {
        meldung(notizMeldung, 'fehler', error ? fehlertext(error) : 'Dafür fehlt dir die Berechtigung.');
        return;
      }
      await Promise.all([notizenLaden(), statusNeuLaden()]);
      meldung(notizMeldung, 'ok', n.resolved ? 'Problem wieder geöffnet.' : 'Problem als erledigt markiert.');
    });
  }

  async function notizLoeschen(n) {
    if (!confirm(t('Diese Notiz löschen?'))) return;
    const { data, error } = await sb.from('box_notes').delete().eq('id', n.id).select('id');
    if (error || !data?.length) {
      meldung(notizMeldung, 'fehler', error ? fehlertext(error) : 'Nicht gelöscht: Eigene Notizen lassen sich nur 24 Stunden lang löschen.');
      return;
    }
    await notizenLaden();
    if (n.is_problem && !n.resolved) await statusNeuLaden();
    meldung(notizMeldung, 'ok', 'Notiz gelöscht.');
  }

  await Promise.all([leerungenLaden(), notizenLaden()]);
  if (location.hash === '#notizen') $('#notizen').scrollIntoView();
}
