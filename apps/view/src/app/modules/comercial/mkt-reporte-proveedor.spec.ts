import { armarReporte, columnasDe, columnasPorDefecto, proveedoresDe, SIN_PROVEEDOR, TODOS_PROVEEDORES } from './mkt-reporte-proveedor';
import type { PromoVenta, VentaSemana } from './mkt-ranking.service';

/** `[MKT.53]`–`[MKT.54]` El reporte para el proveedor: columnas elegidas, por promoción o por sucursal. */
const promo = (o: Partial<PromoVenta>): PromoVenta => ({
  promo_id: 'k-1', code: '62253', nombre: '3 PROD MARCA A', paquetes: 10, dinero: 100, objetivo: 20, avance: 0.5, semaforo: 'cumple',
  por_canal: [], por_sucursal: [], productos_nombres: ['PRODUCTO A'], productos_skus: ['A1'], productos_metodo: 'ticket_y_nombre',
  proveedor: 'PROVEEDOR UNO', tipo_mecanica: 'combo', objetivo_sucursal: { fijo: null, mixto: false, automatico: null, sucursales: [] },
  ...o,
} as PromoVenta);

const d = {
  promos: [
    promo({
      por_sucursal: [
        { warehouse_code: '01', nombre: 'Padre Hidalgo', zona: 'LA PIEDAD RD', paquetes: 8, dinero: 80, objetivo: 10, avance: 0.8, semaforo: 'cumple' },
        { warehouse_code: '06', nombre: 'Canindo', zona: 'ZAMORA', paquetes: 2, dinero: 20, objetivo: 10, avance: 0.2, semaforo: 'debajo' },
      ],
    }),
    promo({ promo_id: 'k-2', code: '09066', nombre: 'LECHE GRATIS', paquetes: 4, dinero: null, objetivo: null, avance: null, semaforo: null, proveedor: 'PROVEEDOR DOS', por_sucursal: [] }),
    promo({ promo_id: 'k-3', code: '00041', nombre: 'SIN PROV', paquetes: 1, dinero: 5, objetivo: null, avance: null, semaforo: null, proveedor: null, por_sucursal: [] }),
  ],
} as unknown as VentaSemana;

describe('[MKT.53]-[MKT.54] reporte para el proveedor', () => {
  it('los proveedores del selector, con cuántas promociones, y «Sin proveedor» al final', () => {
    expect(proveedoresDe(d).map((p) => [p.value, p.promos])).toEqual([['PROVEEDOR DOS', 1], ['PROVEEDOR UNO', 1], [SIN_PROVEEDOR, 1]]);
  });

  it('por promoción, con las columnas por defecto: un renglón por promo del proveedor y su total', () => {
    const r = armarReporte(d, { proveedor: 'PROVEEDOR UNO', detalle: 'promocion', columnas: columnasPorDefecto('promocion') });
    expect(r.head).toEqual(['Código', 'Promoción', 'Paquetes', 'Objetivo', 'Avance', 'Semáforo']);
    expect(r.body).toEqual([
      ['62253', '3 PROD MARCA A', '10', '20', '50 %', '50 % o más'],
      ['Total · 1 promoción', '', '10', '20', '50 %', ''],
    ]);
    expect(r.derecha).toEqual([2, 3, 4]);
  });

  it('⭐ por sucursal (punto 9): avance de CADA sucursal con su semáforo y la participación', () => {
    const r = armarReporte(d, { proveedor: 'PROVEEDOR UNO', detalle: 'sucursal', columnas: ['promocion', 'sucursal', 'paquetes', 'avance', 'semaforo', 'participacion'] });
    expect(r.head).toEqual(['Promoción', 'Sucursal', 'Paquetes', 'Avance', 'Semáforo', '% del total']);
    expect(r.body.slice(0, 2)).toEqual([
      ['3 PROD MARCA A', 'Padre Hidalgo', '8', '80 %', '50 % o más', '80 %'],
      ['3 PROD MARCA A', 'Canindo', '2', '20 %', 'debajo del 50 %', '20 %'],
    ]);
  });

  it('⭐ el orden de las columnas es el del catálogo, no el de los clics; quitar una la quita', () => {
    const r = armarReporte(d, { proveedor: 'PROVEEDOR UNO', detalle: 'promocion', columnas: ['dinero', 'codigo'] });
    expect(r.head).toEqual(['Código', 'Dinero']);
    expect(r.body[0]).toEqual(['62253', '$100.00']);
  });

  it('[negativa] una columna que no aplica al detalle no sale (sucursal en «por promoción»)', () => {
    const r = armarReporte(d, { proveedor: 'PROVEEDOR UNO', detalle: 'promocion', columnas: ['promocion', 'sucursal', 'zona', 'participacion'] });
    expect(r.head).toEqual(['Promoción']);
    expect(columnasDe('promocion').some((c) => c.id === 'sucursal')).toBe(false);
  });

  it('[negativa] sin objetivo no hay avance ni semáforo inventado; sin dinero, «sin dato» y el total dice «al menos»', () => {
    const r = armarReporte(d, { proveedor: TODOS_PROVEEDORES, detalle: 'promocion', columnas: ['codigo', 'avance', 'semaforo', 'dinero'] });
    expect(r.body[1]).toEqual(['09066', '-', 'sin objetivo', 'sin dato']);
    expect(r.body[r.body.length - 1][3]).toContain('(al menos)');
    expect(r.promos).toBe(3);
  });

  it('«Sin proveedor» saca sólo las que no tienen', () => {
    const r = armarReporte(d, { proveedor: SIN_PROVEEDOR, detalle: 'promocion', columnas: ['codigo'] });
    expect(r.body.map((f) => f[0])).toEqual(['00041', 'Total · 1 promoción']);
  });

  it('[MKT.56] la mecánica es una columna más (apagada por defecto); sin dato, «Sin clasificar»', () => {
    expect(columnasPorDefecto('promocion')).not.toContain('mecanica');
    const r = armarReporte(d, { proveedor: TODOS_PROVEEDORES, detalle: 'promocion', columnas: ['codigo', 'mecanica'] });
    expect(r.head).toEqual(['Código', 'Mecánica']);
    expect(r.body[0]).toEqual(['62253', 'Combo']);
  });
});
