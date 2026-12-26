/**
 * `[RD.C1.5]` / `[RD.C1.7]` **Lo que la Suite pone en las solicitudes de gasto de una catorcena**, armado con
 * las líneas de la corrida. Una sola pieza (ley 9): la pantalla de ensayo la pinta y el servidor la usa para
 * generar las solicitudes al autorizar. Funciones puras.
 *
 * ⛔ Una solicitud por zona y tipo (ruta directa o vecinal), con un renglón por chofer. Los supervisores van
 * aparte y sin solicitud: hoy no se sabe por dónde se les paga.
 */

export type FamiliaDeSolicitud = 'ruta_directa' | 'vecinal';

/** Lo mínimo de una línea de la corrida que hace falta para agrupar. */
export interface LineaParaSolicitud {
  route_code: string;
  zona?: string | null;
  beneficiario?: string | null;
  beneficiario_nombre?: string | null;
  a_pagar?: number | string | null;
  motivo_no_pago?: string | null;
}

/** Un renglón de la solicitud. Se listan TODAS las rutas del grupo, también las que no generan renglón. */
export interface RenglonDeComision {
  route_code: string;
  persona: string | null;
  /** Lo que el motor dice a pagar, en pesos con centavos, sin impuestos. */
  monto: number;
  /** Sólo genera renglón si hay a quién pagarle y algo que pagar. */
  genera: boolean;
  /** Por qué no genera, en palabras, o null si genera. */
  porQueNo: string | null;
}

export interface SolicitudDeComision {
  /** `zona|familia`: la misma clave con que se guardan el cotejo y el destino. */
  clave: string;
  zona: string;
  familia: FamiliaDeSolicitud;
  renglones: RenglonDeComision[];
  /** La suma de los renglones que SÍ se generan. */
  total: number;
  /** Cuántos renglones se generan. */
  generados: number;
}

export interface SupervisorDeComision { persona: string; monto: number; rutas: string[] }

export interface SolicitudesDeLaCorrida {
  solicitudes: SolicitudDeComision[];
  supervisores: SupervisorDeComision[];
  totalSupervisores: number;
  /** Rutas que el motor dejó fuera del cálculo (no son camión, sin tipo declarado). */
  fuera: number;
}

/** Un código vecinal de Kepler (`2V001`). */
const VECINAL = /^[0-9]V[0-9]/i;
const cent = (n: unknown): number => Math.round((Number(n) || 0) * 100);
const pesos = (c: number): number => c / 100;
const porRuta = (a: string, b: string) => a.localeCompare(b, 'es', { numeric: true });

export function familiaDeRuta(routeCode: string): FamiliaDeSolicitud {
  return VECINAL.test(routeCode) ? 'vecinal' : 'ruta_directa';
}

/** Las que el motor no cuenta como parte de la comisión: no van ni a la solicitud ni a la comparación. */
function estaFuera(l: LineaParaSolicitud): boolean {
  const m = l.motivo_no_pago ?? '';
  return m.startsWith('fuera') || m === 'tipo_sin_declarar';
}

export function solicitudesDeLaCorrida(lines: readonly LineaParaSolicitud[]): SolicitudesDeLaCorrida {
  const grupos = new Map<string, { zona: string; familia: FamiliaDeSolicitud; renglones: RenglonDeComision[] }>();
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
    const familia = familiaDeRuta(l.route_code);
    const zona = (l.zona ?? '').trim() || 'Sin zona';
    const clave = `${zona}|${familia}`;
    const g = grupos.get(clave) ?? { zona, familia, renglones: [] };
    const porQueNo = !persona ? 'sin chofer en el padrón' : c <= 0 ? 'no cobra esta catorcena' : null;
    g.renglones.push({ route_code: l.route_code, persona, monto: pesos(c), genera: porQueNo === null, porQueNo });
    grupos.set(clave, g);
  }

  const solicitudes: SolicitudDeComision[] = [...grupos.entries()].map(([clave, g]) => {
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
