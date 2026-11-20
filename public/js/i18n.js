// Sprache der Oberfläche: Deutsch (Grundlage) und Türkisch.
// - Der deutsche Text ist der Schlüssel; das Wörterbuch steht in i18n-tr.js.
// - Feste Texte auf der Seite (auch später eingefügte) übersetzt der Übersetzer automatisch.
// - Texte mit Werten: t('Seit {n} Tagen überfällig', { n: 5 }).
// - Inhalte der Nutzer (Boxnamen, Notizen …) mit translate="no" schützen, falls nötig.
import { TR } from './i18n-tr.js';

export const SPRACHEN = { de: 'Deutsch', tr: 'Türkçe' };
const SCHLUESSEL = 'qx-sprache';

function gespeicherteSprache() {
  try {
    const s = localStorage.getItem(SCHLUESSEL);
    if (s === 'de' || s === 'tr') return s;
  } catch { /* ohne Speicher */ }
  return (navigator.language || '').toLowerCase().startsWith('tr') ? 'tr' : 'de';
}

export const sprache = gespeicherteSprache();
export const locale = sprache === 'tr' ? 'tr-TR' : 'de-DE';
document.documentElement.lang = sprache;

/** Übersetzt einen Text; {name} wird durch vars.name ersetzt. */
export function t(text, vars) {
  let s = sprache === 'tr' && Object.prototype.hasOwnProperty.call(TR, text) ? TR[text] : text;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? `{${k}}`));
  return s;
}

/** Einzahl/Mehrzahl: tn(n, '{n} Box', '{n} Boxen') */
export function tn(n, eins, viele, vars = {}) {
  return t(n === 1 ? eins : viele, { n, ...vars });
}

/** Sprache merken und Seite neu laden (Speichern im Profil macht core.js) */
export function spracheMerken(neu) {
  try { localStorage.setItem(SCHLUESSEL, neu); } catch { /* egal */ }
}

// ---------- Automatische Übersetzung fester Texte ----------

const ATTRIBUTE = ['placeholder', 'aria-label', 'title', 'alt'];
const fehlend = new Set();
const debug = (() => { try { return localStorage.getItem('qx-i18n-debug') === '1'; } catch { return false; } })();
const DEUTSCH = /[äöüÄÖÜß]|\b(der|die|das|und|nicht|bitte|keine|mit|für|ist|wird|noch|oder)\b/i;

function geschuetzt(node) {
  const e = node.nodeType === 1 ? node : node.parentElement;
  return !e || e.closest('[translate="no"], script, style, textarea');
}

// Schon übersetzte Werte merken: Wörter, die in beiden Sprachen gleich sind (z. B. „Profil“),
// oder Übersetzungen, die zufällig wieder ein Schlüssel sind, würden sonst endlos neu übersetzt.
const erledigtText = new WeakMap();
const erledigtAttr = new WeakMap();

function textUebersetzen(node) {
  const roh = node.nodeValue;
  if (erledigtText.get(node) === roh) return;
  const kern = roh.trim();
  if (!kern || geschuetzt(node)) return;
  if (Object.prototype.hasOwnProperty.call(TR, kern)) {
    const neu = roh.replace(kern, TR[kern]);
    erledigtText.set(node, neu);
    if (neu !== roh) node.nodeValue = neu; // nur bei echter Änderung schreiben (sonst neue Mutation)
  } else if (debug && DEUTSCH.test(kern)) {
    fehlend.add(kern);
  }
}

function elementUebersetzen(e) {
  if (geschuetzt(e)) return;
  let fertig = erledigtAttr.get(e);
  if (!fertig) { fertig = {}; erledigtAttr.set(e, fertig); }
  for (const a of ATTRIBUTE) {
    const v = e.getAttribute(a);
    if (!v || fertig[a] === v) continue;
    const kern = v.trim();
    if (Object.prototype.hasOwnProperty.call(TR, kern)) {
      fertig[a] = TR[kern];
      if (TR[kern] !== v) e.setAttribute(a, TR[kern]);
    } else if (debug && DEUTSCH.test(v)) {
      fehlend.add(`[${a}] ${v}`);
    }
  }
}

function baumUebersetzen(wurzel) {
  if (wurzel.nodeType === 3) { textUebersetzen(wurzel); return; }
  if (wurzel.nodeType !== 1 || geschuetzt(wurzel)) return;
  elementUebersetzen(wurzel);
  const gang = document.createTreeWalker(wurzel, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = gang.nextNode(); n; n = gang.nextNode()) {
    if (n.nodeType === 3) textUebersetzen(n);
    else elementUebersetzen(n);
  }
}

function titelUebersetzen() {
  const [vorn, ...rest] = document.title.split(' – ');
  if (vorn && Object.prototype.hasOwnProperty.call(TR, vorn) && TR[vorn] !== vorn) {
    document.title = [TR[vorn], ...rest].join(' – ');
  }
}

if (sprache === 'tr') {
  const los = () => {
    baumUebersetzen(document.body);
    titelUebersetzen();
    new MutationObserver((liste) => {
      for (const m of liste) {
        if (m.type === 'childList') m.addedNodes.forEach(baumUebersetzen);
        else if (m.type === 'attributes') elementUebersetzen(m.target);
        else if (m.type === 'characterData') textUebersetzen(m.target);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTE });
    new MutationObserver(titelUebersetzen).observe(document.querySelector('title'), { childList: true });
  };
  if (document.body) los(); else document.addEventListener('DOMContentLoaded', los);
  // Zum Finden fehlender Übersetzungen: localStorage.setItem('qx-i18n-debug','1'), dann window.qxFehlend()
  window.qxFehlend = () => [...fehlend].sort();
}
