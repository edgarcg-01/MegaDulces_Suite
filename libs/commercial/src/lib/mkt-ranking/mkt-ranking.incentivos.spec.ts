import { MktRankingService, type Incentivo } from './mkt-ranking.service';
import type { Semana } from './mkt-ranking.logic';

/**
 * `[MKT.48]` Un incentivo de vecinal NO paga la re-factura. La venta materializada
 * (`mv_kepler_sales_daily`) trae el ticket (U-D-10) Y su re-factura (U-D-12); el servicio resta la
 * re-factura leída de la línea. Medido en prod el 2026-11-26: matview = sin re-factura + re-factura,
 * al centavo (103 de 103 llaves). La base se simula por la tabla que lee cada consulta.
 */

const semana: Semana = { lunes: '2026-11-16', domingo: '2026-11-22', numero: 47, hasta: '2026-11-22', en_curso: false };

const inc = (o: Partial<Incentivo>): Incentivo => ({
  id: 'i1', nombre: 'Prueba', tipo: 'por_unidad', regla: '$1 por unidad', pago: 1, base_monto: null, redondeo: 'completo' as Incentivo['redondeo'],
  skus: ['SKU1'], productos: [], vigencia_desde: '2026-11-16', vigencia_hasta: null, canales: ['preventa'], warehouse_codes: null,
  activo: true, notas: null, ...o,
});

function fake(mv: Array<Record<string, unknown>>, refactura: Array<Record<string, unknown>>) {
  const sqls: string[] = [];
  const raw = (sql: string) => {
    sqls.push(sql);
    if (/mv_kepler_sales_daily/.test(sql)) return Promise.resolve({ rows: mv });
    if (/v_kepler_sales_lines/.test(sql) && /es_refactura\b(?! IS NOT TRUE)/.test(sql)) return Promise.resolve({ rows: refactura });
    return Promise.resolve({ rows: [] });
  };
  return { trx: Object.assign(() => ({}), { raw }), sqls };
}

const svc = () => new MktRankingService({ run: (fn: (t: unknown) => unknown) => fn(null) } as never, { requireTenantId: () => 't' } as never);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const resultado = (trx: unknown, i: Incentivo) => (svc() as any).resultadoIncentivo(trx, i, semana, new Map([['01', 'Sucursal 01']]));

// Un vendedor vecinal: 30 unidades en la matview, de las cuales 12 son re-factura → se pagan 18.
const mv = [{ warehouse_code: '01', vendor_code: '01:1V001', sku: 'SKU1', vendor_name: 'Vendedor A', canal: 'preventa', sem_u: 30, acum_u: 30, sem_m: 300, acum_m: 300 }];
const ref = [{ warehouse_code: '01', vendor_code: '01:1V001', sku: 'SKU1', sem_u: 12, acum_u: 12, sem_m: 120, acum_m: 120 }];

describe('[MKT.48] incentivo de vecinal sin re-factura', () => {
  it('por unidad: resta la re-factura (30 − 12 = 18)', async () => {
    const f = fake(mv, ref);
    const r = await resultado(f.trx, inc({}));
    expect(r.resultados).toHaveLength(1);
    expect(r.resultados[0].acumulado_cantidad).toBe(18);
    expect(r.resultados[0].acumulado_pago).toBe(18);
  });

  it('por monto: resta el dinero de la re-factura ($300 − $120 = $180, base $10 → 18)', async () => {
    const f = fake(mv, ref);
    const r = await resultado(f.trx, inc({ tipo: 'por_monto', base_monto: 10 }));
    expect(r.resultados[0].acumulado_cantidad).toBe(18);
  });

  it('[negativa] sin vecinal en el incentivo no consulta la re-factura ni resta nada', async () => {
    const mostrador = [{ ...mv[0], canal: 'mostrador' }];
    const f = fake(mostrador, ref);
    const r = await resultado(f.trx, inc({ canales: ['mostrador'] }));
    expect(r.resultados[0].acumulado_cantidad).toBe(30);
    expect(f.sqls.some((s) => /v_kepler_sales_lines/.test(s))).toBe(false);
  });

  it('[negativa] la re-factura de otra llave (otro vendedor) no se le resta a éste', async () => {
    const f = fake(mv, [{ ...ref[0], vendor_code: '01:1V002' }]);
    const r = await resultado(f.trx, inc({}));
    expect(r.resultados[0].acumulado_cantidad).toBe(30);
  });

  it('por cliente: la línea se lee sin re-facturas', async () => {
    const f = fake([], []);
    await resultado(f.trx, inc({ tipo: 'por_cliente' }));
    expect(f.sqls.find((s) => /count\(DISTINCT l\.cliente\)/.test(s))).toMatch(/es_refactura IS NOT TRUE/);
  });
});
