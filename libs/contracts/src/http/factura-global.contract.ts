/**
 * `[CSU.GL.1]` — **La factura global de contado (`U-D-6`): por sucursal y día, qué debe entrar y qué tomó Kepler**
 * (`finance/cortes-sucursales/factura-global`). Sólo lee: la global se sigue haciendo en Kepler.
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md §8i (D1–D7 firmadas el 2026-12-14).
 * Permiso: `FINANCE_CORTES_VER`, con el alcance por sucursal de Cortes (CSU.6).
 *
 * Todo importe es del ticket **con impuestos** (IVA e IEPS: `kdm1.c16`), o la parte de ese total que le toca.
 */

import type { CortesAlcance } from './cortes-sucursales.contract';

export interface ConteoFacturaGlobalDto { tickets: number; importe: number }

/**
 * Qué falta hacer con el día de una sucursal.
 *  · Con global: `de_mas` (algo quedó facturado dos veces), `de_menos` (algo que debía entrar no entró), `difiere` (la
 *    factura no suma lo que llevan sus tickets de este día), `falta_corte` (quedan tickets de una caja sin cerrar) o
 *    `cuadra`. Si tiene varias, dice la primera; los conteos van siempre en el renglón.
 *  · Sin global: `falta_corte` (una caja no ha cerrado), `por_timbrar` o `sin_venta` (todo su contado ya tiene factura).
 */
export type EstadoDiaFacturaGlobal = 'cuadra' | 'de_mas' | 'de_menos' | 'difiere' | 'por_timbrar' | 'falta_corte' | 'sin_venta';

/**
 * Por qué un ticket de contado NO entra en la global: otra factura viva lo cubre (`facturado`; `devuelto` si esa factura
 * tiene además una devolución, completa o parcial) o su caja no ha cerrado (`sin_corte`: entra cuando cierre).
 */
export type MotivoFueraFacturaGlobal = 'facturado' | 'devuelto' | 'sin_corte';

/** Una global viva de Kepler. `total_cfdi` es el del XML timbrado (el testigo); `null` = el XML no ha llegado a la Suite. */
export interface GlobalKeplerDto {
  folio: string;
  /** La fecha del documento. */
  fecha: string;
  /** `null` sólo si el renglón ligó una global cuya cabecera no se encontró. */
  total: number | null;
  capturada: string | null;
  hora: string | null;
  /** La clave del usuario de Kepler que la capturó. */
  usuario: string | null;
  uuid: string | null;
  total_cfdi: number | null;
}

export interface DiaFacturaGlobalDto {
  sucursal: string;
  /** El día de la venta (el del ticket). */
  fecha: string;
  estado: EstadoDiaFacturaGlobal;
  /** Los turnos de caja con venta de contado ese día y cuántos tienen su corte cerrado en Kepler. */
  cortes: { cerrados: number; total: number };
  /** Todo el contado del día. En dinero, `vendidos = deben + esperan + fuera`; en tickets, menos `partidos`. */
  vendidos: ConteoFacturaGlobalDto;
  deben: ConteoFacturaGlobalDto;
  /** Los de una caja sin su corte cerrado: entran cuando cierre. */
  esperan: ConteoFacturaGlobalDto;
  /** Lo que ya cubre otra factura viva. */
  fuera: ConteoFacturaGlobalDto;
  /** Tickets que cuentan dos veces: una parte la cubre su factura y el resto debe entrar (o espera). */
  partidos: number;
  /** Lo que llevan las globales, de los tickets de este día. */
  tomados: ConteoFacturaGlobalDto;
  /** Facturado dos veces: en la global y en otra factura, o en dos globales. */
  de_mas: ConteoFacturaGlobalDto;
  /** Debía entrar y ninguna global lo tomó. Cero en un día sin global: ahí está por timbrar. */
  de_menos: ConteoFacturaGlobalDto;
  /**
   * Lo que suman las globales (en Kepler o en su CFDI) menos lo que llevan de los tickets de este día. `0` si sólo es el redondeo de impuestos de
   * Kepler; `null` si a una global le falta su total. Otro día en la misma global, un ticket que no es de contado o unos
   * renglones que no han llegado se ven aquí.
   */
  difiere: number | null;
  globales: GlobalKeplerDto[];
}

export interface FacturaGlobalDto {
  alcance: CortesAlcance;
  periodo: { from: string; to: string };
  dias: DiaFacturaGlobalDto[];
}

export interface TicketFacturaGlobalDto {
  caja: number;
  folio: string;
  /** Como lo escribe Kepler: `UD1003-0004512`. */
  documento: string;
  total: number;
  /** `null` = debe entrar. */
  fuera: MotivoFueraFacturaGlobal | null;
  /** Las otras facturas vivas que lo cubren, todo o una parte. */
  facturas: string[];
  devoluciones: string[];
  globales: string[];
  /** La parte del total que cubren esas facturas, y la que llevan las globales. */
  cubierto: number;
  tomado: number;
  de_mas: number;
  de_menos: number;
}

/** Un turno de caja del día y si su corte ya cerró. */
export interface CajaFacturaGlobalDto {
  caja: number;
  apertura: string;
  cerrada: boolean;
  deben: ConteoFacturaGlobalDto;
  esperan: ConteoFacturaGlobalDto;
}

export interface DiaFacturaGlobalDetalleDto {
  nombre: string;
  /** `null` = ese día no hubo venta de contado. */
  dia: DiaFacturaGlobalDto | null;
  cajas: CajaFacturaGlobalDto[];
  tickets: TicketFacturaGlobalDto[];
}
