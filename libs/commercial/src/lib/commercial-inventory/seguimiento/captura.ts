/**
 * ⭐ `[ICR.SEG.13]` **La captura del seguimiento, en la unidad base** (C1, sin base de datos).
 *
 * Quien recuenta puede decir «1 caja + 2 paquetes» en una sola captura (pedido de Edgar, 2026-12-18), como en el conteo
 * del 13+13 (`[ICR.Z1.4]`). El servidor convierte cada parte con el factor de la ficha de Kepler de la sucursal (ODS) y
 * guarda la suma en la unidad base; lo tecleado queda en la nota, parte por parte.
 *
 * Dos pasos, porque la forma se revisa antes de abrir la transacción y la unidad necesita la ficha:
 *  · `leerCaptura`: la forma de lo que mandó el teléfono (400 si no se entiende).
 *  · `capturaEnBase`: las partes, convertidas con la ficha.
 *
 * ⭐⭐ `[ICR.SEG.32]` (Edgar, 2026-12-31, tercera vez: «siempre debemos agregar que seleccionen las unidades de medida que encuentren»).
 * Una unidad que se ofrece y la ficha no tiene ya no se rechaza: se guarda como se encontró, con lo que la persona dijo que trae, y
 * **la cantidad queda vacía hasta que Prevención confirma la equivalencia**. Es el criterio del 13+13 (`[ICR.RD13]`): ni cero, ni un
 * factor inventado.
 */
import { esLoQueTrae, factorDeLoQueTrae, rotuloDeKepler, UNIDADES_QUE_SE_OFRECEN } from '@megadulces/contracts';

const redondear = (n: number): number => Math.round(n * 1000) / 1000;

/** Una parte de lo contado: cuánto y en qué unidad; `unidad` en `null` = la base de la ficha. */
export interface ParteContada {
  unidad: string | null;
  cantidad: number;
  /** `[ICR.SEG.32]` Lo que la persona dijo que trae («el paquete trae 12»), si la unidad no está en la ficha. Nunca convierte solo. */
  trae?: number;
}

/** Una parte por cada unidad que se ofrece; más no se piden. */
export const MAXIMO_DE_PARTES = UNIDADES_QUE_SE_OFRECEN.length;

/** `holds`: vacío = la persona no sabe. Un cero o un texto no se guardan como si lo hubiera dicho. */
function leerTrae(holds: unknown): { trae?: number } | { error: string } {
  if (holds === undefined || holds === null || holds === '') return {};
  const trae = Number(holds);
  return Number.isFinite(trae) && trae > 0 ? { trae } : { error: 'holds: un número mayor que cero, o nada si no se sabe' };
}

/** La forma de la captura, o por qué no se entiende. */
export function leerCaptura(dto: { quantity?: unknown; unit?: unknown; holds?: unknown; parts?: unknown } | null | undefined): { partes: ParteContada[] } | { error: string } {
  const parts = dto?.parts;
  if (parts !== undefined && parts !== null) {
    if (!Array.isArray(parts) || !parts.length) return { error: 'parts: una lista con al menos una parte' };
    if (parts.length > MAXIMO_DE_PARTES) return { error: `parts: a lo más ${MAXIMO_DE_PARTES} partes` };
    const partes: ParteContada[] = [];
    for (const p of parts as { unit?: unknown; quantity?: unknown; holds?: unknown }[]) {
      const unidad = typeof p?.unit === 'string' ? p.unit.trim().toUpperCase() : '';
      const cantidad = Number(p?.quantity);
      if (!unidad) return { error: 'parts: cada parte lleva su unidad' };
      if (p?.quantity === undefined || p?.quantity === null || p?.quantity === '' || !Number.isFinite(cantidad) || cantidad <= 0)
        return { error: 'parts: cada parte lleva una cantidad mayor que cero' };
      if (partes.some((x) => x.unidad === unidad)) return { error: `parts: la unidad ${unidad} viene dos veces` };
      const t = leerTrae(p.holds);
      if ('error' in t) return { error: `parts: ${t.error}` };
      partes.push({ unidad, cantidad, ...t });
    }
    return { partes };
  }
  const cantidad = Number(dto?.quantity);
  if (dto?.quantity === undefined || dto?.quantity === null || dto?.quantity === '' || !Number.isFinite(cantidad) || cantidad < 0)
    return { error: 'quantity: un número de 0 en adelante' };
  const unidad = typeof dto?.unit === 'string' && dto.unit.trim() ? dto.unit.trim().toUpperCase() : null;
  const t = leerTrae(dto?.holds);
  return 'error' in t ? t : { partes: [{ unidad, cantidad, ...t }] };
}

export interface UnidadDeLaFicha {
  unit: string;
  factor: number;
  native?: boolean;
}

/** De dónde salió el factor. `sin_equivalencia` = todavía no hay: la cantidad está vacía. `prevencion` = lo confirmó Prevención. */
export type FuenteDelFactor = 'nativa' | 'erp_resuelto' | 'sin_equivalencia' | 'prevencion';
export const SIN_EQUIVALENCIA_TODAVIA = 'sin_equivalencia' satisfies FuenteDelFactor;

/** Una parte tal como se guarda (`qty_parts`): lo tecleado, lo que dijo la persona y, cuando se sabe, su factor. */
export interface ParteGuardada {
  unit: string;
  quantity: number;
  /** Cuántas unidades base es una `unit`; `null` = falta que Prevención lo confirme. */
  factor: number | null;
  /** La respuesta a la pregunta («¿Cuántas piezas trae el paquete?»): lo dicho por la persona o, ya confirmado, lo de Prevención. */
  holds: number | null;
  confirmed_by?: string;
  confirmed_at?: string;
}

export interface CapturaEnBase {
  /** La suma, en la unidad base; `null` = falta la equivalencia de una unidad. */
  cantidad: number | null;
  /** Con una parte, la unidad en que se contó; con varias, la base (factor 1): la suma ya está convertida. */
  unidad: string;
  factor: number | null;
  fuente: FuenteDelFactor;
  /** Lo tecleado, para la nota: «1 CJA + 2 PAQ». */
  tecleado: string;
  /** `[ICR.SEG.32]` Sólo si alguna unidad no está en la ficha. */
  partes?: ParteGuardada[];
}

/** Lo que Prevención ya confirmó de un producto: por unidad, cuántas trae. */
export type Confirmadas = ReadonlyMap<string, ParteGuardada>;

export const mensajeSinEquivalencia = (base: string, pedida: string, unidades: readonly UnidadDeLaFicha[]): string =>
  `No sé cuántas ${base} trae una ${pedida}: cuenta en ${unidades.map((x) => x.unit).join(' o ')}.`;

/** La suma en la unidad base; `null` si a una parte le falta su factor. */
export function sumaDeLasPartes(partes: readonly Pick<ParteGuardada, 'quantity' | 'factor'>[]): number | null {
  if (partes.some((p) => p.factor === null)) return null;
  return redondear(partes.reduce((s, p) => s + p.quantity * (p.factor as number), 0));
}

/**
 * Convierte las partes con la ficha de Kepler. Una unidad que se ofrece y no está en la ficha queda **sin convertir** (`cantidad` nula),
 * salvo que Prevención ya haya confirmado cuánto trae en este mismo producto; una que no se ofrece se rechaza.
 */
export function capturaEnBase(partes: readonly ParteContada[], base: string, unidades: readonly UnidadDeLaFicha[], confirmadas?: Confirmadas): CapturaEnBase | { sinEquivalencia: string } {
  const resueltas: { cantidad: number; unidad: UnidadDeLaFicha }[] = [];
  const tal: ParteGuardada[] = [];
  let fuera = false;
  for (const p of partes) {
    const pedida = p.unidad || base.toUpperCase();
    // Cero de lo que sea es cero: «no hay» nunca espera una equivalencia.
    const u = unidades.find((x) => x.unit.toUpperCase() === pedida) ?? (p.cantidad === 0 ? unidades.find((x) => x.unit.toUpperCase() === base.toUpperCase()) : undefined);
    if (u) {
      resueltas.push({ cantidad: p.cantidad, unidad: u });
      tal.push({ unit: u.unit, quantity: p.cantidad, factor: u.factor, holds: null });
      continue;
    }
    if (!UNIDADES_QUE_SE_OFRECEN.includes(pedida)) return { sinEquivalencia: mensajeSinEquivalencia(base, pedida, unidades) };
    fuera = true;
    const c = confirmadas?.get(pedida);
    tal.push(c ? { ...c, quantity: p.cantidad } : { unit: pedida, quantity: p.cantidad, factor: null, holds: esLoQueTrae(base, pedida, p.trae) ? p.trae : null });
  }
  if (fuera) {
    const suma = sumaDeLasPartes(tal);
    return {
      cantidad: suma, unidad: base, factor: suma === null ? null : 1, fuente: suma === null ? SIN_EQUIVALENCIA_TODAVIA : 'prevencion',
      tecleado: tal.map((x) => `${x.quantity} ${x.unit}`).join(' + '), partes: tal,
    };
  }
  const cantidad = redondear(resueltas.reduce((s, r) => s + r.cantidad * r.unidad.factor, 0));
  const tecleado = resueltas.map((r) => `${r.cantidad} ${r.unidad.unit}`).join(' + ');
  const todasNativas = resueltas.every((r) => !!r.unidad.native);
  if (resueltas.length === 1) {
    const r = resueltas[0];
    return { cantidad, unidad: r.unidad.unit, factor: r.unidad.factor, fuente: r.unidad.native ? 'nativa' : 'erp_resuelto', tecleado };
  }
  return { cantidad, unidad: base, factor: 1, fuente: todasNativas ? 'nativa' : 'erp_resuelto', tecleado };
}

/** ¿Es la misma captura? Doble clic o reintento: lo tecleado manda, porque la suma puede faltar o haberla puesto Prevención después. */
export function mismaCaptura(ya: { quantity: number | null; qty_parts: ParteGuardada[] | null }, c: Pick<CapturaEnBase, 'cantidad' | 'partes'>): boolean {
  const firma = (ps: readonly ParteGuardada[]) => ps.map((p) => `${p.unit} ${p.quantity}`).sort().join('+');
  if (ya.qty_parts || c.partes) return !!ya.qty_parts && !!c.partes && firma(ya.qty_parts) === firma(c.partes);
  return ya.quantity === c.cantidad;
}

/**
 * **Prevención dice cuánto trae una unidad** (DS27): sus partes toman ese factor, con quién y cuándo. Lo tecleado no cambia. `null` si la
 * respuesta no sirve. Una parte ya convertida se deja como está.
 */
export function conLaEquivalencia(partes: readonly ParteGuardada[], base: string, unidad: string, trae: number, quien: string, cuando: string): ParteGuardada[] | null {
  const factor = factorDeLoQueTrae(base, unidad, trae);
  if (factor === null) return null;
  const pedida = rotuloDeKepler(unidad);
  return partes.map((p) => (p.factor === null && rotuloDeKepler(p.unit) === pedida ? { ...p, factor, holds: trae, confirmed_by: quien, confirmed_at: cuando } : p));
}

/** Más ubicaciones que éstas para un solo producto son un error de captura, no mercancía. */
export const MAXIMO_DE_UBICACIONES = 20;

/**
 * `[ICR.SEG.31]` Las otras ubicaciones donde se encontró el mismo producto: cada una con su código y lo que hay ahí, que tiene que ser
 * mayor que cero (una ubicación se agrega porque hay algo; «no hay» se dice en la que tocaba).
 */
export function leerOtrasUbicaciones(also: unknown): { lugares: { codigo: string; partes: ParteContada[] }[] } | { error: string } {
  if (also === undefined || also === null) return { lugares: [] };
  if (!Array.isArray(also)) return { error: 'also: una lista de ubicaciones' };
  if (also.length > MAXIMO_DE_UBICACIONES) return { error: `also: a lo más ${MAXIMO_DE_UBICACIONES} ubicaciones` };
  const lugares: { codigo: string; partes: ParteContada[] }[] = [];
  for (const o of also as { bin_code?: unknown; quantity?: unknown; unit?: unknown; parts?: unknown }[]) {
    const codigo = typeof o?.bin_code === 'string' ? o.bin_code.trim() : '';
    if (!codigo) return { error: 'also: cada ubicación lleva su código' };
    const leida = leerCaptura(o);
    if ('error' in leida) return { error: `also (${codigo}): ${leida.error}` };
    if (leida.partes.every((p) => p.cantidad === 0)) return { error: `also (${codigo}): lleva una cantidad mayor que cero` };
    lugares.push({ codigo, partes: leida.partes });
  }
  return { lugares };
}
