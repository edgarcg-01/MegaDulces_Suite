/**
 * `[PQ.193]` Escaneo con factor (anexo T §10.8, DT17–DT22 validadas por Edgar el 2026-12-13): cuánto
 * suma UNA lectura del vale de traspaso, SIEMPRE en la unidad del renglón del embarque (`kdm2.c11`),
 * que es la de lo esperado (`c9`) y la del descuento al origen (PQ.189).
 *
 * Puro: recibe las fichas del ORIGEN que traen el código (`kdiiPorCodigo`, DT17) y los renglones del
 * embarque, y no lee nada. La resolución del código es la del checado (`peldanoDelCodigo`, `[GP.4]`):
 * coincidencia exacta, sin quitar ceros (`20025` es el paquete y `020025` la pieza).
 *
 * La regla, en este orden (gana el primer caso que aplique):
 *
 * | Lo escaneado | Suma | Por qué |
 * |---|---|---|
 * | La presentación con que se embarcó el renglón (`c55`) | su `c58` | DT18: cuenta el embarque, como la pantalla de Kepler; marca si la ficha dice otra cosa |
 * | La unidad del renglón (`c11`) | 1 | Es la unidad de lo esperado |
 * | Otra presentación de la ficha | su factor, si la base de la ficha es `c11` | El factor de la ficha está en SU base (medido: 206 renglones de 30,060 van en otra) |
 * | Cualquier otro caso | nada: a mano | DT19 |
 *
 * ⚠️ En la ficha, el factor de una presentación que no es la base sólo vale si es > 1: `c81`/`c84` en
 * 0 o 1 es «Kepler no lo capturó» (`ERP_KEPLER.md` §5, regla de oro 5). Medido en la 08: cajas
 * `CJA` con factor 1 sobre `PAQ`. Sumar 1 por una caja así cuadraría mal en silencio. La excepción es
 * la presentación que se llama igual que la base (`LECHITA`: `PZA` con factor 1), que sí vale 1.
 */
import { peldanoDelCodigo, type KdiiFila, type Peldano } from '../shared/kdii-codigo';

/** Un renglón del embarque `U-D-41` (`kdm2`), lo que la regla necesita de él. */
export interface RenglonEmbarcado {
  sku: string;
  /** `kdm2.c11`: la unidad de lo esperado (`c9`) y del descuento al origen. */
  unidad: string | null;
  /** `kdm2.c55`: la presentación con que se embarcó. */
  presentacion: string | null;
  /** `kdm2.c58`: cuántas unidades del renglón trae esa presentación (`c9 = c56 × c58`, 100 % medido). */
  factor: number | null;
}

/** De dónde salió el factor de una lectura que suma (DT22: se guarda con la lectura). */
export type OrigenDelFactor = 'embarque' | 'unidad_del_renglon' | 'ficha';

/** Por qué una lectura no suma y pide la cantidad a mano (DT19). */
export type MotivoAMano =
  /** La presentación no trae factor capturado en la ficha (0, 1 o vacío). */
  | 'sin_factor'
  /** La ficha cuenta en otra base que el renglón: su factor no se puede pasar a la unidad del renglón. */
  | 'otra_base'
  /** Dos renglones del mismo SKU embarcaron esa presentación con factores distintos. */
  | 'embarque_discrepa'
  /** La ficha usa ese nombre de unidad en dos presentaciones con factores distintos. */
  | 'rotulo_repetido'
  /** Los renglones del SKU no comparten unidad (0 casos medidos en 90 días): no hay una sola en qué sumar. */
  | 'renglones_en_otra_unidad';

interface Lectura {
  sku: string;
  peldano: Peldano;
  /** Nombre de la unidad escaneada según la ficha (`PAQ`, `CJA`…). */
  unidad: string | null;
  /** Unidades base DE LA FICHA que trae lo escaneado; `null` si no está capturado. */
  factorFicha: number | null;
}

export type LecturaConFactor =
  | (Lectura & {
      tipo: 'suma';
      /** `kdm2.c11`, la unidad en que suma. */
      unidadDelRenglon: string;
      /** Cuántas unidades del renglón suma UNA lectura. */
      factor: number;
      origen: OrigenDelFactor;
      /** DT18: el embarque y la ficha no dicen lo mismo de esa presentación; el supervisor lo ve. */
      discrepa: boolean;
    })
  | (Lectura & { tipo: 'a_mano'; unidadDelRenglon: string | null; motivo: MotivoAMano })
  /** El producto existe pero no viene en el embarque: es un sobrante (DT13 lo frena aparte), en la base de la ficha. */
  | (Lectura & { tipo: 'fuera_del_embarque'; unidadBase: string | null })
  | { tipo: 'desconocido' }
  /** DT21: el código es de varios productos y el embarque no desempata. No suma; se escanea otra etiqueta. */
  | { tipo: 'ambiguo'; candidatos: string[] };

const limpio = (v: string | null | undefined): string => String(v ?? '').trim().toUpperCase();
const positivo = (v: number | null | undefined): number | null => (v != null && Number(v) > 0 ? Number(v) : null);

/** Unidad y factor de la ficha para un peldaño, con la regla de «no capturado». */
function deLaFicha(f: KdiiFila, p: Peldano): { unidad: string | null; factorFicha: number | null } {
  if (p === 'base') return { unidad: f.u1, factorFicha: 1 };
  const unidad = p === 'dos' ? f.u2 : f.u3;
  const crudo = positivo(p === 'dos' ? f.f2 : f.f3);
  if (crudo != null && crudo > 1) return { unidad, factorFicha: crudo };
  if (crudo === 1 && limpio(unidad) === limpio(f.u1)) return { unidad, factorFicha: 1 };
  return { unidad, factorFicha: null };
}

/** ¿La ficha usa el nombre `u` en dos presentaciones con factores capturados distintos? */
function rotuloRepetido(f: KdiiFila, u: string): boolean {
  const factores = new Set<number>();
  for (const p of ['base', 'dos', 'tres'] as const) {
    const d = deLaFicha(f, p);
    if (limpio(d.unidad) === u && d.factorFicha != null) factores.add(d.factorFicha);
  }
  return factores.size > 1;
}

/** Un renglón del vale (`commercial.receiving_lines`), lo que hace falta para elegir quién recibe. */
export interface RenglonDelVale {
  id: string;
  expected_qty: number | string;
  received_qty: number | string;
}

/**
 * Qué renglón del vale recibe una lectura cuando el SKU viene en varios (medido: 41 casos en 29 embarques, la caja en
 * uno y la pieza en otro): el que más pendiente tiene; si ninguno tiene, el primero. `null` si no hay renglón.
 */
export function renglonQueRecibe(lineas: RenglonDelVale[]): string | null {
  if (!lineas.length) return null;
  let mejor = lineas[0];
  let falta = Number(mejor.expected_qty) - Number(mejor.received_qty);
  for (const l of lineas.slice(1)) {
    const f = Number(l.expected_qty) - Number(l.received_qty);
    if (f > falta) {
      mejor = l;
      falta = f;
    }
  }
  return mejor.id;
}

/**
 * Cuánto suma una lectura del código `codigo`, en la unidad del renglón. `filas` son las fichas del
 * origen que traen ese código; `renglones`, los del embarque que se recibe.
 */
export function factorDeLaLectura(
  codigo: string,
  filas: KdiiFila[],
  renglones: RenglonEmbarcado[],
): LecturaConFactor {
  const skuDe = (s: string): string => String(s ?? '').trim();
  const delEmbarque = new Set(renglones.map((r) => skuDe(r.sku)));

  // DT21: el código resuelve como en el checado; si es de varios, gana el que viene en el embarque.
  const hallados = new Map<string, { f: KdiiFila; p: Peldano }>();
  for (const f of filas) {
    const p = peldanoDelCodigo(f, codigo);
    if (p && !hallados.has(skuDe(f.sku))) hallados.set(skuDe(f.sku), { f, p });
  }
  if (!hallados.size) return { tipo: 'desconocido' };
  let elegidos = [...hallados.values()];
  if (elegidos.length > 1) {
    const enEmbarque = elegidos.filter((h) => delEmbarque.has(skuDe(h.f.sku)));
    if (enEmbarque.length !== 1) {
      const candidatos = (enEmbarque.length ? enEmbarque : elegidos).map((h) => skuDe(h.f.sku)).sort();
      return { tipo: 'ambiguo', candidatos };
    }
    elegidos = enEmbarque;
  }

  const { f, p } = elegidos[0];
  const sku = skuDe(f.sku);
  const { unidad, factorFicha } = deLaFicha(f, p);
  const lectura: Lectura = { sku, peldano: p, unidad, factorFicha };

  const suyos = renglones.filter((r) => skuDe(r.sku) === sku);
  if (!suyos.length) return { ...lectura, tipo: 'fuera_del_embarque', unidadBase: f.u1 };

  const unidades = new Set(suyos.map((r) => limpio(r.unidad)));
  if (unidades.size !== 1 || [...unidades][0] === '') {
    return { ...lectura, tipo: 'a_mano', unidadDelRenglon: null, motivo: 'renglones_en_otra_unidad' };
  }
  const uR = [...unidades][0];
  const u = limpio(unidad);
  const aMano = (motivo: MotivoAMano): LecturaConFactor => ({ ...lectura, tipo: 'a_mano', unidadDelRenglon: uR, motivo });

  if (rotuloRepetido(f, u)) return aMano('rotulo_repetido');

  // 1 · La presentación con que se embarcó: cuenta el embarque (DT18).
  const embarcados = new Set(
    suyos.filter((r) => limpio(r.presentacion) === u && positivo(r.factor) != null).map((r) => Number(r.factor)),
  );
  if (embarcados.size > 1) return aMano('embarque_discrepa');
  if (embarcados.size === 1) {
    const factor = [...embarcados][0];
    const discrepa = !(limpio(f.u1) === uR && factorFicha === factor);
    return { ...lectura, tipo: 'suma', unidadDelRenglon: uR, factor, origen: 'embarque', discrepa };
  }

  // 2 · La unidad del renglón vale 1.
  if (u === uR) return { ...lectura, tipo: 'suma', unidadDelRenglon: uR, factor: 1, origen: 'unidad_del_renglon', discrepa: false };

  // 3 · Otra presentación: el factor de la ficha, sólo si la ficha cuenta en la unidad del renglón.
  if (limpio(f.u1) !== uR) return aMano('otra_base');
  if (factorFicha == null) return aMano('sin_factor');
  return { ...lectura, tipo: 'suma', unidadDelRenglon: uR, factor: factorFicha, origen: 'ficha', discrepa: false };
}
