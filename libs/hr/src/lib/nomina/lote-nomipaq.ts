/**
 * `[NE.4.3]` R3b · C1 — **EL LOTE DE LA SEMANA PARA NOMIPAQ**: qué renglones saldrían listos y
 * cuáles se detienen, y por qué. Puro: no lee la base ni escribe nada.
 *
 * Ficha del frente NE, §0 (R3 partida en R3a, R3b y R3c). El lote es el lado de la Suite de la
 * prenómina (`esperadasDeLaSuite`, la misma regla: aquí no se vuelve a decidir qué clave le toca a
 * un día). Lo que agrega es si cada renglón ya se puede mandar:
 *
 *  · **`regla_propuesta`**: la clave sale de una regla del mapa que RH todavía no confirma. La
 *    Suite la propuso; mandarla sería mandar una adivinanza.
 *  · **`falta_folio_imss`**: el renglón sale de una incapacidad, maternidad o riesgo de trabajo y
 *    alguna de esas incidencias de ese día no tiene su folio del IMSS (R3a). NomiPAQ cuelga el día
 *    de una tarjeta con folio; sin él no hay a dónde colgarlo. Si fue una cita médica, no es una
 *    incapacidad del IMSS: se corrige el tipo, no se inventa un folio.
 *
 * Quien no entra al lote no se esconde: sin persona en la Suite (`sin_puente`) o sin días medidos
 * (`sin_reloj`) se cuenta aparte, y un tipo sin equivalente en el mapa también.
 *
 * ⭐ **Invariante (ley 4):** cada clave que la Suite espera cae en exactamente un renglón del lote,
 * listo o detenido. `resumenDelLote` lo comprueba (`cierra`).
 */
import { TIPOS_CON_FOLIO_IMSS } from '../attendance/logic/folio-imss';
import {
  diasDelPeriodo, esperadasDeLaSuite,
  type DiaDeLaSuite, type MapaDeIncidencia, type SinMapa,
} from './prenomina';

export interface ReglaDelLote extends MapaDeIncidencia {
  readonly estado: 'propuesto' | 'confirmado';
}

export type MotivoDetenido = 'regla_propuesta' | 'falta_folio_imss';

/** Una incidencia de la Suite que toca un día, con su folio del IMSS si lo tiene. */
export interface IncidenciaDelDia {
  readonly id: string;
  readonly folio: string | null;
  readonly caso: string | null;
  /** La plaza de checado de la incidencia, para abrirla en Incidencias. */
  readonly sitio?: string | null;
}

export interface RenglonDelLote {
  readonly fecha: string;
  readonly clave: string;
  /** De qué tipo de la Suite sale la clave. */
  readonly desde: string;
  /** Las incidencias de ese tipo en ese día (vacío si sale del día sin checar). */
  readonly incidencias: readonly string[];
  readonly folio: string | null;
  readonly caso: string | null;
  /** La primera incidencia de ese día que no tiene folio, para ir a agregárselo. */
  readonly sinFolio: { readonly id: string; readonly sitio: string | null } | null;
  /** Por qué no se puede mandar todavía; vacío = listo. Van todos, para resolverlos a la vez. */
  readonly motivos: readonly MotivoDetenido[];
}

export interface LoteDePersona {
  readonly renglones: readonly RenglonDelLote[];
  readonly sinEquivalente: readonly SinMapa[];
  readonly diasSinMedir: readonly string[];
}

/** La regla que dio la clave de un tipo en una fecha (la misma búsqueda que `claveVigente`). */
function reglaVigente(mapa: readonly ReglaDelLote[], tipo: string, fecha: string): ReglaDelLote | undefined {
  return mapa.find((m) => m.suiteKind === tipo && m.validFrom <= fecha && (m.validTo === null || fecha <= m.validTo));
}

/**
 * El lote de una persona en una semana. `incidenciasDe(fecha, tipo)` devuelve las incidencias de ese
 * tipo que tocan ese día (el servicio las indexa desde el cálculo de asistencia).
 */
export function loteDePersona(p: {
  desde: string;
  hasta: string;
  dias: readonly DiaDeLaSuite[];
  mapa: readonly ReglaDelLote[];
  incidenciasDe: (fecha: string, tipo: string) => readonly IncidenciaDelDia[];
}): LoteDePersona {
  const periodo = diasDelPeriodo(p.desde, p.hasta);
  const enPeriodo = new Set(periodo);
  const medidos = p.dias.filter((d) => enPeriodo.has(d.fecha) && d.estado !== 'sin_dato');
  const conDato = new Set(medidos.map((d) => d.fecha));
  const { esperadas, sinMapa } = esperadasDeLaSuite(medidos, p.mapa);

  const renglones = esperadas.map((e): RenglonDelLote => {
    const regla = reglaVigente(p.mapa, e.desde, e.fecha);
    const inc = p.incidenciasDe(e.fecha, e.desde);
    const pideFolio = TIPOS_CON_FOLIO_IMSS.has(e.desde);
    const sinFolio = pideFolio && (inc.length === 0 || inc.some((i) => !i.folio));
    const conFolio = pideFolio ? inc.find((i) => i.folio) : undefined;
    const falta = pideFolio ? inc.find((i) => !i.folio) : undefined;
    return {
      fecha: e.fecha,
      clave: e.clave,
      desde: e.desde,
      incidencias: inc.map((i) => i.id),
      folio: conFolio?.folio ?? null,
      caso: conFolio?.caso ?? null,
      sinFolio: falta ? { id: falta.id, sitio: falta.sitio ?? null } : null,
      motivos: [
        ...(regla?.estado !== 'confirmado' ? (['regla_propuesta'] as const) : []),
        ...(sinFolio ? (['falta_folio_imss'] as const) : []),
      ],
    };
  });
  renglones.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));
  return { renglones, sinEquivalente: sinMapa, diasSinMedir: periodo.filter((f) => !conDato.has(f)) };
}

export type EstadoEnElLote = 'en_lote' | 'sin_puente' | 'sin_reloj';

export interface ResumenDelLote {
  readonly renglones: number;
  readonly listos: number;
  /** Renglones con al menos un motivo. Un renglón con dos motivos cuenta en los dos de `porMotivo`. */
  readonly detenidos: number;
  readonly porMotivo: Readonly<Record<MotivoDetenido, number>>;
  readonly sinEquivalente: number;
  readonly personas: Readonly<Record<EstadoEnElLote, number>>;
  /** Personas con al menos un renglón detenido o un tipo sin equivalente. */
  readonly personasDetenidas: number;
  /** Ley 4: cada clave esperada quedó en un solo renglón, listo o detenido. */
  readonly cierra: boolean;
}

export function resumenDelLote(
  personas: ReadonlyArray<{ estado: EstadoEnElLote; lote: LoteDePersona | null }>,
  esperadas: number,
): ResumenDelLote {
  const porMotivo: Record<MotivoDetenido, number> = { regla_propuesta: 0, falta_folio_imss: 0 };
  const porEstado: Record<EstadoEnElLote, number> = { en_lote: 0, sin_puente: 0, sin_reloj: 0 };
  let renglones = 0;
  let listos = 0;
  let detenidos = 0;
  let sinEquivalente = 0;
  let personasDetenidas = 0;
  for (const p of personas) {
    porEstado[p.estado]++;
    if (!p.lote) continue;
    let detenida = p.lote.sinEquivalente.length > 0;
    sinEquivalente += p.lote.sinEquivalente.length;
    for (const r of p.lote.renglones) {
      renglones++;
      for (const m of r.motivos) porMotivo[m]++;
      if (r.motivos.length) {
        detenidos++;
        detenida = true;
      } else listos++;
    }
    if (detenida) personasDetenidas++;
  }
  return {
    renglones, listos, detenidos, porMotivo, sinEquivalente, personas: porEstado, personasDetenidas,
    cierra: renglones === esperadas && listos + detenidos === renglones,
  };
}
