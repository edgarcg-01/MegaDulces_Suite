/**
 * `[CSU.GL.6.1]` El compresor LZO1X con coincidencias. El juez es el descompresor de minilzo que ya lee lo que manda Kepler
 * (`descomprimirLzo1x`, medido el 2026-12-10 contra 31 conversaciones reales): todo lo que se comprime vuelve igual, byte por byte.
 * Cada forma de datos obliga a una codificación distinta: M2 (cerca y corta), M3 (hasta 16 KB atrás, también larga), M4 (más de
 * 16 KB atrás) y los literales de 1 a 3 que van dentro de la coincidencia anterior.
 */
import { comprimirLzo1x, comprimirLzo1xConCoincidencias, descomprimirLzo1x } from './lzo1x';

/** Un generador con semilla: la misma prueba da siempre los mismos datos. */
function azar(semilla: number): () => number {
  let x = semilla >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x;
  };
}
const aleatorio = (n: number, semilla: number): Uint8Array => {
  const r = azar(semilla);
  return Uint8Array.from({ length: n }, () => r() & 255);
};
const repetido = (bloque: Uint8Array, n: number): Uint8Array => Uint8Array.from({ length: n }, (_, i) => bloque[i % bloque.length]);
/** Como un mensaje de Kepler: cadenas UTF-16 con su largo, nombres que se repiten y valores que cambian. */
const comoKepler = (renglones: number): Uint8Array => {
  const partes: Buffer[] = [];
  const cad = (s: string) => {
    const b = Buffer.alloc(4 + 2 * s.length);
    b.writeUInt32LE(s.length, 0);
    b.write(s, 4, 'utf16le');
    partes.push(b);
  };
  const r = azar(7);
  for (let i = 0; i < renglones; i++) {
    cad('elm');
    cad(`r${i}`);
    cad('');
    for (const c of ['k_parte', 'k_Q', 'k_unidad', 'k_precio', 'k_descr', 'k_folPrv']) {
      cad('elm');
      cad(c);
      cad(c === 'k_descr' ? `PRODUCTO ${r() % 900}` : String(r() % 100_000));
      cad('end');
    }
    cad('end');
  }
  return new Uint8Array(Buffer.concat(partes));
};

const vuelve = (d: Uint8Array): Uint8Array => {
  const z = comprimirLzo1xConCoincidencias(d);
  expect(Buffer.from(descomprimirLzo1x(z, d.length)).equals(Buffer.from(d))).toBe(true);
  return z;
};

describe('[CSU.GL.6.1] LZO1X con coincidencias', () => {
  it('lo vacío y lo muy corto: sólo literales y el fin', () => {
    vuelve(new Uint8Array(0));
    for (let n = 4; n <= 40; n++) vuelve(aleatorio(n, n));
    expect(() => comprimirLzo1xConCoincidencias(new Uint8Array(3))).toThrow(/menos de 4 bytes/);
  });

  it('todos los tamaños hasta 600, al azar y repetidos: vuelven iguales', () => {
    for (let n = 4; n <= 600; n++) {
      vuelve(aleatorio(n, 1000 + n));
      vuelve(repetido(aleatorio(1 + (n % 7), n), n));
    }
  });

  it.each([
    ['M2: un patrón corto que se repite cerca', repetido(aleatorio(5, 1), 50_000)],
    ['M3: un bloque de 3 KB que se repite', repetido(aleatorio(3_000, 2), 60_000)],
    ['M3 largo: ceros', new Uint8Array(100_000)],
    ['M4: un bloque de 20 KB que se repite', repetido(aleatorio(20_000, 3), 90_000)],
    ['M4 al límite: un bloque de 49,151 bytes', repetido(aleatorio(0xbfff, 4), 150_000)],
    ['fuera de alcance: un bloque de 50 KB, sólo literales', repetido(aleatorio(50_000, 5), 120_000)],
    ['literales de 1 a 3 entre coincidencias', Uint8Array.from({ length: 40_000 }, (_, i) => (i % 11 < 8 ? 65 + (i % 8) : (i * 7919) & 255))],
  ])('%s: vuelve igual', (_n, d) => {
    vuelve(d);
  });

  it('un mensaje como los de Kepler de 2 MB: vuelve igual y viaja en una fracción', () => {
    const d = comoKepler(9_000).subarray(0, 1_999_986);
    const z = vuelve(d);
    expect(z.length).toBeLessThan(d.length / 3);
    // Sin coincidencias pesaría más que el original: lo que se quería evitar.
    expect(comprimirLzo1x(d).length).toBeGreaterThan(2_000_000);
  });

  it('cien mezclas al azar de literales y repeticiones: todas vuelven iguales', () => {
    const r = azar(42);
    for (let k = 0; k < 100; k++) {
      const n = 1_000 + (r() % 30_000);
      const d = new Uint8Array(n);
      for (let i = 0; i < n; ) {
        const largo = 1 + (r() % 300);
        if (i > 0 && r() % 2) {
          const atras = 1 + (r() % Math.min(i, 0xc000));
          for (let j = 0; j < largo && i < n; j++, i++) d[i] = d[i - atras];
        } else for (let j = 0; j < largo && i < n; j++, i++) d[i] = r() & 255;
      }
      vuelve(d);
    }
  });
});
