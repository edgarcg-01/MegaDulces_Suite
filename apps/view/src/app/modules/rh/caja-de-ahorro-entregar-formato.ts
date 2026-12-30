import type {
  BandejaDeEntregaHttp, CuentaDeLaEmpresaHttp, PrestamoEntregadoHttp, PrestamoHttp, TransferenciaDeLiquidacionHttp,
} from '@megadulces/contracts';
import { diaMesHoraMx } from '../../core/utils/mx-date';
import { pesos } from './caja-de-ahorro-formato';
import { fechaLarga } from './caja-de-ahorro-reglas-formato';
import type { MetricStripItem, MetricTone } from '../../shared/components/metric-strip/metric-strip.component';

/**
 * `[CAH.1.4b]` Lo que la pantalla «Entregar préstamos» calcula sin red: por qué no se puede entregar
 * desde aquí, cómo se dice la confirmación en el banco y la tira de cifras. El servidor revisa todo
 * otra vez: aquí se previene el clic inútil, no se decide.
 */

/** El largo mínimo y máximo de la referencia del banco, los mismos que revisa el servidor. */
export const REFERENCIA_MINIMA = 4;
export const REFERENCIA_MAXIMA = 40;

/** La referencia como la guarda el servidor: sin espacios de más y en mayúsculas. */
export function normalizarReferencia(x: string): string {
  return x.trim().replace(/\s+/g, ' ').toUpperCase();
}

/** Qué le falta a la referencia tecleada, o `null` si sirve. */
export function faltaEnLaReferencia(x: string): string | null {
  const r = normalizarReferencia(x);
  if (r.length < REFERENCIA_MINIMA) return 'Escribe la referencia que dio el banco al transferir.';
  if (r.length > REFERENCIA_MAXIMA) return `Tiene ${r.length} caracteres; el banco da hasta ${REFERENCIA_MAXIMA}. Revisa que no se haya pegado otro texto.`;
  return null;
}

/** Por qué no se puede entregar este préstamo, o `null` si se puede. El orden es el del servidor. */
export function porQueNoSeEntrega(p: PrestamoHttp, ahora: Date = new Date()): string | null {
  const vence = p.autorizacionVence ? Date.parse(p.autorizacionVence) : NaN;
  if (isNaN(vence) || ahora.getTime() > vence) return 'La autorización ya venció: se marca vencido y se pide otra vez.';
  if (p.pedidoPorMi) return 'Lo pediste tú: lo entrega otra persona.';
  if (p.autorizadoPorMi) return 'Lo autorizaste tú: lo entrega otra persona.';
  return null;
}

export type TonoDeLaLiga = 'ok' | 'espera' | 'accion' | 'alarma';

/**
 * `[CAH.1.8]` Lo que comparten la entrega de un préstamo y la transferencia de una baja o de un socio en
 * el cierre: una salida de una cuenta de la empresa que se confirma con UN movimiento del estado de cuenta.
 */
export type TransferenciaPorConfirmar = Pick<PrestamoEntregadoHttp,
  'folio' | 'nombre' | 'employeeCode' | 'importeMinor' | 'entregadoEl' | 'entregadoPor' | 'cuentaNombre' | 'referencia'
  | 'liga' | 'ventana' | 'estadoDeCuentaHasta' | 'movimiento' | 'ligadoPor' | 'candidatos'>;

/** Qué se confirma, dicho como lo dice la fila: «préstamo», «baja» o «cierre». */
export type QueSeConfirma = 'préstamo' | 'baja' | 'cierre';

/** Una fila de «Sin confirmar» o «Confirmadas»: el préstamo o la liquidación, con lo que la tabla ordena ya calculado. */
export interface FilaDeTransferencia {
  /** Única en la tabla: el folio del préstamo o la clave de la liquidación. */
  readonly id: string;
  /** Un id del DOM sin caracteres raros (la clave de un cierre lleva «:» y «|»). */
  readonly domId: string;
  readonly que: QueSeConfirma;
  readonly e: TransferenciaPorConfirmar;
  readonly nombre: string;
  readonly importe: number;
  readonly entregadoEl: string;
  readonly liga: { texto: string; tono: TonoDeLaLiga };
  /** A qué ruta va «Es éste». */
  readonly confirmar: { readonly tipo: 'prestamo'; readonly folio: string } | { readonly tipo: 'liquidacion'; readonly clave: string };
}

const sinRaros = (x: string): string => x.replace(/[^A-Za-z0-9_-]/g, '-');

export function filaDePrestamo(e: PrestamoEntregadoHttp): FilaDeTransferencia {
  return {
    id: e.folio, domId: sinRaros(e.folio), que: 'préstamo', e, nombre: e.nombre, importe: Number(e.importeMinor),
    entregadoEl: e.entregadoEl, liga: ligaEnPalabras(e), confirmar: { tipo: 'prestamo', folio: e.folio },
  };
}

export function filaDeLiquidacion(t: TransferenciaDeLiquidacionHttp): FilaDeTransferencia {
  return {
    id: t.clave, domId: sinRaros(t.clave), que: t.tipo, e: t, nombre: t.nombre, importe: Number(t.importeMinor),
    entregadoEl: t.entregadoEl, liga: ligaEnPalabras(t), confirmar: { tipo: 'liquidacion', clave: t.clave },
  };
}

/** Las sin confirmar de la bandeja, préstamos y liquidaciones juntos, en el orden en que piden atención. */
export function filasSinConfirmar(b: BandejaDeEntregaHttp | null): FilaDeTransferencia[] {
  if (!b) return [];
  const todas = [...b.sinConfirmar.map(filaDePrestamo), ...(b.liquidacionesSinConfirmar ?? []).map(filaDeLiquidacion)];
  return sinConfirmarEnOrden(todas.map((f) => ({ liga: f.e.liga, entregadoEl: f.entregadoEl, f }))).map((x) => x.f);
}

/** Las confirmadas de los últimos días, préstamos y liquidaciones juntos, la más nueva arriba. */
export function filasConfirmadas(b: BandejaDeEntregaHttp | null): FilaDeTransferencia[] {
  if (!b) return [];
  return [...b.confirmados.map(filaDePrestamo), ...(b.liquidacionesConfirmadas ?? []).map(filaDeLiquidacion)]
    .sort((a, c) => c.entregadoEl.localeCompare(a.entregadoEl));
}

/** La confirmación en el banco de una entrega, en una frase, con su tono. */
export function ligaEnPalabras(e: TransferenciaPorConfirmar): { texto: string; tono: TonoDeLaLiga } {
  switch (e.liga) {
    case 'ligada':
      return { texto: e.movimiento ? `Confirmada con el movimiento del ${fechaLarga(e.movimiento.fecha)}.` : 'Confirmada en el banco.', tono: 'ok' };
    case 'por_ligar': {
      const n = e.candidatos.length;
      return { texto: n === 1 ? 'Ya aparece en el estado de cuenta: confírmala.' : `Hay ${n} movimientos que pueden ser: escoge el que es.`, tono: 'accion' };
    }
    case 'esperando_estado_de_cuenta':
      return {
        texto: e.estadoDeCuentaHasta
          ? `El estado de cuenta llega al ${fechaLarga(e.estadoDeCuentaHasta)}; la transferencia puede aparecer hasta el ${fechaLarga(e.ventana.hasta)}.`
          : `Esa cuenta no tiene estado de cuenta cargado; la transferencia puede aparecer hasta el ${fechaLarga(e.ventana.hasta)}.`,
        tono: 'espera',
      };
    case 'no_aparece':
      return {
        texto: `No aparece: el estado de cuenta ya llega al ${fechaLarga(e.estadoDeCuentaHasta)} y no hay una salida de ${pesos(e.importeMinor)} `
          + `de esa cuenta entre el ${fechaLarga(e.ventana.desde)} y el ${fechaLarga(e.ventana.hasta)}. Revísalo con el banco.`,
        tono: 'alarma',
      };
  }
}

/** Las sin confirmar, en el orden en que piden atención: las que no aparecen, las que se pueden confirmar ya, las que esperan. */
export function sinConfirmarEnOrden<T extends Pick<TransferenciaPorConfirmar, 'liga' | 'entregadoEl'>>(lista: readonly T[]): T[] {
  const peso = { no_aparece: 0, por_ligar: 1, esperando_estado_de_cuenta: 2, ligada: 3 } as const;
  return [...lista].sort((a, b) => peso[a.liga] - peso[b.liga] || a.entregadoEl.localeCompare(b.entregadoEl));
}

/** La tira de arriba: cuánto falta entregar y cuándo vence el primero, cuánto falta confirmar y si algo no aparece. */
export function cifrasDeEntrega(b: BandejaDeEntregaHttp | null): MetricStripItem[] {
  if (!b) return [];
  const primero = b.porEntregar[0];
  // [CAH.1.8] Cuentan también las transferencias de bajas y cierres: es la misma confirmación.
  const sin = [...b.sinConfirmar, ...(b.liquidacionesSinConfirmar ?? [])];
  const noAparecen = sin.filter((e) => e.liga === 'no_aparece').length;
  const porLigar = sin.filter((e) => e.liga === 'por_ligar').length;
  const tonoSin: MetricTone = noAparecen ? 'bad' : porLigar ? 'warn' : 'default';
  return [
    { label: 'Por entregar', value: b.porEntregar.length, format: 'number',
      sub: primero?.autorizacionVence ? `el primero vence el ${diaMesHoraMx(primero.autorizacionVence)}` : 'nada pendiente' },
    { label: 'Sin confirmar en el banco', value: sin.length, format: 'number', tone: tonoSin,
      sub: noAparecen ? `${noAparecen} no ${noAparecen === 1 ? 'aparece' : 'aparecen'} en el estado de cuenta`
        : porLigar ? `${porLigar} ya se ${porLigar === 1 ? 'puede' : 'pueden'} confirmar` : 'esperando el estado de cuenta' },
    { label: 'Vencidos sin entregar', value: b.vencidos.length, format: 'number', tone: b.vencidos.length ? 'warn' : 'default',
      sub: b.vencidos.length ? 'marcarlos libera el fondo' : 'ninguno' },
  ];
}

/** La cuenta que se propone al abrir el diálogo: la última que usó esta persona, si sigue activa. */
export function cuentaPropuesta(cuentas: readonly CuentaDeLaEmpresaHttp[], ultima: string | null): string | null {
  if (cuentas.length === 1) return cuentas[0].id;
  return ultima && cuentas.some((c) => c.id === ultima) ? ultima : null;
}
