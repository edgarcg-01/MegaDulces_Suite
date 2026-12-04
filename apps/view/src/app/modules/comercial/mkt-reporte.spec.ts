import {
  SIN_PROVEEDOR, TODOS_PROVEEDORES, ConfigReporte, EntradaReporte, armarReporte, columnasDeSeccion, columnasPorDefecto, configValida, plantilla, proveedoresDe, seccionDef,
} from './mkt-reporte';
import { unirVendedores } from './mkt-vistas';
import type { PromoVenta, VendedorActividad, VendedorVenta, VentaSemana } from './mkt-ranking.service';

/** `[MKT.59]` El reporte armado por quien lo saca (y lo que sobrevive de [MKT.53]-[MKT.54]: columnas y proveedor). */
const promo = (o: Partial<PromoVenta>): PromoVenta => ({
  promo_id: 'k-1', code: '62253', nombre: '3 PROD MARCA A', paquetes: 10, dinero: 100, objetivo: 20, avance: 0.5, semaforo: 'cumple',
  por_canal: [{ canal: 'mostrador', paquetes: 7, dinero: 70 }, { canal: 'preventa', paquetes: 3, dinero: 30 }, { canal: 'ruta', paquetes: 0, dinero: 0 }],
  por_sucursal: [], productos_nombres: ['PRODUCTO A'], productos_skus: ['A1'], productos_metodo: 'ticket_y_nombre',
  proveedor: 'PROVEEDOR UNO', tipo_mecanica: 'combo', objetivo_sucursal: { fijo: null, mixto: false, automatico: null, sucursales: [] },
  ...o,
} as PromoVenta);

const vendedor = (o: Partial<VendedorVenta>): VendedorVenta => ({
  clave: 'preventa|06|06:1V001', canal: 'preventa', warehouse_code: '06', warehouse_name: 'Canindo', vendedor: '06:1V001', nombre: 'RUTA 1', detalle: 'Ruta 1V001',
  fuente: 'kepler', paquetes: 6, tickets: 3, total: 60, promos_sin_dato: 0, promos: [{ code: '62253', nombre: '3 PROD MARCA A', paquetes: 6, precio: 10, total: 60 }], ...o,
});

const PROMOS = [
  promo({
    por_sucursal: [
      { warehouse_code: '01', nombre: 'Padre Hidalgo', zona: 'LA PIEDAD RD', paquetes: 8, dinero: 80, objetivo: 10, avance: 0.8, semaforo: 'cumple' },
      { warehouse_code: '06', nombre: 'Canindo', zona: 'ZAMORA', paquetes: 2, dinero: 20, objetivo: 10, avance: 0.2, semaforo: 'debajo' },
    ],
  }),
  promo({ promo_id: 'k-2', code: '09066', nombre: 'LECHE GRATIS', paquetes: 4, dinero: null, objetivo: null, avance: null, semaforo: null, proveedor: 'PROVEEDOR DOS' }),
  promo({ promo_id: 'k-3', code: '00041', nombre: 'SIN PROV', paquetes: 1, dinero: 5, objetivo: null, avance: null, semaforo: null, proveedor: null }),
  promo({ promo_id: 'k-4', code: '00249', nombre: 'VIGENTE SIN VENTA', paquetes: 0, dinero: 0, objetivo: 6, avance: 0, semaforo: 'debajo', ultima_venta: '2026-11-20', vendia_en: ['06'] }),
];

const d = {
  semana: { lunes: '2026-11-23', domingo: '2026-11-29', numero: 48, hasta: '2026-11-29', en_curso: false },
  filtro: { canal: null, sucursal: null, zona: null },
  sucursales_lista: [{ code: '01', nombre: 'Padre Hidalgo', zona: 'LA PIEDAD RD' }, { code: '06', nombre: 'Canindo', zona: 'ZAMORA' }],
  zonas_lista: [],
  totales: { paquetes: 15, objetivo: 26, dinero: 105, promos: 4, promos_sin_dato: 1, promos_con_venta: 3, avance: 0.58, semaforo: 'cumple' },
  sucursal_top: { warehouse_code: '01', nombre: 'Padre Hidalgo', zona: 'LA PIEDAD RD', paquetes: 8 },
  promos: PROMOS,
  codigos_barras: {},
  vendedores: [vendedor({}), vendedor({ clave: 'mostrador|01|piso:01:10003', canal: 'mostrador', nombre: 'Padre Hidalgo · piso', fuente: 'piso', paquetes: 4, promos: [] })],
  mostrador: null,
  dinero_contrastado: { mostrador: true, preventa: false, ruta: false, mayoreo: false },
  criterio: '',
  consultado_at: '2026-12-01T06:00:00Z',
} as unknown as VentaSemana;

const ACT: VendedorActividad[] = [
  { clave: 'preventa|06|06:1V001', canal: 'preventa', warehouse_code: '06', warehouse_name: 'Canindo', vendedor: '06:1V001', nombre: 'RUTA 1', detalle: 'Ruta 1V001', fuente: 'kepler', tickets: 12 },
  { clave: 'preventa|06|06:1V009', canal: 'preventa', warehouse_code: '06', warehouse_name: 'Canindo', vendedor: '06:1V009', nombre: 'RUTA 9', detalle: 'Ruta 1V009', fuente: 'kepler', tickets: 30 },
];

const entrada = (o: Partial<EntradaReporte> = {}): EntradaReporte => ({
  d, promos: PROMOS,
  noActivas: [
    { code: 'N1', nombre: 'MUERTA', ultima_venta: null, tipo_mecanica: 'combo' },
    { code: 'N2', nombre: 'RECIENTE', ultima_venta: '2026-10-15', tipo_mecanica: 'compra_y_regalo' },
    { code: 'N3', nombre: 'VIEJA', ultima_venta: '2025-12-01', tipo_mecanica: 'combo' },
  ],
  vendedores: unirVendedores(d.vendedores, ACT), actividad: true, hoy: '2026-12-01', ...o,
});

/** Una configuración con sólo estas secciones prendidas (en este orden), con sus columnas. */
const cfg = (secciones: Array<[string, string[], boolean?]>, o: Partial<ConfigReporte> = {}): ConfigReporte => {
  const base = plantilla('todo');
  const prendidas = secciones.map(([id, columnas, porSucursal]) => ({ id, incluir: true, columnas, ...(id === 'activas' ? { porSucursal: !!porSucursal } : {}) }));
  const resto = base.secciones.filter((s) => !secciones.some(([id]) => id === s.id)).map((s) => ({ ...s, incluir: false }));
  return { ...base, secciones: [...prendidas, ...resto] as ConfigReporte['secciones'], ...o };
};

describe('[MKT.59] el reporte armado por quien lo saca', () => {
  it('las plantillas: el ranking de siempre lleva Resumen y Activas; la del proveedor, sin vendedores', () => {
    expect(plantilla('ranking').secciones.filter((s) => s.incluir).map((s) => s.id)).toEqual(['resumen', 'activas']);
    expect(plantilla('proveedor').secciones.filter((s) => s.incluir).map((s) => s.id)).toEqual(['activas', 'vigentes']);
    expect(plantilla('todo').secciones.every((s) => s.incluir)).toBe(true);
    expect(plantilla('proveedor', 'PROVEEDOR UNO').proveedor).toBe('PROVEEDOR UNO');
  });

  it('⭐ las secciones salen en el ORDEN elegido y sólo las incluidas', () => {
    const r = armarReporte(entrada(), cfg([['vigentes', ['codigo']], ['activas', ['codigo']], ['resumen', ['paquetes']]]));
    expect(r.secciones.map((s) => s.id)).toEqual(['vigentes', 'activas', 'resumen']);
  });

  it('Activas por promoción para un proveedor: un renglón por promo y el total con su rótulo en la primera columna de texto', () => {
    const r = armarReporte(entrada(), cfg([['activas', ['lugar', 'codigo', 'promocion', 'paquetes', 'objetivo', 'avance', 'semaforo']]], { proveedor: 'PROVEEDOR UNO' }));
    const t = r.secciones[0].tablas[0];
    expect(t.head).toEqual(['#', 'Código', 'Promoción', 'Paquetes', 'Objetivo', 'Avance', 'Semáforo']);
    expect(t.body).toEqual([
      ['1', '62253', '3 PROD MARCA A', '10', '20', '50 %', '50 % o más'],
      ['', 'Total · 1 promoción', '', '10', '20', '50 %', ''],
    ]);
    expect(t.derecha).toEqual([0, 3, 4, 5]);
    expect(t.conTotal).toBe(true);
    expect(r.titulo).toBe('Promociones · PROVEEDOR UNO');
  });

  it('el lugar es el del ranking completo: filtrar por proveedor no renumera', () => {
    const r = armarReporte(entrada(), cfg([['activas', ['lugar', 'codigo']]], { proveedor: 'PROVEEDOR DOS' }));
    expect(r.secciones[0].tablas[0].body[0]).toEqual(['2', '09066']);
  });

  it('⭐ por sucursal: avance de CADA sucursal con su semáforo y su parte del total', () => {
    const r = armarReporte(entrada(), cfg([['activas', ['promocion', 'sucursal', 'paquetes', 'avance', 'semaforo', 'participacion'], true]], { proveedor: 'PROVEEDOR UNO' }));
    expect(r.secciones[0].tablas[0].body.slice(0, 2)).toEqual([
      ['3 PROD MARCA A', 'Padre Hidalgo', '8', '80 %', '50 % o más', '80 %'],
      ['3 PROD MARCA A', 'Canindo', '2', '20 %', 'debajo del 50 %', '20 %'],
    ]);
  });

  it('[negativa] «un renglón por sucursal» sin la columna Sucursal la agrega: no hay renglones que no digan de dónde son', () => {
    const r = armarReporte(entrada(), cfg([['activas', ['codigo', 'paquetes'], true]], { proveedor: 'PROVEEDOR UNO' }));
    expect(r.secciones[0].tablas[0].head).toEqual(['Código', 'Sucursal', 'Paquetes']);
    expect(r.secciones[0].tablas[0].body.slice(0, 2).map((f) => f[1])).toEqual(['Padre Hidalgo', 'Canindo']);
  });

  it('el orden de las columnas es el del catálogo, no el de los clics', () => {
    const r = armarReporte(entrada(), cfg([['activas', ['dinero', 'codigo']]], { proveedor: 'PROVEEDOR UNO' }));
    expect(r.secciones[0].tablas[0].head).toEqual(['Código', 'Dinero']);
  });

  it('[negativa] una columna que no aplica no sale: Sucursal sin «por sucursal», Lugar y Por canal con él', () => {
    const r1 = armarReporte(entrada(), cfg([['activas', ['promocion', 'sucursal', 'zona', 'participacion']]]));
    expect(r1.secciones[0].tablas[0].head).toEqual(['Promoción']);
    const r2 = armarReporte(entrada(), cfg([['activas', ['lugar', 'promocion', 'por_canal', 'sucursal'], true]]));
    expect(r2.secciones[0].tablas[0].head).toEqual(['Promoción', 'Sucursal']);
    expect(columnasDeSeccion('activas', false).some((c) => c.id === 'sucursal')).toBe(false);
  });

  it('[negativa] sin objetivo no se inventa avance ni semáforo; sin dinero, «sin dato» y el total dice «al menos»', () => {
    const r = armarReporte(entrada(), cfg([['activas', ['codigo', 'avance', 'semaforo', 'dinero']]]));
    const body = r.secciones[0].tablas[0].body;
    expect(body[1]).toEqual(['09066', '-', 'sin objetivo', 'sin dato']);
    expect(body[body.length - 1][3]).toContain('(al menos)');
  });

  it('«Por canal» dice dónde se movió y omite los canales en cero', () => {
    const r = armarReporte(entrada(), cfg([['activas', ['codigo', 'por_canal']]], { proveedor: 'PROVEEDOR UNO' }));
    expect(r.secciones[0].tablas[0].body[0][1]).toBe('Sucursales 7\nRuta vecinal 3');
  });

  it('«Sin proveedor» saca sólo las que no tienen; el selector los cuenta', () => {
    expect(proveedoresDe(PROMOS).map((p) => [p.value, p.promos])).toEqual([['PROVEEDOR DOS', 1], ['PROVEEDOR UNO', 2], [SIN_PROVEEDOR, 1]]);
    const r = armarReporte(entrada(), cfg([['activas', ['codigo']]], { proveedor: SIN_PROVEEDOR }));
    expect(r.secciones[0].tablas[0].body.map((f) => f[0])).toEqual(['00041', 'Total · 1 promoción']);
  });

  it('Vigentes: última venta, días sin venta y dónde vendía (por nombre de sucursal)', () => {
    const r = armarReporte(entrada(), cfg([['vigentes', ['codigo', 'ultima_venta', 'dias', 'vendia_en']]]));
    expect(r.secciones[0].tablas[0].body).toEqual([['00249', '20 nov', '11', 'Canindo']]);
  });

  it('No activas: por tramo (1-3 meses, 3-6, más de 6, nunca)', () => {
    const r = armarReporte(entrada(), cfg([['no_activas', ['codigo', 'ultima_venta', 'tramo']]]));
    expect(r.secciones[0].tablas[0].body.map((f) => [f[0], f[1]])).toEqual([['N2', '15 oct'], ['N3', '1 dic 2025'], ['N1', 'nunca']]);
  });

  it('[negativa] No activas sin complemento o con un proveedor: lo DICE, no pinta una tabla vacía ni un cero', () => {
    const sinDato = armarReporte(entrada({ noActivas: null }), cfg([['no_activas', ['codigo']]]));
    expect(sinDato.secciones[0]).toMatchObject({ tablas: [], renglones: 0 });
    expect(sinDato.secciones[0].aviso).toContain('No se pudo leer');
    const conProv = armarReporte(entrada(), cfg([['no_activas', ['codigo']]], { proveedor: 'PROVEEDOR UNO' }));
    expect(conProv.secciones[0].aviso).toContain('No aplica a un proveedor');
  });

  it('Vendedores con su % de tickets; el piso dicho como piso', () => {
    const r = armarReporte(entrada(), cfg([['vendedores', ['lugar', 'vendedor', 'paquetes', 'tickets_promo', 'tickets_total', 'pct']]]));
    expect(r.secciones[0].tablas[0].body[0]).toEqual(['1', 'RUTA 1', '6', '3', '12', '25 %']);
    expect(r.secciones[0].sub).toContain('«piso»');
  });

  it('[negativa] sin la actividad de todos, el total de tickets es «sin dato» y «Vendieron sin promociones» lo dice', () => {
    const e = entrada({ vendedores: unirVendedores(d.vendedores, null), actividad: false });
    const r = armarReporte(e, cfg([['vendedores', ['vendedor', 'tickets_total', 'pct']], ['sin_promos', ['vendedor']]]));
    expect(r.secciones[0].tablas[0].body[0]).toEqual(['RUTA 1', 'sin dato', 'sin dato']);
    expect(r.secciones[1]).toMatchObject({ tablas: [], renglones: 0 });
    expect(r.secciones[1].aviso).toContain('No se pudo leer');
  });

  it('Vendieron sin promociones: los de la actividad que no están en el ranking', () => {
    const r = armarReporte(entrada(), cfg([['sin_promos', ['vendedor', 'tickets']]]));
    expect(r.secciones[0].tablas[0].body).toEqual([['RUTA 9', '30']]);
  });

  it('el detalle de cada vendedor: una tabla por vendedor que cierra con su total', () => {
    const r = armarReporte(entrada(), cfg([['detalle_vendedores', ['promocion', 'paquetes', 'precio', 'total']]]));
    const t = r.secciones[0].tablas[0];
    expect(t.titulo).toBe('RUTA 1 · Ruta vecinal');
    expect(t.body).toEqual([['3 PROD MARCA A', '6', '$10.00', '$60.00'], ['Total', '6', '', '$60.00']]);
  });

  it('Resumen de toda la venta: las cifras del servidor, sin recalcular', () => {
    const r = armarReporte(entrada(), cfg([['resumen', ['paquetes', 'promos', 'mas_vendida', 'sucursal_top']]]));
    expect(r.secciones[0].tablas[0].body).toEqual([
      ['Paquetes', '15', 'de 26 de objetivo · 58 % (50 % o más)'],
      ['Promociones que vendieron', '3', 'de 4 vigentes'],
      ['La más vendida', '3 PROD MARCA A', '10 paquetes · código 62253'],
      ['Sucursal que más vendió', 'Padre Hidalgo', 'LA PIEDAD RD · 8 paquetes'],
    ]);
  });

  it('[negativa] Resumen de un proveedor: suma SUS promociones y la sucursal #1 (que es de toda la venta) dice «no aplica»', () => {
    const r = armarReporte(entrada(), cfg([['resumen', ['paquetes', 'sucursal_top']]], { proveedor: 'PROVEEDOR UNO' }));
    expect(r.secciones[0].tablas[0].body[0].slice(0, 2)).toEqual(['Paquetes', '10']);
    expect(r.secciones[0].tablas[0].body[1][1]).toBe('no aplica');
  });

  it('⭐ un reporte para un proveedor que lleva vendedores lo avisa (son datos del personal)', () => {
    expect(armarReporte(entrada(), cfg([['vendedores', ['vendedor']]], { proveedor: 'PROVEEDOR UNO' })).avisoPersonal).toBe(true);
    expect(armarReporte(entrada(), cfg([['vendedores', ['vendedor']]])).avisoPersonal).toBe(false);
    expect(armarReporte(entrada(), cfg([['activas', ['codigo']]], { proveedor: 'PROVEEDOR UNO' })).avisoPersonal).toBe(false);
  });

  it('la hoja: automática gira con más de 7 columnas; elegida, se respeta', () => {
    const muchas = columnasDeSeccion('activas').map((c) => c.id);
    expect(armarReporte(entrada(), cfg([['activas', muchas]])).horizontal).toBe(true);
    expect(armarReporte(entrada(), cfg([['activas', muchas]], { orientacion: 'vertical' })).horizontal).toBe(false);
    expect(armarReporte(entrada(), cfg([['activas', ['codigo']]], { orientacion: 'horizontal' })).horizontal).toBe(true);
  });

  it('[negativa] sin secciones, o sin columnas, no hay nada que imprimir', () => {
    expect(armarReporte(entrada(), cfg([])).vacio).toBe(true);
    const r = armarReporte(entrada(), cfg([['activas', []]]));
    expect(r.vacio).toBe(true);
    expect(r.secciones[0].aviso).toBe('Sin columnas marcadas.');
  });

  it('título y nota propios', () => {
    const r = armarReporte(entrada(), cfg([['activas', ['codigo']]], { titulo: '  Junta del lunes  ', nota: ' Para Dirección ' }));
    expect([r.titulo, r.nota]).toEqual(['Junta del lunes', 'Para Dirección']);
  });

  it('[negativa] una configuración guardada rara se repara: nada que no exista en el catálogo, ninguna sección perdida', () => {
    expect(configValida(null)).toBeNull();
    expect(configValida('x')).toBeNull();
    const c = configValida({ titulo: 5, secciones: [{ id: 'activas', incluir: true, columnas: ['codigo', 'inventada', 3] }, { id: 'activas', incluir: false }, { id: 'nada' }], orientacion: 'diagonal' })!;
    expect(c.secciones.map((s) => s.id)).toEqual(['activas', 'resumen', 'vigentes', 'no_activas', 'vendedores', 'sin_promos', 'detalle_vendedores']);
    expect(c.secciones[0]).toMatchObject({ incluir: true, columnas: ['codigo'] });
    expect(c.secciones.slice(1).every((s) => !s.incluir)).toBe(true);
    expect(c).toMatchObject({ titulo: '', orientacion: 'auto', proveedor: TODOS_PROVEEDORES, notasMetodo: true });
  });

  it('[negativa] el catálogo trae TODAS las secciones (si faltara una, saldría otra en su lugar)', () => {
    for (const s of plantilla('todo').secciones) expect(seccionDef(s.id).id).toBe(s.id);
  });

  it('las columnas «de siempre» existen todas en su sección', () => {
    for (const s of plantilla('todo').secciones) {
      const ids = columnasDeSeccion(s.id, false).concat(columnasDeSeccion(s.id, true)).map((c) => c.id);
      expect(columnasPorDefecto(s.id).every((id) => ids.includes(id))).toBe(true);
    }
  });
});
