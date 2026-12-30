import type { Knex } from 'knex';

import { leerDeposito, type ContextoDeLectura } from '../depositos-por-identificar/identificacion';
import { armarEfectivoTienda } from './efectivo-tienda.armador';
import { leerLlave, llaveDelRenglon, referenciaDeTienda } from './efectivo-tienda.llave';
import { leerHechosEfectivoTienda, type HechosEfectivoTienda, type RenglonEfectivo } from './efectivo-tienda.query';

/**
 * `[CB.132.5]` En la ventanilla de BBVA el número de la tienda llega pegado al folio del banco: 7 dígitos del folio y 8 del
 * depositante. Los renglones se arman con ese ancho fijo, medido por `[CSU.51]`; el folio y las claves son inventados.
 */
const TIENDAS = ['01', '02', '03', '04', '05', '06', '07', '08'];
const SUC = new Set(TIENDAS);
const ventanilla = (numero: string): string => `DEPOSITO EN EFECTIVO/0021314${numero.padStart(8, '0')}`;
const renglon = (p: Partial<RenglonEfectivo>): RenglonEfectivo => ({
  id: 'l1', movimiento: null, banco: 'BBVA', cuenta: '4176', fecha: '2026-12-30', importe: 10_000, concepto: ventanilla('0412296'), referencia: '', ...p,
});
const hechos = (p: Partial<HechosEfectivoTienda>): HechosEfectivoTienda => ({
  desde: '2026-12-01', hasta: '2026-12-31', descargaHasta: '2026-12-30', sucursales: SUC, renglones: [renglon({})],
  clavesDeCliente: new Set(), arqueo: new Map(), cobros: [], ...p,
});

describe('[CB.132.5] la referencia de la tienda en la ventanilla de BBVA', () => {
  it('el defecto: leída de corrido, la llave no se ve', () => {
    expect(leerLlave([ventanilla('0412296')], '2026-12-30', SUC)).toBeNull();
  });

  it('«Efectivo de tienda» la ve, y cuadra el día contra su arqueo', () => {
    const d = armarEfectivoTienda(hechos({ arqueo: new Map([['04|2026-12-29', 10_000]]) }));
    expect(d.depositos[0].llave).toEqual({ sucursal: '04', dia_venta: '2026-12-29', texto: '0412296' });
    expect(d.dias).toEqual([{ sucursal: '04', dia_venta: '2026-12-29', depositado: 10_000, depositos: 1, efectivo_arqueo: 10_000, diferencia: 0 }]);
    expect(d.resumen.con_llave).toBe(1);
  });

  it('⛔ si también es la clave de un cliente, no se elige; si las claves no se leyeron, tampoco', () => {
    expect(armarEfectivoTienda(hechos({ clavesDeCliente: new Set(['412296']) })).depositos[0].llave).toBeNull();
    expect(armarEfectivoTienda(hechos({ clavesDeCliente: undefined })).depositos[0].llave).toBeNull();
  });

  it.each([
    ['un dígito mal tecleado', ventanilla('0412295'), '2026-12-30'],
    ['fuera de la ventana de 7 días', ventanilla('0412296'), '2027-01-06'],
    ['una sucursal que no existe', ventanilla(referenciaDeTienda('09', '2026-12-29')), '2026-12-30'],
    ['ocho dígitos sin el cero de relleno', ventanilla('10412296'), '2026-12-30'],
    ['la clave de un cliente', ventanilla('C2024'), '2026-12-30'],
    ['sólo el folio del banco', 'DEPOSITO EN EFECTIVO/0021314', '2026-12-30'],
  ])('no es llave: %s', (_, concepto, fecha) => {
    expect(llaveDelRenglon({ concepto, fecha }, SUC, () => false)).toBeNull();
  });

  it('las dos pantallas dicen la misma tienda y el mismo día, en las ocho tiendas y 14 días que cruzan el año', () => {
    const ctx: ContextoDeLectura = {
      terminales: new Map(), sucursales: SUC, clientes: [], calendario: null, diasConDeposito: new Set(), colas: new Map(),
    };
    let vistos = 0;
    for (const s of TIENDAS) for (let i = 0; i < 14; i++) {
      const dia = new Date(Date.UTC(2026, 11, 25 + i)).toISOString().slice(0, 10);
      const fecha = new Date(Date.UTC(2026, 11, 26 + i)).toISOString().slice(0, 10);
      const concepto = ventanilla(referenciaDeTienda(s, dia));
      const efectivo = armarEfectivoTienda(hechos({ renglones: [renglon({ concepto, fecha })] })).depositos[0].llave;
      const bandeja = leerDeposito({ line_key: 'k', cuenta: '4176', fecha, importe: 10_000, concepto }, ctx).destino;
      expect(efectivo).toMatchObject({ sucursal: s, dia_venta: dia });
      expect(bandeja).toMatchObject({ tipo: 'tienda', partes: [{ sucursal: s, dia_venta: dia }] });
      vistos++;
    }
    expect(vistos).toBe(112);
  });
});

describe('[CB.132.5] la lectura de la base', () => {
  /** Una base de mentira que contesta por la tabla que se le pide y anota qué se le pidió. */
  const base = (renglones: RenglonEfectivo[], clientes: string[]) => {
    const pedidas: unknown[][] = [];
    const raw = async (sql: string, args: unknown[]) => {
      if (/kepler_ods\.kdud/.test(sql)) { pedidas.push(args); return { rows: clientes.map((codigo) => ({ sucursal: '01', codigo, rfc: null, nombre: null })) }; }
      if (/max\(l\.movement_date\)/.test(sql)) return { rows: [{ hasta: '2026-12-30' }] };
      if (/bank_statement_lines/.test(sql)) return { rows: renglones };
      if (/SELECT DISTINCT btrim\(sucursal\)/.test(sql)) return { rows: TIENDAS.map((s) => ({ s })) };
      if (/AS efectivo/.test(sql)) return { rows: [{ sucursal: '04', dia: '2026-12-29', efectivo: 10_000 }] };
      return { rows: [] };
    };
    return { db: { raw } as unknown as Knex, pedidas };
  };
  const RANGO = { desde: '2026-12-01', hasta: '2026-12-31' };

  it('busca sólo la clave de las llaves pegadas que valen, y lee su arqueo', async () => {
    const { db, pedidas } = base([renglon({}), renglon({ id: 'l2', concepto: ventanilla('C2024') })], []);
    const h = await leerHechosEfectivoTienda(db, 't', RANGO);
    expect(pedidas).toHaveLength(1);
    expect(pedidas[0][0]).toEqual(['412296']);
    expect(h.arqueo.get('04|2026-12-29')).toBe(10_000);
    expect(armarEfectivoTienda(h).resumen).toMatchObject({ con_llave: 1, dias_que_no_cuadran: 0 });
  });

  it('si la clave es de un cliente, no la elige ni lee su arqueo', async () => {
    const h = await leerHechosEfectivoTienda(base([renglon({})], ['412296']).db, 't', RANGO);
    expect(h.arqueo.size).toBe(0);
    expect(armarEfectivoTienda(h).resumen.con_llave).toBe(0);
  });

  it('sin llaves pegadas no pregunta por clientes', async () => {
    const { db, pedidas } = base([renglon({ concepto: 'DEPOSITO EFECTIVO PRACTIC/******4176 0412296 6522 FOLIO:7986' })], []);
    expect(armarEfectivoTienda(await leerHechosEfectivoTienda(db, 't', RANGO)).resumen.con_llave).toBe(1);
    expect(pedidas).toHaveLength(0);
  });
});
