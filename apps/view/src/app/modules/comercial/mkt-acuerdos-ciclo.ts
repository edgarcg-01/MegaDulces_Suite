import { WAREHOUSE_DISPLAY_ORDER } from '@megadulces/contracts';
import type {
  AcuerdoDetalle,
  AcuerdoResumen,
  AltaDto,
  CanalDto,
  CanalVenta,
  Etapa,
  PresupuestoTipo,
  RecursoTipo,
} from './promo-agreements.service';

/**
 * `[MKT.40]`–`[MKT.42]` — Lo que la pantalla decide de las promociones con proveedor, puro y
 * probado (`mkt-acuerdos-ciclo.spec.ts`).
 *
 * ⛔ Aquí NO vive la regla del ciclo (quién se autoriza, quién se cierra): ésa es del servidor
 * (`promo-agreements.ciclo.ts`) y contesta 409 con su motivo. Esto sólo decide **qué se dibuja**:
 * en qué pestaña cae cada promoción (con la etapa que manda el servidor), en qué orden, qué botón
 * se ofrece y cómo se arma el cuerpo de la alta.
 */

// ─── Bandeja ──────────────────────────────────────────────────────────────────────────────

export type PestanaBandeja = 'activas' | 'esperando' | 'borradores' | 'cerradas';

export const PESTANAS: readonly { value: PestanaBandeja; label: string }[] = [
  { value: 'activas', label: 'Activas' },
  { value: 'esperando', label: 'Esperando al proveedor' },
  { value: 'borradores', label: 'Borradores' },
  { value: 'cerradas', label: 'Cerradas' },
];

/** La etapa decide la pestaña. Sin etapa (servidor viejo) se cae a borrador/cerradas por estado. */
export function pestanaDe(a: Pick<AcuerdoResumen, 'etapa' | 'status'>): PestanaBandeja {
  switch (a.etapa) {
    case 'activa':
    case 'por_iniciar':
      return 'activas';
    case 'esperando_proveedor':
      return 'esperando';
    case 'borrador':
      return 'borradores';
    case 'cerrada':
    case 'no_cumplio':
    case 'cancelada':
      return 'cerradas';
  }
  if (a.status === 'borrador') return 'borradores';
  if (a.status === 'cerrado' || a.status === 'cancelado' || a.status === 'no_cumplio') return 'cerradas';
  return 'activas';
}

export function contarPorPestana(lista: readonly AcuerdoResumen[]): Record<PestanaBandeja, number> {
  const n: Record<PestanaBandeja, number> = { activas: 0, esperando: 0, borradores: 0, cerradas: 0 };
  for (const a of lista) n[pestanaDe(a)]++;
  return n;
}

/**
 * Lo que la persona viene a buscar en cada pestaña va primero:
 * activas → la que termina antes · esperando → la que lleva más días · borradores y cerradas →
 * la más reciente. Desempate por folio para que el orden no baile entre recargas.
 */
export function ordenarPestana(lista: readonly AcuerdoResumen[], p: PestanaBandeja): AcuerdoResumen[] {
  const fin = (a: AcuerdoResumen) => a.vigencia_hasta ?? '9999-12-31';
  const ini = (a: AcuerdoResumen) => a.vigencia_desde ?? '';
  const folio = (a: AcuerdoResumen) => a.folio ?? '';
  const filas = lista.filter((a) => pestanaDe(a) === p);
  return filas.sort((x, y) => {
    let c = 0;
    if (p === 'activas') c = fin(x).localeCompare(fin(y));
    else if (p === 'esperando') c = (y.dias_esperando ?? 0) - (x.dias_esperando ?? 0);
    else c = ini(y).localeCompare(ini(x));
    return c !== 0 ? c : folio(x).localeCompare(folio(y));
  });
}

// ─── Etiquetas ────────────────────────────────────────────────────────────────────────────

export const ETIQUETA_ETAPA: Record<Etapa, string> = {
  borrador: 'Borrador',
  por_iniciar: 'Por iniciar',
  activa: 'Activa',
  esperando_proveedor: 'Esperando al proveedor',
  cerrada: 'Cumplió',
  no_cumplio: 'No cumplió',
  cancelada: 'Cancelada',
};

export type Tono = 'success' | 'info' | 'warn' | 'danger' | 'secondary';
export const TONO_ETAPA: Record<Etapa, Tono> = {
  borrador: 'secondary',
  por_iniciar: 'info',
  activa: 'success',
  esperando_proveedor: 'warn',
  cerrada: 'secondary',
  no_cumplio: 'danger',
  cancelada: 'secondary',
};

export const ETIQUETA_RECURSO: Record<RecursoTipo, string> = {
  cedis_nota_credito: 'Se toma del inventario de CEDIS y se cobra con nota de crédito',
  proveedor_sin_cargo: 'El proveedor entrega el producto sin cargo',
  proveedor_promocionales: 'El proveedor entrega promocionales',
  presupuesto_a_favor: 'Presupuesto a favor',
  otros: 'Otro',
};

export const ETIQUETA_PRESUPUESTO: Record<PresupuestoTipo, string> = {
  topado: 'Topado',
  abierto: 'Abierto',
  por_volumen: 'Por volumen',
};

/** Las cuatro palabras del Ranking, con el nombre que usa Mercadotecnia (D2). */
export const ETIQUETA_CANAL: Record<CanalVenta, string> = {
  mostrador: 'Sucursales (mostrador)',
  mayoreo: 'Mayoreo',
  ruta: 'Ruta diaria',
  preventa: 'Ruta vecinal',
};

// ─── Canales de la alta ───────────────────────────────────────────────────────────────────

/**
 * Las ocho sucursales, con su código VIVO de dos dígitos y en el orden de siempre, salidas de la
 * lista compartida de `contracts` (no copiadas). CEDIS no vende al público: no es canal.
 */
export const SUCURSALES: readonly { code: string; name: string }[] = WAREHOUSE_DISPLAY_ORDER
  .filter((g) => g.label !== 'CEDIS')
  .map((g) => ({ code: g.codes.find((c) => /^0\d$/.test(c)) ?? g.codes[0], name: g.name }));

/**
 * Lo que la persona marcó en «Canales de venta participantes», **las 11 casillas del formato
 * MKTN001**: las 8 sucursales (mostrador), Mayoreo, Ruta diaria y Ruta vecinal. Mayoreo y Ruta
 * diaria son UNA casilla cada uno, como en el papel; qué sucursal los surte se dice en la
 * distribución de cajas (LP / CAN / MOR).
 */
export interface SeleccionCanales {
  sucursales: string[];
  mayoreo: boolean;
  ruta: boolean;
  /** Ruta vecinal = preventa, el canal entero. */
  preventa: boolean;
}

export const SIN_CANALES: SeleccionCanales = { sucursales: [], mayoreo: false, ruta: false, preventa: false };

/**
 * Las 8 sucursales en el ORDEN DEL FORMATO MKTN001 (PH, 8 Esquinas, ALP, Yurécuaro, Morelia A.,
 * Morelia M., Canindo, Zamora C.), que no es el de la Suite: se transcribe mirando el papel (P2,
 * dev de MKT, 2026-11-24). Sólo para la alta; el resto de la Suite sigue `WAREHOUSE_DISPLAY_ORDER`.
 */
const ORDEN_FORMATO = ['01', '03', '02', '04', '08', '07', '06', '05'];
export const SUCURSALES_FORMATO: readonly { code: string; name: string }[] = ORDEN_FORMATO
  .map((code) => SUCURSALES.find((s) => s.code === code))
  .filter((s): s is { code: string; name: string } => !!s);

export type Cargo = 'con_cargo' | 'sin_cargo';
/** Llave de un renglón de canal: el código de la sucursal, o el canal entero. */
export type LlaveCanal = string;

/** El desglose LP / CAN / MOR de Mayoreo y Ruta diaria, como se teclea (vacío = no se anotó). */
export interface Desglose { lp: string; can: string; mor: string }

/** «Distribución de cajas» del formato: un renglón por canal marcado. */
export interface CajasForma {
  /** Cajas o piezas por sucursal, en texto libre como en el papel («10 cajas», «24 pzas»). */
  sucursal: Record<string, string>;
  vecinal: string;
  mayoreo: Desglose;
  ruta: Desglose;
  /**
   * «Con cargo / Sin cargo» de cada renglón, como las dos columnas del papel. Llave: código de
   * sucursal, `mayoreo`, `ruta` o `preventa`. Sin marca = `null` (no se anotó).
   */
  cargo: Record<LlaveCanal, Cargo | null>;
}

export function sinCajas(): CajasForma {
  return { sucursal: {}, vecinal: '', mayoreo: { lp: '', can: '', mor: '' }, ruta: { lp: '', can: '', mor: '' }, cargo: {} };
}

/** Las llaves de los canales marcados, en el orden en que se ven. */
export function llavesMarcadas(s: SeleccionCanales): LlaveCanal[] {
  return [...s.sucursales, ...(s.mayoreo ? ['mayoreo'] : []), ...(s.ruta ? ['ruta'] : []), ...(s.preventa ? ['preventa'] : [])];
}

/**
 * El renglón «Todos» del papel: si TODOS los canales marcados dicen lo mismo, ése es el cargo de
 * la promoción (`distribucion_cargo`); si alguno es distinto o falta, no hay uno común (`null`).
 */
export function cargoComun(s: SeleccionCanales, c: CajasForma): Cargo | null {
  const ll = llavesMarcadas(s);
  if (!ll.length) return null;
  const primero = c.cargo[ll[0]] ?? null;
  return primero && ll.every((k) => (c.cargo[k] ?? null) === primero) ? primero : null;
}

function aBool(v: Cargo | null | undefined): boolean | null {
  return v === 'con_cargo' ? true : v === 'sin_cargo' ? false : null;
}
function deBool(v: boolean | null | undefined): Cargo | null {
  return v === true ? 'con_cargo' : v === false ? 'sin_cargo' : null;
}

/**
 * Las tres columnas del formato. LP y CAN las confirmó Mercadotecnia; **MOR sigue abierta (D7)**:
 * no se sabe si es Morelia Madero, Morelia Abastos o las dos, y por eso no se liga a una sucursal.
 */
export const DESGLOSE: readonly { key: keyof Desglose; label: string; titulo: string }[] = [
  { key: 'lp', label: 'LP', titulo: 'La Piedad Abastos' },
  { key: 'can', label: 'CAN', titulo: 'Canindo' },
  { key: 'mor', label: 'MOR', titulo: 'Morelia (por confirmar si Madero, Abastos o las dos)' },
];

/** `''` → `null` · número ≥ 0 → número · lo demás → inválido. Las cajas pueden ser 0 en una plaza. */
export function cajasDe(texto: string): number | null | 'invalido' {
  const t = String(texto ?? '').replace(/[,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 'invalido';
}

function desgloseDto(d: Desglose): Pick<CanalDto, 'cajas_lp' | 'cajas_can' | 'cajas_mor'> {
  const v = (x: string) => { const n = cajasDe(x); return n === 'invalido' ? null : n; };
  return { cajas_lp: v(d.lp), cajas_can: v(d.can), cajas_mor: v(d.mor) };
}

export function canalesDe(s: SeleccionCanales, c: CajasForma = sinCajas()): CanalDto[] {
  const texto = (t: string | undefined) => (t ?? '').trim() || null;
  const cargo = (k: LlaveCanal) => aBool(c.cargo[k]);
  const out: CanalDto[] = s.sucursales.map((code) => ({ canal: 'mostrador', warehouse_code: code, cajas_texto: texto(c.sucursal[code]), con_cargo: cargo(code) }));
  if (s.mayoreo) out.push({ canal: 'mayoreo', warehouse_code: null, ...desgloseDto(c.mayoreo), con_cargo: cargo('mayoreo') });
  if (s.ruta) out.push({ canal: 'ruta', warehouse_code: null, ...desgloseDto(c.ruta), con_cargo: cargo('ruta') });
  if (s.preventa) out.push({ canal: 'preventa', warehouse_code: null, cajas_texto: texto(c.vecinal), con_cargo: cargo('preventa') });
  return out;
}

type CanalGuardado = {
  canal: CanalVenta;
  warehouse_code: string | null;
  cajas_texto?: string | null;
  cajas_lp?: number | string | null;
  cajas_can?: number | string | null;
  cajas_mor?: number | string | null;
  con_cargo?: boolean | null;
};

/**
 * Lo guardado, de vuelta a la forma. Un borrador viejo con Mayoreo o Ruta diaria POR SUCURSAL
 * (la alta del 2026-11-23) se lee como la casilla marcada: no se pierde, se simplifica.
 */
export function seleccionDe(canales: readonly CanalGuardado[]): { canales: SeleccionCanales; cajas: CajasForma } {
  const s: SeleccionCanales = { sucursales: [], mayoreo: false, ruta: false, preventa: false };
  const c = sinCajas();
  const aTexto = (n: number | string | null | undefined) => (n == null ? '' : String(Number(n)));
  for (const x of canales) {
    if (x.canal === 'mostrador' && x.warehouse_code) {
      s.sucursales.push(x.warehouse_code);
      c.sucursal[x.warehouse_code] = x.cajas_texto ?? '';
      c.cargo[x.warehouse_code] = deBool(x.con_cargo);
    } else if (x.canal === 'preventa') {
      s.preventa = true;
      c.vecinal = x.cajas_texto ?? '';
      c.cargo['preventa'] = deBool(x.con_cargo);
    } else if (x.canal === 'mayoreo' || x.canal === 'ruta') {
      s[x.canal] = true;
      c.cargo[x.canal] = c.cargo[x.canal] ?? deBool(x.con_cargo);
      const d = c[x.canal];
      if (!d.lp && !d.can && !d.mor) c[x.canal] = { lp: aTexto(x.cajas_lp), can: aTexto(x.cajas_can), mor: aTexto(x.cajas_mor) };
    }
  }
  // En el orden del formato, no en el que se guardaron.
  s.sucursales = SUCURSALES_FORMATO.map((x) => x.code).filter((code) => s.sucursales.includes(code))
    .concat(s.sucursales.filter((code) => !ORDEN_FORMATO.includes(code)));
  return { canales: s, cajas: c };
}

export function totalCanales(s: SeleccionCanales): number {
  return s.sucursales.length + (s.mayoreo ? 1 : 0) + (s.ruta ? 1 : 0) + (s.preventa ? 1 : 0);
}

// ─── Armar la alta ────────────────────────────────────────────────────────────────────────

export const EMPRESA = 'Mega Dulces De Los Altos';

export interface FormaAlta {
  proveedor: string;
  supplier_id: string | null;
  agente_ventas: string;
  fecha_negociacion: string;
  /** «PERIODO» del formato, tal como se escribe (vacío = no se anotó). */
  periodo: string;
  vigencia_desde: string;
  vigencia_hasta: string;
  hasta_agotar: boolean;
  /** Una línea por mecánica, como en el formato. */
  mecanicas: string[];
  instrucciones: string;
  recurso: RecursoTipo | null;
  recurso_otros: string;
  presupuesto_tipo: PresupuestoTipo;
  /** El renglón bajo «PRESUPUESTO» del formato (p. ej. hasta qué fecha o qué tope). */
  presupuesto_detalle: string;
  presupuesto_fecha: string;
  /** «Conceptos del presupuesto de Mercadotecnia». */
  conceptos: string;
  /** Texto tal como se tecleó: vacío = no se pactó (nunca 0). */
  monto: string;
  canales: SeleccionCanales;
  /** «Distribución de cajas de: … COD: … con / sin cargo» y un renglón por canal marcado. */
  distribucion_producto: string;
  distribucion_codigo: string;
  /** Cajas, piezas y «con / sin cargo» de cada canal marcado. El cargo general se DERIVA (`cargoComun`). */
  cajas: CajasForma;
}

/** Una forma vacía (la alta nueva y las pruebas parten de aquí). */
export function formaVacia(): FormaAlta {
  return {
    proveedor: '', supplier_id: null, agente_ventas: '', fecha_negociacion: '', periodo: '',
    vigencia_desde: '', vigencia_hasta: '', hasta_agotar: false, mecanicas: [''], instrucciones: '',
    recurso: null, recurso_otros: '', presupuesto_tipo: 'topado', presupuesto_detalle: '', presupuesto_fecha: '',
    conceptos: '', monto: '', canales: { ...SIN_CANALES, sucursales: [] },
    distribucion_producto: '', distribucion_codigo: '', cajas: sinCajas(),
  };
}

/** Un borrador guardado, de vuelta a la forma (continuar donde se quedó). */
export function formaDe(d: AcuerdoDetalle): FormaAlta {
  const { canales, cajas } = seleccionDe(d.canales);
  // Un borrador del 2026-11-24 (primera versión) guardó el cargo sólo como general: se reparte.
  if (d.distribucion_cargo) {
    for (const k of llavesMarcadas(canales)) cajas.cargo[k] = cajas.cargo[k] ?? d.distribucion_cargo;
  }
  return {
    proveedor: d.proveedor ?? '', supplier_id: d.supplier_id ?? null, agente_ventas: d.agente_ventas ?? '',
    fecha_negociacion: d.fecha_negociacion ?? '', periodo: d.periodo == null ? '' : String(d.periodo),
    vigencia_desde: d.vigencia_desde ?? '', vigencia_hasta: d.vigencia_hasta ?? '',
    hasta_agotar: !d.vigencia_hasta && !!d.vigencia_hasta_texto,
    mecanicas: mecanicasDe(d.mecanica), instrucciones: d.oferta_negociada ?? '', recurso: d.recurso ?? null,
    recurso_otros: d.recurso_otros ?? '', presupuesto_tipo: d.presupuesto_tipo ?? 'topado',
    presupuesto_detalle: d.presupuesto_detalle ?? '', presupuesto_fecha: d.presupuesto_fecha ?? '',
    conceptos: d.conceptos ?? '', monto: d.monto == null ? '' : String(d.monto), canales,
    distribucion_producto: d.distribucion_producto ?? '', distribucion_codigo: d.distribucion_codigo ?? '',
    cajas,
  };
}

/** `''` → `null` · entero de 1 a 999 → número · lo demás → inválido (la columna es `smallint`). */
export function periodoDe(texto: string): number | null | 'invalido' {
  const t = String(texto ?? '').trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 1 && n <= 999 ? n : 'invalido';
}

/**
 * Lo que falta para guardar, en las palabras de la pantalla. El servidor revisa lo mismo y
 * contesta 400: esto sólo evita mandar algo que de seguro rebota y dice QUÉ falta.
 */
export function faltantesAlta(f: FormaAlta): string[] {
  return faltantesPorBanda(f).map((x) => x.texto);
}

/**
 * Lo mismo, con la banda de la hoja donde se arregla (1 datos · 2 canales · 3 mecánica ·
 * 4 presupuesto · 5 recurso), para que la lista de la derecha diga a dónde ir.
 */
export function faltantesPorBanda(f: FormaAlta): { texto: string; banda: number }[] {
  const faltan: { texto: string; banda: number }[] = [];
  const falta = (texto: string, banda: number) => faltan.push({ texto, banda });
  if (!f.proveedor.trim()) falta('el proveedor', 1);
  if (!f.fecha_negociacion) falta('la fecha de negociación', 1);
  if (!f.vigencia_desde) falta('el inicio de la vigencia', 1);
  if (!f.hasta_agotar && !f.vigencia_hasta) falta('el fin de la vigencia (o «hasta agotar»)', 1);
  if (!f.hasta_agotar && f.vigencia_desde && f.vigencia_hasta && f.vigencia_hasta < f.vigencia_desde) {
    falta('que la vigencia termine después de empezar', 1);
  }
  if (!f.mecanicas.some((m) => m.trim())) falta('al menos una mecánica', 3);
  if (!f.recurso) falta('qué prometió el proveedor', 5);
  if (f.recurso === 'otros' && !f.recurso_otros.trim()) falta('cuál es el «otro» recurso', 5);
  const m = montoDe(f.monto);
  if (m === 'invalido') falta('un monto mayor a 0 (o vacío si no se pactó)', 4);
  if (periodoDe(f.periodo) === 'invalido') falta('un periodo en número entero (o vacío)', 1);
  const desgloses = [f.canales.mayoreo ? f.cajas.mayoreo : null, f.canales.ruta ? f.cajas.ruta : null]
    .filter((d): d is Desglose => !!d);
  if (desgloses.some((d) => [d.lp, d.can, d.mor].some((x) => cajasDe(x) === 'invalido'))) {
    falta('las cajas de LP / CAN / MOR en número (o vacías)', 2);
  }
  return faltan;
}

/** `''` → `null` (no se pactó) · número > 0 → número · lo demás (incluido 0) → inválido. */
export function montoDe(texto: string): number | null | 'invalido' {
  const t = texto.replace(/[$,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 'invalido';
}

export function armarAlta(f: FormaAlta): AltaDto {
  const monto = montoDe(f.monto);
  const periodo = periodoDe(f.periodo);
  const mecanica = f.mecanicas
    .map((m) => m.trim())
    .filter(Boolean)
    .map((m, i) => `${i + 1}. ${m}`)
    .join('\n');
  return {
    empresa: EMPRESA,
    proveedor: f.proveedor.trim(),
    supplier_id: f.supplier_id,
    agente_ventas: f.agente_ventas.trim() || null,
    fecha_negociacion: f.fecha_negociacion,
    periodo: periodo === 'invalido' ? null : periodo,
    vigencia_desde: f.vigencia_desde,
    vigencia_hasta: f.hasta_agotar ? null : f.vigencia_hasta || null,
    vigencia_hasta_texto: f.hasta_agotar ? 'Hasta agotar existencias' : null,
    mecanica,
    oferta_negociada: f.instrucciones.trim() || null,
    recurso: f.recurso as RecursoTipo,
    recurso_otros: f.recurso === 'otros' ? f.recurso_otros.trim() : null,
    presupuesto_tipo: f.presupuesto_tipo,
    presupuesto_detalle: f.presupuesto_detalle.trim() || null,
    presupuesto_fecha: f.presupuesto_fecha || null,
    conceptos: f.conceptos.trim() || null,
    monto: monto === 'invalido' ? null : monto,
    distribucion_producto: f.distribucion_producto.trim() || null,
    distribucion_codigo: f.distribucion_codigo.trim() || null,
    distribucion_cargo: cargoComun(f.canales, f.cajas),
    canales: canalesDe(f.canales, f.cajas),
  };
}

/** El texto guardado («1. 2x1…\n2. …») de vuelta a líneas, para continuar un borrador. */
export function mecanicasDe(texto: string | null | undefined): string[] {
  const lineas = String(texto ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*\d+[.)]\s*/, '').trim())
    .filter(Boolean);
  return lineas.length ? lineas : [''];
}

// ─── Expediente ───────────────────────────────────────────────────────────────────────────

export type EstadoPaso = 'hecho' | 'actual' | 'pendiente' | 'cortado';
export interface PasoCiclo {
  label: string;
  estado: EstadoPaso;
}

/**
 * Los cinco pasos del ciclo (maqueta v16), marcados con la etapa del servidor. «No cumplió» y
 * «cancelada» cortan el ciclo en el punto donde quedó: no se pintan como si hubieran cerrado.
 */
export function pasosDelCiclo(etapa: Etapa): PasoCiclo[] {
  const labels = ['Borrador', 'Autorizada', 'En curso', 'Esperando al proveedor', 'Cerrada'];
  const indice: Record<Etapa, number> = {
    borrador: 0,
    por_iniciar: 1,
    activa: 2,
    esperando_proveedor: 3,
    cerrada: 5,
    no_cumplio: 4,
    cancelada: 2,
  };
  const i = indice[etapa];
  const corte = etapa === 'no_cumplio' || etapa === 'cancelada';
  return labels.map((label, k) => ({
    label: corte && k === labels.length - 1 ? ETIQUETA_ETAPA[etapa] : label,
    estado: corte
      ? k < i ? 'hecho' : k === labels.length - 1 ? 'cortado' : 'pendiente'
      : k < i ? 'hecho' : k === i ? 'actual' : 'pendiente',
  }));
}

/** Qué acciones se OFRECEN según la etapa que mandó el servidor (él tiene la última palabra). */
export interface AccionesExpediente {
  editar: boolean;
  autorizar: boolean;
  descartar: boolean;
  subirAprobacion: boolean;
  subirCumplimiento: boolean;
  cerrar: boolean;
  noCumplio: boolean;
  cancelar: boolean;
  codigos: boolean;
}

export function accionesDe(etapa: Etapa, gestiona: boolean): AccionesExpediente {
  const g = gestiona;
  const viva = etapa === 'por_iniciar' || etapa === 'activa' || etapa === 'esperando_proveedor';
  return {
    editar: g && etapa === 'borrador',
    autorizar: g && etapa === 'borrador',
    descartar: g && etapa === 'borrador',
    subirAprobacion: g && (etapa === 'borrador' || viva),
    subirCumplimiento: g && viva,
    cerrar: g && viva,
    noCumplio: g && (etapa === 'activa' || etapa === 'esperando_proveedor'),
    cancelar: g && etapa === 'por_iniciar',
    codigos: g && (etapa === 'borrador' || viva),
  };
}

/** Lo que falta para avanzar, en una frase — lo primero que se ve en el expediente. */
export function siguientePaso(d: Pick<AcuerdoDetalle, 'etapa' | 'vigencia_desde' | 'vigencia_hasta' | 'dias_esperando' | 'archivos'>): string {
  const aprob = d.archivos.filter((a) => a.kind === 'negociacion').length;
  const cumpl = d.archivos.filter((a) => a.kind === 'cumplimiento').length;
  switch (d.etapa) {
    case 'borrador':
      return aprob ? 'Lista para autorizar: ya tiene la aprobación del proveedor.' : 'Falta la aprobación del proveedor para poder autorizarla.';
    case 'por_iniciar':
      return `Autorizada. Empieza el ${fechaLarga(d.vigencia_desde)}.`;
    case 'activa':
      return d.vigencia_hasta ? `En curso hasta el ${fechaLarga(d.vigencia_hasta)}.` : 'En curso, hasta agotar existencias.';
    case 'esperando_proveedor':
      return cumpl
        ? 'Ya tiene la prueba de cumplimiento: ciérrala.'
        : `Falta la prueba de que el proveedor cumplió${d.dias_esperando ? ` · ${d.dias_esperando} ${d.dias_esperando === 1 ? 'día' : 'días'} esperando` : ''}.`;
    default:
      return '';
  }
}

// ─── Formatos ─────────────────────────────────────────────────────────────────────────────

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * «13 nov 2026». Una FECHA (`2026-11-13`) se corta como string: `new Date('2026-11-13')` en hora
 * de México da el 12. Un MOMENTO (`…T18:40:00Z`) sí se convierte a la hora local, o un archivo
 * subido a las 19:00 del 13 diría «14 nov».
 */
export function fechaLarga(v: string | null | undefined): string {
  const s = String(v ?? '');
  if (s.length > 10 && s.includes('T')) {
    const t = new Date(s);
    if (!Number.isNaN(t.getTime())) return `${t.getDate()} ${MESES[t.getMonth()]} ${t.getFullYear()}`;
  }
  const [y, m, d] = s.slice(0, 10).split('-');
  if (!d) return '—';
  return `${Number(d)} ${MESES[Number(m) - 1] ?? m} ${y}`;
}

/** «13 → 18 nov» o «13 nov → hasta agotar». */
export function vigenciaCorta(a: Pick<AcuerdoResumen, 'vigencia_desde' | 'vigencia_hasta' | 'vigencia_hasta_texto'>): string {
  const corta = (v: string) => {
    const [, m, d] = v.slice(0, 10).split('-');
    return `${Number(d)} ${MESES[Number(m) - 1] ?? m}`;
  };
  const d = a.vigencia_desde ? corta(a.vigencia_desde) : '—';
  if (!a.vigencia_hasta) return `${d} → ${a.vigencia_hasta_texto ? 'hasta agotar' : '—'}`;
  return `${d} → ${corta(a.vigencia_hasta)}`;
}

export function tamano(bytes: number | null | undefined): string {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Lo que el servidor acepta (`promo-agreements.archivo.ts`); el `accept` sólo filtra el selector. */
export const ACEPTA_ARCHIVOS = '.pdf,.jpg,.jpeg,.png,.webp,.heic,.gif,.docx,.xlsx,.pptx,.doc,.xls,.ppt,.txt,.csv';
export const MAX_ARCHIVO_BYTES = 15 * 1024 * 1024;

/** El motivo que manda el servidor en un 4xx, o uno genérico. */
export function motivoDelError(e: unknown, generico: string): string {
  const err = (e as { error?: { message?: unknown } } | null)?.error;
  const m = err?.message;
  if (Array.isArray(m)) return m.join(' · ');
  return typeof m === 'string' && m.trim() ? m : generico;
}
