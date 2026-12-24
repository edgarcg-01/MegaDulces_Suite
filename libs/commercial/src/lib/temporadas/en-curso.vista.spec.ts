// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga: compuerta spec-vivo).
import type { ProductoEnCurso } from './en-curso';
import type { CabeceraEnCurso, ResultadoEnCurso } from './en-curso.repo';
import { grupoEnCurso, llaveEnCurso, porNombrar, vistaEnCurso, type ExtrasDeLaVista } from './en-curso.vista';
import type { LuzProducto, TotalesTemporada } from './luces';
import { llaveImpuestos } from './temporadas.service';

/**
 * `[PQ.97]` C2 — De lo que calcula «En curso» a lo que contesta la API. Renglones escritos a mano; los esperados se
 * copian de la entrada (la vista no calcula: traduce), salvo el orden y los nombres, que se dicen en cada caso.
 */
const TENANT = '00000000-0000-0000-0000-0000000000aa';

const cab = (over: Partial<CabeceraEnCurso> = {}): CabeceraEnCurso => ({
  season_date_id: 'sd-nav-26', season_id: 's-nav', temporada: 'Navidad', year: 2026, hoy: '2026-12-23',
  este: { sale_from: '2026-10-20', sale_to: '2026-12-24', cutoff: null, clearance_from: '2026-12-26', colaHasta: '2027-02-23' },
  anterior: { sale_from: '2025-10-20', sale_to: '2025-12-24', colaHasta: '2026-02-23' },
  ...over,
});

const luz = (sku: string, over: Partial<LuzProducto> = {}): LuzProducto => ({
  sku, grupo: 'confirmado', medido: true, motivo: null, existencia: 30, enCamino: 4, ventaU14: 20,
  demandaResto: 10, demandaCola: 5, precio: 12.5, costo: 8, costoDeLoQueViene: false,
  falta: 0, sobra: 24, remate: 19, movible: 6, faltaDinero: 0, sobraDinero: 192, remateDinero: 152, movibleDinero: 48,
  existenciaDinero: 240,
  sucursales: [{ almacen: '02', tipo: 'tienda', existencia: 30, enCamino: 4, demandaResto: 10, falta: 0, sobra: 24, remate: 19, envia: 6, recibe: 0, delCedis: 3, faltaDinero: 0, sobraDinero: 192, remateDinero: 152, enviaDinero: 48 }],
  ...over,
});

const prod = (l: LuzProducto, over: Partial<ProductoEnCurso> = {}): ProductoEnCurso => ({ luz: l, seCuentaEn: null, unidadMezclada: false, unidad: 'pieza', ...over });

const TOT: TotalesTemporada = {
  confirmados: 2, noMedidos: 1, faltaDinero: 300, faltaDineroDesdeUnaPieza: 280, sobraDinero: 192, remateDinero: 152,
  movibleDinero: 48, sinCosto: 0, porDecidir: 3, porDecidirExistenciaDinero: 75, porDecidirSinValor: 2,
};

const listo = (productos: ProductoEnCurso[]): ResultadoEnCurso => ({
  estado: 'listo', cabecera: cab(), quienDetiene: '02', ms: { cabecera: 1 },
  enCurso: {
    corte: '2026-12-21', conAnterior: true, factores: { resto: 0.3, cola: 0.25 }, mismas: ['01', '02'],
    ventanas: {
      u14: { desde: '2026-12-08', hasta: '2026-12-21' }, u14Anterior: { desde: '2025-12-08', hasta: '2025-12-21' },
      restoAnterior: { desde: '2025-12-22', hasta: '2025-12-24' }, colaAnterior: { desde: '2025-12-25', hasta: '2026-02-23' },
      temporada: { desde: '2026-10-20', hasta: '2026-12-21' }, temporadaAnterior: { desde: '2025-10-20', hasta: '2025-12-21' },
    },
    productos, totales: TOT,
  },
});

const X: ExtrasDeLaVista = {
  nombres: new Map([['B200', 'Bastón de caramelo 12 pz'], ['A100', 'Bota navideña']]),
  temporadas: new Map([['sd-sv-27', { temporada: 'San Valentín', year: 2027 }]]),
  calculadoAt: '2026-12-23T18:00:00.000Z', calculoMs: 8433,
};

describe('vistaEnCurso · listo', () => {
  const r = listo([
    prod(luz('B200')),
    prod(luz('A100', { grupo: 'por_decidir', medido: false, motivo: 'sin_factor', demandaResto: null, falta: null, faltaDinero: null, costo: null }),
      { seCuentaEn: 'sd-sv-27', unidadMezclada: true, unidad: null }),
    prod(luz('Z999')),
  ]);
  const v = vistaEnCurso(r as Exclude<ResultadoEnCurso, { estado: 'no_encontrada' }>, X);

  it('la cabecera: fechas, cola, corte y quién lo fija, factores, ventanas y edad del cálculo', () => {
    expect(v).toMatchObject({
      season_date_id: 'sd-nav-26', temporada: 'Navidad', year: 2026, hoy: '2026-12-23', estado: 'listo',
      sale_from: '2026-10-20', sale_to: '2026-12-24', clearance_from: '2026-12-26', cola_hasta: '2027-02-23',
      corte: '2026-12-21', corte_lo_fija: '02', con_anterior: true, factores: { resto: 0.3, cola: 0.25 },
      mismas_sucursales: ['01', '02'], calculado_at: '2026-12-23T18:00:00.000Z', calculo_ms: 8433,
    });
    expect(v.ventanas).toEqual({
      u14: { desde: '2026-12-08', hasta: '2026-12-21' }, u14_anterior: { desde: '2025-12-08', hasta: '2025-12-21' },
      resto_anterior: { desde: '2025-12-22', hasta: '2025-12-24' }, cola_anterior: { desde: '2025-12-25', hasta: '2026-02-23' },
    });
  });

  it('los totales, campo por campo', () => {
    expect(v.totales).toEqual({
      confirmados: 2, no_medidos: 1, falta_dinero: 300, falta_dinero_desde_una_pieza: 280, sobra_dinero: 192,
      remate_dinero: 152, movible_dinero: 48, sin_costo: 0, por_decidir: 3, por_decidir_existencia_dinero: 75,
      por_decidir_sin_valor: 2,
    });
  });

  it('sin nada medido, los totales y el reparto por sucursal llegan null, no cero', () => {
    const nulos: TotalesTemporada = {
      confirmados: 1, noMedidos: 1, faltaDinero: null, faltaDineroDesdeUnaPieza: null, sobraDinero: null, remateDinero: null,
      movibleDinero: null, sinCosto: 0, porDecidir: 1, porDecidirExistenciaDinero: null, porDecidirSinValor: 1,
    };
    const base = listo([prod(luz('S1', {
      medido: false, motivo: 'sin_existencia', existencia: null, existenciaDinero: null, demandaResto: null, falta: null, sobra: null,
      sucursales: [{ almacen: '01', tipo: 'tienda', existencia: null, enCamino: 0, demandaResto: null, falta: null, sobra: null, remate: null, envia: null, recibe: null, delCedis: null, faltaDinero: null, sobraDinero: null, remateDinero: null, enviaDinero: null }],
    }))]) as Extract<ResultadoEnCurso, { estado: 'listo' }>;
    const w = vistaEnCurso({ ...base, enCurso: { ...base.enCurso, totales: nulos } }, X);
    expect(w.totales).toMatchObject({ falta_dinero: null, sobra_dinero: null, remate_dinero: null, movible_dinero: null, por_decidir_existencia_dinero: null, por_decidir_sin_valor: 1 });
    expect(w.productos[0]).toMatchObject({ existencia: null, existencia_dinero: null, motivo: 'sin_existencia' });
    expect(w.productos[0].sucursales[0]).toEqual({ almacen: '01', tipo: 'tienda', existencia: null, en_camino: 0, demanda_resto: null, falta: null, sobra: null, remate: null, envia: null, recibe: null, del_cedis: null, falta_dinero: null, sobra_dinero: null, remate_dinero: null, envia_dinero: null });
  });

  it('cada producto con su nombre del catálogo, ordenados por clave; el que no está en el catálogo, sin nombre', () => {
    expect(v.productos.map((p) => [p.sku, p.nombre])).toEqual([['A100', 'Bota navideña'], ['B200', 'Bastón de caramelo 12 pz'], ['Z999', '']]);
  });

  it('un producto medido conserva cada cifra y su reparto por sucursal', () => {
    expect(v.productos.find((p) => p.sku === 'B200')).toEqual({
      sku: 'B200', nombre: 'Bastón de caramelo 12 pz', grupo: 'confirmado', medido: true, motivo: null,
      existencia: 30, en_camino: 4, venta_u14: 20, demanda_resto: 10, demanda_cola: 5, precio: 12.5, costo: 8,
      costo_de_lo_que_viene: false, falta: 0, sobra: 24, remate: 19, movible: 6,
      falta_dinero: 0, sobra_dinero: 192, remate_dinero: 152, movible_dinero: 48, existencia_dinero: 240,
      se_cuenta_en: null, unidad_mezclada: false, unidad: 'pieza',
      sucursales: [{ almacen: '02', tipo: 'tienda', existencia: 30, en_camino: 4, demanda_resto: 10, falta: 0, sobra: 24, remate: 19, envia: 6, recibe: 0, del_cedis: 3, falta_dinero: 0, sobra_dinero: 192, remate_dinero: 152, envia_dinero: 48 }],
    });
  });

  it('lo no medido llega null, no cero; «se cuenta en» trae el nombre de la otra temporada; la unidad mezclada se dice', () => {
    const a = v.productos.find((p) => p.sku === 'A100');
    expect(a).toMatchObject({ grupo: 'por_decidir', medido: false, motivo: 'sin_factor', demanda_resto: null, falta: null, falta_dinero: null, costo: null, unidad_mezclada: true, unidad: null });
    expect(a?.se_cuenta_en).toEqual({ season_date_id: 'sd-sv-27', temporada: 'San Valentín', year: 2027 });
  });

  it('si la otra temporada no se encontró, se dice igual que se cuenta allá (sin nombre ni año inventados)', () => {
    const w = vistaEnCurso(listo([prod(luz('C1'), { seCuentaEn: 'sd-borrada' })]) as Exclude<ResultadoEnCurso, { estado: 'no_encontrada' }>, X);
    expect(w.productos[0].se_cuenta_en).toEqual({ season_date_id: 'sd-borrada', temporada: '', year: null });
  });

  it('porNombrar pide cada clave y cada otra temporada una vez', () => {
    expect(porNombrar(r)).toEqual({ skus: ['B200', 'A100', 'Z999'], temporadas: ['sd-sv-27'] });
    expect(porNombrar({ estado: 'no_encontrada' })).toEqual({ skus: [], temporadas: [] });
  });
});

describe('vistaEnCurso · sin luces', () => {
  it('sin corte: sin corte, sin factores, sin totales, sin productos', () => {
    const v = vistaEnCurso({ estado: 'sin_corte', cabecera: cab() }, X);
    expect(v).toMatchObject({ estado: 'sin_corte', corte: null, corte_lo_fija: null, ventanas: null, totales: null, productos: [], mismas_sucursales: [] });
    expect(v.factores).toEqual({ resto: null, cola: null });
  });

  it('terminada: dice el corte con que terminó', () => {
    const v = vistaEnCurso({ estado: 'terminada', cabecera: cab(), corte: '2027-02-24' }, X);
    expect(v).toMatchObject({ estado: 'terminada', corte: '2027-02-24', totales: null, productos: [] });
  });

  it('una temporada nueva (sin año anterior) lo dice', () => {
    const v = vistaEnCurso({ estado: 'sin_corte', cabecera: cab({ anterior: null }) }, X);
    expect(v.con_anterior).toBe(false);
  });
});

describe('llaveEnCurso (D10: lo guardado no sobrevive a un cambio de fechas, de día o de decisiones)', () => {
  const base = llaveEnCurso(TENANT, cab(), 'h1');

  it('lo mismo da la misma llave', () => {
    expect(llaveEnCurso(TENANT, cab(), 'h1')).toBe(base);
  });

  it('cambia con la empresa, el día, cada fecha de este año y del anterior, y la huella', () => {
    const variantes = [
      llaveEnCurso('00000000-0000-0000-0000-0000000000bb', cab(), 'h1'),
      llaveEnCurso(TENANT, cab({ hoy: '2026-12-24' }), 'h1'),
      llaveEnCurso(TENANT, cab({ este: { ...cab().este, sale_from: '2026-10-21' } }), 'h1'),
      llaveEnCurso(TENANT, cab({ este: { ...cab().este, sale_to: '2026-12-25' } }), 'h1'),
      llaveEnCurso(TENANT, cab({ este: { ...cab().este, clearance_from: '2026-12-27' } }), 'h1'),
      llaveEnCurso(TENANT, cab({ este: { ...cab().este, colaHasta: '2027-02-02' } }), 'h1'),
      llaveEnCurso(TENANT, cab({ anterior: { sale_from: '2025-10-21', sale_to: '2025-12-24', colaHasta: '2026-02-23' } }), 'h1'),
      llaveEnCurso(TENANT, cab({ anterior: { sale_from: '2025-10-20', sale_to: '2025-12-24', colaHasta: '2026-02-02' } }), 'h1'),
      llaveEnCurso(TENANT, cab({ anterior: null }), 'h1'),
      llaveEnCurso(TENANT, cab(), 'h2'),
    ];
    for (const k of variantes) expect(k).not.toBe(base);
    expect(new Set(variantes).size).toBe(variantes.length);
  });

  it('empieza con el grupo de su temporada-año (para borrar lo viejo al guardar)', () => {
    expect(base.startsWith(grupoEnCurso(TENANT, 'sd-nav-26'))).toBe(true);
    expect(base.startsWith(grupoEnCurso(TENANT, 'sd-sv-27'))).toBe(false);
  });
});

describe('llaveImpuestos (los impuestos de Wincaja se guardan aparte, 6 h)', () => {
  const r = [{ desde: '2025-10-20', hasta: '2026-02-23' }];
  it('el mismo conjunto de productos en otro orden es la misma llave', () => {
    expect(llaveImpuestos(TENANT, ['B', 'A', 'C'], r)).toBe(llaveImpuestos(TENANT, ['C', 'B', 'A'], r));
  });
  it('otra empresa, otras fechas u otro producto dan otra llave', () => {
    const k = llaveImpuestos(TENANT, ['A', 'B'], r);
    expect(llaveImpuestos('00000000-0000-0000-0000-0000000000bb', ['A', 'B'], r)).not.toBe(k);
    expect(llaveImpuestos(TENANT, ['A', 'B'], [{ desde: '2025-10-20', hasta: '2026-02-02' }])).not.toBe(k);
    expect(llaveImpuestos(TENANT, ['A', 'B', 'D'], r)).not.toBe(k);
  });
});
