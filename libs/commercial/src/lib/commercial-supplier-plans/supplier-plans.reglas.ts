/**
 * `[PAM.1.7]` R1.3 — El plan del proveedor: sus reglas, PURAS.
 *
 * El plan que cada proveedor compromete con Mercadotecnia para su año, de febrero a enero (D45), y sus
 * renglones: mes, temporada o campaña, activación, canal, tipo de apoyo y valor en pesos antes de IVA.
 * Ficha R1.3 de `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`, con el «sí» de Edgar del 2026-12-23 (D40–D52).
 *
 * Viven fuera del servicio para probarse sin base: el servicio toma el candado por proveedor y año, lee lo
 * que hace falta y estas funciones deciden. La base repite lo esencial con sus CHECK y disparadores
 * (migración `20261223193928`): si las dos dijeran cosas distintas, frenaría la base con un error que la
 * persona no entiende. Por eso las reglas de acá usan los mismos topes que la migración.
 *
 * La liga del acuerdo a un renglón vive en `supplier-plans.liga.ts`; el avance, en `supplier-plans.avance.ts`.
 *
 * ── Fechas ──────────────────────────────────────────────────────────────────────────────────────
 * Todo es `YYYY-MM-DD` como texto y nunca se construye un `Date`: medianoche UTC en hora de México cae un
 * día antes (la misma lección que `promo-agreements.ciclo.ts`).
 */
import { DineroInvalido, pesosACentavos } from '@megadulces/contracts';
import type { AgreementStatus } from '../commercial-promo-agreements/promo-agreements.mapper';

export type EstadoPlan = 'borrador' | 'comprometido' | 'cerrado' | 'cancelado';
export type EstadoRenglon = 'activo' | 'cancelado';

/** D46: descriptivo; no se compara con los canales del acuerdo. Lista igual a `CANALES` de la migración. */
export type Canal = 'punto_venta' | 'rd_vecinal' | 'mayoreo' | 'todos';
export const CANALES: readonly Canal[] = ['punto_venta', 'rd_vecinal', 'mayoreo', 'todos'];

/** Lista igual a `APOYOS` de la migración. */
export type TipoApoyo = 'dinero' | 'producto' | 'promocional';
export const TIPOS_DE_APOYO: readonly TipoApoyo[] = ['dinero', 'producto', 'promocional'];

/** Cabe en `description`, `adjust_reason` y `cancel_reason`, los tres `varchar(300)`. */
export const LARGO_MAXIMO_TEXTO = 300;

/** `numeric(14,2)`: doce enteros y dos decimales. */
export const CENTAVOS_MAXIMOS = 99_999_999_999_999n;

/** El CHECK `year BETWEEN 2020 AND 2100` de la migración. */
export const ANIO_MINIMO = 2020;
export const ANIO_MAXIMO = 2100;

/**
 * Los estados de un acuerdo que impiden cancelar un renglón o un plan: los que alguna vez se firmaron.
 * «No cumplió» también: se firmó, el proveedor no cumplió, y cancelar el renglón borraría del avance justo
 * lo que su estado de inversión tiene que decir (R4).
 */
export const ESTADOS_QUE_IMPIDEN_CANCELAR: readonly AgreementStatus[] = ['autorizado', 'vigente', 'cerrado', 'no_cumplio'];

export const impideCancelar = (status: AgreementStatus): boolean => ESTADOS_QUE_IMPIDEN_CANCELAR.includes(status);

// ── Utilidades ──────────────────────────────────────────────────────────────────────────────────

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const MES = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MILES = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/;

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const texto = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
};

const esBisiesto = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

function diasDelMes(y: number, m: number): number {
  if (m === 2) return esBisiesto(y) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

function fechaExiste(y: number, m: number, d: number): boolean {
  return m >= 1 && m <= 12 && d >= 1 && d <= diasDelMes(y, m);
}

export const esUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** `'2027-03-01'` → `'marzo de 2027'`, para los mensajes. */
export function nombreDelMes(mes: string): string {
  const m = MES.exec(mes);
  if (!m) return mes;
  return `${MESES[Number(m[2]) - 1] ?? m[2]} de ${m[1]}`;
}

/** `123450n` → `'1234.50'`: lo que se guarda en un `numeric(14,2)`. Sin pasar por `number`. */
export function centavosANumeric(c: bigint): string {
  const negativo = c < 0n;
  const a = negativo ? -c : c;
  return `${negativo ? '-' : ''}${(a / 100n).toString()}.${(a % 100n).toString().padStart(2, '0')}`;
}

/**
 * Un monto en pesos como lo manda la pantalla o lo devuelve la base, a centavos. Tolera la forma
 * (`'$12,500.00'`, espacios, un `number` sin más de dos decimales) y nunca adivina el significado: una
 * coma que no separa miles, más de dos decimales o notación científica no son un monto.
 */
export function leerPesos(v: unknown): bigint | null {
  let s: string;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return null;
    s = String(v);
  } else if (typeof v === 'string') {
    s = v.trim().replace(/^\$\s*/, '').replace(/\s+/g, '');
    if (MILES.test(s)) s = s.replace(/,/g, '');
  } else {
    return null;
  }
  try {
    return pesosACentavos(s);
  } catch (e) {
    if (e instanceof DineroInvalido) return null;
    throw e;
  }
}

// ── El año del plan (D45) ───────────────────────────────────────────────────────────────────────

/**
 * El año del plan al que pertenece una fecha: «plan 2027» va del 1 de febrero de 2027 al 31 de enero de
 * 2028, así que enero es del plan del año anterior. Es la misma regla que `commercial.mkt_plan_year()` en
 * la base. `null` si no es una fecha `YYYY-MM-DD` que exista.
 */
export function anioDelPlan(fecha: string | null | undefined): number | null {
  const m = FECHA.exec(String(fecha ?? '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mes = Number(m[2]);
  if (!fechaExiste(y, mes, Number(m[3]))) return null;
  return mes === 1 ? y - 1 : y;
}

/** Los doce meses del plan, como los guarda el renglón: `'2027-02-01'` … `'2028-01-01'`. */
export function mesesDelPlan(anio: number): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    const mes = ((i + 1) % 12) + 1;
    const y = mes === 1 ? anio + 1 : anio;
    return `${y}-${String(mes).padStart(2, '0')}-01`;
  });
}

/** El primer día que ya no es del plan: `'2028-02-01'` para el plan 2027. */
export const finDelPlan = (anio: number): string => `${anio + 1}-02-01`;

/** `'2027-03'` o `'2027-03-15'` → `'2027-03-01'`. El mes no es ambiguo: el día se ignora, si existe. */
export function normalizarMes(v: unknown): string | null {
  const m = MES.exec(String(v ?? '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mes = Number(m[2]);
  if (!fechaExiste(y, mes, m[3] ? Number(m[3]) : 1)) return null;
  return `${m[1]}-${m[2]}-01`;
}

const anioValido = (anio: unknown): anio is number =>
  typeof anio === 'number' && Number.isInteger(anio) && anio >= ANIO_MINIMO && anio <= ANIO_MAXIMO;

// ── Los veredictos ──────────────────────────────────────────────────────────────────────────────

export type MotivoRenglon =
  | 'sin_mes'
  | 'mes_fuera_del_anio'
  | 'temporada_y_campana'
  | 'temporada_no_existe'
  | 'temporada_inactiva'
  | 'campana_no_existe'
  | 'campana_cerrada'
  | 'sin_activacion'
  | 'activacion_no_existe'
  | 'activacion_inactiva'
  | 'canal_invalido'
  | 'apoyo_invalido'
  | 'sin_descripcion'
  | 'descripcion_larga'
  | 'sin_valor'
  | 'valor_invalido'
  | 'valor_no_positivo'
  | 'valor_muy_grande';

export type MotivoPlan =
  | MotivoRenglon
  | 'sin_proveedor'
  | 'anio_invalido'
  | 'estado'
  | 'version'
  | 'renglones_invalidos'
  | 'renglon_no_es_del_plan'
  | 'renglon_repetido'
  | 'sin_renglones'
  | 'sin_evidencia'
  | 'sin_motivo'
  | 'motivo_largo'
  | 'sin_llave'
  | 'con_firmados'
  | 'ultimo_renglon'
  | 'antes_del_fin';

export type No<C extends string> = { ok: false; codigo: C; motivo: string; indice?: number };

const NO = <C extends string>(codigo: C, motivo: string, indice?: number): No<C> =>
  indice === undefined ? { ok: false, codigo, motivo } : { ok: false, codigo, motivo, indice };

/** Un cambio de estado que, repetido, no vuelve a cambiar quién ni cuándo (ley 6). */
export type VeredictoCambio = { ok: true; yaEstaba: boolean } | No<MotivoPlan>;

const NOMBRE_ESTADO: Record<EstadoPlan, string> = {
  borrador: 'en borrador',
  comprometido: 'comprometido',
  cerrado: 'cerrado',
  cancelado: 'cancelado',
};

// ── El renglón ──────────────────────────────────────────────────────────────────────────────────

/** Lo que manda la pantalla por cada renglón. */
export interface RenglonDto {
  /** El renglón que ya existe, al guardar un borrador; vacío en uno nuevo. */
  id?: string | null;
  month?: string | null;
  season_id?: string | null;
  campaign_id?: string | null;
  activity_id?: string | null;
  channel?: string | null;
  support_type?: string | null;
  description?: string | null;
  amount_mxn_before_vat?: string | number | null;
}

/** El renglón ya revisado, listo para guardarse. */
export interface RenglonRevisado {
  id: string | null;
  /** `YYYY-MM-01`, uno de los doce del año del plan. */
  month: string;
  season_id: string | null;
  campaign_id: string | null;
  activity_id: string;
  channel: Canal;
  support_type: TipoApoyo;
  description: string | null;
  /** El valor en centavos, antes de IVA (D41, D42). */
  centavos: bigint;
  /** El mismo valor como lo guarda `numeric(14,2)`. */
  amount_mxn_before_vat: string;
}

/**
 * Lo que la base dice de lo que el renglón nombra. Una llave que no está = no existe para este tenant (la
 * RLS esconde la del otro tenant: para esta regla, no existe).
 */
export interface CatalogosRenglon {
  actividades: ReadonlyMap<string, { active: boolean }>;
  temporadas: ReadonlyMap<string, { active: boolean }>;
  campanas: ReadonlyMap<string, { status: string }>;
}

/** Lo que el renglón ya tenía guardado: una activación, temporada o campaña que dejó de usarse se conserva. */
export interface RenglonGuardado {
  activity_id: string | null;
  season_id: string | null;
  campaign_id: string | null;
}

export type ResultadoRenglon = { ok: true; valor: RenglonRevisado } | No<MotivoRenglon>;

/** ¿Está completo y es coherente el renglón, para el plan de ese año? */
export function revisarRenglon(
  dto: RenglonDto | null | undefined,
  anio: number,
  catalogos: CatalogosRenglon,
  guardado?: RenglonGuardado | null,
): ResultadoRenglon {
  const d = dto ?? {};
  const antes = guardado ?? null;

  // ── El mes ──────────────────────────────────────────────────────────────────────────────────
  if (!texto(d.month)) return NO('sin_mes', 'Elige el mes del renglón.');
  const month = normalizarMes(d.month);
  if (!month || !mesesDelPlan(anio).includes(month)) {
    return NO('mes_fuera_del_anio', `El plan ${anio} va de febrero de ${anio} a enero de ${anio + 1}: elige un mes de ese año.`);
  }

  // ── La temporada o la campaña, opcionales ───────────────────────────────────────────────────
  const season_id = texto(d.season_id);
  const campaign_id = texto(d.campaign_id);
  if (season_id && campaign_id) {
    return NO('temporada_y_campana', 'Un renglón va en una temporada o en una campaña, no en las dos.');
  }
  if (season_id) {
    const t = catalogos.temporadas.get(season_id);
    if (!t) return NO('temporada_no_existe', 'Esa temporada no está en Compras.');
    if (!t.active && antes?.season_id !== season_id) {
      return NO('temporada_inactiva', 'Esa temporada ya no se usa: elige otra.');
    }
  }
  if (campaign_id) {
    const c = catalogos.campanas.get(campaign_id);
    if (!c) return NO('campana_no_existe', 'Esa campaña no existe en Presupuesto.');
    if (c.status === 'cerrada' && antes?.campaign_id !== campaign_id) {
      return NO('campana_cerrada', 'Esa campaña ya está cerrada: un renglón nuevo no entra en ella.');
    }
  }

  // ── La activación, el canal y el tipo de apoyo ──────────────────────────────────────────────
  const activity_id = texto(d.activity_id);
  if (!activity_id) return NO('sin_activacion', 'Elige la activación del catálogo.');
  const a = catalogos.actividades.get(activity_id);
  if (!a) return NO('activacion_no_existe', 'Esa activación no está en el catálogo.');
  if (!a.active && antes?.activity_id !== activity_id) {
    return NO('activacion_inactiva', 'Esa activación ya no se usa: elige otra del catálogo.');
  }

  const channel = texto(d.channel) as Canal | null;
  if (!channel || !CANALES.includes(channel)) {
    return NO('canal_invalido', 'El canal es punto de venta, RD y vecinal, mayoreo o todos.');
  }
  const support_type = texto(d.support_type) as TipoApoyo | null;
  if (!support_type || !TIPOS_DE_APOYO.includes(support_type)) {
    return NO('apoyo_invalido', 'El tipo de apoyo es dinero, producto o promocional.');
  }

  // ── La descripción: obligatoria si no es dinero (D43) ───────────────────────────────────────
  const description = texto(d.description);
  if (!description && support_type !== 'dinero') {
    return NO(
      'sin_descripcion',
      support_type === 'producto'
        ? 'Describe el producto que da el proveedor (qué producto; su valor va en el monto).'
        : 'Describe el promocional que da el proveedor.',
    );
  }
  if (description && description.length > LARGO_MAXIMO_TEXTO) {
    return NO('descripcion_larga', `La descripción cabe en ${LARGO_MAXIMO_TEXTO} letras.`);
  }

  // ── El valor, en pesos antes de IVA (D41, D42) ──────────────────────────────────────────────
  const crudo = d.amount_mxn_before_vat;
  if (crudo === null || crudo === undefined || (typeof crudo === 'string' && !crudo.trim())) {
    return NO('sin_valor', 'Pon el valor del renglón en pesos, antes de IVA.');
  }
  const centavos = leerPesos(crudo);
  if (centavos === null) {
    return NO('valor_invalido', 'El valor es un monto en pesos con hasta dos decimales, por ejemplo 12500.00.');
  }
  if (centavos <= 0n) return NO('valor_no_positivo', 'El valor del renglón tiene que ser mayor que cero.');
  if (centavos > CENTAVOS_MAXIMOS) return NO('valor_muy_grande', 'Ese valor no cabe: revisa la cantidad.');

  return {
    ok: true,
    valor: {
      id: texto(d.id),
      month,
      season_id,
      campaign_id,
      activity_id,
      channel,
      support_type,
      description,
      centavos,
      amount_mxn_before_vat: centavosANumeric(centavos),
    },
  };
}

// ── El plan ─────────────────────────────────────────────────────────────────────────────────────

/** Lo que el servicio lee del plan antes de decidir. */
export interface PlanEnRegla {
  status: EstadoPlan;
  plan_year: number;
  version: number;
}

const motivoRevisado = (v: unknown): { ok: true; valor: string } | No<MotivoPlan> => {
  const m = texto(v);
  if (!m) return NO('sin_motivo', 'Escribe el motivo.');
  if (m.length > LARGO_MAXIMO_TEXTO) return NO('motivo_largo', `El motivo cabe en ${LARGO_MAXIMO_TEXTO} letras.`);
  return { ok: true, valor: m };
};

/** Abrir el borrador: un proveedor del catálogo y un año que la base acepta. */
export function revisarCrearPlan(x: { supplier_id: unknown; plan_year: unknown }): { ok: true } | No<MotivoPlan> {
  if (!esUuid(texto(x.supplier_id))) return NO('sin_proveedor', 'Elige el proveedor del catálogo.');
  if (!anioValido(x.plan_year)) return NO('anio_invalido', 'Elige el año del plan.');
  return { ok: true };
}

export interface ContextoGuardar {
  catalogos: CatalogosRenglon;
  /** Los renglones que el plan ya tiene, por id: sólo ésos se pueden cambiar. */
  guardados: ReadonlyMap<string, RenglonGuardado>;
}

export type ResultadoGuardar = { ok: true; valor: RenglonRevisado[] } | No<MotivoPlan>;

/**
 * Guardar el borrador: agrega, cambia y quita renglones de una vez. Sólo en borrador y sólo si nadie lo
 * guardó antes (la versión que vio la persona es la de la base). Un renglón con error dice cuál es.
 */
export function revisarGuardarRenglones(
  plan: PlanEnRegla,
  versionVista: unknown,
  renglones: unknown,
  ctx: ContextoGuardar,
): ResultadoGuardar {
  if (plan.status !== 'borrador') {
    return NO(
      'estado',
      plan.status === 'comprometido'
        ? 'El plan ya está comprometido: un renglón se agrega o se cancela como ajuste, con motivo.'
        : `El plan está ${NOMBRE_ESTADO[plan.status]}: ya no cambia.`,
    );
  }
  if (versionVista !== plan.version) {
    return NO('version', 'Otra persona cambió este plan mientras lo capturabas: recarga para ver lo último.');
  }
  if (!Array.isArray(renglones)) return NO('renglones_invalidos', 'No llegaron los renglones del plan.');

  const vistos = new Set<string>();
  const valor: RenglonRevisado[] = [];
  for (let i = 0; i < renglones.length; i++) {
    const dto = (renglones[i] ?? {}) as RenglonDto;
    const id = texto(dto.id);
    if (id) {
      if (!ctx.guardados.has(id)) {
        return NO('renglon_no_es_del_plan', `Renglón ${i + 1}: no es de este plan. Recarga.`, i);
      }
      if (vistos.has(id)) return NO('renglon_repetido', `Renglón ${i + 1}: viene dos veces.`, i);
      vistos.add(id);
    }
    const r = revisarRenglon(dto, plan.plan_year, ctx.catalogos, id ? ctx.guardados.get(id) : null);
    if (!r.ok) return NO(r.codigo, `Renglón ${i + 1}: ${r.motivo}`, i);
    valor.push(r.valor);
  }
  return { ok: true, valor };
}

/**
 * Marcar comprometido (sólo la jefatura, D48): de borrador, con al menos un renglón y la evidencia de que
 * el proveedor lo aceptó. Si ya estaba comprometido, no cambia quién ni cuándo.
 */
export function revisarComprometer(
  plan: PlanEnRegla,
  x: { renglones_activos: number; evidencias_aceptacion: number },
): VeredictoCambio {
  if (plan.status === 'comprometido') return { ok: true, yaEstaba: true };
  if (plan.status !== 'borrador') return NO('estado', `El plan está ${NOMBRE_ESTADO[plan.status]}: ya no se compromete.`);
  if (x.renglones_activos < 1) return NO('sin_renglones', 'El plan no tiene renglones: captura lo que compromete el proveedor.');
  if (x.evidencias_aceptacion < 1) {
    return NO('sin_evidencia', 'Sube la evidencia de que el proveedor aceptó el plan (su correo) antes de marcarlo comprometido.');
  }
  return { ok: true, yaEstaba: false };
}

export interface AjusteAgregarDto {
  renglon: RenglonDto;
  adjust_reason?: string | null;
  idempotency_key?: string | null;
}

export type ResultadoAgregar =
  | { ok: true; valor: RenglonRevisado & { adjust_reason: string; idempotency_key: string } }
  | No<MotivoPlan>;

/**
 * Ajustar un plan comprometido agregando un renglón (jefatura, D47): con motivo y con llave de
 * idempotencia, para que repetirlo no lo duplique. La evidencia del ajuste es opcional (D52).
 */
export function revisarAgregarEnAjuste(plan: PlanEnRegla, dto: AjusteAgregarDto, catalogos: CatalogosRenglon): ResultadoAgregar {
  if (plan.status !== 'comprometido') {
    return NO(
      'estado',
      plan.status === 'borrador'
        ? 'El plan sigue en borrador: agrega el renglón al capturarlo.'
        : `El plan está ${NOMBRE_ESTADO[plan.status]}: ya no se ajusta.`,
    );
  }
  const motivo = motivoRevisado(dto.adjust_reason);
  if (!motivo.ok) return motivo;
  const llave = texto(dto.idempotency_key);
  if (!esUuid(llave)) return NO('sin_llave', 'Falta la llave del ajuste: recarga y vuelve a intentarlo.');
  const r = revisarRenglon({ ...dto.renglon, id: null }, plan.plan_year, catalogos, null);
  if (!r.ok) return r;
  return { ok: true, valor: { ...r.valor, adjust_reason: motivo.valor, idempotency_key: llave.toLowerCase() } };
}

/**
 * Cancelar un renglón de un plan comprometido (jefatura, D47): con motivo y sólo si ningún acuerdo
 * firmado va contra él. El último renglón no se cancela: si el proveedor ya no invierte nada, se cancela
 * el plan.
 */
export function revisarCancelarRenglon(
  plan: PlanEnRegla,
  renglon: { status: EstadoRenglon },
  x: { firmados: number; renglones_activos: number; motivo: unknown },
): VeredictoCambio {
  if (renglon.status === 'cancelado') return { ok: true, yaEstaba: true };
  if (plan.status !== 'comprometido') {
    return NO(
      'estado',
      plan.status === 'borrador'
        ? 'El plan sigue en borrador: quita el renglón al capturarlo.'
        : `El plan está ${NOMBRE_ESTADO[plan.status]}: ya no se ajusta.`,
    );
  }
  if (x.firmados > 0) {
    return NO('con_firmados', `Este renglón tiene ${x.firmados === 1 ? 'un acuerdo firmado' : `${x.firmados} acuerdos firmados`}: no se cancela.`);
  }
  if (x.renglones_activos <= 1) {
    return NO('ultimo_renglon', 'Es el último renglón del plan: si el proveedor ya no invierte nada, cancela el plan.');
  }
  const motivo = motivoRevisado(x.motivo);
  if (!motivo.ok) return motivo;
  return { ok: true, yaEstaba: false };
}

/** Cerrar el plan (jefatura): comprometido y con su año ya terminado. Un plan cerrado conserva su comprometido. */
export function revisarCerrarPlan(plan: PlanEnRegla, hoy: string): VeredictoCambio {
  if (plan.status === 'cerrado') return { ok: true, yaEstaba: true };
  if (plan.status !== 'comprometido') return NO('estado', `El plan está ${NOMBRE_ESTADO[plan.status]}: no se cierra.`);
  if (String(hoy) < finDelPlan(plan.plan_year)) {
    return NO('antes_del_fin', `El plan ${plan.plan_year} se cierra cuando termina su año, a partir del 1 de febrero de ${plan.plan_year + 1}.`);
  }
  return { ok: true, yaEstaba: false };
}

/** Cancelar el plan (jefatura): con motivo y sólo si ningún acuerdo firmado va contra sus renglones. */
export function revisarCancelarPlan(plan: PlanEnRegla, x: { firmados: number; motivo: unknown }): VeredictoCambio {
  if (plan.status === 'cancelado') return { ok: true, yaEstaba: true };
  if (plan.status === 'cerrado') return NO('estado', 'El plan ya está cerrado: no se cancela.');
  if (x.firmados > 0) {
    return NO('con_firmados', `El plan tiene ${x.firmados === 1 ? 'un acuerdo firmado' : `${x.firmados} acuerdos firmados`}: no se cancela.`);
  }
  const motivo = motivoRevisado(x.motivo);
  if (!motivo.ok) return motivo;
  return { ok: true, yaEstaba: false };
}
