/**
 * `[PDV.R1b]` Qué escribe la caja en su libro por cada acto de la pantalla. Funciones puras: reciben lo que la
 * pantalla ya tiene y devuelven el acto; `LibroCajaService.anotar` lo sella y lo guarda.
 *
 * ⛔ Todo acto de la caja de práctica lleva `practica: true`. El traductor a Kepler (R4) no manda a Kepler nada que lo
 * traiga: una venta de práctica nunca es una venta.
 *
 * El dinero va con impuestos (`*_con_impuestos`, MXN), que es como lo cobra la caja; la cantidad, con su unidad.
 */
import { totalDenominaciones } from '@megadulces/contracts';
import type { CausaSensorGaveta, MotivoGaveta } from '@megadulces/contracts/pos/protocolo-caja';
import type { EmbarqueDeRuta, RenglonContado, RenglonRegreso } from '@megadulces/contracts/pos/ruta-directa';
import { importeRenglon, precioRenglon, r2, type LineaCaja } from './caja-motor';
import { formaPorEtiqueta } from './formas-de-pago';
import type { Acto } from './libro-caja';
import type { DatosTerminal } from './terminal-de-pago';
import type { ClienteTicket } from './clientes';
import { limiteEnElActo, type LimiteDelTurno } from './limite-gaveta';

export const MONEDA = 'MXN';

/**
 * Un pago del ticket. `forma` es la etiqueta de pantalla (`FORMAS_DE_PAGO`); al libro va su código y su clave del SAT.
 * `origen`: «manual» si la cajera tecleó la referencia, «terminal» si la contestó la terminal conectada (`terminal`).
 */
export interface PagoActo {
  forma: string;
  recibido: number;
  aplicado: number;
  cambio: number;
  referencia?: string | null;
  origen?: 'manual' | 'terminal';
  terminal?: DatosTerminal | null;
}

function renglon(l: LineaCaja) {
  return {
    codigo: l.codigo,
    nombre: l.nombre,
    unidad: l.unidad,
    cantidad: l.cantidad,
    precio_con_impuestos: r2(precioRenglon(l).precio),
    importe_con_impuestos: r2(importeRenglon(l)),
    iva_pct: l.ivaPct,
    ieps_pct: l.iepsPct,
    quitado: l.quitado ? { motivo: l.quitado.motivo, quien: l.quitado.quien } : null,
    // [PDV.AUT] AUT.1 R2: de qué copia salió el precio. Campo por campo y con null explícito (el libro no admite undefined).
    precio_de: l.precioDe ? { fuente: l.precioDe.fuente, copia_al: l.precioDe.copia_al ?? null } : null,
  };
}

/**
 * Piezas por denominación, con la llave del catálogo (`DENOMINACIONES_MXN`): `{ '500': 3, '20m': 4, '0.5': 2 }`.
 * Es la misma forma que `reconciliation.blind_counts.denominations` del Arqueo, así que los dos se leen igual. Con la
 * llave, la moneda de $20 (`'20m'`) no se confunde con el billete de $20 (`'20'`), que valen lo mismo.
 */
export type Piezas = Record<string, number>;

/**
 * El importe sale de las piezas, con el catálogo y en un solo lugar. Sólo viajan las denominaciones con piezas. Una
 * llave que el catálogo no conoce, o piezas que no son un entero, frenan el acto: no se suman en silencio.
 */
function desglose(piezas: Piezas): { importe: number; denominations: Piezas } {
  const { total, desconocidas } = totalDenominaciones(piezas);
  if (desconocidas.length) throw new Error('Denominación desconocida: ' + desconocidas.join(', '));
  const denominations: Piezas = {};
  for (const [k, n] of Object.entries(piezas)) {
    if (!Number.isInteger(n) || n < 0) throw new Error('Piezas inválidas en ' + k + ': ' + n);
    if (n > 0) denominations[k] = n;
  }
  return { importe: total, denominations };
}

/**
 * `[PDV.AUT]` AUT.3 (DL4): `limite` es el límite de gaveta que rige al abrir; viaja en el turno (null = no había
 * ninguno fijado). Sin el argumento, el acto no lo menciona (turnos anteriores a AUT.3).
 */
export function actoTurnoAbierto(actor: string, piezas: Piezas, limite?: LimiteDelTurno | null): Acto {
  const d = desglose(piezas);
  return {
    kind: 'turno_abierto', actor,
    payload: {
      practica: true, moneda: MONEDA, fondo: d.importe, denominations: d.denominations,
      ...(limite === undefined ? {} : { limite_gaveta: limiteEnElActo(limite) }),
    },
  };
}

export function actoTurnoCerrado(actor: string, motivo: string): Acto {
  return { kind: 'turno_cerrado', actor, payload: { practica: true, motivo } };
}

/** Un renglón que se quitó o se bajó en uno. `inmediata`: en los 15 s del escaneo, sin supervisor. */
export function actoRenglonQuitado(
  actor: string, ticketId: string, folio: string, l: LineaCaja,
  r: { accion: 'quitar' | 'bajar'; motivo: string; inmediata: boolean },
): Acto {
  return {
    kind: 'renglon_quitado', actor, authorized_by: null,
    payload: {
      practica: true, moneda: MONEDA, ticket_id: ticketId, folio, accion: r.accion, motivo: r.motivo,
      // En la práctica el PIN del supervisor no se valida: no hay a quién atribuirle la autorización.
      autorizacion: r.inmediata ? 'correccion_inmediata' : 'pin_sin_validar',
      renglon: renglon(l),
    },
  };
}

/** `[PDV.CLI]` `cliente`: el cliente registrado del ticket (alta de la Suite, clave de Kepler si ya la tiene, nombre y RFC), o `null` si es venta al público. */
export function actoTicketCerrado(
  actor: string, ticketId: string, folio: string, lineas: LineaCaja[], total: number, pagos: PagoActo[], cliente: ClienteTicket | null = null,
  /** `[PDV.VAL]` R1a: la huella SHA-256 del código del QR de factura (`token-factura.ts`). Nunca el código en claro. */
  facturaTokenSha256: string | null = null,
): Acto {
  return {
    kind: 'ticket_cerrado', actor,
    payload: {
      practica: true, moneda: MONEDA, ticket_id: ticketId, folio,
      ...(facturaTokenSha256 ? { factura_token_sha256: facturaTokenSha256 } : {}),
      cliente: cliente ? { id: cliente.id ?? null, clave: cliente.clave ?? null, nombre: cliente.nombre, rfc: cliente.rfc } : null,
      total_con_impuestos: r2(total),
      renglones: lineas.map(renglon),
      pagos: pagos.map((p) => {
        const f = formaPorEtiqueta(p.forma);
        return {
          forma: f.codigo, forma_sat: f.sat,
          recibido: r2(p.recibido), aplicado: r2(p.aplicado), cambio: r2(p.cambio),
          referencia: p.referencia ?? null,
          origen: p.origen ?? 'manual',
          // Campo por campo y con null explícito: el libro rechaza un `undefined` (la huella no lo admite), y un agente
          // de terminal puede omitir lo que su banco no da.
          terminal: p.terminal ? {
            forma: p.terminal.forma, autorizacion: p.terminal.autorizacion, referencia: p.terminal.referencia ?? null,
            ultimos4: p.terminal.ultimos4 ?? null, terminal: p.terminal.terminal, afiliacion: p.terminal.afiliacion ?? null,
            importe: r2(p.terminal.importe),
          } : null,
        };
      }),
    },
  };
}

export function actoTicketCancelado(actor: string, ticketId: string, folio: string, lineas: LineaCaja[], total: number, motivo: string): Acto {
  return {
    kind: 'ticket_cancelado', actor, authorized_by: null,
    payload: {
      practica: true, moneda: MONEDA, ticket_id: ticketId, folio, motivo, autorizacion: 'pin_sin_validar',
      total_con_impuestos: r2(total), renglones: lineas.map(renglon),
    },
  };
}

/**
 * `[PDV.VAL]` V1 — Una apertura de la gaveta que vio el sensor, con su motivo. `sin_orden` es la excepción: la gaveta se
 * abrió sin que la caja la mandara abrir. La anota la caja con la cajera que tiene la sesión.
 */
/**
 * La gaveta abierta. Sin `orden`, la vio el sensor. `[PDV.SEG]` S2: con `orden: true` la anota la caja ANTES de abrirla para
 * un retiro o un corte; si el retiro o el corte no llegan (F8 o F7 y Esc, o recargar a medio conteo), la encargada lo ve.
 */
export function actoGavetaAbierta(actor: string, motivo: MotivoGaveta, orden = false): Acto {
  return { kind: 'gaveta_abierta', actor, payload: { practica: true, motivo, ...(orden ? { orden: true } : {}) } };
}

/**
 * `[PDV.SEG]` G3 — El sensor de la gaveta dejó de avisar (`caido`, con su causa) o volvió (`restablecido`). Con el sensor
 * caído, abrir la gaveta con la llave no deja rastro: por eso va al libro y lo ve la encargada en las excepciones.
 */
export function actoSensorGaveta(actor: string, estado: 'caido' | 'restablecido', causa: CausaSensorGaveta | null = null): Acto {
  return { kind: 'gaveta_sensor', actor, payload: { practica: true, estado, ...(estado === 'caido' && causa ? { causa } : {}) } };
}

/**
 * `[PDV.AUT]` AUT.2 — El corte del turno: conteo ciego de la gaveta, pieza por pieza (DT2). Cierra el turno por sí solo.
 *
 * `esperado` = fondo + efectivo cobrado − retiros, calculado con el libro (`esperadoEnGaveta`). `diferencia` =
 * contado − esperado: **negativa, faltó dinero**; positiva, sobró. La cajera no la ve: la ve su encargada.
 * `cajera` es quien abrió el turno (DT3: un turno, una cajera); `actor`, quien contó.
 */
export function actoCorte(actor: string, piezas: Piezas, turno: { seq: number; cajera: string; esperado: number }): Acto {
  const d = desglose(piezas);
  return {
    kind: 'corte', actor,
    payload: {
      practica: true, moneda: MONEDA, turno_seq: turno.seq, cajera: turno.cajera,
      contado: d.importe, esperado: r2(turno.esperado), diferencia: r2(d.importe - turno.esperado), denominations: d.denominations,
    },
  };
}

export function actoRetiro(actor: string, folio: string, piezas: Piezas): Acto {
  const d = desglose(piezas);
  return {
    kind: 'retiro', actor, authorized_by: null,
    payload: { practica: true, moneda: MONEDA, folio, monto: d.importe, denominations: d.denominations, autorizacion: 'pin_sin_validar' },
  };
}

/** `[RD.CAJA.6]` Lo que subió al camión, renglón por renglón, contra su embarque de Kepler. El camión sale con lo contado. */
export function actoCargaRecibida(actor: string, ruta: string, e: Pick<EmbarqueDeRuta, 'serie' | 'folio' | 'fecha'>, renglones: readonly RenglonContado[]): Acto {
  return {
    kind: 'carga_recibida', actor,
    payload: {
      practica: true, canal: 'ruta', ruta, serie: e.serie, folio: e.folio, fecha_embarque: e.fecha,
      renglones: renglones.map((r) => ({ sku: r.sku, producto: r.producto, unidad: r.unidad, embarque: r.cantidad, subio: r.subio })),
    },
  };
}

/** `[RD.CAJA.6]` La mercancía que bajó del camión al regresar, con su motivo. */
export function actoMercanciaRegresada(actor: string, ruta: string, renglones: readonly RenglonRegreso[]): Acto {
  return {
    kind: 'mercancia_regresada', actor,
    payload: { practica: true, canal: 'ruta', ruta, renglones: renglones.map((r) => ({ sku: r.sku, producto: r.producto, unidad: r.unidad, cantidad: r.cantidad, motivo: r.motivo })) },
  };
}
