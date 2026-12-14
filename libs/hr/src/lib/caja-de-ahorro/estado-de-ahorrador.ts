/**
 * `[CAH.1.1]` **El estado de cada ahorrador, derivado del recibo** — funciones PURAS.
 *
 * Este archivo contesta la pregunta que el módulo todavía no sabía contestar: no «qué se
 * descontó esta semana», sino **«qué pasa con esta persona»**. Nadie captura nada: el padrón, la
 * cuota y el estado salen de los mismos renglones del recibo que ya alimentan a
 * `semana-de-ahorro.ts`.
 *
 * ── ⛔⛔ Lo que este archivo NO puede decir, y por qué se declara en vez de dibujarse ──────────
 *
 * **Lo acumulado que calcula es lo DESCONTADO, no lo que la persona tiene.** Medido en prod el
 * 2026-12-12 (sólo lectura, clúster `7688376744939610156`):
 *
 *   · En la nómina existen **dos** conceptos de caja de ahorro, `056` y `057`, y **los dos son
 *     deducción** (`detail_kind` 004). **No hay concepto de devolución**: cuando a alguien se le
 *     entrega su ahorro, eso no pasa por el recibo.
 *   · La contabilidad tampoco lo guarda. La cuenta `2140290000` CAJA DE AHORRO EMPLEADOS lleva
 *     **$15,278,315.95 de abonos contra $15,202,885.05 de cargos** desde 2018: su saldo vivo es
 *     **$75,430.90**. Se descarga cada mes **contra el banco**. El dinero sale de la empresa.
 *
 * Entonces una suma de renglones **crece para siempre** y nunca baja. Por eso el resultado dice
 * `entregadoConocido: false` y nombra al campo `descontado`, nunca `saldo` (ley 12: lo no medido
 * se declara, no se pinta). Quien muestre esto en una pantalla tiene que decirlo con todas sus
 * letras. Cuando `D5` se firme y exista un acto que registre la entrega, este archivo gana un
 * `entregado` y recién ahí la resta es un saldo.
 *
 * ── ⛔ El corte se mide con el DATO, nunca con el reloj ───────────────────────────────────────
 *
 * El estado («sigue ahorrando», «pausado», «inactivo») se calcula contra **la última semana que
 * el repositorio tiene**, no contra `now()`. Si se usara el reloj, el día que la ingesta se
 * atrase el padrón entero aparecería inactivo sin que nadie hubiera dejado de ahorrar — y eso ya
 * pasó: el desglose del recibo estuvo **42 días** sin llegar (`[AUD-DAT.40]`). Un instrumento que
 * confunde «no llegó el dato» con «la gente se fue» es ciego justo cuando más se lo necesita.
 *
 * ── La cuota ─────────────────────────────────────────────────────────────────────────────────
 *
 * No es fija y **nadie la captura**: medido, de 160 personas con descuento en 12 meses, **74
 * cambiaron de cuota** y 3 la cambiaron más de tres veces. Acá «la cuota vigente» es el importe
 * del descuento más reciente, con la fecha desde la que se repite sin interrupción.
 */

import { CONCEPTO_AHORRO, CONCEPTO_PRESTAMO, aCentavos } from './semana-de-ahorro';
import type { RenglonDeRecibo } from './semana-de-ahorro';
import { REPO_NOMINA_VIGENTE } from '../nomina/repo-de-nomina';

/** Hasta 21 días (tres semanas) sin descuento, se considera que la persona sigue ahorrando. */
export const DIAS_PARA_SEGUIR_AHORRANDO = 21;
/** Entre 21 y 90 días, la persona está pausada: dejó de aparecer, pero es reciente. */
export const DIAS_PARA_PAUSADO = 90;

export type EstadoDeAhorrador = 'ahorrando' | 'pausado' | 'inactivo';

export interface EstadoDerivado {
  employeeCode: string;
  estado: EstadoDeAhorrador;
  /** Días entre el último descuento de esta persona y la última semana del repositorio. */
  diasSinDescuento: number;
  /** `YYYY-MM-DD` del primer descuento de ahorro que el repositorio tiene de esta persona. */
  desde: string | null;
  /** `YYYY-MM-DD` del último. */
  hasta: string | null;
  /** Semanas distintas con descuento de ahorro. No es el número de renglones. */
  semanas: number;
  /** ⛔ Lo DESCONTADO en centavos, no lo que la persona tiene. Ver el encabezado. */
  descontado: bigint;
  /** Lo abonado al préstamo, en centavos. Mismo cuidado. */
  abonadoAlPrestamo: bigint;
  /** El importe del descuento más reciente, en centavos; `null` si no hay descuentos de ahorro. */
  cuotaVigente: bigint | null;
  /** `YYYY-MM-DD` desde el que la cuota vigente se repite sin cambiar. */
  cuotaDesde: string | null;
  /** Cuántos importes distintos usó esta persona en todo su historial. */
  cuotasDistintas: number;
  /** ⛔ SIEMPRE false hoy: nada registra lo que se le entregó. No se dibuja como cero. */
  entregadoConocido: false;
  /** Renglones que este archivo no pudo leer (importe con más de dos decimales, repo ajeno). */
  renglonesIlegibles: number;
}

/** La última fecha de pago que el repositorio tiene, de cualquier persona. El corte. */
export function ultimaSemanaDelRepositorio(renglones: readonly RenglonDeRecibo[]): string | null {
  let max: string | null = null;
  for (const r of renglones) if (!max || r.paidOn > max) max = r.paidOn;
  return max;
}

function diasEntre(desde: string, hasta: string): number {
  const a = Date.UTC(+desde.slice(0, 4), +desde.slice(5, 7) - 1, +desde.slice(8, 10));
  const b = Date.UTC(+hasta.slice(0, 4), +hasta.slice(5, 7) - 1, +hasta.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/**
 * El umbral vive aqui y SOLO aqui. Dos caminos lo usan: el que recorre renglon por renglon
 * (una persona) y el que recibe la ultima fecha ya agregada por SQL (el padron entero, que en
 * prod son 61,307 renglones y 15.2 MB si se traen crudos). Si el umbral se escribiera dos veces,
 * el padron y el detalle de la misma persona podrian decir estados distintos el mismo dia.
 */
export function estadoPorDiasSinDescuento(dias: number): EstadoDeAhorrador {
  if (dias <= DIAS_PARA_SEGUIR_AHORRANDO) return 'ahorrando';
  if (dias <= DIAS_PARA_PAUSADO) return 'pausado';
  return 'inactivo';
}

/**
 * El estado de UNA persona.
 *
 * `corte` es la última semana del repositorio (`ultimaSemanaDelRepositorio`), no la fecha de hoy.
 * Pasar `new Date()` acá es el defecto que el encabezado describe.
 */
export function derivarEstadoDeAhorrador(
  employeeCode: string,
  renglones: readonly RenglonDeRecibo[],
  corte: string,
): EstadoDerivado {
  let descontado = 0n;
  let abonadoAlPrestamo = 0n;
  let ilegibles = 0;
  const semanasDeAhorro = new Set<string>();
  const importesDistintos = new Set<string>();
  // Los descuentos de ahorro de esta persona, del más nuevo al más viejo.
  const ahorros: { paidOn: string; centavos: bigint }[] = [];

  for (const r of renglones) {
    if (r.employeeCode !== employeeCode) continue;
    if (r.sourceRepo !== REPO_NOMINA_VIGENTE) { ilegibles++; continue; }
    const c = aCentavos(r.amount);
    if (c === null) { ilegibles++; continue; }
    if (r.conceptCode === CONCEPTO_AHORRO) {
      descontado += c;
      semanasDeAhorro.add(r.paidOn);
      importesDistintos.add(c.toString());
      ahorros.push({ paidOn: r.paidOn, centavos: c });
    } else if (r.conceptCode === CONCEPTO_PRESTAMO) {
      abonadoAlPrestamo += c;
    } else {
      ilegibles++;
    }
  }

  ahorros.sort((a, b) => (a.paidOn < b.paidOn ? 1 : a.paidOn > b.paidOn ? -1 : 0));
  const hasta = ahorros.length ? ahorros[0].paidOn : null;
  const desde = ahorros.length ? ahorros[ahorros.length - 1].paidOn : null;
  const cuotaVigente = ahorros.length ? ahorros[0].centavos : null;

  // Desde cuándo se repite esa cuota sin cambiar: se camina hacia atrás hasta el primer importe distinto.
  let cuotaDesde: string | null = hasta;
  if (cuotaVigente !== null) {
    for (const a of ahorros) {
      if (a.centavos !== cuotaVigente) break;
      cuotaDesde = a.paidOn;
    }
  }

  const diasSinDescuento = hasta ? diasEntre(hasta, corte) : Number.MAX_SAFE_INTEGER;
  const estado = estadoPorDiasSinDescuento(diasSinDescuento);

  return {
    employeeCode,
    estado,
    diasSinDescuento,
    desde,
    hasta,
    semanas: semanasDeAhorro.size,
    descontado,
    abonadoAlPrestamo,
    cuotaVigente,
    cuotaDesde,
    cuotasDistintas: importesDistintos.size,
    entregadoConocido: false,
    renglonesIlegibles: ilegibles,
  };
}

/** El padrón entero, una entrada por persona, ordenado por quien más lleva descontado. */
export function derivarPadronDeAhorradores(renglones: readonly RenglonDeRecibo[]): EstadoDerivado[] {
  const corte = ultimaSemanaDelRepositorio(renglones);
  if (!corte) return [];
  const personas = [...new Set(renglones.map((r) => r.employeeCode))];
  return personas
    .map((p) => derivarEstadoDeAhorrador(p, renglones, corte))
    .sort((a, b) => (a.descontado < b.descontado ? 1 : a.descontado > b.descontado ? -1 : 0));
}
