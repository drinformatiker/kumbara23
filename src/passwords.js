const crypto = require('crypto');

// 14 Zeichen, gut abtippbar (ohne 0/O, 1/l/I)
const ZEICHEN = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function startPasswort(laenge = 14) {
  let out = '';
  while (out.length < laenge) {
    const b = crypto.randomBytes(1)[0];
    // Gleichverteilung: Werte oberhalb des größten Vielfachen verwerfen
    if (b < 256 - (256 % ZEICHEN.length)) out += ZEICHEN[b % ZEICHEN.length];
  }
  return out;
}

module.exports = { startPasswort };
