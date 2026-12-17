import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { RecepcionPorOcService } from './recepcion-por-oc.service';

/**
 * `[PQ.112.13]` E2b — `etiquetasDeLoRecibido`: las etiquetas de lo recibido de un producto, otra vez, a la PC de quien
 * lo pide. Con dobles: lo que se cuida es qué frena (id, llave, anulado, sin cajas, alcance) y a quién se manda.
 */
const T = '00000000-0000-0000-0000-00000000d01c';
const ID = '11111111-2222-3333-4444-555555555555';
const ETQ = [{ numero: '4000000001' }, { numero: '4000000002' }];

function armar(fila: Record<string, unknown> | undefined, etiquetas = ETQ, pcs = 1) {
  const trx = { raw: vi.fn(async () => ({ rows: fila ? [fila] : [] })) };
  const tenantKnex = { run: vi.fn(async (fn: (t: unknown) => unknown) => fn(trx)) };
  const tenantCtx = { requireTenantId: () => T, get: () => ({ username: 'rafael_quirino' }) };
  const scope = { assertCanWrite: vi.fn(async () => undefined) };
  const cajas = { etiquetasDeLoRecibido: vi.fn(async () => etiquetas) };
  const gateway = { enviar: vi.fn(async () => pcs) };
  const svc = new RecepcionPorOcService(tenantKnex as never, tenantCtx as never, scope as never, cajas as never, gateway as never);
  return { svc, scope, cajas, gateway };
}

const FILA = { id: ID, sucursal: '01', sku: 'PQ2', nombre: 'Bombón', estado: 'vigente' };

describe('[PQ.112.13] RecepcionPorOcService.etiquetasDeLoRecibido', () => {
  it('⛔ un id que no es uuid, o sin llave, se rechaza sin tocar la base', async () => {
    const { svc, cajas } = armar(FILA);
    await expect(svc.etiquetasDeLoRecibido('x', 'k')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.etiquetasDeLoRecibido(ID, '  ')).rejects.toBeInstanceOf(BadRequestException);
    expect(cajas.etiquetasDeLoRecibido).not.toHaveBeenCalled();
  });

  it('⛔ lo que no existe da 404; lo anulado y lo que no tiene cajas, 409', async () => {
    await expect(armar(undefined).svc.etiquetasDeLoRecibido(ID, 'k')).rejects.toBeInstanceOf(NotFoundException);
    await expect(armar({ ...FILA, estado: 'anulada' }).svc.etiquetasDeLoRecibido(ID, 'k')).rejects.toBeInstanceOf(ConflictException);
    await expect(armar(FILA, []).svc.etiquetasDeLoRecibido(ID, 'k')).rejects.toBeInstanceOf(ConflictException);
  });

  it('⛔ revisa el alcance del área almacén en la sucursal del renglón', async () => {
    const { svc, scope } = armar(FILA);
    await svc.etiquetasDeLoRecibido(ID, 'k');
    expect(scope.assertCanWrite).toHaveBeenCalledWith('warehouse', '01', 'almacen');
  });

  it('⭐ manda las etiquetas a las PC de quien lo pide, con su llave, y responde a cuántas llegaron', async () => {
    const { svc, gateway } = armar(FILA, ETQ, 2);
    const r = await svc.etiquetasDeLoRecibido(ID, 'REIMP-K1');
    expect(gateway.enviar).toHaveBeenCalledWith(T, 'rafael_quirino', { request_key: 'reimp-k1', nombre: 'Bombón', etiquetas: ETQ });
    expect(r).toEqual({ nombre: 'Bombón', etiquetas: ETQ, pcs_imprimiendo: 2 });
  });
});
