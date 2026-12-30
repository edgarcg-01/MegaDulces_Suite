/**
 * `[LE.2.4]` — La identidad de un hecho externo y su huella (Fase LE, reglas B3 y B42).
 *
 * Un hecho de fuera (un movimiento de la máquina, un cobro de Kepler) entra al libro UNA vez por
 * versión: `event_ref` dice CUÁL es y `event_hash` dice QUÉ decía cuando se asentó. Si la fuente
 * lo reescribe, la huella cambia, la base rechaza el asiento (`cashbook_evento_cambio`) y el
 * cambio se registra como reversa + versión nueva. Nunca se edita.
 *
 * La huella es `sha256` de un JSON con llaves ORDENADAS: el mismo contenido da la misma huella sin
 * importar el orden en que la fuente mande las columnas.
 */
import { createHash } from 'node:crypto';
import type { PiezasTexto } from '@megadulces/contracts';
import { efectoDeTipo } from '../caos/caos-saldo';

type Plano = string | number | boolean | null | Plano[] | { [k: string]: Plano };

function canonico(valor: Plano): string {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(',')}]`;
  if (valor !== null && typeof valor === 'object') {
    return `{${Object.keys(valor).sort().map((k) => `${JSON.stringify(k)}:${canonico(valor[k])}`).join(',')}}`;
  }
  return JSON.stringify(valor);
}

export const huella = (valor: Plano): string => createHash('sha256').update(canonico(valor), 'utf8').digest('hex');

/** Un renglón de `analytics.caos_cash_denominations` (lo que trae el feed de la máquina). */
export interface PiezaCaos {
  denom: string | number;
  pieza_tipo: string;
  quantity: string | number;
}

/** Un renglón de `analytics.caos_cash_movements` con su desglose. */
export interface MovimientoCaos {
  device: string;
  external_id: string | number;
  type_id: number;
  type_label: string;
  occurred_at: string | Date;
  total: string | number;
  ref: string | null;
  user_external: string | null;
  piezas: readonly PiezaCaos[];
}

export class HechoInvalido extends Error {
  constructor(readonly codigo: string, mensaje: string) {
    super(mensaje);
    this.name = 'HechoInvalido';
  }
}

/**
 * La llave del catálogo para una pieza de la máquina. Medido en prod el 2026-10-27: la máquina sólo
 * maneja billetes (`pieza_tipo = 'B'`) de $20 a $500. La moneda de $20 lleva `m` (catálogo SM.39).
 * Un tipo de pieza desconocido REVIENTA: es dinero que no se sabría contar.
 */
export function llaveDePiezaCaos(denom: string | number, piezaTipo: string): string {
  const valor = Math.abs(Number(denom));
  if (!Number.isFinite(valor) || valor <= 0) throw new HechoInvalido('pieza_caos_invalida', `denominación «${denom}»`);
  const texto = Number.isInteger(valor) ? String(valor) : String(valor).replace(/0+$/, '');
  if (piezaTipo === 'B') return texto;
  if (piezaTipo === 'M') return valor === 20 ? '20m' : texto;
  throw new HechoInvalido('pieza_caos_invalida', `tipo de pieza «${piezaTipo}» (se esperaba B o M)`);
}

/**
 * Las piezas que ENTRAN a la máquina en un movimiento, con signo, o `null` si el tipo no mueve
 * efectivo comprobable. El signo sale de `efectoDeTipo` (`caos-saldo.ts`, medido): depósito y
 * dotar entran, dispensar y vaciar salen.
 *
 * «Cambio»: `caos-saldo.ts` lo deja «indeterminado» (dirección no probada en CGA-A.33). `[LE.3.4]`
 * la PROBÓ el 2026-10-27 reproduciendo la historia con las reglas de este libro: aplicando el signo
 * de cada denominación (lo que entra a la máquina viene positivo, lo que sale negativo) desaparecen
 * los 17 eventos con billetes de $500 en negativo que deja omitirlo, y es la única dirección que
 * no los empeora. El libro la usa; el mapa de `caos-saldo.ts` (otra fase) no se toca aquí.
 */
export function piezasQueEntranALaMaquina(m: MovimientoCaos): PiezasTexto | null {
  const efecto = efectoDeTipo(m.type_id);
  const esCambio = m.type_id === 7;
  if (efecto.signo === 0 && !esCambio) return null;
  const signoDelTipo = esCambio ? 1n : BigInt(efecto.signo);
  const acumulado = new Map<string, bigint>();
  for (const p of m.piezas) {
    const signoDeLaDenominacion = Number(p.denom) < 0 ? -1n : 1n;
    const n = BigInt(String(p.quantity)) * signoDelTipo * signoDeLaDenominacion;
    const k = llaveDePiezaCaos(p.denom, p.pieza_tipo);
    acumulado.set(k, (acumulado.get(k) ?? 0n) + n);
  }
  const fuera: PiezasTexto = {};
  for (const [k, n] of [...acumulado].sort(([a], [b]) => a.localeCompare(b))) if (n !== 0n) fuera[k] = n.toString();
  return fuera;
}

/** `event_ref` + `event_hash` de un movimiento de la máquina. */
export function identidadDeCaos(m: MovimientoCaos): { event_ref: string; event_hash: string } {
  return {
    event_ref: `caos:${m.device}:${String(m.external_id)}`,
    event_hash: huella({
      type_id: m.type_id,
      total: String(m.total),
      occurred_at: new Date(m.occurred_at).toISOString(),
      ref: m.ref,
      user_external: m.user_external,
      // Las piezas CRUDAS, ordenadas: la huella no depende de cómo se interprete la dirección.
      piezas: [...m.piezas].map((p) => `${String(p.pieza_tipo)}|${Number(p.denom)}|${String(p.quantity)}`).sort(),
    }),
  };
}

/** `event_ref` + `event_hash` de un cobro de Kepler (su `origen_ref`, el mismo que usa el libro viejo). */
/**
 * `[CAH.1.2]` **La identidad del descuento semanal de caja de ahorro.**
 *
 * El `event_ref` es *(persona, semana, concepto)* — NO el recibo. Medido en prod el 2026-12-11:
 * el ODS trae el mismo recibo cargado dos veces bajo `guiddocument` distintos (471 grupos en
 * nueve años), así que una llave por documento le cobraría doble a la gente. La semana es el
 * **sábado** de la semana de calendario, porque los periodos del ODS se solapan.
 *
 * ⛔ El `event_hash` NO es decorativo. Sin él, `cashbook._post` compara `NULL` con `NULL`,
 * concluye «es el mismo hecho» y **devuelve el asiento viejo en silencio**: un importe corregido
 * se perdería sin un solo error. Con él, el libro responde `cashbook_evento_cambio` y obliga a
 * reversar y versionar, que es lo que la ley 3 pide.
 *
 * Los documentos NO entran en la huella: que el ODS recargue el mismo recibo bajo otro
 * `guiddocument` no cambia el hecho, y meterlos haría que una recarga pareciera un hecho nuevo.
 */
/**
 * `[CAH.1.1b]` **El envío semanal al fondo.** La llave es la semana: un envío por semana, y
 * repetirlo no duplica. El importe entra en la huella para que un envío por otro monto no se
 * confunda con el mismo (se detiene en vez de pisarse).
 */
export function identidadDeEnvioAlFondo(c: { semana: string; centavos: string; movimiento?: string; reembolso?: string }): { event_ref: string; event_hash: string } {
  // `[CAH.1.4f]` Lo descontado de la deuda del fondo entra en la huella sólo si hay: la semana sin
  // descuento conserva la huella de antes, y la misma semana con OTRO descuento es otro hecho.
  if (c.reembolso) {
    return {
      event_ref: `cah:envio:${c.semana}`,
      event_hash: huella({ semana: c.semana, centavos: c.centavos, ...(c.movimiento ? { movimiento: c.movimiento } : {}), reembolso: c.reembolso }),
    };
  }
  return {
    event_ref: `cah:envio:${c.semana}`,
    // `[CAH.1.1b]` R1 · El movimiento del banco entra en la huella: la misma semana unida a OTRA
    // salida del banco es otro hecho, y el libro la detiene (`cashbook_evento_cambio`) en vez de
    // devolver el asiento viejo. Sin movimiento, la huella es la de antes.
    event_hash: huella(c.movimiento
      ? { semana: c.semana, centavos: c.centavos, movimiento: c.movimiento }
      : { semana: c.semana, centavos: c.centavos }),
  };
}

/**
 * `[CAH.1.1c]` **La entrega del ahorro.** La llave es la persona y el día: una persona se da de
 * baja una vez. Si la entrega se repite el mismo día por otro importe, la huella cambia y el
 * libro la detiene.
 */
export function identidadDeEntregaDeAhorro(c: { empleado: string; fecha: string; centavos: string }): { event_ref: string; event_hash: string } {
  return {
    event_ref: `cah:entrega:${c.empleado}:${c.fecha}`,
    event_hash: huella({ empleado: c.empleado, fecha: c.fecha, centavos: c.centavos }),
  };
}
/**
 * `[CAH.1.4c]` **La entrega de un préstamo.** La llave es el folio: un préstamo se entrega una vez.
 * La cuenta y el importe entran en la huella: el mismo folio con otra cuenta u otro importe es otro
 * hecho, y el libro lo detiene (`cashbook_evento_cambio`) en vez de devolver el asiento viejo.
 */
/**
 * `[CAH.1.4e]` **Lo que entra o sale de la caja de efectivo de la caja de ahorro por el banco.** La
 * llave la da quien opera (un uuid por acto): dos cheques iguales el mismo día son dos hechos, y el
 * doble clic del mismo acto devuelve el asiento que ya estaba.
 */
export function identidadDeEfectivoDeCajaAhorro(c: { acto: 'fondeo' | 'devolucion'; clave: string; cuentaBanco: string; referencia: string; piezas: Record<string, string> }): { event_ref: string; event_hash: string } {
  const piezas = Object.fromEntries(Object.entries(c.piezas).sort(([a], [b]) => a.localeCompare(b)));
  return {
    event_ref: `cah:${c.acto}:${c.clave}`,
    event_hash: huella({ cuentaBanco: c.cuentaBanco, referencia: c.referencia, piezas: JSON.stringify(piezas) }),
  };
}
export function identidadDePrestamoDeCajaAhorro(c: { folio: string; cuentaBanco: string; centavos: string }): { event_ref: string; event_hash: string } {
  return {
    event_ref: `cah:prestamo:${c.folio}`,
    event_hash: huella({ folio: c.folio, cuentaBanco: c.cuentaBanco, centavos: c.centavos }),
  };
}
/** `[CAH.1.1c]` Una baja se liquida una sola vez: la llave es su folio. */
export function identidadDeRetiroDeCajaAhorro(c: { folio: string; cuentaBanco: string; compensado: string; entregado: string }): { event_ref: string; event_hash: string } {
  return {
    event_ref: `cah:retiro:${c.folio}`,
    event_hash: huella({ folio: c.folio, cuentaBanco: c.cuentaBanco, compensado: c.compensado, entregado: c.entregado }),
  };
}
/** `[CAH.1.5]` El reparto del cierre se asienta una sola vez por ciclo: la llave es el folio del cierre. */
export function identidadDeCierreDeCajaAhorro(c: { folio: string; partes: string }): { event_ref: string; event_hash: string } {
  return { event_ref: `cah:cierre:${c.folio}`, event_hash: huella({ folio: c.folio, partes: c.partes }) };
}
/** `[CAH.1.5]` El fondo regresa a la empresa una sola vez por cierre. */
export function identidadDeRegresoDelFondo(c: { folio: string; cuentaBanco: string; centavos: string; deuda: string }): { event_ref: string; event_hash: string } {
  return { event_ref: `cah:regreso:${c.folio}`, event_hash: huella(c) };
}
/** `[CAH.1.5]` A cada socio se le entrega su cierre una sola vez: folio del cierre y número de empleado. */
export function identidadDeEntregaDelCierre(c: { folio: string; empleado: string; cuentaBanco: string; compensado: string; entregado: string }): { event_ref: string; event_hash: string } {
  return { event_ref: `cah:cierre:${c.folio}:${c.empleado}`, event_hash: huella(c) };
}
export function identidadDeSemanaDeAhorro(c: { empleado: string; semana: string; concepto: string; centavos: string }): { event_ref: string; event_hash: string } {
  return {
    event_ref: `cah:${c.empleado}:${c.semana}:${c.concepto}`,
    event_hash: huella({ empleado: c.empleado, semana: c.semana, concepto: c.concepto, centavos: c.centavos }),
  };
}

export function identidadDeCobroKepler(c: { origen_ref: string; monto: string; fecha: string; ruta: string }): { event_ref: string; event_hash: string } {
  return { event_ref: `kepler:${c.origen_ref}`, event_hash: huella({ monto: c.monto, fecha: c.fecha, ruta: c.ruta }) };
}
