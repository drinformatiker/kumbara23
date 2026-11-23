// Eigenes Rechtsklick-Menü für die Übersichtskarte (Handy: langes Drücken → Leiste unten),
// kleine Eingabefenster (<dialog>) und eine Meldung mit „Rückgängig“.
import { el, t } from './core.js';

let offen = null; // { knoten, ausloeser, aufraeumen }

/** Menü schließen. fokusZurueck: Fokus wieder auf den Auslöser (Pin oder Karte). */
export function menueSchliessen({ fokusZurueck = true } = {}) {
  if (!offen) return;
  const { knoten, ausloeser, aufraeumen } = offen;
  offen = null;
  aufraeumen();
  knoten.remove();
  if (fokusZurueck && ausloeser?.isConnected) ausloeser.focus({ preventScroll: true });
}

export function menueIstOffen() { return Boolean(offen); }

/**
 * Menü öffnen.
 * container: Element, in dem das Menü am Mauszeiger steht (Kartenbereich)
 * x, y: Bildschirmkoordinaten (clientX/clientY)
 * unten: true = als Leiste unten (Handy)
 * kopf: { titel, zeilen: [Text | { text, klasse }] }
 * hinweis: Text unter dem Kopf (z. B. warum Punkte ausgegraut sind)
 * eintraege: [{ text, href, extern, aktion, aus }]  (aus = ausgegraut)
 * karte: Leaflet-Karte (Bewegung schließt das Menü)
 * ausloeser: Element, das danach den Fokus zurückbekommt
 */
export function menueOeffnen({ container, x = 0, y = 0, unten = false, kopf, hinweis, eintraege, karte, ausloeser }) {
  menueSchliessen({ fokusZurueck: false });

  const punkte = eintraege.filter(Boolean).map((e) => {
    const attrs = { role: 'menuitem', class: `karten-menue-punkt${e.aus ? ' aus' : ''}${e.betont ? ' betont' : ''}`, tabindex: '-1' };
    let punkt;
    if (e.href && !e.aus) {
      punkt = el('a', { ...attrs, href: e.href, ...(e.extern ? { target: '_blank', rel: 'noopener noreferrer' } : {}) }, e.text);
      punkt.addEventListener('click', () => menueSchliessen({ fokusZurueck: false }));
    } else {
      punkt = el('button', { ...attrs, type: 'button', 'aria-disabled': e.aus ? 'true' : null }, e.text);
      punkt.addEventListener('click', () => {
        if (e.aus) return;
        menueSchliessen();
        e.aktion?.();
      });
    }
    return punkt;
  });

  const titelId = `kmTitel${Date.now()}`;
  const knoten = el('div', {
    class: `karten-menue${unten ? ' unten' : ''}`,
    role: 'menu',
    'aria-labelledby': kopf ? titelId : null,
    'aria-label': kopf ? null : t('Karte'),
  },
  kopf ? el('div', { class: 'karten-menue-kopf', role: 'presentation' },
    el('strong', { id: titelId, translate: 'no' }, kopf.titel),
    ...(kopf.zeilen || []).filter(Boolean).map((z) => (typeof z === 'string'
      ? el('span', {}, z)
      : el('span', { class: z.klasse || '', translate: z.uebersetzen === false ? 'no' : null }, z.text)))) : null,
  hinweis ? el('p', { class: 'karten-menue-hinweis', role: 'presentation' }, hinweis) : null,
  el('div', { class: 'karten-menue-punkte', role: 'presentation' }, ...punkte),
  unten ? el('button', { type: 'button', class: 'karten-menue-abbrechen', onclick: () => menueSchliessen() }, t('Abbrechen')) : null);

  if (unten) {
    document.body.append(knoten);
  } else {
    container.append(knoten);
    const r = container.getBoundingClientRect();
    const breite = knoten.offsetWidth;
    const hoehe = knoten.offsetHeight;
    let links = x - r.left;
    let oben = y - r.top;
    if (links + breite > r.width - 8) links = Math.max(8, links - breite);
    if (oben + hoehe > r.height - 8) oben = Math.max(8, r.height - hoehe - 8);
    knoten.style.left = `${Math.max(8, links)}px`;
    knoten.style.top = `${Math.max(8, oben)}px`;
  }

  // ---------- Bedienung ----------
  const fokus = (i) => punkte[(i + punkte.length) % punkte.length]?.focus();
  knoten.addEventListener('keydown', (e) => {
    const i = punkte.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); fokus(i + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); fokus(i < 0 ? -1 : i - 1); }
    else if (e.key === 'Home') { e.preventDefault(); fokus(0); }
    else if (e.key === 'End') { e.preventDefault(); fokus(-1); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); menueSchliessen(); }
    else if (e.key === 'Tab') { e.preventDefault(); menueSchliessen(); }
    else if (e.key === ' ' && document.activeElement?.tagName === 'A') { e.preventDefault(); document.activeElement.click(); }
  });
  knoten.addEventListener('contextmenu', (e) => e.preventDefault());

  const daneben = (e) => { if (!knoten.contains(e.target)) menueSchliessen({ fokusZurueck: false }); };
  const zu = () => menueSchliessen({ fokusZurueck: false });
  // Erst nach dem auslösenden Ereignis lauschen (sonst schließt das Loslassen beim langen Drücken sofort)
  const start = setTimeout(() => document.addEventListener('pointerdown', daneben, true), 0);
  karte?.on('movestart zoomstart', zu);
  window.addEventListener('resize', zu);
  window.addEventListener('blur', zu);

  offen = {
    knoten,
    ausloeser: ausloeser || document.activeElement,
    aufraeumen: () => {
      clearTimeout(start);
      document.removeEventListener('pointerdown', daneben, true);
      karte?.off('movestart zoomstart', zu);
      window.removeEventListener('resize', zu);
      window.removeEventListener('blur', zu);
    },
  };
  fokus(punkte.findIndex((p) => !p.classList.contains('aus')));
  return knoten;
}

/**
 * Kleines Eingabefenster. felder: [{ typ: 'datum'|'text'|'mehrzeilig'|'haken', name, label, wert, max, min, pflicht }]
 * Gibt { name: wert } zurück oder null bei Abbrechen/Esc. Auswertung über das submit-Ereignis (nicht close).
 */
export function fensterOeffnen({ titel, text, felder, knopf = 'Speichern' }) {
  return new Promise((fertig) => {
    const dialog = el('dialog', { class: 'dialog', 'aria-labelledby': 'kmFensterTitel' });
    const eingaben = felder.map((f) => {
      const id = `kmFeld_${f.name}`;
      if (f.typ === 'haken') {
        return el('label', { class: 'schalter' }, el('input', { type: 'checkbox', id, name: f.name, checked: f.wert ? true : null }), f.label);
      }
      const feld = f.typ === 'mehrzeilig'
        ? el('textarea', { id, name: f.name, rows: '4', maxlength: '2000', required: f.pflicht ? true : null })
        : el('input', {
          id, name: f.name, type: f.typ === 'datum' ? 'date' : 'text', max: f.max, min: f.min,
          maxlength: f.typ === 'datum' ? null : '500', required: f.pflicht ? true : null,
        });
      if (f.wert) feld.value = f.wert;
      return el('div', { class: 'feld' }, el('label', { for: id }, f.label), feld);
    });
    const form = el('form', { class: 'dialog-inhalt' },
      el('h2', { id: 'kmFensterTitel', translate: 'no' }, titel),
      text ? el('p', {}, text) : null,
      el('div', { class: 'karten-fenster-felder' }, ...eingaben),
      el('div', { class: 'dialog-fuss' },
        el('button', { type: 'submit', class: 'knopf' }, knopf),
        el('button', { type: 'button', class: 'textknopf', onclick: () => ende(null) }, t('Abbrechen'))));
    dialog.append(form);
    document.body.append(dialog);

    let erledigt = false;
    function ende(wert) {
      if (erledigt) return;
      erledigt = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      fertig(wert);
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const werte = {};
      for (const f of felder) {
        const feld = form.elements[f.name];
        werte[f.name] = f.typ === 'haken' ? feld.checked : feld.value.trim();
      }
      ende(werte);
    });
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); ende(null); });
    dialog.showModal();
    (form.querySelector('input:not([type=checkbox]), textarea') || form.querySelector('button')).focus();
  });
}

let hinweisTimer;
/** Meldung oben auf der Karte. rueckgaengig: async Funktion → Knopf „Rückgängig“. */
export function hinweisZeigen(container, art, text, { rueckgaengig } = {}) {
  container.querySelector('.karten-hinweis')?.remove();
  clearTimeout(hinweisTimer);
  const knoten = el('div', { class: `karten-hinweis ${art}`, role: art === 'fehler' ? 'alert' : 'status' },
    el('span', {}, text),
    rueckgaengig ? el('button', {
      type: 'button',
      class: 'textknopf',
      onclick: async (e) => {
        e.currentTarget.disabled = true;
        clearTimeout(hinweisTimer);
        await rueckgaengig();
      },
    }, t('Rückgängig')) : null,
    el('button', { type: 'button', class: 'karten-hinweis-zu', 'aria-label': t('Meldung schließen'), onclick: () => knoten.remove() }, '×'));
  container.append(knoten);
  hinweisTimer = setTimeout(() => knoten.remove(), rueckgaengig ? 12000 : 6000);
  return knoten;
}
