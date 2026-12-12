import { ConflictException } from '@nestjs/common';
import { CommercialOrdersService } from './commercial-orders.service';

/**
 * `[MCP.40.4.3]` «Marcar entregado» (`fulfill`) y la entrega inmediata (`deliverNow`) no pasan a
 * `fulfilled` un pedido que va en una guía de carga: su entrega se registra en la guía (`[MCP.6]`).
 *
 * Lo encontró el canario del 2026-12-11: PD-2026-03546, cargado en GDC-2026-00011, se marcó
 * «Entregado» desde Pendientes y la guía ya no aceptó su entrega. Se prueba con el servicio real y un
 * doble de la base que contesta el pedido y sus renglones de guía, aplicando los filtros que pide el
 * servicio (estado del renglón, guía no cancelada, el más nuevo primero).
 */
const ORDER = '11111111-1111-4111-8111-111111111111';
const GUIA = 'GDC-2026-00011';

type Renglon = { status: string; folio: string; guide_status: string; added_at: number };

function montar(o: { status: string; renglones?: Renglon[] }) {
  const pasos: string[] = [];
  const tabla = (nombre: string) => {
    let estados: string[] | null = null;
    let guiaExcluida: string | null = null;
    let candado = false;
    const q: Record<string, unknown> = {};
    q['join'] = (_t: string, fn: (this: unknown) => void) => {
      const on: Record<string, unknown> = {};
      on['on'] = () => on;
      on['andOn'] = () => on;
      fn.call(on);
      return q;
    };
    q['where'] = () => q;
    q['whereIn'] = (_c: string, v: string[]) => ((estados = v), q);
    q['whereNot'] = (c: string, v: string) => (c === 'g.status' && (guiaExcluida = v), q);
    q['orderBy'] = () => q;
    q['forUpdate'] = () => ((candado = true), q);
    q['first'] = async () => {
      if (nombre === 'commercial.orders') {
        pasos.push(candado ? 'pedido con candado' : 'pedido sin candado');
        return { id: ORDER, code: 'PD-2026-00001', status: o.status };
      }
      if (nombre === 'commercial.load_guide_orders as lgo') {
        pasos.push('freno');
        return (o.renglones ?? [])
          .filter((r) => !estados || estados.includes(r.status))
          .filter((r) => r.guide_status !== guiaExcluida)
          .sort((a, b) => b.added_at - a.added_at)[0];
      }
      throw new Error(`tabla inesperada en la prueba: ${nombre}`);
    };
    return q;
  };
  const tk = { run: (cb: (t: unknown) => unknown) => cb(tabla) };
  const tenantCtx = { get: () => ({ tenantId: 't', userId: 'u', roleName: 'vendedor_ruta' }), requireTenantId: () => 't' };
  const svc = new CommercialOrdersService(tk as never, tenantCtx as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  const s = svc as unknown as Record<string, (...a: unknown[]) => unknown>;
  const consume = vi.spyOn(s, 'fulfillInTransaction' as never).mockImplementation((async () => {
    pasos.push('consume');
    return { id: ORDER, status: 'fulfilled' };
  }) as never);
  vi.spyOn(s, 'tryAutoInvoice' as never).mockResolvedValue(undefined as never);
  vi.spyOn(s, 'enforceOrderOwnership' as never).mockResolvedValue(undefined as never);
  return { svc, pasos, consume };
}

const renglon = (status: string, guide_status: string, added_at = 1): Renglon => ({ status, folio: GUIA, guide_status, added_at });

async function rechazo(p: Promise<unknown>): Promise<string> {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(ConflictException);
  return (e as Error).message;
}

describe('[MCP.40.4.3] «Marcar entregado» frena el pedido que va en una guía de carga', () => {
  it('cargado en una guía impresa: rebota con el folio y manda la entrega a «Llevar»; no consume', async () => {
    const { svc, consume } = montar({ status: 'confirmed', renglones: [renglon('cargado', 'impresa')] });
    const msg = await rechazo(svc.fulfill(ORDER));
    expect(msg).toContain(GUIA);
    expect(msg).toContain('«Llevar»');
    expect(consume).not.toHaveBeenCalled();
  });

  it('cargado en una guía que no se ha impreso: dice que lo quite de la guía si no va a salir', async () => {
    const { svc, consume } = montar({ status: 'confirmed', renglones: [renglon('cargado', 'abierta')] });
    const msg = await rechazo(svc.fulfill(ORDER));
    expect(msg).toContain(GUIA);
    expect(msg).toContain('quítalo de la guía');
    expect(consume).not.toHaveBeenCalled();
  });

  it('ya entregado en su guía: no se marca entregado otra vez', async () => {
    const { svc, consume } = montar({ status: 'confirmed', renglones: [renglon('entregado', 'impresa')] });
    const msg = await rechazo(svc.fulfill(ORDER));
    expect(msg).toBe(`Este pedido ya se entregó en la guía ${GUIA}: no se marca entregado otra vez.`);
    expect(consume).not.toHaveBeenCalled();
  });

  it('sin guía viva (guía cancelada, o el pedido quitado, regresado o no entregado): no frena y se entrega', async () => {
    const { svc, consume } = montar({
      status: 'confirmed',
      renglones: [renglon('cargado', 'cancelada', 4), renglon('quitado', 'impresa', 3), renglon('regreso', 'impresa', 2), renglon('no_entregado', 'liquidada', 1)],
    });
    const r = (await svc.fulfill(ORDER)) as { status: string };
    expect(r.status).toBe('fulfilled');
    expect(consume).toHaveBeenCalledTimes(1);
  });

  it('toma el candado del pedido ANTES de mirar la guía (si no, un «Marcar entregado» simultáneo a la carga se cuela)', async () => {
    const { svc, pasos } = montar({ status: 'confirmed' });
    await svc.fulfill(ORDER);
    expect(pasos).toEqual(['pedido con candado', 'freno', 'consume']);
  });

  it('la entrega inmediata (deliverNow) frena igual', async () => {
    const { svc, consume } = montar({ status: 'confirmed', renglones: [renglon('cargado', 'impresa')] });
    const msg = await rechazo(svc.deliverNow(ORDER));
    expect(msg).toContain(GUIA);
    expect(consume).not.toHaveBeenCalled();
  });
});
