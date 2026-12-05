import { Permission } from '@megadulces/platform-core';
import type { WarehouseOrdersResponse } from '@megadulces/contracts';
import { WarehouseOrdersService } from './warehouse-orders.service';
import { WarehouseOrdersController, vistaDelTablero } from './warehouse-orders.controller';

/**
 * `[MCP.39]` El Tablero recortado a la preventa (`ALMACEN_PEDIDOS_PREVENTA_VER`), para la caja de la ruta
 * vecinal. El recorte lo hace el SERVIDOR: el origen queda en preventa aunque la petición pida otro, y
 * Kepler ni se consulta. Lo decide el controlador desde los permisos frescos, nunca la URL.
 */

const KEPLER = { sucursal: '01', serie: 1, folio: '0001928', fecha: '2026-12-05', hora: '12:23', origen: 'TELEMARK', estatus: 'CHECADO', estatus_kepler: 'CHECADO', cliente_code: '1001', destino_nombre: 'ADRIANA', destino_ciudad: null, vendedor_code: null, vendedor_nombre: null, renglones: 30, volumen: [], importe: '7442.85', guia: null, transporte: null, chofer: null, resp_surtido: null, resp_checado: null, resp_embarque: null };
const PREVENTA = { id: 'o-1', code: 'PD-2026-02850', status: 'confirmed', fecha: '2026-12-05', importe: '566.40', sucursal: '01', cliente_code: '2002', cliente_nombre: 'FRUTERIA', vendedor_nombre: 'Vendedora', renglones: 2, iniciado: true, terminado: true, revisado: true, ola_status: null, ola_stage: null, ligado: false, en_guia: false, entregado: false };

function servicio() {
  const sqls: string[] = [];
  const raw = vi.fn(async (sql: string) => {
    sqls.push(sql);
    if (sql.includes('kepler_ods.kdm1')) return { rows: [KEPLER] };
    if (sql.includes('commercial.orders o')) return { rows: [PREVENTA] };
    return { rows: [] }; // piso de Kepler y carretas
  });
  const tk = { run: (fn: (trx: unknown) => unknown) => fn({ raw }) };
  const ctx = { requireTenantId: () => 't-1' };
  const scope = { current: vi.fn(async () => ({})), intersect: vi.fn(() => new Set(['01'])) };
  const svc = new WarehouseOrdersService(tk as never, ctx as never, scope as never);
  return { svc, sqls, leyoKepler: () => sqls.some((s) => s.includes('kepler_ods.kdm1')) };
}

describe('[MCP.39] Tablero sólo de preventa · servicio', () => {
  it('⭐ con el recorte: sólo preventa aunque pida TELEMARK y un estatus de Kepler, y Kepler NO se consulta', async () => {
    const { svc, leyoKepler } = servicio();
    const r = await svc.list({ origen: 'TELEMARK', estatus: 'AUTORIZADO', month: '2026-12', limit: '200' }, { soloPreventa: true });
    expect(r.items.map((x) => x.documento)).toEqual(['PD-2026-02850']);
    expect(r.items.every((x) => x.origen === 'PREVENTA')).toBe(true);
    expect(r.filtros.origen).toBe('PREVENTA');
    expect(r.filtros.estatus).toEqual([]);
    expect(leyoKepler()).toBe(false);
  });

  it('NEGATIVA: sin el recorte, el mismo servicio sí trae Kepler y preventa', async () => {
    const { svc, leyoKepler } = servicio();
    const r = await svc.list({ preventa: '1', month: '2026-12', limit: '200' });
    expect(r.items.map((x) => x.origen).sort()).toEqual(['PREVENTA', 'TELEMARK']);
    expect(leyoKepler()).toBe(true);
  });
});

describe('[MCP.39] Qué Tablero le toca a quien consulta', () => {
  it('la tabla completa de los tres permisos', () => {
    const v = (p: Record<string, boolean>) => vistaDelTablero(p);
    expect(v({ [Permission.ALMACEN_PEDIDOS_VER]: true })).toEqual({ soloPreventa: false, conImportes: true });
    expect(v({ [Permission.ALMACEN_PEDIDOS_PREVENTA_VER]: true })).toEqual({ soloPreventa: true, conImportes: true });
    // Con las dos, manda la del Tablero completo.
    expect(v({ [Permission.ALMACEN_PEDIDOS_VER]: true, [Permission.ALMACEN_PEDIDOS_PREVENTA_VER]: true })).toEqual({ soloPreventa: false, conImportes: true });
    // El surtidor: sin importes y sin recorte (su lista pide AUTORIZADO de Kepler).
    expect(v({ [Permission.COMMERCIAL_PICKING_GESTIONAR]: true })).toEqual({ soloPreventa: false, conImportes: false });
    expect(v(undefined)).toEqual({ soloPreventa: false, conImportes: false });
  });

  const RESP = (): WarehouseOrdersResponse => ({
    periodo: { from: '2026-12-01', to: '2026-12-31' },
    alcance: { todas: false, sucursales: [] },
    filtros: { estatus: [], etapa: [], origen: 'PREVENTA', sucursal: null, q: null, preventa: true },
    conteos: [], conteos_etapa: [],
    totales: { pedidos: 1, renglones: 2, importe: 566.4 },
    items: [{ importe: 566.4 } as WarehouseOrdersResponse['items'][number]],
    truncado: false, generado_en: '2026-12-05T20:00:00.000Z',
  });

  async function pedir(permissions: Record<string, boolean>) {
    const list = vi.fn(async () => RESP());
    const c = new WarehouseOrdersController({ list } as never);
    const r = await c.list(undefined, undefined, undefined, 'TELEMARK', undefined, undefined, undefined, { user: { permissions } });
    return { r, opts: (list.mock.calls[0] as unknown[])[1] as { soloPreventa: boolean } };
  }

  it('⭐ el controlador le pasa el recorte al servicio y conserva el importe (es la caja que cobra)', async () => {
    const { r, opts } = await pedir({ [Permission.ALMACEN_PEDIDOS_PREVENTA_VER]: true });
    expect(opts).toEqual({ soloPreventa: true });
    expect(r.items[0].importe).toBe(566.4);
  });

  it('NEGATIVA: el surtidor sigue recibiendo la respuesta sin importes y sin recorte', async () => {
    const { r, opts } = await pedir({ [Permission.COMMERCIAL_PICKING_GESTIONAR]: true });
    expect(opts).toEqual({ soloPreventa: false });
    expect(r.items[0].importe).toBeNull();
  });
});
