import type {
  CajaFacturaGlobalDto, ConteoFacturaGlobalDto, DiaDeLaSemanaFacturaGlobalDto, DiaFacturaGlobalDto, EstadoDiaFacturaGlobal, GlobalKeplerDto,
  MotivoFueraFacturaGlobal, TicketFacturaGlobalDto,
} from '@megadulces/contracts';
import { corteComprobado } from './tickets-sin-factura.corte';
import { GLOBAL_DIAS_ANTES, GLOBAL_DIAS_DESPUES } from './factura-global.sql';
import { periodoSemanal, type Periodicidad, type PeriodoGlobal } from './factura-global.periodo';

/**
 * `[CSU.GL.1]` **La regla de la factura global de contado** (anexo TF §8i, D2 y D3 firmadas por Edgar el 2026-12-14): por
 * sucursal y día, qué tickets deben entrar y qué tomó Kepler. Funciones puras: los hechos los trae `factura-global.sql.ts`.
 *
 * **Debe entrar** (D2) el ticket de contado de un corte cerrado que ninguna otra factura viva cubre; si su factura sólo
 * cubre una parte, entra el resto. **Queda fuera** el que ya tiene factura, también cuando esa factura tiene una devolución:
 * la caja convierte el ticket en factura y devuelve contra ella, todo o una parte (`AUD-DAT.45`). El de una caja sin cerrar
 * **espera** su corte. Si una global ya lo tomó completo, su corte deja de importar: Kepler no la deja hacer con una caja
 * abierta, así que el que no se pudo comprobar es nuestro.
 *  · **De más**: lo que quedó facturado dos veces, en la global y en su factura (o en dos globales).
 *  · **De menos**: lo que debía entrar en un día que YA tiene global y ninguna lo tomó. En un día sin global no falta
 *    nada: está por timbrar.
 */

/** Un grupo de tickets iguales para la regla (la lista) o un solo ticket (el detalle). */
export interface HechosFacturaGlobal {
  sucursal: string; fecha: string; caja: number; apertura: string;
  facturado: boolean; devuelto: boolean;
  /** Los folios de las globales vivas que lo tomaron (todo o una parte). */
  globales: string[];
  tickets: number; total: string | number;
  /** Las partes del total, medidas ticket por ticket: ver `factura-global.sql.ts`. */
  cubierto: string | number; tomado: string | number; exceso: string | number; falta: string | number;
  /** Los cortes candidatos de su turno (`corteDelTicketSql`), en JSON. */
  cierres: string | null;
}

export interface HechosTicketFacturaGlobal extends HechosFacturaGlobal {
  folio: string; facturas: string[] | null; notas: string[] | null;
}

export interface GlobalCruda {
  sucursal: string; folio: string; fecha: string; total: string | number; capturada: string | null; hora: string | null;
  usuario: string | null; uuid: string | null; total_cfdi: string | number | null;
  /** `false` = ninguno de sus renglones ha llegado: no se sabe qué tickets lleva. */
  con_tickets?: boolean;
  /** `[CSU.GL.5]` Su XML ya está en la Suite. Sale de la misma fila que `uuid` (`SQL_GLOBALES`). */
  con_xml?: boolean;
  /**
   * `[CSU.GL.5.2]` El folio fiscal de su pedido, si se timbró desde la Suite y su XML se guardó al timbrarla. Sirve sólo mientras
   * el de ContPAQi no llega, o si es el mismo: cuando hay otro en `fiscal.cfdis`, manda ése.
   */
  uuid_pedido?: string | null;
}

export interface Decision {
  corte_cerrado: boolean;
  /** `null` = debe entrar. */
  fuera: MotivoFueraFacturaGlobal | null;
  de_mas: boolean;
  de_menos: boolean;
}

const centavos = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

export function decidir(h: HechosFacturaGlobal): Decision {
  const corte_cerrado = corteComprobado(h.fecha, h.caja, h.cierres ? JSON.parse(h.cierres) : null) !== null;
  const completo = h.facturado && centavos(h.cubierto) >= centavos(h.total);
  const enGlobal = h.globales.length > 0 && centavos(h.falta) === 0;
  const fuera: MotivoFueraFacturaGlobal | null = completo ? (h.devuelto ? 'devuelto' : 'facturado') : corte_cerrado || enGlobal ? null : 'sin_corte';
  return {
    corte_cerrado, fuera,
    de_mas: centavos(h.exceso) > 0,
    de_menos: fuera === null && centavos(h.falta) > 0,
  };
}

const cero = (): ConteoFacturaGlobalDto => ({ tickets: 0, importe: 0 });
const sumar = (c: ConteoFacturaGlobalDto, tickets: number, cent: number): void => {
  c.tickets += tickets;
  c.importe = (centavos(c.importe) + cent) / 100;
};

const mismoFolioFiscal = (a: string | null | undefined, b: string | null | undefined): boolean => !!a && !!b && a.trim().toUpperCase() === b.trim().toUpperCase();

export function globalKepler(g: GlobalCruda): GlobalKeplerDto {
  // `[CSU.GL.5.2]` El XML guardado en su pedido, mientras el de ContPAQi no llega (o si es el mismo CFDI). El total del CFDI no sale
  // de ahí: sigue sin medirse hasta que llega, como hoy.
  const delPedido = !!g.uuid_pedido && (!g.uuid || mismoFolioFiscal(g.uuid, g.uuid_pedido));
  return {
    folio: g.folio, fecha: g.fecha, total: centavos(g.total) / 100, capturada: g.capturada, hora: g.hora, usuario: g.usuario,
    uuid: g.uuid ?? (delPedido ? g.uuid_pedido ?? null : null), total_cfdi: g.total_cfdi === null || g.total_cfdi === undefined ? null : centavos(g.total_cfdi) / 100,
    con_xml: (!!g.uuid && g.con_xml === true) || delPedido,
  };
}

/**
 * Hasta cuántos centavos es redondeo de impuestos de Kepler (medido en 200 globales: un peso, o 5 centavos por ticket). `[CSU.GL.5.2]`
 * Con el mismo margen se acepta el total del XML de una global recién timbrada (`factura-global.comprobante.ts`).
 */
export const centavosDeRedondeo = (tickets: number): number => Math.max(100, tickets * 5);

/** Lo que suman las globales menos lo que llevan sus tickets: primero por su cabecera en Kepler y, si cuadra, por su CFDI. */
function diferencia(globales: readonly GlobalKeplerDto[], tomados: ConteoFacturaGlobalDto): number | null {
  if (globales.length === 0) return 0;
  const menosTickets = (de: (g: GlobalKeplerDto) => number | null): number | null => (globales.some((g) => de(g) === null) ? null
    : globales.reduce((c, g) => c + centavos(de(g)), 0) - centavos(tomados.importe));
  const cabecera = menosTickets((g) => g.total);
  if (cabecera === null) return null;
  for (const dif of [cabecera, menosTickets((g) => g.total_cfdi)]) if (dif !== null && Math.abs(dif) > centavosDeRedondeo(tomados.tickets)) return dif / 100;
  return 0;
}

/** Qué falta hacer con el día. Con global: si lo que tomó es lo que debía; sin global: si ya se puede timbrar. */
export function estadoDelDia(d: Pick<DiaFacturaGlobalDto, 'globales' | 'deben' | 'esperan' | 'de_mas' | 'de_menos' | 'difiere' | 'cortes'>): EstadoDiaFacturaGlobal {
  if (d.globales.length > 0) {
    if (d.de_mas.tickets > 0) return 'de_mas';
    if (d.de_menos.tickets > 0) return 'de_menos';
    if (d.difiere !== 0) return 'difiere';
    return d.esperan.tickets > 0 ? 'falta_corte' : 'cuadra';
  }
  if (d.cortes.cerrados < d.cortes.total) return 'falta_corte';
  return d.deben.tickets > 0 ? 'por_timbrar' : 'sin_venta';
}

// ── [CSU.GL.6.3] Por periodo: el día, o la semana de una sucursal semanal ─────────────────────────────────────────

/** `[CSU.GL.6.3]` Desde qué lunes timbra cada sucursal con qué periodicidad (`finance.global_invoice_periodicity`). */
export interface VigenciaPeriodicidad { sucursal: string; valid_from: string; periodicity: string }

const masDias = (dia: string, n: number): string => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const lunesDe = (dia: string): string => masDias(dia, -((new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7));

/**
 * La periodicidad de una sucursal en ese día: la del renglón vigente más nuevo, contado por el lunes de su semana (como
 * `periodicidadDelDia` en la base). Sin renglón, diaria.
 */
export function periodicidadEn(vigencias: readonly VigenciaPeriodicidad[], sucursal: string, dia: string): Periodicidad {
  const lunes = lunesDe(dia);
  let vigente: VigenciaPeriodicidad | null = null;
  for (const v of vigencias) if (v.sucursal === sucursal && v.valid_from <= lunes && (!vigente || v.valid_from > vigente.valid_from)) vigente = v;
  return vigente?.periodicity === 'semanal' ? 'semanal' : 'diaria';
}

/** El periodo en que se timbra la venta de ese día: el día mismo, o su semana cortada al fin de mes (`periodoSemanal`). */
export function periodoDelDia(vigencias: readonly VigenciaPeriodicidad[], sucursal: string, dia: string): PeriodoGlobal {
  return periodicidadEn(vigencias, sucursal, dia) === 'semanal' ? periodoSemanal(dia) : { desde: dia, hasta: dia, periodicidad: 'diaria' };
}

/**
 * Qué se lee para enseñar los días `desde`–`hasta` por periodo: cada semana que toca el rango, completa hasta `ayer` (con
 * media semana, una global semanal diferiría de sus tickets). Las sucursales con el mismo rango van juntas en una consulta.
 */
export function lecturasPorPeriodo(
  sucursales: readonly string[], desde: string, hasta: string, vigencias: readonly VigenciaPeriodicidad[], ayer: string,
): { sucursales: string[]; desde: string; hasta: string }[] {
  const porRango = new Map<string, { sucursales: string[]; desde: string; hasta: string }>();
  for (const s of sucursales) {
    let [d, h] = [desde, hasta];
    for (let f = desde; f <= hasta; f = masDias(f, 1)) {
      const p = periodoDelDia(vigencias, s, f);
      if (p.desde < d) d = p.desde;
      const fin = p.hasta < ayer ? p.hasta : ayer;
      if (fin > h) h = fin;
    }
    const k = `${d}|${h}`;
    const l = porRango.get(k) ?? { sucursales: [], desde: d, hasta: h };
    l.sucursales.push(s);
    porRango.set(k, l);
  }
  return [...porRango.values()];
}

/** ¿El renglón toca los días `desde`–`hasta`? El de una semana, si alguno de sus días cae en ellos. */
export const tocaElRango = (d: Pick<DiaFacturaGlobalDto, 'fecha' | 'semana'>, desde: string, hasta: string): boolean =>
  d.semana ? d.semana.desde <= hasta && d.semana.hasta >= desde : d.fecha >= desde && d.fecha <= hasta;

/** Cómo junta `armarDias` los días: por periodo, con la fecha de hoy para saber qué semana sigue abierta. */
export interface PorPeriodo { periodo: (sucursal: string, dia: string) => PeriodoGlobal; hoy: string }

type DiaEnCurso = Omit<DiaFacturaGlobalDto, 'estado' | 'cortes' | 'globales' | 'difiere'> & { turnos: Map<string, boolean>; folios: Set<string> };

/**
 * Los grupos de la consulta (o los tickets de un día) y las globales → un renglón por sucursal y día, del más nuevo al más viejo.
 * `[CSU.GL.6.3]` Con `porPeriodo`, la venta de una semana va en un solo renglón (`semana`), con la fecha de su último día, o la
 * de ayer si todavía no cierra: `semana_abierta` mientras no tenga global.
 */
export function armarDias(grupos: readonly HechosFacturaGlobal[], globales: readonly GlobalCruda[], porPeriodo?: PorPeriodo): DiaFacturaGlobalDto[] {
  const porFolio = new Map(globales.map((g) => [`${g.sucursal}|${g.folio}`, globalKepler(g)]));
  const dias = new Map<string, DiaEnCurso>();
  const ayer = porPeriodo ? masDias(porPeriodo.hoy, -1) : '';
  const semanaDe = (sucursal: string, fecha: string): PeriodoGlobal | null => {
    const p = porPeriodo?.periodo(sucursal, fecha);
    return p?.periodicidad === 'semanal' ? p : null;
  };
  const llave = (sucursal: string, fecha: string): string => `${sucursal}|${semanaDe(sucursal, fecha)?.hasta ?? fecha}`;
  for (const h of grupos) {
    const k = llave(h.sucursal, h.fecha);
    let d = dias.get(k);
    if (!d) {
      const semana = semanaDe(h.sucursal, h.fecha);
      d = {
        sucursal: h.sucursal, fecha: semana ? (semana.hasta < ayer ? semana.hasta : ayer) : h.fecha,
        ...(semana ? { semana: { desde: semana.desde, hasta: semana.hasta } } : {}),
        vendidos: cero(), deben: cero(), esperan: cero(), fuera: cero(), partidos: 0, tomados: cero(), de_mas: cero(), de_menos: cero(),
        turnos: new Map(), folios: new Set(),
      };
      dias.set(k, d);
    }
    const x = decidir(h);
    const n = Number(h.tickets), total = centavos(h.total), cubierto = centavos(h.cubierto);
    // Un turno es de su día, como en la consulta (`turno`): en una semana, la misma apertura de dos días son dos cortes.
    d.turnos.set(`${h.caja}|${h.apertura}|${h.fecha}`, x.corte_cerrado);
    sumar(d.vendidos, n, total);
    // De un ticket partido entra (o espera) el resto y queda fuera lo que cubre su factura: cuenta en los dos, y en `partidos`.
    const resto = x.fuera === null ? d.deben : x.fuera === 'sin_corte' ? d.esperan : null;
    if (!resto) sumar(d.fuera, n, total);
    else {
      sumar(resto, n, total - cubierto);
      if (cubierto > 0) { sumar(d.fuera, n, cubierto); d.partidos += n; }
    }
    if (h.globales.length > 0) sumar(d.tomados, n, centavos(h.tomado));
    if (x.de_mas) sumar(d.de_mas, n, centavos(h.exceso));
    if (x.de_menos) sumar(d.de_menos, n, centavos(h.falta));
    for (const g of h.globales) d.folios.add(g);
  }
  // Una global cuyos renglones no han llegado no se liga a nada: se pone en el día de su fecha, para que nadie la timbre otra vez.
  for (const g of globales) if (g.con_tickets === false) dias.get(llave(g.sucursal, g.fecha))?.folios.add(g.folio);
  return [...dias.values()].map(({ turnos, folios, ...d }) => {
    const r = {
      ...d, cortes: { cerrados: [...turnos.values()].filter(Boolean).length, total: turnos.size },
      globales: [...folios].sort().map((folio) => porFolio.get(`${d.sucursal}|${folio}`)
        ?? { folio, fecha: d.fecha, total: null, capturada: null, hora: null, usuario: null, uuid: null, total_cfdi: null, con_xml: false }),
      // Sin los tickets de una global no hay nada de menos: lo que debe entrar está por timbrar (o su global sigue llegando).
      de_menos: d.tomados.tickets === 0 ? cero() : d.de_menos,
    };
    const difiere = diferencia(r.globales, d.tomados);
    // La semana que no ha cerrado sigue vendiendo: no está por timbrar, aunque sus cortes estén cerrados.
    const abierta = !!r.semana && !!porPeriodo && r.semana.hasta >= porPeriodo.hoy && !r.globales.length;
    return { ...r, difiere, estado: abierta ? 'semana_abierta' as const : estadoDelDia({ ...r, difiere }) };
  }).sort((a, b) => b.fecha.localeCompare(a.fecha) || a.sucursal.localeCompare(b.sucursal));
}

/**
 * Los turnos de caja del día, con su corte y lo que debe entrar de cada uno. `[CSU.GL.6.3]` `conFecha`: los de una semana dicen
 * también de qué día son.
 */
export function armarCajas(tickets: readonly HechosFacturaGlobal[], conFecha = false): CajaFacturaGlobalDto[] {
  const cajas = new Map<string, CajaFacturaGlobalDto>();
  for (const h of tickets) {
    const x = decidir(h);
    const k = `${h.caja}|${h.apertura}`;
    let c = cajas.get(k);
    if (!c) {
      c = { caja: Number(h.caja), apertura: h.apertura, ...(conFecha ? { fecha: h.fecha } : {}), cerrada: x.corte_cerrado, deben: cero(), esperan: cero() };
      cajas.set(k, c);
    }
    const resto = x.fuera === null ? c.deben : x.fuera === 'sin_corte' ? c.esperan : null;
    if (resto) sumar(resto, Number(h.tickets), centavos(h.total) - centavos(h.cubierto));
  }
  return [...cajas.values()].sort((a, b) => (a.fecha ?? '').localeCompare(b.fecha ?? '') || a.caja - b.caja || a.apertura.localeCompare(b.apertura));
}

/**
 * `[CSU.GL.6.3]` Los días de una semana, del primero al último leído, con lo que cada uno aporta. Un día sin un solo ticket de contado
 * también sale, en cero: que no haya venta se dice.
 */
export function diasDeLaSemana(tickets: readonly HechosFacturaGlobal[], semana: Pick<PeriodoGlobal, 'desde' | 'hasta'>, ayer: string): DiaDeLaSemanaFacturaGlobalDto[] {
  const porDia = new Map(armarDias(tickets, []).map((d) => [d.fecha, d]));
  const r: DiaDeLaSemanaFacturaGlobalDto[] = [];
  for (let f = semana.desde; f <= semana.hasta && f <= ayer; f = masDias(f, 1)) {
    const d = porDia.get(f);
    r.push(d ? { fecha: f, cortes: d.cortes, vendidos: d.vendidos, deben: d.deben, esperan: d.esperan, fuera: d.fuera }
      : { fecha: f, cortes: { cerrados: 0, total: 0 }, vendidos: cero(), deben: cero(), esperan: cero(), fuera: cero() });
  }
  return r;
}

/** Un ticket del detalle con lo que decide la regla. `[CSU.GL.6.3]` `conFecha`: en una semana, dice también su día. */
export function ticketFacturaGlobal(h: HechosTicketFacturaGlobal, hayGlobal: boolean, conFecha = false): TicketFacturaGlobalDto {
  const x = decidir(h);
  const importe = (c: number) => c / 100;
  return {
    caja: Number(h.caja), folio: h.folio, documento: `UD10${String(h.caja).padStart(2, '0')}-${h.folio}`, ...(conFecha ? { fecha: h.fecha } : {}), total: importe(centavos(h.total)),
    fuera: x.fuera, facturas: h.facturas ?? [], devoluciones: h.notas ?? [], globales: h.globales,
    cubierto: importe(centavos(h.cubierto)), tomado: importe(centavos(h.tomado)),
    de_mas: x.de_mas ? importe(centavos(h.exceso)) : 0,
    de_menos: hayGlobal && x.de_menos ? importe(centavos(h.falta)) : 0,
  };
}

export const parametrosFacturaGlobal = (sucursales: readonly string[], desde: string, hasta: string): unknown[] =>
  [[...sucursales], desde, hasta, GLOBAL_DIAS_ANTES, GLOBAL_DIAS_DESPUES];

export const parametrosGlobales = (sucursales: readonly string[], desde: string, hasta: string): unknown[] =>
  [desde, GLOBAL_DIAS_ANTES, hasta, [...sucursales], desde, GLOBAL_DIAS_ANTES, hasta, GLOBAL_DIAS_DESPUES];
