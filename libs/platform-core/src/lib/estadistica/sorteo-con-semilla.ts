/**
 * `[ICR.13+13.Q3]` Sorteo con semilla registrada: la misma semilla y la misma población dan SIEMPRE la
 * misma muestra, en cualquier máquina y en cualquier orden de entrada.
 *
 * ⭐ Es el mismo generador que ya usaba la compuerta del inventario (FNV-1a de 32 bits sobre el texto de
 * la semilla, y mulberry32), sacado a `libs/` para que el 13+13, el simulador y los scripts de plan B
 * sorteen IGUAL (regla 16, ADR-056). Que dos implementaciones sorteen distinto convierte «la muestra que
 * vio el supervisor» y «la que recalcula el script» en dos muestras.
 *
 * ⛔ No es criptográfico ni pretende serlo: sirve para que nadie elija a mano qué se revisa y para que el
 * sorteo se pueda repetir y auditar, no para resistir a alguien que conoce la semilla.
 */

/** Generador en [0, 1) a partir de un texto. */
export function generadorConSemilla(semilla: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < semilla.length; i++) h = Math.imul(h ^ semilla.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Toma `cuantos` elementos sin reemplazo. La población se ORDENA por su llave antes de barajar, así que el
 * resultado no depende del orden en que llegó (una consulta sin ORDER BY no cambia la muestra).
 * Si hay menos que `cuantos`, devuelve todos (y quien llama lo declara).
 * ⛔ Dos elementos con la misma llave son un error del llamador: se rechaza en vez de sortear a ciegas.
 */
export function sortearConSemilla<T>(poblacion: readonly T[], cuantos: number, semilla: string, llave: (x: T) => string): T[] {
  if (!Number.isInteger(cuantos) || cuantos < 0) throw new Error(`cuantos inválido: ${cuantos}`);
  const ordenada = [...poblacion].sort((a, b) => (llave(a) < llave(b) ? -1 : llave(a) > llave(b) ? 1 : 0));
  for (let i = 1; i < ordenada.length; i++) {
    if (llave(ordenada[i]) === llave(ordenada[i - 1])) throw new Error(`llave repetida en la población: ${llave(ordenada[i])}`);
  }
  const rnd = generadorConSemilla(semilla);
  for (let i = ordenada.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [ordenada[i], ordenada[j]] = [ordenada[j], ordenada[i]];
  }
  return ordenada.slice(0, Math.min(cuantos, ordenada.length));
}
