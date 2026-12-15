import 'reflect-metadata';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ANY_PERMISSIONS_KEY, Permission, type ScopeService, type TenantKnexService } from '@megadulces/platform-core';
import { codigoDeBulto, type ChecadoEtiquetaCJ } from '@megadulces/contracts';
import { contenidoDeBulto } from './bulto-contenido.reglas';
import { BultoContenidoService } from './bulto-contenido.service';
import { BultoContenidoController } from './bulto-contenido.controller';

/** `[GP.ST.11]` (2026-12-14) Escanear la etiqueta de un bulto dice qué pedido es y qué lleva. */

const PEDIDO = '01-UD40-0002781';
const cj = (n: number, total: number, producto: string): ChecadoEtiquetaCJ => ({ n, total, sku: `S${n}`, producto, unidad: 'CJA' });

describe('[GP.ST.11] contenidoDeBulto (regla pura)', () => {
  const cerradas = [cj(1, 3, 'Paleta'), cj(2, 3, 'Paleta'), cj(3, 3, 'Chicle')];
  const cajasP = [{ numero: 1, renglones: [{ sku: 'S9', producto: 'Gomita', unidad: 'PZA', cantidad: 12 }, { sku: 'S8', producto: 'Vacío', unidad: 'PZA', cantidad: 0 }] }];

  it('una unidad cerrada es UNA caja: la de su lugar entre las etiquetas', () => {
    const d = contenidoDeBulto(PEDIDO, 'C', 3, cerradas, cajasP);
    expect(d).toEqual({ ok: true, etiqueta: '3/4', renglones: [{ sku: 'S3', producto: 'Chicle', unidad: 'CJA', cantidad: 1 }] });
  });

  it('una caja P lleva lo escaneado a esa caja, sin renglones en cero, y su etiqueta dice cuál es', () => {
    const d = contenidoDeBulto(PEDIDO, 'P', 1, cerradas, cajasP);
    expect(d).toEqual({ ok: true, etiqueta: '4/4 · P1', renglones: [{ sku: 'S9', producto: 'Gomita', unidad: 'PZA', cantidad: 12 }] });
  });

  it('un número que el checado no dio se dice, no se inventa', () => {
    const c = contenidoDeBulto(PEDIDO, 'C', 4, cerradas, cajasP);
    expect(c.ok).toBe(false);
    expect(!c.ok && c.motivo).toContain('el checado dio 3');
    const p = contenidoDeBulto(PEDIDO, 'P', 2, cerradas, cajasP);
    expect(!p.ok && p.motivo).toContain('P2');
  });
});

/** Un trx de mentira: `raw` responde por la tabla que lee; el query builder responde `first` por tabla. */
function fakeTk(opts: { warehouseCode?: string | null; checks?: unknown[]; mayores?: unknown[]; paquetes?: unknown[]; posicion?: string | null }) {
  const raws: string[] = [];
  const trx = ((table: string) => {
    const q: Record<string, unknown> = {};
    const chain = () => q;
    for (const m of ['join', 'where', 'whereNull']) q[m] = chain;
    q['first'] = async () => {
      if (table === 'commercial.warehouses') return opts.warehouseCode === null ? undefined : { code: opts.warehouseCode ?? '01' };
      if (table.startsWith('commercial.staging_placements')) return opts.posicion ? { code: opts.posicion } : undefined;
      return undefined;
    };
    return q;
  }) as unknown as Record<string, unknown> & ((t: string) => unknown);
  trx['raw'] = async (sql: string) => {
    raws.push(sql);
    if (sql.includes('FROM commercial.order_checks')) return { rows: opts.checks ?? [] };
    if (sql.includes("s.kind = 'mayor'")) return { rows: opts.mayores ?? [] };
    if (sql.includes('FROM commercial.check_packages')) return { rows: opts.paquetes ?? [] };
    return { rows: [] };
  };
  const tk = { run: async (fn: (t: unknown) => unknown) => fn(trx) } as unknown as TenantKnexService;
  const scope = { current: async () => null, intersect: () => null } as unknown as ScopeService;
  return { svc: new BultoContenidoService(tk, scope), raws };
}

const W = '11111111-1111-4111-8111-111111111111';

describe('[GP.ST.11] BultoContenidoService', () => {
  it('sucursal inválida o fuera de alcance: no lee nada', async () => {
    await expect(fakeTk({}).svc.contenido('x', '1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(fakeTk({ warehouseCode: null }).svc.contenido(W, '1')).rejects.toBeInstanceOf(NotFoundException);
    const fuera = { current: async () => ({}), intersect: () => new Set(['05']) } as unknown as ScopeService;
    const svc = new BultoContenidoService({ run: async (fn: (t: unknown) => unknown) => fn(Object.assign(() => ({ where: function () { return this; }, whereNull: function () { return this; }, first: async () => ({ code: '01' }) }), {})) } as unknown as TenantKnexService, fuera);
    await expect(svc.contenido(W, '1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lo que no es etiqueta se contesta con su motivo, sin buscar pedidos', async () => {
    const { svc, raws } = fakeTk({});
    const r = await svc.contenido(W, 'E03');
    expect(r).toMatchObject({ encontrado: false, motivo: expect.stringContaining('12 dígitos') });
    expect(raws).toHaveLength(0);
  });

  it('una caja P de un pedido checado: pedido, etiqueta, posición y lo que lleva', async () => {
    const { svc, raws } = fakeTk({
      checks: [{ id: 'k1', order_code: PEDIDO, destino_nombre: 'Tienda Centro' }, { id: 'k2', order_code: '01-UD40-0012781', destino_nombre: 'Otra' }],
      mayores: [{ sku: 'S1', product_name: 'Paleta', unidad: 'CJA', cajas: '2' }],
      paquetes: [{ numero: 1, sku: 'S9', product_name: 'Gomita', unidad: 'PZA', cantidad: '12' }],
      posicion: 'E03',
    });
    const r = await svc.contenido(W, ` ${codigoDeBulto(PEDIDO, 'P', 1)}\n`);
    expect(r).toEqual({
      encontrado: true, codigo: codigoDeBulto(PEDIDO, 'P', 1), tipo: 'P', numero: 1,
      pedidos: [{ order_code: PEDIDO, destino: 'Tienda Centro', etiqueta: '3/3 · P1', posicion: 'E03', subido_a: null, estiba: null,
        renglones: [{ sku: 'S9', producto: 'Gomita', unidad: 'PZA', cantidad: 12 }] }],
    });
    // Sólo pedidos CHECADOS, y las cerradas en el orden en que se imprimen.
    expect(raws[0]).toContain("oc.status = 'checado'");
    expect(raws.find((s) => s.includes("s.kind = 'mayor'"))).toContain('ORDER BY l.product_name, l.sku');
  });

  it('folio sin pedido checado: lo dice', async () => {
    const r = await fakeTk({ checks: [] }).svc.contenido(W, codigoDeBulto(PEDIDO, 'C', 1));
    expect(r).toMatchObject({ encontrado: false, motivo: expect.stringContaining('0002781') });
  });

  it('el endpoint lo abre quien carga O quien checa', () => {
    const permisos = Reflect.getMetadata(ANY_PERMISSIONS_KEY, BultoContenidoController.prototype.contenido);
    expect(permisos).toEqual([Permission.ALMACEN_EMBARQUE_GESTIONAR, Permission.ALMACEN_CHECADO_GESTIONAR]);
  });
});
