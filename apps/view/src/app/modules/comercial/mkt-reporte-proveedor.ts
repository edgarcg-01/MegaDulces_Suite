/**
 * `[MKT.53]`–`[MKT.54]` El reporte para el PROVEEDOR, con las columnas que elija quien lo saca
 * (pedido del PM, punto 10: «que él seleccione qué quiere que aparezca, cada campo como un checklist»)
 * y, si se pide, desglosado por sucursal (punto 9: «% vendido por sucursal»).
 *
 * Las FILAS salen de aquí (función pura, probada en `mkt-reporte-proveedor.spec.ts`); el PDF sólo las
 * dibuja (`pdfReporteProveedor`). Nada se recalcula: avance y semáforo vienen del servidor.
 *
 * «% vendido por sucursal» tiene dos lecturas y las dos son columnas:
 *  · Avance: paquetes ÷ objetivo de ESA sucursal (con el semáforo del 50 %);
 *  · Participación: qué parte de los paquetes de la promoción vendió esa sucursal.
 */
import { MECANICA_TEXTO, PromoVenta, SEMAFORO_TEXTO, Semaforo, VentaSemana, dinero, pct, textoProductos } from './mkt-ranking.service';

export type Detalle = 'promocion' | 'sucursal';

export type ColumnaId =
  | 'codigo' | 'promocion' | 'mecanica' | 'producto' | 'proveedor' | 'sucursal' | 'zona'
  | 'paquetes' | 'objetivo' | 'avance' | 'semaforo' | 'participacion' | 'dinero' | 'sucursales';

export interface Columna {
  id: ColumnaId;
  titulo: string;
  /** Cifra: se alinea a la derecha. */
  numero: boolean;
  /** En qué detalle tiene sentido. */
  detalles: Detalle[];
  /** Marcada al abrir por primera vez. */
  porDefecto: boolean;
  /** Para la casilla: qué es, en una línea. */
  ayuda: string;
}

export const COLUMNAS: Columna[] = [
  { id: 'codigo', titulo: 'Código', numero: false, detalles: ['promocion', 'sucursal'], porDefecto: true, ayuda: 'El código de la promoción en Kepler' },
  { id: 'promocion', titulo: 'Promoción', numero: false, detalles: ['promocion', 'sucursal'], porDefecto: true, ayuda: 'El nombre de la promoción' },
  { id: 'mecanica', titulo: 'Mecánica', numero: false, detalles: ['promocion', 'sucursal'], porDefecto: false, ayuda: 'Compra y te regalan, combo, 1 en N… (sale del nombre en Kepler)' },
  { id: 'producto', titulo: 'Producto que la activa', numero: false, detalles: ['promocion', 'sucursal'], porDefecto: false, ayuda: 'El producto que el cliente compra para ganarla' },
  { id: 'proveedor', titulo: 'Proveedor', numero: false, detalles: ['promocion', 'sucursal'], porDefecto: false, ayuda: 'Útil si el reporte lleva varios proveedores' },
  { id: 'sucursal', titulo: 'Sucursal', numero: false, detalles: ['sucursal'], porDefecto: true, ayuda: 'Dónde se vendió' },
  { id: 'zona', titulo: 'Zona', numero: false, detalles: ['sucursal'], porDefecto: false, ayuda: 'La zona de la sucursal' },
  { id: 'paquetes', titulo: 'Paquetes', numero: true, detalles: ['promocion', 'sucursal'], porDefecto: true, ayuda: 'Veces que se aplicó la promoción' },
  { id: 'objetivo', titulo: 'Objetivo', numero: true, detalles: ['promocion', 'sucursal'], porDefecto: true, ayuda: 'El que fijó Mercadotecnia o el automático' },
  { id: 'avance', titulo: 'Avance', numero: true, detalles: ['promocion', 'sucursal'], porDefecto: true, ayuda: 'Paquetes ÷ objetivo' },
  { id: 'semaforo', titulo: 'Semáforo', numero: false, detalles: ['promocion', 'sucursal'], porDefecto: true, ayuda: '50 % o más del objetivo, o debajo' },
  { id: 'participacion', titulo: '% del total', numero: true, detalles: ['sucursal'], porDefecto: false, ayuda: 'Qué parte de la promoción vendió esa sucursal' },
  { id: 'dinero', titulo: 'Dinero', numero: true, detalles: ['promocion', 'sucursal'], porDefecto: false, ayuda: 'Lo que pagó el cliente por los productos de la promoción' },
  { id: 'sucursales', titulo: 'Sucursales', numero: true, detalles: ['promocion'], porDefecto: false, ayuda: 'En cuántas sucursales se vendió' },
];

export const columnasDe = (detalle: Detalle) => COLUMNAS.filter((c) => c.detalles.includes(detalle));
export const columnasPorDefecto = (detalle: Detalle): ColumnaId[] => columnasDe(detalle).filter((c) => c.porDefecto).map((c) => c.id);

/** Valor del filtro de proveedor: todos. */
export const TODOS_PROVEEDORES = '__todos__';
/** Valor del filtro de proveedor: las promociones sin proveedor. */
export const SIN_PROVEEDOR = '__sin__';

export interface OpcionesReporte {
  proveedor: string;
  detalle: Detalle;
  columnas: ColumnaId[];
}

export interface Reporte {
  head: string[];
  body: string[][];
  /** Índices de las columnas de cifras (alineadas a la derecha). */
  derecha: number[];
  promos: number;
  paquetes: number;
}

const n0 = (v: number) => v.toLocaleString('es-MX', { maximumFractionDigits: 2 });
const avanceTxt = (a: number | null | undefined) => (a === null || a === undefined ? '-' : pct(a));
const semaforoTxt = (s: Semaforo | null | undefined) => (s ? SEMAFORO_TEXTO[s] : 'sin objetivo');

/** Los proveedores que hay en los datos, para el selector (con cuántas promociones). */
export function proveedoresDe(d: VentaSemana): Array<{ value: string; label: string; promos: number }> {
  const m = new Map<string, number>();
  let sin = 0;
  for (const p of d.promos) { if (p.proveedor) m.set(p.proveedor, (m.get(p.proveedor) ?? 0) + 1); else sin++; }
  return [
    ...[...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([value, promos]) => ({ value, label: value, promos })),
    ...(sin ? [{ value: SIN_PROVEEDOR, label: 'Sin proveedor', promos: sin }] : []),
  ];
}

export function promosDelProveedor(d: VentaSemana, proveedor: string): PromoVenta[] {
  if (proveedor === TODOS_PROVEEDORES) return d.promos;
  if (proveedor === SIN_PROVEEDOR) return d.promos.filter((p) => !p.proveedor);
  return d.promos.filter((p) => p.proveedor === proveedor);
}

/**
 * Arma la tabla del reporte. Las columnas salen en el orden de `COLUMNAS` (no en el de los clics),
 * sólo las que tienen sentido en el detalle elegido. Cierra con un renglón «Total».
 */
export function armarReporte(d: VentaSemana, o: OpcionesReporte): Reporte {
  const cols = columnasDe(o.detalle).filter((c) => o.columnas.includes(c.id));
  const promos = promosDelProveedor(d, o.proveedor);
  const head = cols.map((c) => c.titulo);
  const derecha = cols.map((c, i) => (c.numero ? i : -1)).filter((i) => i >= 0);

  type Fila = Partial<Record<ColumnaId, string>>;
  const filas: Fila[] = [];
  for (const p of promos) {
    const comun: Fila = {
      codigo: p.code, promocion: p.nombre, mecanica: MECANICA_TEXTO[p.tipo_mecanica ?? 'sin_clasificar'], producto: textoProductos(p.productos_metodo, p.productos_nombres), proveedor: p.proveedor ?? 'Sin proveedor',
    };
    if (o.detalle === 'promocion') {
      filas.push({
        ...comun, paquetes: n0(p.paquetes), objetivo: p.objetivo === null ? '-' : n0(p.objetivo),
        avance: avanceTxt(p.avance), semaforo: semaforoTxt(p.semaforo), dinero: dinero(p.dinero), sucursales: String(p.por_sucursal.length),
      });
    } else {
      for (const s of p.por_sucursal) {
        filas.push({
          ...comun, sucursal: s.nombre, zona: s.zona, paquetes: n0(s.paquetes), objetivo: s.objetivo === null ? '-' : n0(s.objetivo),
          avance: avanceTxt(s.avance), semaforo: semaforoTxt(s.semaforo),
          participacion: p.paquetes ? pct(s.paquetes / p.paquetes) : '-', dinero: dinero(s.dinero),
        });
      }
    }
  }

  const paquetes = promos.reduce((a, p) => a + p.paquetes, 0);
  const objetivos = promos.filter((p) => p.objetivo !== null);
  const objetivo = objetivos.reduce((a, p) => a + (p.objetivo ?? 0), 0);
  const conDinero = promos.filter((p) => p.dinero !== null);
  const total: Fila = {
    paquetes: n0(paquetes),
    objetivo: objetivos.length ? n0(objetivo) : '-',
    // Como en la pantalla: el avance global compara sólo las promociones CON objetivo.
    avance: objetivo > 0 ? pct(objetivos.reduce((a, p) => a + p.paquetes, 0) / objetivo) : '-',
    dinero: conDinero.length ? dinero(conDinero.reduce((a, p) => a + (p.dinero ?? 0), 0)) + (conDinero.length < promos.length ? ' (al menos)' : '') : '-',
    sucursales: '', participacion: promos.length ? '100 %' : '-',
  };
  const body = filas.map((f) => cols.map((c) => f[c.id] ?? ''));
  // El rótulo «Total» va en la primera columna de texto; si todas son cifras, la fila se reconoce por ellas.
  // El semáforo del total no se pinta: el umbral es del servidor y este subconjunto (un proveedor) no lo trae.
  if (cols.length) {
    body.push(cols.map((c, i) => (i === 0 && !c.numero ? `Total · ${promos.length} ${promos.length === 1 ? 'promoción' : 'promociones'}` : (total[c.id] ?? ''))));
  }
  return { head, body, derecha, promos: promos.length, paquetes };
}
