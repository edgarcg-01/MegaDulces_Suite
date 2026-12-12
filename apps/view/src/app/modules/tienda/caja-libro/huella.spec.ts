/**
 * `[PDV.R1]` La huella de respaldo (JavaScript) contra `node:crypto`, que es otra implementación y la que usa la
 * central. Los vectores `abc` y vacío son los de FIPS 180-4; los demás cubren lo que viaja en un evento: acentos, ñ,
 * emojis (4 bytes en UTF-8) y los largos que caen justo en el borde del relleno (55, 56, 63, 64 bytes).
 */
import { createHash } from 'node:crypto';
import { sha256Hex, sha256HexJs } from './huella';

const nodeSha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');

describe('[PDV.R1] huella de respaldo', () => {
  it('vectores de FIPS 180-4, escritos a mano', () => {
    expect(sha256HexJs('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256HexJs('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('igual que node:crypto en acentos, ñ, emoji y los bordes del relleno', () => {
    const casos = ['Doña Peña cobró $1,234.50 — piñata 🍬', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(63), 'x'.repeat(64), 'é'.repeat(200), '{"a":1}'.repeat(5000)];
    for (const t of casos) expect(sha256HexJs(t)).toBe(nodeSha(t));
  });

  it('NEGATIVA: un carácter distinto da otra huella', () => {
    expect(sha256HexJs('cobró')).not.toBe(sha256HexJs('cobro'));
  });

  it('sin WebCrypto (http en la LAN) usa el respaldo y da la misma huella', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
    try {
      expect(await sha256Hex('ñandú')).toBe(nodeSha('ñandú'));
    } finally {
      if (original) Object.defineProperty(globalThis, 'crypto', original);
    }
  });
});
