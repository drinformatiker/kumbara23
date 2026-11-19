// Erzeugt die App-Symbole (PNG) für das Handy – ohne Zusatzpaket.
// Motiv: Münzschlitz (Markenzeichen) auf Petrol.
//   node scripts/icons.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ZIEL = path.join(__dirname, '..', 'public', 'icons');

const FARBE = {
  petrol: [0x1f, 0x5c, 0x55],
  papier: [0xee, 0xf3, 0xf0],
  tinte: [0x17, 0x30, 0x2c],
  messing: [0xc4, 0x91, 0x2f],
};

// ---------- Minimaler PNG-Encoder ----------

const CRC_TABELLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABELLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function block(typ, daten) {
  const laenge = Buffer.alloc(4);
  laenge.writeUInt32BE(daten.length);
  const inhalt = Buffer.concat([Buffer.from(typ, 'ascii'), daten]);
  const pruef = Buffer.alloc(4);
  pruef.writeUInt32BE(crc32(inhalt));
  return Buffer.concat([laenge, inhalt, pruef]);
}

function png(breite, hoehe, rgba) {
  const kopf = Buffer.alloc(13);
  kopf.writeUInt32BE(breite, 0);
  kopf.writeUInt32BE(hoehe, 4);
  kopf[8] = 8; // Bit pro Kanal
  kopf[9] = 6; // RGBA
  const zeilen = Buffer.alloc((breite * 4 + 1) * hoehe);
  for (let y = 0; y < hoehe; y++) {
    zeilen[y * (breite * 4 + 1)] = 0;
    rgba.copy(zeilen, y * (breite * 4 + 1) + 1, y * breite * 4, (y + 1) * breite * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    block('IHDR', kopf),
    block('IDAT', zlib.deflateSync(zeilen, { level: 9 })),
    block('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- Zeichnen (mit Kantenglättung über Unterabtastung) ----------

function inRundRechteck(x, y, r) {
  // r = { x, y, b, h, radius } in Bruchteilen 0..1
  const dx = Math.max(r.x + r.radius - x, 0, x - (r.x + r.b - r.radius));
  const dy = Math.max(r.y + r.radius - y, 0, y - (r.y + r.h - r.radius));
  return dx * dx + dy * dy <= r.radius * r.radius;
}

function zeichnen(groesse, { rund }) {
  const rgba = Buffer.alloc(groesse * groesse * 4);
  const SS = 4; // 4×4 Abtastpunkte pro Pixel
  // Ebenen von unten nach oben
  const ebenen = [
    // Hintergrund: bei „rund“ abgerundete Ecken (normale Symbole), sonst vollflächig (maskable/Apple)
    { farbe: FARBE.petrol, form: { x: 0, y: 0, b: 1, h: 1, radius: rund ? 0.22 : 0 } },
    // Deckel der Spendenbox
    { farbe: FARBE.papier, form: { x: 0.2, y: 0.26, b: 0.6, h: 0.48, radius: 0.08 } },
    // Münzschlitz
    { farbe: FARBE.tinte, form: { x: 0.3, y: 0.4, b: 0.4, h: 0.1, radius: 0.05 } },
    // Messing-Unterstrich
    { farbe: FARBE.messing, form: { x: 0.33, y: 0.545, b: 0.34, h: 0.035, radius: 0.0175 } },
  ];

  for (let py = 0; py < groesse; py++) {
    for (let px = 0; px < groesse; px++) {
      let r = 0; let g = 0; let b = 0; let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / groesse;
          const y = (py + (sy + 0.5) / SS) / groesse;
          let farbe = null;
          for (const e of ebenen) if (inRundRechteck(x, y, e.form)) farbe = e.farbe;
          if (farbe) { r += farbe[0]; g += farbe[1]; b += farbe[2]; a += 1; }
        }
      }
      const i = (py * groesse + px) * 4;
      if (a) {
        rgba[i] = Math.round(r / a);
        rgba[i + 1] = Math.round(g / a);
        rgba[i + 2] = Math.round(b / a);
      }
      rgba[i + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return png(groesse, groesse, rgba);
}

fs.mkdirSync(ZIEL, { recursive: true });
const DATEIEN = [
  ['icon-192.png', 192, { rund: true }],
  ['icon-512.png', 512, { rund: true }],
  ['icon-maskable-512.png', 512, { rund: false }],
  ['apple-touch-icon.png', 180, { rund: false }],
  ['favicon-32.png', 32, { rund: true }],
];
for (const [name, groesse, opt] of DATEIEN) {
  fs.writeFileSync(path.join(ZIEL, name), zeichnen(groesse, opt));
  console.log(`${name} (${groesse}×${groesse})`);
}
