// Berechnungen für den Bericht – ohne Browser und Datenbank, damit der Rechte-Test sie prüfen kann.
// Alle Datumswerte als "YYYY-MM-DD".

/** Monate addieren wie Postgres (31.01. + 1 Monat = 28./29.02.) */
export function monatePlus(iso, monate) {
  const [j, m, t] = iso.split('-').map(Number);
  const ziel = new Date(Date.UTC(j, m - 1 + monate, 1));
  const letzter = new Date(Date.UTC(ziel.getUTCFullYear(), ziel.getUTCMonth() + 1, 0)).getUTCDate();
  ziel.setUTCDate(Math.min(t, letzter));
  return ziel.toISOString().slice(0, 10);
}

export function tageZwischen(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/** War die Box am Tag „bis“ aktiv aufgestellt? */
export function aktivAm(box, tag) {
  if (box.placed_at > tag) return false;
  if (box.retired_at && box.retired_at <= tag) return false;
  return true;
}

function zaehlen(liste, schluessel) {
  const m = new Map();
  for (const x of liste) {
    const k = schluessel(x);
    m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'de'));
}

/**
 * @param {object} d
 * @param {Array} d.boxen      { id, code, title, location_type, city, placed_at, retired_at, interval_months, lat, lng }
 * @param {Array} d.leerungen  { box_id, emptied_at, emptied_by } – ALLE bis „bis“ (für die Pünktlichkeit)
 * @param {Array} d.akquise    { status, created_at, box_id }
 * @param {Map}   d.namen      profil-id → Name
 * @param {string} d.von
 * @param {string} d.bis
 */
export function berichtRechnen({ boxen, leerungen, akquise, namen, von, bis }) {
  const imZeitraum = (tag) => tag >= von && tag <= bis;
  const boxNach = new Map(boxen.map((b) => [b.id, b]));

  const aktiv = boxen.filter((b) => aktivAm(b, bis));
  const neu = boxen.filter((b) => imZeitraum(b.placed_at));
  const eingezogen = boxen.filter((b) => b.retired_at && imZeitraum(b.retired_at));

  // Leerungen je Box sortiert → Fälligkeit jeder Leerung aus der vorigen (oder dem Aufstelldatum)
  const proBoxAlle = new Map();
  for (const l of leerungen) {
    if (!boxNach.has(l.box_id) || l.emptied_at > bis) continue;
    if (!proBoxAlle.has(l.box_id)) proBoxAlle.set(l.box_id, []);
    proBoxAlle.get(l.box_id).push(l);
  }
  const bewertet = [];
  for (const [boxId, liste] of proBoxAlle) {
    const b = boxNach.get(boxId);
    liste.sort((x, y) => x.emptied_at.localeCompare(y.emptied_at));
    let vorher = b.placed_at;
    for (const l of liste) {
      const faellig = monatePlus(vorher, b.interval_months || 3);
      if (imZeitraum(l.emptied_at)) {
        const spaet = Math.max(0, tageZwischen(faellig, l.emptied_at));
        bewertet.push({ ...l, faellig, puenktlich: spaet === 0, tageSpaet: spaet });
      }
      vorher = l.emptied_at;
    }
  }

  const puenktlich = bewertet.filter((l) => l.puenktlich).length;
  const spaete = bewertet.filter((l) => !l.puenktlich);
  const schnittSpaet = spaete.length ? Math.round(spaete.reduce((s, l) => s + l.tageSpaet, 0) / spaete.length) : 0;

  // Pro Box: alle Boxen, die im Zeitraum irgendwann aktiv waren
  const relevant = boxen.filter((b) => b.placed_at <= bis && (!b.retired_at || b.retired_at >= von));
  const proBox = relevant.map((b) => {
    const eigene = bewertet.filter((l) => l.box_id === b.id);
    const letzte = eigene.reduce((m, l) => (l.emptied_at > m ? l.emptied_at : m), '');
    return {
      code: b.code, title: b.title, city: b.city || '', location_type: b.location_type,
      leerungen: eigene.length, puenktlich: eigene.filter((l) => l.puenktlich).length,
      letzte: letzte || null, aktiv: aktivAm(b, bis),
    };
  }).sort((a, b) => a.code.localeCompare(b.code, 'de', { numeric: true }));

  const proPerson = zaehlen(bewertet, (l) => l.emptied_by || '')
    .map(([id, n]) => ({ name: id ? (namen.get(id) || 'Gelöschtes Konto') : 'Ohne Person (z. B. Import)', anzahl: n }));

  const akquiseNeu = akquise.filter((p) => imZeitraum(p.created_at.slice(0, 10)));
  const akquiseStatus = { angefragt: 0, spaeter: 0, zugesagt: 0, abgelehnt: 0 };
  for (const p of akquiseNeu) akquiseStatus[p.status] = (akquiseStatus[p.status] || 0) + 1;

  return {
    von, bis,
    aktiv: aktiv.length,
    neu: neu.length,
    eingezogen: eingezogen.length,
    leerungen: bewertet.length,
    puenktlich,
    verspaetet: spaete.length,
    schnittSpaet,
    ohneLeerung: proBox.filter((b) => b.aktiv && !b.leerungen).length,
    nachArt: zaehlen(aktiv, (b) => b.location_type),
    nachOrt: zaehlen(aktiv, (b) => b.city || '–'),
    proPerson,
    proBox,
    neuListe: neu.map((b) => ({ code: b.code, title: b.title, datum: b.placed_at })),
    eingezogenListe: eingezogen.map((b) => ({ code: b.code, title: b.title, datum: b.retired_at })),
    akquiseNeu: akquiseNeu.length,
    akquiseStatus,
    akquiseUmgewandelt: akquiseNeu.filter((p) => p.box_id).length,
    karte: aktiv.filter((b) => Number.isFinite(b.lat) && Number.isFinite(b.lng)),
  };
}

/** CSV für Excel (deutsch): Semikolon, Anführungszeichen, Schutz vor Formeln */
export function csvZelle(wert) {
  let s = wert === null || wert === undefined ? '' : String(wert);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvZeilen(zeilen) {
  return zeilen.map((z) => z.map(csvZelle).join(';')).join('\r\n');
}
