/**
 * `[NE.4.2]` R2 · C1 — **LA PRENÓMINA EN SOMBRA**: qué incidencias mandaría la Suite a NomiPAQ
 * para una semana de pago, y en qué coincide con lo que RH tecleó a mano.
 *
 * Ficha firmada por Edgar el 2026-12-16 (doc del frente NE, §12). En sombra: **no escribe nada**,
 * ni en la Suite ni en NomiPAQ. Sirve para medir, semana contra semana, si lo que la Suite sabe
 * de asistencia alcanza para dejar de teclear.
 *
 * ── Las dos puntas ──────────────────────────────────────────────────────────────────────────
 *  · **La Suite**: los días de cada persona tal como los calcula `/rh/asistencia`
 *    (`calcularAsistencia`, el mismo cálculo que el cierre de semana) con sus incidencias
 *    calificadas. De ahí sale, por día, la clave que NomiPAQ esperaría.
 *  · **El testigo**: la tarjeta de incidencias de NomiPAQ de esa semana
 *    (`contpaqi_ods.v_nomipaq_incidencia`), un renglón por persona, día y clave. Es lo que RH
 *    capturó: no lo dicta este código (ley 16).
 *
 * ── Qué clave le toca a cada cosa (ley 5) ───────────────────────────────────────────────────
 * Lo dice `hr.payroll_incidence_map`, con dueño (RH) y vigencia; aquí no hay una sola clave
 * escrita. Un tipo de la Suite SIN renglón en el mapa no se adivina: se declara `sin_mapa`. Un
 * renglón con clave `null` dice «esto no va a NomiPAQ» (un descanso, un horario distinto).
 * El día laboral sin checada y sin justificante es el tipo `falta_reloj`, que también se mapea.
 *
 * ⭐ **Invariante (ley 4):** cada renglón del testigo cae en exactamente un renglón del resultado
 * (`coincide` o `solo_nomipaq`), y cada clave que la Suite espera también (`coincide` o
 * `solo_suite`). `cuadra` lo comprueba; si da `false`, el resultado no se publica como bueno.
 */
import type {
  HrClavePrenominaDto, HrEstadoDia, HrEstadoPrenomina, HrPersonaPrenominaDto, HrPrenominaSombraDto,
} from '@megadulces/contracts';

/** El tipo con que se mapea el día laboral sin checada ni justificante. */
export const FALTA_DEL_RELOJ = 'falta_reloj';

export interface MapaDeIncidencia {
  /** Tipo de incidencia de la Suite (`vacaciones`, `incapacidad`…) o `falta_reloj`. */
  readonly suiteKind: string;
  /** Clave de NomiPAQ (`FINJ`, `VAC`…). `null` = ese tipo no se manda a NomiPAQ. */
  readonly nomipaqCode: string | null;
  readonly validFrom: string;
  readonly validTo: string | null;
}

/** Un día de la persona según la Suite. */
export interface DiaDeLaSuite {
  readonly fecha: string;
  readonly estado: HrEstadoDia;
  /** Los tipos de incidencia calificada que tocan ese día. */
  readonly incidencias: readonly string[];
}

/** Un renglón de la tarjeta de incidencias de NomiPAQ. */
export interface IncidenciaDeNomipaq {
  readonly fecha: string;
  readonly clave: string;
}

export type ResultadoDeRenglon = 'coincide' | 'solo_suite' | 'solo_nomipaq';

export interface RenglonDePrenomina {
  readonly fecha: string;
  readonly clave: string;
  readonly resultado: ResultadoDeRenglon;
  /** De qué tipo de la Suite sale la clave; `null` en `solo_nomipaq`. */
  readonly desde: string | null;
  /**
   * En `solo_nomipaq`: la Suite no pudo medir ese día (sin datos del reloj ese día, o la persona
   * no tiene días en la Suite). No es una contradicción, es un hueco: se cuenta aparte.
   */
  readonly sinMedir: boolean;
}

/** Un tipo de la Suite que el mapa no conoce: no se adivina su clave. */
export interface SinMapa {
  readonly fecha: string;
  readonly suiteKind: string;
}

export interface PrenominaDePersona {
  readonly renglones: readonly RenglonDePrenomina[];
  readonly sinMapa: readonly SinMapa[];
  /** Días del periodo que la Suite no pudo medir (`sin_dato`, o que no trae). */
  readonly diasSinMedir: readonly string[];
  /** `true` si no hay ni una clave en desacuerdo ni un tipo sin mapa. */
  readonly cuadra: boolean;
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** La clave vigente para un tipo en una fecha. `undefined` = el mapa no lo conoce. */
export function claveVigente(
  mapa: readonly MapaDeIncidencia[],
  suiteKind: string,
  fecha: string,
): string | null | undefined {
  const r = mapa.find((m) => m.suiteKind === suiteKind && m.validFrom <= fecha && (m.validTo === null || fecha <= m.validTo));
  return r === undefined ? undefined : r.nomipaqCode;
}

/** Los días de un periodo, inclusivo, como `YYYY-MM-DD`. */
export function diasDelPeriodo(desde: string, hasta: string): string[] {
  if (!FECHA.test(desde) || !FECHA.test(hasta) || hasta < desde) return [];
  const out: string[] = [];
  const d = new Date(`${desde}T12:00:00Z`);
  for (let f = desde; f <= hasta; ) {
    out.push(f);
    d.setUTCDate(d.getUTCDate() + 1);
    f = d.toISOString().slice(0, 10);
    if (out.length > 31) break;
  }
  return out;
}

/** Un día que la persona trabajó (con marcas): en otra plaza no puede ser falta. */
const TRABAJADO: ReadonlySet<HrEstadoDia> = new Set(['a_tiempo', 'absorbido', 'retardo', 'marca_faltante']);

/** Cuánto pesa un estado al fundir dos plazas: gana lo que dice MÁS sobre el día. */
function peso(e: HrEstadoDia): number {
  if (TRABAJADO.has(e)) return 4;
  if (e === 'justificado') return 3;
  if (e === 'descanso') return 2;
  if (e === 'falta') return 1;
  return 0; // sin_dato
}

/**
 * Funde los días de una persona que checa en más de una plaza: por fecha, el estado que dice más
 * (trabajó > justificado > descanso > falta > sin dato) y la unión de sus incidencias. Así una
 * falta en una plaza no tapa que trabajó en otra.
 */
export function fundeDias(listas: ReadonlyArray<readonly DiaDeLaSuite[]>): DiaDeLaSuite[] {
  const porFecha = new Map<string, { estado: HrEstadoDia; incidencias: Set<string> }>();
  for (const lista of listas) {
    for (const d of lista) {
      const ya = porFecha.get(d.fecha);
      if (!ya) {
        porFecha.set(d.fecha, { estado: d.estado, incidencias: new Set(d.incidencias) });
        continue;
      }
      if (peso(d.estado) > peso(ya.estado)) ya.estado = d.estado;
      for (const i of d.incidencias) ya.incidencias.add(i);
    }
  }
  return [...porFecha.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([fecha, v]) => ({ fecha, estado: v.estado, incidencias: [...v.incidencias].sort() }));
}

/**
 * Lo que la Suite mandaría a NomiPAQ por día: una clave por tipo mapeado (sin repetir la misma
 * clave en el mismo día). La `falta_reloj` sólo cuenta si ninguna incidencia de ese día ya
 * produjo una clave: una falta con su incidencia de falta injustificada es UNA falta, no dos.
 */
export function esperadasDeLaSuite(
  dias: readonly DiaDeLaSuite[],
  mapa: readonly MapaDeIncidencia[],
): { esperadas: Array<{ fecha: string; clave: string; desde: string }>; sinMapa: SinMapa[] } {
  const esperadas: Array<{ fecha: string; clave: string; desde: string }> = [];
  const sinMapa: SinMapa[] = [];
  for (const d of dias) {
    const claves = new Map<string, string>();
    for (const tipo of d.incidencias) {
      const c = claveVigente(mapa, tipo, d.fecha);
      if (c === undefined) sinMapa.push({ fecha: d.fecha, suiteKind: tipo });
      else if (c !== null && !claves.has(c)) claves.set(c, tipo);
    }
    if (d.estado === 'falta' && claves.size === 0) {
      const c = claveVigente(mapa, FALTA_DEL_RELOJ, d.fecha);
      if (c === undefined) sinMapa.push({ fecha: d.fecha, suiteKind: FALTA_DEL_RELOJ });
      else if (c !== null) claves.set(c, FALTA_DEL_RELOJ);
    }
    for (const [clave, desde] of claves) esperadas.push({ fecha: d.fecha, clave, desde });
  }
  return { esperadas, sinMapa };
}

/**
 * Compara una persona en un periodo. `dias = null` quiere decir que la Suite no tiene a esa
 * persona en ningún reloj: todo lo de NomiPAQ queda `solo_nomipaq` y `sinMedir`.
 */
export function prenominaDePersona(p: {
  desde: string;
  hasta: string;
  dias: readonly DiaDeLaSuite[] | null;
  testigo: readonly IncidenciaDeNomipaq[];
  mapa: readonly MapaDeIncidencia[];
}): PrenominaDePersona {
  const periodo = diasDelPeriodo(p.desde, p.hasta);
  const enPeriodo = new Set(periodo);
  const dias = (p.dias ?? []).filter((d) => enPeriodo.has(d.fecha));
  const medidos = new Set(dias.filter((d) => d.estado !== 'sin_dato').map((d) => d.fecha));
  const diasSinMedir = periodo.filter((f) => !medidos.has(f));

  const { esperadas, sinMapa } = esperadasDeLaSuite(dias.filter((d) => d.estado !== 'sin_dato'), p.mapa);
  const llave = (f: string, c: string) => `${f}|${c}`;
  const delTestigo = new Set<string>();
  for (const t of p.testigo) if (enPeriodo.has(t.fecha)) delTestigo.add(llave(t.fecha, t.clave));

  const renglones: RenglonDePrenomina[] = [];
  const vistos = new Set<string>();
  for (const e of esperadas) {
    const k = llave(e.fecha, e.clave);
    vistos.add(k);
    renglones.push({
      fecha: e.fecha, clave: e.clave, desde: e.desde, sinMedir: false,
      resultado: delTestigo.has(k) ? 'coincide' : 'solo_suite',
    });
  }
  for (const k of delTestigo) {
    if (vistos.has(k)) continue;
    const [fecha, clave] = k.split('|');
    renglones.push({ fecha, clave, desde: null, resultado: 'solo_nomipaq', sinMedir: !medidos.has(fecha) });
  }
  renglones.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));

  const cuadra = sinMapa.length === 0 && renglones.every((r) => r.resultado === 'coincide');
  return { renglones, sinMapa, diasSinMedir, cuadra };
}

/** El resumen de la semana. `cierra` es la ley 4: ningún renglón del testigo se pierde. */
export function resumenDeSombra(personas: readonly HrPersonaPrenominaDto[], testigo: number, plazas: number): HrPrenominaSombraDto['resumen'] {
  const porClave = new Map<string, HrClavePrenominaDto>();
  const sinMapa = new Map<string, number>();
  let coincide = 0, soloSuite = 0, soloNomipaq = 0, soloNomipaqSinMedir = 0;
  for (const p of personas) {
    for (const r of p.renglones) {
      const c = porClave.get(r.clave) ?? { clave: r.clave, coincide: 0, soloSuite: 0, soloNomipaq: 0 };
      if (r.resultado === 'coincide') { coincide++; c.coincide++; }
      else if (r.resultado === 'solo_suite') { soloSuite++; c.soloSuite++; }
      else { soloNomipaq++; c.soloNomipaq++; if (r.sinMedir) soloNomipaqSinMedir++; }
      porClave.set(r.clave, c);
    }
    for (const s of p.sinMapa) sinMapa.set(s.tipo, (sinMapa.get(s.tipo) ?? 0) + 1);
  }
  const cuenta = (e: HrEstadoPrenomina) => personas.filter((p) => p.estado === e).length;
  return {
    personas: personas.length,
    cuadran: cuenta('cuadra'),
    difieren: cuenta('difiere'),
    sinPuente: cuenta('sin_puente'),
    sinReloj: cuenta('sin_reloj'),
    testigo,
    coincide,
    soloSuite,
    soloNomipaq,
    soloNomipaqSinMedir,
    cierra: testigo === coincide + soloNomipaq,
    porClave: [...porClave.values()].sort((a, b) => a.clave.localeCompare(b.clave)),
    sinMapa: [...sinMapa.entries()].map(([tipo, dias]) => ({ tipo, dias })).sort((a, b) => b.dias - a.dias),
    plazas,
  };
}
