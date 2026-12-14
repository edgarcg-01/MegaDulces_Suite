import { armarRepPorReclamar, type FilaSinRep } from './rep-por-reclamar';

/** `[PGP.259]` El armado de la lista de REP por reclamar. Las filas imitan las de `SQL_REP_POR_RECLAMAR`. */
const f = (o: Partial<FilaSinRep>): FilaSinRep => ({
  uuid: 'U-1', fecha: '2026-06-01', serie_folio: 'A-1', moneda: 'MXN', total: 116, iva: 16, ieps: 0,
  emisor_rfc: 'AAA010101AAA', emisor_nombre: 'PROVEEDOR A', estado: 'pagada', documentos: '00-1-0000001', ultimo_rep: null, estatus_sat: 'vigente', ...o,
});
const CTX = { desde: '2026-01-01', hoy: '2026-12-14', fuentes: { replica_contpaqi_hasta: '2026-12-14', descarga_sat_hasta: '2026-12-14' } };

describe('armarRepPorReclamar', () => {
  it('una abierta todavía no se debe: se cuenta y no se lista', () => {
    const r = armarRepPorReclamar([f({ estado: 'abierta' }), f({ uuid: 'U-2' })], CTX);
    expect(r.abiertas).toBe(1);
    expect(r.proveedores.flatMap((p) => p.facturas.map((x) => x.uuid))).toEqual(['U-2']);
    expect(r.sin_ligar).toEqual([]);
  });

  it('una sin ligar viaja aparte y nunca se suma a lo pagado', () => {
    const r = armarRepPorReclamar([f({ uuid: 'U-1', estado: 'sin_ligar', documentos: null }), f({ uuid: 'U-2' })], CTX);
    expect(r.proveedores).toHaveLength(1);
    expect(r.proveedores[0].facturas.map((x) => x.uuid)).toEqual(['U-2']);
    expect(r.proveedores[0].total).toBe(116);
    expect(r.sin_ligar[0].facturas[0]).toMatchObject({ uuid: 'U-1', estado: 'sin_ligar', documentos: null });
  });

  it('agrupa por proveedor, la factura más vieja primero, con sus días hasta hoy', () => {
    const r = armarRepPorReclamar([
      f({ uuid: 'U-3', fecha: '2026-12-04' }), f({ uuid: 'U-1', fecha: '2026-06-30' }), f({ uuid: 'U-2', fecha: '2026-09-15' }),
    ], CTX);
    const p = r.proveedores[0];
    expect(p.facturas.map((x) => [x.uuid, x.dias])).toEqual([['U-1', 167], ['U-2', 90], ['U-3', 10]]);
    expect(p.dias_mas_vieja).toBe(167);
    expect(p.total).toBe(348);
  });

  it('el proveedor con más impuestos en juego va primero, aunque tenga menos facturas', () => {
    const r = armarRepPorReclamar([
      f({ uuid: 'U-1', emisor_rfc: 'MUC010101AAA', iva: 1, ieps: 1 }), f({ uuid: 'U-2', emisor_rfc: 'MUC010101AAA', iva: 1, ieps: 1 }),
      f({ uuid: 'U-3', emisor_rfc: 'GRA010101AAA', iva: 0, ieps: 50 }),
    ], CTX);
    expect(r.proveedores.map((p) => p.emisor_rfc)).toEqual(['GRA010101AAA', 'MUC010101AAA']);
    expect(r.proveedores[1]).toMatchObject({ iva: 2, ieps: 2 });
  });

  it('una factura en otra moneda se lista pero no entra en la suma de pesos', () => {
    const r = armarRepPorReclamar([f({ uuid: 'U-1' }), f({ uuid: 'U-2', moneda: 'USD', total: 1000, iva: 160 })], CTX);
    const p = r.proveedores[0];
    expect(p.facturas).toHaveLength(2);
    expect(p).toMatchObject({ total: 116, iva: 16, fuera_de_suma: 1 });
    expect(p.facturas[1].moneda).toBe('USD');
  });

  it('sin desglose de impuestos: el total sí se suma, el IVA y el IEPS se declaran faltantes', () => {
    const r = armarRepPorReclamar([f({ uuid: 'U-1', iva: null, ieps: null }), f({ uuid: 'U-2' })], CTX);
    const p = r.proveedores[0];
    expect(p).toMatchObject({ total: 232, iva: 16, ieps: 0, sin_desglose: 1 });
    expect(p.facturas[0]).toMatchObject({ iva: null, ieps: null });
  });

  it('suma en centavos: 0.10 + 0.20 da 0.30 exacto', () => {
    const r = armarRepPorReclamar([f({ uuid: 'U-1', total: '0.10', iva: '0.10' }), f({ uuid: 'U-2', total: '0.20', iva: '0.20' })], CTX);
    expect(r.proveedores[0].total).toBe(0.3);
    expect(r.proveedores[0].iva).toBe(0.3);
  });

  it('el último REP visto es el más reciente de sus filas, y el nombre el primero que exista', () => {
    const r = armarRepPorReclamar([
      f({ uuid: 'U-1', emisor_nombre: null, ultimo_rep: '2026-06-30' }), f({ uuid: 'U-2', ultimo_rep: null }), f({ uuid: 'U-3', ultimo_rep: '2026-07-02' }),
    ], CTX);
    expect(r.proveedores[0]).toMatchObject({ ultimo_rep: '2026-07-02', emisor_nombre: 'PROVEEDOR A' });
  });

  it('una cancelada por el SAT no debe REP: no se lista ni se cuenta; una de estatus desconocido sí se reclama', () => {
    const r = armarRepPorReclamar([
      f({ uuid: 'U-1', estatus_sat: 'cancelado' }), f({ uuid: 'U-2', estatus_sat: 'cancelado', estado: 'abierta' }),
      f({ uuid: 'U-3', estatus_sat: 'desconocido' }),
    ], CTX);
    expect(r.proveedores[0].facturas.map((x) => x.uuid)).toEqual(['U-3']);
    expect(r.abiertas).toBe(0);
  });

  it('nunca le vimos un REP: null, no una fecha inventada', () => {
    expect(armarRepPorReclamar([f({})], CTX).proveedores[0].ultimo_rep).toBeNull();
  });
});
