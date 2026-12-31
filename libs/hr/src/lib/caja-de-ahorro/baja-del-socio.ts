/**
 * `[CAH.1.1c]` **Lo que se le entrega a un socio que se da de baja** (Edgar, 2026-12-29).
 *
 * - **Sólo lo ahorrado, sin intereses.** Los intereses se reparten en el cierre entre quienes siguen,
 *   como la hoja RETIRO del Excel, que entrega «cantidad ahorrada» y no tiene fórmula de intereses.
 * - **Si debe un préstamo, primero se cobra de su ahorro.** Lo que falte lo descuenta Nóminas del
 *   finiquito, y lo que el finiquito no alcance se le descuenta al aval (Edgar, 2026-12-26).
 * - **Lo que debe es lo pendiente de su calendario** (total − lo cobrado). ⚠️ Si Dirección decide que
 *   una liquidación anticipada bonifica el interés que no corrió (`liquidarAnticipado`), cambia aquí y
 *   sólo aquí; hoy esa regla no existe y no se adivina.
 * - **Se entrega como el préstamo:** transferencia desde la cuenta de la empresa a su cuenta de
 *   nómina, y el fondo le queda debiendo ese importe a la empresa (se descuenta del envío).
 *
 * Todo en centavos (`bigint`), sin impuestos: es ahorro y deuda de una persona, no una venta.
 */
import type { Fecha } from './padron';
import { sabadoDeLaSemana } from './semana-de-ahorro';

/**
 * La última semana de nómina que se le pagó **como socio**: la semana que empieza el sábado S se paga
 * el viernes S + 6, y sólo cuenta si ese día todavía era socio (`asentarSemana` marca como «sin
 * inscribir» lo descontado después de la baja). Es la semana cuyo recibo hay que esperar.
 */
export function ultimaSemanaComoSocio(leftOn: Fecha): Fecha {
  const d = new Date(Date.parse(`${leftOn}T12:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10);
  return sabadoDeLaSemana(d);
}

export interface LiquidacionDeBaja {
  /** Lo que su cuenta de ahorro tiene hoy. */
  ahorroMinor: bigint;
  /** Lo que todavía debe de su préstamo vivo (0 si no tiene). */
  pendienteMinor: bigint;
  /** Lo que se cobra del ahorro para el préstamo. */
  compensadoMinor: bigint;
  /** Lo que se le transfiere. */
  aEntregarMinor: bigint;
  /** Lo que el ahorro no alcanzó a cubrir: finiquito, y después aval. */
  faltaMinor: bigint;
}

export function liquidarBaja(ahorroMinor: bigint, pendienteMinor: bigint): LiquidacionDeBaja {
  if (ahorroMinor < 0n) throw new Error(`La cuenta de ahorro está en negativo (${ahorroMinor}): alguien escribió por fuera del acto, y así no se liquida.`);
  if (pendienteMinor < 0n) throw new Error(`Lo pendiente de un préstamo no puede ser negativo (${pendienteMinor}).`);
  const compensadoMinor = ahorroMinor < pendienteMinor ? ahorroMinor : pendienteMinor;
  return {
    ahorroMinor, pendienteMinor, compensadoMinor,
    aEntregarMinor: ahorroMinor - compensadoMinor,
    faltaMinor: pendienteMinor - compensadoMinor,
  };
}

export type MotivoParaNoLiquidar =
  | 'no_esta_por_entregar'
  | 'nomina_sin_su_ultima_semana'
  | 'semanas_sin_registrar'
  | 'prestamo_por_entregar'
  | 'varios_prestamos_vivos'
  | 'prestamo_con_conflicto';

export interface SituacionDeLaBaja {
  estado: string;
  /** La última semana que se le pagó como socio (`ultimaSemanaComoSocio`). */
  semanaDeLaBaja: Fecha;
  /** Hasta qué sábado llegó la carga de nómina, o `null` si no hay dato. */
  ultimaSemanaConDato: Fecha | null;
  /** Semanas del recibo con ahorro o préstamo que todavía no se registran en el libro. */
  semanasSinRegistrar: readonly Fecha[];
  /** Préstamos de la persona autorizados y todavía sin entregar. */
  prestamosPorEntregar: readonly string[];
  /** Préstamos de la persona entregados y sin saldar. */
  prestamosVivos: readonly string[];
  /** Si el préstamo vivo trae semanas con conflicto en el recibo (su pendiente no es confiable). */
  prestamoConConflicto: boolean;
}

/**
 * Por qué todavía no se puede liquidar, o `null` si ya se puede. Lo que frena es lo que haría
 * entregar un importe que no es: la nómina de su última semana sin llegar, una semana sin registrar
 * (su ahorro de esa semana no estaría en la cuenta), un préstamo autorizado que puede salir después,
 * o un pendiente que no se sabe.
 */
export function motivoParaNoLiquidar(s: SituacionDeLaBaja): { motivo: MotivoParaNoLiquidar; razon: string } | null {
  if (s.estado !== 'por_entregar') {
    return { motivo: 'no_esta_por_entregar', razon: 'Esta baja ya no está por entregar.' };
  }
  if (s.ultimaSemanaConDato === null || s.ultimaSemanaConDato < s.semanaDeLaBaja) {
    return {
      motivo: 'nomina_sin_su_ultima_semana',
      razon: `La nómina de la semana del ${s.semanaDeLaBaja}, la última que se le pagó como socio, todavía no llega: su ahorro de esa semana no está en la cuenta.`,
    };
  }
  if (s.semanasSinRegistrar.length) {
    const lista = [...s.semanasSinRegistrar].sort();
    return {
      motivo: 'semanas_sin_registrar',
      razon: `Registra primero la semana del ${lista.join(', del ')} en Caja de ahorro: lo que el recibo le descontó todavía no está en su cuenta.`,
    };
  }
  if (s.prestamosPorEntregar.length) {
    return {
      motivo: 'prestamo_por_entregar',
      razon: `Tiene el préstamo ${s.prestamosPorEntregar.join(', ')} pedido o autorizado y sin entregar: cancélalo o márcalo vencido antes de liquidar.`,
    };
  }
  if (s.prestamosVivos.length > 1) {
    return {
      motivo: 'varios_prestamos_vivos',
      razon: `Tiene ${s.prestamosVivos.length} préstamos sin saldar (${s.prestamosVivos.join(', ')}): la Suite no sabe a cuál cobrarle primero.`,
    };
  }
  if (s.prestamoConConflicto) {
    return {
      motivo: 'prestamo_con_conflicto',
      razon: `El recibo de su préstamo ${s.prestamosVivos[0]} trae semanas por aclarar con Nóminas: hasta aclararlas no se sabe cuánto debe.`,
    };
  }
  return null;
}
