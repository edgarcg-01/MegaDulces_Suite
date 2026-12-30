/**
 * `[CSU.GL.1]` — **La factura global de contado (`U-D-6`): por sucursal y día, qué debe entrar y qué tomó Kepler**
 * (`finance/cortes-sucursales/factura-global`), y `[CSU.GL.4]` pedirle a Kepler la de un día (`…/factura-global/pedidos`).
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md §8i (D1–D7 firmadas el 2026-12-14).
 * Permiso: ver, `FINANCE_CORTES_VER`; pedir, buscar y descartar, `FINANCE_CORTES_TIMBRAR_GLOBAL`. Con el alcance por sucursal
 * de Cortes (CSU.6), y el de escritura para lo segundo.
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
 *  · `[CSU.GL.6.3]` `semana_abierta`: la semana de una sucursal semanal todavía no cierra, y sin global no se timbra hasta que cierre.
 */
export type EstadoDiaFacturaGlobal = 'cuadra' | 'de_mas' | 'de_menos' | 'difiere' | 'por_timbrar' | 'falta_corte' | 'sin_venta' | 'semana_abierta';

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
  /**
   * `[CSU.GL.5]` `true` = su XML ya está en la Suite: se puede ver, imprimir y bajar (`GET …/factura-global/:uuid/xml`). Sale
   * de la misma fila que `uuid`. Falta o `false` = no se ofrece: con `uuid`, la cabecera llegó y el XML no.
   */
  con_xml?: boolean;
}

export interface DiaFacturaGlobalDto {
  sucursal: string;
  /** El día de la venta (el del ticket). `[CSU.GL.6.3]` En una semana, su último día, o ayer si todavía no cierra. */
  fecha: string;
  /**
   * `[CSU.GL.6.3]` Sólo si la sucursal timbra por semana: la semana del renglón, de lunes a domingo cortada al fin de mes. Todo lo
   * demás del renglón es de sus días hasta `fecha`.
   */
  semana?: { desde: string; hasta: string };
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
  /** `[CSU.GL.6.3]` Sólo en una semana: el día de su venta. */
  fecha?: string;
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
  /** `[CSU.GL.6.3]` Sólo en una semana: el día del turno. */
  fecha?: string;
  cerrada: boolean;
  deben: ConteoFacturaGlobalDto;
  esperan: ConteoFacturaGlobalDto;
}

/** `[CSU.GL.6.3]` Lo que aporta un día a su semana. Un día sin venta de contado sale en cero. */
export interface DiaDeLaSemanaFacturaGlobalDto {
  fecha: string;
  cortes: { cerrados: number; total: number };
  vendidos: ConteoFacturaGlobalDto;
  deben: ConteoFacturaGlobalDto;
  esperan: ConteoFacturaGlobalDto;
  fuera: ConteoFacturaGlobalDto;
}

export interface DiaFacturaGlobalDetalleDto {
  nombre: string;
  /** `null` = ese día no hubo venta de contado. `[CSU.GL.6.3]` En una sucursal semanal, la semana del día pedido. */
  dia: DiaFacturaGlobalDto | null;
  cajas: CajaFacturaGlobalDto[];
  tickets: TicketFacturaGlobalDto[];
  /** `[CSU.GL.6.3]` Sólo en una semana: sus días hasta ayer. */
  dias?: DiaDeLaSemanaFacturaGlobalDto[];
}

// ── [CSU.GL.4] Pedirle la global a Kepler ───────────────────────────────────────────────────────────────────────

/**
 * Cómo va un pedido. Sin terminar: `pendiente` (pedido, sin mandar), `escribiendo` (Kepler la está haciendo) y `en_duda` (se
 * mandó y no se sabe si quedó: no se repite, se busca). Terminados: `escrito` (Kepler la tiene), `rechazado` (no quedó nada
 * en Kepler), `descartado` (una persona lo cerró) y `de_baja` (la cancelaron en Kepler).
 */
export type EstadoPedidoFacturaGlobal = 'pendiente' | 'escribiendo' | 'en_duda' | 'escrito' | 'rechazado' | 'descartado' | 'de_baja';

export interface PedidoFacturaGlobalDto {
  id: string;
  sucursal: string;
  /** El día de la venta. */
  fecha: string;
  estado: EstadoPedidoFacturaGlobal;
  tickets: number;
  /** Lo que sumaban los tickets al pedirla, con impuestos. */
  importe: number;
  folio: string | null;
  uuid: string | null;
  /** La póliza de diario que hizo Kepler. */
  poliza: string | null;
  /** Con impuestos, como quedó en Kepler. */
  total: number | null;
  /** Qué pasó, en una línea. */
  nota: string | null;
  pidio: string | null;
  /** ISO: cuándo se pidió, y cuándo cambió de estado por última vez. */
  pedida: string;
  cambio: string;
  /** `[CSU.GL.6.2]` Sólo en el pedido de una semana: su primer día (`fecha` es el último) y `semanal`. Sin ellos, es de un día. */
  desde?: string;
  periodicidad?: 'semanal';
}

/** Una sucursal donde hoy se puede pedir la global desde aquí. En las que no están, se hace en Kepler. */
export interface SucursalTimbraGlobalDto {
  codigo: string;
  /** Su alcance le deja escribir en esa sucursal (el permiso se revisa aparte). */
  puede: boolean;
  /** Ya se pidieron hoy todas las que admite. */
  tope_lleno: boolean;
}

export interface PedidosFacturaGlobalDto {
  sucursales: SucursalTimbraGlobalDto[];
  /** El día de venta más viejo que hoy se puede timbrar desde aquí. */
  desde: string;
  /** `[CSU.GL.6.3]` La semana más vieja que hoy se puede timbrar desde aquí: la que cerró este día o después. */
  desde_semana?: string;
  /** El último pedido de cada sucursal y día del periodo. */
  pedidos: PedidoFacturaGlobalDto[];
}

/** `tickets` y `total` son los que la persona vio: si el día cambió, no se pide y se dice qué cambió. */
export interface PedirFacturaGlobalBody { sucursal: string; fecha: string; tickets: number; total: number }
export type PedirFacturaGlobalDto = { ok: true; id: string; tickets: number; total: number } | { ok: false; motivo: string };

/** Lo que contestó Kepler de un pedido en duda. `descartable`: no la tiene y ya pasó el tiempo en que podía aparecer. */
export interface BusquedaPedidoFacturaGlobalDto { encontrada: boolean; descartable: boolean; motivo: string }

export interface DescartarPedidoFacturaGlobalBody { motivo: string }
export type DescartarPedidoFacturaGlobalDto = { ok: true } | { ok: false; motivo: string };
