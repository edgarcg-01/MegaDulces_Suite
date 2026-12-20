import type { CommissionLine } from '../comercial.service';
import { CODIGO_VECINAL } from './comisiones-comun';

/**
 * `[RD.C1.5]` Lo que la Suite habría puesto en las solicitudes de gasto de una catorcena, armado
 * con la corrida, y cómo se compara con lo que Prevención tecleó. Funciones puras: la pantalla de
 * ensayo las pinta y nada se escribe.
 *
 * ⛔ Una solicitud por zona y tipo (ruta directa o vecinal), con un renglón por chofer. Los
 * supervisores van aparte y sin solicitud: hoy no se sabe por dónde se les paga.
 */

export type Familia = 'ruta_directa' | 'vecinal';

/** Un renglón de la solicitud que la Suite armaría. Se listan TODAS las rutas del grupo, también
 *  las que no generan renglón (en cero o sin persona): es lo que permite poner frente a frente lo
 *  que se tecleó para ellas. */
export interface RenglonSuite {
  route_code: string;
  persona: string | null;
  /** Lo que el motor dice a pagar, en pesos con centavos. */
  monto: number;
  /** Sólo genera renglón si hay a quién pagarle y algo que pagar. */
  genera: boolean;
  /** Por qué no genera, en palabras, o null si genera. */
  porQueNo: string | null;
}

export interface SolicitudSuite {
  clave: string;
  zona: string;
  familia: Familia;
  renglones: RenglonSuite[];
  /** La suma de los renglones que SÍ se generarían. */
  total: number;
  /** Cuántos renglones se generarían. */
  generados: number;
}

export interface SupervisorSuite { persona: string; monto: number; rutas: string[] }

export interface VistaPreviaSuite {
  solicitudes: SolicitudSuite[];
  supervisores: SupervisorSuite[];
  totalSupervisores: number;
  /** Rutas que el motor dejó fuera del cálculo (no son camión, sin tipo declarado). */
  fuera: number;
}

const cent = (n: unknown): number => Math.round((Number(n) || 0) * 100);
const pesos = (c: number): number => c / 100;
const porRuta = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true });

/** Las que el motor no cuenta como parte de la comisión: no van ni a la solicitud ni a la comparación. */
function estaFuera(l: CommissionLine): boolean {
  const m = l.motivo_no_pago ?? '';
  return m.startsWith('fuera') || m === 'tipo_sin_declarar';
}

export function familiaDe(routeCode: string): Familia {
  return CODIGO_VECINAL.test(routeCode) ? 'vecinal' : 'ruta_directa';
}

export function solicitudesQueGeneraria(lines: readonly CommissionLine[]): VistaPreviaSuite {
  const grupos = new Map<string, { zona: string; familia: Familia; renglones: RenglonSuite[] }>();
  const sup = new Map<string, { cents: number; rutas: Set<string> }>();
  let fuera = 0;

  for (const l of lines) {
    if (estaFuera(l)) { if (l.beneficiario === 'chofer') fuera++; continue; }
    const persona = (l.beneficiario_nombre ?? '').trim() || null;
    const c = cent(l.a_pagar);
    if (l.beneficiario === 'supervisor') {
      if (c <= 0) continue;
      const k = persona ?? 'Sin nombre en el padrón';
      const s = sup.get(k) ?? { cents: 0, rutas: new Set<string>() };
      s.cents += c;
      s.rutas.add(l.route_code);
      sup.set(k, s);
      continue;
    }
    const familia = familiaDe(l.route_code);
    const zona = (l.zona ?? '').trim() || 'Sin zona';
    const clave = `${zona}|${familia}`;
    const g = grupos.get(clave) ?? { zona, familia, renglones: [] };
    const porQueNo = !persona ? 'sin chofer en el padrón' : c <= 0 ? 'no cobra esta catorcena' : null;
    g.renglones.push({ route_code: l.route_code, persona, monto: pesos(c), genera: porQueNo === null, porQueNo });
    grupos.set(clave, g);
  }

  const solicitudes: SolicitudSuite[] = [...grupos.entries()].map(([clave, g]) => {
    g.renglones.sort((a, b) => porRuta(a.route_code, b.route_code));
    const hechos = g.renglones.filter((r) => r.genera);
    return {
      clave, zona: g.zona, familia: g.familia, renglones: g.renglones,
      total: pesos(hechos.reduce((s, r) => s + cent(r.monto), 0)),
      generados: hechos.length,
    };
  }).sort((a, b) => a.zona.localeCompare(b.zona, 'es') || a.familia.localeCompare(b.familia));

  const supervisores = [...sup.entries()]
    .map(([persona, s]) => ({ persona, monto: pesos(s.cents), rutas: [...s.rutas].sort(porRuta) }))
    .sort((a, b) => a.persona.localeCompare(b.persona, 'es'));

  return {
    solicitudes,
    supervisores,
    totalSupervisores: pesos(supervisores.reduce((s, x) => s + cent(x.monto), 0)),
    fuera,
  };
}

/** Lo que la Suite pagaría por esa ruta, en centavos: cero si no genera renglón (sin chofer, no cobra). */
const efectivo = (s: RenglonSuite): number => (s.genera ? cent(s.monto) : 0);

export type Veredicto = 'cuadra' | 'redondeo' | 'difiere' | 'solo_suite' | 'solo_tecleado';

export interface Par {
  suite: RenglonSuite | null;
  tecleado: { line_no: number; amount: number } | null;
  /** Suite menos tecleado, en pesos. Null si falta uno de los dos lados. */
  diferencia: number | null;
  veredicto: Veredicto;
  /** Cómo se emparejó: por el monto al centavo o por el orden de captura. */
  como: 'centavo' | 'orden' | null;
}

/**
 * Pone cada renglón tecleado frente a una ruta. El renglón tecleado NO dice a quién se paga, así
 * que esto es una lectura, no una prueba, y la pantalla lo declara:
 *  1. Primero se amarran los que coinciden al centavo (o por un centavo de redondeo): con montos
 *     de dos decimales, eso casi siempre es la misma persona.
 *  2. El resto, por el orden en que se capturaron contra el orden de las rutas.
 *
 * ⛔ Sólo por orden fallaba: el Excel de una zona captura primero la ruta que no tiene chofer, y
 * todas las demás quedaban recorridas un lugar.
 */
export function emparejar(
  suite: readonly RenglonSuite[],
  tecleado: readonly { line_no: number; amount: number }[],
): Par[] {
  const tec = [...tecleado].sort((a, b) => a.line_no - b.line_no);
  const usadoT = new Set<number>();
  const parDe = new Map<number, number>(); // índice suite → índice tecleado

  suite.forEach((s, i) => {
    if (efectivo(s) <= 0) return;
    const j = tec.findIndex((t, k) => !usadoT.has(k) && Math.abs(efectivo(s) - cent(t.amount)) <= 1);
    if (j >= 0) { parDe.set(i, j); usadoT.add(j); }
  });
  const libresT = tec.map((_, k) => k).filter((k) => !usadoT.has(k));
  let siguiente = 0;
  const porOrden = new Set<number>();
  suite.forEach((_, i) => {
    if (parDe.has(i) || siguiente >= libresT.length) return;
    parDe.set(i, libresT[siguiente]);
    usadoT.add(libresT[siguiente]);
    porOrden.add(i);
    siguiente++;
  });

  const pares: Par[] = suite.map((s, i) => {
    const j = parDe.get(i);
    if (j === undefined) return { suite: s, tecleado: null, diferencia: null, veredicto: 'solo_suite', como: null };
    const t = tec[j];
    const d = efectivo(s) - cent(t.amount);
    const veredicto: Veredicto = d === 0 ? 'cuadra' : Math.abs(d) <= 1 ? 'redondeo' : 'difiere';
    return { suite: s, tecleado: t, diferencia: pesos(d), veredicto, como: porOrden.has(i) ? 'orden' : 'centavo' };
  });
  tec.forEach((t, k) => {
    if (!usadoT.has(k)) pares.push({ suite: null, tecleado: t, diferencia: null, veredicto: 'solo_tecleado', como: null });
  });
  return pares;
}

/** Cuántos renglones piden una explicación: los que difieren y los que sólo están de un lado. */
export function porExplicar(pares: readonly Par[]): number {
  return pares.filter((p) => p.veredicto === 'difiere'
    || (p.veredicto === 'solo_tecleado')
    || (p.veredicto === 'solo_suite' && !!p.suite?.genera)).length;
}

export function sumaTecleada(pares: readonly Par[]): number {
  return pesos(pares.reduce((s, p) => s + cent(p.tecleado?.amount ?? 0), 0));
}
