import 'reflect-metadata';
import { ForbiddenException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Permission } from '@megadulces/platform-core';
import type { ConfirmarAvisoEntregaDto } from '@megadulces/contracts/http/supplier-delivery-notice';
import { SupplierDeliveryNoticeController } from './supplier-delivery-notice.controller';
import { SupplierDeliveryNoticeModule } from './supplier-delivery-notice.module';
import { SupplierDeliveryNoticeService, traducir, validarConfirmacion } from './supplier-delivery-notice.service';
import { AvisoEntregaError } from './supplier-delivery-notice.repo';

/**
 * `[PQ.149]` C2 — que compile no es que arranque (`#414`): vitest no emite `design:paramtypes`, así que el grafo se
 * lee de los decoradores y cada ruta se verifica por su metadata (método, camino y permiso).
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];
const clavesDe = (h: object): unknown[] => Reflect.getMetadataKeys(h).flatMap((k) => [Reflect.getMetadata(k, h)].flat());

describe('[PQ.149] el módulo del aviso de entrega arranca', () => {
  it('servicio con 3 dependencias (TenantKnex, TenantContext, Scope) y controlador con 1', () => {
    expect(SupplierDeliveryNoticeService.length).toBe(3);
    expect(SupplierDeliveryNoticeController.length).toBe(1);
  });

  it('controlador y servicio registrados en su módulo', () => {
    expect(meta('controllers', SupplierDeliveryNoticeModule)).toContain(SupplierDeliveryNoticeController);
    expect(meta('providers', SupplierDeliveryNoticeModule)).toContain(SupplierDeliveryNoticeService);
  });

  it('todo cuelga de compras/avisos-entrega', () => {
    expect(Reflect.getMetadata(PATH_METADATA, SupplierDeliveryNoticeController)).toBe('compras/avisos-entrega');
  });

  const P = SupplierDeliveryNoticeController.prototype;
  it.each([
    ['propuesta', RequestMethod.GET, 'propuesta'],
    ['facturas', RequestMethod.GET, 'facturas'],
    ['xml', RequestMethod.GET, 'facturas/:uuid/xml'],
    ['evaluar', RequestMethod.POST, 'evaluar'],
    ['confirmar', RequestMethod.POST, '/'],
    ['ver', RequestMethod.GET, ':id'],
    ['cancelar', RequestMethod.POST, ':id/cancelar'],
  ] as const)('%s: su método, su camino y COMPRAS_AVISO_ENTREGA', (metodo, verbo, camino) => {
    const h = P[metodo];
    expect(Reflect.getMetadata(METHOD_METADATA, h)).toBe(verbo);
    expect(Reflect.getMetadata(PATH_METADATA, h)).toBe(camino);
    expect(clavesDe(h)).toContain(Permission.COMPRAS_AVISO_ENTREGA);
  });

  it('`propuesta` y `facturas` van declaradas ANTES de `:id` (si no, Nest las toma por un id)', () => {
    const nombres = Object.getOwnPropertyNames(P);
    expect(nombres.indexOf('propuesta')).toBeLessThan(nombres.indexOf('ver'));
    expect(nombres.indexOf('facturas')).toBeLessThan(nombres.indexOf('ver'));
  });

  it('PRUEBA NEGATIVA: un método sin decorador no lleva la clave', () => {
    class Desnudo { confirmar(): void { /* nada */ } }
    expect(clavesDe(Desnudo.prototype.confirmar)).not.toContain(Permission.COMPRAS_AVISO_ENTREGA);
  });
});

describe('[PQ.149] los errores llegan a la pantalla con su código y su mensaje', () => {
  const status = (e: unknown) => { try { traducir(e); } catch (x) { return (x as { getStatus?: () => number }).getStatus?.() ?? 'crudo'; } return 'nada'; };
  it('no encontrado → 404 · conflicto → 409 · inválida → 400; lo demás pasa tal cual', () => {
    expect(status(new AvisoEntregaError('no_encontrado', 'x'))).toBe(404);
    expect(status(new AvisoEntregaError('conflicto', 'x'))).toBe(409);
    expect(status(new AvisoEntregaError('invalida', 'x'))).toBe(400);
    expect(status(new Error('base caída'))).toBe('crudo');
  });
});

describe('[PQ.149] la entrada y el alcance se revisan ANTES de tocar la base', () => {
  const UUID = '0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b';
  const dto = (o: Partial<ConfirmarAvisoEntregaDto> = {}): ConfirmarAvisoEntregaDto => ({
    uuid: UUID, sucursal: '08', supplier_code: 'PRV01',
    lines: [{ concepto: 1, oc_line: { subtipo: '1', folio: '0001234', renglon: 2 } }, { concepto: 2, oc_line: null }], ...o,
  });
  const nuevo = (scope: object) => {
    const run = vi.fn(async () => 'ok');
    return { run, s: new SupplierDeliveryNoticeService({ run } as never, { requireTenantId: () => 't1' } as never, scope as never) };
  };
  const abierto = { assertCanRead: vi.fn(async () => undefined), assertCanWrite: vi.fn(async () => undefined) };

  it('el cuerpo limpio: textos recortados, el subtipo como texto y el factor que no vino es null', () => {
    const l = validarConfirmacion({ ...dto(), sucursal: ' 08 ', lines: [{ concepto: 1, oc_line: { subtipo: 1, folio: ' 0001234 ', renglon: 2 } }] });
    expect(l).toEqual({ uuid: UUID, sucursal: '08', supplier_code: 'PRV01', lines: [{ concepto: 1, oc_line: { subtipo: '1', folio: '0001234', renglon: 2 }, kepler_factor: null }] });
  });

  it('un cuerpo basura es 400 y no llega a la base', async () => {
    const malos: unknown[] = [
      null, dto({ uuid: 'x' }), dto({ sucursal: '8' }), dto({ supplier_code: "C1'; drop" }), dto({ lines: [] }),
      dto({ lines: [{ concepto: 0, oc_line: null }] }), dto({ lines: [{ concepto: 1.5, oc_line: null }] }),
      dto({ lines: [{ concepto: 1, oc_line: { subtipo: 'a', folio: '1', renglon: 1 } }] }),
      dto({ lines: [{ concepto: 1, oc_line: { subtipo: '1', folio: '../x', renglon: 1 } }] }),
      dto({ lines: [{ concepto: 1, oc_line: { subtipo: '1', folio: '1', renglon: 0 } }] }),
      dto({ lines: [{ concepto: 1, oc_line: { subtipo: '1', folio: '1', renglon: 1 }, kepler_factor: '24' as never }] }),
      // Fuera de rango: 1e13 no cabe en kepler_factor numeric(18,6) (era un 500); 0.00001 se redondea a casi nada.
      dto({ lines: [{ concepto: 1, oc_line: { subtipo: '1', folio: '1', renglon: 1 }, kepler_factor: 1e13 }] }),
      dto({ lines: [{ concepto: 1, oc_line: { subtipo: '1', folio: '1', renglon: 1 }, kepler_factor: 0.00001 }] }),
      dto({ lines: Array.from({ length: 501 }, (_, i) => ({ concepto: i + 1, oc_line: null })) }),
    ];
    for (const malo of malos) {
      const { run, s } = nuevo(abierto);
      await expect(s.confirmar({ userId: 'u', username: 'x' }, malo)).rejects.toMatchObject({ status: 400 });
      expect(run).not.toHaveBeenCalled();
    }
    for (const [u, suc, p] of [['x', '08', null], [UUID, '8', null], [UUID, '08', "C1'; --"]]) {
      const { run, s } = nuevo(abierto);
      await expect(s.propuesta(u, suc, p)).rejects.toMatchObject({ status: 400 });
      expect(run).not.toHaveBeenCalled();
    }
    const { run, s } = nuevo(abierto);
    await expect(s.cancelar({ userId: 'u', username: 'x' }, UUID, { reason: 'corto' })).rejects.toMatchObject({ status: 400 });
    // Cinco emojis: 10 unidades UTF-16 para JS, 5 caracteres para el CHECK de la base. Antes pasaba aquí y era un 500 allá.
    await expect(s.cancelar({ userId: 'u', username: 'x' }, UUID, { reason: '👍👍👍👍👍' })).rejects.toMatchObject({ status: 400 });
    await expect(s.ver('no-es-uuid')).rejects.toMatchObject({ status: 400 });
    // [PQ.151] la lista, evaluar y el XML: la misma revisión antes de la base.
    for (const [suc, p] of [['8', 'PRV01'], ['08', ''], ['08', "C1'; --"], [null, 'PRV01']]) await expect(s.facturas(suc, p)).rejects.toMatchObject({ status: 400 });
    await expect(s.evaluar(dto({ uuid: 'x' }))).rejects.toMatchObject({ status: 400 });
    await expect(s.evaluar(dto({ lines: [{ concepto: 1, oc_line: { subtipo: '1', folio: '1', renglon: 1 }, kepler_factor: 1e13 }] }))).rejects.toMatchObject({ status: 400 });
    await expect(s.xml('x', '08', 'PRV01')).rejects.toMatchObject({ status: 400 });
    await expect(s.xml(UUID, '8', 'PRV01')).rejects.toMatchObject({ status: 400 });
    await expect(s.xml(UUID, '08', '')).rejects.toMatchObject({ status: 400 });   // sin proveedor no hay XML (revisión del PR)
    expect(run).not.toHaveBeenCalled();
  });

  it('confirmar pregunta si puede ESCRIBIR en la sucursal; proponer, si puede VERLA', async () => {
    const sc = { assertCanRead: vi.fn(async () => undefined), assertCanWrite: vi.fn(async () => undefined) };
    const { s } = nuevo(sc);
    await s.confirmar({ userId: 'u', username: 'x' }, dto());
    expect(sc.assertCanWrite).toHaveBeenCalledWith('warehouse', '08');
    await s.propuesta(UUID, '08', '');
    expect(sc.assertCanRead).toHaveBeenCalledWith('warehouse', '08');
    // [PQ.151] evaluar no escribe: basta con VER (quien sólo ve, ve el resultado y no puede confirmarlo).
    sc.assertCanWrite.mockClear();
    for (const llamar of [() => s.evaluar(dto({ sucursal: '07' })), () => s.facturas('06', 'PRV01'), () => s.xml(UUID, '05', 'PRV01')]) await llamar();
    expect(sc.assertCanRead.mock.calls.slice(-3)).toEqual([['warehouse', '07'], ['warehouse', '06'], ['warehouse', '05']]);
    expect(sc.assertCanWrite).not.toHaveBeenCalled();
  });

  it('PRUEBA NEGATIVA: fuera de alcance no llega a la base', async () => {
    const fuera = { assertCanRead: async () => { throw new ForbiddenException('fuera'); }, assertCanWrite: async () => { throw new ForbiddenException('fuera'); } };
    const { run, s } = nuevo(fuera);
    await expect(s.confirmar({ userId: 'u', username: 'x' }, dto())).rejects.toMatchObject({ status: 403 });
    await expect(s.propuesta(UUID, '08', null)).rejects.toMatchObject({ status: 403 });
    await expect(s.facturas('08', 'PRV01')).rejects.toMatchObject({ status: 403 });
    await expect(s.evaluar(dto())).rejects.toMatchObject({ status: 403 });
    await expect(s.xml(UUID, '08', 'PRV01')).rejects.toMatchObject({ status: 403 });
    expect(run).not.toHaveBeenCalled();
  });
});
