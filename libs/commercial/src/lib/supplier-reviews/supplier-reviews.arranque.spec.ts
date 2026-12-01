import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { SUPPLIER_BALANCE_PORT } from '@megadulces/contracts';
import { Permission } from '@megadulces/platform-core';
import { RevisionError } from './supplier-reviews.domain';
import { SupplierReviewsController } from './supplier-reviews.controller';
import { SupplierReviewsModule } from './supplier-reviews.module';
import { SupplierReviewsService, traducir } from './supplier-reviews.service';

/**
 * `[PQ.3.9]` C2 — que compile no es que arranque (`#414`): vitest no emite `design:paramtypes`, así que el grafo se lee de
 * los decoradores y cada ruta se verifica por su metadata (método, camino y llave). El `design:paramtypes` real lo lee
 * `database/tests/test-newdb-pq3-9-revision-api.js` (ts-node con `emitDecoratorMetadata`).
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];
const clavesDe = (h: object): unknown[] => Reflect.getMetadataKeys(h).flatMap((k) => [Reflect.getMetadata(k, h)].flat());

describe('[PQ.3.9] el módulo de Revisión arranca', () => {
  it('servicio con 3 dependencias (TenantKnex, TenantContext y el puerto de saldo, OPCIONAL por su token) y controlador con 1', () => {
    expect(SupplierReviewsService.length).toBe(3);
    expect(SupplierReviewsController.length).toBe(1);
    expect(meta<{ index: number; param: string }>('self:paramtypes', SupplierReviewsService)).toContainEqual({ index: 2, param: SUPPLIER_BALANCE_PORT });
    expect(meta<number>('optional:paramtypes', SupplierReviewsService)).toContain(2);
  });

  it('controlador y servicio registrados en su módulo', () => {
    expect(meta('controllers', SupplierReviewsModule)).toContain(SupplierReviewsController);
    expect(meta('providers', SupplierReviewsModule)).toContain(SupplierReviewsService);
  });

  it('todo cuelga de compras/proveedores/revision', () => {
    expect(Reflect.getMetadata(PATH_METADATA, SupplierReviewsController)).toBe('compras/proveedores/revision');
  });
});

describe('[PQ.3.9] cada ruta con su método, su camino y su llave (sin llaves nuevas)', () => {
  const P = SupplierReviewsController.prototype as unknown as Record<string, object>;
  const LEER: [string, RequestMethod, string][] = [
    ['lista', RequestMethod.GET, '/'],
    ['ficha', RequestMethod.GET, ':codigo'],
    // [PQ.3.30] El lado venta de la ficha: las mismas llaves que la ficha (sin llaves nuevas).
    ['venta', RequestMethod.GET, ':codigo/venta'],
  ];

  it.each(LEER)('%s: %s %s, con ver o agendar Citas', (h, metodo, camino) => {
    expect(Reflect.getMetadata(METHOD_METADATA, P[h])).toBe(metodo);
    expect(Reflect.getMetadata(PATH_METADATA, P[h])).toBe(camino);
    const v = clavesDe(P[h]);
    expect(v).toContain(Permission.COMPRAS_CITAS_VER);
    expect(v).toContain(Permission.COMPRAS_CITAS_AGENDAR);
  });

  it('fijar: PUT :codigo/periodicidad, SÓLO con la llave del ciclo (DC10: la gerencia de compras)', () => {
    expect(Reflect.getMetadata(METHOD_METADATA, P['fijar'])).toBe(RequestMethod.PUT);
    expect(Reflect.getMetadata(PATH_METADATA, P['fijar'])).toBe(':codigo/periodicidad');
    const v = clavesDe(P['fijar']);
    expect(v).toContain(Permission.COMPRAS_CALENDARIO_CICLO);
    expect(v).not.toContain(Permission.COMPRAS_CITAS_VER);
    expect(v).not.toContain(Permission.COMPRAS_CITAS_AGENDAR);
  });

  it('las cuatro rutas, ni una más (una ruta nueva entra a esta lista con su llave)', () => {
    const conRuta = Object.getOwnPropertyNames(SupplierReviewsController.prototype)
      .filter((k) => k !== 'constructor' && Reflect.getMetadata(METHOD_METADATA, P[k]) !== undefined);
    expect(conRuta.sort()).toEqual(['ficha', 'fijar', 'lista', 'venta']);
  });

  it('PRUEBA NEGATIVA: un método sin decorador no lleva ninguna llave', () => {
    class Desnudo { fijar(): void { /* nada */ } }
    const v = clavesDe(Desnudo.prototype.fijar);
    expect(v).not.toContain(Permission.COMPRAS_CALENDARIO_CICLO);
    expect(v).not.toContain(Permission.COMPRAS_CITAS_VER);
  });
});

describe('[PQ.3.9] los errores llegan a la pantalla con su código y su mensaje', () => {
  const status = (e: unknown) => { try { traducir(e); } catch (x) { return (x as { getStatus?: () => number }).getStatus?.() ?? 'crudo'; } return 'nada'; };
  it('no encontrada → 404 · inválida → 400; lo demás pasa tal cual', () => {
    expect(status(new RevisionError('no_encontrada', 'x'))).toBe(404);
    expect(status(new RevisionError('invalida', 'x'))).toBe(400);
    expect(status(new Error('base caída'))).toBe('crudo');
  });

  it('sin usuario en la sesión, fijar da 400 y no llega al servicio (no se adivina quién escribe)', () => {
    const service = { fijar: vi.fn() };
    const c = new SupplierReviewsController(service as never);
    expect(() => c.fijar('CB025', { period: 'year' }, {})).toThrow(/No sabemos quién eres/);
    expect(() => c.fijar('CB025', { period: 'year' }, { user: { sub: '' } })).toThrow(/No sabemos quién eres/);
    expect(service.fijar).not.toHaveBeenCalled();
  });

  it('con usuario, el servicio recibe quién escribe, la clave y el cuerpo', async () => {
    const service = { fijar: vi.fn(async () => ({ supplier_code: 'CB025', fijada: 'year', nota: null })) };
    const c = new SupplierReviewsController(service as never);
    await c.fijar('CB025', { period: 'year' }, { user: { sub: 'u-1', username: 'ana' } });
    expect(service.fijar).toHaveBeenCalledWith({ userId: 'u-1', username: 'ana' }, 'CB025', { period: 'year' });
  });
});
