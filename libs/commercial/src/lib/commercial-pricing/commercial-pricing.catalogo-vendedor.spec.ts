import { PATRON_DESCONTINUADO_PG } from '@megadulces/contracts';

import { CommercialPricingService } from './commercial-pricing.service';

/**
 * `[MCP.75.2]` El catálogo del vendedor (Edgar, 2026-12-18). Aquí, sin base: que los filtros D5/D8/D11 lleguen a la consulta
 * del conteo Y a la de la página sólo cuando lo pide la app del vendedor (`keplerPrice`), y D1 sobre las filas. Lo que cada
 * filtro deja fuera, contra Postgres, lo prueba `catalogo-del-vendedor.it.spec.ts`.
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const LISTA = '00000000-0000-0000-0000-0000c0ffee75';
const ALMACEN = '164234e8-074e-4111-b47e-1d4da0502b1c';

type Fila = { id: string; product_id: string; sku: string | null; price: number | null; price_source: string };
type Crudo = { sql: string; b: unknown[] };

function montar(productos: Fila[], o: { keplerPrice?: boolean; conEscalera?: string[]; escaleraFalla?: boolean } = {}) {
  const consultas: Crudo[][] = [];
  function builder(tabla: string) {
    let esConteo = false;
    const crudos: Crudo[] = [];
    if (tabla.startsWith('catalog.products')) consultas.push(crudos);
    const b: Record<string, unknown> = {};
    for (const m of ['leftJoin', 'whereNull', 'where', 'whereNotNull', 'whereIn', 'select', 'orderByRaw', 'orderBy', 'limit', 'offset']) {
      b[m] = () => b;
    }
    b['whereRaw'] = (sql: string, bind: unknown[] = []) => { crudos.push({ sql, b: bind }); return b; };
    b['count'] = () => { esConteo = true; return b; };
    b['first'] = () => Promise.resolve(tabla === 'commercial.warehouses' ? { kepler_code: '03' } : undefined);
    b['then'] = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
      Promise.resolve(tabla.startsWith('catalog.products') ? (esConteo ? [{ total: String(productos.length) }] : productos.map((p) => ({ ...p }))) : [])
        .then(ok, ko);
    return b;
  }
  const trx = Object.assign((tabla: string) => builder(tabla), {
    raw: (sql: string) => ({ then: (ok: (v: unknown) => unknown) => Promise.resolve(sql.includes('COALESCE(p.sku, tw.sku)') ? { rows: [] } : { rows: [{ t: true }] }).then(ok) }),
  });
  const tk = { run: (a: unknown, b?: unknown) => ((typeof a === 'string' ? b : a) as (t: unknown) => Promise<unknown>)(trx) };
  const tenantCtx = { requireTenantId: () => TENANT, get: () => ({ roleName: 'vendedor', tenantId: TENANT }) };
  const escalera = { rungs: { base: { rung: 'base', label: 'PZA', size: 1, price: 5, volume: null }, pack: null, box: null } };
  const quotePricing = {
    ladders: async () => {
      if (o.escaleraFalla) throw new Error('kdii caída');
      return new Map((o.conEscalera ?? []).map((sku) => [sku, escalera]));
    },
  };
  const svc = new CommercialPricingService(tk as never, tenantCtx as never, quotePricing as never);
  const abrir = () =>
    svc.listPrices(LISTA, { warehouseId: ALMACEN, pricedOnly: true, sort: 'sales', pageSize: 100, keplerPrice: o.keplerPrice }) as Promise<{
      data: Array<{ product_id: string; price: unknown; price_source: string }>;
    }>;
  return { abrir, consultas };
}

const fila = (n: string, price_source: string, price: number | null = 9): Fila => ({ id: `pp-${n}`, product_id: `p-${n}`, sku: n, price, price_source });
const filtrosDelVendedor = (crudos: Crudo[]) => crudos.filter((c) => /p\.activo|!~\*|NOT EXISTS/.test(c.sql));

describe('[MCP.75.2] el catálogo del vendedor', () => {
  it('⭐ D5/D8/D11 van en el conteo Y en la página, con la regla del buscador y la lista de este catálogo', async () => {
    const { abrir, consultas } = montar([fila('1', 'plaza_cobrado')], { keplerPrice: true, conEscalera: ['1'] });
    await abrir();
    expect(consultas.length).toBeGreaterThanOrEqual(2);
    for (const crudos of consultas) {
      const f = filtrosDelVendedor(crudos);
      expect(f.map((c) => c.sql.split('\n')[0].trim())).toEqual([
        'p.activo IS DISTINCT FROM false',
        "coalesce(p.nombre, '') !~* ?",
        'NOT EXISTS (SELECT 1 FROM catalog.products tw',
      ]);
      expect(f[1].b).toEqual([PATRON_DESCONTINUADO_PG]);
      expect(f[2].b).toEqual([LISTA]);
      expect(f[2].sql).toContain('tw.sku = btrim(p.articulo)');
    }
  });

  it('NEGATIVO: sin `keplerPrice` (portal, view, lista de precios) no se filtra nada', async () => {
    const { abrir, consultas } = montar([fila('1', 'plaza_cobrado')], { conEscalera: [] });
    const r = await abrir();
    expect(consultas.flatMap(filtrosDelVendedor)).toEqual([]);
    expect(r.data[0]).toMatchObject({ price: 9, price_source: 'plaza_cobrado' });
  });

  it('⭐ D1: con precio de la plaza y sin escalera de Kepler en la sucursal, no se vende; con escalera, sí', async () => {
    const { abrir } = montar([fila('1', 'plaza_cobrado'), fila('2', 'plaza_configurado'), fila('3', 'plaza_cobrado')], { keplerPrice: true, conEscalera: ['3'] });
    const r = await abrir();
    const por = Object.fromEntries(r.data.map((d) => [d.product_id, [d.price, d.price_source]]));
    expect(por).toEqual({
      'p-1': [null, 'sin_precio_sucursal'],
      'p-2': [null, 'sin_precio_sucursal'],
      'p-3': [9, 'plaza_cobrado'],
    });
  });

  it('D1 NEGATIVO: si la escalera no se pudo leer, nada se anula (no se esconde el catálogo por una falla)', async () => {
    const { abrir } = montar([fila('1', 'plaza_cobrado')], { keplerPrice: true, escaleraFalla: true });
    expect((await abrir()).data[0]).toMatchObject({ price: 9, price_source: 'plaza_cobrado' });
  });
});
