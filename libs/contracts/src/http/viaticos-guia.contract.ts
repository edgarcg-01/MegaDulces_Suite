// EMB.19 — La guía ya no se teclea: comisión y viáticos se CALCULAN y van bloqueados.
//
// Los viáticos salen del HORARIO del viaje con la regla de la beta de Logística
// (`megadulces_beta`, `aplicarSugerenciasHorario`):
//
//   café     → sale antes de las 6:00
//   desayuno → sale antes de las 7:00
//   comida   → llega después de las 15:00
//   cena     → se queda a dormir, o llega después de las 20:00
//
// A cada persona que va en la guía (chofer y ayudantes) le toca lo mismo, con la tarifa de
// Logística › Configuración › Viáticos (`config_finance`, categoría `viatico`). En la beta el
// horario SUGERÍA las comidas y se podían destildar; aquí van bloqueadas (decisión de Logística,
// 2026-10-07). La leen la pantalla (para apagar el botón) y la API (para responder 400), así que
// no pueden contradecirse.
//
// Sin hora no hay viático que calcular, y sin tarifa la comida que sí toca saldría en $0 — y
// Liquidaciones paga lo que dice la guía. Por eso ninguna de las dos cosas se rellena con cero:
// la guía no se crea hasta que estén (`erroresDeViaticos`).

import { DONDE_SE_CAPTURA_LA_TARIFA } from './nuevo-embarque.contract';

export type ComidaViatico = 'cafe' | 'desayuno' | 'comida' | 'cena';
export const COMIDAS_VIATICO: readonly ComidaViatico[] = ['cafe', 'desayuno', 'comida', 'cena'];
export const ETIQUETA_COMIDA: Readonly<Record<ComidaViatico, string>> = {
  cafe: 'Café', desayuno: 'Desayuno', comida: 'Comida', cena: 'Cena',
};

/** Quién va en la guía, con las llaves de `logistics.delivery_guides`. */
export type PersonaGuia = 'driver' | 'helper1' | 'helper2';
export const PERSONAS_GUIA: readonly PersonaGuia[] = ['driver', 'helper1', 'helper2'];

// ── [EMB.MAS-AYUDANTES] Más de dos ayudantes ─────────────────────────────────────────────────
//
// Los dos primeros ayudantes siguen en sus columnas (`helper1_*`, `helper2_*`). Los demás van, en el
// orden en que se capturaron, en `delivery_guides.extra_helpers` (jsonb: `[{ driver_id, commission }]`).
// Cada uno cobra IGUAL que Ayudante 1 y 2 (David, 2026-12-30): la tarifa de ayudante de la ruta, el
// viático por horario (en `per_diem_breakdown`, con las llaves `helper3`…`helper6`) y su parte de la
// descarga. Se capturan sólo después de los ayudantes 1 y 2, para que nadie quede en un hueco.

/** Tope de ayudantes por viaje: los dos de siempre + cuatro más (David, 2026-12-30). */
export const MAX_AYUDANTES = 6;
/** Los que caben en `extra_helpers` (el CHECK de la base dice lo mismo). */
export const MAX_AYUDANTES_EXTRA = MAX_AYUDANTES - 2;

/** La llave de cada ayudante extra en `per_diem_breakdown`, en el orden de `extra_helpers`. */
export type AyudanteExtraGuia = 'helper3' | 'helper4' | 'helper5' | 'helper6';
export const AYUDANTES_EXTRA_GUIA: readonly AyudanteExtraGuia[] = ['helper3', 'helper4', 'helper5', 'helper6'];

/** Un ayudante extra como lo guarda `extra_helpers`. */
export interface AyudanteExtra {
  driver_id: string;
  /** La tarifa de ayudante de la ruta, calculada al cerrar el viaje; 0 mientras no se cierra. */
  commission: number;
}

/** Un ayudante de la guía, en orden: 1 y 2 de sus columnas, 3 a 6 de `extra_helpers`. */
export interface AyudanteDeLaGuia {
  posicion: number;
  /** Su llave en `per_diem_breakdown`. */
  clave: 'helper1' | 'helper2' | AyudanteExtraGuia;
  driver_id: string;
  commission: number;
}

/**
 * Los ids de los ayudantes extra que manda la pantalla, sin vacíos ni espacios y en minúsculas. Un uuid escrito en
 * mayúsculas es la misma persona: las columnas `uuid` (chofer, ayudantes 1 y 2) lo guardan en minúsculas, y
 * `extra_helpers` (jsonb) guarda el texto tal cual, así que se pasa a minúsculas antes de compararlo o guardarlo.
 */
export function idsDeAyudantesExtra(ids: ReadonlyArray<string | null | undefined> | null | undefined): string[] {
  return (ids ?? []).map((x) => (typeof x === 'string' ? x.trim().toLowerCase() : '')).filter((x) => !!x);
}

/**
 * `extra_helpers` tal como lo devuelve la base (jsonb ya leído, o texto). Sólo lo escribe la API, así
 * que una entrada sin `driver_id` no debería existir; si existe, se ignora en vez de inventar a alguien.
 */
export function ayudantesExtraDe(valor: unknown): AyudanteExtra[] {
  let v: unknown = valor;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  const out: AyudanteExtra[] = [];
  for (const e of v) {
    if (!e || typeof e !== 'object') continue;
    const id = (e as { driver_id?: unknown }).driver_id;
    if (typeof id !== 'string' || !id) continue;
    const c = Number((e as { commission?: unknown }).commission);
    out.push({ driver_id: id, commission: Number.isFinite(c) ? c : 0 });
  }
  return out;
}

/** Todos los ayudantes de la guía, en orden (1 y 2, luego los extra). La lista que leen el pago, la descarga y los reportes. */
export function ayudantesDeLaGuia(g: {
  helper1_id?: string | null;
  helper1_commission?: unknown;
  helper2_id?: string | null;
  helper2_commission?: unknown;
  extra_helpers?: unknown;
}): AyudanteDeLaGuia[] {
  const monto = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const out: AyudanteDeLaGuia[] = [];
  if (g.helper1_id) out.push({ posicion: 1, clave: 'helper1', driver_id: g.helper1_id, commission: monto(g.helper1_commission ?? 0) });
  if (g.helper2_id) out.push({ posicion: 2, clave: 'helper2', driver_id: g.helper2_id, commission: monto(g.helper2_commission ?? 0) });
  ayudantesExtraDe(g.extra_helpers).slice(0, MAX_AYUDANTES_EXTRA).forEach((e, i) => {
    out.push({ posicion: 3 + i, clave: AYUDANTES_EXTRA_GUIA[i], driver_id: e.driver_id, commission: e.commission });
  });
  return out;
}

/** Pesos por comida, de `config_finance` (`viatico_cafe`, `viatico_desayuno`…). */
export type TarifasViatico = Record<ComidaViatico, number>;

/** Dónde se captura la tarifa de viático que falta. */
export const DONDE_SE_CAPTURA_EL_VIATICO = 'Logística › Configuración › Viáticos';

/** El horario del viaje, como lo captura el coordinador. Horas en `HH:MM` (24 h). */
export interface HorarioGuia {
  salida: string | null;
  llegada: string | null;
  duerme_fuera: boolean;
}

export interface ViaticoPersona extends Record<ComidaViatico, boolean> {
  va: boolean;
  subtotal: number;
}

/**
 * Lo que se captura al agregar una guía a un embarque MANUAL: la tripulación y el horario.
 * Comisión y viáticos NO van — los calcula la API (tarifa de la ruta + horario).
 */
export interface NuevaGuiaBody {
  shipment_id: string;
  driver_id: string | null;
  helper1_id: string | null;
  helper2_id: string | null;
  /** `[EMB.MAS-AYUDANTES]` Del ayudante 3 en adelante, en orden. Omitido o vacío = ninguno. */
  extra_helper_ids?: string[];
  departure_time: string | null;
  arrival_time: string | null;
  overnight: boolean;
  notes?: string | null;
}

/**
 * EMB.22 — Completar la guía que nació al tomar un viaje de Kepler: se captura SÓLO lo que Kepler
 * no tiene. El chofer lo elige Logística (EMB.SIN-TRIPULACION): si se manda, reemplaza al que la
 * guía tenga; si no se manda, se queda el de la guía.
 */
export interface CompletarGuiaBody {
  driver_id?: string | null;
  helper1_id: string | null;
  helper2_id: string | null;
  /**
   * `[EMB.MAS-AYUDANTES]` Del ayudante 3 en adelante, en orden. Reemplaza a los que la guía tenga;
   * omitido = se quedan los que ya tiene (una pantalla anterior a este campo no los borra).
   */
  extra_helper_ids?: string[];
  departure_time: string | null;
  arrival_time: string | null;
  overnight: boolean;
}

/**
 * `[CML.HV]` Guardar la tripulación AL SALIR, sin horario: no calcula comisión ni viático y la guía
 * sigue incompleta. Chofer y ayudantes se pueden corregir hasta que se capture el horario
 * (`CompletarGuiaBody`). El chofer, igual que al completar: si se manda, reemplaza al de la guía.
 */
export interface TripulacionGuiaBody {
  driver_id?: string | null;
  helper1_id: string | null;
  helper2_id: string | null;
  /** `[EMB.MAS-AYUDANTES]` Igual que en `CompletarGuiaBody`: omitido = se quedan los que ya tiene. */
  extra_helper_ids?: string[];
}

/**
 * `[EMB.SIN-TRIPULACION]` El chofer que la pantalla tenía a la vista al guardar, en
 * `POST /logistics/guides/:id/complete` y `/tripulacion` (`?seen_driver_id=`). Va en la query y no en el
 * cuerpo: es una condición para guardar, no un dato que se guarda. Vacío = la guía no tenía chofer; sin el
 * parámetro no se compara. Si el chofer de la guía ya no es ése, la API responde 409 y no escribe nada:
 * así nadie le regresa la guía (y su comisión) al chofer que vio, después de que otra persona lo cambió.
 */
export const PARAM_CHOFER_VISTO = 'seen_driver_id';

/** `[CML.HV]` Lo que devuelve guardar la tripulación: quién quedó, cuándo y quién la guardó. */
export interface TripulacionGuardada {
  id: string;
  number: string;
  driver_id: string | null;
  helper1_id: string | null;
  helper2_id: string | null;
  /** `[EMB.MAS-AYUDANTES]` Del ayudante 3 en adelante, como quedaron. Opcional: una API anterior no lo trae. */
  extra_helper_ids?: string[];
  crew_saved_at: string;
}

/**
 * `[CML.J]` Confirmar (o deshacer, con `null`) que esta guía es el MISMO viaje físico que otra de
 * Kepler (`SUC|GUIA`). Con la confirmación, el viaje se paga una vez (D17 opción A).
 */
export interface MismoViajeBody {
  same_trip_as: string | null;
}

/** `[CML.J]` Lo que quedó guardado. */
export interface MismoViajeGuardado {
  id: string;
  same_trip_as: string | null;
}

/**
 * `[CML.K]` Reabrir un viaje ya cerrado (la guía completada): siempre con motivo. Borra horario y
 * montos calculados; la tripulación se queda y se vuelve a capturar el horario en Embarques.
 */
export interface ReabrirGuiaBody {
  motivo: string;
}

/** `[CML.K]` Lo que quedó: cuándo se reabrió. */
export interface GuiaReabierta {
  id: string;
  number: string;
  reopened_at: string;
}

/** `[CML.5]` Liberar de la bandeja un viaje que no cuadró: siempre con motivo (queda registrado). */
export interface LiberarGuiaBody {
  motivo: string;
}

/** `[CML.5]` Lo que quedó: cuándo se liberó. */
export interface GuiaLiberada {
  id: string;
  number: string;
  released_at: string;
}

/** Lo que devuelve completar la guía: sus montos, ya calculados por la API. */
export interface GuiaCompletada {
  id: string;
  number: string;
  driver_commission: number;
  helper1_commission: number;
  helper2_commission: number;
  /** `[EMB.MAS-AYUDANTES]` Del ayudante 3 en adelante, con su comisión ya calculada. Opcional: una API anterior no lo trae. */
  extra_helpers?: AyudanteExtra[];
  per_diem_total: number;
}

/**
 * Lo que le falta a una guía para estar completa, en palabras. Vacío = completa: la comisión y los
 * viáticos ya se calcularon y nada se edita. Lo usan la API (sólo deja completar una vez) y la
 * pantalla (la marca «Incompleta» y no pinta montos que todavía no existen).
 */
export function pendientesDeLaGuia(g: { driver_id?: string | null; departure_time?: string | null; arrival_time?: string | null }): string[] {
  const f: string[] = [];
  if (!g.driver_id) f.push('el chofer');
  if (!g.departure_time || !g.arrival_time) f.push('el horario');
  return f;
}

/**
 * Lo que se guarda en `delivery_guides.per_diem_breakdown`: el cálculo completo, auditable.
 * `[EMB.MAS-AYUDANTES]` `helper3`…`helper6` sólo aparecen si esos ayudantes van.
 */
export interface ViaticosDeLaGuia extends Partial<Record<AyudanteExtraGuia, ViaticoPersona>> {
  regla: 'horario_beta';
  horario: HorarioGuia;
  tarifas: TarifasViatico;
  comidas: Record<ComidaViatico, boolean>;
  driver: ViaticoPersona;
  helper1: ViaticoPersona;
  helper2: ViaticoPersona;
  total: number;
}

const HORA = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;

/** `'05:30'` → 330. Acepta `HH:MM:SS` (así devuelve Postgres un `time`). Inválida o vacía → null. */
export function horaAMinutos(h: string | null | undefined): number | null {
  const m = HORA.exec(String(h ?? '').trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  return hh <= 23 && mm <= 59 ? hh * 60 + mm : null;
}

/** La hora normalizada a `HH:MM`, o null si no es una hora. */
export function horaNormal(h: string | null | undefined): string | null {
  const min = horaAMinutos(h);
  return min == null ? null : `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

/** Las comidas que da el horario (la regla de la beta, tal cual). */
export function comidasPorHorario(h: HorarioGuia): Record<ComidaViatico, boolean> {
  const salida = horaAMinutos(h.salida);
  const llegada = horaAMinutos(h.llegada);
  return {
    cafe: salida != null && salida < 6 * 60,
    desayuno: salida != null && salida < 7 * 60,
    comida: llegada != null && llegada > 15 * 60,
    cena: h.duerme_fuera || (llegada != null && llegada > 20 * 60),
  };
}

/** Lo que falta para poder calcular los viáticos. Lista vacía = se pueden calcular. */
export function erroresDeViaticos(h: HorarioGuia, tarifas: TarifasViatico): string[] {
  const e: string[] = [];
  const hora = (v: string | null, que: string) => {
    if (!String(v ?? '').trim()) e.push(`Indica la hora de ${que}.`);
    else if (horaAMinutos(v) == null) e.push(`La hora de ${que} no es válida: usa HH:MM, por ejemplo 05:30.`);
  };
  hora(h.salida, 'salida');
  hora(h.llegada, 'llegada');
  if (e.length) return e;
  const comidas = comidasPorHorario(h);
  const sinTarifa = COMIDAS_VIATICO.filter((m) => comidas[m] && !((tarifas[m] ?? 0) > 0));
  if (sinTarifa.length) {
    e.push(`Falta la tarifa de ${sinTarifa.map((m) => ETIQUETA_COMIDA[m].toLowerCase()).join(', ')} en ${DONDE_SE_CAPTURA_EL_VIATICO}.`);
  }
  return e;
}

/**
 * El cálculo. Sólo tiene sentido cuando `erroresDeViaticos` viene vacío. `extras`: cuántos ayudantes
 * extra van (`[EMB.MAS-AYUDANTES]`); a cada uno le toca lo mismo que a los demás.
 */
export function viaticosDeLaGuia(
  h: HorarioGuia,
  tarifas: TarifasViatico,
  va: Record<PersonaGuia, boolean>,
  extras = 0,
): ViaticosDeLaGuia {
  const comidas = comidasPorHorario(h);
  // En centavos: 50 + 100 + 100 no debe dar 249.99999.
  const centavosPorPersona = COMIDAS_VIATICO.reduce(
    (t, m) => t + (comidas[m] ? Math.round((tarifas[m] || 0) * 100) : 0), 0);
  const persona = (p: PersonaGuia): ViaticoPersona => ({
    va: va[p],
    cafe: va[p] && comidas.cafe,
    desayuno: va[p] && comidas.desayuno,
    comida: va[p] && comidas.comida,
    cena: va[p] && comidas.cena,
    subtotal: va[p] ? centavosPorPersona / 100 : 0,
  });
  const personas = { driver: persona('driver'), helper1: persona('helper1'), helper2: persona('helper2') };
  const n = Math.max(0, Math.min(MAX_AYUDANTES_EXTRA, Math.floor(Number(extras) || 0)));
  const deLosExtras: Partial<Record<AyudanteExtraGuia, ViaticoPersona>> = {};
  for (const k of AYUDANTES_EXTRA_GUIA.slice(0, n)) {
    deLosExtras[k] = { va: true, ...comidas, subtotal: centavosPorPersona / 100 };
  }
  const total = (PERSONAS_GUIA.filter((p) => va[p]).length + n) * centavosPorPersona / 100;
  return {
    regla: 'horario_beta',
    horario: { salida: horaNormal(h.salida), llegada: horaNormal(h.llegada), duerme_fuera: !!h.duerme_fuera },
    tarifas: { ...tarifas },
    comidas,
    ...personas,
    ...deLosExtras,
    total,
  };
}

/** Las tarifas desde los renglones de `config_finance` (`viatico_cafe` → `cafe`). */
export function tarifasDeViatico(rows: ReadonlyArray<{ key: string; value: number | string | null }>): TarifasViatico {
  const t: TarifasViatico = { cafe: 0, desayuno: 0, comida: 0, cena: 0 };
  for (const r of rows) {
    const m = String(r.key).replace(/^viatico_/, '') as ComidaViatico;
    if (COMIDAS_VIATICO.includes(m)) t[m] = Number(r.value) || 0;
  }
  return t;
}

// ── La comisión de una guía MANUAL: la tarifa de la ruta del embarque ───────────────────────────
//
// Misma fórmula que la del viaje de Kepler (`comisionesDeLaGuia`), pero con UNA ruta: la que el
// embarque manual tiene asignada. Sin ruta, o con la ruta sin tarifa, no se crea la guía.

/** La ruta del embarque con su tarifa, como la guarda `logistics.routes`. */
export interface TarifaDeRuta {
  route_id: string;
  nombre: string;
  driver: number | null;
  helper: number | null;
  /** `[EMB.33]` La ruta no paga comisión (traslado local): la guía va en $0, sin error. */
  sin_comision?: boolean;
}

export function erroresDeTarifaDeRuta(
  ruta: TarifaDeRuta | null,
  ayudantes: { helper1: boolean; helper2: boolean },
): string[] {
  if (!ruta) return ['El embarque no tiene ruta: sin ruta no se calcula la comisión.'];
  if (ruta.sin_comision) return [];
  const e: string[] = [];
  if (!((ruta.driver ?? 0) > 0)) e.push(`${ruta.nombre} no tiene tarifa de chofer en ${DONDE_SE_CAPTURA_LA_TARIFA}.`);
  if ((ayudantes.helper1 || ayudantes.helper2) && !((ruta.helper ?? 0) > 0)) {
    e.push(`${ruta.nombre} no tiene tarifa de ayudante en ${DONDE_SE_CAPTURA_LA_TARIFA}.`);
  }
  return e;
}

/** `[EMB.MAS-AYUDANTES]` Mensajes de los ayudantes extra (la pantalla y la API dicen lo mismo). */
export const EXTRAS_SIN_AYUDANTES_1_Y_2 = 'Captura primero a los ayudantes 1 y 2.';
export const EXTRAS_DE_MAS = `Caben hasta ${MAX_AYUDANTES} ayudantes por viaje.`;
export const AYUDANTE_REPETIDO = 'Un ayudante está dos veces en la tripulación.';

/** Errores de la tripulación de una guía, en lenguaje del usuario. Igual en la hoja y en la guía manual. */
export function erroresDeTripulacion(t: {
  driver_id: string | null;
  helper1_id: string | null;
  helper2_id: string | null;
  /** `[EMB.MAS-AYUDANTES]` Del ayudante 3 en adelante. Omitido = ninguno. */
  extra_helper_ids?: ReadonlyArray<string | null | undefined> | null;
}): string[] {
  const e: string[] = [];
  // [EMB.MAS-AYUDANTES] Se comparan en minúsculas (como `idsDeAyudantesExtra`): el mismo uuid en mayúsculas y en
  // minúsculas es la misma persona, y no puede ir dos veces.
  const id = (x: string | null): string | null => (typeof x === 'string' && x ? x.toLowerCase() : x || null);
  const chofer = id(t.driver_id);
  const ayudante1 = id(t.helper1_id);
  const ayudante2 = id(t.helper2_id);
  const extras = idsDeAyudantesExtra(t.extra_helper_ids);
  if (!chofer) e.push('Elige al chofer.');
  if (chofer && (ayudante1 === chofer || ayudante2 === chofer || extras.includes(chofer))) {
    e.push('El chofer no puede ir también como ayudante.');
  }
  if (ayudante1 && ayudante1 === ayudante2) e.push('Ayudante 1 y ayudante 2 son la misma persona.');
  if (t.helper2_id && !t.helper1_id) e.push('Captura primero al ayudante 1.');
  if (extras.length) {
    if (!t.helper1_id || !t.helper2_id) e.push(EXTRAS_SIN_AYUDANTES_1_Y_2);
    if (extras.length > MAX_AYUDANTES_EXTRA) e.push(EXTRAS_DE_MAS);
    // Con un conjunto, una pasada: el cuerpo de la API puede traer una lista enorme (lo valida esta misma función
    // antes de rechazarla) y buscar cada id en la lista entera la volvía cuadrática y bloqueaba el servidor.
    const vistos = new Set([ayudante1, ayudante2].filter((x): x is string => !!x));
    const repetido = extras.some((x) => {
      if (vistos.has(x)) return true;
      vistos.add(x);
      return false;
    });
    if (repetido) e.push(AYUDANTE_REPETIDO);
  }
  return e;
}

/** Lo que el coordinador elige en una guía manual (sin montos: ésos se calculan). */
export interface CapturaDeGuia {
  driver_id?: string | null;
  helper1_id?: string | null;
  helper2_id?: string | null;
  /** `[EMB.MAS-AYUDANTES]` Del ayudante 3 en adelante, en orden. */
  extra_helper_ids?: string[] | null;
  departure_time?: string | null;
  arrival_time?: string | null;
  overnight?: boolean | null;
}

/**
 * Todo lo que impide crear una guía manual, en el orden en que se ve en pantalla. Lo usan el
 * diálogo (para apagar el botón y decir qué falta) y la API (400): la misma lista en los dos.
 */
export function erroresDeGuiaManual(c: CapturaDeGuia, ruta: TarifaDeRuta | null, tarifas: TarifasViatico): string[] {
  const t = { driver_id: c.driver_id || null, helper1_id: c.helper1_id || null, helper2_id: c.helper2_id || null, extra_helper_ids: c.extra_helper_ids };
  return [
    ...erroresDeTripulacion(t),
    ...erroresDeTarifaDeRuta(ruta, { helper1: !!t.helper1_id, helper2: !!t.helper2_id }),
    ...erroresDeViaticos({ salida: c.departure_time ?? null, llegada: c.arrival_time ?? null, duerme_fuera: !!c.overnight }, tarifas),
  ];
}
