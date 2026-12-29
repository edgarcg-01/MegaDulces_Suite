/**
 * `[CC.40]` **El cliente de Kepler comprime cada trama con LZO1X.** Medido el 2026-12-10 capturando un alta
 * real de cobro CFDI (08/U-A-7/0000669) entre `Kepler95.exe` y su servidor (TCP 1801): cada trama es
 * `[u32 largo comprimido][u32 largo original][LZO1X]`, y las 31 conversaciones de la captura se
 * descomprimieron al largo exacto que declaraban.
 *
 * - `descomprimir` es el de minilzo (`lzo1x_decompress`), escrito como máquina de estados.
 * - `comprimir` NO busca coincidencias: emite un flujo LZO1X válido sólo de literales más el marcador de
 *   fin. Pesa unos bytes más que el original, y cualquier descompresor LZO1X lo lee igual.
 *
 * Sin red ni base de datos: se prueba en `lzo1x.spec.ts`.
 */

export function descomprimirLzo1x(src: Uint8Array, largoOriginal: number): Uint8Array {
  const out = new Uint8Array(largoOriginal);
  let op = 0;
  let ip = 0;
  let t = 0;
  let m = 0;
  const leer = (): number => {
    if (ip >= src.length) throw new Error('LZO1X: el flujo terminó antes del marcador de fin');
    return src[ip++];
  };
  const literales = (n: number): void => {
    if (ip + n > src.length || op + n > out.length) throw new Error('LZO1X: literales fuera de rango');
    out.set(src.subarray(ip, ip + n), op);
    op += n;
    ip += n;
  };
  const copiar = (desde: number, n: number): void => {
    if (desde < 0 || op + n > out.length) throw new Error('LZO1X: copia fuera de rango');
    for (let i = 0; i < n; i++) out[op++] = out[desde + i];
  };
  const extendido = (base: number): number => {
    let n = 0;
    while (src[ip] === 0) {
      n += 255;
      ip++;
    }
    return n + base + leer();
  };

  type Estado = 'ciclo' | 'primera' | 'coincidencia' | 'hecha' | 'siguiente';
  let estado: Estado;
  if (src[0] > 17) {
    t = leer() - 17;
    if (t < 4) estado = 'siguiente';
    else {
      literales(t);
      estado = 'primera';
    }
  } else estado = 'ciclo';

  for (;;) {
    if (estado === 'ciclo') {
      t = leer();
      if (t >= 16) {
        estado = 'coincidencia';
        continue;
      }
      if (t === 0) t = extendido(15);
      literales(t + 3);
      estado = 'primera';
      continue;
    }
    if (estado === 'primera') {
      t = leer();
      if (t >= 16) {
        estado = 'coincidencia';
        continue;
      }
      m = op - (1 + 0x0800) - (t >> 2) - (leer() << 2);
      copiar(m, 3);
      estado = 'hecha';
      continue;
    }
    if (estado === 'coincidencia') {
      if (t >= 64) {
        m = op - 1 - ((t >> 2) & 7) - (leer() << 3);
        t = (t >> 5) - 1;
        copiar(m, t + 2);
        estado = 'hecha';
        continue;
      }
      if (t >= 32) {
        t &= 31;
        if (t === 0) t = extendido(31);
        const a = leer();
        const b = leer();
        m = op - 1 - ((a >> 2) + (b << 6));
      } else if (t >= 16) {
        m = op - ((t & 8) << 11);
        t &= 7;
        if (t === 0) t = extendido(7);
        const a = leer();
        const b = leer();
        m -= (a >> 2) + (b << 6);
        if (m === op) break;
        m -= 0x4000;
      } else {
        m = op - 1 - (t >> 2) - (leer() << 2);
        copiar(m, 2);
        estado = 'hecha';
        continue;
      }
      copiar(m, t + 2);
      estado = 'hecha';
      continue;
    }
    if (estado === 'hecha') {
      t = src[ip - 2] & 3;
      estado = t === 0 ? 'ciclo' : 'siguiente';
      continue;
    }
    // siguiente
    literales(t);
    t = leer();
    estado = 'coincidencia';
  }
  if (op !== largoOriginal) {
    throw new Error(`LZO1X: salieron ${op} bytes y la trama declaraba ${largoOriginal}`);
  }
  return out;
}

/** Flujo LZO1X sólo de literales (lzo1x_1 `store_run` sin coincidencias) + marcador de fin `11 00 00`. */
export function comprimirLzo1x(datos: Uint8Array): Uint8Array {
  const t = datos.length;
  const cab: number[] = [];
  if (t === 0) {
    // sin literales: sólo el marcador de fin
  } else if (t <= 238) {
    cab.push(17 + t);
  } else {
    let tt = t - 18;
    cab.push(0);
    while (tt > 255) {
      tt -= 255;
      cab.push(0);
    }
    cab.push(tt);
  }
  if (t > 0 && t < 4) {
    // 17 + t con t < 4 no se lee como corrida de literales: el descompresor espera una coincidencia.
    throw new Error('LZO1X: una trama de menos de 4 bytes no se puede escribir sólo con literales');
  }
  const out = new Uint8Array(cab.length + t + 3);
  out.set(cab, 0);
  out.set(datos, cab.length);
  out.set([0x11, 0x00, 0x00], cab.length + t);
  return out;
}

// ── con coincidencias ───────────────────────────────────────────────────────────────────────

const M2_MAX_LEN = 8;
const M2_MAX_OFFSET = 0x0800;
const M3_MAX_OFFSET = 0x4000;
const M4_MAX_OFFSET = 0xbfff;
const M4_MAX_LEN = 9;
const M3_MARKER = 32;
const M4_MARKER = 16;
const D_BITS = 14;

/** Un largo que no cabe en los bits de su marcador: ceros de 255 en 255 y el resto en un byte (1 a 255). */
function largoExtendido(out: Uint8Array, op: number, n: number): number {
  while (n > 255) {
    n -= 255;
    out[op++] = 0;
  }
  out[op++] = n;
  return op;
}

/** Los `t` literales que van antes de una coincidencia o del fin. 1 a 3 van en los dos bits libres de la coincidencia anterior. */
function corridaDeLiterales(datos: Uint8Array, desde: number, t: number, out: Uint8Array, op: number): number {
  if (op === 0 && t <= 238 && t >= 4) out[op++] = 17 + t;
  else if (t <= 3) out[op - 2] |= t;
  else if (t <= 18) out[op++] = t - 3;
  else {
    out[op++] = 0;
    op = largoExtendido(out, op, t - 18);
  }
  out.set(datos.subarray(desde, desde + t), op);
  return op + t;
}

/**
 * `[CSU.GL.6.1]` **LZO1X con coincidencias**, el formato de `lzo1x_1_compress`: M2 (3 a 8 bytes, hasta 2 KB atrás), M3 (hasta 16 KB
 * atrás) y M4 (hasta 48 KB atrás), más el marcador de fin. Lo usan sólo las tramas de un mensaje partido, para que viajen del tamaño
 * de las de la pantalla (unos 180 KB por trama de 2 MB, medido en la `0000316`) y no de 2 MB: con sólo literales, una trama de
 * 1,999,986 bytes viajaría en 2,007,836, y que Kepler acepte una trama comprimida de más de 2 MB nunca se ha medido.
 *
 * Quien lo usa verifica cada trama con `descomprimirLzo1x` antes de mandarla: un error aquí no sale de la Suite.
 */
export function comprimirLzo1xConCoincidencias(datos: Uint8Array): Uint8Array {
  const n = datos.length;
  if (n > 0 && n < 4) throw new Error('LZO1X: una trama de menos de 4 bytes no se puede escribir sólo con literales');
  // El peor caso de LZO1X: todo literales, más su cabecera y el marcador de fin.
  const out = new Uint8Array(n + Math.ceil(n / 16) + 64 + 3);
  let op = 0;
  let ii = 0;
  if (n > M2_MAX_LEN + 5) {
    const fin = n - M2_MAX_LEN - 5;
    const dicc = new Int32Array(1 << D_BITS).fill(-1);
    let ip = 4;
    while (ip < fin) {
      const v = (datos[ip] | (datos[ip + 1] << 8) | (datos[ip + 2] << 16) | (datos[ip + 3] << 24)) >>> 0;
      const h = Math.imul(v, 0x1e35a7bd) >>> (32 - D_BITS);
      const c = dicc[h];
      dicc[h] = ip;
      const off = ip - c;
      if (c < 0 || off > M4_MAX_OFFSET || datos[c] !== datos[ip] || datos[c + 1] !== datos[ip + 1] || datos[c + 2] !== datos[ip + 2]) {
        ip++;
        continue;
      }
      let largo = 3;
      while (ip + largo < n && datos[c + largo] === datos[ip + largo]) largo++;
      if (ip > ii) op = corridaDeLiterales(datos, ii, ip - ii, out, op);
      if (off <= M2_MAX_OFFSET && largo <= M2_MAX_LEN) {
        out[op++] = ((largo - 1) << 5) | (((off - 1) & 7) << 2);
        out[op++] = (off - 1) >> 3;
      } else {
        const m = off <= M3_MAX_OFFSET ? off - 1 : off - 0x4000;
        if (off <= M3_MAX_OFFSET) {
          if (largo <= 33) out[op++] = M3_MARKER | (largo - 2);
          else {
            out[op++] = M3_MARKER;
            op = largoExtendido(out, op, largo - 33);
          }
        } else {
          const alto = (m & 0x4000) >> 11;
          if (largo <= M4_MAX_LEN) out[op++] = M4_MARKER | alto | (largo - 2);
          else {
            out[op++] = M4_MARKER | alto;
            op = largoExtendido(out, op, largo - M4_MAX_LEN);
          }
        }
        out[op++] = (m & 63) << 2;
        out[op++] = (m >> 6) & 0xff;
      }
      ip += largo;
      ii = ip;
    }
  }
  if (n > ii) op = corridaDeLiterales(datos, ii, n - ii, out, op);
  out[op++] = M4_MARKER | 1;
  out[op++] = 0;
  out[op++] = 0;
  return out.slice(0, op);
}
