// Kleiner, sicherer Markdown-Umwandler für die Texte in content/ (Datenschutz, Einwilligung).
// Kann: # Überschriften, Absätze, - Listen, 1. Listen, **fett**, *kursiv*, [Text](https://…),
// --- Trennlinie. Ein einfacher Zeilenumbruch bleibt ein Zeilenumbruch (z. B. für Anschriften).
// [Platzhalter] in eckigen Klammern (ohne Link dahinter) werden markiert, damit sie auffallen.
// Alles andere wird als Text ausgegeben – HTML im Text wird nicht ausgeführt.

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function inline(text) {
  let s = esc(text);
  // Links: nur http(s) und mailto
  s = s.replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g,
    (_, t, url) => `<a href="${url}" rel="noopener noreferrer">${t}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  // Platzhalter [ … ] (keine Links, die sind oben schon umgewandelt)
  s = s.replace(/\[([^\]]+)\]/g, '<mark class="platzhalter">[$1]</mark>');
  s = s.replace(/ *\n/g, '<br>\n');
  return s;
}

function markdownZuHtml(md) {
  const zeilen = String(md).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let absatz = [];
  let liste = null; // { typ: 'ul'|'ol', punkte: [] }

  const absatzEnde = () => {
    if (absatz.length) out.push(`<p>${inline(absatz.join('\n'))}</p>`);
    absatz = [];
  };
  const listeEnde = () => {
    if (liste) out.push(`<${liste.typ}>${liste.punkte.map((p) => `<li>${inline(p)}</li>`).join('')}</${liste.typ}>`);
    liste = null;
  };

  for (const zeile of zeilen) {
    const ueber = zeile.match(/^(#{1,4})\s+(.*)$/);
    const ul = zeile.match(/^\s*[-*]\s+(.*)$/);
    const ol = zeile.match(/^\s*\d+[.)]\s+(.*)$/);
    if (!zeile.trim()) { absatzEnde(); listeEnde(); continue; }
    if (/^\s*-{3,}\s*$/.test(zeile)) { absatzEnde(); listeEnde(); out.push('<hr>'); continue; }
    if (ueber) {
      absatzEnde(); listeEnde();
      const ebene = ueber[1].length; // # → h1 (Seitentitel), ## → h2 …
      out.push(`<h${ebene}>${inline(ueber[2])}</h${ebene}>`);
      continue;
    }
    if (ul || ol) {
      absatzEnde();
      const typ = ul ? 'ul' : 'ol';
      if (liste && liste.typ !== typ) listeEnde();
      if (!liste) liste = { typ, punkte: [] };
      liste.punkte.push((ul || ol)[1]);
      continue;
    }
    if (liste && /^\s{2,}/.test(zeile)) { // Fortsetzung eines Listenpunkts
      liste.punkte[liste.punkte.length - 1] += ' ' + zeile.trim();
      continue;
    }
    listeEnde();
    absatz.push(zeile);
  }
  absatzEnde();
  listeEnde();
  return out.join('\n');
}

module.exports = { markdownZuHtml, esc };
