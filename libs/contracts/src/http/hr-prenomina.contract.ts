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
