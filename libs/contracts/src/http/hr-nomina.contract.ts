/**
 * Fase RH · frente NE · `[NE.2.3]` — EL PUENTE ENTRE EL PADRÓN DE NÓMINA Y EL DE LA SUITE.
 *
 * Lo que la API devuelve del empate que calcula `tiendePuente` (`libs/hr/.../puente-padrones.ts`)
 * y de lo que registra en `hr.person_aliases`.
 *
 * ⛔ **Acá no viajan nombres de personas.** El puente devuelve códigos, identificadores y conteos:
 * quién es cada quien ya lo dice la fila a la que apunta el alias. La pantalla que resuelve los
 * casos a mano (`[NE.2.5]`) pedirá los nombres por su propio camino, con su permiso.
 */

/** De dónde salió el padrón de nómina que se comparó. */
export type HrFuenteDeNomina = 'contpaqi';

/** Por qué una persona del padrón no quedó ligada. */
export type HrMotivoRechazoPuente = 'ambiguo' | 'solo-baja' | 'sin-candidato' | 'juicio' | 'choque';

export interface HrRechazoPuenteDto {
  /** Cómo nombra a la persona su sistema de nómina. */
  codigo: string;
  motivo: HrMotivoRechazoPuente;
  /** Qué habría que mirar para resolverlo, en palabras. Sin datos personales. */
  detalle: string;
  /**
   * `[NE.2.5]` A quiénes miró el puente y descartó, por id de usuario de la Suite. Vacío cuando no
   * había ninguno. ⛔ Identificadores, nunca nombres.
   */
  candidatos: string[];
}

export interface HrResumenPuenteDto {
  fuente: HrFuenteDeNomina;
  /** Ventana con la que se tomó el universo: quién COBRÓ en estos días. */
  dias: number;
  /** La fecha del pago más reciente que vio: dice de cuándo es el dato. */
  ultimoPago: string | null;
  universo: number;
  nivel1: number;
  nivel2: number;
  ligados: number;
  rechazados: number;
  /** Personas a las que su sistema de nómina les dio más de un código. */
  duplicadosEnElOrigen: number;
  /** `ligados + rechazados === universo`. Si es `false`, el puente perdió gente. */
  cierra: boolean;
}

/**
 * `[NE.5.1]` D31 · Si una liga por nombre ya está guardada en `hr.person_aliases`. Para pagar sólo
 * cuenta la liga guardada (plan de R1), nunca el empate calculado al vuelo: por eso se distingue.
 */
export type HrEstadoLigaPorNombre =
  /** Guardada, y apunta a la misma persona que dice su nombre. */
  | 'guardada'
  /** Su nombre liga con una persona y nadie la ha guardado. */
  | 'sin-guardar'
  /** Alguien ligó ese código a mano con otra persona: manda la de a mano y ésta no se guarda. */
  | 'otra-persona';

/** Una liga por nombre del puente. Sin nombres, como el resto del puente. */
export interface HrEmpatePuenteDto {
  codigo: string;
  /** A quién liga su nombre. */
  userId: string;
  estado: HrEstadoLigaPorNombre;
}

/** Cuántas ligas por nombre hay en cada estado. Suman `resumen.ligados`. */
export interface HrConteoPorNombreDto {
  guardadas: number;
  sinGuardar: number;
  otraPersona: number;
}

/** Lo que devuelve la consulta: el empate calculado, sin escribir nada. */
export interface HrPuenteNominaDto {
  resumen: HrResumenPuenteDto;
  /** Cuántos rechazos hay de cada motivo. */
  porMotivo: Record<HrMotivoRechazoPuente, number>;
  rechazos: HrRechazoPuenteDto[];
  /** Códigos que YA tienen alias apuntando a otra persona: no se pisan, se reportan. */
  conflictos: HrConflictoAliasDto[];
  /** `[NE.5.1]` Cada liga por nombre, con si ya está guardada. */
  empates: HrEmpatePuenteDto[];
  /** `[NE.5.1]` Lo mismo, contado. */
  porNombre: HrConteoPorNombreDto;
}

/** Un código que ya está registrado, apuntando a alguien distinto del que calcula el puente. */
export interface HrConflictoAliasDto {
  codigo: string;
  /** A quién apunta el alias que ya existe. */
  userIdRegistrado: string;
  /** A quién apuntaría el empate de hoy. */
  userIdCalculado: string;
}

// ── `[NE.2.2]` El periodo de nómina, derivado de ContPAQi ────────────────────────────────────

/** Por qué una fecha de pago no se volvió un periodo. */
export type HrMotivoOmitirPeriodo =
  /** No cayó en viernes. La semana de nómina es sábado→viernes y la tabla lo exige. */
  | 'no-es-viernes'
  /** Ya existe un periodo con esa fecha y dice algo distinto: no se pisa, se reporta. */
  | 'ya-existe-distinto';

export interface HrPeriodoOmitidoDto {
  paidOn: string;
  motivo: HrMotivoOmitirPeriodo;
  detalle: string;
}

export interface HrPeriodosDto {
  /** Fechas de pago de nómina ORDINARIA que se miraron. */
  universo: number;
  /** Periodos escritos en esta corrida. */
  insertados: number;
  /** Ya estaban, iguales: no se tocaron. */
  yaEstaban: number;
  /** Con rango de días derivado de ContPAQi (7 días que terminan el día del pago). */
  conRango: number;
  /** ⚠️ Sin rango: se escribieron con `starts_on`/`ends_on` NULL, declarados, no inventados. */
  sinRango: number;
  omitidos: HrPeriodoOmitidoDto[];
}

// ── `[NE.2.5]` La cola de los que no ligaron ──────────────────────────────────────────────────

/**
 * ⚠️ **Acá SÍ viajan nombres de personas**, al revés que en el resto de este archivo, y es a
 * propósito: **una identidad no se resuelve a ciegas**. Quien tiene que decidir si el código 1234
 * de nómina es tal persona de la Suite necesita leer los dos nombres; pedirle que lo haga con
 * identificadores sería pedirle que firme lo que no puede ver.
 *
 * Por eso toda esta superficie va detrás de `HR_NOMINA_GESTIONAR`, que está **sin repartir** hasta
 * que exista la pantalla: un alias equivocado liga a una persona con el sueldo de otra.
 */
export interface HrCandidatoDeLaSuiteDto {
  userId: string;
  nombre: string;
  /** Tal cual lo dice la Suite: `active`, `invited`, `terminated`… No se traduce ni se agrupa. */
  status: string;
  /** Si ya tiene algún código de nómina ligado: avisa antes de ligarle un segundo. */
  codigosYaLigados: string[];
}

export interface HrCasoDeLaColaDto {
  codigo: string;
  motivo: HrMotivoRechazoPuente;
  detalle: string;
  /** El nombre tal como lo escribe el sistema de nómina, sin normalizar. */
  nombreNomina: string;
  /** Cuándo cobró por última vez y cuántas veces en la ventana: dice si el caso corre prisa. */
  ultimoPago: string | null;
  pagos: number;
  /** Los que el puente miró y descartó, ya con su nombre. Vacío si no había ninguno. */
  candidatos: HrCandidatoDeLaSuiteDto[];
}

/**
 * `[NE.4.1]` Un caso que el puente sigue sin poder ligar por nombre, pero que **ya tiene alias
 * vigente**: alguien lo ligó a mano. Sale de `casos` (ya no espera a nadie) y queda aquí, para
 * poder revisarlo y corregirlo.
 */
export interface HrCasoResueltoDto extends HrCasoDeLaColaDto {
  /** A quién quedó ligado. Si la persona ya no existe en la Suite, `nombre` viene vacío. */
  persona: { userId: string; nombre: string; status: string };
  /** La firma: por qué es esa persona. */
  nota: string | null;
  /** Quién lo ligó, por su nombre en la Suite; vacío si no se sabe. */
  ligadoPor: string;
  /** Cuándo, `YYYY-MM-DD`. */
  ligadoEl: string | null;
}

/** La liga vigente de un código, con su firma. */
export interface HrLigaGuardadaDto {
  persona: { userId: string; nombre: string; status: string };
  /** Por qué es esa persona: la firma de quien ligó a mano, o «Mismo nombre…» si la guardó «Guardar ligas». */
  nota: string | null;
  /** Quién la guardó, por su nombre en la Suite; vacío si no se sabe. */
  ligadoPor: string;
  /** Cuándo, `YYYY-MM-DD`. */
  ligadoEl: string | null;
}

/**
 * `[NE.5.1]` D31 · Una persona de la nómina que el puente liga por su nombre, con los nombres de los
 * dos lados para que RH vea a quién guarda antes de guardarlo.
 */
export interface HrLigaPorNombreDto {
  codigo: string;
  nombreNomina: string;
  ultimoPago: string | null;
  pagos: number;
  /** A quién liga su nombre. Si ya no está en la Suite, `nombre` viene vacío. */
  persona: { userId: string; nombre: string; status: string };
  estado: HrEstadoLigaPorNombre;
  /** La liga guardada hoy para ese código: la misma persona, o la de a mano en `otra-persona`. */
  guardada: HrLigaGuardadaDto | null;
}

export interface HrColaNominaDto {
  resumen: HrResumenPuenteDto;
  porMotivo: Record<HrMotivoRechazoPuente, number>;
  /** Lo que espera a alguien: el puente no lo liga por nombre y nadie lo ha ligado a mano. */
  casos: HrCasoDeLaColaDto[];
  /** `[NE.4.1]` Lo que el puente no liga por nombre pero ya tiene alias vigente. */
  resueltos: HrCasoResueltoDto[];
  /** `[NE.5.1]` Quienes ligan por su nombre, guardados o no. */
  ligasPorNombre: HrLigaPorNombreDto[];
  /** `[NE.5.1]` Lo mismo, contado. */
  porNombre: HrConteoPorNombreDto;
}

/** Lo que manda la pantalla para resolver UN caso. */
export interface HrResuelveCasoDto {
  /** El código del sistema de nómina que se va a ligar. */
  codigo: string;
  /** A quién. */
  userId: string;
  /** ⛔ Obligatoria y no en blanco: es la firma. La base también la exige. */
  nota: string;
  /**
   * Sólo si el código YA tiene un alias y se quiere corregir: a quién apunta **hoy**, tal como lo
   * vio quien resuelve. Si no coincide con lo que hay en la base, la operación se rechaza en vez
   * de pisar algo que cambió mientras tanto.
   */
  reemplazaA?: string;
}

export interface HrResolucionDto {
  codigo: string;
  userId: string;
  /** El alias que quedó vigente. */
  aliasId: string;
  /** El alias que se dio de baja, si hubo corrección. `null` si fue un alta limpia. */
  reemplazado: string | null;
}

/** Lo que devuelve el registro. Idempotente: correrlo dos veces no inserta de nuevo. */
export interface HrPuenteRegistroDto extends HrPuenteNominaDto {
  /** Aliases nuevos escritos en esta corrida. */
  insertados: number;
  /** Ya estaban, idénticos: no se tocaron. */
  yaEstaban: number;
  /** ⛔ No se escribió ninguno de estos: el alias existente apunta a otra persona. */
  noTocados: number;
}

// ── `[NE.3.3]` / `[PGP.172]` R1 — la lista semanal de cheques de nómina ────────────────────────
//
// La Suite PROPONE (altas recientes y bajas) y RH CONFIRMA (D6 (a), 2026-12-14). El importe es el
// neto del recibo timbrado (D2) y lo pone el servidor: la pantalla nunca manda un importe.
// Todo detrás de `HR_NOMINA_CHEQUES`.

export type HrMotivoChequeDto = 'en_lista' | 'alta_reciente' | 'baja';
export type HrMotivoEnListaDto = 'alta_sin_cuenta' | 'permanente';
export type HrDecisionChequeDto = 'confirmada' | 'descartada';
export type HrEstadoChequeDto = 'propuesta' | HrDecisionChequeDto;
export type HrBloqueoChequeDto = 'sin_recibo' | 'recibos_distintos';

export interface HrRenglonChequeDto {
  employeeCode: string;
  nombre: string;
  motivo: HrMotivoChequeDto;
  motivoEnLista: HrMotivoEnListaDto | null;
  estado: HrEstadoChequeDto;
  /** Neto del recibo timbrado, en centavos de MXN (ya sin ISR ni IMSS). `null` si está bloqueado. */
  netoCentavos: number | null;
  /** El recibo de donde sale el importe (`guiddocument`), para recorrer la cifra. */
  documento: string | null;
  bloqueo: HrBloqueoChequeDto | null;
  /** Días desde el alta (alta reciente) o hasta la baja (baja); `null` si está en lista. */
  dias: number | null;
}

export interface HrSemanaChequesDto {
  /** El viernes de pago que se muestra. */
  pago: string;
  /** Las últimas semanas con recibos, de la más nueva a la más vieja: para cambiar de semana. */
  semanas: string[];
  /** De qué repositorio de ContPAQi se leyeron los recibos (`AUD-DAT.39`). */
  repo: string;
  renglones: HrRenglonChequeDto[];
  resumen: {
    propuestas: number;
    confirmadas: number;
    descartadas: number;
    bloqueadas: number;
    /** Suma de los netos confirmados, en centavos de MXN. */
    confirmadoCentavos: number;
  };
}

/** Confirmar o descartar UN renglón. Repetirlo no duplica. */
export interface HrDecideChequeDto {
  pago: string;
  employeeCode: string;
  decision: HrDecisionChequeDto;
  nota?: string;
}

/** Deshacer una decisión: no la borra, la marca revertida. La nota es obligatoria. */
export interface HrRevierteChequeDto {
  pago: string;
  employeeCode: string;
  nota: string;
}

export interface HrVigenciaChequeDto {
  id: string;
  employeeCode: string;
  nombre: string;
  motivo: HrMotivoEnListaDto;
  desde: string;
  hasta: string | null;
  nota: string | null;
  notaDeCierre: string | null;
}

/** Poner a alguien en la lista a mano (p. ej. el grupo que cobra siempre por cheque). */
export interface HrAgregaAListaChequeDto {
  employeeCode: string;
  motivo: HrMotivoEnListaDto;
  nota: string;
}

/** Sacar a alguien de la lista (p. ej. «ya tiene cuenta»). No se borra: se cierra su vigencia. */
export interface HrCierraListaChequeDto {
  employeeCode: string;
  nota: string;
}
