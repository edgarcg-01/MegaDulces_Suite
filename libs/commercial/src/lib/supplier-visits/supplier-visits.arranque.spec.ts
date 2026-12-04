import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Permission } from '@megadulces/platform-core';
import { CitasError } from '../supplier-meetings/supplier-meetings.domain';
import { SupplierMeetingInvitationsService } from '../supplier-meetings/supplier-meetings.invitacion.service';
import { SupplierMeetingsModule } from '../supplier-meetings/supplier-meetings.module';
import { VisitasError } from './supplier-visits.domain';
import { SupplierVisitsController } from './supplier-visits.controller';
import { SupplierVisitsModule } from './supplier-visits.module';
import { SupplierVisitsService, traducir } from './supplier-visits.service';

/**
 * `[PQ.3.13]` C2 — que compile no es que arranque (`#414`): vitest no emite `design:paramtypes`, así que el grafo se lee
 * de los decoradores y cada ruta se verifica por su metadata (método, camino y llave). El `design:paramtypes` real lo
 * lee `database/tests/test-newdb-pq3-13-visitas-api.js` (ts-node con `emitDecoratorMetadata`).
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];
const clavesDe = (h: object): unknown[] => Reflect.getMetadataKeys(h).flatMap((k) => [Reflect.getMetadata(k, h)].flat());

describe('[PQ.3.13] el módulo de Visitas arranca', () => {
  it('servicio con 3 dependencias (TenantKnex, TenantContext y la invitación, opcional) y controlador con 1', () => {
    expect(SupplierVisitsService.length).toBe(3);
    expect(meta('optional:paramtypes', SupplierVisitsService)).toContain(2);
    expect(SupplierVisitsController.length).toBe(1);
  });

  it('[PQ.3.12.1] la invitación es la de Citas: su módulo la exporta y Visitas lo importa (una sola instancia)', () => {
    expect(meta('imports', SupplierVisitsModule)).toContain(SupplierMeetingsModule);
    expect(meta('exports', SupplierMeetingsModule)).toContain(SupplierMeetingInvitationsService);
    expect(meta('providers', SupplierVisitsModule)).not.toContain(SupplierMeetingInvitationsService);
  });

  it('controlador y servicio registrados en su módulo; todo cuelga de compras/proveedores/visitas', () => {
    expect(meta('controllers', SupplierVisitsModule)).toContain(SupplierVisitsController);
    expect(meta('providers', SupplierVisitsModule)).toContain(SupplierVisitsService);
    expect(Reflect.getMetadata(PATH_METADATA, SupplierVisitsController)).toBe('compras/proveedores/visitas');
  });
});

describe('[PQ.3.13] cada ruta con su método, su camino y su llave (las de Citas, sin llaves nuevas)', () => {
  const P = SupplierVisitsController.prototype as unknown as Record<string, object>;
  const LEER: [string, RequestMethod, string][] = [
    ['lista', RequestMethod.GET, '/'],
    ['horario', RequestMethod.GET, 'horario'],
    ['huecos', RequestMethod.GET, 'huecos'],
    ['contacto', RequestMethod.GET, 'ejecutivo/:codigo'],
  ];
  const AGENDAR: [string, RequestMethod, string][] = [
    ['guardarHorario', RequestMethod.POST, 'horario'],
    ['ofrecer', RequestMethod.POST, '/'],
    ['elegir', RequestMethod.POST, ':id/elegir'],
    ['cancelar', RequestMethod.POST, ':id/cancelar'],
  ];

  it.each(LEER)('%s: %s %s, con ver o agendar', (h, metodo, camino) => {
    expect(Reflect.getMetadata(METHOD_METADATA, P[h])).toBe(metodo);
    expect(Reflect.getMetadata(PATH_METADATA, P[h])).toBe(camino);
    const v = clavesDe(P[h]);
    expect(v).toContain(Permission.COMPRAS_CITAS_VER);
    expect(v).toContain(Permission.COMPRAS_CITAS_AGENDAR);
  });

  it.each(AGENDAR)('%s: %s %s, SÓLO con agendar (Dirección consulta y no escribe)', (h, metodo, camino) => {
    expect(Reflect.getMetadata(METHOD_METADATA, P[h])).toBe(metodo);
    expect(Reflect.getMetadata(PATH_METADATA, P[h])).toBe(camino);
    const v = clavesDe(P[h]);
    expect(v).toContain(Permission.COMPRAS_CITAS_AGENDAR);
    expect(v).not.toContain(Permission.COMPRAS_CITAS_VER);
  });

  it('las ocho rutas, ni una más (una ruta nueva entra a esta lista con su llave)', () => {
    const conRuta = Object.getOwnPropertyNames(SupplierVisitsController.prototype)
      .filter((k) => k !== 'constructor' && Reflect.getMetadata(METHOD_METADATA, P[k]) !== undefined);
    expect(conRuta.sort()).toEqual([...LEER, ...AGENDAR].map(([h]) => h).sort());
  });
});

describe('[PQ.3.13] los errores llegan a la pantalla con su código y su mensaje', () => {
  const status = (e: unknown) => { try { traducir(e); } catch (x) { return (x as { getStatus?: () => number }).getStatus?.() ?? 'crudo'; } return 'nada'; };

  it('los de Visitas y los de Citas (elegir agenda con Citas): 404 · 409 · 400; lo demás pasa tal cual', () => {
    expect(status(new VisitasError('no_encontrada', 'x'))).toBe(404);
    expect(status(new VisitasError('conflicto', 'x'))).toBe(409);
    expect(status(new VisitasError('invalida', 'x'))).toBe(400);
    expect(status(new CitasError('invalida', 'x'))).toBe(400);
    expect(status(new CitasError('conflicto', 'x'))).toBe(409);
    expect(status(new Error('base caída'))).toBe('crudo');
  });

  it('sin usuario en la sesión, 400 y no llega al servicio (no se adivina quién escribe)', () => {
    const service = { lista: vi.fn(), horario: vi.fn(), guardarHorario: vi.fn(), huecos: vi.fn(), ofrecer: vi.fn(), elegir: vi.fn(), cancelar: vi.fn() };
    const c = new SupplierVisitsController(service as never);
    const id = '11111111-1111-4111-8111-111111111111';
    for (const f of [() => c.lista({}), () => c.horario({ user: {} }), () => c.guardarHorario({ rangos: [] }, {}), () => c.huecos({}),
      () => c.ofrecer({} as never, {}), () => c.elegir(id, { slot_id: id }, {}), () => c.cancelar(id, { note: 'x' }, { user: { sub: '' } })]) {
      expect(f).toThrow(/No sabemos quién eres/);
    }
    for (const m of Object.values(service)) expect(m).not.toHaveBeenCalled();
  });
});

describe('[PQ.3.12.1] «Eligió este» manda la invitación de la visita, después de guardarla', () => {
  const ana = { userId: 'U-ANA', username: 'ana' };
  const guardada = { id: 'm9', choques: [], oferta: { id: 'o1' } };
  const ctx = { requireTenantId: () => 'T1' };
  const armar = (elegirEnBase: () => Promise<unknown>, invitaciones?: { despues: ReturnType<typeof vi.fn> }) => {
    const orden: string[] = [];
    const tk = { run: vi.fn(async () => { orden.push('guardar'); return elegirEnBase(); }) };
    if (invitaciones) invitaciones.despues.mockImplementation(async () => { orden.push('invitar'); return { estado: 'sent' }; });
    return { svc: new SupplierVisitsService(tk as never, ctx as never, invitaciones as never), orden };
  };

  it('guarda y DESPUÉS invita, como «agendada» de esa reunión; la respuesta trae lo que pasó con el correo', async () => {
    const inv = { despues: vi.fn() };
    const { svc, orden } = armar(async () => guardada, inv);
    const r = await svc.elegir(ana, 'o1', { slot_id: 's2' });
    expect(orden).toEqual(['guardar', 'invitar']);
    expect(inv.despues).toHaveBeenCalledWith(ana, 'm9', 'agendada');
    expect(r).toEqual({ ...guardada, invitacion: { estado: 'sent' } });
  });

  it('si la visita no se pudo agendar, no se invita a nadie (y el error llega con su código)', async () => {
    const inv = { despues: vi.fn() };
    const { svc } = armar(async () => { throw new VisitasError('conflicto', 'La visita ya quedó agendada: cancélala en Citas.'); }, inv);
    const e = await svc.elegir(ana, 'o1', { slot_id: 's2' }).then(() => null, (x: { getStatus?: () => number }) => x);
    expect(e?.getStatus?.()).toBe(409);
    expect(inv.despues).not.toHaveBeenCalled();
  });

  it('armado a mano sin la invitación (las pruebas contra Postgres): agenda igual, con la invitación en null', async () => {
    const { svc } = armar(async () => guardada);
    expect(await svc.elegir(ana, 'o1', { slot_id: 's2' })).toEqual({ ...guardada, invitacion: null });
  });
});
