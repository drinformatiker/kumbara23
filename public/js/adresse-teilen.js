// Komplette Adresse in Straße, Hausnummer, PLZ und Ort zerlegen.
// Versteht z. B.:
//   „Max-Muster-Straße 29 A, 50667 Köln“
//   „Hohe Straße 12, 50667 Köln“
//   „Hohe Str. 12a 50667 Köln, Deutschland“
//   „50667 Köln, Hohe Straße 12“
//   zweizeilig „Hohe Straße 12⏎50667 Köln“
//   „Hohe Straße 12, Altstadt-Süd, 50667 Köln“ (Stadtteil wird ignoriert)
//   „Hohe Straße 12, Köln“ (ohne PLZ)

const HAUSNUMMER = /^(.*?\S)\s+(\d+\s?[a-zA-Z]?(?:\s?[-/]\s?\d+\s?[a-zA-Z]?)?)$/;
const LAND = /,?\s*(deutschland|germany|de)\s*$/i;

/** „Hohe Straße 12a“ → { strasse: 'Hohe Straße', nr: '12a' } */
export function strasseTeilen(text) {
  const t = String(text || '').trim().replace(/,$/, '');
  const m = t.match(HAUSNUMMER);
  return m ? { strasse: m[1].trim(), nr: m[2].replace(/\s+/g, ' ').trim() } : { strasse: t, nr: '' };
}

/** Komplette Adresse → { strasse, nr, plz, ort } oder null, wenn nichts Brauchbares drinsteht */
export function adresseTeilen(text) {
  let t = String(text || '').replace(/\r/g, '').trim();
  if (!t || t.length > 300) return null;
  t = t.replace(/\n+/g, ', ').replace(/\s{2,}/g, ' ').replace(LAND, '').trim();

  let plz = '';
  let ort = '';
  const plzOrt = t.match(/(?:\bD-?)?\b(\d{5})\b[ ,]+([^,\d][^,]*)/);
  if (plzOrt) {
    plz = plzOrt[1];
    ort = plzOrt[2].trim();
    t = (t.slice(0, plzOrt.index) + t.slice(plzOrt.index + plzOrt[0].length)).trim();
  }

  const teile = t.split(',').map((s) => s.trim()).filter((s) => /\p{L}/u.test(s));
  // Straße = Teil mit Hausnummer, sonst der erste
  const strassenTeil = teile.find((s) => HAUSNUMMER.test(s)) || teile[0] || '';
  // Ohne PLZ: „Hohe Straße 12, Köln“ → letzter anderer Teil ist der Ort
  if (!ort) {
    const rest = teile.filter((s) => s !== strassenTeil);
    if (rest.length) ort = rest[rest.length - 1];
  }

  const { strasse, nr } = strasseTeilen(strassenTeil);
  if (!strasse && !plz) return null;
  if (!plz && !ort && !nr) return null; // nur ein Wort, keine Adresse
  return { strasse, nr, plz, ort };
}
