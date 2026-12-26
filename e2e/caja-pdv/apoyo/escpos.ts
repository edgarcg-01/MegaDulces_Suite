/**
 * Lee los bytes ESC/POS que la caja mandó a `/v1/enviar` y los vuelve renglones, como los imprimiría la Star. Escrito
 * aquí desde la hoja de comandos (no copia `escPosDeBloques`): si la caja arma mal una orden, esto lo nota.
 *
 * Órdenes que entiende: ESC @, ESC a n (centrado), ESC E n (negrita), ESC M n (letra B, la chica), ESC t n (tabla),
 * ESC J n (avance en puntos), GS ! n (tamaño), GS h/w/H n (alto, ancho y texto del código de barras),
 * GS k 73 n d… (CODE128), GS ( k pL pH … (QR), GS V n (corte), LF. Cualquier otro byte de control frena la lectura.
 */
export interface Renglon {
  texto: string;
  chica: boolean;
  negrita: boolean;
  /** Multiplicadores de GS ! (1 = normal). */
  ancho: number;
  alto: number;
  centrado: boolean;
}
export interface Ticket {
  renglones: Renglon[];
  barras: string[];
  qr: string[];
  /** Avances de línea vacíos seguidos justo antes del corte. */
  avanceFinal: number;
  cortes: number;
  tabla: number | null;
}

const DE_PC850: Record<number, string> = {
  0xa0: 'á', 0x82: 'é', 0xa1: 'í', 0xa2: 'ó', 0xa3: 'ú', 0xb5: 'Á', 0x90: 'É', 0xd6: 'Í', 0xe0: 'Ó', 0xe9: 'Ú',
  0xa4: 'ñ', 0xa5: 'Ñ', 0x81: 'ü', 0x9a: 'Ü', 0xa8: '¿', 0xad: '¡', 0xf8: '°',
};

export function leerTicket(b: Uint8Array): Ticket {
  const t: Ticket = { renglones: [], barras: [], qr: [], avanceFinal: 0, cortes: 0, tabla: null };
  let chica = false, negrita = false, ancho = 1, alto = 1, centrado = false;
  let txt = '';
  let vacios = 0;
  const ascii = (xs: Uint8Array | number[]) => [...xs].map((c) => DE_PC850[c] ?? String.fromCharCode(c)).join('');
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === 0x0a) {
      if (txt) { t.renglones.push({ texto: txt, chica, negrita, ancho, alto, centrado }); vacios = 0; } else vacios++;
      txt = '';
      continue;
    }
    if (c === 0x1b) {
      const op = b[++i];
      const n = b[++i];
      if (op === 0x61) centrado = n === 1;
      else if (op === 0x45) negrita = n === 1;
      else if (op === 0x4d) chica = n === 1;
      else if (op === 0x74) t.tabla = n;
      else if (op === 0x4a || op === 0x40) { /* avance en puntos / inicio */ }
      else throw new Error(`ESC 0x${op.toString(16)} desconocido en el byte ${i - 1}`);
      continue;
    }
    if (c === 0x1d) {
      const op = b[++i];
      if (op === 0x21) { const n = b[++i]; ancho = (n >> 4) + 1; alto = (n & 0x0f) + 1; continue; }
      if (op === 0x68 || op === 0x77 || op === 0x48) { i++; continue; }
      if (op === 0x6b) {
        const m = b[++i];
        if (m !== 73) throw new Error('Código de barras que no es CODE128: ' + m);
        const n = b[++i];
        t.barras.push(ascii(b.slice(i + 1, i + 1 + n)));
        i += n;
        continue;
      }
      if (op === 0x28 && b[i + 1] === 0x6b) {
        const pL = b[i + 2], pH = b[i + 3];
        const len = pL + pH * 256;
        const cuerpo = b.slice(i + 4, i + 4 + len);
        if (cuerpo[0] === 49 && cuerpo[1] === 80) t.qr.push(ascii(cuerpo.slice(3)));
        i += 3 + len;
        continue;
      }
      if (op === 0x56) { i++; t.cortes++; t.avanceFinal = vacios; continue; }
      throw new Error(`GS 0x${op.toString(16)} desconocido en el byte ${i - 1}`);
    }
    if (c < 0x20) throw new Error(`Byte de control 0x${c.toString(16)} suelto en ${i}`);
    txt += DE_PC850[c] ?? String.fromCharCode(c);
  }
  if (txt) t.renglones.push({ texto: txt, chica, negrita, ancho, alto, centrado });
  return t;
}

/** Cuántos caracteres caben en un renglón con ese estilo, si la letra A da `columnas`: la B da 4/3, el doble ancho la mitad. */
export function cabe(r: Renglon, columnas: number): number {
  const base = r.chica ? Math.floor((columnas * 4) / 3) : columnas;
  return Math.floor(base / r.ancho);
}
