import type { TemporadaResumen } from '@megadulces/contracts';
import type { AcuerdoResumen } from './promo-agreements.service';

/**
 * `[PAM.1.5]` R1.1 — El calendario del mes de Mercadotecnia: lo que se dibuja, puro y probado
 * (`mkt-calendario.spec.ts`). Ficha: `docs/IMPLEMENTACION/FASES/FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md` §R1.1.
 *
 * ⛔ Aquí NO vive el ciclo del acuerdo: la etapa la manda el servidor (`promo-agreements.ciclo.ts`). Esto sólo
 * decide en qué días cae cada acuerdo, qué temporada cruza cada semana y qué cuenta cada cifra.
 *
 * Las fechas son `YYYY-MM-DD` de México y se suman en UTC a medianoche: así ningún horario de verano mueve un día.
 */

/** `YYYY-MM`. */
export type Mes = string;

/** Lo que cuenta cada cifra de la tira; cada una abre sus renglones en la tabla de abajo. */
export type CifraCalendario = 'corren' | 'arrancan' | 'borradores' | 'esperando';
/**
 * Lo que muestra la tabla: una cifra, un día elegido, las canceladas del mes o los «hasta agotar» que siguen abiertos
 * y cuyo fin no se conoce (`sinfin`).
 */
/** `[PAM.1.1]` R1.2: «sinclasificar» son los acuerdos sin su lugar en el plan del año, de cualquier mes. */
export type VistaTabla = CifraCalendario | 'canceladas' | 'sinfin' | 'sinclasificar' | { dia: string };

const RE_MES = /^(\d{4})-(0[1-9]|1[0-2])$/;
const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// ─── Fechas ───────────────────────────────────────────────────────────────────────────────

export function esDia(v: unknown): v is string {
  if (typeof v !== 'string' || !RE_DIA.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
}

export function esMes(v: unknown): v is Mes {
  return typeof v === 'string' && RE_MES.test(v);
}

/** El mes que pide la dirección, o el de hoy si no pide uno válido. */
export function mesDe(param: string | null | undefined, hoy: string): Mes {
  return esMes(param) ? param : hoy.slice(0, 7);
}

export function mesVecino(mes: Mes, delta: number): Mes {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** «marzo de 2027». */
export function nombreMes(mes: Mes): string {
  const [a, m] = mes.split('-').map(Number);
  return `${MESES[m - 1]} de ${a}`;
}

export function primerDia(mes: Mes): string {
  return `${mes}-01`;
}

export function ultimoDia(mes: Mes): string {
  return sumarDias(`${mesVecino(mes, 1)}-01`, -1);
}

export function sumarDias(dia: string, n: number): string {
  const t = Date.parse(`${dia}T00:00:00Z`) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** 0 = lunes … 6 = domingo. */
export function diaSemana(dia: string): number {
  return (new Date(Date.parse(`${dia}T00:00:00Z`)).getUTCDay() + 6) % 7;
}

/** «Mar 9 de marzo». */
export function diaLargo(dia: string): string {
  const nombres = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  const [, m, d] = dia.split('-').map(Number);
  return `${nombres[diaSemana(dia)]} ${d} de ${MESES[m - 1]}`;
}

/** Las semanas que pinta el mes: del lunes anterior al día 1 al domingo posterior al último. */
export function semanasDelMes(mes: Mes): string[][] {
  const inicio = sumarDias(primerDia(mes), -diaSemana(primerDia(mes)));
  const fin = ultimoDia(mes);
  const semanas: string[][] = [];
  for (let lunes = inicio; lunes <= fin; lunes = sumarDias(lunes, 7)) {
    semanas.push(Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)));
  }
  return semanas;
}

// ─── Cuándo corre un acuerdo ──────────────────────────────────────────────────────────────

type AcuerdoFechas = Pick<AcuerdoResumen, 'status' | 'vigencia_desde' | 'vigencia_hasta' | 'closed_on'>;

export interface RangoAcuerdo {
  desde: string;
  /** El último día que se sabe que corrió (o correrá, si tiene fecha final). */
  hasta: string;
  /**
   * «Hasta agotar» que sigue abierto: `hasta` es hoy (o su arranque, si todavía no arranca) y después no se sabe.
   * Ese día no se dibuja como «termina» y lo que viene después no se cuenta: se declara aparte (`sinfin`).
   */
  sigueAbierto: boolean;
}

const diaDe = (v: string | null | undefined): string | null => {
  const d = v ? v.slice(0, 10) : null;
  return d && esDia(d) ? d : null;
};

/** Los días del acuerdo sin mirar si se canceló: lo usa la vista de canceladas. */
function rangoSinCancelar(a: AcuerdoFechas, hoy: string): RangoAcuerdo | null {
  const desde = diaDe(a.vigencia_desde);
  if (!desde) return null;
  const hasta = diaDe(a.vigencia_hasta);
  if (hasta) return { desde, hasta, sigueAbierto: false };
  // «Hasta agotar»: la Suite lo tiene activo hasta que alguien lo cierra (cerrado, no cumplió o cancelado), y ese día
  // es su fin. Un cierre anterior al arranque, o sin día, deja sólo el arranque: no se inventa un fin.
  if (a.status === 'cerrado' || a.status === 'no_cumplio' || a.status === 'cancelado') {
    const cierre = diaDe(a.closed_on);
    return { desde, hasta: cierre && cierre >= desde ? cierre : desde, sigueAbierto: false };
  }
  return { desde, hasta: hoy > desde ? hoy : desde, sigueAbierto: true };
}

/**
 * Los días en que se dibuja un acuerdo. `null` = no se dibuja: cancelado, o sin fecha de arranque.
 * Con fecha final, de punta a punta. «Hasta agotar» cerrado: hasta el día en que se cerró. «Hasta agotar» abierto:
 * hasta hoy, porque lo que sigue no se sabe (ver `sigueAbierto`).
 */
export function rangoDe(a: AcuerdoFechas, hoy: string): RangoAcuerdo | null {
  if (a.status === 'cancelado') return null;
  return rangoSinCancelar(a, hoy);
}

export function correEl(a: AcuerdoFechas, dia: string, hoy: string): boolean {
  const r = rangoDe(a, hoy);
  return !!r && dia >= r.desde && dia <= r.hasta;
}

export function correEntre(a: AcuerdoFechas, desde: string, hasta: string, hoy: string): boolean {
  const r = rangoDe(a, hoy);
  return !!r && r.desde <= hasta && r.hasta >= desde;
}

/** El borrador todavía no corre: se ve en «Borradores», no en los días del calendario. */
function seDibuja(a: AcuerdoResumen): boolean {
  return a.status !== 'borrador' && a.status !== 'cancelado';
}

function porArranque(x: AcuerdoResumen, y: AcuerdoResumen): number {
  const dx = x.vigencia_desde ?? '';
  const dy = y.vigencia_desde ?? '';
  if (dx !== dy) return dx < dy ? -1 : 1;
  return (x.folio ?? '').localeCompare(y.folio ?? '');
}

// ─── Los días ─────────────────────────────────────────────────────────────────────────────

export interface DiaCalendario {
  fecha: string;
  delMes: boolean;
  esHoy: boolean;
  /** Todos los que corren ese día, ordenados por arranque. */
  corren: AcuerdoResumen[];
  arrancan: AcuerdoResumen[];
  terminan: AcuerdoResumen[];
}

export function armarSemanas(acuerdos: readonly AcuerdoResumen[], mes: Mes, hoy: string): DiaCalendario[][] {
  const visibles = acuerdos.filter(seDibuja);
  return semanasDelMes(mes).map((semana) =>
    semana.map((fecha) => {
      const corren = visibles.filter((a) => correEl(a, fecha, hoy)).sort(porArranque);
      return {
        fecha,
        delMes: fecha.startsWith(mes),
        esHoy: fecha === hoy,
        corren,
        arrancan: corren.filter((a) => rangoDe(a, hoy)?.desde === fecha),
        // El de un solo día sólo «arranca»; el abierto no «termina» hoy: sigue.
        terminan: corren.filter((a) => {
          const r = rangoDe(a, hoy);
          return !!r && r.hasta === fecha && r.desde !== fecha && !r.sigueAbierto;
        }),
      };
    }),
  );
}

// ─── Las temporadas ───────────────────────────────────────────────────────────────────────

export interface FranjaSemana {
  clave: string;
  nombre: string;
  confirmada: boolean;
  desde: string;
  hasta: string;
  /** Columna de la semana (1 = lunes … 7 = domingo) donde empieza y donde termina, inclusive. */
  colDesde: number;
  colHasta: number;
  /** Viene de la semana anterior / sigue en la siguiente: la franja se dibuja sin su borde. */
  vieneDeAntes: boolean;
  sigueDespues: boolean;
  /** Renglón dentro de la semana, para que dos temporadas que se cruzan no se encimen. */
  carril: number;
}

/**
 * Las temporadas de Compras que cruzan una semana. La ventana es la de venta del mayorista (`sale_from` a
 * `sale_to`), que va adelantada a la del consumidor. Lo propuesto se pinta distinto y se dice: no se toma por
 * dato (ADR-056).
 */
export function franjasDeSemana(temporadas: readonly TemporadaResumen[], semana: readonly string[]): FranjaSemana[] {
  const lunes = semana[0];
  const domingo = semana[semana.length - 1];
  const franjas: FranjaSemana[] = [];
  for (const t of temporadas) {
    for (const f of t.fechas) {
      if (!esDia(f.sale_from) || !esDia(f.sale_to) || f.sale_from > domingo || f.sale_to < lunes) continue;
      const desde = f.sale_from < lunes ? lunes : f.sale_from;
      const hasta = f.sale_to > domingo ? domingo : f.sale_to;
      franjas.push({
        clave: `${t.id}:${f.id}`,
        nombre: t.name,
        confirmada: f.status === 'confirmada',
        desde: f.sale_from,
        hasta: f.sale_to,
        colDesde: diaSemana(desde) + 1,
        colHasta: diaSemana(hasta) + 1,
        vieneDeAntes: f.sale_from < lunes,
        sigueDespues: f.sale_to > domingo,
        carril: 0,
      });
    }
  }
  // Por el día en que arranca la temporada (no por la columna): así cada temporada conserva su renglón de una
  // semana a la siguiente. Dentro de la semana es el mismo orden que el de las columnas, porque todas las que vienen
  // de antes arrancan en la primera.
  franjas.sort((x, y) => (x.desde < y.desde ? -1 : x.desde > y.desde ? 1 : y.colHasta - x.colHasta || x.nombre.localeCompare(y.nombre)));
  const finDeCarril: number[] = [];
  for (const fr of franjas) {
    let c = finDeCarril.findIndex((fin) => fin < fr.colDesde);
    if (c === -1) { c = finDeCarril.length; finDeCarril.push(0); }
    finDeCarril[c] = fr.colHasta;
    fr.carril = c;
  }
  return franjas;
}

/** Las temporadas que tocan el mes, con su ventana completa, para la leyenda. */
export interface TemporadaDelMes { clave: string; nombre: string; desde: string; hasta: string; confirmada: boolean }

export function temporadasDelMes(temporadas: readonly TemporadaResumen[], mes: Mes): TemporadaDelMes[] {
  const ini = primerDia(mes);
  const fin = ultimoDia(mes);
  const out: TemporadaDelMes[] = [];
  for (const t of temporadas) {
    for (const f of t.fechas) {
      if (f.sale_from <= fin && f.sale_to >= ini) {
        out.push({ clave: `${t.id}:${f.id}`, nombre: t.name, desde: f.sale_from, hasta: f.sale_to, confirmada: f.status === 'confirmada' });
      }
    }
  }
  return out.sort((x, y) => (x.desde < y.desde ? -1 : x.desde > y.desde ? 1 : x.nombre.localeCompare(y.nombre)));
}

// ─── Las cifras y sus renglones ───────────────────────────────────────────────────────────

/**
 * Los renglones de cada cifra. «Corren» y «Arrancan» son del mes que se ve; «Borradores» y «Esperando al
 * proveedor» son todos, del mes que sean, porque lo pendiente no espera a que se cambie de mes. «Esperando» va de la
 * prueba más vieja a la más nueva: lo que más tiempo lleva esperando, arriba.
 */
export function filasDe(vista: VistaTabla, acuerdos: readonly AcuerdoResumen[], mes: Mes, hoy: string): AcuerdoResumen[] {
  const ini = primerDia(mes);
  const fin = ultimoDia(mes);
  if (typeof vista === 'object') {
    return acuerdos.filter((a) => seDibuja(a) && correEl(a, vista.dia, hoy)).sort(porArranque);
  }
  switch (vista) {
    case 'corren':
      return acuerdos.filter((a) => seDibuja(a) && correEntre(a, ini, fin, hoy)).sort(porArranque);
    case 'arrancan':
      return acuerdos.filter((a) => {
        const d = rangoDe(a, hoy)?.desde;
        return seDibuja(a) && !!d && d >= ini && d <= fin;
      }).sort(porArranque);
    case 'borradores':
      return acuerdos.filter((a) => a.status === 'borrador').sort(porArranque);
    case 'esperando':
      return acuerdos
        .filter((a) => a.etapa === 'esperando_proveedor')
        .sort((x, y) => (y.dias_esperando ?? -1) - (x.dias_esperando ?? -1) || porArranque(x, y));
    case 'canceladas':
      // Con los mismos días que habría corrido: con fecha final, los que toquen el mes; «hasta agotar», de su arranque
      // al día en que se canceló. Nunca para siempre.
      return acuerdos.filter((a) => {
        if (a.status !== 'cancelado') return false;
        const r = rangoSinCancelar(a, hoy);
        return !!r && r.desde <= fin && r.hasta >= ini;
      }).sort(porArranque);
    case 'sinfin':
      // «Hasta agotar» que siguen abiertos y que pueden correr en días del mes que todavía no llegan: el calendario los
      // dibuja hasta hoy y aquí se declaran, en vez de suponer que siguen o que ya terminaron.
      return acuerdos.filter((a) => {
        const r = seDibuja(a) ? rangoDe(a, hoy) : null;
        return !!r && r.sigueAbierto && r.desde <= fin && hoy < fin;
      }).sort(porArranque);
    case 'sinclasificar':
      // [PAM.1.1] Lo de antes del plan del año que sigue vivo o ya terminó: se clasifica desde su expediente. Una
      // lista de un servidor anterior (sin el campo) no cuenta aquí: no se sabe, y no se dice que falte.
      return acuerdos.filter((a) => a.clasificacion === null && a.status !== 'cancelado').sort(porArranque);
  }
}

export function cuentasDelMes(acuerdos: readonly AcuerdoResumen[], mes: Mes, hoy: string): Record<CifraCalendario | 'canceladas' | 'sinfin', number> {
  return {
    corren: filasDe('corren', acuerdos, mes, hoy).length,
    arrancan: filasDe('arrancan', acuerdos, mes, hoy).length,
    borradores: filasDe('borradores', acuerdos, mes, hoy).length,
    esperando: filasDe('esperando', acuerdos, mes, hoy).length,
    canceladas: filasDe('canceladas', acuerdos, mes, hoy).length,
    sinfin: filasDe('sinfin', acuerdos, mes, hoy).length,
  };
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «10 mar», o «20 dic 2026» si el año no es el del mes que se ve. */
export function fechaCorta(dia: string, mes?: Mes): string {
  const [a, m, d] = dia.split('-');
  const base = `${Number(d)} ${MESES_CORTOS[Number(m) - 1]}`;
  return mes && a !== mes.slice(0, 4) ? `${base} ${a}` : base;
}

/**
 * La vigencia como la lee el calendario: cada punta con su mes, y con el año cuando no es el del mes que se ve. Sin
 * fecha final dice si sigue abierto o qué día se cerró, que es su fin.
 */
export function vigenciaDelCalendario(
  a: Pick<AcuerdoResumen, 'status' | 'vigencia_desde' | 'vigencia_hasta' | 'vigencia_hasta_texto' | 'closed_on'>,
  mes: Mes,
): string {
  const desde = diaDe(a.vigencia_desde);
  const ini = desde ? fechaCorta(desde, mes) : 'sin fecha de arranque';
  const hasta = diaDe(a.vigencia_hasta);
  if (hasta) return `${ini} → ${fechaCorta(hasta, mes)}`;
  const sinFin = a.vigencia_hasta_texto ? 'hasta agotar' : 'sin fecha de fin';
  const cierre = diaDe(a.closed_on);
  const terminado = a.status === 'cerrado' || a.status === 'no_cumplio' || a.status === 'cancelado';
  if (terminado) return cierre ? `${ini} → ${sinFin}, cerró el ${fechaCorta(cierre, mes)}` : `${ini} → ${sinFin}, cerrado`;
  return a.status === 'borrador' ? `${ini} → ${sinFin}` : `${ini} → ${sinFin}, sigue abierto`;
}

/** La vista de la tabla que pide la dirección (`?ver=`), o «corren» si no pide una válida. */
export function vistaDe(param: string | null | undefined): VistaTabla {
  if (
    param === 'corren' || param === 'arrancan' || param === 'borradores' || param === 'esperando' ||
    param === 'canceladas' || param === 'sinfin' || param === 'sinclasificar'
  ) return param;
  if (esDia(param)) return { dia: param };
  return 'corren';
}

export function vistaAParam(v: VistaTabla): string {
  return typeof v === 'object' ? v.dia : v;
}
