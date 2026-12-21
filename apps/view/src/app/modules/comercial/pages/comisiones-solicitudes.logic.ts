import type { CommissionLine, ExplicacionRD, MotivoDiferenciaRD } from '../comercial.service';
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

/** Un renglón pide explicación si difiere o si sólo está de un lado (y del lado de la Suite, sólo si cobra). */
export function pideExplicacion(p: Par): boolean {
  return p.veredicto === 'difiere'
    || p.veredicto === 'solo_tecleado'
    || (p.veredicto === 'solo_suite' && !!p.suite?.genera);
}

/** Cuántos renglones piden una explicación: los que difieren y los que sólo están de un lado. */
export function porExplicar(pares: readonly Par[]): number {
  return pares.filter(pideExplicacion).length;
}

export function sumaTecleada(pares: readonly Par[]): number {
  return pesos(pares.reduce((s, p) => s + cent(p.tecleado?.amount ?? 0), 0));
}

/**
 * `[RD.C2.5]` La llave con que se guarda la explicación de un renglón: la ruta si tiene lado de la
 * Suite (la ruta no cambia aunque cambie el emparejamiento), y si no, la solicitud y el renglón
 * tecleados.
 */
export function claveDeRenglon(p: Par, proofId: string | null): string {
  if (p.suite) return `r:${p.suite.route_code}`;
  return `t:${proofId ?? '-'}:${p.tecleado?.line_no ?? '-'}`;
}

/** Lo que la Suite pagaría en ese renglón, en pesos (cero si no genera), o null si no hay lado de la Suite. */
export function montoSuite(p: Par): number | null {
  return p.suite ? pesos(efectivo(p.suite)) : null;
}

/**
 * `[RD.C2.5]` Si la explicación guardada todavía es la de este renglón: se guardó con dos montos, y
 * si la corrida o lo tecleado cambiaron, ya explica otra diferencia. Se dice; no se da por explicada.
 */
export function explicacionVigente(p: Par, e: ExplicacionRD | undefined): 'vigente' | 'otros_montos' | null {
  if (!e || !e.reason_code) return null;
  const igual = (a: number | string | null, b: number | null) =>
    (a == null && b == null) || (a != null && b != null && cent(Number(a)) === cent(b));
  return igual(e.suite_amount, montoSuite(p)) && igual(e.typed_amount, p.tecleado?.amount ?? null) ? 'vigente' : 'otros_montos';
}

/** `[RD.C2.5]` Los motivos, en el orden en que se ofrecen, con su texto en pantalla. */
export const MOTIVOS_RD: readonly { value: MotivoDiferenciaRD; label: string }[] = [
  { value: 'other_deduction', label: 'Se descuenta otra cantidad (nómina u otra)' },
  { value: 'different_person', label: 'Se le pagó a otra persona' },
  { value: 'typing_error', label: 'Error al teclear' },
  { value: 'suite_error', label: 'La Suite lo calcula mal' },
  { value: 'not_in_suite', label: 'La Suite no la calcula' },
  { value: 'rounding', label: 'Redondeo' },
  { value: 'other', label: 'Otra razón (escribe cuál)' },
];

export function motivoTxt(m: MotivoDiferenciaRD | null | undefined): string {
  return MOTIVOS_RD.find((x) => x.value === m)?.label ?? '—';
}

/** `[RD.C2.6]` Con qué sucursal, proyectos y departamentos se tecleó una solicitud (sin repetir, en orden). */
export interface DestinoTecleado { sucursal: string | null; proyectos: string[]; departamentos: string[] }

export function destinoTecleado(t: {
  sucursal: string | null;
  renglones: readonly { project_code: string | null; department_code: string | null }[];
}): DestinoTecleado {
  const uno = (xs: (string | null)[]) => [...new Set(xs.map((x) => (x ?? '').trim()).filter(Boolean))].sort();
  return {
    sucursal: (t.sucursal ?? '').trim() || null,
    proyectos: uno(t.renglones.map((r) => r.project_code)),
    departamentos: uno(t.renglones.map((r) => r.department_code)),
  };
}

/**
 * `[RD.C2.6]` La regla frente a lo que se tecleó: qué no coincide, en palabras. Vacío = coincide.
 * `null` si falta uno de los dos lados (sin regla o sin pareja): no se puede decir nada.
 */
export function difiereDelDestino(
  d: { sucursal: string; project_code: string; department_code: string } | null | undefined,
  t: DestinoTecleado | null | undefined,
): string[] | null {
  if (!d || !t) return null;
  const no: string[] = [];
  if (t.sucursal !== d.sucursal) no.push('la sucursal');
  if (t.proyectos.length !== 1 || t.proyectos[0] !== d.project_code) no.push('el proyecto');
  if (t.departamentos.length !== 1 || t.departamentos[0] !== d.department_code) no.push('el departamento');
  return no;
}
