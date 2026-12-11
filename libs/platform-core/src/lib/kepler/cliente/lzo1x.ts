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
