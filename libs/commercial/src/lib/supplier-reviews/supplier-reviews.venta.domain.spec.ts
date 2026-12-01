// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga: compuerta spec-vivo).
import { PISO_RUTAS } from '@megadulces/contracts';
import { RevisionError } from './supplier-reviews.domain';
import {
  armarVenta, fechaCorta, NOTA_CANALES, NOTA_CLIENTES, NOTA_VENTA, ventanaDeVenta,
  type RenglonDeVenta, type TotalDeCategoria,
} from './supplier-reviews.venta.domain';

/** `[PQ.3.30]` Revisión · lado venta · C1: la ventana (DC52) y la venta armada por categoría y por piso (DC50, DC51). */

const motivo = (fn: () => unknown): string => {
  try { fn(); return 'ok'; } catch (e) { return e instanceof RevisionError ? e.message : `otro error: ${(e as Error).message}`; }
};

describe('ventanaDeVenta — el trimestre cerrado si Kepler lo cubre entero; si no, el en curso a la fecha (DC52)', () => {
  it('hoy: la última sucursal entró el 30-sep → jul–sep NO está completo → oct–dic a la fecha, hasta AYER', () => {
    const v = ventanaDeVenta('2026-11-30', '2026-09-30');
    expect(v).toEqual({
      tipo: 'en_curso', desde: '2026-10-01', hasta: '2026-11-29', etiqueta: 'oct–dic 2026, a la fecha', kepler_desde: '2026-09-30',
      motivo: 'El trimestre jul–sep 2026 no está completo en Kepler: la última sucursal empezó a vender ahí el 30 sep 2026.',
    });
  });
  it('desde enero de 2027: oct–dic 2026 ya está entero en Kepler → el trimestre CERRADO, completo', () => {
    expect(ventanaDeVenta('2027-01-15', '2026-09-30')).toEqual({
      tipo: 'cerrado', desde: '2026-10-01', hasta: '2026-12-31', etiqueta: 'oct–dic 2026', kepler_desde: '2026-09-30', motivo: null,
    });
  });
  it('el corte justo el primer día del trimestre cerrado cuenta como cubierto (orilla)', () => {
    expect(ventanaDeVenta('2026-11-30', '2026-07-01')).toMatchObject({ tipo: 'cerrado', desde: '2026-07-01', hasta: '2026-09-30' });
    expect(ventanaDeVenta('2026-11-30', '2026-07-02')).toMatchObject({ tipo: 'en_curso' });
  });
  it('todas las sucursales en Kepler desde siempre (null) → el cerrado', () => {
    expect(ventanaDeVenta('2026-02-10', null)).toMatchObject({ tipo: 'cerrado', desde: '2025-10-01', hasta: '2025-12-31', etiqueta: 'oct–dic 2025', kepler_desde: null });
  });
  it('una sucursal que entra a Kepler DENTRO del trimestre en curso: la ventana empieza ese día y lo dice', () => {
    expect(ventanaDeVenta('2026-11-30', '2026-10-15')).toMatchObject({
      tipo: 'en_curso', desde: '2026-10-15', hasta: '2026-11-29', etiqueta: 'oct–dic 2026, desde el 15 oct 2026',
    });
  });
  it('el primer día del trimestre, con el cerrado incompleto: no hay un día completo → sin ventana, con su porqué', () => {
    const v = ventanaDeVenta('2026-10-01', '2026-09-30');
    expect('sin' in v && v.sin).toMatch(/jul–sep 2026 no está completo.*oct–dic 2026 todavía no hay un día completo/);
    // Al día siguiente ya hay uno.
    expect(ventanaDeVenta('2026-10-02', '2026-09-30')).toMatchObject({ tipo: 'en_curso', desde: '2026-10-01', hasta: '2026-10-01' });
  });
  it('el cambio de año: hoy 1-ene, cerrado oct–dic del año anterior', () => {
    expect(ventanaDeVenta('2027-01-01', '2026-09-30')).toMatchObject({ tipo: 'cerrado', desde: '2026-10-01', hasta: '2026-12-31' });
  });
  it('fechas mal formadas: error del dominio, no un periodo inventado', () => {
    expect(motivo(() => ventanaDeVenta('30/11/2026', null))).toMatch(/AAAA-MM-DD/);
    expect(motivo(() => ventanaDeVenta('2026-11-30', '-infinity'))).toMatch(/cambio a Kepler/);
  });
  it('fechaCorta: «30 sep 2026», sin cero a la izquierda', () => {
    expect(fechaCorta('2026-09-30')).toBe('30 sep 2026');
    expect(fechaCorta('2026-01-05')).toBe('5 ene 2026');
  });
});

const ren = (p: Partial<RenglonDeVenta> & Pick<RenglonDeVenta, 'venta'>): RenglonDeVenta => ({
  tipo_code: 'D', tipo: 'DULCES', grupo_code: 'G1', grupo: 'GOMITAS', almacen: '01', almacen_nombre: 'Padre Hidalgo', es_ruta: false,
  costeada: p.venta, cogs: p.venta * 0.8, ud12: 0, al: '2026-11-28', ...p,
});
const TOT: TotalDeCategoria[] = [
  { tipo_code: 'D', grupo_code: 'G1', venta: 1000 },
  { tipo_code: 'D', grupo_code: 'G2', venta: 400 },
  { tipo_code: 'B', grupo_code: 'G1', venta: 50 },
];

describe('armarVenta — total, margen, categorías con share y pisos (DC50, DC51)', () => {
  const rs: RenglonDeVenta[] = [
    ren({ venta: 300, ud12: 25 }),
    ren({ venta: 100, almacen: '08', almacen_nombre: 'Morelia Abastos', al: '2026-11-29' }),
    ren({ venta: 80, grupo_code: 'G2', grupo: 'MAZAPAN', cogs: 40 }),
    ren({ venta: 50, almacen: 'RUTA-21', almacen_nombre: 'Ruta 21', es_ruta: true }),
    ren({ venta: 20, almacen: 'RUTA-22', almacen_nombre: 'Ruta 22', es_ruta: true }),
    // El mismo GRUPO bajo otro TIPO es otra categoría (no son jerarquía).
    ren({ venta: 10, tipo_code: 'B', tipo: 'BOTANAS' }),
    // Sin taxonomía: su propia categoría, sin share.
    ren({ venta: 5, tipo_code: null, tipo: null, grupo_code: null, grupo: null }),
    // Sólo U-D-12 en ese almacén: suma a lo que quedó fuera, no aparece como piso.
    ren({ venta: 0, costeada: 0, cogs: null, ud12: 7, almacen: '03', almacen_nombre: '8 Esquinas', al: null }),
  ];
  const v = armarVenta(rs, TOT);

  it('el total y lo que quedó fuera (U-D-12) se dicen aparte', () => {
    expect(v.venta).toBe(565);
    expect(v.fuera_ud12).toBe(32);
    expect(v.al).toBe('2026-11-29');
  });
  it('el margen: venta costeada menos su costo', () => {
    const cogs = 300 * 0.8 + 100 * 0.8 + 40 + 50 * 0.8 + 20 * 0.8 + 10 * 0.8 + 5 * 0.8;
    expect(v.margen).toBe(Math.round(100 * (565 - cogs)) / 100);
    expect(v.margen_pct).toBe(Math.round((1000 * (565 - cogs)) / 565) / 10);
    expect(v.costeada_pct).toBe(100);
  });
  it('las categorías suman la venta de la línea y van de mayor a menor', () => {
    expect(v.categorias.reduce((a, c) => a + c.venta, 0)).toBe(v.venta);
    expect(v.categorias.map((c) => [c.tipo, c.grupo, c.venta])).toEqual([
      ['DULCES', 'GOMITAS', 470], ['DULCES', 'MAZAPAN', 80], ['BOTANAS', 'GOMITAS', 10], [null, null, 5],
    ]);
  });
  it('el share es contra TODA la categoría (su par tipo › grupo); sin taxonomía, sin share', () => {
    expect(v.categorias[0]).toMatchObject({ share_pct: 47, venta_categoria: 1000, margen_pct: 20 });
    expect(v.categorias[1]).toMatchObject({ share_pct: 20, venta_categoria: 400, margen_pct: 50 });
    expect(v.categorias[2]).toMatchObject({ share_pct: 20, venta_categoria: 50 });
    expect(v.categorias[3]).toMatchObject({ share_pct: null, venta_categoria: null });
  });
  it('los pisos: cada sucursal, y las rutas juntas con cuántas son; suman la venta', () => {
    expect(v.pisos).toEqual([
      { codigo: '01', nombre: 'Padre Hidalgo', rutas: null, venta: 395, pct: 69.9 },
      { codigo: '08', nombre: 'Morelia Abastos', rutas: null, venta: 100, pct: 17.7 },
      { codigo: PISO_RUTAS, nombre: 'Rutas de reparto', rutas: 2, venta: 70, pct: 12.4 },
    ]);
    expect(v.pisos.reduce((a, p) => a + p.venta, 0)).toBe(v.venta);
  });
  it('un share que pasaría de 100 % (la categoría vende menos que la línea en ella) sale null, nunca recortado', () => {
    const x = armarVenta([ren({ venta: 60, tipo_code: 'B', tipo: 'BOTANAS' })], TOT);
    expect(x.categorias[0]).toMatchObject({ share_pct: null, venta_categoria: 50 });
    // Una categoría que no vino en los totales tampoco inventa share.
    expect(armarVenta([ren({ venta: 5, grupo_code: 'G9' })], TOT).categorias[0]).toMatchObject({ share_pct: null, venta_categoria: null });
  });
  it('sin costo en ningún renglón: margen null (no cero), y la venta se publica igual', () => {
    const x = armarVenta([ren({ venta: 100, costeada: 0, cogs: null })], TOT);
    expect(x).toMatchObject({ venta: 100, margen: null, margen_pct: null, costeada_pct: 0 });
    expect(x.categorias[0].margen_pct).toBeNull();
  });
  it('costo parcial: el margen es sobre lo costeado, y la cobertura lo dice', () => {
    const x = armarVenta([ren({ venta: 100, costeada: 50, cogs: 40 })], TOT);
    expect(x).toMatchObject({ margen: 10, margen_pct: 20, costeada_pct: 50 });
  });
  it('sin venta: ceros medidos, sin categorías ni pisos, y sin fecha', () => {
    expect(armarVenta([], TOT)).toEqual({ al: null, venta: 0, margen: null, margen_pct: null, costeada_pct: null, fuera_ud12: 0, categorias: [], pisos: [] });
  });
});

describe('las notas', () => {
  it('dicen la base, el U-D-12 fuera y por qué canal y clientes esperan (DC51)', () => {
    expect(NOTA_VENTA).toMatch(/sin impuestos/);
    expect(NOTA_VENTA).toMatch(/U-D-12/);
    expect(NOTA_CANALES).toMatch(/PQ\.3\.31/);
    expect(NOTA_CLIENTES).toMatch(/PQ\.3\.31/);
  });
});
