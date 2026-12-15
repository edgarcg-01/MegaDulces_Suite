import { armarRepPorReclamar, sqlRepPorReclamar, type FilaSinRep, type ReclamoVivo } from './rep-por-reclamar';

/** `[PGP.259]` El armado de la lista de REP por reclamar. Las filas imitan las de `sqlRepPorReclamar`. */
const f = (o: Partial<FilaSinRep>): FilaSinRep => ({
  uuid: 'U-1', fecha: '2026-06-01', serie_folio: 'A-1', moneda: 'MXN', total: 116, iva: 16, ieps: 0,
  emisor_rfc: 'AAA010101AAA', emisor_nombre: 'PROVEEDOR A', estado: 'con_pago', primer_pago: '2026-06-10', pago_fuente: 'kepler',
  documentos: '00-1-0000001', ultimo_rep: null, estatus_sat: 'vigente', ...o,
});
const CTX = { desde: '2026-01-01', hoy: '2026-12-14', fuentes: { replica_contpaqi_hasta: '2026-12-14', descarga_sat_hasta: '2026-12-14', egresos_contpaqi: true } };
const uuidsDe = (ps: { facturas: { uuid: string }[] }[]) => ps.flatMap((p) => p.facturas.map((x) => x.uuid));

describe('armarRepPorReclamar · el plazo del REP', () => {
  it('pagada en noviembre: venció el 5-dic, hoy 14-dic se reclama', () => {
    const r = armarRepPorReclamar([f({ primer_pago: '2026-11-23' })], CTX);
    expect(uuidsDe(r.proveedores)).toEqual(['U-1']);
    expect(r.proveedores[0].facturas[0]).toMatchObject({ estado: 'vencida', primer_pago: '2026-11-23', limite_rep: '2026-12-05' });
  });

  it('pagada en diciembre: se debe hasta el 5-ene, todavía no se reclama', () => {
    const r = armarRepPorReclamar([f({ primer_pago: '2026-12-02' })], CTX);
    expect(r.proveedores).toEqual([]);
    expect(r.por_vencer[0].facturas[0]).toMatchObject({ estado: 'por_vencer', limite_rep: '2027-01-05' });
  });

  it('el día del límite todavía está en plazo; el siguiente ya venció', () => {
    expect(armarRepPorReclamar([f({ primer_pago: '2026-11-30' })], { ...CTX, hoy: '2026-12-05' }).por_vencer).toHaveLength(1);
    expect(armarRepPorReclamar([f({ primer_pago: '2026-11-30' })], { ...CTX, hoy: '2026-12-06' }).proveedores).toHaveLength(1);
  });

  it('pagada según el egreso de ContPAQi (Kepler no la ve): se vence igual y dice de dónde salió la fecha', () => {
    const r = armarRepPorReclamar([
      f({ uuid: 'U-1', primer_pago: '2026-10-20', pago_fuente: 'contpaqi', documentos: null }),
      f({ uuid: 'U-2', primer_pago: '2026-10-20' }),
    ], CTX);
    expect(r.proveedores[0].facturas.map((x) => [x.uuid, x.estado, x.pago_fuente, x.limite_rep])).toEqual([
      ['U-1', 'vencida', 'contpaqi', '2026-11-05'], ['U-2', 'vencida', 'kepler', '2026-11-05'],
    ]);
  });

  it('sin ningún pago en Kepler no se debe REP: se cuenta y no se lista', () => {
    const r = armarRepPorReclamar([f({ estado: 'sin_pago', primer_pago: null }), f({ uuid: 'U-2' })], CTX);
    expect(r.sin_pago).toBe(1);
    expect(uuidsDe(r.proveedores)).toEqual(['U-2']);
  });

  it('una sin ligar viaja aparte, sin plazo, y nunca se suma a lo que se reclama', () => {
    const r = armarRepPorReclamar([f({ uuid: 'U-1', estado: 'sin_ligar', primer_pago: null, documentos: null }), f({ uuid: 'U-2' })], CTX);
    expect(uuidsDe(r.proveedores)).toEqual(['U-2']);
    expect(r.proveedores[0].total).toBe(116);
    expect(r.sin_ligar[0].facturas[0]).toMatchObject({ uuid: 'U-1', estado: 'sin_ligar', limite_rep: null });
  });

  it('una cancelada por el SAT no debe REP: no se lista ni se cuenta; una de estatus desconocido sí se reclama', () => {
    const r = armarRepPorReclamar([
      f({ uuid: 'U-1', estatus_sat: 'cancelado' }), f({ uuid: 'U-2', estatus_sat: 'cancelado', estado: 'sin_pago', primer_pago: null }),
      f({ uuid: 'U-3', estatus_sat: 'desconocido' }),
    ], CTX);
    expect(uuidsDe(r.proveedores)).toEqual(['U-3']);
    expect(r.sin_pago).toBe(0);
  });
});

describe('armarRepPorReclamar · los reclamos', () => {
  const rec = (o: Partial<ReclamoVivo>): ReclamoVivo => ({
    id: 'R-1', emisor_rfc: 'AAA010101AAA', invoice_uuids: ['U-1'], claimed_on: '2026-12-10', claimed_by: 'conta1', ...o,
  });

  it('cada factura dice cuándo se reclamó; las nuevas quedan sin reclamar', () => {
    const r = armarRepPorReclamar([f({ uuid: 'U-1' }), f({ uuid: 'U-2' })], { ...CTX, reclamos: [rec({})] });
    const p = r.proveedores[0];
    expect(p.facturas.map((x) => [x.uuid, x.reclamada_el])).toEqual([['U-1', '2026-12-10'], ['U-2', null]]);
    expect(p.sin_reclamar).toBe(1);
    expect(p.reclamo).toEqual({ id: 'R-1', claimed_on: '2026-12-10', claimed_by: 'conta1', facturas: 1 });
  });

  it('con dos reclamos, manda el más nuevo, aunque llegue después en la lista', () => {
    const r = armarRepPorReclamar([f({ uuid: 'U-1' })], {
      ...CTX, reclamos: [rec({ id: 'R-1', claimed_on: '2026-12-01' }), rec({ id: 'R-2', claimed_on: '2026-12-12', invoice_uuids: ['U-1', 'U-9'] })],
    });
    expect(r.proveedores[0].reclamo).toMatchObject({ id: 'R-2', claimed_on: '2026-12-12', facturas: 2 });
    expect(r.proveedores[0].facturas[0].reclamada_el).toBe('2026-12-12');
  });

  it('el UUID se compara sin importar mayúsculas, y el reclamo de otro proveedor no cuenta', () => {
    const r = armarRepPorReclamar([f({ uuid: 'ab-1' })], {
      ...CTX, reclamos: [rec({ invoice_uuids: ['AB-1'] }), rec({ id: 'R-X', emisor_rfc: 'ZZZ010101ZZZ', invoice_uuids: ['OTRA'] })],
    });
    expect(r.proveedores[0].facturas[0].reclamada_el).toBe('2026-12-10');
    expect(r.proveedores[0].reclamo?.id).toBe('R-1');
    const r2 = armarRepPorReclamar([f({ uuid: 'CD-2' })], { ...CTX, reclamos: [rec({ invoice_uuids: ['cd-2'] })] });
    expect(r2.proveedores[0].facturas[0].reclamada_el).toBe('2026-12-10');
  });

  it('nunca reclamado: reclamo null y todas sin reclamar', () => {
    const p = armarRepPorReclamar([f({ uuid: 'U-1' }), f({ uuid: 'U-2' })], CTX).proveedores[0];
    expect(p.reclamo).toBeNull();
    expect(p.sin_reclamar).toBe(2);
  });
});

describe('armarRepPorReclamar · las sumas y el orden', () => {
  it('agrupa por proveedor, la factura más vieja primero, con sus días hasta hoy', () => {
    const p = armarRepPorReclamar([
      f({ uuid: 'U-3', fecha: '2026-11-04' }), f({ uuid: 'U-1', fecha: '2026-06-30' }), f({ uuid: 'U-2', fecha: '2026-09-15' }),
    ], CTX).proveedores[0];
    expect(p.facturas.map((x) => [x.uuid, x.dias])).toEqual([['U-1', 167], ['U-2', 90], ['U-3', 40]]);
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
    const p = armarRepPorReclamar([f({ uuid: 'U-1' }), f({ uuid: 'U-2', moneda: 'USD', total: 1000, iva: 160 })], CTX).proveedores[0];
    expect(p.facturas).toHaveLength(2);
    expect(p).toMatchObject({ total: 116, iva: 16, fuera_de_suma: 1 });
  });

  it('sin desglose de impuestos: el total sí se suma, el IVA y el IEPS se declaran faltantes', () => {
    const p = armarRepPorReclamar([f({ uuid: 'U-1', iva: null, ieps: null }), f({ uuid: 'U-2' })], CTX).proveedores[0];
    expect(p).toMatchObject({ total: 232, iva: 16, ieps: 0, sin_desglose: 1 });
    expect(p.facturas[0]).toMatchObject({ iva: null, ieps: null });
  });

  it('suma en centavos: 0.10 + 0.20 da 0.30 exacto', () => {
    const p = armarRepPorReclamar([f({ uuid: 'U-1', total: '0.10', iva: '0.10' }), f({ uuid: 'U-2', total: '0.20', iva: '0.20' })], CTX).proveedores[0];
    expect(p.total).toBe(0.3);
    expect(p.iva).toBe(0.3);
  });

  it('el último REP visto es el más reciente de sus filas, y el nombre el primero que exista', () => {
    const p = armarRepPorReclamar([
      f({ uuid: 'U-1', emisor_nombre: null, ultimo_rep: '2026-06-30' }), f({ uuid: 'U-2', ultimo_rep: null }), f({ uuid: 'U-3', ultimo_rep: '2026-07-02' }),
    ], CTX).proveedores[0];
    expect(p).toMatchObject({ ultimo_rep: '2026-07-02', emisor_nombre: 'PROVEEDOR A' });
  });
});

describe('sqlRepPorReclamar · el egreso de ContPAQi es opcional', () => {
  it('con la vista, la consulta lee las pólizas de egreso; sin ella, no la nombra y no deja el marcador', () => {
    expect(sqlRepPorReclamar(true)).toContain('analytics.v_contpaqi_cfdi_poliza');
    expect(sqlRepPorReclamar(false)).not.toContain('v_contpaqi_cfdi_poliza');
    expect(sqlRepPorReclamar(false)).not.toContain('/*EGRESOS*/');
    expect(sqlRepPorReclamar(false)).toContain('eg AS (SELECT NULL::text');
  });
});
