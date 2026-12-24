import 'reflect-metadata';
import { BadRequestException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ANY_PERMISSIONS_KEY, PERMISSIONS_KEY, Permission } from '@megadulces/platform-core';
import {
  CANCELACION_MOTIVO_MIN, CANCELADA_EN_KEPLER_DESDE_LA_SUITE, CANCELADA_POR_QUIEN_AUTORIZA, CANCELADA_POR_QUIEN_LA_PIDIO, sqlEsCancelada,
} from '@megadulces/contracts';

import { FinanceExpenseProofsModule } from '../finance-expense-proofs.module';
import { CancelacionSolicitudController } from './cancelacion-solicitud.controller';
import { CancelacionSolicitudService } from './cancelacion-solicitud.service';
import { cancelacionDelVale, type RegistroCancelacion, type ValeLeidoParaCancelar } from './cancelacion-solicitud.lectura';
import { SOLICITUD_CANCELADA_DESDE_LA_SUITE, SOLICITUD_CANCELAR_MOTIVO_MIN } from './solicitud-kepler.cancelacion';

/**
 * `[PGP.122.23]` Cancelar la solicitud desde «Mis gastos». Que compile no es que arranque (#414): vitest no emite
 * `design:paramtypes`, así que el grafo se lee del módulo y de la aridad, y cada ruta por la metadata que lee `RolesGuard`.
 * Lo que escribe se prueba contra Postgres real en `database/tests/test-newdb-cancelacion-solicitud.js`.
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];
const proto = CancelacionSolicitudController.prototype as unknown as Record<string, object>;
const metodos = Object.getOwnPropertyNames(CancelacionSolicitudController.prototype).filter((m) => m !== 'constructor' && typeof proto[m] === 'function');
const todas = (m: string): string[] => Reflect.getMetadata(PERMISSIONS_KEY, proto[m]) ?? [];
const alguna = (m: string): string[] => Reflect.getMetadata(ANY_PERMISSIONS_KEY, proto[m]) ?? [];

describe('[PGP.122.23] el módulo arranca con la cancelación', () => {
  it('controlador con 1 dependencia; servicio con 6 (tenant, contexto, identidad, la F3, el aviso opcional y, [PGP.265], el adaptador del gasto opcional)', () => {
    expect(CancelacionSolicitudController.length).toBe(1);
    expect(CancelacionSolicitudService.length).toBe(6);
  });
  it('el módulo declara el controlador y el servicio', () => {
    expect(meta('controllers', FinanceExpenseProofsModule)).toContain(CancelacionSolicitudController);
    expect(meta('providers', FinanceExpenseProofsModule)).toContain(CancelacionSolicitudService);
  });
  it('PRUEBA NEGATIVA: un módulo sin el servicio no lo tiene (la comprobación de arriba sí mira)', () => {
    class SinServicio {}
    Reflect.defineMetadata('providers', [], SinServicio);
    expect(meta('providers', SinServicio)).not.toContain(CancelacionSolicitudService);
  });
  it('sólo el aviso y el adaptador del gasto ([PGP.265]) son opcionales: son los dos últimos; el aviso va por su token', () => {
    const opcionales = Reflect.getMetadata('optional:paramtypes', CancelacionSolicitudService) as number[] | undefined;
    expect([...(opcionales ?? [])].sort()).toEqual([4, 5]);
    const inyectados = Reflect.getMetadata('self:paramtypes', CancelacionSolicitudService) as { index: number }[] | undefined;
    expect(inyectados?.map((x) => x.index)).toEqual([4]);
  });
});

describe('[PGP.122.23] las rutas y sus llaves', () => {
  it('cuatro rutas bajo finance/expenses/cancelaciones (ruta propia: no la come el GET :id de proofs)', () => {
    expect(Reflect.getMetadata(PATH_METADATA, CancelacionSolicitudController)).toBe('finance/expenses/cancelaciones');
    expect([...metodos].sort()).toEqual(['cancelarDesdeAprobacion', 'decidir', 'lista', 'pedir']);
    expect(Reflect.getMetadata(PATH_METADATA, proto.cancelarDesdeAprobacion)).toBe('desde-aprobacion');
    expect(Reflect.getMetadata(METHOD_METADATA, proto.cancelarDesdeAprobacion)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(PATH_METADATA, proto.pedir)).toBe('/');
    expect(Reflect.getMetadata(METHOD_METADATA, proto.pedir)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(PATH_METADATA, proto.lista)).toBe('/');
    expect(Reflect.getMetadata(METHOD_METADATA, proto.lista)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(PATH_METADATA, proto.decidir)).toBe(':id/decidir');
    expect(Reflect.getMetadata(METHOD_METADATA, proto.decidir)).toBe(RequestMethod.POST);
  });
  it('pedir entra con cualquiera de las llaves de gastos (la cerradura de verdad es la del servicio: el vale es tuyo)', () => {
    expect(todas('pedir')).toEqual([]);
    expect([...alguna('pedir')].sort()).toEqual([Permission.FINANCE_EXPENSES_CAPTURAR, Permission.FINANCE_EXPENSES_COMPROBAR, Permission.FINANCE_EXPENSES_VER].sort());
  });
  it('ver la lista, decidir y cancelar desde Aprobación piden la llave que ya firma gastos (COMPROBAR), sin clave nueva (regla 20)', () => {
    for (const m of ['lista', 'decidir', 'cancelarDesdeAprobacion']) {
      expect(todas(m)).toEqual([Permission.FINANCE_EXPENSES_COMPROBAR]);
      expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, proto[m])).toBeUndefined();
    }
  });
  it('❌ quien sólo ve gastos no decide (lo que hace RolesGuard: todas las llaves de la ruta)', () => {
    const entra = (m: string, tiene: string[]) => todas(m).every((k) => tiene.includes(k)) && (!alguna(m).length || alguna(m).some((k) => tiene.includes(k)));
    expect(metodos.filter((m) => entra(m, [Permission.FINANCE_EXPENSES_VER]))).toEqual(['pedir']);
    expect(metodos.filter((m) => entra(m, [])).length).toBe(0);
    expect([...metodos.filter((m) => entra(m, [Permission.FINANCE_EXPENSES_COMPROBAR]))].sort()).toEqual(['cancelarDesdeAprobacion', 'decidir', 'lista', 'pedir']);
  });
});

describe('[PGP.122.23] el contrato y la F3 dicen lo mismo', () => {
  it('el prefijo de la cancelada en Kepler es el que escribe la F3 (si cambia uno, el filtro de «Mis gastos» la pierde)', () => {
    expect(CANCELADA_EN_KEPLER_DESDE_LA_SUITE).toBe(SOLICITUD_CANCELADA_DESDE_LA_SUITE);
  });
  it('el motivo mínimo es el de la F3 (si no, la pantalla acepta uno que la F3 rechaza al autorizar)', () => {
    expect(CANCELACION_MOTIVO_MIN).toBe(SOLICITUD_CANCELAR_MOTIVO_MIN);
  });
  it('lo que escribe la F3 lo reconoce el filtro SQL (mismo texto, mismo inicio)', () => {
    expect(sqlEsCancelada('x')).toContain(SOLICITUD_CANCELADA_DESDE_LA_SUITE);
  });
});

// ── El lector ────────────────────────────────────────────────────────────────────────────────────
const YO = { username: 'tania_sanchez', full_name: 'Tania Sánchez' };
const vale = (over: Partial<ValeLeidoParaCancelar> = {}): ValeLeidoParaCancelar => ({
  id: 'v1', status: 'recibida', origen: 'solicitud', folio_solicitud: null, kepler_request_status: null, created_by: 'tania_sanchez',
  kepler_expense_status: null, kepler_expense_folio: null, sucursal: '05', proveedor: 'GASOLINERA', importe: 500,
  motivo_rechazo: null, validated_by: null, validated_at: null, aprobado_por: null, ...over,
});
const registro = (over: Partial<RegistroCancelacion> = {}): RegistroCancelacion => ({
  id: 'a1', proof_id: 'v1', estado: 'pending_approval', motivo: 'Ya no se hizo el viaje', pidio: 'Tania Sánchez', camino: 'autorizacion',
  created_at: '2026-12-08T10:00:00Z', decided_by: null, decided_at: null, executed_at: null, resultado: null, ...over,
});

describe('[PGP.122.23] lo que «Mis gastos» dice de la cancelación de cada vale', () => {
  it('sin firmar y sin Kepler: se le ofrece cancelar en el acto', () => {
    const c = cancelacionDelVale(vale(), [], YO);
    expect(c.camino).toBe('automatica');
    expect(c.porque_no).toBeNull();
    expect(c.cancelada).toBeNull();
  });
  it('firmada: se le ofrece PEDIR la cancelación', () => {
    expect(cancelacionDelVale(vale({ status: 'aprobada', folio_solicitud: '0000635', kepler_request_status: 'seen_in_ods' }), [], YO).camino).toBe('autorizacion');
  });
  it('a otro no se le ofrece (y no se le explica: en su panel sería ruido)', () => {
    const c = cancelacionDelVale(vale(), [], { username: 'juan_perez', full_name: 'Juan Pérez' });
    expect(c.camino).toBeNull();
    expect(c.porque_no).toBeNull();
  });
  it('la capturada en Kepler dice dónde se cancela', () => {
    const c = cancelacionDelVale(vale({ origen: 'kepler' }), [], YO);
    expect(c.camino).toBeNull();
    expect(c.porque_no).toMatch(/se cancela en Kepler/);
  });
  it('un vale ya cerrado (rechazo normal) no lleva «por qué no»', () => {
    expect(cancelacionDelVale(vale({ status: 'rechazada', motivo_rechazo: 'Falta la factura' }), [], YO).porque_no).toBeNull();
  });
  it('pedir la de una con comprobación viva avisa antes; la automática no', () => {
    const viva = vale({ status: 'validada', folio_solicitud: '0000635', kepler_request_status: 'seen_in_ods', kepler_expense_status: 'seen_in_ods', kepler_expense_folio: '0010009' });
    expect(cancelacionDelVale(viva, [], YO).aviso).toMatch(/comprobación 0010009/);
    expect(cancelacionDelVale(vale(), [], YO).aviso).toBeNull();
  });
  it('pedida: se ve la petición y no se ofrece pedirla otra vez (sin «por qué no»: ya la pidió)', () => {
    const c = cancelacionDelVale(vale({ status: 'aprobada' }), [registro()], YO);
    expect(c.pedida?.id).toBe('a1');
    expect(c.camino).toBeNull();
    expect(c.porque_no).toBeNull();
  });
  it('no autorizada: se dice con su nota, y se puede volver a pedir', () => {
    const c = cancelacionDelVale(vale({ status: 'aprobada', folio_solicitud: '0000635', kepler_request_status: 'seen_in_ods' }),
      [registro({ estado: 'rejected', decided_by: 'Maria G', decided_at: '2026-12-08T11:00:00Z', resultado: 'Ya se pagó' })], YO);
    expect(c.negada).toEqual({ nota: 'Ya se pagó', por: 'Maria G', at: '2026-12-08T11:00:00.000Z' });
    expect(c.camino).toBe('autorizacion');
  });
  it('una negada vieja no tapa una petición nueva', () => {
    const c = cancelacionDelVale(vale({ status: 'aprobada' }), [registro({ id: 'a0', estado: 'rejected' }), registro({ id: 'a2' })], YO);
    expect(c.negada).toBeNull();
    expect(c.pedida?.id).toBe('a2');
  });
  it('cancelada sola: automática, sin quien autorizó', () => {
    const c = cancelacionDelVale(vale({ status: 'rechazada', motivo_rechazo: `${CANCELADA_POR_QUIEN_LA_PIDIO}: Ya no se hizo el viaje` }),
      [registro({ estado: 'executed', camino: 'automatica', executed_at: '2026-12-08T10:00:00Z' })], YO);
    expect(c.cancelada).toEqual({ motivo: 'Ya no se hizo el viaje', at: '2026-12-08T10:00:00.000Z', automatica: true, autorizo: null });
    expect(c.camino).toBeNull();
  });
  it('cancelada con autorización: dice quién la autorizó', () => {
    const c = cancelacionDelVale(vale({ status: 'rechazada' }),
      [registro({ estado: 'executed', decided_by: 'Maria G', decided_at: '2026-12-08T11:00:00Z', executed_at: '2026-12-08T11:00:00Z' })], YO);
    expect(c.cancelada?.automatica).toBe(false);
    expect(c.cancelada?.autorizo).toBe('Maria G');
  });
  it('cancelada en Kepler por Tesorería con la F3 (sin registro aquí): se reconoce por el motivo', () => {
    const c = cancelacionDelVale(vale({ status: 'rechazada', motivo_rechazo: `${SOLICITUD_CANCELADA_DESDE_LA_SUITE}: duplicada`, validated_by: 'Maria G', validated_at: '2026-12-01T09:00:00Z' }), [], YO);
    expect(c.cancelada).toEqual({ motivo: 'duplicada', at: '2026-12-01T09:00:00.000Z', automatica: false, autorizo: 'Maria G' });
  });
  it('DS76: la que canceló quien autoriza dice quién, y no se ofrece nada más', () => {
    const c = cancelacionDelVale(vale({ status: 'rechazada', motivo_rechazo: `${CANCELADA_POR_QUIEN_AUTORIZA}: Se compró en otro lado` }),
      [registro({ estado: 'executed', camino: 'quien_autoriza', pidio: 'Maria G', decided_by: 'Maria G', decided_at: '2026-12-08T11:00:00Z', executed_at: '2026-12-08T11:00:00Z' })], YO);
    expect(c.cancelada).toEqual({ motivo: 'Ya no se hizo el viaje', at: '2026-12-08T11:00:00.000Z', automatica: false, autorizo: 'Maria G', por_quien_autoriza: true });
    expect(c.camino).toBeNull();
  });
  it('DS76: sin su registro, se reconoce por el inicio del motivo', () => {
    const c = cancelacionDelVale(vale({ status: 'rechazada', motivo_rechazo: `${CANCELADA_POR_QUIEN_AUTORIZA}: Se compró en otro lado`, validated_by: 'Maria G', validated_at: '2026-12-08T11:00:00Z' }), [], YO);
    expect(c.cancelada).toEqual({ motivo: 'Se compró en otro lado', at: '2026-12-08T11:00:00.000Z', automatica: false, autorizo: 'Maria G', por_quien_autoriza: true });
  });
  it('⛔ un rechazo normal NO es cancelada, aunque kepler_request_status diga cancelled (el rechazo también lo deja así)', () => {
    const c = cancelacionDelVale(vale({ status: 'rechazada', kepler_request_status: 'cancelled', motivo_rechazo: 'Falta la factura' }), [], YO);
    expect(c.cancelada).toBeNull();
    expect(c.camino).toBeNull();
  });
  it('los registros de OTRO vale no cuentan', () => {
    const c = cancelacionDelVale(vale(), [registro({ proof_id: 'v2' })], YO);
    expect(c.pedida).toBeNull();
    expect(c.camino).toBe('automatica');
  });
});

// ── Lo que el servicio rechaza ANTES de leer o escribir nada ────────────────────────────────────
describe('[PGP.122.23] el servicio rechaza antes de tocar la base', () => {
  const nuevo = () => {
    const tk = { run: vi.fn(async () => { throw new Error('no debió tocar la base'); }) };
    const ctx = { requireTenantId: vi.fn(() => 't') };
    const vales = { identidadDe: vi.fn(async (q: unknown) => q) };
    const solicitudes = { cancelarEnKepler: vi.fn() };
    return { svc: new CancelacionSolicitudService(tk as never, ctx as never, vales as never, solicitudes as never), tk, solicitudes };
  };
  const UUID = '0b5d6f3e-1c2a-4b8e-9f00-123456789abc';

  it('vale mal formado → 400', async () => {
    const { svc, tk } = nuevo();
    await expect(svc.pedir('no-es-uuid', 'Ya no se hizo el viaje', YO)).rejects.toBeInstanceOf(BadRequestException);
    expect(tk.run).not.toHaveBeenCalled();
  });
  it(`motivo de menos de ${CANCELACION_MOTIVO_MIN} letras → 400`, async () => {
    const { svc, tk } = nuevo();
    await expect(svc.pedir(UUID, 'corto', YO)).rejects.toBeInstanceOf(BadRequestException);
    expect(tk.run).not.toHaveBeenCalled();
  });
  it('cancelación mal formada → 400, y la F3 no se llama', async () => {
    const { svc, tk, solicitudes } = nuevo();
    await expect(svc.decidir('x', true, null, YO)).rejects.toBeInstanceOf(BadRequestException);
    expect(tk.run).not.toHaveBeenCalled();
    expect(solicitudes.cancelarEnKepler).not.toHaveBeenCalled();
  });
  it('DS76: desde Aprobación, vale mal formado o motivo corto → 400 sin tocar la base ni Kepler', async () => {
    const { svc, tk, solicitudes } = nuevo();
    await expect(svc.cancelarDesdeAprobacion('no-es-uuid', 'Se compró en otro lado', YO)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.cancelarDesdeAprobacion(UUID, 'corto', YO)).rejects.toBeInstanceOf(BadRequestException);
    expect(tk.run).not.toHaveBeenCalled();
    expect(solicitudes.cancelarEnKepler).not.toHaveBeenCalled();
  });
});
