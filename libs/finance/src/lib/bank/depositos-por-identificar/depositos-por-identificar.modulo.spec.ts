import 'reflect-metadata';
import { ANY_PERMISSIONS_KEY, Permission } from '@megadulces/platform-core';

import { FinanceBankModule } from '../finance-bank.module';
import { DepositosPorIdentificarController, quienEs } from './depositos-por-identificar.controller';
import { DepositosPorIdentificarService, destinoDe, mismaRespuesta } from './depositos-por-identificar.service';

/** `[CSU.51]` R1 — El módulo, sus permisos y lo que se valida antes de tocar la base. */
const meta = (k: string): unknown[] => Reflect.getMetadata(k, FinanceBankModule) ?? [];
const ID = '00000000-0000-0000-0000-0000000c51a1';
const { FINANCE_BANK_IDENTIFICAR_TIENDAS: TIENDAS, FINANCE_BANK_IDENTIFICAR_CLIENTES: CLIENTES, FINANCE_BANK_IDENTIFICAR_RESTO: RESTO } = Permission;

describe('[CSU.51] depósitos por identificar en FinanceBankModule', () => {
  it('declara el controlador y el servicio, con sus dependencias', () => {
    expect(meta('controllers')).toContain(DepositosPorIdentificarController);
    expect(meta('providers')).toContain(DepositosPorIdentificarService);
    expect([DepositosPorIdentificarService.length, DepositosPorIdentificarController.length]).toEqual([2, 1]);
  });
  it('todas las rutas piden una de las tres llaves; buscar clientes y por importe, sólo quien lleva clientes', () => {
    const P = DepositosPorIdentificarController.prototype;
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, DepositosPorIdentificarController)).toEqual([TIENDAS, CLIENTES, RESTO]);
    for (const m of [P.porImporte, P.clientes]) expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, m)).toEqual([CLIENTES, RESTO]);
    for (const m of [P.lista, P.identificados, P.identificar, P.pasar, P.deshacer]) expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, m)).toBeUndefined();
  });
  it('quién es y qué listas le tocan sale de la sesión revisada', () => {
    expect(quienEs({ user: { sub: ID, full_name: 'Ana', permissions: { [TIENDAS]: true } } })).toEqual({ id: ID, nombre: 'Ana', colas: ['tiendas'] });
    expect(quienEs({ user: { id: 'no-es-uuid', username: 'ana', permissions: { [CLIENTES]: true, [TIENDAS]: false } } })).toEqual({ id: null, nombre: 'ana', colas: ['telemarketing'] });
    expect(quienEs({ user: { id: ID, username: 'jefe', permissions: {}, roles_frescos: ['superadmin'] } }).colas).toEqual(['tiendas', 'telemarketing', 'tesoreria']);
    expect(quienEs({}).colas).toEqual([]);
  });
});

describe('[CSU.51] lo que se valida antes de leer', () => {
  const svc = new DepositosPorIdentificarService({ run: () => { throw new Error('no debía leer'); } } as never, { requireTenantId: () => 't' } as never);
  const ana = { id: ID, nombre: 'Ana', colas: ['tiendas' as const] };
  const tienda = { tipo: 'tienda' as const, sucursal: '06', dias: [{ dia_venta: '2026-12-03' }] };
  it('el rango: en orden, de fechas que existen, y hasta 62 días', async () => {
    await expect(svc.lista(ana, { desde: '2026-12-10', hasta: '2026-12-01' })).rejects.toThrow('más vieja');
    await expect(svc.lista(ana, { desde: '2026-02-31', hasta: '2026-12-01' })).rejects.toThrow('más vieja');
    await expect(svc.identificados(ana, { desde: '2026-01-01', hasta: '2026-12-01' })).rejects.toThrow('62 días');
  });
  it('la lista existe y es suya', async () => {
    await expect(svc.lista(ana, { cola: 'otra' })).rejects.toThrow('no existe');
    await expect(svc.lista(ana, { cola: 'tesoreria' })).rejects.toThrow('no es tuya');
    await expect(svc.porImporte(ana, '100')).rejects.toThrow('clientes');
  });
  it('depósitos: al menos uno, hasta 200, y se corrige uno a la vez', async () => {
    const muchos = Array.from({ length: 201 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`);
    await expect(svc.identificar(ana, { ids: [], respuesta: tienda })).rejects.toThrow('al menos un');
    await expect(svc.identificar(ana, { ids: ['1; DROP TABLE'], respuesta: tienda })).rejects.toThrow('al menos un');
    await expect(svc.identificar(ana, { ids: muchos, respuesta: tienda })).rejects.toThrow('200');
    await expect(svc.identificar(ana, { ids: muchos.slice(0, 2), respuesta: tienda, corrige: null })).rejects.toThrow('a la vez');
    await expect(svc.pasar(ana, { ids: muchos.slice(0, 1), a: 'credito' as never })).rejects.toThrow('a quién');
  });
  it('buscar un cliente con menos de dos letras no va a la base', async () => {
    await expect(svc.clientes(' a ')).resolves.toEqual([]);
  });
});

describe('[CSU.51] la respuesta de la pantalla', () => {
  it('con un solo día la venta es el depósito entero; con varios, lo que se escribió', () => {
    expect(destinoDe({ tipo: 'tienda', sucursal: '06', dias: [{ dia_venta: '2026-12-03', importe: 5 }] }, 1000)).toMatchObject({ partes: [{ importe: 1000 }] });
    expect(destinoDe({ tipo: 'tienda', sucursal: '06', dias: [{ dia_venta: '2026-12-03', importe: 5 }, { dia_venta: '2026-12-02' }] }, 1000)).toMatchObject({ partes: [{ importe: 5 }, { importe: 0 }] });
  });
  it('la misma respuesta es la misma aunque venga en otro orden', () => {
    const a = destinoDe({ tipo: 'tienda', sucursal: '06', dias: [{ dia_venta: '2026-12-03', importe: 5 }, { dia_venta: '2026-12-02', importe: 6 }] }, 11);
    const b = destinoDe({ tipo: 'tienda', sucursal: '06', dias: [{ dia_venta: '2026-12-02', importe: 6 }, { dia_venta: '2026-12-03', importe: 5 }] }, 11);
    expect(mismaRespuesta(a, b)).toBe(true);
    expect(mismaRespuesta(a, destinoDe({ tipo: 'tienda', sucursal: '08', dias: [{ dia_venta: '2026-12-02', importe: 6 }, { dia_venta: '2026-12-03', importe: 5 }] }, 11))).toBe(false);
    expect(mismaRespuesta(a, { tipo: 'cliente', sucursal: '06', cliente: 'C9001' })).toBe(false);
  });
});
