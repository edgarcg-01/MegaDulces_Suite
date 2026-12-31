/**
 * ⭐ `[ICR.SEG.13]` **La captura del seguimiento, en la unidad base** (C1, sin base de datos).
 *
 * Quien recuenta puede decir «1 caja + 2 paquetes» en una sola captura (pedido de Edgar, 2026-12-18), como en el conteo
 * del 13+13 (`[ICR.Z1.4]`). El servidor convierte cada parte con el factor de la ficha de Kepler de la sucursal (ODS) y
 * guarda la suma en la unidad base; lo tecleado queda en la nota, parte por parte.
 *
 * Dos pasos, porque la forma se revisa antes de abrir la transacción y la unidad necesita la ficha:
 *  · `leerCaptura`: la forma de lo que mandó el teléfono (400 si no se entiende).
 *  · `capturaEnBase`: las partes, convertidas con la ficha (409 si una unidad no tiene equivalencia).
 */

const redondear = (n: number): number => Math.round(n * 1000) / 1000;

/** Una parte de lo contado: cuánto y en qué unidad; `unidad` en `null` = la base de la ficha. */
export interface ParteContada {
  unidad: string | null;
  cantidad: number;
}

/** Más partes que unidades tiene una ficha (pieza, paquete, caja y kilo) no se piden. */
export const MAXIMO_DE_PARTES = 4;

/** La forma de la captura, o por qué no se entiende. */
export function leerCaptura(dto: { quantity?: unknown; unit?: unknown; parts?: unknown } | null | undefined): { partes: ParteContada[] } | { error: string } {
  const parts = dto?.parts;
  if (parts !== undefined && parts !== null) {
    if (!Array.isArray(parts) || !parts.length) return { error: 'parts: una lista con al menos una parte' };
    if (parts.length > MAXIMO_DE_PARTES) return { error: `parts: a lo más ${MAXIMO_DE_PARTES} partes` };
    const partes: ParteContada[] = [];
    for (const p of parts as { unit?: unknown; quantity?: unknown }[]) {
      const unidad = typeof p?.unit === 'string' ? p.unit.trim().toUpperCase() : '';
      const cantidad = Number(p?.quantity);
      if (!unidad) return { error: 'parts: cada parte lleva su unidad' };
      if (p?.quantity === undefined || p?.quantity === null || p?.quantity === '' || !Number.isFinite(cantidad) || cantidad <= 0)
        return { error: 'parts: cada parte lleva una cantidad mayor que cero' };
      if (partes.some((x) => x.unidad === unidad)) return { error: `parts: la unidad ${unidad} viene dos veces` };
      partes.push({ unidad, cantidad });
    }
    return { partes };
  }
  const cantidad = Number(dto?.quantity);
  if (dto?.quantity === undefined || dto?.quantity === null || dto?.quantity === '' || !Number.isFinite(cantidad) || cantidad < 0)
    return { error: 'quantity: un número de 0 en adelante' };
  const unidad = typeof dto?.unit === 'string' && dto.unit.trim() ? dto.unit.trim().toUpperCase() : null;
  return { partes: [{ unidad, cantidad }] };
}

export interface UnidadDeLaFicha {
  unit: string;
  factor: number;
  native?: boolean;
}

export interface CapturaEnBase {
  /** La suma, en la unidad base. */
  cantidad: number;
  /** Con una parte, la unidad en que se contó; con varias, la base (factor 1): la suma ya está convertida. */
  unidad: string;
  factor: number;
  fuente: 'nativa' | 'erp_resuelto';
  /** Lo tecleado, para la nota: «1 CJA + 2 PAQ». */
  tecleado: string;
}

/** Convierte las partes con la ficha de Kepler; una unidad sin equivalencia no se adivina. */
export function capturaEnBase(partes: readonly ParteContada[], base: string, unidades: readonly UnidadDeLaFicha[]): CapturaEnBase | { sinEquivalencia: string } {
  const resueltas: { cantidad: number; unidad: UnidadDeLaFicha }[] = [];
  for (const p of partes) {
    const pedida = p.unidad || base.toUpperCase();
    const u = unidades.find((x) => x.unit.toUpperCase() === pedida);
    if (!u) return { sinEquivalencia: `No sé cuántas ${base} trae una ${pedida}: cuenta en ${unidades.map((x) => x.unit).join(' o ')}.` };
    resueltas.push({ cantidad: p.cantidad, unidad: u });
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
