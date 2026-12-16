import type {
  HrEstadoPrenomina, HrPersonaPrenominaDto, HrPrenominaSombraDto, HrRenglonPrenominaDto, HrResultadoPrenomina,
} from '@megadulces/contracts';
import { fechaEnPalabras } from './cheques-nomina-formato';

/**
 * `[NE.4.2]` R2 · C3 — lo que la pantalla «Prenómina contra NomiPAQ» dice en palabras. Funciones
 * puras: la pantalla no decide nada, sólo muestra lo que el servidor comparó.
 */

/** Qué grupo de personas se ve. `todas` no esconde a nadie. */
export type VistaPrenomina = 'difieren' | 'sin_reloj' | 'sin_puente' | 'cuadran' | 'todas';

const VISTA_DE_ESTADO: Record<HrEstadoPrenomina, Exclude<VistaPrenomina, 'todas'>> = {
  difiere: 'difieren', sin_reloj: 'sin_reloj', sin_puente: 'sin_puente', cuadra: 'cuadran',
};

export function esVista(v: string | null | undefined): v is VistaPrenomina {
  return v === 'difieren' || v === 'sin_reloj' || v === 'sin_puente' || v === 'cuadran' || v === 'todas';
}

/** El estado de una persona, con palabra (regla 9: sin color). */
export function estadoEnPalabras(e: HrEstadoPrenomina): string {
  switch (e) {
    case 'cuadra': return 'Cuadra';
    case 'difiere': return 'Difiere';
    case 'sin_reloj': return 'Sin checador';
    case 'sin_puente': return 'Sin persona en la Suite';
  }
}

export function iconoDeEstado(e: HrEstadoPrenomina): string {
  switch (e) {
    case 'cuadra': return 'pi pi-check';
    case 'difiere': return 'pi pi-exclamation-circle';
    case 'sin_reloj': return 'pi pi-clock';
    case 'sin_puente': return 'pi pi-user-minus';
  }
}

/** De qué lado está una incidencia de un día. */
export function resultadoEnPalabras(r: Pick<HrRenglonPrenominaDto, 'resultado'>): string {
  const porResultado: Record<HrResultadoPrenomina, string> = {
    coincide: 'En las dos',
    solo_suite: 'Sólo en la Suite',
    solo_nomipaq: 'Sólo en NomiPAQ',
  };
  return porResultado[r.resultado];
}

/** Por qué alguien no tiene persona en la Suite (los mismos motivos que la cola del puente). */
export function motivoSinPuenteEnPalabras(m: string | null | undefined): string {
  switch (m) {
    case 'sin-candidato': return 'Nadie se llama así en la Suite';
    case 'ambiguo': return 'Varias personas se llaman así';
    case 'solo-baja': return 'En la Suite está de baja';
    case 'choque': return 'Su código ya es de otra persona';
    case 'juicio': return 'Hay que revisarlo';
    default: return 'Sin persona en la Suite';
  }
}

export interface ConteoDePersona {
  coincide: number;
  soloSuite: number;
  soloNomipaq: number;
  /** De `soloNomipaq`, los que caen en un día que la Suite no midió. */
  sinMedir: number;
}

export function conteoDePersona(p: Pick<HrPersonaPrenominaDto, 'renglones'>): ConteoDePersona {
  const c: ConteoDePersona = { coincide: 0, soloSuite: 0, soloNomipaq: 0, sinMedir: 0 };
  for (const r of p.renglones) {
    if (r.resultado === 'coincide') c.coincide++;
    else if (r.resultado === 'solo_suite') c.soloSuite++;
    else { c.soloNomipaq++; if (r.sinMedir) c.sinMedir++; }
  }
  return c;
}

/** El renglón de la tabla de personas: la persona y sus conteos, con campos planos para ordenar. */
export interface FilaDePersona extends ConteoDePersona {
  persona: HrPersonaPrenominaDto;
  codigo: string;
  nombre: string;
  /** Las plazas de checado, por nombre. */
  plazas: string;
}

export function filasDePersonas(
  personas: readonly HrPersonaPrenominaDto[], nombresDePlaza: ReadonlyMap<string, string>,
): FilaDePersona[] {
  return personas.map((p) => ({
    persona: p,
    codigo: p.codigo,
    nombre: p.nombre,
    plazas: p.plazas.map((z) => nombresDePlaza.get(z) ?? z).join(', '),
    ...conteoDePersona(p),
  }));
}

/**
 * Primero donde más se contradicen (Q.3): lo que está de un solo lado en un día que la Suite sí
 * midió. Lo que cae en un día sin medir es un hueco y pesa después. A igual desacuerdo, por nombre.
 */
export function ordenarFilas(filas: readonly FilaDePersona[]): FilaDePersona[] {
  const contradice = (f: FilaDePersona) => f.soloSuite + f.soloNomipaq - f.sinMedir;
  const desacuerdo = (f: FilaDePersona) => f.soloSuite + f.soloNomipaq;
  return [...filas].sort((a, b) =>
    contradice(b) - contradice(a) || desacuerdo(b) - desacuerdo(a) || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Las personas de una vista y, si se eligió, sólo las que tienen esa clave en algún día. */
export function filtrarFilas(filas: readonly FilaDePersona[], vista: VistaPrenomina, clave: string | null): FilaDePersona[] {
  return filas.filter((f) =>
    (vista === 'todas' || VISTA_DE_ESTADO[f.persona.estado] === vista)
    && (!clave || f.persona.renglones.some((r) => r.clave === clave)));
}

export function cuentaPorVista(personas: readonly Pick<HrPersonaPrenominaDto, 'estado'>[]): Record<VistaPrenomina, number> {
  const c: Record<VistaPrenomina, number> = { difieren: 0, sin_reloj: 0, sin_puente: 0, cuadran: 0, todas: personas.length };
  for (const p of personas) c[VISTA_DE_ESTADO[p.estado]]++;
  return c;
}

/**
 * La lectura de la semana en una línea, con las palabras de RH (regla 15, Q.2): de lo que se tecleó
 * en NomiPAQ, en cuánto coincide la Suite; y de lo que sólo tiene NomiPAQ, cuánto es un día que la
 * Suite no pudo medir (un hueco, no una contradicción).
 */
export function lecturaDeLaSemana(r: HrPrenominaSombraDto['resumen']): string {
  if (!r.testigo) return 'No se tecleó ninguna incidencia en NomiPAQ esta semana.';
  const base = `De ${r.testigo} ${r.testigo === 1 ? 'incidencia tecleada' : 'incidencias tecleadas'} en NomiPAQ, la Suite coincide en ${r.coincide}.`;
  if (!r.soloNomipaq) return base;
  return `${base} De las ${r.soloNomipaq} que sólo tiene NomiPAQ, ${r.soloNomipaqSinMedir} caen en días que la Suite no midió.`;
}

export interface FilaDeClave {
  clave: string;
  nombre: string;
  coincide: number;
  soloSuite: number;
  soloNomipaq: number;
}

/** El cruce por tipo de incidencia, con el nombre que le da NomiPAQ; la de más desacuerdo primero. */
export function filasDeClave(
  r: HrPrenominaSombraDto['resumen'], nombres: ReadonlyMap<string, string>,
): FilaDeClave[] {
  return r.porClave
    .map((c) => ({ ...c, nombre: nombres.get(c.clave) ?? c.clave }))
    .sort((a, b) => (b.soloSuite + b.soloNomipaq) - (a.soloSuite + a.soloNomipaq) || a.clave.localeCompare(b.clave));
}

/** La suma de los tres lados, de las claves o de las personas que se ven (el renglón de total). */
export function totalDeClaves(
  filas: ReadonlyArray<Pick<FilaDeClave, 'coincide' | 'soloSuite' | 'soloNomipaq'>>,
): Omit<FilaDeClave, 'clave' | 'nombre'> {
  return filas.reduce((t, f) => ({
    coincide: t.coincide + f.coincide, soloSuite: t.soloSuite + f.soloSuite, soloNomipaq: t.soloNomipaq + f.soloNomipaq,
  }), { coincide: 0, soloSuite: 0, soloNomipaq: 0 });
}

export interface RenglonDelDia {
  clave: string;
  incidencia: string;
  lado: string;
  /** De qué sale en la Suite («Vacaciones», «Día sin checar»), o `null` si sólo la trae NomiPAQ. */
  enLaSuite: string | null;
  sinMedir: boolean;
  resultado: HrResultadoPrenomina;
}

export interface DiaDePersona {
  fecha: string;
  etiqueta: string;
  renglones: RenglonDelDia[];
}

/** Los días de una persona, en orden, cada uno con sus incidencias de un lado y del otro. */
export function diasDePersona(
  p: Pick<HrPersonaPrenominaDto, 'renglones'>, nombresDeClave: ReadonlyMap<string, string>, nombresDeTipo: ReadonlyMap<string, string>,
): DiaDePersona[] {
  const porFecha = new Map<string, RenglonDelDia[]>();
  for (const r of p.renglones) {
    const l = porFecha.get(r.fecha) ?? [];
    l.push({
      clave: r.clave,
      incidencia: nombresDeClave.get(r.clave) ?? r.clave,
      lado: resultadoEnPalabras(r),
      enLaSuite: r.desde ? (nombresDeTipo.get(r.desde) ?? 'Otra incidencia') : null,
      sinMedir: r.sinMedir,
      resultado: r.resultado,
    });
    porFecha.set(r.fecha, l);
  }
  return [...porFecha.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fecha, renglones]) => ({ fecha, etiqueta: fechaEnPalabras(fecha), renglones }));
}

/** «Del sábado 5 de diciembre al viernes 11 de diciembre». */
export function semanaEnPalabras(periodo: { desde: string; hasta: string } | null | undefined): string {
  if (!periodo) return '—';
  return `Del ${fechaEnPalabras(periodo.desde)} al ${fechaEnPalabras(periodo.hasta)}`;
}

export function opcionesDeSemana(semanas: readonly string[]): Array<{ label: string; value: string }> {
  return semanas.map((s) => ({ label: fechaEnPalabras(s), value: s }));
}

/** Un `Map` de los pares que manda el servidor (`clave → nombre`, `plaza → nombre`…). */
export function mapaDe<K extends string, V extends string>(
  pares: ReadonlyArray<Record<K | V, string>> | null | undefined, k: K, v: V,
): Map<string, string> {
  return new Map((pares ?? []).map((x) => [x[k], x[v]]));
}
