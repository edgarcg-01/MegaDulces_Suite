/**
 * Fase RH · `[RH.1.6]` — INCIDENCIAS DE PERSONAL: catálogo, flujo y banderas. Lógica PURA.
 *
 * Copia de las reglas de `mega-talento-90/api/src/incidencias.ts` @ 2c7d267, separadas de su
 * router: aquí sólo queda lo que se decide sin base (qué tipo excusa una falta, de qué estado a
 * cuál se puede pasar, quién puede dar cada paso, qué banderas ve la auditoría). La escritura
 * vive en `attendance-incidents.service.ts`.
 *
 * El catálogo vive en código y no en texto libre porque el cálculo de asistencia decide por el
 * TIPO si un día deja de contar como falta (`excusaFalta`). Con texto libre, "vacasiones"
 * escrito a mano no excusaba nada y "permiso sin goce" excusaba lo mismo que "con goce".
 *
 *   capturada ─calificar─▶ calificada ─cierre de semana─▶ cerrada ─auditar─▶ auditada
 *       └─rechazar─▶ rechazada        (capturada/calificada) ─anular─▶ anulada
 *
 * Seis estados, no cuatro como decía el plan: rechazada y anulada son salidas del flujo, y nada
 * se borra (anular deja la incidencia con quién, cuándo y por qué).
 *
 * ══ QUIÉN DA CADA PASO, EN LA SUITE ══
 * En Mega Talento "servicios al personal" y "contabilidad" eran el mismo rol (admin) y la
 * separación se sostenía comparando nombres. Aquí cada paso es una clave propia:
 *   · capturar  → `HR_INCIDENTS_CAPTURAR`
 *   · calificar / rechazar / anular lo calificado → `HR_INCIDENTS_CALIFICAR`
 *   · auditar   → `HR_INCIDENTS_AUDITAR`, y NUNCA sobre algo que uno capturó o calificó
 *     (además lo sostiene un CHECK de la tabla: no depende de que este archivo no se equivoque).
 * Quien califica y captura entra ya calificada (`autocalificada` queda como bandera), salvo que
 * la ENTREGUE a propósito para que la vea otra persona.
 */

import { validarFolioImss, type CasoImss } from './folio-imss';

export interface TipoIncidencia {
  tipo: string;
  etiqueta: string;
  /** Código de 2-3 letras que cabe en la celda del reporte. */
  codigo: string;
  excusaFalta: boolean;
}

export const TIPOS_INCIDENCIA: TipoIncidencia[] = [
  { tipo: 'vacaciones',          etiqueta: 'Vacaciones',                 codigo: 'VAC', excusaFalta: true },
  { tipo: 'permiso_sin_goce',    etiqueta: 'Permiso sin goce de sueldo', codigo: 'PSG', excusaFalta: true },
  { tipo: 'permiso_con_goce',    etiqueta: 'Permiso con goce de sueldo', codigo: 'PCG', excusaFalta: true },
  { tipo: 'falta_injustificada', etiqueta: 'Falta injustificada',        codigo: 'FI',  excusaFalta: false },
  { tipo: 'incapacidad',         etiqueta: 'Incapacidad',                codigo: 'INC', excusaFalta: true },
  { tipo: 'paternidad',          etiqueta: 'Paternidad',                 codigo: 'PAT', excusaFalta: true },
  { tipo: 'maternidad',          etiqueta: 'Maternidad',                 codigo: 'MAT', excusaFalta: true },
  { tipo: 'riesgo_trabajo',      etiqueta: 'Riesgo de trabajo',          codigo: 'RT',  excusaFalta: true },
  { tipo: 'amonestacion',        etiqueta: 'Amonestación',               codigo: 'AMO', excusaFalta: false },
  { tipo: 'semana_reducida',     etiqueta: 'Semana reducida',            codigo: 'SR',  excusaFalta: true },
  // Usó horas a favor: justifica el día y sus minutos SE SUMAN a las horas de ese día.
  { tipo: 'horas_extra',         etiqueta: 'Uso de horas extra',         codigo: 'HE',  excusaFalta: true },
  // `[RH.6.6]` VISITA FUERA (Mega Talento 028ac14, 29-oct): salió a una visita de trabajo y lo recogen/dejan en su casa,
  // así que no checa. JUSTIFICA el día y el lapso recogida→entrega se SUMA a sus horas, pero NO toca su saldo de horas
  // extra. Lleva a dónde fue (nota) y quién autorizó; `base_schedule_minutes` es la recogida y `minutes` el lapso.
  { tipo: 'visita_fuera',        etiqueta: 'Visita fuera',               codigo: 'VF',  excusaFalta: true },
  // `[RH.6.7]` PAGO DE HORAS EXTRAS (Mega Talento fcc10d7, 6-nov): le pagaron el tiempo en vez de tomarlo. Es sólo un
  // movimiento del banco que DESCUENTA del saldo: ni justifica el día ni suma horas. El TOTAL pagado, en un solo día.
  { tipo: 'pago_horas_extra',    etiqueta: 'Pago de horas extras',       codigo: 'PHE', excusaFalta: false },
  // "Otros" justifica desde el 29/09/2026: exige escribir el motivo.
  { tipo: 'otros',               etiqueta: 'Otros',                      codigo: 'OTR', excusaFalta: true },
  // Ese día entró en otro horario: NO justifica, su retardo de ESE día se mide contra la hora
  // nueva (en `minutes`, minuto del día: 600 = 10:00). Es de UN solo día. Desde el 01/10/2026
  // exige motivo y quién lo autorizó (63 usos en dos días, 40 corriendo la entrada 1 h o más).
  { tipo: 'horario_distinto',    etiqueta: 'Horario distinto',           codigo: 'HD',  excusaFalta: false },
  // `[RH.1.10]` (Mega Talento ee4ff38, 08/10/2026). DESAYUNO Y COMIDA DISTINTOS: igual que "Horario
  // distinto", pero para la pausa. Ese día RH autorizó otro tiempo (`minutes`, 0-240) y el exceso se
  // mide contra ése. De un solo día, con motivo y quién lo autorizó. No justifica.
  { tipo: 'desayuno_distinto',   etiqueta: 'Desayuno distinto',          codigo: 'DD',  excusaFalta: false },
  { tipo: 'comida_distinta',     etiqueta: 'Comida distinta',            codigo: 'CD',  excusaFalta: false },
  // CAMBIO DE DÍA DE DESCANSO: ese día es su descanso de la semana, y su descanso habitual de ESA
  // semana (jueves a miércoles) pasa a ser día de trabajo (si no viene, es falta). De un solo día.
  { tipo: 'cambio_descanso',     etiqueta: 'Cambio de día de descanso',  codigo: 'DES', excusaFalta: false },
  // `[RH.6.2]` DESCANSO (Mega Talento 8dd5521, 13/10/2026): ese día (o esos días) es descanso, SIN
  // mover su descanso habitual: para quien le tocan dos descansos en la semana, o para quitarle a
  // unas vacaciones el día que de todos modos descansaba. Manda sobre las vacaciones u otra
  // incidencia de esos días.
  { tipo: 'descanso',            etiqueta: 'Descanso',                   codigo: 'DSC', excusaFalta: true },
];

/** Tipos de UN solo día que ajustan cómo se mide ese día, sin justificarlo. */
export const TIPOS_DE_AJUSTE = new Set(['horario_distinto', 'desayuno_distinto', 'comida_distinta', 'cambio_descanso']);
/** Los que llevan su motivo y quién lo autorizó aparte (no levantan «sin nota»). */
const CON_MOTIVO_PROPIO = new Set(['horario_distinto', 'desayuno_distinto', 'comida_distinta']);

const POR_TIPO = new Map(TIPOS_INCIDENCIA.map((t) => [t.tipo, t]));
export const tipoIncidencia = (tipo: string): TipoIncidencia | undefined => POR_TIPO.get(tipo);

export type EstadoIncidencia = 'capturada' | 'calificada' | 'rechazada' | 'cerrada' | 'auditada' | 'anulada';

export const TODOS_LOS_ESTADOS: EstadoIncidencia[] =
  ['capturada', 'calificada', 'rechazada', 'cerrada', 'auditada', 'anulada'];

/** Los estados que SÍ cambian el cálculo de asistencia. */
export const ESTADOS_VIGENTES: EstadoIncidencia[] = ['calificada', 'cerrada', 'auditada'];

export const NOMBRE_ESTADO: Record<EstadoIncidencia, string> = {
  capturada: 'por calificar', calificada: 'calificada', rechazada: 'rechazada',
  cerrada: 'cerrada en prenómina', auditada: 'auditada', anulada: 'anulada',
};

/** Las banderas que la auditoría ve sin abrir cada renglón. No bloquean nada: dicen dónde mirar. */
export type BanderaIncidencia =
  | 'corrimiento_60'   // Horario distinto que corre la entrada 60 min o más
  | 'hd_frecuente'     // 3 o más Horario distinto de la misma persona en 30 días
  | 'autocalificada'   // la calificó la misma persona que la capturó
  | 'sin_nota'         // no dice nada que la respalde (folio, motivo…)
  | 'retroactiva';     // se capturó más de 7 días después de pasar

export const HD_CORRIMIENTO_ALERTA_MIN = 60;
export const HD_FRECUENTE_30D = 3;
/** Un dedazo en el año (2062) no debe escribir un periodo de 36 años. */
export const TOPE_DIAS_INCIDENCIA = 366;

/** Lo mínimo de una fila para calcular sus banderas. */
export interface FilaParaBanderas {
  incident_type: string;
  minutes: number | null;
  base_schedule_minutes: number | null;
  created_by: string | null;
  created_by_name: string | null;
  rated_by: string | null;
  rated_by_name: string | null;
  note: string | null;
  created_at: string | Date | null;
  date_to: string;
  /** Cuántos Horario distinto tuvo la persona en los 30 días previos (incluida ésta). */
  hd_30d?: number | null;
}

/** ¿Es la misma persona? Por id cuando los dos lo tienen; si no, por nombre (lo histórico). */
export function mismaPersona(
  aId: string | null | undefined, aNombre: string | null | undefined,
  bId: string | null | undefined, bNombre: string | null | undefined,
): boolean {
  if (aId && bId) return aId === bId;
  return !!aNombre && !!bNombre && aNombre.trim().toLowerCase() === bNombre.trim().toLowerCase();
}

export function banderasDe(r: FilaParaBanderas): BanderaIncidencia[] {
  const b: BanderaIncidencia[] = [];
  if (r.incident_type === 'horario_distinto') {
    if (r.minutes != null && r.base_schedule_minutes != null
        && Number(r.minutes) - Number(r.base_schedule_minutes) >= HD_CORRIMIENTO_ALERTA_MIN) b.push('corrimiento_60');
    if (r.hd_30d != null && Number(r.hd_30d) >= HD_FRECUENTE_30D) b.push('hd_frecuente');
  }
  if ((r.rated_by || r.rated_by_name)
      && mismaPersona(r.rated_by, r.rated_by_name, r.created_by, r.created_by_name)) b.push('autocalificada');
  // Los ajustes de horario y de pausa llevan su nota armada sola; "sin nota" es para lo demás.
  if (!CON_MOTIVO_PROPIO.has(r.incident_type) && !String(r.note || '').trim()) b.push('sin_nota');
  if (r.created_at && r.date_to) {
    const creado = new Date(r.created_at).getTime();
    if (creado - Date.parse(`${r.date_to}T23:59:59-06:00`) > 7 * 86400000) b.push('retroactiva');
  }
  return b;
}

// ── Captura ─────────────────────────────────────────────────────────────────────────────────

export interface CapturaIncidencia {
  site_code?: unknown;
  person_code?: unknown;
  incident_type?: unknown;
  date_from?: unknown;
  date_to?: unknown;
  note?: unknown;
  minutes?: unknown;
  /** Horario distinto: por qué ese día entró a otra hora. */
  reason?: unknown;
  authorized_by_name?: unknown;
  /** Horario distinto: su entrada de siempre, minuto del día. */
  base_schedule_minutes?: unknown;
  /** `[RH.17.2]` Horario distinto: salida de ese día, minuto del día (opcional). */
  end_minutes?: unknown;
  /** `[RH.17.2]` Horario distinto: comida autorizada ese día, en minutos (opcional). */
  break_minutes?: unknown;
  /** Quien califica captura ya calificada, salvo que la entregue a propósito. */
  deliver?: unknown;
  /** `[NE.4.3]` Incapacidad: folio del IMSS y si es inicial o subsecuente. Opcionales: el papel llega después. */
  imss_folio?: unknown;
  imss_case?: unknown;
}

export interface CapturaValida {
  site_code: string;
  person_code: string;
  incident_type: string;
  date_from: string;
  date_to: string;
  note: string | null;
  minutes: number | null;
  authorized_by_name: string | null;
  base_schedule_minutes: number | null;
  /** `[RH.17.2]` Sólo Horario distinto; null en los demás tipos. */
  end_minutes: number | null;
  break_minutes: number | null;
  deliver: boolean;
  /** `[NE.4.3]` Sólo incapacidad, maternidad y riesgo de trabajo; null si no se capturó. */
  imss_folio: string | null;
  imss_case: CasoImss | null;
}

/** `[RH.17.2]` Lo que la pantalla manda vacío cuando el campo opcional no se llenó. */
const vacio = (v: unknown): boolean => v === null || v === undefined || v === '';

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** `[RH.6.7]` Tope de un pago de horas extras en un solo registro: 100 h (el de Mega Talento). */
export const TOPE_PAGO_HORAS_EXTRA_MIN = 6000;

/** Valida una captura y la deja lista para escribir; o devuelve el error en palabras de RH. */
export function validarCaptura(b: CapturaIncidencia): { ok: true; valor: CapturaValida } | { ok: false; error: string } {
  const site = String(b.site_code ?? '').trim();
  const persona = String(b.person_code ?? '').trim();
  const tipo = String(b.incident_type ?? '').trim();
  const desde = String(b.date_from ?? '').trim();
  const hasta = String(b.date_to || desde).trim();
  let nota = String(b.note ?? '').trim();
  const autorizo = String(b.authorized_by_name ?? '').trim();
  let minutos: number | null = null;
  let base: number | null = null;
  let salida: number | null = null;
  let comida: number | null = null;

  if (!site || !persona || !tipo || !desde) {
    return { ok: false, error: 'Faltan el sitio, la persona, el tipo o la fecha.' };
  }
  if (!tipoIncidencia(tipo)) return { ok: false, error: `Tipo de incidencia desconocido: ${tipo}.` };
  if (!RE_FECHA.test(desde) || !RE_FECHA.test(hasta)) {
    return { ok: false, error: 'Las fechas deben venir como yyyy-MM-dd.' };
  }
  if (hasta < desde) return { ok: false, error: 'La fecha final no puede ser anterior a la inicial.' };
  const dias = Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86400000) + 1;
  if (dias > TOPE_DIAS_INCIDENCIA) {
    return { ok: false, error: `El periodo son ${dias} días y el tope es ${TOPE_DIAS_INCIDENCIA}. Revisa las fechas.` };
  }

  if (tipo === 'horas_extra') {
    minutos = Math.round(Number(b.minutes));
    if (!Number.isFinite(minutos) || minutos < 1 || minutos > 720) {
      return { ok: false, error: 'Indica cuántas horas extra usó (entre 1 minuto y 12 horas).' };
    }
    // `[NE.0.15]` Un movimiento que BAJA el saldo del banco se captura diciendo POR QUÉ y con permiso
    // de QUIÉN, igual que `horario_distinto` desde el 01/10/2026. *Cifra: medido en prod el
    // 2026-11-24, de los 25 usos que había **0 traían motivo y 0 traían autorizante** — no porque
    // nadie los escribiera, sino porque el formulario no los pedía.* Un retiro sin razón no se
    // audita: no se puede saber si fue un día tomado, una corrección o un error de captura.
    const motivo = String(b.reason ?? '').trim();
    if (!motivo) return { ok: false, error: 'Escribe por qué usó sus horas extra.' };
    if (!autorizo) return { ok: false, error: 'Escribe quién autorizó el uso de sus horas extra.' };
    // El motivo va primero; lo que RH haya escrito en la nota, detrás (igual que `horario_distinto`).
    nota = nota ? `${motivo} — ${nota}` : motivo;
  }
  // `[RH.6.6]` Visita fuera: la recogida (minuto del día) y el lapso hasta que lo dejaron; la entrega no pasa de 23:59.
  if (tipo === 'visita_fuera') {
    const recogida = b.base_schedule_minutes === null || b.base_schedule_minutes === undefined || b.base_schedule_minutes === ''
      ? NaN : Math.round(Number(b.base_schedule_minutes));
    minutos = Math.round(Number(b.minutes));
    if (!Number.isFinite(recogida) || recogida < 0 || recogida > 1439) return { ok: false, error: 'Indica a qué hora lo recogieron.' };
    if (!Number.isFinite(minutos) || minutos < 1 || recogida + minutos > 1439) {
      return { ok: false, error: 'Indica a qué hora lo dejaron en su casa (después de la recogida).' };
    }
    if (!nota) return { ok: false, error: 'Escribe a dónde fue y por qué.' };
    if (!autorizo) return { ok: false, error: 'Escribe quién autorizó la visita fuera.' };
    base = recogida;
  }
  // `[RH.6.7]` Pago de horas extras: el total pagado (no por día), en un solo día y con la referencia del pago. 100 h de
  // tope: cubre una liquidación acumulada de semanas y atrapa un dedazo (1000 h). El mismo tope que Mega Talento.
  if (tipo === 'pago_horas_extra') {
    minutos = Math.round(Number(b.minutes));
    if (!Number.isFinite(minutos) || minutos < 1 || minutos > TOPE_PAGO_HORAS_EXTRA_MIN) {
      return { ok: false, error: `Indica cuántas horas extra se pagaron (entre 1 minuto y ${TOPE_PAGO_HORAS_EXTRA_MIN / 60} horas).` };
    }
    if (hasta !== desde) return { ok: false, error: 'El pago de horas extras se registra en un solo día.' };
    if (!nota) return { ok: false, error: 'Escribe la referencia del pago (p. ej. nómina del 15).' };
  }
  if (tipo === 'horario_distinto') {
    minutos = Math.round(Number(b.minutes));
    if (b.minutes === null || b.minutes === undefined || b.minutes === '' || !Number.isFinite(minutos)
        || minutos < 0 || minutos > 1439) {
      return { ok: false, error: 'Falta la hora de entrada de ese día.' };
    }
    if (hasta !== desde) return { ok: false, error: 'El horario distinto es de un solo día.' };
    const motivo = String(b.reason ?? '').trim();
    if (!motivo) return { ok: false, error: 'Escribe por qué ese día entró en otro horario.' };
    if (!autorizo) return { ok: false, error: 'Escribe quién autorizó el cambio de horario.' };
    // `[RH.17.2]` El horario COMPLETO de ese día (opcional): sin salida, sólo mueve la entrada, como siempre.
    if (!vacio(b.end_minutes)) {
      salida = Math.round(Number(b.end_minutes));
      if (!Number.isFinite(salida) || salida < 0 || salida > 1439) return { ok: false, error: 'La hora de salida de ese día no es válida.' };
      if (salida <= minutos) return { ok: false, error: 'La salida de ese día tiene que ser después de la entrada.' };
    }
    if (!vacio(b.break_minutes)) {
      comida = Math.round(Number(b.break_minutes));
      if (!Number.isFinite(comida) || comida < 0 || comida > 240) return { ok: false, error: 'La comida de ese día va de 0 a 240 minutos.' };
      if (salida !== null && comida >= salida - minutos) return { ok: false, error: 'La comida no puede durar lo mismo o más que el día.' };
    }
    if (b.base_schedule_minutes != null && b.base_schedule_minutes !== '') {
      const v = Math.round(Number(b.base_schedule_minutes));
      base = Number.isFinite(v) && v >= 0 && v <= 1439 ? v : null;
    }
    // El motivo va primero; los hechos del reloj (que arma la pantalla) detrás.
    nota = nota ? `${motivo} — ${nota}` : motivo;
  }
  // Desayuno o comida distintos: cuántos minutos tuvo autorizados ese día.
  if (tipo === 'desayuno_distinto' || tipo === 'comida_distinta') {
    const cual = tipo === 'desayuno_distinto' ? 'desayuno' : 'comida';
    minutos = Math.round(Number(b.minutes));
    if (b.minutes === null || b.minutes === undefined || b.minutes === '' || !Number.isFinite(minutos)
        || minutos < 0 || minutos > 240) {
      return { ok: false, error: `Indica cuántos minutos de ${cual} tuvo autorizados (de 0 a 240).` };
    }
    if (hasta !== desde) {
      return { ok: false, error: cual === 'desayuno' ? 'El desayuno distinto es de un solo día.' : 'La comida distinta es de un solo día.' };
    }
    const motivo = String(b.reason ?? '').trim();
    if (!motivo) return { ok: false, error: `Escribe por qué ese día tuvo otro tiempo de ${cual}.` };
    if (!autorizo) return { ok: false, error: 'Escribe quién lo autorizó.' };
    nota = nota ? `${motivo} — ${nota}` : motivo;
  }
  if (tipo === 'cambio_descanso' && hasta !== desde) {
    return { ok: false, error: 'El cambio de descanso es de un solo día: elige el día que descansa.' };
  }
  if (tipo === 'otros' && !nota) return { ok: false, error: 'Con "Otros" hay que escribir el motivo.' };
  const imss = validarFolioImss(tipo, b.imss_folio, b.imss_case);
  if (!imss.ok) return { ok: false, error: imss.error };

  return {
    ok: true,
    valor: {
      site_code: site, person_code: persona, incident_type: tipo, date_from: desde, date_to: hasta,
      note: nota || null, minutes: minutos, authorized_by_name: autorizo || null,
      base_schedule_minutes: base, end_minutes: salida, break_minutes: comida, deliver: b.deliver === true,
      imss_folio: imss.folio, imss_case: imss.caso,
    },
  };
}

// ── Pasos sobre una incidencia ya guardada ──────────────────────────────────────────────────

export type Accion = 'calificar' | 'rechazar' | 'anular' | 'auditar';

export const PASOS: Record<Accion, { desde: EstadoIncidencia[]; hacia: EstadoIncidencia; motivo: boolean }> = {
  calificar: { desde: ['capturada'],               hacia: 'calificada', motivo: false },
  rechazar:  { desde: ['capturada'],               hacia: 'rechazada',  motivo: true },
  anular:    { desde: ['capturada', 'calificada'], hacia: 'anulada',    motivo: true },
  auditar:   { desde: ['cerrada'],                 hacia: 'auditada',   motivo: false },
};

export interface Actor {
  id: string | null;
  nombre: string | null;
  puedeCalificar: boolean;
  puedeAuditar: boolean;
}

/** Lo que el paso necesita saber de la incidencia. */
export interface EstadoActual {
  status: EstadoIncidencia;
  created_by: string | null;
  created_by_name: string | null;
  rated_by: string | null;
  rated_by_name: string | null;
}

/**
 * ¿Puede `actor` dar `accion` sobre esta incidencia? Devuelve el rechazo con su código HTTP, o
 * null si puede. No mira la semana cerrada: eso lo decide quien tiene la base.
 */
export function rechazoDelPaso(
  accion: Accion, actual: EstadoActual, actor: Actor, motivo: string,
): { status: number; error: string } | null {
  const paso = PASOS[accion];
  if (paso.motivo && !motivo.trim()) {
    return { status: 400, error: accion === 'rechazar' ? 'Escribe por qué se rechaza.' : 'Escribe por qué se quita.' };
  }
  if (!paso.desde.includes(actual.status)) {
    return { status: 409, error: `No se puede ${accion}: la incidencia está ${NOMBRE_ESTADO[actual.status]}.` };
  }
  const esSuya = mismaPersona(actual.created_by, actual.created_by_name, actor.id, actor.nombre);
  if (accion === 'anular' && !actor.puedeCalificar && !(esSuya && actual.status === 'capturada')) {
    return { status: 403, error: 'Sólo quien califica incidencias puede quitar una ya calificada.' };
  }
  if ((accion === 'calificar' || accion === 'rechazar') && !actor.puedeCalificar) {
    return { status: 403, error: 'Calificar o rechazar es de quien califica incidencias.' };
  }
  if (accion === 'auditar') {
    if (!actor.puedeAuditar) return { status: 403, error: 'Auditar es de quien audita incidencias.' };
    const calificoEl = mismaPersona(actual.rated_by, actual.rated_by_name, actor.id, actor.nombre);
    if (calificoEl || esSuya) {
      return { status: 409, error: 'No puedes auditar una incidencia que tú capturaste o calificaste: la tiene que ver otra persona.' };
    }
  }
  return null;
}

const fechaCorta = (iso: string): string => { const [a, m, d] = iso.split('-'); return `${d}/${m}/${a}`; };

export function textoSemanaCerrada(c: { period_start: string; period_end: string; closed_by_name: string | null }): string {
  return `La semana del ${fechaCorta(c.period_start)} al ${fechaCorta(c.period_end)} ya se cerró para prenómina` +
    `${c.closed_by_name ? ` (la cerró ${c.closed_by_name})` : ''}. Para cambiarla hay que reabrirla.`;
}
