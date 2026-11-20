// Datenschutzerklärung: ohne Anmeldung lesbar. Text kommt aus content/datenschutz(.tr).md.
import { t, sprache } from './i18n.js';

const ziel = document.getElementById('text');
const meldung = document.getElementById('meldung');

try {
  const res = await fetch(`/api/inhalt/datenschutz?sprache=${sprache}`);
  if (!res.ok) throw new Error();
  const { html, sprache: textSprache } = await res.json();
  ziel.lang = textSprache;
  ziel.innerHTML = html; // vom Server aus Markdown erzeugt, HTML im Text ist dort schon entschärft
  if (textSprache !== sprache) {
    meldung.hidden = false;
    meldung.className = 'meldung info';
    meldung.textContent = t('Diesen Text gibt es bisher nur auf Deutsch.');
  }
} catch {
  ziel.textContent = t('Der Text konnte nicht geladen werden. Bitte später noch einmal versuchen.');
}
ziel.removeAttribute('aria-busy');
