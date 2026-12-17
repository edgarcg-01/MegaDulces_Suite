/**
 * `[NE.4.1]` / `[NE.4.2]` — la prenómina en sombra: qué incidencias mandaría la Suite a NomiPAQ
 * para una semana de pago (sábado a viernes) y en qué coincide con lo que RH tecleó.
 * Sólo lee. `GET /hr/nomina/prenomina/sombra?viernes=YYYY-MM-DD`.
 */

/** Cómo quedó cada renglón (persona, día, clave de NomiPAQ). */
export type HrResultadoPrenomina = 'coincide' | 'solo_suite' | 'solo_nomipaq';

/**
 * - `cuadra`: lo que la Suite mandaría es exactamente lo que RH tecleó.
 * - `difiere`: hay al menos una clave de un lado y no del otro, o un tipo sin mapa.
 * - `sin_puente`: la persona de NomiPAQ no se liga a nadie de la Suite (ni por alias ni por nombre).
 * - `sin_reloj`: se liga, pero la Suite no tiene sus días (no checa en ningún reloj).
 */
export type HrEstadoPrenomina = 'cuadra' | 'difiere' | 'sin_puente' | 'sin_reloj';

export interface HrRenglonPrenominaDto {
  fecha: string;
  clave: string;
  resultado: HrResultadoPrenomina;
  /** De qué tipo de la Suite sale la clave; `null` cuando sólo la trae NomiPAQ. */
  desde: string | null;
  /** Sólo NomiPAQ, en un día que la Suite no pudo medir: un hueco, no una contradicción. */
  sinMedir: boolean;
}

export interface HrPersonaPrenominaDto {
  /** Código de empleado de NomiPAQ. */
  codigo: string;
  /** Nombre como lo tiene NomiPAQ. */
  nombre: string;
  /** Cómo se ligó con la Suite: alias registrado, empate por nombre en sombra, o no se ligó. */
  liga: 'alias' | 'nombre' | null;
  /** Por qué no se ligó (`ambiguo`, `sin-candidato`…), cuando `liga` es `null`. */
  motivoSinPuente: string | null;
  userId: string | null;
  /** Plazas de checado donde la Suite tiene días suyos esa semana. */
  plazas: string[];
  estado: HrEstadoPrenomina;
  renglones: HrRenglonPrenominaDto[];
  /** Tipos de la Suite que el mapa no conoce: no se adivina su clave. */
  sinMapa: Array<{ fecha: string; tipo: string }>;
  /** Días de la semana que la Suite no pudo medir. */
  diasSinMedir: number;
}

export interface HrClavePrenominaDto {
  clave: string;
  coincide: number;
  soloSuite: number;
  soloNomipaq: number;
}

export interface HrPrenominaSombraDto {
  periodo: { desde: string; hasta: string };
  /** Los viernes de pago con tarjeta de incidencias en NomiPAQ, el más reciente primero (hasta 12). */
  semanas: string[];
  /** Cómo llama NomiPAQ a cada clave de la semana («Faltas injustificadas»). La que falte no se inventa. */
  nombresDeClave: Array<{ clave: string; nombre: string }>;
  /** El nombre de cada plaza de checado («Morelia Madero»), para no mostrar su código. */
  nombresDePlaza: Array<{ plaza: string; nombre: string }>;
  /** El nombre de cada tipo de la Suite de la semana («Vacaciones», «Día sin checar»). Un tipo desconocido no se nombra. */
  nombresDeTipo: Array<{ tipo: string; nombre: string }>;
  resumen: {
    /** Personas con percepciones en NomiPAQ esa semana, más las que sólo traen incidencias. */
    personas: number;
    cuadran: number;
    difieren: number;
    sinPuente: number;
    sinReloj: number;
    /** Renglones de la tarjeta de NomiPAQ de la semana (el testigo). */
    testigo: number;
    coincide: number;
    soloSuite: number;
    soloNomipaq: number;
    /** De `soloNomipaq`, los que caen en un día que la Suite no midió. */
    soloNomipaqSinMedir: number;
    /** `testigo === coincide + soloNomipaq`: ningún renglón de NomiPAQ se perdió ni se contó dos veces. */
    cierra: boolean;
    porClave: HrClavePrenominaDto[];
    sinMapa: Array<{ tipo: string; dias: number }>;
    /** Plazas de checado cuyo cálculo se leyó. */
    plazas: number;
  };
  /** El mapa con que se calculó: cuántas claves propuso la Suite y cuántas confirmó RH. */
  mapa: { propuestos: number; confirmados: number };
  personas: HrPersonaPrenominaDto[];
  calculadoEnMs: number;
}

// ── `[NE.4.2]` El mapa de claves de NomiPAQ: RH lo confirma o lo corrige ──────────────────────────

/** Una regla vigente del mapa: qué clave de NomiPAQ le toca a un tipo de la Suite. */
export interface HrReglaDelMapaDto {
  suiteKind: string;
  /** «Vacaciones», «Día sin checar». `null` si la Suite no conoce el tipo. */
  nombreTipo: string | null;
  /** `null` = ese tipo no se manda a NomiPAQ. */
  nomipaqCode: string | null;
  /** Cómo llama NomiPAQ a la clave. `null` si nunca se ha tecleado. */
  nombreClave: string | null;
  estado: 'propuesto' | 'confirmado';
  /** Por qué la Suite la propuso así, o por qué RH la cambió. */
  nota: string | null;
  /** `true` = la nota la escribió RH al cambiarla; `false` = es la de la Suite al proponerla. */
  notaDeRh: boolean;
  /** `false` = la clave nunca se ha tecleado en NomiPAQ: no se puede confirmar, sólo cambiar. */
  enNomipaq: boolean;
  /** Firmada hoy: se puede cambiar a partir de mañana. */
  cambiaManana: boolean;
  validFrom: string;
  confirmadoPor: string | null;
  confirmadoEl: string | null;
}

export interface HrMapaPrenominaDto {
  /** Las reglas vigentes hoy, las propuestas primero. */
  reglas: HrReglaDelMapaDto[];
  /** Tipos de la Suite que el mapa no conoce: la prenómina los declara «sin equivalente». */
  sinRegla: Array<{ suiteKind: string; nombreTipo: string }>;
  /** Las claves que RH ha tecleado alguna vez en NomiPAQ, para elegir. Una clave nunca usada no se ofrece. */
  claves: Array<{ clave: string; nombre: string | null }>;
  propuestos: number;
  confirmados: number;
}

/** Lo que manda la pantalla al confirmar o corregir una regla. */
export interface HrDecideReglaDto {
  suiteKind: string;
  /** La clave elegida. `null` = no se manda a NomiPAQ. */
  nomipaqCode: string | null;
  /** Por qué; obligatoria cuando la clave cambia. */
  nota?: string;
  /**
   * Lo que la pantalla mostraba de esa regla. Si cambió mientras tanto, no se pisa: se pide recargar.
   * `null` = la pantalla la mostraba como tipo sin regla.
   */
  vista: { nomipaqCode: string | null; estado: 'propuesto' | 'confirmado' } | null;
}

export interface HrReglaDecididaDto {
  accion: 'sin_cambio' | 'confirmar' | 'corregir_propuesta' | 'cambiar_confirmada' | 'alta';
  regla: HrReglaDelMapaDto;
}

// ── `[NE.4.3]` R3b · El lote de la semana para NomiPAQ: qué sale listo y qué se detiene ─────────

/** Por qué un renglón no se puede mandar todavía. */
export type HrMotivoDetenidoLote = 'regla_propuesta' | 'falta_folio_imss';

export interface HrRenglonLoteDto {
  fecha: string;
  clave: string;
  /** De qué tipo de la Suite sale la clave. */
  desde: string;
  /** Las incidencias de la Suite de ese tipo en ese día (vacío si sale del día sin checar). */
  incidencias: string[];
  folio: string | null;
  caso: string | null;
  /** La primera incidencia de ese día sin folio del IMSS, para ir a agregárselo en Incidencias. */
  sinFolio: { id: string; sitio: string | null } | null;
  /** Por qué no se puede mandar todavía; vacío = listo. */
  motivos: HrMotivoDetenidoLote[];
}

export interface HrPersonaLoteDto {
  /** Código de empleado de NomiPAQ. */
  codigo: string;
  nombre: string;
  userId: string | null;
  /** `en_lote`: la Suite tiene sus días. Fuera: sin persona en la Suite, o sin días medidos. */
  estado: 'en_lote' | 'sin_puente' | 'sin_reloj';
  motivoSinPuente: string | null;
  renglones: HrRenglonLoteDto[];
  /** Tipos de la Suite que el mapa no conoce: no se mandan ni se adivinan. */
  sinEquivalente: Array<{ fecha: string; tipo: string }>;
  diasSinMedir: number;
}

export interface HrLoteNomipaqDto {
  periodo: { desde: string; hasta: string };
  semanas: string[];
  nombresDeClave: Array<{ clave: string; nombre: string }>;
  nombresDeTipo: Array<{ tipo: string; nombre: string }>;
  resumen: {
    renglones: number;
    listos: number;
    /** Renglones con al menos un motivo; uno con dos motivos cuenta en los dos de `porMotivo`. */
    detenidos: number;
    porMotivo: Record<HrMotivoDetenidoLote, number>;
    sinEquivalente: number;
    personas: { en_lote: number; sin_puente: number; sin_reloj: number };
    personasDetenidas: number;
    /** Cada clave que la Suite espera quedó en un solo renglón, listo o detenido (ley 4). */
    cierra: boolean;
  };
  mapa: { propuestos: number; confirmados: number };
  /** El archivo para NomiPAQ espera su plantilla de importación (R3c): todavía no se arma. */
  plantilla: 'pendiente';
  personas: HrPersonaLoteDto[];
  calculadoEnMs: number;
}
