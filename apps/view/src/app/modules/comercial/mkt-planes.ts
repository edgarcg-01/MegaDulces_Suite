import {
  DineroInvalido,
  centavos,
  formatearDinero,
  pesosACentavos,
  type ApoyoRenglonPlan,
  type AvancePlanProveedor,
  type CanalRenglonPlan,
  type CifrasDelPlan,
  type ConteosDelPlan,
  type EstadoPlanProveedor,
  type PlanEnBandeja,
  type RenglonDelPlan,
} from '@megadulces/contracts';
import { motivoHttp, type ErrorHttpLike } from '../almacen/shared/http-motivo';

/**
 * `[PAM.1.7]` R1.3 · C3 — Lo puro de las pantallas del plan del proveedor (`/mkt/planes` y `/mkt/planes/:id`): el año,
 * el dinero en centavos, los renglones del borrador y el orden de la bandeja. Ficha R1.3 de
 * `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`.
 *
 * Las reglas del plan viven en el servidor (`supplier-plans.reglas.ts`): aquí sólo se revisa lo que hace falta para
 * avisar al salir del campo (lo que falta y un monto que no se entiende). La pantalla manda y el servidor decide.
 * El dinero no pasa nunca por `number`: viaja en centavos enteros como texto y se suma con `bigint`.
 */

export const ETIQUETA_ESTADO_PLAN: Record<EstadoPlanProveedor, string> = {
  borrador: 'En borrador',
  comprometido: 'Comprometido',
  cerrado: 'Cerrado',
  cancelado: 'Cancelado',
};

/** El estado de un acuerdo MKTN001 ligado al plan, en las palabras de la bandeja de Acuerdos. */
export const ETIQUETA_ESTADO_ACUERDO: Record<string, string> = {
  borrador: 'Borrador',
  autorizado: 'Autorizado',
  vigente: 'Vigente',
  cerrado: 'Cumplió',
  no_cumplio: 'No cumplió',
  cancelado: 'Cancelado',
};

export const ETIQUETA_CANAL: Record<CanalRenglonPlan, string> = {
  punto_venta: 'Punto de venta',
  rd_vecinal: 'RD y vecinal',
  mayoreo: 'Mayoreo',
  todos: 'Todos',
};

export const ETIQUETA_APOYO: Record<ApoyoRenglonPlan, string> = {
  dinero: 'Dinero',
  producto: 'Producto',
  promocional: 'Promocional',
};

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const ANIO_MINIMO = 2020;
const ANIO_MAXIMO = 2100;
const FECHA = /^(\d{4})-(\d{2})-(\d{2})/;

const mayuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

// ── El año del plan (D45: de febrero a enero) ──────────────────────────────────────────────────

/**
 * El año que abre la bandeja: el del plan que corre y, en diciembre, el que viene. En enero ya se capturan los planes
 * que arrancan en febrero, así que enero abre el año del calendario (el plan que viene), no el que termina.
 */
export function anioQueAbre(hoy: string): number {
  const m = FECHA.exec(hoy);
  if (!m) return new Date().getFullYear();
  const anio = Number(m[1]);
  return Number(m[2]) === 12 ? anio + 1 : anio;
}

/** El año que pide la dirección (`?anio=`), si es uno que el servidor acepta; si no, el de omisión. */
export function anioDeParam(v: string | null | undefined, porOmision: number): number {
  const n = Number(v);
  return v && Number.isInteger(n) && n >= ANIO_MINIMO && n <= ANIO_MAXIMO ? n : porOmision;
}

/** Los doce meses del plan, como los guarda la base (`YYYY-MM-01`), de febrero de ese año a enero del siguiente. */
export function mesesDelPlan(anio: number): Array<{ value: string; label: string }> {
  return Array.from({ length: 12 }, (_, i) => {
    const mes = ((i + 1) % 12) + 1;
    const y = mes === 1 ? anio + 1 : anio;
    const value = `${y}-${String(mes).padStart(2, '0')}-01`;
    return { value, label: nombreDeMes(value) };
  });
}

/** `2027-03-01` → «Marzo 2027». */
export function nombreDeMes(mes: string | null | undefined): string {
  const m = FECHA.exec(mes ?? '');
  if (!m) return '—';
  return `${mayuscula(MESES[Number(m[2]) - 1] ?? '')} ${m[1]}`;
}

/** «de febrero de 2027 a enero de 2028». */
export const rangoDelPlan = (anio: number): string => `de febrero de ${anio} a enero de ${anio + 1}`;

/** `2027-03-10` → «10 mar 2027»; sin fecha, «—». */
export function fechaCorta(fecha: string | null | undefined): string {
  const m = FECHA.exec(fecha ?? '');
  if (!m) return '—';
  return `${Number(m[3])} ${MESES_CORTOS[Number(m[2]) - 1]} ${m[1]}`;
}

// ── El motivo de un error ─────────────────────────────────────────────────────────────────────

/**
 * El motivo de un error de `commercial/supplier-plans`, en palabras. `motivoHttp` es de almacén: en el 403 pide «el
 * permiso de inventario» y sin respuesta habla del WiFi de la bodega, que aquí sería un rótulo falso. Esos dos se dicen
 * para este módulo; el resto (el mensaje del servidor, el 409, el 500) lo dice `motivoHttp`.
 */
export function motivoDelPlan(e: ErrorHttpLike | null | undefined, accion: string): string {
  const status = Number(e?.status ?? 0);
  if (!status) return `No hubo respuesta del servidor al ${accion}. Revisa la conexión y vuelve a intentar.`;
  if (status === 403) return `Tu usuario no tiene permiso para ${accion}. Pídele a un administrador el permiso de Planes de proveedor.`;
  return motivoHttp(e, accion);
}

// ── El dinero ───────────────────────────────────────────────────────────────────────────────────

/** Centavos (texto entero) a «$12,500.00». Sin dato, «—»: nunca un cero pintado. */
export function pesos(c: string | null | undefined): string {
  if (c === null || c === undefined || c === '') return '—';
  try {
    return formatearDinero(centavos(c));
  } catch {
    return '—';
  }
}

/** Centavos a como se lee en el campo de captura: `1250050n` → `'12,500.50'`. */
function campoDeCentavos(n: bigint): string {
  const signo = n < 0n ? '-' : '';
  const a = n < 0n ? -n : n;
  const enteros = (a / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${signo}${enteros}.${(a % 100n).toString().padStart(2, '0')}`;
}

/** Para volver a poner un valor guardado en el campo de captura: `'1250000'` → `'12,500.00'`. */
export function pesosParaCampo(c: string | null | undefined): string {
  if (c === null || c === undefined || c === '') return '';
  try {
    return campoDeCentavos(centavos(c));
  } catch {
    return '';
  }
}

/**
 * Al salir del campo, lo que se entiende como monto queda escrito igual que lo guardado (`1250` → `1,250.00`), para que
 * la columna se lea pareja. Lo que no se entiende se deja como lo tecleó la persona: el aviso del renglón lo explica.
 */
export function valorParejo(v: string): string {
  const c = leerPesos(v);
  return c === null ? v : campoDeCentavos(c);
}

const MILES = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/;

/**
 * Lo que teclea la persona, a centavos. Se tolera la forma (`$12,500.00`, espacios) y nunca se adivina el significado:
 * una coma que no separa miles o más de dos decimales no son un monto (`null`). Es la misma lectura que el servidor.
 */
export function leerPesos(v: string | null | undefined): bigint | null {
  if (typeof v !== 'string') return null;
  let s = v.trim().replace(/^\$\s*/, '').replace(/\s+/g, '');
  if (!s) return null;
  if (MILES.test(s)) s = s.replace(/,/g, '');
  try {
    return pesosACentavos(s);
  } catch (e) {
    if (e instanceof DineroInvalido) return null;
    throw e;
  }
}

/** Un porcentaje del servidor (ya a un decimal); sin comprometido, «—». */
export function porcentaje(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return '—';
  return `${p.toLocaleString('es-MX', { maximumFractionDigits: 1 })} %`;
}

/** ¿El avance trae dinero? Sólo a quien gestiona Acuerdos (D40); quien sólo ve recibe conteos. */
export function conDinero(p: AvancePlanProveedor | CifrasDelPlan | ConteosDelPlan | null | undefined): p is CifrasDelPlan {
  return !!p && 'signed_cents' in p;
}

/** Suma centavos de varias filas; lo que viene vacío no suma (y no es un cero: quien llama lo cuenta aparte). */
export function sumarCentavos<T>(filas: readonly T[], de: (f: T) => string | null | undefined): bigint {
  let total = 0n;
  for (const f of filas) {
    const c = de(f);
    if (c === null || c === undefined || c === '') continue;
    try {
      total += centavos(c);
    } catch {
      /* un valor ilegible no suma */
    }
  }
  return total;
}

// ── La bandeja ──────────────────────────────────────────────────────────────────────────────────

export interface GruposDeBandeja {
  /** En borrador: esperan que la jefatura los marque comprometidos. El que lleva más tiempo, arriba. */
  porComprometer: PlanEnBandeja[];
  /**
   * Comprometidos, del menor al mayor avance firmado (lo que menos ha avanzado pide la mano primero), y al final los
   * cerrados. Juntos porque la tira del año suma los dos: así el total de la tabla es la cifra de arriba.
   */
  comprometidos: PlanEnBandeja[];
  /** Cancelados: sin monto comprometido, a un clic dentro de la misma tabla. */
  cancelados: PlanEnBandeja[];
}

const porNombre = (a: PlanEnBandeja, b: PlanEnBandeja): number => a.supplier.name.localeCompare(b.supplier.name, 'es');

export function agruparBandeja(planes: readonly PlanEnBandeja[]): GruposDeBandeja {
  const porComprometer = planes
    .filter((p) => p.status === 'borrador')
    .sort((a, b) => (a.updated_at ?? '').localeCompare(b.updated_at ?? '') || porNombre(a, b));
  const comprometidos = planes
    .filter((p) => p.status === 'comprometido')
    .sort((a, b) => {
      const x = a.progress.signed_pct;
      const y = b.progress.signed_pct;
      if (x === null && y !== null) return -1;
      if (y === null && x !== null) return 1;
      return (x ?? 0) - (y ?? 0) || porNombre(a, b);
    });
  const cerrados = planes.filter((p) => p.status === 'cerrado').sort(porNombre);
  const cancelados = planes.filter((p) => p.status === 'cancelado').sort(porNombre);
  return { porComprometer, comprometidos: [...comprometidos, ...cerrados], cancelados };
}

/** Días completos entre una marca de tiempo (su día en México) y hoy; sin fecha, `null`. */
export function diasDesde(diaMx: string, hoy: string): number | null {
  const a = FECHA.exec(diaMx);
  const b = FECHA.exec(hoy);
  if (!a || !b) return null;
  const ms = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3])) - Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  return Math.max(0, Math.round(ms / 86_400_000));
}

// ── El borrador: los renglones que se capturan ─────────────────────────────────────────────────

/** Un renglón como se captura en la tabla. El valor se guarda como lo tecleó la persona hasta que se manda. */
export interface RenglonEditable {
  /** Llave de la fila en la pantalla: estable aunque el renglón todavía no tenga id. */
  key: string;
  id: string | null;
  month: string;
  /** La temporada o la campaña, en un solo campo: `temporada:<id>`, `campana:<id>` o vacío. */
  enQue: string;
  activity_id: string;
  channel: CanalRenglonPlan;
  support_type: ApoyoRenglonPlan;
  description: string;
  valor: string;
}

let siguiente = 0;
const llaveNueva = (): string => `r${++siguiente}-${Date.now().toString(36)}`;

/** De lo guardado a la fila editable. */
export function desdeRenglon(r: RenglonDelPlan): RenglonEditable {
  return {
    key: llaveNueva(),
    id: r.id,
    month: r.month,
    enQue: r.season_id ? `temporada:${r.season_id}` : r.campaign_id ? `campana:${r.campaign_id}` : '',
    activity_id: r.activity_id,
    channel: r.channel,
    support_type: r.support_type,
    description: r.description ?? '',
    valor: pesosParaCampo(r.amount_cents),
  };
}

/**
 * Un renglón nuevo. Lo que el sistema ya sabe se propone: el mes, la temporada o campaña, la activación, el canal y el
 * apoyo del renglón de arriba (un plan llega mes por mes); el primero arranca en febrero, en todos los canales y en
 * dinero. La descripción y el valor siempre los pone la persona.
 */
export function renglonNuevo(anio: number, anterior?: RenglonEditable | null): RenglonEditable {
  return {
    key: llaveNueva(),
    id: null,
    month: anterior?.month || `${anio}-02-01`,
    enQue: anterior?.enQue ?? '',
    activity_id: anterior?.activity_id ?? '',
    channel: anterior?.channel ?? 'todos',
    support_type: anterior?.support_type ?? 'dinero',
    description: '',
    valor: '',
  };
}

/** Lo que se manda al guardar el borrador (`PUT :id/lines`): el borrador entero. */
export function aDto(r: RenglonEditable): Record<string, string | null> {
  const [tipo, idDe] = r.enQue.split(':');
  return {
    id: r.id,
    month: r.month || null,
    season_id: tipo === 'temporada' ? idDe : null,
    campaign_id: tipo === 'campana' ? idDe : null,
    activity_id: r.activity_id || null,
    channel: r.channel,
    support_type: r.support_type,
    description: r.description.trim() || null,
    amount_mxn_before_vat: r.valor.trim() || null,
  };
}

/**
 * Lo que se avisa al salir del campo: lo que falta y un monto que no se entiende. `null` si no hay nada que decir. El
 * resto (un mes fuera del año, una temporada que ya no se usa) lo contesta el servidor al guardar, con el renglón.
 */
export function revisarRenglon(r: RenglonEditable): string | null {
  if (!r.month) return 'Elige el mes.';
  if (!r.activity_id) return 'Elige la activación.';
  if (r.support_type !== 'dinero' && !r.description.trim()) {
    return r.support_type === 'producto' ? 'Describe el producto que da el proveedor.' : 'Describe el promocional que da el proveedor.';
  }
  if (!r.valor.trim()) return 'Pon el valor en pesos, sin IVA.';
  const c = leerPesos(r.valor);
  if (c === null) return 'El valor es un monto en pesos, por ejemplo 12500.00.';
  if (c <= 0n) return 'El valor tiene que ser mayor que cero.';
  return null;
}

/**
 * La firma de lo capturado, para saber si hay cambios sin guardar. Ni la llave de la fila ni el orden cuentan: los
 * renglones no tienen posición en el servidor, así que ordenar la tabla no es un cambio.
 */
export function firmaDelBorrador(filas: readonly RenglonEditable[]): string {
  // El valor cuenta por lo que vale (`1250` y `1,250.00` son lo mismo), no por cómo se escribió.
  return JSON.stringify(filas.map((f) => {
    const c = leerPesos(f.valor);
    return JSON.stringify({ ...aDto(f), amount_mxn_before_vat: c === null ? (f.valor.trim() || null) : c.toString() });
  }).sort());
}

/** Compara dos renglones de la captura por una columna: el valor como monto (no como texto), lo demás como texto. */
export function compararCaptura(a: RenglonEditable, b: RenglonEditable, campo: string): number {
  if (campo === 'valor') {
    const x = leerPesos(a.valor);
    const y = leerPesos(b.valor);
    if (x === null || y === null) return x === y ? 0 : x === null ? -1 : 1;
    return x < y ? -1 : x > y ? 1 : 0;
  }
  const x = String((a as unknown as Record<string, unknown>)[campo] ?? '');
  const y = String((b as unknown as Record<string, unknown>)[campo] ?? '');
  return x.localeCompare(y, 'es');
}

/** El total de lo capturado y cuántos renglones todavía no tienen un valor que se entienda. */
export function totalDelBorrador(filas: readonly RenglonEditable[]): { centavos: bigint; sinValor: number } {
  let total = 0n;
  let sinValor = 0;
  for (const f of filas) {
    const c = leerPesos(f.valor);
    if (c === null || c <= 0n) sinValor++;
    else total += c;
  }
  return { centavos: total, sinValor };
}

/** Una llave de idempotencia para el ajuste: repetir el mismo envío no duplica el renglón (D47). */
export function llaveDeAjuste(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `ajuste-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
