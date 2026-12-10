/**
 * `[CSU.41]` — **La API de los tickets de contado que ninguna factura cubrió, y de su conversión a factura no fiscal
 * (`UD1201`) que la Suite escribe en Kepler** (`finance/cortes-sucursales/tickets-sin-factura`).
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md (anexo TF), ADR-129.
 *  · Ver (los días, la simulación de un día, las pólizas escritas por mes): `FINANCE_CORTES_VER`, con el alcance por
 *    sucursal de Cortes (CSU.6): una sucursal fuera del alcance es 403.
 *  · Confirmar un día-sucursal, o sólo los tickets marcados (`[CSU.43]`), y validar esa selección antes:
 *    `FINANCE_CORTES_CONVERTIR` (D7: a quién se reparte lo decide Edgar).
 * ⛔ La API no escribe en Kepler: confirmar ENCOLA; la pasada del worker escribe un ticket por transacción, con el
 * interruptor de la sucursal (`kepler_push_switch` tipo `factura_no_fiscal`) y su tope diario.
 *
 * Todos los importes son los del ticket **con impuestos** (IVA e IEPS incluidos: `kdm1.c16`), salvo los asientos de la
 * póliza, que dicen su cuenta (`401-001` es la venta SIN impuestos; `205-001` el IVA; `205-002` el IEPS).
 */

import type { CortesAlcance } from './cortes-sucursales.contract';

/**
 * Qué se puede hacer con un ticket (CSU.35). Sólo `convertible` se encola. `sin_costo` (CSU.35c): se convertiría, pero un
 * producto no tiene costo estándar en la ficha de la sucursal (`kdii.c77`) y la factura llevaría uno inventado.
 */
export type ClaseTicketSinFactura = 'convertible' | 'reciente' | 'ya_facturado' | 'parcial' | 'no_cuadra' | 'sin_renglones' | 'sin_costo'
  | 'no_efectivo' | 'pago_sin_confirmar' | 'sin_corte';

/**
 * El estado de un ticket en la bitácora de la Suite (`finance.ticket_invoice_kepler_writes.status`).
 *  · `pendiente`   confirmado, esperando la pasada (o un reintento de algo pasajero).
 *  · `escribiendo` la pasada lo tomó.
 *  · `escrito`     Kepler tiene la `UD1201` (folio y póliza).
 *  · `rechazado`   no se escribió y no se reintenta solo: el motivo dice por qué; confirmar el día lo vuelve a encolar.
 *  · `en_duda`     el `COMMIT` salió y no se pudo saber si llegó: la siguiente pasada lo pregunta a Kepler.
 *  · `apagado`     la escritura de esa sucursal estaba apagada al intentarlo: se escribe al encenderla.
 */
export type EstadoConversionTicket = 'pendiente' | 'escribiendo' | 'escrito' | 'rechazado' | 'en_duda' | 'apagado';

/** Lo que la Suite ya hizo con un ticket. */
export interface ConversionTicketDto {
  requiere_confirmar_corte?: boolean;
  estado: EstadoConversionTicket;
  /** El folio de la `UD1201` en Kepler (`UD1201-<folio>`). */
  folio: string | null;
  poliza: number | null;
  /** `kdc2AAMM`: la tabla de pólizas del mes del ticket. */
  tabla_poliza: string | null;
  /** Qué pasó, en llano. */
  nota: string | null;
  intentos: number;
  escrito_en: string | null;
  confirmado_por: string | null;
  confirmado_en: string | null;
}

export interface ConteoClaseDto {
  tickets: number;
  /** Con impuestos. Lo que ninguna factura cubre; en `ya_facturado`, el saldo fantasma que Kepler sigue mostrando. */
  importe: number;
}

/** Si la escritura de esa sucursal está encendida, y qué falta si no. Se responde sin intentar escribir. */
export interface ConfiguracionConversionDto {
  encendida: boolean;
  /** Lo que falta (variables, interruptor, la v1). Vacío = encendida. */
  motivos: string[];
  /** `kepler_push_switch.tope_dia`: cuántas facturas escribe la Suite al día en esa sucursal; `null` = sin tope. */
  tope_dia: number | null;
  /** Las que ya escribió hoy (hora de México). */
  escritas_hoy: number;
  /** Las sucursales que la v1 convierte (las ocho tiendas desde el 2026-12-07; fuera queda el CEDIS: anexo TF §5). */
  sucursales_v1: string[];
}

/** Un día de una sucursal: lo que hay por clase y en qué va la conversión. */
export interface DiaSinFacturaDto {
  fecha: string;
  por_clase: Partial<Record<ClaseTicketSinFactura, ConteoClaseDto>>;
  /** Tickets de ese día en la bitácora, por estado. */
  conversion: Partial<Record<EstadoConversionTicket, number>>;
}

/**
 * `GET finance/cortes-sucursales/tickets-sin-factura?sucursal=03` — los días de una sucursal. Sólo lee. `[CSU.42]` Sin
 * `sucursal`, la primera de la v1 si está en el alcance de quien pregunta, y si no la primera de su alcance.
 */
export interface TicketsSinFacturaDto {
  sucursal: string;
  nombre: string;
  /** `[CSU.42]` Las sucursales que puede elegir quien pregunta (el alcance de Cortes, CSU.6). */
  alcance: CortesAlcance;
  /** La fecha (México) contra la que se midió la gracia. */
  hoy: string;
  /**
   * Días que se espera antes de proponer un ticket. `[CSU.45]` Desde el 2026-12-07 es 0: el límite es el corte de caja
   * cerrado, no la global del día; sólo queda aparte un ticket con fecha posterior a `hoy`.
   */
  dias_de_gracia: number;
  configuracion: ConfiguracionConversionDto;
  por_clase: Partial<Record<ClaseTicketSinFactura, ConteoClaseDto>>;
  /** Días con algo que no sea `reciente`, del más viejo al más nuevo. */
  dias: DiaSinFacturaDto[];
}

/** Un asiento de la póliza de diario que se escribiría (o se escribió). */
export interface AsientoPolizaDto {
  cuenta: string;
  /** `C` cargo · `A` abono. */
  cargo_abono: 'C' | 'A';
  importe: number;
}

export interface CorteTicketSinFacturaDto {
  clave: string;
  caja: number;
  apertura: string;
  fecha: string;
  /** Folio UD2301; null para un cierre histórico. */
  folio: string | null;
}

export interface TicketSinFacturaDto {
  corte?: CorteTicketSinFacturaDto | null;
  caja: number;
  folio: string;
  /** Como lo muestra Kepler en «Documentos previos»: `UD1002-0047172`. */
  documento: string;
  fecha: string;
  /** El estado del ticket en Kepler (ODS). */
  estado: 'A' | 'N';
  /** Con impuestos (`kdm1.c16`). */
  total: number;
  iva: number;
  ieps: number;
  saldo: number;
  renglones: number;
  /** Renglones que apunta una factura viva. */
  en_factura: number;
  clase: ClaseTicketSinFactura;
  /** Con impuestos: lo que ninguna factura cubre. */
  importe_sin_factura: number;
  /** `[CSU.35c]` Los productos del ticket sin costo estándar en la ficha de la sucursal (vacío = todos lo tienen). */
  sin_costo: string[];
  /**
   * Lo que se escribiría, sin escribir (sólo `convertible`): la póliza del armador de CSU.38 con los importes del ODS.
   * `motivo` dice por qué el armador no lo escribiría. El folio y el número de póliza se asignan al escribir.
   */
  simulacion: { asientos: AsientoPolizaDto[]; motivo: string | null } | null;
  conversion: ConversionTicketDto | null;
}

/** `GET finance/cortes-sucursales/tickets-sin-factura/dia?sucursal=03&fecha=2026-03-13` — simular un día. Sólo lee. */
export interface DiaTicketsSinFacturaDto {
  sucursal: string;
  nombre: string;
  fecha: string;
  /** `YYYY-MM`: el mes de la póliza (D2: la fecha del ticket). */
  mes_contable: string;
  /** `kdc2AAMM`. */
  tabla_poliza: string;
  /** El mes contable ya pasó: Contabilidad tiene que saber que ahí aparecen pólizas nuevas. */
  mes_pasado: boolean;
  configuracion: ConfiguracionConversionDto;
  /** Lo que confirmar encolaría: los `convertible` que la simulación no rechaza y no están ya en la bitácora. */
  por_encolar: ConteoClaseDto;
  /** La suma por cuenta de las pólizas de los tickets por encolar. */
  poliza_del_dia: AsientoPolizaDto[];
  tickets: TicketSinFacturaDto[];
  /**
   * Tickets del día que están en la bitácora y CSU.35 ya no ve sin factura (Kepler ya los tiene facturados): por la Suite
   * si dicen `escrito`, o por otra vía (p. ej. una persona en Kepler) si no. Sólo lo que guarda la bitácora.
   */
  ya_convertidos: { caja: number; folio: string; documento: string; total: number; conversion: ConversionTicketDto }[];
}

/** `[CSU.43]` Un ticket marcado en la pantalla: su caja y su folio (el día y la sucursal van en el cuerpo). */
export interface TicketElegidoDto {
  caja: number;
  folio: string;
}

/** `POST finance/cortes-sucursales/tickets-sin-factura/confirmar` — el cuerpo que manda la pantalla. */
export interface ConfirmarDiaSinFacturaBody {
  /** Código de dos dígitos (`03`). */
  sucursal: string;
  /** `YYYY-MM-DD`: el día de los tickets. */
  fecha: string;
  /** Los clientes anteriores pueden omitirlos; el servidor pide actualizar la selección. */
  tickets?: TicketElegidoDto[];
  corte?: string;
}

/**
 * `[CSU.43]` Lo que la Suite decide de UN ticket marcado, al validar o al convertir. `listo` = se convertiría ahora;
 * si no, `motivo` dice por qué en llano.
 */
export interface VeredictoTicketDto {
  caja: number;
  folio: string;
  /** `UD10cc-<folio>`. */
  documento: string;
  /** Con impuestos; `null` si el ticket ya no aparece sin factura en ese día. */
  total: number | null;
  listo: boolean;
  /** Listo y antes no se escribió (o quedó en duda): se vuelve a intentar. */
  reintento: boolean;
  motivo: string | null;
}

export type ConfirmarDiaSinFacturaDto =
  | {
      ok: true;
      /** Tickets que entraron a la bitácora (nuevos o rechazados que se vuelven a intentar). */
      encolados: number;
      /** Con impuestos. */
      importe: number;
      /** Los que ya estaban en la bitácora y no se tocaron (en cola, escritos o en duda). */
      ya_estaban: number;
      /** Qué pasa ahora, en llano (p. ej. «la escritura está apagada: se escriben al encenderla»). */
      aviso: string;
      /** `[CSU.43]` Los marcados que NO entraron, cada uno con su motivo (vacío al confirmar el día completo). */
      no_encolados: VeredictoTicketDto[];
    }
  | { ok: false; motivo: string; no_encolados?: VeredictoTicketDto[] };

/** `[CSU.43]` `POST finance/cortes-sucursales/tickets-sin-factura/validar` — los tickets marcados de un día. No escribe. */
export interface ValidarSeleccionSinFacturaBody {
  sucursal: string;
  fecha: string;
  tickets: TicketElegidoDto[];
  corte?: string;
}

/**
 * `[CSU.43]` La validación de una selección: lo mismo que decidiría convertir AHORA (CSU.35 de nuevo, la simulación y la
 * bitácora), sin escribir nada. `ok: false` = algo impide convertir cualquier ticket de ese día (otro año, fuera de la v1).
 */
export type ValidacionSeleccionSinFacturaDto =
  | {
      ok: true;
      sucursal: string;
      fecha: string;
      /** ISO: cuándo se validó. El servidor vuelve a decidir al convertir. */
      validado_en: string;
      /** Los que se convertirían (con impuestos). */
      listos: ConteoClaseDto;
      /** La póliza de los listos, sumada por cuenta. */
      poliza: AsientoPolizaDto[];
      tabla_poliza: string;
      mes_pasado: boolean;
      /** Un veredicto por ticket marcado, sin repetir, en el orden en que llegaron. */
      tickets: VeredictoTicketDto[];
    }
  | { ok: false; motivo: string };

/** Una factura que la Suite escribió en Kepler, para Contabilidad. */
export interface PolizaEscritaDto {
  sucursal: string;
  /** `UD1201-<folio>`. */
  documento: string;
  folio: string;
  /** El ticket del que nace: `UD10cc-<folio>`. */
  ticket: string;
  /** La fecha del ticket = la de la factura y la póliza (D2). */
  fecha: string;
  tabla_poliza: string | null;
  poliza: number | null;
  /** Con impuestos: el cargo a la `115`. */
  total: number;
  escrito_en: string;
  confirmado_por: string | null;
  /** Se escribió en un mes posterior al de la póliza: el mes contable ya estaba cerrado o en revisión. */
  mes_pasado: boolean;
}

/** `GET finance/cortes-sucursales/tickets-sin-factura/polizas?mes=2026-03` — lo escrito por mes contable. Sólo lee. */
export interface PolizasEscritasDto {
  mes: string;
  polizas: PolizaEscritaDto[];
  /** Con impuestos. */
  total: number;
  /** Los meses contables con algo escrito por la Suite, para navegar. */
  meses: { mes: string; polizas: number; total: number; de_mes_pasado: number }[];
}
