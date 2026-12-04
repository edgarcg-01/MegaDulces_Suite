/**
 * `[MKT.59]` El REPORTE de Promociones, armado por quien lo saca (pedido del dev responsable, 2026-12-02:
 * «que sea editable 100 %: seleccionar todo lo que manejamos en la página de marketing e imprimir lo que
 * busque el usuario final»). Reemplaza a los dos PDF anteriores —el del ranking ([MKT.30]) y el «Reporte
 * para proveedor» con columnas a elegir ([MKT.53]-[MKT.54])— que quedan como PLANTILLAS de este armador.
 *
 * Quien lo saca elige: qué secciones lleva (lo mismo que la página: resumen, Activas, Vigentes, No activas,
 * Vendedores, los que vendieron sin promociones y el detalle de cada vendedor), en qué ORDEN, qué COLUMNAS
 * lleva cada una, el proveedor, el título, una nota propia, si van las notas de cómo se calcula y la
 * orientación de la hoja.
 *
 * ⛔ Aquí sólo se ACOMODA: ninguna cifra se recalcula ni se escribe a mano (las manda el servidor). Lo que
 * no tiene dato dice «sin dato» y lo que no se pudo leer se dice en la sección (ADR-056), nunca un cero.
 * Función pura, probada en `mkt-reporte.spec.ts`; el PDF sólo dibuja (`pdfReporte`, mkt-venta-pdf.ts).
 */
import {
  CANAL_VENTA, MECANICA_TEXTO, PromoNoActiva, PromoVenta, SEMAFORO_TEXTO, Semaforo, VendedorVenta, VentaSemana, dinero, pct, textoProductos,
} from './mkt-ranking.service';
import { FilaVendedor, TRAMOS, diasDesde, fechaCorta, tramoDe } from './mkt-vistas';

// ─────────────────────────────── catálogo ───────────────────────────────

export type SeccionId = 'resumen' | 'activas' | 'vigentes' | 'no_activas' | 'vendedores' | 'sin_promos' | 'detalle_vendedores';

export interface ColumnaRep {
  id: string;
  titulo: string;
  /** Cifra: se alinea a la derecha. */
  numero: boolean;
  /** Marcada en la plantilla «Todo» y al pedir «las de siempre». */
  porDefecto: boolean;
  /** Para la casilla: qué es, en una línea. */
  ayuda: string;
  /** Sólo con «por sucursal» (Activas). */
  soloSucursal?: boolean;
  /** Sólo sin «por sucursal» (Activas). */
  soloPromocion?: boolean;
}

export interface SeccionDef {
  id: SeccionId;
  titulo: string;
  ayuda: string;
  columnas: ColumnaRep[];
  /** Activas: se puede desglosar por sucursal. */
  porSucursal?: boolean;
  /** Lleva datos de personas (vendedores): se avisa si el reporte es para un proveedor. */
  personal?: boolean;
  /** Sale del complemento (No activas y la actividad de todos los vendedores): puede no haber llegado. */
  complemento?: boolean;
}

const col = (id: string, titulo: string, numero: boolean, porDefecto: boolean, ayuda: string, extra: Partial<ColumnaRep> = {}): ColumnaRep =>
  ({ id, titulo, numero, porDefecto, ayuda, ...extra });

export const SECCIONES: SeccionDef[] = [
  {
    id: 'resumen', titulo: 'Resumen del periodo', ayuda: 'Las cifras de arriba de la página', columnas: [
      col('paquetes', 'Paquetes y avance', false, true, 'Paquetes del periodo contra su objetivo'),
      col('promos', 'Promociones que vendieron', false, true, 'Cuántas vendieron de las vigentes'),
      col('dinero', 'Dinero', false, true, 'Lo que pagó el cliente (dice si es parcial)'),
      col('mas_vendida', 'La más vendida', false, true, 'La promoción #1 en paquetes'),
      col('sucursal_top', 'Sucursal que más vendió', false, true, 'Con su zona y paquetes'),
      col('vistas', 'Cuántas hay en cada vista', false, false, 'Activas · Vigentes · No activas'),
      col('vendedores', 'Vendedores', false, false, 'Cuántos vendieron, con y sin promociones'),
      col('top_vendedor', 'Quien más paquetes vendió', false, false, 'El vendedor #1 (el piso de tienda no cuenta)'),
    ],
  },
  {
    id: 'activas', titulo: 'Activas (el ranking)', ayuda: 'Las que vendieron en el periodo', porSucursal: true, columnas: [
      col('lugar', '#', true, true, 'Su lugar en el ranking', { soloPromocion: true }),
      col('codigo', 'Código', false, true, 'El código de la promoción en Kepler'),
      col('promocion', 'Promoción', false, true, 'El nombre de la promoción'),
      col('mecanica', 'Mecánica', false, false, 'Compra y te regalan, combo, 1 en N…'),
      col('producto', 'Producto que la activa', false, false, 'El producto que el cliente compra para ganarla'),
      col('proveedor', 'Proveedor', false, false, 'Útil si el reporte lleva varios proveedores'),
      col('sucursal', 'Sucursal', false, true, 'Dónde se vendió', { soloSucursal: true }),
      col('zona', 'Zona', false, false, 'La zona de la sucursal', { soloSucursal: true }),
      col('paquetes', 'Paquetes', true, true, 'Veces que se aplicó la promoción'),
      col('objetivo', 'Objetivo', true, true, 'El que fijó Mercadotecnia o el automático'),
      col('avance', 'Avance', true, true, 'Paquetes ÷ objetivo'),
      col('semaforo', 'Semáforo', false, true, '50 % o más del objetivo, o debajo'),
      col('participacion', '% del total', true, false, 'Qué parte de la promoción vendió esa sucursal', { soloSucursal: true }),
      col('dinero', 'Dinero', true, true, 'Lo que pagó el cliente por los productos de la promoción'),
      // `[MKT.64]` D4-b: la venta TOTAL del producto, rotulada así; nunca «cajas de la promoción».
      col('cajas_producto', 'Cajas del producto (toda su venta)', true, false,
        'Toda la venta del producto que la activa, con o sin la promoción. No son cajas de la promoción', { soloPromocion: true }),
      col('por_canal', 'Por canal', false, false, 'Paquetes en cada canal', { soloPromocion: true }),
      col('sucursales', 'Sucursales', true, false, 'En cuántas sucursales se vendió', { soloPromocion: true }),
    ],
  },
  {
    id: 'vigentes', titulo: 'Vigentes sin venta', ayuda: 'Siguen en curso pero no vendieron en el periodo', columnas: [
      col('codigo', 'Código', false, true, 'El código en Kepler'),
      col('promocion', 'Promoción', false, true, 'El nombre'),
      col('mecanica', 'Mecánica', false, false, 'Cómo se gana'),
      col('producto', 'Producto que la activa', false, false, 'El producto que la activa'),
      col('proveedor', 'Proveedor', false, false, 'Su proveedor'),
      col('ultima_venta', 'Última venta', false, true, 'Fecha de su última venta'),
      col('dias', 'Días sin venta', true, true, 'Desde su última venta hasta hoy'),
      col('vendia_en', 'Dónde vendía', false, true, 'Sucursales donde vendió antes'),
      col('objetivo', 'Objetivo', true, false, 'Su objetivo del periodo'),
    ],
  },
  {
    id: 'no_activas', titulo: 'No activas', ayuda: 'Kepler las marca, pero sin venta reciente', complemento: true, columnas: [
      col('codigo', 'Código', false, true, 'El código en Kepler'),
      col('promocion', 'Promoción', false, true, 'El nombre'),
      col('mecanica', 'Mecánica', false, false, 'Cómo se gana'),
      col('ultima_venta', 'Última venta', false, true, '«Nunca» si no tiene venta guardada'),
      col('tramo', 'Tramo', false, true, 'Hace 1-3 meses, 3-6, más de 6 o nunca'),
    ],
  },
  {
    id: 'vendedores', titulo: 'Vendedores', ayuda: 'Quién vendió promociones, de más a menos paquetes', personal: true, columnas: [
      col('lugar', '#', true, true, 'Su lugar'),
      col('vendedor', 'Vendedor', false, true, 'Nombre (o el piso de la tienda)'),
      col('detalle', 'Ruta o sucursal', false, false, 'Su ruta o su tienda'),
      col('canal', 'Canal', false, true, 'Sucursales, ruta vecinal, ruta directa o telemarketing'),
      col('promos', 'Promos vendidas', true, true, 'Cuántas promociones distintas'),
      col('paquetes', 'Paquetes', true, true, 'Paquetes que vendió'),
      col('tickets_promo', 'Tickets con promo', true, false, 'Sus tickets que llevaron promoción'),
      col('tickets_total', 'Tickets totales', true, false, 'Todos sus tickets del periodo'),
      col('pct', '% de sus tickets', true, true, 'Tickets con promo ÷ tickets totales'),
      col('total', 'Total', true, true, 'Lo que pagó el cliente por sus promociones'),
    ],
  },
  {
    id: 'sin_promos', titulo: 'Vendieron sin promociones', ayuda: 'Vendieron otros productos, ninguna promoción', personal: true, complemento: true, columnas: [
      col('vendedor', 'Vendedor', false, true, 'Nombre'),
      col('detalle', 'Ruta o sucursal', false, true, 'Su ruta o su tienda'),
      col('canal', 'Canal', false, true, 'Su canal'),
      col('tickets', 'Tickets', true, true, 'Sus tickets del periodo'),
    ],
  },
  {
    id: 'detalle_vendedores', titulo: 'Lo que vendió cada vendedor', ayuda: 'Una tabla por vendedor, con sus promociones', personal: true, columnas: [
      col('codigo', 'Código', false, false, 'El código en Kepler'),
      col('promocion', 'Promoción', false, true, 'El nombre'),
      col('paquetes', 'Paquetes', true, true, 'Paquetes'),
      col('precio', 'Precio', true, true, 'Lo que pagó el cliente por paquete, en promedio'),
      col('total', 'Total', true, true, 'Lo que pagó por sus productos'),
    ],
  },
];

const POR_ID = new Map(SECCIONES.map((s) => [s.id, s]));
/** La definición de una sección; el catálogo trae todas las de `SeccionId` (lo prueba la spec). */
export const seccionDef = (id: SeccionId): SeccionDef => POR_ID.get(id) ?? SECCIONES[0];

/** Las columnas que tienen sentido en la sección (Activas cambia según «por sucursal»). */
export function columnasDeSeccion(id: SeccionId, porSucursal = false): ColumnaRep[] {
  return seccionDef(id).columnas.filter((c) => (porSucursal ? !c.soloPromocion : !c.soloSucursal));
}
export const columnasPorDefecto = (id: SeccionId): string[] => seccionDef(id).columnas.filter((c) => c.porDefecto).map((c) => c.id);

// ─────────────────────────────── configuración ───────────────────────────────

export const TODOS_PROVEEDORES = '__todos__';
export const SIN_PROVEEDOR = '__sin__';

export interface ConfigSeccion {
  id: SeccionId;
  incluir: boolean;
  /** Las marcadas; el orden de impresión es el del catálogo. */
  columnas: string[];
  /** Sólo Activas: un renglón por promoción y sucursal. */
  porSucursal?: boolean;
}
export type Orientacion = 'auto' | 'vertical' | 'horizontal';
export interface ConfigReporte {
  /** Vacío = el título automático (según el proveedor). */
  titulo: string;
  /** Texto libre que va bajo el encabezado. */
  nota: string;
  proveedor: string;
  /** En el orden en que se imprimen. */
  secciones: ConfigSeccion[];
  notasMetodo: boolean;
  /** Aplicar la búsqueda y la mecánica de la pantalla. */
  filtrosPantalla: boolean;
  orientacion: Orientacion;
}

export type PlantillaId = 'ranking' | 'proveedor' | 'vendedores' | 'todo';
export const PLANTILLAS: Array<{ id: PlantillaId; titulo: string; ayuda: string }> = [
  { id: 'ranking', titulo: 'Ranking del periodo', ayuda: 'Resumen y Activas, como el PDF de siempre' },
  { id: 'proveedor', titulo: 'Para proveedor', ayuda: 'Sus promociones: activas y vigentes, sin datos de vendedores' },
  { id: 'vendedores', titulo: 'Vendedores', ayuda: 'Quién vendió, quién no y el detalle de cada uno' },
  { id: 'todo', titulo: 'Todo', ayuda: 'Todas las secciones de la página' },
];

/** Arma la configuración de una plantilla. Las secciones que no lleva quedan apagadas (y se pueden prender). */
export function plantilla(id: PlantillaId, proveedor: string = TODOS_PROVEEDORES): ConfigReporte {
  const sec = (s: SeccionId, incluir: boolean, columnas?: string[], porSucursal = false): ConfigSeccion =>
    ({ id: s, incluir, columnas: columnas ?? columnasPorDefecto(s), ...(s === 'activas' ? { porSucursal } : {}) });
  const orden: SeccionId[] = ['resumen', 'activas', 'vigentes', 'no_activas', 'vendedores', 'sin_promos', 'detalle_vendedores'];
  const lleva: Record<PlantillaId, SeccionId[]> = {
    ranking: ['resumen', 'activas'],
    proveedor: ['activas', 'vigentes'],
    vendedores: ['resumen', 'vendedores', 'sin_promos', 'detalle_vendedores'],
    todo: orden,
  };
  const columnas: Partial<Record<PlantillaId, Partial<Record<SeccionId, string[]>>>> = {
    ranking: { activas: ['lugar', 'codigo', 'promocion', 'paquetes', 'objetivo', 'avance', 'semaforo', 'dinero'] },
    proveedor: { activas: ['codigo', 'promocion', 'paquetes', 'objetivo', 'avance', 'semaforo'], vigentes: ['codigo', 'promocion', 'ultima_venta', 'dias'] },
    vendedores: { resumen: ['vendedores', 'top_vendedor'] },
  };
  return {
    titulo: '', nota: '', proveedor,
    secciones: orden.map((s) => sec(s, lleva[id].includes(s), columnas[id]?.[s])),
    notasMetodo: true, filtrosPantalla: true, orientacion: 'auto',
  };
}

/** Repara una configuración guardada (otra versión, otro navegador): nada que no exista en el catálogo. */
export function configValida(x: unknown): ConfigReporte | null {
  if (!x || typeof x !== 'object') return null;
  const c = x as Partial<ConfigReporte>;
  const base = plantilla('ranking');
  const vistas = new Set<SeccionId>();
  const secciones: ConfigSeccion[] = [];
  for (const s of Array.isArray(c.secciones) ? c.secciones : []) {
    const def = SECCIONES.find((d) => d.id === (s as ConfigSeccion)?.id);
    if (!def || vistas.has(def.id)) continue;
    vistas.add(def.id);
    const ids = new Set(def.columnas.map((k) => k.id));
    const columnas = Array.isArray(s.columnas) ? s.columnas.filter((k): k is string => typeof k === 'string' && ids.has(k)) : columnasPorDefecto(def.id);
    secciones.push({ id: def.id, incluir: s.incluir === true, columnas, ...(def.porSucursal ? { porSucursal: s.porSucursal === true } : {}) });
  }
  for (const s of base.secciones) if (!vistas.has(s.id)) secciones.push({ ...s, incluir: false });
  return {
    titulo: typeof c.titulo === 'string' ? c.titulo.slice(0, 120) : '',
    nota: typeof c.nota === 'string' ? c.nota.slice(0, 1000) : '',
    proveedor: typeof c.proveedor === 'string' ? c.proveedor : TODOS_PROVEEDORES,
    secciones,
    notasMetodo: c.notasMetodo !== false,
    filtrosPantalla: c.filtrosPantalla !== false,
    orientacion: c.orientacion === 'vertical' || c.orientacion === 'horizontal' ? c.orientacion : 'auto',
  };
}

// ─────────────────────────────── proveedores ───────────────────────────────

/** Los proveedores que hay en los datos, para el selector (con cuántas promociones). */
export function proveedoresDe(promos: PromoVenta[]): Array<{ value: string; label: string; promos: number }> {
  const m = new Map<string, number>();
  let sin = 0;
  for (const p of promos) { if (p.proveedor) m.set(p.proveedor, (m.get(p.proveedor) ?? 0) + 1); else sin++; }
  return [
    ...[...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([value, n]) => ({ value, label: value, promos: n })),
    ...(sin ? [{ value: SIN_PROVEEDOR, label: 'Sin proveedor', promos: sin }] : []),
  ];
}
export function delProveedor(promos: PromoVenta[], proveedor: string): PromoVenta[] {
  if (proveedor === TODOS_PROVEEDORES) return promos;
  if (proveedor === SIN_PROVEEDOR) return promos.filter((p) => !p.proveedor);
  return promos.filter((p) => p.proveedor === proveedor);
}
export const textoProveedor = (p: string) => (p === TODOS_PROVEEDORES ? 'Todos los proveedores' : p === SIN_PROVEEDOR ? 'Sin proveedor' : p);

// ─────────────────────────────── armado ───────────────────────────────

/** Lo que la pantalla le pasa al armador: ya con (o sin) la búsqueda y la mecánica, según la configuración. */
export interface EntradaReporte {
  d: VentaSemana;
  /** Activas y vigentes que se ven (con la búsqueda y la mecánica, si se pidió). */
  promos: PromoVenta[];
  /** `null` = el complemento no ha llegado o falló. */
  noActivas: PromoNoActiva[] | null;
  /** Los vendedores unidos (`unirVendedores`), ya filtrados si se pidió. */
  vendedores: { con: FilaVendedor[]; sin: FilaVendedor[] };
  /** ¿Llegó la actividad de todos los vendedores? (sin ella, «sin promociones» y los % no se saben) */
  actividad: boolean;
  /** Hoy, `AAAA-MM-DD`. */
  hoy: string;
}

export interface TablaRep {
  titulo?: string;
  sub?: string;
  head: string[];
  body: string[][];
  /** Índices de las columnas de cifras (a la derecha). */
  derecha: number[];
  /** El último renglón es un total (se dibuja en negritas). */
  conTotal: boolean;
}
export interface SeccionArmada {
  id: SeccionId;
  titulo: string;
  sub: string;
  tablas: TablaRep[];
  /** Lo que el lector tiene que saber de esta sección (no se pudo leer, se omitió, no aplica…). */
  aviso: string | null;
  /** Renglones de datos (sin totales), para la vista previa. */
  renglones: number;
  columnas: number;
}
export interface ReporteArmado {
  titulo: string;
  nota: string;
  secciones: SeccionArmada[];
  horizontal: boolean;
  /** Lleva datos de vendedores en un reporte para un proveedor. */
  avisoPersonal: boolean;
  /** No quedó nada que imprimir. */
  vacio: boolean;
}

const SALTO = String.fromCharCode(10);
const n0 = (v: number) => v.toLocaleString('es-MX', { maximumFractionDigits: 2 });
const avanceTxt = (a: number | null | undefined) => (a === null || a === undefined ? '-' : pct(a));
const semaforoTxt = (s: Semaforo | null | undefined) => (s ? SEMAFORO_TEXTO[s] : 'sin objetivo');
const mecanica = (m: PromoVenta['tipo_mecanica']) => MECANICA_TEXTO[m ?? 'sin_clasificar'];

/**
 * Una tabla con las columnas elegidas. El total (si hay) lleva su rótulo en la primera columna de TEXTO
 * que no tiene cifra de total; si todas son cifras, la fila se reconoce por las cifras.
 */
function tabla(cols: ColumnaRep[], filas: Array<Record<string, string>>, total?: Record<string, string>, extra: Partial<TablaRep> = {}): TablaRep {
  const body = filas.map((f) => cols.map((c) => f[c.id] ?? ''));
  if (total && cols.length) {
    const iRotulo = cols.findIndex((c) => !c.numero && total[c.id] === undefined);
    body.push(cols.map((c, i) => total[c.id] ?? (i === iRotulo ? total['_rotulo'] ?? '' : '')));
  }
  return { head: cols.map((c) => c.titulo), body, derecha: cols.map((c, i) => (c.numero ? i : -1)).filter((i) => i >= 0), conTotal: !!total && cols.length > 0, ...extra };
}

/**
 * Las columnas marcadas de la sección, en el orden del catálogo. Con «un renglón por sucursal», la columna
 * Sucursal va SIEMPRE: sin ella salen renglones iguales que no dicen de dónde es cada uno (pasó en la prueba
 * del 2026-12-02 con la plantilla «Para proveedor»).
 */
function elegidas(cfg: ConfigSeccion): ColumnaRep[] {
  return columnasDeSeccion(cfg.id, !!cfg.porSucursal).filter((c) => cfg.columnas.includes(c.id) || (cfg.porSucursal && c.id === 'sucursal'));
}

function seccionResumen(cfg: ConfigSeccion, e: EntradaReporte, promos: PromoVenta[], proveedorElegido: boolean): SeccionArmada {
  const d = e.d;
  const t = d.totales;
  const activas = promos.filter((p) => p.paquetes > 0);
  const renglones: Array<[string, string, string]> = [];
  const quiere = (id: string) => cfg.columnas.includes(id);
  // Con un proveedor (o la búsqueda) el resumen es de SUS promociones: se suma lo que manda el servidor por promoción.
  const parcial = proveedorElegido || promos.length !== d.promos.length;
  const paquetes = parcial ? activas.reduce((a, p) => a + p.paquetes, 0) : t.paquetes;
  const conObj = activas.filter((p) => p.objetivo !== null);
  const objetivo = parcial ? (conObj.length ? conObj.reduce((a, p) => a + (p.objetivo ?? 0), 0) : null) : t.objetivo;
  const avance = parcial ? (objetivo ? conObj.reduce((a, p) => a + p.paquetes, 0) / objetivo : null) : (t.avance ?? null);
  if (quiere('paquetes')) {
    renglones.push(['Paquetes', n0(paquetes), objetivo === null ? 'sin objetivo'
      : `de ${n0(objetivo)} de objetivo · ${avanceTxt(avance)}${!parcial && t.semaforo ? ` (${SEMAFORO_TEXTO[t.semaforo]})` : ''}`]);
  }
  if (quiere('promos')) {
    const vigentes = parcial ? promos.length : t.promos;
    renglones.push(['Promociones que vendieron', n0(parcial ? activas.length : (t.promos_con_venta ?? activas.length)), `de ${n0(vigentes)} vigentes`]);
  }
  if (quiere('dinero')) {
    const conDinero = activas.filter((p) => p.dinero !== null);
    const sinDato = activas.length - conDinero.length;
    const monto = parcial ? conDinero.reduce((a, p) => a + (p.dinero ?? 0), 0) : t.dinero;
    renglones.push(['Dinero', conDinero.length || !parcial ? dinero(monto) : 'sin dato',
      sinDato ? `al menos · ${sinDato} ${sinDato === 1 ? 'promoción' : 'promociones'} sin dato` : 'lo que pagó el cliente']);
  }
  if (quiere('mas_vendida')) {
    const top = activas[0];
    renglones.push(['La más vendida', top ? top.nombre : '—', top ? `${n0(top.paquetes)} paquetes · código ${top.code}` : '']);
  }
  if (quiere('sucursal_top')) {
    // La sucursal #1 es de TODA la venta; con un proveedor no se sabe sin recalcular: se dice.
    const s = d.sucursal_top;
    renglones.push(['Sucursal que más vendió', parcial ? 'no aplica' : s ? s.nombre : '—',
      parcial ? 'es de toda la venta, no de esta selección' : s ? `${s.zona} · ${n0(s.paquetes)} paquetes` : '']);
  }
  if (quiere('vistas')) {
    const noAct = e.noActivas === null ? 'sin dato' : n0(e.noActivas.length);
    renglones.push(['Cuántas hay', `${n0(activas.length)} activas`, `${n0(promos.length - activas.length)} vigentes sin venta · ${noAct} no activas`]);
  }
  const persona = (f: FilaVendedor) => f.fuente !== 'piso';
  if (quiere('vendedores')) {
    const con = e.vendedores.con.filter(persona).length;
    const pisos = e.vendedores.con.length - con;
    renglones.push(['Vendedores que vendieron promociones', n0(con),
      (e.actividad ? `${n0(e.vendedores.sin.filter(persona).length)} vendieron sin ninguna promoción` : 'los que no vendieron promociones: sin dato')
      + (pisos ? ` · más ${pisos} ${pisos === 1 ? 'piso' : 'pisos'} de tienda` : '')]);
  }
  if (quiere('top_vendedor')) {
    const top = e.vendedores.con.find(persona);
    renglones.push(['Quien más paquetes vendió', top ? top.nombre : '—', top ? `${n0(top.paquetes)} paquetes · ${top.promos} promos` : 'sin vendedor identificado']);
  }
  return {
    id: 'resumen', titulo: seccionDef('resumen').titulo, sub: parcial ? 'De las promociones de este reporte' : 'Toda la venta del periodo, con los filtros',
    tablas: renglones.length ? [{ head: ['Indicador', 'Cifra', 'Detalle'], body: renglones, derecha: [], conTotal: false }] : [],
    aviso: renglones.length ? null : 'Sin indicadores marcados.', renglones: renglones.length, columnas: renglones.length ? 3 : 0,
  };
}

function seccionActivas(cfg: ConfigSeccion, e: EntradaReporte, promos: PromoVenta[]): SeccionArmada {
  const cols = elegidas(cfg);
  const activas = promos.filter((p) => p.paquetes > 0);
  // El lugar es el del ranking completo: filtrar no renumera (el 5.º sigue siendo el 5.º).
  const lugar = new Map(e.d.promos.filter((p) => p.paquetes > 0).map((p, i) => [p.promo_id, i + 1]));
  const comun = (p: PromoVenta): Record<string, string> => ({
    lugar: String(lugar.get(p.promo_id) ?? ''), codigo: p.code, promocion: p.nombre, mecanica: mecanica(p.tipo_mecanica),
    producto: textoProductos(p.productos_metodo, p.productos_nombres), proveedor: p.proveedor ?? 'Sin proveedor',
  });
  const filas: Array<Record<string, string>> = [];
  for (const p of activas) {
    if (!cfg.porSucursal) {
      filas.push({
        ...comun(p), paquetes: n0(p.paquetes), objetivo: p.objetivo === null ? '-' : n0(p.objetivo), avance: avanceTxt(p.avance),
        semaforo: semaforoTxt(p.semaforo), dinero: dinero(p.dinero), sucursales: String(p.por_sucursal.length),
        cajas_producto: cajasProductoTxt(p),
        por_canal: p.por_canal.filter((c) => c.paquetes > 0).map((c) => `${CANAL_VENTA[c.canal]} ${n0(c.paquetes)}`).join(SALTO) || '-',
      });
    } else {
      for (const s of p.por_sucursal) {
        filas.push({
          ...comun(p), sucursal: s.nombre, zona: s.zona, paquetes: n0(s.paquetes), objetivo: s.objetivo === null ? '-' : n0(s.objetivo),
          avance: avanceTxt(s.avance), semaforo: semaforoTxt(s.semaforo), participacion: p.paquetes ? pct(s.paquetes / p.paquetes) : '-', dinero: dinero(s.dinero),
        });
      }
    }
  }
  const paquetes = activas.reduce((a, p) => a + p.paquetes, 0);
  const conObj = activas.filter((p) => p.objetivo !== null);
  const objetivo = conObj.reduce((a, p) => a + (p.objetivo ?? 0), 0);
  const conDinero = activas.filter((p) => p.dinero !== null);
  const total: Record<string, string> = {
    _rotulo: `Total · ${activas.length} ${activas.length === 1 ? 'promoción' : 'promociones'}`,
    paquetes: n0(paquetes), objetivo: conObj.length ? n0(objetivo) : '-',
    // Como en la pantalla: el avance global compara sólo las promociones CON objetivo.
    avance: objetivo > 0 ? pct(conObj.reduce((a, p) => a + p.paquetes, 0) / objetivo) : '-',
    dinero: conDinero.length ? dinero(conDinero.reduce((a, p) => a + (p.dinero ?? 0), 0)) + (conDinero.length < activas.length ? ' (al menos)' : '') : '-',
    participacion: activas.length ? '100 %' : '-',
  };
  return {
    id: 'activas', titulo: seccionDef('activas').titulo,
    sub: (cfg.porSucursal ? 'Por promoción y sucursal' : 'Por promoción, de más a menos paquetes')
      + (cols.some((c) => c.id === 'cajas_producto')
        ? ' · Cajas del producto = toda su venta en el periodo, con o sin la promoción, sin re-facturas como el ranking (Kepler no dice qué trae cada paquete)' : ''),
    tablas: cols.length && activas.length ? [tabla(cols, filas, { lugar: '', sucursales: '', ...total })] : [],
    aviso: !cols.length ? 'Sin columnas marcadas.' : activas.length ? null : 'Ninguna promoción vendió con esta selección.',
    renglones: filas.length, columnas: cols.length,
  };
}

/**
 * `[MKT.64]` «1,234.5», o «1,234.5 + 80 u. sin factor» si parte de la venta no tiene factor de caja en la
 * ficha (no se convierte a ojo), o «sin dato» si la promoción no tiene producto identificado. Nunca un cero inventado.
 */
export function cajasProductoTxt(p: Pick<PromoVenta, 'productos_cajas'>): string {
  const c = p.productos_cajas;
  if (!c) return 'sin dato';
  const cajas = c.cajas.toLocaleString('es-MX', { maximumFractionDigits: 1 });
  return c.unidades_sin_factor > 0
    ? `${cajas} + ${c.unidades_sin_factor.toLocaleString('es-MX', { maximumFractionDigits: 1 })} u. sin factor`
    : cajas;
}

function seccionVigentes(cfg: ConfigSeccion, e: EntradaReporte, promos: PromoVenta[]): SeccionArmada {
  const cols = elegidas(cfg);
  const nombres = new Map(e.d.sucursales_lista.map((s) => [s.code, s.nombre]));
  const vig = promos.filter((p) => p.paquetes === 0)
    .sort((a, b) => (b.ultima_venta ?? '').localeCompare(a.ultima_venta ?? '') || a.nombre.localeCompare(b.nombre, 'es'));
  const filas = vig.map((p) => {
    const dias = diasDesde(p.ultima_venta, e.hoy);
    return {
      codigo: p.code, promocion: p.nombre, mecanica: mecanica(p.tipo_mecanica), producto: textoProductos(p.productos_metodo, p.productos_nombres),
      proveedor: p.proveedor ?? 'Sin proveedor', ultima_venta: p.ultima_venta ? fechaCorta(p.ultima_venta, e.hoy) : 'sin dato',
      dias: dias === null ? 'sin dato' : n0(dias), vendia_en: (p.vendia_en ?? []).map((w) => nombres.get(w) ?? `Sucursal ${w}`).join(', ') || '-',
      objetivo: p.objetivo === null ? '-' : n0(p.objetivo),
    };
  });
  return {
    id: 'vigentes', titulo: seccionDef('vigentes').titulo, sub: 'En curso (vendieron en alguna de las 4 semanas anteriores), sin venta en el periodo',
    tablas: cols.length && filas.length ? [tabla(cols, filas)] : [],
    aviso: !cols.length ? 'Sin columnas marcadas.' : filas.length ? null : 'Ninguna vigente sin venta con esta selección.',
    renglones: filas.length, columnas: cols.length,
  };
}

function seccionNoActivas(cfg: ConfigSeccion, e: EntradaReporte, proveedorElegido: boolean): SeccionArmada {
  const cols = elegidas(cfg);
  const base = { id: 'no_activas' as const, titulo: seccionDef('no_activas').titulo, sub: 'Kepler las marca como promoción, pero no vendieron en el periodo ni en sus 4 semanas previas' };
  // Kepler no liga proveedor a una promoción sin venta: con un proveedor elegido no se puede filtrar, y se dice.
  if (proveedorElegido) return { ...base, tablas: [], aviso: 'No aplica a un proveedor: Kepler no dice de qué proveedor es una promoción sin venta.', renglones: 0, columnas: cols.length };
  if (e.noActivas === null) return { ...base, tablas: [], aviso: 'No se pudo leer la última venta de las promociones: sección sin dato.', renglones: 0, columnas: cols.length };
  const orden = new Map(TRAMOS.map((t, i) => [t.id, i]));
  const titulos = new Map(TRAMOS.map((t) => [t.id, t.titulo]));
  const filas = [...e.noActivas]
    .map((p) => ({ p, tramo: tramoDe(p, e.hoy) }))
    .sort((a, b) => ((orden.get(a.tramo) ?? 0) - (orden.get(b.tramo) ?? 0)) || (b.p.ultima_venta ?? '').localeCompare(a.p.ultima_venta ?? '') || a.p.nombre.localeCompare(b.p.nombre, 'es'))
    .map(({ p, tramo }) => ({
      codigo: p.code, promocion: p.nombre, mecanica: mecanica(p.tipo_mecanica),
      ultima_venta: p.ultima_venta ? fechaCorta(p.ultima_venta, e.hoy) : 'nunca', tramo: titulos.get(tramo) ?? '',
    }));
  return {
    ...base, tablas: cols.length && filas.length ? [tabla(cols, filas)] : [],
    aviso: !cols.length ? 'Sin columnas marcadas.' : filas.length ? null : 'No hay promociones no activas con esta selección.',
    renglones: filas.length, columnas: cols.length,
  };
}

function seccionVendedores(cfg: ConfigSeccion, e: EntradaReporte): SeccionArmada {
  const cols = elegidas(cfg);
  const lugar = (f: FilaVendedor) => String(e.vendedores.con.indexOf(f) + 1);
  const filas = e.vendedores.con.map((f) => ({
    lugar: lugar(f), vendedor: f.nombre, detalle: f.detalle, canal: CANAL_VENTA[f.canal], promos: n0(f.promos), paquetes: n0(f.paquetes),
    tickets_promo: n0(f.tickets_promo), tickets_total: f.tickets_total === null ? 'sin dato' : n0(f.tickets_total),
    pct: f.pct === null ? 'sin dato' : pct(f.pct), total: dinero(f.venta?.total ?? null) + (f.venta?.promos_sin_dato ? `${SALTO}+ ${f.venta.promos_sin_dato} sin dato` : ''),
  }));
  const pisos = e.vendedores.con.filter((f) => f.fuente === 'piso').length;
  return {
    id: 'vendedores', titulo: seccionDef('vendedores').titulo, sub: 'Quién vendió promociones, de más a menos paquetes'
      + (pisos ? ` · «piso» = el mostrador que la cajera no asignó (no es una persona)` : ''),
    tablas: cols.length && filas.length ? [tabla(cols, filas)] : [],
    aviso: !cols.length ? 'Sin columnas marcadas.' : filas.length ? (e.actividad ? null : 'Los tickets totales y el % no se pudieron leer: dicen «sin dato».')
      : 'Nadie vendió promociones con esta selección.',
    renglones: filas.length, columnas: cols.length,
  };
}

function seccionSinPromos(cfg: ConfigSeccion, e: EntradaReporte): SeccionArmada {
  const cols = elegidas(cfg);
  const base = { id: 'sin_promos' as const, titulo: seccionDef('sin_promos').titulo, sub: 'Vendieron otros productos en el periodo, ninguna promoción' };
  if (!e.actividad) return { ...base, tablas: [], aviso: 'No se pudo leer la actividad de todos los vendedores: sección sin dato.', renglones: 0, columnas: cols.length };
  const filas = e.vendedores.sin.map((f) => ({ vendedor: f.nombre, detalle: f.detalle, canal: CANAL_VENTA[f.canal], tickets: f.tickets_total === null ? 'sin dato' : n0(f.tickets_total) }));
  return {
    ...base, tablas: cols.length && filas.length ? [tabla(cols, filas)] : [],
    aviso: !cols.length ? 'Sin columnas marcadas.' : filas.length ? null : 'Todos los que vendieron llevaron al menos una promoción.',
    renglones: filas.length, columnas: cols.length,
  };
}

function seccionDetalleVendedores(cfg: ConfigSeccion, e: EntradaReporte): SeccionArmada {
  const cols = elegidas(cfg);
  const vs: VendedorVenta[] = e.vendedores.con.map((f) => f.venta).filter((v): v is VendedorVenta => !!v);
  const tablas = cols.length ? vs.map((v) => tabla(cols,
    v.promos.map((p) => ({ codigo: p.code, promocion: p.nombre, paquetes: n0(p.paquetes), precio: dinero(p.precio), total: dinero(p.total) })),
    { _rotulo: 'Total', paquetes: n0(v.paquetes), total: dinero(v.total) + (v.promos_sin_dato ? ' (al menos)' : '') },
    { titulo: `${v.nombre} · ${CANAL_VENTA[v.canal]}`, sub: v.detalle })) : [];
  return {
    id: 'detalle_vendedores', titulo: seccionDef('detalle_vendedores').titulo, sub: 'Precio: lo que pagó el cliente por un paquete, en promedio',
    tablas, aviso: !cols.length ? 'Sin columnas marcadas.' : vs.length ? null : 'Nadie vendió promociones con esta selección.',
    renglones: vs.reduce((a, v) => a + v.promos.length, 0), columnas: cols.length,
  };
}

/** Arma el reporte con la configuración. Sólo las secciones incluidas, en el orden elegido. */
export function armarReporte(e: EntradaReporte, cfg: ConfigReporte): ReporteArmado {
  const proveedorElegido = cfg.proveedor !== TODOS_PROVEEDORES;
  const promos = delProveedor(e.promos, cfg.proveedor);
  const secciones: SeccionArmada[] = [];
  for (const s of cfg.secciones) {
    if (!s.incluir) continue;
    switch (s.id) {
      case 'resumen': secciones.push(seccionResumen(s, e, promos, proveedorElegido)); break;
      case 'activas': secciones.push(seccionActivas(s, e, promos)); break;
      case 'vigentes': secciones.push(seccionVigentes(s, e, promos)); break;
      case 'no_activas': secciones.push(seccionNoActivas(s, e, proveedorElegido)); break;
      case 'vendedores': secciones.push(seccionVendedores(s, e)); break;
      case 'sin_promos': secciones.push(seccionSinPromos(s, e)); break;
      case 'detalle_vendedores': secciones.push(seccionDetalleVendedores(s, e)); break;
    }
  }
  const maxCols = Math.max(0, ...secciones.flatMap((s) => s.tablas.map((t) => t.head.length)));
  const titulo = cfg.titulo.trim() || (proveedorElegido ? `Promociones · ${textoProveedor(cfg.proveedor)}` : 'Reporte de promociones');
  return {
    titulo, nota: cfg.nota.trim(), secciones,
    horizontal: cfg.orientacion === 'horizontal' || (cfg.orientacion === 'auto' && maxCols > 7),
    avisoPersonal: proveedorElegido && secciones.some((s) => seccionDef(s.id).personal),
    vacio: !secciones.some((s) => s.tablas.length),
  };
}
