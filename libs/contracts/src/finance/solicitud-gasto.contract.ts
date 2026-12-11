/**
 * `[PGP.122]` — **La solicitud de gasto nace en la Suite.** Las reglas que leen la pantalla y el
 * servidor: qué entra (alcance), qué fechas lleva, cómo se escribe en Kepler lo que la ampara y qué
 * falta para poder pedirla.
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_SOLICITUD_DE_GASTO.md` (anexo S de PGP).
 *
 * ## Por qué vive aquí
 * La misma respuesta la necesitan el botón «Pedir» (que se enciende o no) y el `400` del servidor (que
 * lo impide de verdad). Escrita dos veces se separa — el defecto que ADR-056 midió ocho veces.
 *
 * ## Decisiones que codifica (Francisco, 2026-11-14)
 *  · **DS3 — alcance v1:** acreedores de gasto operativo `G…` (incluidos `GNF…`, viáticos y arrastre).
 *    Fuera: nómina `GN001`, comisiones bancarias `GB…` (las arma el estado de cuenta, CB.62), tarjetas
 *    `TC…`, préstamos `A…`, compras `C…` y sucursales `TI…`; y los renglones a SUA (601-015), impuestos
 *    (761–763), activo fijo (150) y capital de créditos (210). Lo de fuera se sigue capturando en Kepler.
 *    Medido (30 días al 13-nov): 960 de 1,394 solicitudes entran, $5.07 M.
 *  · **DS15 — dos fechas:** la **fecha de solicitud** (va a «Fecha», `kdm1.c9`) y la **fecha del
 *    documento que ampara el gasto** (Kepler no tiene campo: va en un renglón de comentario `AMPARA …`,
 *    `kdm1.c25`, y su folio en la referencia `c11`; el gasto X-A-10 hereda los dos: 99.7 % y 100 %).
 *  · **El principio:** la Suite llena y la persona valida. Esta compuerta no pide nada que una fuente
 *    (el CFDI del SAT, el lector del ticket, el hábito del acreedor) ya contestó.
 */

import { faltaParaMandar, type EvidenciaAdjunta } from './aporte-solicitante.contract';
import { clabeValida } from './clabe.contract';

/** `finance.expense_proofs.origen` del vale que nació como solicitud en la Suite (sin folio de Kepler). */
export const ORIGEN_SOLICITUD_SUITE = 'solicitud' as const;

// ── Alcance (DS3) ───────────────────────────────────────────────────────────────────────────

export type Alcance = { dentro: true } | { dentro: false; motivo: string };

/**
 * ¿Este acreedor (`kdxd.c2`) entra en la primera versión? La clave de Kepler ya codifica la clase:
 * `G` + inicial del nombre (o `GF`/`GNF` + inicial). `GN001` es la nómina; las demás `GN…` son
 * proveedores cuyo nombre empieza con N (medido en `kdxd`, 2026-11-15).
 */
export function alcanceDelAcreedor(clave: string | null | undefined): Alcance {
  const c = String(clave ?? '').trim().toUpperCase();
  if (!c) return { dentro: false, motivo: 'Falta el acreedor' };
  /*
   * ⭐ `[PGP.122.22]` **La nómina (`GN001`) ENTRA, por decisión de Edgar (2026-12-04): «que puedan
   * subir las nóminas».** Hasta hoy estaba fuera por DS3 (Francisco, 2026-11-14), con el motivo «tiene
   * su propio flujo: se sigue capturando en Kepler».
   *
   * ⚠️ Lo que esa exclusión protegía, y que ahora queda a cargo de quien captura: la nómina ya existe
   * TRES veces en Kepler (`X-A-15` es la provisión y `X-A-10` su espejo), así que una solicitud por
   * esta vía puede terminar en un documento de más si alguien también la teclea allá. No lo impide
   * ningún candado: se decide y se vigila.
   *
   * ⛔ El predicado vivía en CINCO lugares (este juez, la columna del buscador, la búsqueda por RFC,
   * la de autoridades y la bandeja del SAT). Se quitó en los cinco: dejar uno habría hecho que el
   * acreedor apareciera y algo más fallara después, que es el defecto más caro de diagnosticar.
   */
  if (c.startsWith('GB')) return { dentro: false, motivo: 'Las comisiones bancarias (GB…) las arma el estado de cuenta: no se piden aquí' };
  if (!c.startsWith('G')) return { dentro: false, motivo: `El acreedor ${c} no es de gasto (G…): tarjetas, préstamos, compras y sucursales se capturan en Kepler` };
  return { dentro: true };
}

/**
 * Las cuentas que NO se piden aquí aunque pasen por una solicitud: se capturan en Kepler. `[PGP.122.17]` El activo fijo
 * (`150`) salió de la lista: DS47 (Francisco, 2026-11-21) lo deja entrar con su propio formulario (`faltaDelActivo`).
 * Impuestos, SUA y capital esperan el suyo (DS52).
 */
export const CUENTAS_FUERA_DE_ALCANCE: ReadonlyArray<{ prefijo: string; que: string }> = [
  // `[PGP.122.19]` SUA (601-015) e impuestos (761–763) salieron de aquí: ahora los pide Contabilidad (DS60, `esCuentaDeImpuesto`).
  { prefijo: '210', que: 'capital de créditos' },
];

// ── `[PGP.122.19]` Los impuestos y el SUA (anexo S §22) ───────────────────────────────────────

/**
 * DS61 (DS52): las cuentas de impuestos y seguridad social — `760` (predial, cedular), `761` (ISR, recargos, no
 * deducibles), `762`, `763` (impuesto sobre nómina) y `601-015` (SUA, INFONAVIT). Medido en 12 meses: 151 solicitudes y
 * $7.23 M, 135 en CEDIS, 120 pedidas por «CONTABILIDAD». DS60: sólo Contabilidad las pide.
 */
export const CUENTAS_DE_IMPUESTO: readonly string[] = ['760', '761', '762', '763', '601-015'];
export const MOTIVO_SOLO_CONTABILIDAD = 'Los impuestos y el SUA los pide Contabilidad';
/** La línea de captura o la referencia del pago: la del SUA llega a ~55 caracteres. */
export const LARGO_REFERENCIA_PAGO = 80;
/** Registro patronal, establecimiento, folio u operación: lo que identifica el documento (va a `c11`, 20, y a `c25`). */
export const LARGO_FOLIO_IMPUESTO = 30;

/** ¿La cuenta del concepto es de impuestos o seguridad social? */
export function esCuentaDeImpuesto(cuenta: string | null | undefined): boolean {
  const c = String(cuenta ?? '').trim();
  return !!c && CUENTAS_DE_IMPUESTO.some((p) => c === p || c.startsWith(`${p}-`));
}

/** Por qué esta persona no puede pedir ese concepto (es de impuestos y no tiene la clave), o `null`. */
export function impuestoNoPermitido(cuenta: string | null | undefined, puedeImpuestos: boolean | null | undefined): string | null {
  return esCuentaDeImpuesto(cuenta) && puedeImpuestos !== true ? MOTIVO_SOLO_CONTABILIDAD : null;
}

/**
 * Lo que dice el documento de la autoridad (formato de pago SIPARE, acuse del SAT, línea de captura estatal, ficha del
 * INFONAVIT o de FONACOT). Lo propone el lector (DS65) y lo revisa quien pide; el contador sólo pondera (DS66).
 */
export interface DatosDelImpuesto {
  /** `YYYY-MM`: el mes que se paga (el bimestre del INFONAVIT sale de él). */
  periodo: string | null;
  /** La línea de captura o la referencia: lo que el banco necesita para pagar. */
  referencia: string | null;
  /** `YYYY-MM-DD`: la fecha límite o la vigencia de la línea. Es la fecha de pago. */
  fecha_limite: string | null;
  /** Registro patronal, establecimiento, folio SUA u operación (opcional). */
  folio?: string | null;
}

const PERIODO_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
/** ¿Es un periodo `YYYY-MM`? */
export function periodoValido(p: string | null | undefined): boolean {
  return PERIODO_RE.test(String(p ?? '').trim());
}
/** El periodo como lo escribe Contabilidad en Kepler: `YYYY-MM` → `MM-YYYY`. */
export function periodoEnKepler(p: string): string {
  const m = PERIODO_RE.exec(String(p).trim());
  return m ? `${m[2]}-${m[1]}` : '';
}

/** Lo que llega de la pantalla, limpio; `null` si no trae nada. La referencia se guarda sin espacios de más. */
export function impuestoLimpio(x: unknown): DatosDelImpuesto | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const txt = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
  return {
    periodo: txt(o['periodo']) || null,
    referencia: txt(o['referencia']) || null,
    fecha_limite: txt(o['fecha_limite']) || null,
    folio: txt(o['folio']) || null,
  };
}

/**
 * DS66 — **El contador sólo pondera.** Reparte `total` según los pesos (porcentajes o cualquier proporción), al centavo:
 * cada parte se redondea hacia abajo y los centavos que sobran van a las de mayor residuo. La suma da el total exacto.
 * Un peso no positivo o un total no positivo da `null` (no se inventa un reparto).
 */
export function repartirPorPonderacion(total: number, pesos: readonly number[]): number[] | null {
  const t = Math.round(Number(total) * 100);
  if (!(t > 0) || !pesos.length || pesos.some((p) => !(Number(p) > 0))) return null;
  const suma = pesos.reduce((a, p) => a + Number(p), 0);
  const exactos = pesos.map((p) => (t * Number(p)) / suma);
  const base = exactos.map((e) => Math.floor(e));
  let resto = t - base.reduce((a, b) => a + b, 0);
  const orden = exactos.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of orden) { if (resto <= 0) break; base[i] += 1; resto -= 1; }
  return base.map((c) => c / 100);
}

/**
 * La ponderación de un reparto anterior, en porcentaje con dos decimales (para proponerla en el siguiente periodo).
 * Suma EXACTAMENTE 100: redondear cada parte por su lado daba 99.99 con tres partes iguales, y la pantalla habría pedido
 * «tiene que dar 100 %» sobre una propuesta que la persona no tocó. Los renglones en cero se quedan en cero.
 */
export function ponderacionDe(importes: readonly number[]): number[] {
  const limpios = importes.map((x) => Math.max(0, Number(x) || 0));
  const positivos = limpios.map((x, i) => ({ x, i })).filter((p) => p.x > 0);
  const partes = positivos.length ? repartirPorPonderacion(100, positivos.map((p) => p.x)) : null;
  const out = limpios.map(() => 0);
  positivos.forEach((p, k) => { out[p.i] = partes?.[k] ?? 0; });
  return out;
}

/**
 * Lo que falta en una solicitud de impuestos, o `[]` si no lleva renglones de impuestos. La usan la pantalla y el
 * servidor (que la corre con la cuenta del catálogo de Kepler, no con la que mande la pantalla).
 */
export function faltaDelImpuesto(e: {
  renglones: readonly Pick<RenglonDeLaSolicitud, 'cuenta'>[];
  comprobante?: ComprobanteDeLaSolicitud | null;
  impuesto?: DatosDelImpuesto | null;
  iva?: number | null;
  puede_impuestos?: boolean | null;
  /** `YYYY-MM-DD` (hoy en México): una línea de captura vencida no sirve para pagar. */
  fecha_solicitud?: string | null;
}): FaltanteSolicitud[] {
  const deImpuesto = e.renglones.map((r) => esCuentaDeImpuesto(r.cuenta));
  if (!deImpuesto.some(Boolean)) return [];
  const no = (motivo: string): FaltanteSolicitud => ({ id: 'impuesto', label: 'El impuesto', motivo });
  if (e.puede_impuestos !== true) return [no(MOTIVO_SOLO_CONTABILIDAD)];
  const out: FaltanteSolicitud[] = [];
  const otro = deImpuesto.findIndex((x) => !x);
  if (otro >= 0) out.push(no(`una solicitud de impuestos sólo lleva renglones de impuestos: el renglón ${otro + 1} es de gasto`));
  if (e.comprobante?.tipo !== 'formato_pago') out.push(no('el documento de un impuesto es el de la autoridad (formato de pago, acuse o línea de captura)'));
  if (Math.round(Number(e.iva ?? 0) * 100) !== 0) out.push(no('un impuesto no lleva IVA'));
  const d = e.impuesto;
  if (!periodoValido(d?.periodo)) out.push(no('falta el periodo que se paga (mes y año)'));
  const ref = String(d?.referencia ?? '').trim();
  if (!ref) out.push(no('falta la línea de captura o la referencia del pago'));
  else if (ref.length > LARGO_REFERENCIA_PAGO) out.push(no(`la línea de captura no cabe (${LARGO_REFERENCIA_PAGO} caracteres)`));
  if (!fechaReal(d?.fecha_limite)) out.push(no('falta la fecha límite de pago'));
  else if (fechaReal(e.fecha_solicitud) && String(d?.fecha_limite) < String(e.fecha_solicitud)) {
    out.push(no(`la línea de captura venció el ${fechaCorta(String(d?.fecha_limite))}: pide una nueva a la autoridad`));
  }
  if (String(d?.folio ?? '').trim().length > LARGO_FOLIO_IMPUESTO) out.push(no(`el folio o registro no cabe (${LARGO_FOLIO_IMPUESTO} caracteres)`));
  return out;
}

// ── `[PGP.122.19]` El lector del documento de la autoridad (DS65) ─────────────────────────────

/**
 * Qué obligación paga el documento. Con ella (y con el estado o municipio, en las locales) se busca al acreedor en el
 * catálogo de Kepler: en la 00, SAT = `GS007`, SUA = `GS008`, Guanajuato = `GS009`, Michoacán = `GS010`, FONACOT =
 * `GF002` (medido el 2026-12-02). El INFONAVIT no tiene acreedor propio: se elige a mano.
 */
export type TipoDeObligacion = 'sat' | 'imss' | 'infonavit' | 'fonacot' | 'estatal' | 'municipal' | 'otro';
export const TIPOS_DE_OBLIGACION: readonly TipoDeObligacion[] = ['sat', 'imss', 'infonavit', 'fonacot', 'estatal', 'municipal', 'otro'];

/** Lo que el lector sacó del documento. El modelo COPIA lo impreso; el periodo y la fecha los convierte el código. */
export interface LeidoDelFormatoDePago {
  /** El nombre de la autoridad, como viene impreso. */
  autoridad: string | null;
  tipo: TipoDeObligacion | null;
  /** El estado o el municipio, en un impuesto local. */
  entidad: string | null;
  /** `YYYY-MM`: el mes que se paga. */
  periodo: string | null;
  periodo_impreso: string | null;
  /** El total a pagar, en pesos. */
  importe: number | null;
  /** Los conceptos con su importe, si el documento los trae (IMSS/RCV/vivienda, conceptos del SAT, aportación y recargos). */
  desglose: Array<{ concepto: string; importe: number }>;
  /** `YYYY-MM-DD`: la fecha límite o la vigencia de la línea. Puede ser futura: es la fecha de pago. */
  fecha_limite: string | null;
  fecha_limite_impresa: string | null;
  /** La línea de captura o la referencia, sin espacios. */
  referencia: string | null;
  /** La CLABE del convenio, sólo si sus 18 dígitos cuadran con el dígito de control. */
  clabe: string | null;
  /** Folio SUA, número de operación o de declaración. */
  folio: string | null;
  /** Registro patronal, clave del centro de trabajo o establecimiento: con él se busca el reparto del periodo anterior. */
  registro: string | null;
}

/** La respuesta del lector: todo PROPONE; la persona revisa y sólo pondera (DS66). */
export interface LecturaDelFormatoDePago {
  /** `false` = no se pudo leer o no es un documento de la autoridad: se captura a mano (no se inventa nada). */
  legible: boolean;
  motivo: string | null;
  leido: LeidoDelFormatoDePago | null;
  /** El acreedor de esa autoridad en el catálogo de esa sucursal, si es UNO. */
  acreedor: AcreedorDeGasto | null;
  /** Lo que hay que revisar antes de pedir: el desglose no suma, la línea venció, el periodo era un bimestre… */
  avisos: string[];
}

const MESES_ES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
const sinAcentos = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

/**
 * El periodo impreso → `YYYY-MM`. Acepta «10-2026», «10/2026», «2026-10», «202610», «OCTUBRE 2026», «OCT-26» y el
 * bimestre («5o bimestre 2026», «bimestre 05/2026»), que se vuelve su ÚLTIMO mes y se marca para que la persona lo revise.
 * Un año fuera de 2000–2099 o un mes que no existe da `null`: no se adivina.
 */
export function periodoDeTexto(texto: string | null | undefined): { periodo: string | null; bimestral: boolean } {
  const t = sinAcentos(String(texto ?? '')).trim();
  const nada = { periodo: null, bimestral: false };
  if (!t) return nada;
  const anio = (a: string) => { const n = a.length === 2 ? 2000 + Number(a) : Number(a); return n >= 2000 && n <= 2099 ? n : null; };
  const fmt = (a: number | null, m: number) => (a && m >= 1 && m <= 12 ? `${a}-${String(m).padStart(2, '0')}` : null);
  if (/BIMESTRE/.test(t)) {
    const m = /(?:^|\D)([1-6])\s*(?:O|º|°|ER|DO|TO|VO)?\.?\s*BIMESTRE|BIMESTRE\D{0,4}0?([1-6])(?:\D|$)/.exec(t);
    const a = /(20\d{2})/.exec(t);
    const n = Number(m?.[1] ?? m?.[2] ?? 0);
    const p = n && a ? fmt(anio(a[1]), n * 2) : null;
    return { periodo: p, bimestral: !!p };
  }
  const mesNombre = MESES_ES.findIndex((m) => new RegExp(`\\b${m}[A-Z]*\\b`).test(t));
  if (mesNombre >= 0) {
    const a = /\b(20\d{2}|\d{2})\b/.exec(t.replace(new RegExp(`\\b${MESES_ES[mesNombre]}[A-Z]*\\b`), ' '));
    return { periodo: a ? fmt(anio(a[1]), mesNombre + 1) : null, bimestral: false };
  }
  // Puede venir con su rótulo («PERIODO: 10-2026»): se busca dentro del texto, sin pegarse a otros dígitos.
  let m = /(?:^|\D)(\d{1,2})\s*[-/.]\s*(20\d{2})(?!\d)/.exec(t);
  if (m) return { periodo: fmt(anio(m[2]), Number(m[1])), bimestral: false };
  m = /(?:^|\D)(20\d{2})\s*[-/.]\s*(\d{1,2})(?!\d)/.exec(t) ?? /^(20\d{2})(\d{2})$/.exec(t);
  if (m) return { periodo: fmt(anio(m[1]), Number(m[2])), bimestral: false };
  return nada;
}

/**
 * La línea de captura o la referencia: mayúsculas y sin espacios. Los guiones se CONSERVAN: el SIPARE la imprime con
 * guiones y no se midió si el banco los pide o no (no se adivina; lo que se manda es lo impreso).
 */
export function referenciaDePago(texto: string | null | undefined): string | null {
  const t = String(texto ?? '').toUpperCase().replace(/\s/g, '');
  return t && /^[A-Z0-9][A-Z0-9-]*$/.test(t) && t.length <= LARGO_REFERENCIA_PAGO ? t : null;
}

/**
 * El acreedor de la autoridad entre los del catálogo (`G*`), por su nombre: el SAT por «TRIBUTARIA», el SUA por
 * «AUTODETERMINACION» o el IMSS, FONACOT e INFONAVIT por su nombre; uno estatal o municipal además por el estado o el
 * municipio («MICHOACAN», «LA PIEDAD»), sin confundir la junta de agua del mismo municipio. Sólo si queda UNO.
 */
export function acreedorDeLaAutoridad(
  leido: Pick<LeidoDelFormatoDePago, 'tipo' | 'entidad'> | null,
  candidatos: readonly AcreedorDeGasto[],
): AcreedorDeGasto | null {
  if (!leido?.tipo) return null;
  const REGLA: Record<TipoDeObligacion, RegExp | null> = {
    sat: /TRIBUTARIA|\bSAT\b/,
    imss: /AUTODETERMINACION|\(SUA\)|\bSUA\b|SEGURO SOCIAL|\bIMSS\b/,
    infonavit: /INFONAVIT/,
    fonacot: /FONACOT/,
    estatal: /FINANZAS|TESORERIA|GOBIERNO DEL ESTADO/,
    municipal: /\bMUNICIPIO\b|AYUNTAMIENTO|\bGOBIERNO DE\b|TESORERIA MUNICIPAL/,
    otro: null,
  };
  const regla = REGLA[leido.tipo];
  if (!regla) return null;
  const local = leido.tipo === 'estatal' || leido.tipo === 'municipal';
  const palabras = sinAcentos(String(leido.entidad ?? '')).split(/[^A-Z]+/).filter((p) => p.length >= 4 && !['ESTADO', 'MUNICIPIO', 'LIBRE', 'SOBERANO'].includes(p));
  if (local && !palabras.length) return null;
  const quedan = candidatos.filter((c) => {
    const n = sinAcentos(String(c.nombre ?? ''));
    if (!regla.test(n) || /AGUA/.test(n)) return false;
    return !local || palabras.some((p) => new RegExp(`\\b${p}\\b`).test(n));
  });
  return quedan.length === 1 ? quedan[0] : null;
}

/** Lo que la persona tiene que revisar de una lectura (nunca bloquea: lo que bloquea es `faltaDelImpuesto` al pedir). */
export function avisosDeLaLectura(
  leido: LeidoDelFormatoDePago,
  extra: { hoy: string; bimestral?: boolean; clabe_rechazada?: boolean; varios_formatos?: boolean; es_recibo_de_pago?: boolean },
): string[] {
  const out: string[] = [];
  const pesos = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (extra.es_recibo_de_pago) out.push('Parece el recibo del banco, no el formato de la autoridad: el recibo sirve para comprobar el pago, no para pedirlo');
  if (extra.varios_formatos) out.push('El documento trae varios formatos: se leyó el primero. Pide uno por solicitud');
  if (leido.importe != null && leido.desglose.length) {
    const suma = Math.round(leido.desglose.reduce((a, d) => a + d.importe, 0) * 100) / 100;
    if (Math.abs(suma - leido.importe) > 1) out.push(`El desglose suma ${pesos(suma)} y el total dice ${pesos(leido.importe)}: revisa el importe`);
  }
  if (leido.importe == null) out.push('No se leyó el total a pagar: tecléalo');
  if (extra.bimestral) out.push('El documento trae un bimestre: se propuso su último mes como periodo, revísalo');
  if (!leido.periodo) out.push('No se leyó el periodo: tecléalo');
  if (!leido.referencia) out.push('No se leyó la línea de captura: tecléala');
  if (!leido.fecha_limite) out.push('No se leyó la fecha límite: tecléala');
  else if (fechaReal(extra.hoy) && leido.fecha_limite < extra.hoy) out.push(`La fecha límite (${fechaCorta(leido.fecha_limite)}) ya pasó: pide una línea nueva a la autoridad`);
  if (extra.clabe_rechazada) out.push('La CLABE leída no cuadra con su dígito de control: no se propuso');
  return out;
}

// ── `[PGP.122.20]` El recibo de un impuesto ya pagado (anexo S §22.8) ─────────────────────────

/**
 * DS69: la factura que una autoridad emite DESPUÉS de cobrar (pagada en una sola exhibición) es el RECIBO de un
 * impuesto que ya se pidió y se pagó: no pide un pago. La clave del SAT no los distingue (Michoacán usa la 93161700
 * para el impuesto sobre nómina y para el refrendo de placas): los distinguen el emisor y la descripción. Medido en
 * 12 meses (130 recibos, en prod y sólo lectura): el impuesto sobre nómina (36) va a la cuenta 763 y las cuotas del
 * IMSS (62) y el INFONAVIT (32) al SUA (601-015), sin uno solo en una cuenta de gasto. El refrendo y los derechos
 * (certificados) no son impuesto: siguen siendo un gasto.
 */
export interface ReciboDeImpuesto {
  tipo: 'isn' | 'imss' | 'infonavit';
  /** Para la frase «la factura es el recibo …», con su preposición: «del impuesto sobre nómina». */
  que: string;
}

/** DS69: el recibo de un impuesto ya pagado, por el emisor y la descripción de sus conceptos; si no lo es, `null`. */
export function reciboDeImpuesto(
  f: { emisor_nombre?: string | null; descripciones?: readonly (string | null | undefined)[] | null } | null | undefined,
): ReciboDeImpuesto | null {
  if (!f) return null;
  const emisor = sinAcentos(String(f.emisor_nombre ?? ''));
  // Emisor Y descripción, en los tres (revisión independiente del PR): una multa o un capital constitutivo del IMSS no es
  // «las cuotas», y una «asesoría en finanzas y nómina» de un proveedor no es el impuesto. Medido: las 62 del IMSS dicen
  // «Cuotas IMSS» y las 32 del INFONAVIT «AMORTIZACION» o «Aportacion s/Credito».
  const dice = (re: RegExp) => (f.descripciones ?? []).some((d) => re.test(sinAcentos(String(d ?? ''))));
  if (/SEGURO SOCIAL/.test(emisor)) return dice(/CUOTA/) ? { tipo: 'imss', que: 'de las cuotas del IMSS (el SUA)' } : null;
  if (/INFONAVIT|FONDO NACIONAL DE LA VIVIENDA/.test(emisor)) return dice(/AMORTIZ|APORTACI/) ? { tipo: 'infonavit', que: 'del INFONAVIT (el SUA)' } : null;
  if (!/GOBIERNO|SECRETARIA DE FINANZAS|TESORERIA/.test(emisor)) return null;
  return dice(/EROGA|REMUNERACI|IMPUESTO.*NOMINA|SOBRE SUELDO/) ? { tipo: 'isn', que: 'del impuesto sobre nómina' } : null;
}

/** `[PGP.122.20]` `GET …/recibo-de-impuesto?uuid=`: lo de DS69 para una factura del SAT elegida por su UUID (la bandeja). */
export interface ReciboDeLaFactura {
  recibo: ReciboDeImpuesto | null;
  /** Igual que en `LecturaDelComprobante`: `[]` = se buscó y no está; `null` = no se pudo buscar (o no es recibo). */
  ya_pedido: DuplicadoProbable[] | null;
}

/**
 * DS69: dónde se busca la solicitud de un recibo, en días alrededor de la fecha de la factura. Medido: la solicitud
 * va de 4 a 37 días ANTES del recibo (la autoridad factura después de cobrar).
 */
export const VENTANA_DEL_RECIBO = { antes: 60, despues: 5 } as const;
/**
 * DS68: con un acreedor de la autoridad, el aviso de duplicados mira 60 días atrás y las 9 bases. Con los demás sigue
 * siendo la misma base y el mismo día: a 60 días saldría en el 24 % de las solicitudes (1,742 de 7,226: rentas y
 * servicios de importe fijo) y en otra base el mismo día son cargos por tienda (98 de 101 pares).
 */
export const DIAS_DUPLICADO_AUTORIDAD = 60;

const pesosMx = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Una solicitud ya pedida, en una línea: «X-A-15 08/0000416 del 13/11/2026 (PERIODO: 10-2026), $16,349.00 con impuestos; gasto X-A-10 08/0000380 del 17/11/2026». */
export function textoDeLaSolicitud(d: DuplicadoProbable): string {
  const fecha = fechaReal(d.fecha) ? ` del ${fechaCorta(d.fecha)}` : '';
  const nota = String(d.nota ?? '').trim() ? ` (${String(d.nota).trim()})` : '';
  // Sin folio no se afirma «sin firmar»: un vale firmado sigue sin folio mientras su escritura en Kepler espera (revisión del PR).
  if (d.donde === 'suite') return `vale de la Suite${d.folio ? ` (X-A-15 ${d.sucursal ? `${d.sucursal}/` : ''}${d.folio})` : ', todavía sin folio de Kepler'}${fecha}, ${pesosMx(d.total)} con impuestos`;
  // Sin el dato (un servidor anterior no lo manda) no se dice nada; `null` es «se buscó y no hay» un X-A-10 LIGADO a ella
  // (`c39`; 173 de 193 lo tienen): un gasto capturado sin la liga no se ve, por eso no se dice «sin gasto» a secas.
  const gasto = d.gasto
    ? `; gasto X-A-10 ${d.sucursal ? `${d.sucursal}/` : ''}${d.gasto.folio}${fechaReal(d.gasto.fecha) ? ` del ${fechaCorta(d.gasto.fecha)}` : ''}`
    : d.gasto === null ? '; sin gasto ligado' : '';
  return `X-A-15 ${d.sucursal ? `${d.sucursal}/` : ''}${d.folio ?? ''}${fecha}${nota}, ${pesosMx(d.total)} con impuestos${gasto}`;
}

/**
 * DS69: por qué no se pide con este recibo, o `null` si no es el recibo de un impuesto. Bloquea siempre (pantalla y
 * servidor): un recibo no pide un pago, y un impuesto no se registra con un concepto de gasto. Con su solicitud
 * encontrada la nombra; sin ella dice por qué casi nunca se encuentra la del SUA (va por base y junta varios registros
 * patronales: casaron 21 de 62 recibos del IMSS y 2 de 32 del INFONAVIT; el impuesto sobre nómina, 36 de 36).
 * `yaPedido` null = no se pudo buscar: se dice así, nunca como «no se encontró».
 */
export function frenoDelRecibo(recibo: ReciboDeImpuesto | null | undefined, yaPedido: readonly DuplicadoProbable[] | null | undefined): FaltanteSolicitud | null {
  if (!recibo) return null;
  const base = `la factura es el recibo ${recibo.que}, ya pagado: no se pide otra vez`;
  const sua = recibo.tipo === 'isn' ? '' : ' (el SUA se pide por base y junta varios registros patronales: su importe casi nunca es el del recibo)';
  const motivo = !yaPedido
    ? `${base}. No se pudo revisar su solicitud en Kepler; si de verdad no se pidió, captúrala en Kepler`
    : yaPedido.length
      ? `${base}. Su solicitud: ${yaPedido.map(textoDeLaSolicitud).join(' · ')}`
      : `${base}. No se encontró su solicitud por el mismo importe en las 9 bases${sua}; si de verdad no se pidió, captúrala en Kepler`;
  return { id: 'recibo', label: 'El comprobante', motivo };
}

// ── `[PGP.122.17]` La compra de un activo (anexo S §20) ───────────────────────────────────────

/**
 * DS53 (Francisco, 2026-11-21): es activo lo que cuesta **más de $5,000 por unidad** (sin IVA, el importe del renglón
 * entre cuántos) y dura más de 12 meses; lo demás es gasto. Medido: el 64 % de los renglones de «activo» del último año
 * era de $5,000 o menos (el 5.7 % del dinero).
 */
export const UMBRAL_ACTIVO_POR_UNIDAD = 5000;
/** Hasta cuántos bienes en un renglón (DS55: cada unidad es un activo). */
export const MAX_CANTIDAD_ACTIVO = 999;
/** El largo de «qué es»: el bien, con marca y modelo. */
export const LARGO_DESCRIPCION_ACTIVO = 200;

/** Lo que quien pide dice del bien. El resguardo NO va aquí: lo asigna Control de Activos en el alta (DS56). */
export interface ActivoDelRenglon {
  /** «¿Es un bien nuevo, o una reparación, refacción o consumible?». `gasto` = no es activo: va con un concepto de gasto. */
  tipo: 'bien' | 'gasto' | null;
  /** Qué es: el bien, con marca y modelo. */
  descripcion: string;
  /** Cuántos (DS55): entero de 1 a `MAX_CANTIDAD_ACTIVO`. */
  cantidad: number | null;
  /** El lugar, además de la sucursal y el departamento del renglón. Opcional. */
  lugar?: string | null;
}

/** El grupo de activo de Kepler (`kdtact`) de la subcuenta del concepto, con su vida fiscal. `grupo` null = sin grupo (DS54). */
export interface GrupoDeActivo {
  grupo: string | null;
  nombre: string | null;
  /** Tasa anual de depreciación, en %. */
  tasa: number | null;
  /** 1200 ÷ tasa (30 % → 40 meses). `null` sin grupo o si el grupo no se deprecia (terrenos). */
  vida_meses: number | null;
}

/** ¿La cuenta del concepto es de activo fijo (`150`)? */
export function esCuentaDeActivo(cuenta: string | null | undefined): boolean {
  return String(cuenta ?? '').trim().split('-')[0] === '150';
}

/** Meses de vida fiscal de una tasa anual (%); `null` si no hay tasa o es cero. */
export function vidaFiscalEnMeses(tasa: number | null | undefined): number | null {
  const t = Number(tasa);
  return Number.isFinite(t) && t > 0 ? Math.round(1200 / t) : null;
}

/** El importe por unidad, al centavo; `null` si falta el importe o la cantidad. */
export function importePorUnidad(importe: number | null | undefined, cantidad: number | null | undefined): number | null {
  if (importe === null || importe === undefined || cantidad === null || cantidad === undefined) return null;
  const i = Number(importe); const c = Number(cantidad);
  return Number.isFinite(i) && Number.isInteger(c) && c > 0 ? Math.round((i / c) * 100) / 100 : null;
}

/** `[PGP.122.17]` Lo que se guardó del activo de un renglón (sólo los bienes; la reparación o el consumible no llegan aquí). */
export interface ActivoGuardado { descripcion: string; cantidad: number; lugar: string | null }

/**
 * `[PGP.122.17]` El activo en una línea, para quien firma: qué es, cuántas unidades (con el importe de cada una si son
 * varias, que es lo que decide DS53) y dónde va. Ej.: «Compra de activo: Silla ejecutiva · 3 unidades de $6,000.00».
 */
export function activoEnUnaLinea(a: ActivoGuardado, importe: number | null | undefined): string {
  const n = Number(a.cantidad);
  const u = importePorUnidad(importe, n);
  const cuantos = n === 1 ? '1 unidad'
    : `${n} unidades${u !== null ? ` de $${u.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}`;
  return `Compra de activo: ${a.descripcion} · ${cuantos}${a.lugar ? ` · ${a.lugar}` : ''}`;
}

/** Lo que llega de la pantalla, limpio: sin campos de más, textos recortados. `null` si no trae nada. */
export function activoLimpio(x: unknown): ActivoDelRenglon | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const tipo = o['tipo'] === 'bien' || o['tipo'] === 'gasto' ? o['tipo'] : null;
  const descripcion = typeof o['descripcion'] === 'string' ? o['descripcion'].trim().replace(/\s+/g, ' ') : '';
  const c = Number(o['cantidad']);
  const lugar = typeof o['lugar'] === 'string' && o['lugar'].trim() ? o['lugar'].trim().replace(/\s+/g, ' ') : null;
  return { tipo, descripcion, cantidad: Number.isFinite(c) ? c : null, lugar };
}

/**
 * Qué le falta a un renglón de ACTIVO para poder pedirse (vacío = nada, o no es de activo). La misma regla para el botón,
 * el `400` del servidor (que la corre con la cuenta del catálogo, no con la que mande la pantalla) y las pruebas.
 */
export function faltaDelActivo(r: Pick<RenglonDeLaSolicitud, 'cuenta' | 'importe' | 'activo'>, n: number): FaltanteSolicitud[] {
  if (!esCuentaDeActivo(r.cuenta)) return [];
  const a = r.activo;
  const no = (motivo: string): FaltanteSolicitud => ({ id: 'activo', label: `Renglón ${n}`, motivo });
  if (!a || !a.tipo) return [no(`en el renglón ${n}, di si compras un bien nuevo o es una reparación, refacción o consumible`)];
  if (a.tipo === 'gasto') return [no(`en el renglón ${n}, una reparación, refacción o consumible es gasto, no activo: elige un concepto de gasto`)];
  const out: FaltanteSolicitud[] = [];
  const d = String(a.descripcion ?? '').trim();
  if (!d) out.push(no(`en el renglón ${n} falta qué es el bien (con marca y modelo)`));
  else if (d.length > LARGO_DESCRIPCION_ACTIVO) out.push(no(`en el renglón ${n}, qué es el bien no cabe (${LARGO_DESCRIPCION_ACTIVO} caracteres)`));
  const c = Number(a.cantidad);
  if (!Number.isInteger(c) || c < 1 || c > MAX_CANTIDAD_ACTIVO) out.push(no(`en el renglón ${n}, cuántos tiene que ser un número entero de 1 a ${MAX_CANTIDAD_ACTIVO}`));
  else {
    const u = importePorUnidad(r.importe, c);
    if (u !== null && Number(r.importe) > 0 && u <= UMBRAL_ACTIVO_POR_UNIDAD) {
      out.push(no(`en el renglón ${n}, por $${u.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} cada uno es gasto, no activo (es activo si pasa de $${UMBRAL_ACTIVO_POR_UNIDAD.toLocaleString('es-MX')} por unidad): elige un concepto de gasto`));
    }
  }
  if (a.lugar && a.lugar.length > LARGO_DESCRIPCION_ACTIVO) out.push(no(`en el renglón ${n}, el lugar no cabe (${LARGO_DESCRIPCION_ACTIVO} caracteres)`));
  return out;
}

/** El motivo si la cuenta (`kdco.c3` del concepto) queda fuera; `null` si entra. */
export function cuentaFueraDeAlcance(cuenta: string | null | undefined): string | null {
  const c = String(cuenta ?? '').trim();
  if (!c) return null;
  const f = CUENTAS_FUERA_DE_ALCANCE.find((x) => c === x.prefijo || c.startsWith(`${x.prefijo}-`));
  return f ? `La cuenta ${c} es de ${f.que}, no de gasto: ese renglón se captura en Kepler` : null;
}

/**
 * `[PGP.122.14]` El concepto que en el catálogo de Kepler de ese servidor NO tiene cuenta (`kdco.c3` vacía): sin cuenta no
 * se puede escribir el renglón. Antes se quitaba de la lista sin decir nada. Medido el 2026-11-21: de 2 a 19 por
 * servidor, y 4 de ellos se usaron en 19 solicitudes de 12 meses (alineación, papel higiénico, transmisión…).
 */
export function conceptoSinCuenta(cuenta: string | null | undefined, sucursal: string): string | null {
  return String(cuenta ?? '').trim() ? null
    : `Le falta la cuenta contable en el catálogo de Kepler de ${sucursal}: se podrá pedir cuando Contabilidad la ponga`;
}

/**
 * `[PGP.122.14]` Por qué «Pedir un gasto» NO ofrece un concepto, o `null` si se ofrece. La pantalla lo muestra deshabilitado
 * y con este motivo en vez de esconderlo: el 2026-11-21 se buscó el 364 «PC VERIFICADOR DE PRECIO» (cuenta 150-002, activo
 * fijo, fuera de v1 por DS3) y no salía nada ni se decía por qué.
 */
export function motivoParaNoOfrecer(c: { fuera_de_alcance?: string | null; distinto_de_cedis?: string | null }): string | null {
  return c.fuera_de_alcance || c.distinto_de_cedis || null;
}

/** El nombre de un concepto de Kepler para compararlo entre servidores: mayúsculas, sin el punto final ni espacios de más. */
function nombreDeConcepto(n: string | null | undefined): string {
  return String(n ?? '').trim().toUpperCase().replace(/\.+$/, '').replace(/\s+/g, ' ');
}

/** El rubro de una cuenta contable: lo anterior al primer `-` (`606-014` → `606`; `102-0142` → `102`; `102` → `102`). */
export function rubroDeCuenta(cuenta: string | null | undefined): string {
  return String(cuenta ?? '').trim().split('-')[0];
}

/**
 * `[PGP.122]` R14 (anexo S §16) — **La cuenta del concepto en ESTE servidor, contra la de CEDIS (00).** Hay nueve catálogos
 * de conceptos (`kdco`), uno por servidor, y el escritor escribe la cuenta del servidor. Medido el 2026-11-17: el 074
 * «Capitán de marca» va a 102 (caja y bancos) en 01, 06, 07 y 08 y a 606-014 (gasto) en 00, y desde el 2-oct mandó
 * $25,900 fuera de resultados.
 *
 * Devuelve el motivo si el concepto NO se puede pedir aquí, o `null`:
 *  · otro RUBRO que el de 00 → bloquea: el gasto cambia de naturaleza (caja en vez de gasto). Lo corrige Contabilidad;
 *  · el mismo rubro con otra subcuenta (`102-0142` contra `102-0042`, la caja propia de una sucursal) → entra;
 *  · el mismo CÓDIGO con otro NOMBRE es otro concepto, no el mismo mal configurado → entra. Medido: el 246 es «TRASPASO
 *    SALIDA» (515-002) en 00 y «DEGUSTACION A CLIENTES» (606-006) en 02, 04 y 05; compararlos por código bloqueaba de más;
 *  · 00 no tiene ese concepto, o le falta la cuenta, o es la propia 00 → no hay contra qué comparar: entra.
 */
export function conceptoDistintoDeCedis(
  c: { codigo: string; nombre?: string | null; cuenta: string | null | undefined },
  enCedis: { nombre?: string | null; cuenta: string | null | undefined } | null | undefined,
  sucursal: string,
): string | null {
  const aqui = String(c.cuenta ?? '').trim();
  const cedis = String(enCedis?.cuenta ?? '').trim();
  if (sucursal === '00' || !aqui || !cedis) return null;
  if (nombreDeConcepto(c.nombre) !== nombreDeConcepto(enCedis?.nombre)) return null;
  if (rubroDeCuenta(aqui) === rubroDeCuenta(cedis)) return null;
  const nombre = String(c.nombre ?? '').trim().replace(/\.$/, '');
  return `${nombre ? `${nombre} (${c.codigo})` : `El concepto ${c.codigo}`} va a la cuenta ${aqui} en el Kepler de esta sucursal y a ${cedis} en CEDIS: `
    + `no se puede pedir hasta que Contabilidad corrija el catálogo`;
}

// ── Lo que se captura ───────────────────────────────────────────────────────────────────────

/** Qué papel ampara el gasto. La cotización ampara el «Pedir» (antes de gastar). */
export type TipoComprobante = 'cfdi' | 'ticket' | 'cotizacion' | 'formato_pago';
export const TIPOS_COMPROBANTE: ReadonlyArray<{ id: TipoComprobante; label: string; en_kepler: string }> = [
  { id: 'cfdi', label: 'Factura (CFDI)', en_kepler: 'CFDI' },
  { id: 'ticket', label: 'Ticket o nota', en_kepler: 'TICKET' },
  { id: 'cotizacion', label: 'Cotización', en_kepler: 'COTIZACION' },
  // `[PGP.122.19]` El documento de la autoridad (formato de pago, acuse, línea de captura). Sólo en impuestos.
  { id: 'formato_pago', label: 'Formato de pago de la autoridad', en_kepler: 'FORMATO DE PAGO' },
];

export interface ComprobanteDeLaSolicitud {
  tipo: TipoComprobante;
  /** Serie-folio de la factura o folio del ticket, si lo tiene. */
  folio?: string | null;
  /** `YYYY-MM-DD`: la fecha del documento que ampara el gasto. */
  fecha?: string | null;
  /** UUID del CFDI cuando se casó con el SAT (`fiscal.cfdis`). Con él, el SAT es la evidencia. */
  uuid?: string | null;
  /** `[PGP.122.19]` `YYYY-MM`, sólo en `formato_pago`: el periodo que se paga (va a `c25`). */
  periodo?: string | null;
}

/** Un renglón: lo que va a `kdm6`. La cuenta NO se captura: sale del concepto en el catálogo del servidor. */
export interface RenglonDeLaSolicitud {
  /** `kdco.c1` (≤ 10). */
  concepto: string;
  /** `kdcp.c1` (≤ 10). */
  proyecto: string;
  /** `kdc3.c1` (≤ 10). */
  departamento: string;
  /** Subtotal SIN IVA del renglón (`kdm6.c11`). */
  importe: number;
  /** La cuenta del concepto (`kdco.c3`), si ya se conoce: sirve para avisar el alcance antes del servidor. */
  cuenta?: string | null;
  /** `[PGP.122.17]` Sólo en un renglón de activo (cuenta `150`): qué es, cuántos y dónde va (`faltaDelActivo`). */
  activo?: ActivoDelRenglon | null;
}

/** Lo que hay capturado hasta ahora, para preguntarle a la compuerta qué falta. */
export interface EstadoSolicitudGasto {
  sucursal?: string | null;
  acreedor?: string | null;
  renglones?: readonly RenglonDeLaSolicitud[] | null;
  /** IVA de TODA la solicitud (Kepler lo lleva en la cabecera, `kdm1.c14`). */
  iva?: number | null;
  /** `YYYY-MM-DD`. La pone el servidor (hoy en México); la pantalla la manda para avisar antes. */
  fecha_solicitud?: string | null;
  comprobante?: ComprobanteDeLaSolicitud | null;
  forma_pago?: string | null;
  forma_pago_detalle?: string | null;
  archivos?: readonly EvidenciaAdjunta[] | null;
  /** Obligatorio sólo cuando la fecha del documento lo pide (`avisoDeFechas`). */
  motivo_fecha?: string | null;
  /** S.17 (DS31): opcional; si viene, se valida su forma (la CLABE con su dígito de control, el correo). */
  pago?: InformacionDePago | null;
  /** `[PGP.122.19]` ¿Quien pide tiene `FINANCE_EXPENSES_IMPUESTOS`? (DS60). La pone el servidor; la pantalla la manda para avisar antes. */
  puede_impuestos?: boolean | null;
  /** `[PGP.122.19]` Sólo en impuestos: lo que dice el documento de la autoridad. */
  impuesto?: DatosDelImpuesto | null;
}

// ── Montos ──────────────────────────────────────────────────────────────────────────────────

export const TASA_IVA = 0.16;
/** El máximo de renglones medido en una X-A-15 real (120 días, 5,224 solicitudes): 31. */
export const MAX_RENGLONES = 31;

const cent = (n: unknown): number => Math.round(Number(n) * 100);

/** Subtotal, IVA y total en pesos, sumados en centavos. Kepler: `c16 = Σ kdm6.c11 + c14 − c15` (99.6 %). */
export function totalesDeLaSolicitud(renglones: readonly Pick<RenglonDeLaSolicitud, 'importe'>[], iva: number | null | undefined): { subtotal: number; iva: number; total: number } {
  const s = renglones.reduce((a, r) => a + cent(r.importe), 0);
  const i = cent(iva ?? 0);
  return { subtotal: s / 100, iva: i / 100, total: (s + i) / 100 };
}

// ── Fechas (DS15) ──────────────────────────────────────────────────────────────────────────

/** Un comprobante más viejo que esto pide motivo (medido: el 98.7–99.1 % de lo que se ejecuta llega en ≤ 30 días). */
export const DIAS_MAXIMOS_COMPROBANTE = 30;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `YYYY-MM-DD` que existe en el calendario. `Date.parse('2026-02-30')` NO falla (se corre al 2-mar): sin esto una
 * fecha imposible pasaba la compuerta y reventaba el INSERT con un 500, o llegaba como texto a `c24`.
 */
export function fechaReal(d: string | null | undefined): boolean {
  const v = String(d ?? '').trim();
  if (!FECHA.test(v)) return false;
  const t = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === v;
}
const dias = (a: string, b: string): number => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** `dd/mm/aaaa` desde `YYYY-MM-DD` (como Kepler y como la gente escribe la fecha en el comentario). */
export function fechaCorta(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

export type AvisoFechas =
  | { ok: true; retroactiva: boolean }
  | { ok: false; bloquea: boolean; motivo: string };

/**
 * Qué dicen las dos fechas juntas. `retroactiva` = el gasto ya se hizo antes de pedirlo (el modo
 * dominante: 1,415 de 2,005 vales desde octubre ya traen comprobante). Se acepta y se rotula (DS6).
 *  · documento futuro → bloquea (no existe un ticket de mañana);
 *  · más de 30 días antes, o de otro año → pide motivo (los proyectos son anuales).
 */
export function avisoDeFechas(fechaDocumento: string | null | undefined, fechaSolicitud: string | null | undefined): AvisoFechas {
  const d = String(fechaDocumento ?? '').trim();
  const s = String(fechaSolicitud ?? '').trim();
  if (!fechaReal(d)) return { ok: false, bloquea: true, motivo: 'Falta la fecha del documento que ampara el gasto, o no existe (YYYY-MM-DD)' };
  if (!fechaReal(s)) return { ok: false, bloquea: true, motivo: 'Falta la fecha de solicitud, o no existe (YYYY-MM-DD)' };
  const atras = dias(d, s);
  if (atras < 0) return { ok: false, bloquea: true, motivo: `El documento es del ${fechaCorta(d)}, posterior a la solicitud (${fechaCorta(s)})` };
  if (d.slice(0, 4) !== s.slice(0, 4)) return { ok: false, bloquea: false, motivo: `El documento es de ${d.slice(0, 4)} y la solicitud de ${s.slice(0, 4)}: escribe por qué se registra hasta ahora` };
  if (atras > DIAS_MAXIMOS_COMPROBANTE) return { ok: false, bloquea: false, motivo: `El documento tiene ${atras} días (más de ${DIAS_MAXIMOS_COMPROBANTE}): escribe por qué se registra hasta ahora` };
  return { ok: true, retroactiva: atras > 0 };
}

/**
 * `[PGP.122.13]` ¿La fecha que LEYÓ la IA en el comprobante se puede PROPONER? Sólo si es de hoy o de los últimos
 * `DIAS_MAXIMOS_COMPROBANTE` días; fuera de eso casi siempre es una mala lectura, y la persona la escribe viendo el papel.
 * ⭐ Un AÑO mal leído —lo que vieron las dos primeras usuarias el 2026-11-21, que además traía el día cambiado— queda a
 * 365 días o más de hoy, así que nunca se propone; una fecha futura tampoco. Medido ese día en los vales de la Suite de
 * un año: el 99 % se capturó a 16 días o menos del gasto y sólo el 0.4 % pasó de 30 (ésos ya piden motivo, DS6).
 */
export function fechaLeidaProponible(fecha: string | null | undefined, hoy: string): string | null {
  const f = String(fecha ?? '').trim();
  if (!fechaReal(f) || !fechaReal(hoy)) return null;
  const atras = dias(f, hoy);
  return atras >= 0 && atras <= DIAS_MAXIMOS_COMPROBANTE ? f : null;
}

// ── S.17 · La base: en qué servidor de Kepler se pide (DS27) ─────────────────────────────────

/** Cómo quedó decidida la base de quien pide, para decirlo en pantalla. */
export type AlcanceDeLaBase = 'todas' | 'varias' | 'una' | 'sin_almacen' | 'ninguna';

/** El alcance de almacén de quien pide, como lo resuelve el servidor (ScopeService, área `finanzas`, ADR-050). */
export interface AlmacenesDeQuienPide {
  modo: 'all' | 'listed' | 'own' | 'none';
  valores: readonly string[];
  /** `false` = su alcance es «el suyo» y su ficha no dice cuál: no se puede resolver. */
  resoluble: boolean;
}

/**
 * `[PGP.122]` S.17 (DS27, Francisco 2026-11-16) — **En qué bases puede pedir esta persona:** las abiertas que son
 * suyas. Con UNA, la base queda fija y no se pregunta; con varias o todas, se elige (sin preselección: a quien maneja
 * dos, proponerle la última es la forma de pedir en la equivocada).
 *
 * ⛔ Sin almacén en su ficha (alcance «el suyo» sin valor) o sin alcance, **ninguna**: no se abren todas. La bandeja
 * del SAT ya le contesta 403 con la misma regla, y abrir las nueve sería ver y pedir de más. Medido 2026-11-16: 2
 * personas que piden gastos están así; las arregla Sistemas asignándoles sus almacenes.
 */
export function basesDeQuienPide(abiertas: readonly string[], a: AlmacenesDeQuienPide | null | undefined): { bases: string[]; alcance: AlcanceDeLaBase } {
  const ab = [...new Set(abiertas.map((s) => String(s ?? '').trim()).filter(Boolean))].sort();
  if (!a || a.modo === 'none') return { bases: [], alcance: 'ninguna' };
  if (a.modo === 'all') return { bases: ab, alcance: 'todas' };
  if (!a.resoluble) return { bases: [], alcance: 'sin_almacen' };
  const mios = new Set(a.valores.map((v) => String(v ?? '').trim()).filter(Boolean));
  if (!mios.size) return { bases: [], alcance: 'sin_almacen' };
  return { bases: ab.filter((s) => mios.has(s)), alcance: mios.size > 1 ? 'varias' : 'una' };
}

// ── S.17 · El plazo (DS30) ───────────────────────────────────────────────────────────────────

/**
 * Los plazos a un toque, en días; `0` = de contado. Medido 2026-11-16 en 4,413 X-A-15 desde agosto: el 88.0 % se
 * pide para el mismo día, el 7.3 % a 1–7 días y el 1.5 % a 8–30.
 */
export const PLAZOS_DE_PAGO: readonly number[] = [0, 7, 15, 30];
/** Un plazo más largo que esto se pide con «Otra fecha» (y se revisa). */
export const PLAZO_MAXIMO_DIAS = 120;

const masDias = (iso: string, n: number): string => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * La fecha de pago (`kdm1.c18`, que el X-A-10 vuelve el vencimiento de la CxP) para un plazo. De contado = hoy. Con
 * días, desde la fecha del documento si se da (una factura a 30 días vence 30 días después de emitida) y si no, desde
 * hoy. Si ya venció, la fecha es HOY y `vencio` dice cuándo: el servidor descarta una fecha pasada (la deja en la de
 * solicitud) y la pantalla lo dice en vez de esconderlo.
 */
export function fechaDePago(p: { dias: number; desde?: string | null; hoy: string }): { fecha: string; vencio: string | null; desde: 'documento' | 'hoy' } {
  const d = Math.max(0, Math.min(PLAZO_MAXIMO_DIAS, Math.round(Number(p.dias) || 0)));
  if (d === 0) return { fecha: p.hoy, vencio: null, desde: 'hoy' };
  const conDocumento = fechaReal(p.desde);
  const fecha = masDias(conDocumento ? String(p.desde) : p.hoy, d);
  return fecha < p.hoy
    ? { fecha: p.hoy, vencio: fecha, desde: conDocumento ? 'documento' : 'hoy' }
    : { fecha, vencio: null, desde: conDocumento ? 'documento' : 'hoy' };
}

// ── S.17 · La información de pago (DS31) ─────────────────────────────────────────────────────

/**
 * A dónde se paga y a quién se le manda el comprobante. Opcional: se agrega con «(+) Agregar información de pago».
 * Medido 2026-11-16: ningún catálogo tiene la CLABE de los acreedores de gasto (ni Kepler ni la Suite); el correo,
 * Kepler lo tiene en 16 de 342 (`kdxd.c11`).
 */
export interface InformacionDePago {
  /** CLABE (18), tarjeta (16 o 19) o número de cuenta; se guarda sólo con dígitos. */
  cuenta?: string | null;
  banco?: string | null;
  /** A dónde se manda el comprobante del pago. */
  correo?: string | null;
}

export type TipoDeCuenta = 'clabe' | 'tarjeta' | 'cuenta';
export const LARGO_BANCO = 40;
export const LARGO_CORREO = 120;

/**
 * La cuenta limpia (sólo dígitos) y su tipo, o por qué no es una cuenta; `null` si viene vacía. Se aceptan espacios y
 * guiones al teclearla. La CLABE se revisa con su dígito de control (Banxico): caza el error de dedo, no el de
 * persona. No se exige un largo por banco (Azteca usa 14): de 10 a 19 dígitos.
 */
export function cuentaDePago(texto: string | null | undefined): { ok: true; cuenta: string; tipo: TipoDeCuenta } | { ok: false; motivo: string } | null {
  const t = String(texto ?? '').replace(/[\s-]/g, '');
  if (!t) return null;
  if (!/^\d+$/.test(t)) return { ok: false, motivo: 'La cuenta lleva sólo números: una CLABE de 18, una tarjeta de 16 o el número de cuenta' };
  if (t.length < 10 || t.length > 19) return { ok: false, motivo: `La cuenta tiene ${t.length} dígitos: una CLABE lleva 18, una tarjeta 16 y una cuenta de 10 a 14` };
  if (t.length === 18) return clabeValida(t) ? { ok: true, cuenta: t, tipo: 'clabe' } : { ok: false, motivo: 'La CLABE no cuadra con su dígito de control: revisa los 18 dígitos' };
  return { ok: true, cuenta: t, tipo: t.length === 16 || t.length === 19 ? 'tarjeta' : 'cuenta' };
}

const CORREO = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;.]{2,}$/;

/** ¿Tiene forma de correo? (una sola dirección: con varias, ¿a cuál se manda?) */
export function correoValido(texto: string | null | undefined): boolean {
  const t = String(texto ?? '').trim();
  return t.length <= LARGO_CORREO && CORREO.test(t);
}

/** ¿Trae algo la información de pago? (lo que viene vacío no se guarda) */
export function hayInformacionDePago(p: InformacionDePago | null | undefined): boolean {
  return !!(String(p?.cuenta ?? '').trim() || String(p?.banco ?? '').trim() || String(p?.correo ?? '').trim());
}

// ── Cómo queda en Kepler (DS10, DS15) ────────────────────────────────────────────────────────

/** `kdm1.c25`, 60 caracteres: el renglón de comentario donde va la fecha del documento. */
export const LARGO_C25 = 60;
/** `kdm1.c11`, 20 caracteres: la referencia, donde va el folio del comprobante (es el uso de hoy). */
export const LARGO_C11 = 20;
/** `kdm1.c24`, 60 caracteres: el comentario que se ve en la pantalla de Kepler. */
export const LARGO_C24 = 60;

/**
 * `AMPARA CFDI F-393/7537 DEL 09/11/2026` — formato confirmado por Francisco (2026-11-14). Si no cabe,
 * se recorta el FOLIO, nunca la fecha. `null` si falta la fecha (sin fecha no hay qué escribir).
 */
export function lineaAmpara(c: ComprobanteDeLaSolicitud | null | undefined): string | null {
  // `[PGP.122.19]` DS63: el impuesto no «ampara» un papel, paga un periodo. Es la forma que ya usaba Contabilidad.
  if (c?.tipo === 'formato_pago') {
    if (!periodoValido(c.periodo)) return null;
    const folio = String(c.folio ?? '').replace(/\s+/g, ' ').trim();
    return `PERIODO: ${periodoEnKepler(String(c.periodo))}${folio ? ` · ${folio}` : ''}`.slice(0, LARGO_C25).trimEnd();
  }
  if (!c || !fechaReal(c.fecha)) return null;
  const tipo = TIPOS_COMPROBANTE.find((t) => t.id === c.tipo)?.en_kepler ?? 'DOCUMENTO';
  const cola = ` DEL ${fechaCorta(String(c.fecha))}`;
  const cabeza = `AMPARA ${tipo} `;
  const folio = String(c.folio ?? '').replace(/\s+/g, ' ').trim() || 'S/F';
  const cabe = LARGO_C25 - cabeza.length - cola.length;
  return `${cabeza}${folio.slice(0, Math.max(3, cabe)).trimEnd()}${cola}`;
}

/** El folio del comprobante en la referencia (`c11`), recortado a lo que cabe. */
export function referenciaDelComprobante(c: ComprobanteDeLaSolicitud | null | undefined): string {
  return String(c?.folio ?? '').replace(/\s+/g, ' ').trim().slice(0, LARGO_C11).trimEnd();
}

/**
 * El comentario de Kepler (`c24`), armado: lo que la gente hoy teclea a mano (el 28.9 % trae periodo y
 * el 16.9 % una unidad) sale de campos. Sin acentos ni recorte aquí: eso lo hace quien escribe en Kepler.
 */
export function comentarioDeLaSolicitud(p: { concepto?: string | null; del?: string | null; al?: string | null; unidad?: string | null; nota?: string | null }): string {
  const partes: string[] = [];
  if (String(p.nota ?? '').trim()) partes.push(String(p.nota).trim());
  else if (String(p.concepto ?? '').trim()) partes.push(String(p.concepto).trim());
  const del = String(p.del ?? ''), al = String(p.al ?? '');
  if (fechaReal(del) && fechaReal(al)) partes.push(`DEL ${fechaCorta(del).slice(0, 5)} AL ${fechaCorta(al).slice(0, 5)}`);
  else if (fechaReal(del)) partes.push(`DEL ${fechaCorta(del)}`);
  if (String(p.unidad ?? '').trim()) partes.push(String(p.unidad).trim());
  return partes.join(' ');
}

// ── La compuerta ─────────────────────────────────────────────────────────────────────────────

export type FaltanteSolicitudId =
  | 'acreedor' | 'alcance' | 'renglones' | 'renglon' | 'importe' | 'iva'
  | 'comprobante' | 'fecha_documento' | 'motivo_fecha'
  | 'forma_pago' | 'forma_pago_detalle' | 'evidencia'
  | 'pago_cuenta' | 'pago_banco' | 'pago_correo' | 'activo' | 'impuesto'
  /** `[PGP.122.20]` El recibo de un impuesto ya pagado: lleva a su aviso (el bloque del comprobante lo dejaba bajo la barra). */
  | 'recibo'
  /** `[PGP.122.24]` El proyecto de un renglón es de otro año: lleva a SU selector de proyecto, no al importe. */
  | 'proyecto';

export interface FaltanteSolicitud {
  id: FaltanteSolicitudId;
  /** Frase corta para el botón o la lista. */
  label: string;
  /** Frase larga para el `400`. */
  motivo: string;
}

const LARGO_CLAVE = 10;

/** RFC sin guiones, espacios ni puntos, en mayúsculas. */
export function rfcLimpio(rfc: string | null | undefined): string {
  return String(rfc ?? '').toUpperCase().replace(/[\s.\-_]/g, '');
}

/**
 * ¿La factura (RFC del emisor) puede ser de este acreedor (RFC en `kdxd.c10`)? ERP_KEPLER §3.z.4: el RFC del
 * catálogo de Kepler está mal capturado a menudo (dedazos, guiones, cero por letra). Se acepta igual, a ≤ 2
 * ediciones, o si el catálogo no trae un RFC con forma de RFC (entonces no hay con qué contradecir).
 * Medido 2026-11-15: la regla de ≤ 2 ediciones no dio un solo falso positivo contra 165 acreedores de RFC conocido.
 */
export function rfcCompatible(rfcCatalogo: string | null | undefined, rfcFactura: string | null | undefined): boolean {
  const a = rfcLimpio(rfcCatalogo);
  const b = rfcLimpio(rfcFactura);
  if (!/^[A-ZÑ&0-9]{12,13}$/.test(a)) return true;
  if (!b) return false;
  if (a === b) return true;
  // Levenshtein acotado: con más de 2 de diferencia de largo ya no cabe.
  if (Math.abs(a.length - b.length) > 2) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length] <= 2;
}

/** ¿La evidencia es el CFDI del SAT? Con el UUID casado no hace falta foto: el SAT es el papel. */
export function evidenciaEsElSat(c: ComprobanteDeLaSolicitud | null | undefined): boolean {
  return c?.tipo === 'cfdi' && /^[0-9A-Fa-f-]{32,36}$/.test(String(c.uuid ?? '').trim());
}

/**
 * `[PGP.122.24]` **El año de un proyecto de presupuesto**, leído de su código, o `null` si no lo lleva.
 *
 * En Kepler los presupuestos llevan el año y el mes en el código, en dos formas: `1-44-26-02` (`d-dd-AA-MM`) y la de LPA,
 * `142-12-25` (`ddd-MM-AA`). Sólo se lee un año si el mes es 01–12 y el año cae cerca del de la solicitud (de tres antes
 * a uno después): `1-02-30-00` (MORELIA ABASTOS), `1-03-50-00` (CANINDO) y `1-10-02-01` (TEC BEYOND) tienen la misma
 * forma y NO son de 2030, 2050 ni 2002. *Medido en prod el 2026-12-08: esos tres se usaron 25, 20 y 18 veces en 2026, y
 * la regla anterior del armador (sin mes ni ventana) los habría frenado al firmar.*
 */
export function anoDelProyecto(codigo: unknown, anoDeReferencia: number): number | null {
  const c = String(codigo ?? '').trim();
  const m = /^\d-\d{2}-(\d{2})-(\d{2})$/.exec(c) ?? /^\d{3}-(\d{2})-(\d{2})$/.exec(c);
  if (!m) return null;
  const [aa, mm] = /^\d{3}-/.test(c) ? [m[2], m[1]] : [m[1], m[2]];
  const mes = Number(mm);
  const ano = 2000 + Number(aa);
  if (!(mes >= 1 && mes <= 12)) return null;
  if (!Number.isFinite(anoDeReferencia) || ano < anoDeReferencia - 3 || ano > anoDeReferencia + 1) return null;
  return ano;
}

/**
 * `[PGP.122.24]` **¿El proyecto es de otro año que la solicitud?** El motivo (`el proyecto 1-44-25-12 es de 2025 y la
 * solicitud de 2026`) o `null`. Es UNA regla para los cuatro que la usan: la revisión al pedir (`faltaParaPedir`, en la
 * pantalla y en el servidor), el catálogo (que marca el proyecto), el armador que escribe en Kepler y la corrección de un
 * vale que se quedó sin solicitud.
 *
 * ⛔ Antes vivía sólo en el armador, que corre al FIRMAR: la persona ya se había ido y el vale se quedaba firmado y sin
 * X-A-15. *Cifra (prod, 2026-12-08): dos vales de la 00 ($16,136.50 con IVA) eligieron «PRESUPUESTO DIC YURECUARO»
 * (`1-44-25-12`) y «PRESUPUESTO DIC 8 ESQUINAS» (`1-40-25-12`): el nombre no dice el año y en diciembre parecía el bueno,
 * y el catálogo de la 00 todavía trae 14 presupuestos de diciembre de 2025.* En enero de 2026, 298 de 2,652 renglones de
 * la 00 usaron un proyecto de 2025: el cambio de año es el riesgo (anexo S §3).
 */
export function proyectoDeOtroAno(proyecto: unknown, fechaSolicitud: unknown): string | null {
  const f = String(fechaSolicitud ?? '');
  if (!/^\d{4}-\d{2}-\d{2}/.test(f)) return null;
  const anoSol = Number(f.slice(0, 4));
  const ano = anoDelProyecto(proyecto, anoSol);
  return ano === null || ano === anoSol ? null : `el proyecto ${String(proyecto).trim()} es de ${ano} y la solicitud de ${anoSol}`;
}

/**
 * `[PGP.122.24]` El cambio de año: en DICIEMBRE, las bases abiertas que todavía no tienen ni un presupuesto del año
 * siguiente en su catálogo (`kdcp`). Desde el 1 de enero la regla del año marca a todos los del año que termina, y sin
 * los nuevos no se puede pedir ningún gasto en esa base. Fuera de diciembre, o si el catálogo no se pudo leer (cero
 * filas), devuelve `null`: no se sabe, y no se dibuja como «todo bien». *Medido el 2026-12-08: 0 de 2027 en las 9.*
 */
export function basesSinPresupuestoSiguiente(
  hoy: string, abiertas: readonly string[], catalogo: ReadonlyArray<{ sucursal: string; c1: string }>,
): { ano: number; bases: string[] } | null {
  if (!/^\d{4}-12-\d{2}/.test(String(hoy ?? '')) || !abiertas.length || !catalogo.length) return null;
  const ano = Number(hoy.slice(0, 4)) + 1;
  const con = new Set(catalogo.filter((c) => anoDelProyecto(c.c1, ano) === ano).map((c) => c.sucursal));
  return { ano, bases: abiertas.filter((s) => !con.has(s)) };
}

/**
 * `[PGP.122.24]` Los proyectos del catálogo, cada uno con su motivo si es de otro año que `fecha` (la de la solicitud;
 * al pedir, HOY). Es lo que deshabilita el selector, con la MISMA regla con la que el servidor la frena.
 * ⛔ Al corregir una solicitud vieja la fecha es la SUYA, no hoy: una de diciembre corregida en enero sólo acepta lo de
 * diciembre, y marcar contra hoy deshabilitaría justo lo único que el servidor acepta.
 */
export function marcarProyectosDelAno<T extends { codigo: string }>(proyectos: readonly T[], fecha: string): Array<T & { de_otro_ano?: string }> {
  const ano = Number(String(fecha ?? '').slice(0, 4));
  return proyectos.map((p) => {
    const de = proyectoDeOtroAno(p.codigo, fecha) ? anoDelProyecto(p.codigo, ano) : null;
    return de === null ? p : { ...p, de_otro_ano: `Es el presupuesto de ${de}: elige uno de ${ano}` };
  });
}

/**
 * `[PGP.122.24]` ¿Lo que frenó a la solicitud de la Suite es el PROYECTO de un renglón? Lee la nota: la del armador
 * («Renglón 2: el proyecto 1-44-25-12 es de 2025…») o la de Kepler que nombra el proyecto. Una sola lectura para la fila
 * de Aprobación, el panel del vale y los avisos: reintentarla tal cual vuelve a caer, y lo que se ofrece es corregirla.
 * «Proyecto corregido por…» (la nota que deja la corrección) no cuenta.
 */
export function frenadaPorProyecto(nota: unknown): boolean {
  const t = String(nota ?? '').trim();
  return /\bproyecto\b/i.test(t) && !/^proyecto corregido\b/i.test(t);
}

/** Qué falta para poder PEDIR (mandar a firma). Lista vacía = se puede. El orden es el de la pantalla. */
export function faltaParaPedir(e: EstadoSolicitudGasto): FaltanteSolicitud[] {
  const no: FaltanteSolicitud[] = [];
  const acreedor = String(e.acreedor ?? '').trim();
  if (!acreedor) {
    no.push({ id: 'acreedor', label: 'A quién se le paga', motivo: 'falta el acreedor (a quién se le paga)' });
  } else {
    const a = alcanceDelAcreedor(acreedor);
    if (!a.dentro) no.push({ id: 'alcance', label: 'Fuera de la primera versión', motivo: a.motivo });
    else if (acreedor.length > 7) no.push({ id: 'acreedor', label: 'A quién se le paga', motivo: `La clave de acreedor «${acreedor}» no cabe en Kepler (7 caracteres)` });
  }

  const renglones = e.renglones ?? [];
  if (!renglones.length) no.push({ id: 'renglones', label: 'Qué se compró', motivo: 'falta al menos un renglón (concepto, proyecto, departamento e importe)' });
  if (renglones.length > MAX_RENGLONES) no.push({ id: 'renglones', label: 'Qué se compró', motivo: `${renglones.length} renglones: el máximo es ${MAX_RENGLONES}` });
  renglones.forEach((r, i) => {
    const n = i + 1;
    for (const [campo, nombre] of [['concepto', 'el concepto'], ['proyecto', 'el proyecto'], ['departamento', 'el departamento']] as const) {
      const v = String(r[campo] ?? '').trim();
      if (!v) no.push({ id: 'renglon', label: `Renglón ${n}`, motivo: `al renglón ${n} le falta ${nombre}` });
      else if (v.length > LARGO_CLAVE) no.push({ id: 'renglon', label: `Renglón ${n}`, motivo: `en el renglón ${n}, ${nombre} «${v}» no cabe en Kepler (${LARGO_CLAVE})` });
    }
    // [PGP.122.24] La misma regla que el armador, al PEDIR y no al firmar: la persona todavía está para elegir el bueno.
    const deOtroAno = proyectoDeOtroAno(r.proyecto, e.fecha_solicitud);
    if (deOtroAno) no.push({ id: 'proyecto', label: `Renglón ${n}`, motivo: `en el renglón ${n}, ${deOtroAno}: elige el presupuesto de ${String(e.fecha_solicitud).slice(0, 4)}` });
    if (!(Number(r.importe) > 0) || cent(r.importe) / 100 !== Number(r.importe)) {
      no.push({ id: 'importe', label: `Renglón ${n}`, motivo: `el importe del renglón ${n} tiene que ser mayor que cero y con centavos (dos decimales)` });
    }
    const fuera = cuentaFueraDeAlcance(r.cuenta);
    if (fuera) no.push({ id: 'alcance', label: `Renglón ${n}`, motivo: fuera });
    // [PGP.122.17] El renglón de activo pide lo suyo: bien o gasto, qué es, cuántos y más de $5,000 por unidad (DS53).
    no.push(...faltaDelActivo(r, n));
  });

  const t = totalesDeLaSolicitud(renglones, e.iva);
  const iva = Number(e.iva ?? 0);
  if (!(iva >= 0) || cent(iva) / 100 !== iva) no.push({ id: 'iva', label: 'El IVA', motivo: 'el IVA tiene que ser cero o positivo, con dos decimales' });
  else if (cent(iva) > Math.round(cent(t.subtotal) * TASA_IVA) + 100) {
    no.push({ id: 'iva', label: 'El IVA', motivo: `el IVA (${t.iva.toFixed(2)}) es mayor que el 16 % del subtotal (${t.subtotal.toFixed(2)})` });
  }

  const c = e.comprobante;
  if (!c || !TIPOS_COMPROBANTE.some((x) => x.id === c.tipo)) {
    no.push({ id: 'comprobante', label: 'Qué documento lo ampara', motivo: 'falta decir qué documento ampara el gasto (factura, ticket o cotización)' });
  } else {
    // `[PGP.122.19]` En el formato de pago de la autoridad manda el periodo, no la fecha del papel (que puede no venir).
    const f = c.tipo === 'formato_pago' && !c.fecha ? { ok: true as const, bloquea: false, motivo: '' } : avisoDeFechas(c.fecha, e.fecha_solicitud);
    if (!f.ok && f.bloquea) no.push({ id: 'fecha_documento', label: 'La fecha del documento', motivo: f.motivo });
    else if (!f.ok && !String(e.motivo_fecha ?? '').trim()) no.push({ id: 'motivo_fecha', label: 'Por qué hasta ahora', motivo: f.motivo });
  }

  /**
   * Cómo se pagó y el archivo: la MISMA regla del vale de hoy (`faltaParaMandar`), no una copia. Su
   * faltante `concepto` (texto libre) no aplica: aquí el concepto es el renglón, ya revisado arriba.
   * Con el CFDI casado al SAT no se pide foto: el documento fiscal ES la evidencia.
   * DS17: la solicitud se paga DESPUÉS de pedirse, así que la referencia o el cheque no se exigen (llegan al
   * pagar, como en la nómina de GX.111); si se escriben, se valida su forma.
   */
  for (const f of faltaParaMandar({
    forma_pago: e.forma_pago, forma_pago_detalle: e.forma_pago_detalle, archivos: e.archivos,
    exige_evidencia: !evidenciaEsElSat(c), concepto: 'renglones', se_paga_despues: true,
  })) {
    if (f.id === 'forma_pago' || f.id === 'forma_pago_detalle' || f.id === 'evidencia') no.push({ id: f.id, label: f.label, motivo: f.motivo });
  }

  // S.17 (DS31): la información de pago es opcional; lo que se escribió tiene que tener forma (va al banco).
  const p = e.pago;
  if (p) {
    const c = cuentaDePago(p.cuenta);
    if (c && !c.ok) no.push({ id: 'pago_cuenta', label: 'La cuenta', motivo: c.motivo });
    if (String(p.banco ?? '').trim().length > LARGO_BANCO) no.push({ id: 'pago_banco', label: 'El banco', motivo: `El nombre del banco pasa de ${LARGO_BANCO} letras` });
    const correo = String(p.correo ?? '').trim();
    if (correo && !correoValido(correo)) no.push({ id: 'pago_correo', label: 'El correo', motivo: `«${correo.slice(0, 60)}» no es un correo: escribe una sola dirección, con @ y su dominio` });
  }
  // `[PGP.122.19]` Los impuestos: sólo Contabilidad, sólo renglones de impuesto, el documento de la autoridad, sin IVA, periodo, línea y fecha límite.
  no.push(...faltaDelImpuesto({ renglones, comprobante: c, impuesto: e.impuesto, iva: e.iva, puede_impuestos: e.puede_impuestos, fecha_solicitud: e.fecha_solicitud }));
  return no;
}

/** ¿Se puede pedir? */
export function puedePedir(e: EstadoSolicitudGasto): boolean {
  return faltaParaPedir(e).length === 0;
}

// ── La API (`/finance/expenses/solicitudes`) ─────────────────────────────────────────────────

/**
 * De dónde salió un dato prellenado. Se guarda para medir la automatización (anexo, métrica 2). `catalogo` = del
 * catálogo de acreedores de Kepler (`kdxd`: los días de crédito y el correo, S.17).
 */
/** `formato` = `[PGP.122.19]` leído del documento de pago de la autoridad (DS65). */
export type FuenteDelDato = 'cfdi' | 'ticket' | 'formato' | 'habito' | 'catalogo' | 'sesion' | 'persona';

/** Un archivo ya subido (`POST /finance/expenses/proofs/upload`), como lo guarda el vale. */
export interface ArchivoDeLaSolicitud {
  role: string; url: string; public_id?: string; kind?: string; name?: string; live?: boolean; captured_at?: string;
}

/** `POST /finance/expenses/solicitudes` — lo que manda la pantalla «Pedir» o «Registrar». */
export interface CrearSolicitudGastoDto {
  /**
   * UUID que la pantalla genera UNA vez por solicitud y repite si reintenta: si la respuesta se perdió y ya se
   * guardó, el servidor devuelve la misma en lugar de crear otra (idempotencia). Es el id del vale.
   */
  id_cliente?: string | null;
  sucursal: string;
  acreedor: string;
  renglones: RenglonDeLaSolicitud[];
  iva: number;
  comprobante: ComprobanteDeLaSolicitud;
  forma_pago: string;
  forma_pago_detalle?: string | null;
  files?: ArchivoDeLaSolicitud[];
  /** Nota libre; si viene, es el comentario de Kepler (`c24`). Si no, se arma del concepto, periodo y unidad. */
  comentario?: string | null;
  periodo_del?: string | null;
  periodo_al?: string | null;
  unidad?: string | null;
  /** `YYYY-MM-DD`: la fecha de pago (`c18`). S.17: la calcula el plazo (`fechaDePago`). */
  necesita_para?: string | null;
  motivo_fecha?: string | null;
  /** S.17 (DS31): a dónde se paga y a quién se manda el comprobante. Opcional. */
  pago?: InformacionDePago | null;
  /** Procedencia de cada dato prellenado, por campo (`acreedor`, `concepto`, `importe`, …). */
  fuentes?: Record<string, FuenteDelDato>;
  /** `[PGP.122.13]` Lo que propuso el lector del comprobante, para medir cuánto lo corrige la persona (`lecturaParaGuardar`). */
  lectura?: LecturaGuardada | null;
  /** `[PGP.122.19]` Sólo en impuestos: lo que dice el documento de la autoridad (periodo, línea de captura, fecha límite). */
  impuesto?: DatosDelImpuesto | null;
}

/**
 * `[PGP.122.13]` **Lo que el lector propuso, tal cual, guardado con la solicitud** (`capture_meta.lectura`). Nunca
 * decide nada (GX.33): sirve para medir. Hasta el 2026-11-21 no se guardaba, y por eso no se podía saber cuántas
 * fechas leídas corregía la gente (sólo que la fuente final era «persona» en 8 de 9). Con esto, la medición es
 * `capture_meta->'lectura'->>'fecha'` contra `document_date`.
 */
export interface LecturaGuardada {
  fecha: string | null;
  fecha_impresa: string | null;
  total: number | null;
  folio: string | null;
}

/**
 * La lectura que se guarda, limpia: sólo esos cuatro datos, la fecha con forma `YYYY-MM-DD`, los textos recortados a
 * 40 caracteres y el total finito. Lo que no es lectura (nada leído, o basura) es `null`. La usan la pantalla (para
 * mandarla) y el servidor (para no guardar lo que no debe).
 */
export function lecturaParaGuardar(l: unknown): LecturaGuardada | null {
  if (!l || typeof l !== 'object') return null;
  const x = l as Record<string, unknown>;
  const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 40) : null);
  const fecha = typeof x['fecha'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x['fecha']) ? x['fecha'] : null;
  const total = typeof x['total'] === 'number' && Number.isFinite(x['total']) ? x['total'] : null;
  const r: LecturaGuardada = { fecha, fecha_impresa: texto(x['fecha_impresa']), total, folio: texto(x['folio']) };
  return r.fecha || r.fecha_impresa || r.total !== null || r.folio ? r : null;
}

export interface DuplicadoProbable {
  /** Dónde está la otra: un vale de la Suite o una solicitud ya capturada en Kepler. */
  donde: 'suite' | 'kepler';
  id: string | null;
  folio: string | null;
  fecha: string;
  total: number;
  /** `[PGP.122.20]` La base (servidor de Kepler): con un acreedor de la autoridad se busca en las 9 (DS68). */
  sucursal?: string | null;
  /** `[PGP.122.20]` El comentario de la solicitud en Kepler (`c25`): en un impuesto, «PERIODO: 10-2026». */
  nota?: string | null;
  /** `[PGP.122.20]` El gasto (X-A-10) ya registrado contra esa solicitud en Kepler, si lo hay. */
  gasto?: { folio: string; fecha: string } | null;
}

export interface SolicitudGastoCreada {
  id: string;
  status: string;
  kepler_request_status: string;
  total: number;
  retroactiva: boolean;
  /**
   * Mismo acreedor e importe el mismo día. ⚠️ Medido: con sólo acreedor + importe el ruido es del 50 %
   * (395 pares contra 197 de un placebo): es un AVISO para que la persona confirme, no un bloqueo.
   */
  duplicados: DuplicadoProbable[];
}

export interface AcreedorDeGasto {
  clave: string;
  nombre: string;
  rfc: string | null;
  /** Solicitudes de ese acreedor en la sucursal, 180 días: los frecuentes van primero. */
  usos: number;
  /**
   * `[PGP.122.21]` **Por qué este acreedor EXISTE en la base pero no se puede pedir acá.** Presente sólo
   * cuando la búsqueda no encontró nada dentro del alcance y sí fuera.
   *
   * ⛔ Nace de un caso real (Edgar, 2026-12-04): buscó `GN001` y después «nomina», y las dos veces la
   * pantalla contestó «Sin acreedores de gasto con eso en esta base». Es falso —`GN001` está en el
   * catálogo de las NUEVE bases— y lo mandó a revisar Kepler, que estaba bien. El primer arreglo sólo
   * miró la CLAVE tecleada, así que seguía mintiendo al buscar por nombre: una excusa que cubre un caso
   * y no el de al lado es una premisa falsa. Por eso la respuesta la da ahora el SERVIDOR, que es quien
   * sabe lo que filtró, y vale para clave, nombre y RFC por igual.
   */
  fuera_de_alcance?: string;
}

export interface ConceptoDeGasto {
  codigo: string;
  nombre: string;
  /** `kdco.c3` del servidor; vacía si el catálogo de ese servidor no la tiene. */
  cuenta: string;
  /**
   * `null` si entra; el motivo si la cuenta es de SUA, impuestos, activo o capital (DS3), o si el concepto no tiene cuenta
   * en el catálogo de ese servidor (`conceptoSinCuenta`, `[PGP.122.14]`). La pantalla lo muestra deshabilitado con el motivo.
   */
  fuera_de_alcance: string | null;
  /**
   * R14: `null` si entra; el motivo si en este servidor la cuenta es de OTRO rubro que en CEDIS (`conceptoDistintoDeCedis`).
   * La pantalla lo muestra (no lo esconde) y el servidor rechaza pedir con él. Opcional: un servidor viejo no lo manda.
   */
  distinto_de_cedis?: string | null;
  /**
   * `[PGP.122.17]` Sólo si la cuenta es de activo (`150`): su grupo de Kepler (`kdtact`, por la subcuenta) y su vida fiscal.
   * `grupo` null = Contabilidad aún no lo define (DS54). Ausente en cualquier otra cuenta, o en un servidor viejo.
   */
  activo?: GrupoDeActivo | null;
}

/** `GET /finance/expenses/solicitudes/catalogo?sucursal=` — lo que la pantalla ofrece para elegir. */
export interface CatalogoDeLaSolicitud {
  sucursal: string;
  conceptos: ConceptoDeGasto[];
  /**
   * `[PGP.122.24]` `de_otro_ano`: el presupuesto es de otro año que hoy (`proyectoDeOtroAno`), con su motivo. La pantalla
   * lo muestra al final y deshabilitado, como un concepto que no se puede pedir: esconderlo dejaría a la persona buscando
   * «PRESUPUESTO DIC» sin saber por qué no sale. Un servidor anterior no lo manda.
   */
  proyectos: Array<{ codigo: string; nombre: string; de_otro_ano?: string | null }>;
  departamentos: Array<{ codigo: string; nombre: string }>;
}

/** `GET /finance/expenses/solicitudes/precarga?sucursal=&acreedor=` — «como la última vez», con su origen. */
export interface PrecargaDeLaSolicitud {
  acreedor: AcreedorDeGasto | null;
  alcance: Alcance;
  /** Los 3 conceptos más usados con ese acreedor en la sucursal (el 1º acierta el 73.4 %). */
  conceptos: Array<ConceptoDeGasto & { usos: number }>;
  /** El último renglón con ese acreedor: proyecto y departamento (`fuente: 'habito'`). */
  ultimo: { concepto: string; proyecto: string; departamento: string; fecha: string } | null;
  /** La forma de pago del último vale a ese acreedor. */
  forma_pago: string | null;
  /**
   * S.17 (DS30): el plazo propuesto en días (0 = de contado): `catalogo` = los días de crédito del acreedor en Kepler
   * (`kdxd.c16`, sólo 12 de 223 lo tienen); `habito` = el de su última solicitud en la sucursal. `null` = sin dato.
   */
  plazo?: { dias: number; fuente: 'catalogo' | 'habito' } | null;
  /**
   * S.17 (DS31): la información de pago propuesta, cada dato con su origen: el correo de Kepler (`kdxd.c11`) o el de
   * la última solicitud de la Suite; la cuenta y el banco, sólo de la última solicitud de la Suite (ningún catálogo
   * tiene la CLABE). `null` = nada que proponer.
   */
  pago?: { cuenta: string | null; banco: string | null; correo: string | null; fuente_cuenta: 'habito' | null; fuente_correo: 'catalogo' | 'habito' | null } | null;
  /**
   * `[PGP.122.19]` DS66: los renglones de la última solicitud a ese acreedor (del mismo registro, si se pidió y se
   * encontró): de su proporción sale la ponderación que se propone. `null` = sin historia en 180 días.
   */
  reparto?: { concepto: string; proyecto: string; departamento: string; importe: number }[] | null;
  /**
   * `[PGP.122.19]` De qué solicitud de Kepler salió `reparto`: su folio, su fecha y si se encontró por el registro leído
   * del documento (`false` = la última a esa autoridad, de otro registro o sin él). La pantalla lo dice tal cual: decir
   * «la última a esta autoridad» cuando vino de una más vieja del mismo registro era afirmar de más (prueba visual).
   */
  reparto_origen?: { folio: string; fecha: string | null; por_registro: boolean } | null;
}

/**
 * `GET /finance/expenses/solicitudes/disponibilidad?sucursal=` — ¿la puerta «Pedir o registrar» está abierta en
 * esa sucursal? Sólo cuando la escritura en Kepler está encendida DE PUNTA A PUNTA (bandera, plantilla y conexión
 * del servidor, interruptor y la migración): si no, lo pedido en la Suite nunca llegaría a Kepler y Finanzas no
 * podría aplicar el gasto. La puerta se abre sucursal por sucursal, conforme se enciende cada servidor.
 */
export interface DisponibilidadDeLaSolicitud {
  sucursal: string;
  disponible: boolean;
  /** Por qué no, en el orden en que hay que resolverlo (vacío si está disponible). */
  motivos: string[];
}

/**
 * `POST /finance/expenses/solicitudes/leer-comprobante` — lo que la Suite sacó sola de la foto: el lector
 * propone (GX.33: nunca decide), y con el RFC busca al acreedor en el catálogo y la factura en el SAT.
 */
export interface LecturaDelComprobante {
  /** `false` = no se pudo leer: la persona captura a mano (no se inventa nada). */
  legible: boolean;
  motivo: string | null;
  /**
   * `fecha` ya convertida (DÍA/MES) y sólo si es de los últimos `DIAS_MAXIMOS_COMPROBANTE` días (`fechaLeidaProponible`:
   * ni futura ni con el año mal leído); `fecha_impresa` = lo que se leyó impreso en el comprobante, para que la persona
   * lo compare (`[PGP.122.13]`). Un servidor anterior no la manda.
   */
  leido: { total: number | null; subtotal: number | null; iva: number | null; fecha: string | null; fecha_impresa?: string | null; folio: string | null; rfc: string | null; comercio: string | null } | null;
  /** El acreedor del catálogo de esa sucursal con ese RFC, si es UNO (con dos o más se pregunta). */
  acreedor: AcreedorDeGasto | null;
  /**
   * La factura recibida del SAT con ese RFC, total ±$1 y fecha ±5 días, si es UNA. Trae `descuento` y `retenidos`
   * porque la solicitud sólo modela importe + IVA: si `subtotal − descuento + iva ≠ total` (retenciones o impuestos
   * locales), la pantalla NO la usa como certeza (`cfdiCuadra`).
   */
  cfdi: { uuid: string; folio: string | null; fecha: string; subtotal: number; descuento: number; iva: number; retenidos: number; total: number } | null;
  /** `[PGP.122.20]` DS69: la factura es el recibo de un impuesto ya pagado (ISN, IMSS, INFONAVIT). Un servidor anterior no lo manda. */
  recibo?: ReciboDeImpuesto | null;
  /**
   * `[PGP.122.20]` La solicitud de ese recibo, ya pedida: en Kepler (con su gasto) o en la Suite, en cualquier base.
   * `[]` = se buscó y no está; `null` = no se pudo buscar (se dice, no se dibuja como «no hay»).
   */
  ya_pedido?: DuplicadoProbable[] | null;
}

/**
 * ¿La factura del SAT se puede usar tal cual como importe + IVA? Sólo si `subtotal − descuento + IVA = total` (±1¢).
 * Con retenciones o impuestos locales no: la solicitud no los modela y Kepler recibiría otro total.
 */
export function cfdiCuadra(c: { subtotal: number; descuento?: number | null; iva: number; total: number } | null | undefined): boolean {
  if (!c) return false;
  return Math.abs(cent(Number(c.subtotal) - Number(c.descuento ?? 0) + Number(c.iva)) - cent(c.total)) <= 1;
}

/** Por vale: cómo va su escritura en Kepler (para la tarjeta del vale y Aprobación). */
export interface EstadoKeplerDeLaSolicitud {
  id: string;
  status: string | null;
  folio: string | null;
  nota: string | null;
  intentos: number;
  siguiente: string | null;
}

/**
 * `[PGP.122.6]` «Cancela sol gasto» desde la Suite, también la capturada en Kepler: lo que pasó.
 * `cancelada` = la Suite la canceló ahora · `ya_estaba` = Kepler ya la tenía cancelada (no se escribió nada) ·
 * `rechazada` = Kepler no la dejó (`rechazo` dice por qué; con gasto vivo, se cancela primero el gasto).
 * `vales_cerrados`: los vales de la Suite ligados a esa solicitud que quedaron rechazados con el motivo.
 */
export interface SolicitudKeplerCancelada {
  sucursal: string;
  folio: string;
  estado: 'cancelada' | 'ya_estaba' | 'rechazada';
  rechazo: string | null;
  vales_cerrados: number;
}

/** `[PGP.122.6]` Las sucursales donde hoy se puede cancelar una solicitud desde la Suite (interruptor encendido). */
export interface CancelacionDeSolicitudDisponible {
  sucursales: string[];
}

/**
 * `GET …/solicitudes/abiertas` — las bases donde ESTA persona puede pedir hoy: las abiertas (la misma regla que
 * `disponibilidad`) que son suyas (S.17, `basesDeQuienPide`).
 */
export interface SucursalesAbiertasDeLaSolicitud {
  sucursales: string[];
  /** Cómo se decidió, para decirlo cuando no hay ninguna (S.17). Un servidor anterior no lo manda. */
  alcance?: AlcanceDeLaBase;
}

/** `GET …/solicitudes/:id/detalle` — lo que se escribe en Kepler al firmarla, para que quien firma lo vea antes. */
export interface DetalleDeLaSolicitud {
  id: string;
  sucursal: string;
  acreedor: { clave: string; nombre: string | null };
  renglones: Array<{
    linea: number; concepto: string; nombre: string | null; cuenta: string | null; proyecto: string; departamento: string; importe: number;
    /** `[PGP.122.17]` Sólo en un renglón de activo: qué es, cuántos y dónde. Sin la migración, no viene. */
    activo?: ActivoGuardado | null;
    /** `[PGP.122.24]` El proyecto es de otro año que la solicitud: el motivo con el que la Suite la frena al escribirla. */
    proyecto_de_otro_ano?: string | null;
    /**
     * `[PGP.122.24]` Sólo cuando `proyecto_de_otro_ano`: el presupuesto del año de la solicitud que más usa ESE
     * departamento en ESA sucursal (X-A-15 vivas de los últimos 90 días en Kepler), con cuántos de sus renglones lo usan.
     * `null` = ninguno del año (se elige a mano). Es una propuesta con su evidencia: la persona decide.
     */
    proyecto_sugerido?: ProyectoSugerido | null;
  }>;
  iva: number;
  total: number;
  documento: { tipo: string | null; folio: string | null; fecha: string | null; uuid: string | null };
  fecha_solicitud: string | null;
  /** S.17: la fecha de pago pedida (`c18`); `null` = de contado (la de solicitud). */
  necesita_para?: string | null;
  /** S.17 (DS31): a dónde se paga y a quién se manda el comprobante; `null` si no se capturó. */
  pago?: InformacionDePago | null;
  /**
   * `[PGP.122.19]` Sólo en un impuesto: el periodo, la línea de captura (`payee_reference`), la fecha límite y el folio o
   * registro, para que quien firma y quien paga los vean. Antes de la migración, o en un gasto, no viene.
   */
  impuesto?: DatosDelImpuesto | null;
}

/** `[PGP.122.24]` El presupuesto que usa un departamento, con la evidencia: `usos` de sus `de` renglones en 90 días. */
export interface ProyectoSugerido {
  codigo: string;
  nombre: string | null;
  usos: number;
  de: number;
}

/**
 * `POST /finance/expenses/solicitudes/:id/corregir-proyecto` — `[PGP.122.24]` Cambia el proyecto de uno o más renglones
 * de una solicitud firmada que la Suite no pudo escribir en Kepler, y la vuelve a intentar. Sólo el proyecto: el
 * concepto, el departamento y el importe son lo que se firmó.
 */
export interface CorregirProyectoDto {
  cambios: Array<{ renglon: number; proyecto: string }>;
}

/**
 * `GET /finance/expenses/solicitudes/:id/proyectos` — `[PGP.122.24]` Lo que ofrece «Corregir proyecto»: los proyectos y
 * departamentos de la sucursal de ESA solicitud, marcados contra SU fecha. Lo pide quien autoriza gastos, sin el alcance
 * de quien pide (el catálogo de «Pedir un gasto» le respondería «No puedes pedir gastos en…»).
 */
export interface ProyectosParaCorregir {
  sucursal: string;
  fecha_solicitud: string;
  proyectos: CatalogoDeLaSolicitud['proyectos'];
  departamentos: CatalogoDeLaSolicitud['departamentos'];
}

/** Lo que pasó: cada cambio (antes y después) y cómo quedó la escritura en Kepler después de reintentarla. */
export interface ProyectoCorregido {
  id: string;
  cambios: Array<{ renglon: number; antes: string; despues: string }>;
  kepler: EstadoKeplerDeLaSolicitud | null;
}
