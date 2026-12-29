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
  | 'no_efectivo' | 'pago_sin_confirmar' | 'sin_corte'
  /**
   * `[CSU.46]` Sólo los tickets de un cliente con nombre (anexo TF §8f), y sólo en lugar de `convertible`:
   * `sin_cliente` el cliente no está una sola vez en el catálogo de clientes de la sucursal (no hay a nombre de quién
   * facturar); `sin_cuenta` el grupo del cliente no dice a qué cuenta de ventas va la póliza.
   */
  | 'sin_cliente' | 'sin_cuenta';

/**
 * `[CSU.46]` El cliente de un ticket con nombre (anexo TF §8f). Un ticket de CONTADO no lo trae: la factura se hace a
 * CONTADO, como siempre.
 */
export interface ClienteDelTicketDto {
  /** La clave del cliente en Kepler. */
  clave: string;
  /** El de la ficha del cliente (el que lleva la factura); sin ficha, el que trae el ticket. `null` si ninguno. */
  nombre: string | null;
  rfc: string | null;
  /** La cuenta de ventas de su grupo (`401-004`); `null` = la del catálogo de la factura (cliente sin grupo) o no se sabe. */
  cuenta_ventas: string | null;
  /** Qué impide facturarle y qué se corrige en Kepler, en llano (qué cliente, qué grupo). Sin él, nada lo impide. */
  causa?: string;
}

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

/**
 * `[CSU.47]` Lo que dice Kepler (su réplica, el ODS) de una `UD1201` que la Suite escribió (anexo TF §8j). La bitácora no
 * cambia: `escrito` dice lo que hizo la Suite, y esto dice si la factura sigue viva. Se busca por la llave completa de la
 * factura (sucursal, `U-D-12`, serie 1 y su folio) y se verifica que apunte a su ticket.
 *  · `viva`      está en Kepler y no está cancelada.
 *  · `de_baja`   Kepler la dio de baja (`c43` = `C`): no cuenta como escrita, ni su póliza en el total del mes.
 *  · `sin_ver`   todavía no aparece en la réplica (va atrás de Kepler): cuenta como escrita, y se dice.
 *  · `liga_rota` el folio es de una `UD1201` que no apunta a este ticket: no cuenta como escrita, y se revisa en Kepler.
 */
export type EnKeplerUd1201 = 'viva' | 'de_baja' | 'sin_ver' | 'liga_rota';

/**
 * `[CSU.47]` ¿Cuenta como escrita? Sí, salvo que Kepler la dio de baja o que su folio es de otro ticket. Sin el dato (no se
 * preguntó a Kepler), cuenta: es lo que dice la bitácora.
 */
export function cuentaComoEscrita(enKepler: EnKeplerUd1201 | null | undefined): boolean {
  return enKepler !== 'de_baja' && enKepler !== 'liga_rota';
}

/** Lo que la Suite ya hizo con un ticket. */
export interface ConversionTicketDto {
  requiere_confirmar_corte?: boolean;
  estado: EstadoConversionTicket;
  /** `[CSU.47]` Sólo en `escrito`: lo que dice Kepler de su `UD1201`. Ausente = no se preguntó. */
  en_kepler?: EnKeplerUd1201;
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
  /**
   * `[CSU.46]` Sólo en `configuracion_con_nombre`: la sucursal tiene su interruptor de tickets con nombre (encendido o
   * apagado), así que sus tickets con nombre se marcan y se ponen en cola. Sin él, se ven y no se convierten (D3: el
   * canario es la 08).
   */
  habilitada?: boolean;
}

/** Un día de una sucursal: lo que hay por clase y en qué va la conversión. */
export interface DiaSinFacturaDto {
  fecha: string;
  por_clase: Partial<Record<ClaseTicketSinFactura, ConteoClaseDto>>;
  /** Tickets de ese día en la bitácora, por estado. `escrito` cuenta lo que escribió la Suite, viva o no: ver `en_kepler`. */
  conversion: Partial<Record<EstadoConversionTicket, number>>;
  /**
   * `[CSU.47]` Las `escrito` de ese día según Kepler; suman `conversion.escrito`. Las que cuentan como escritas son
   * `escritasQueCuentan(dia)`. Ausente = no se preguntó a Kepler.
   */
  en_kepler?: Partial<Record<EnKeplerUd1201, number>>;
  /** `[CSU.46]` De los que se pueden convertir, los de un cliente con nombre (ya contados en `por_clase.convertible`). */
  con_nombre?: ConteoClaseDto;
  /**
   * `[CSU.47]` De `conversion.rechazado`, los que ya cubre otra factura (la global del día o una hecha en Kepler): no piden
   * nada. Ausente = 0 (una API anterior no lo manda).
   */
  rechazado_cubierto?: number;
}

/** `[CSU.47]` Las escritas de un día que cuentan: sin las que Kepler dio de baja ni las de liga rota. */
export function escritasQueCuentan(d: Pick<DiaSinFacturaDto, 'conversion' | 'en_kepler'>): number {
  return (d.conversion.escrito ?? 0) - (d.en_kepler?.de_baja ?? 0) - (d.en_kepler?.liga_rota ?? 0);
}

/**
 * `[CSU.35b]` **Los días se piden por bloques, del más nuevo al más viejo, y cada uno se pinta al llegar.** La lista completa
 * de la 03 tardaba de 4 a 6 s y el tope de una interfaz es 500 ms (Edgar, 2026-12-29). Los cuatro cubren toda fecha, sin
 * huecos ni días repetidos: lo prueba `tickets-sin-factura.lectura.spec.ts`.
 *  · `hoy`    ayer y hoy (y lo que Kepler fechó después de hoy).
 *  · `semana` de hace 2 a hace 7 días.
 *  · `mes`    de hace 8 a hace 31 días.
 *  · `antes`  de hace más de 31 días.
 */
export type BloqueTickets = 'hoy' | 'semana' | 'mes' | 'antes';
export const BLOQUES_TICKETS: readonly BloqueTickets[] = ['hoy', 'semana', 'mes', 'antes'];

/** El rango de fechas de un bloque contra `hoy` (`YYYY-MM-DD`, México). `null` = sin límite de ese lado. */
export function rangoDelBloque(bloque: BloqueTickets, hoy: string): { desde: string | null; hasta: string | null } {
  const hace = (dias: number): string => {
    const d = new Date(`${hoy}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - dias);
    return d.toISOString().slice(0, 10);
  };
  switch (bloque) {
    case 'hoy': return { desde: hace(1), hasta: null };
    case 'semana': return { desde: hace(7), hasta: hace(2) };
    case 'mes': return { desde: hace(31), hasta: hace(8) };
    default: return { desde: null, hasta: hace(32) };
  }
}

/** El bloque al que pertenece un día: el que se vuelve a leer después de convertir sus tickets. */
export function bloqueDeFecha(fecha: string, hoy: string): BloqueTickets {
  return BLOQUES_TICKETS.find((b) => {
    const r = rangoDelBloque(b, hoy);
    return (!r.desde || fecha >= r.desde) && (!r.hasta || fecha <= r.hasta);
  }) ?? 'antes';
}

/** `[CSU.35b]` Los días de una sucursal en un bloque. Los mismos `por_clase` y `dias` de `TicketsSinFacturaDto`, recortados. */
export interface DiasDeSucursalDto {
  sucursal: string;
  nombre: string;
  por_clase: Partial<Record<ClaseTicketSinFactura, ConteoClaseDto>>;
  dias: DiaSinFacturaDto[];
}

/**
 * `[CSU.35b]` `GET finance/cortes-sucursales/tickets-sin-factura/dias?bloque=semana` — un bloque de días de **todas** las
 * sucursales del alcance, en una sola respuesta. Con él se pinta la lista de sucursales, y pasar de una a otra no vuelve a
 * preguntar. Sólo lee.
 */
export interface DiasDeBloqueDto {
  bloque: BloqueTickets;
  /** La fecha (México) contra la que se cortó el bloque: dos bloques sólo se suman si tienen la misma. */
  hoy: string;
  sucursales: DiasDeSucursalDto[];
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
  /** `[CSU.35b]` El bloque de días que trae (`?bloque=`). Ausente = trae todos los días. */
  bloque?: BloqueTickets;
  /** La fecha (México) contra la que se midió la gracia. */
  hoy: string;
  /**
   * Días que se espera antes de proponer un ticket. `[CSU.45]` Desde el 2026-12-07 es 0: el límite es el corte de caja
   * cerrado, no la global del día; sólo queda aparte un ticket con fecha posterior a `hoy`.
   */
  dias_de_gracia: number;
  configuracion: ConfiguracionConversionDto;
  /** `[CSU.46]` La escritura de los tickets con nombre: su interruptor propio por sucursal (D3). */
  configuracion_con_nombre?: ConfiguracionConversionDto;
  /**
   * CONTADO y, desde `[CSU.46]`, los tickets de un cliente con nombre. `convertible` no cuenta lo que ya está en la
   * conversión (en cola, escribiéndose o escrito sin llegar al ODS): eso va en `dias[].conversion`.
   */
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
  /** `[CSU.46]` El cliente, si el ticket es de un cliente con nombre; sin él, es de CONTADO. */
  cliente?: ClienteDelTicketDto | null;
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
  /** `[CSU.46]` La escritura de los tickets con nombre de la sucursal (D3). */
  configuracion_con_nombre?: ConfiguracionConversionDto;
  /**
   * Lo que confirmar encolaría: los `convertible` que la simulación no rechaza y no están ya en la bitácora (`[CSU.46]`
   * los con nombre, sólo si la sucursal tiene su interruptor).
   */
  por_encolar: ConteoClaseDto;
  /** La suma por cuenta de las pólizas de los tickets por encolar. */
  poliza_del_dia: AsientoPolizaDto[];
  tickets: TicketSinFacturaDto[];
  /**
   * Tickets del día que están en la bitácora y CSU.35 ya no ve sin factura (Kepler ya los tiene facturados): por la Suite
   * si dicen `escrito`, o por otra vía (p. ej. una persona en Kepler) si no. Sólo lo que guarda la bitácora.
   */
  ya_convertidos: {
    caja: number; folio: string; documento: string; total: number; conversion: ConversionTicketDto;
    /** `[CSU.46]` El cliente con que se confirmó; sin él, CONTADO. El nombre, de su ficha en Kepler (`null` si no se halló). */
    cliente?: { clave: string; nombre: string | null } | null;
  }[];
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
  /**
   * `[CSU.47]` Lo que dice Kepler de la factura. Una dada de baja se queda en la lista, marcada, para que Contabilidad la
   * encuentre (anexo TF §8j, D3), y no cuenta en `total` ni en los conteos del mes. Ausente = no se preguntó.
   */
  en_kepler?: EnKeplerUd1201;
}

/**
 * `GET finance/cortes-sucursales/tickets-sin-factura/polizas?mes=2026-03` — lo escrito por mes contable. Sólo lee.
 * `[CSU.47]` `polizas` trae también las que Kepler dio de baja (marcadas); `total` y `meses` cuentan sólo las que
 * `cuentaComoEscrita`.
 */
export interface PolizasEscritasDto {
  mes: string;
  polizas: PolizaEscritaDto[];
  /** Con impuestos, sin las dadas de baja en Kepler. */
  total: number;
  /** `[CSU.47]` Las del mes que no cuentan: dadas de baja en Kepler, o con el folio de otro ticket. */
  fuera?: { de_baja: number; liga_rota: number; total: number };
  /** Los meses contables con algo escrito por la Suite, para navegar. `[CSU.47]` `de_baja`: las que Kepler canceló. */
  meses: { mes: string; polizas: number; total: number; de_mes_pasado: number; de_baja?: number }[];
}
