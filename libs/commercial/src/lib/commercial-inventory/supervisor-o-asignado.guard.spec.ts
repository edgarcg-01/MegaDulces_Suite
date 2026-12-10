import { ForbiddenException } from '@nestjs/common';
import { Permission, SinGodMode } from '@megadulces/platform-core';
import { SupervisorOAsignadoGuard, ClavesDelPanel } from './supervisor-o-asignado.guard';

/**
 * ⭐⭐ `[ICR.13+13.SUP]` — **Ser el supervisor ASIGNADO a un folio ES la llave para operarlo,
 * y acá se prueba que lo sea SIN dejar de ser un gate.**
 *
 * La decisión (Edgar, 2026-12-08): «abrir folios» y «estar asignado» son actos distintos. El
 * panel ciego del 13+13 —tercer conteo, firma del acta si es capitán— lo abre quien supervisa ESE
 * folio, no sólo quien trae la clave global `SUPERVISAR`; el capitán natural es el encargado de la
 * tienda, cuyo rol no la trae (medido: 4 de 5 líderes de La Piedad quedaban afuera).
 *
 * El riesgo de aflojar es aflojar de más, por eso la mitad del archivo son **negativas**: sin la
 * clave y sin asignación no se pasa; una asignación a OTRO folio, a uno cerrado, o como CONTADOR (no
 * supervisor) tampoco abre el panel.
 *
 * ⚠️ Como `ContarOAsignadoGuard`: el gate lee lo que le PIDIERON (condiciones del WHERE), no sólo el
 * resultado. Si el guard se olvidara del `assignment_role='supervisor'` o del filtro de estado, una
 * prueba que sólo mira el `resolves/rejects` seguiría verde.
 */

type FilaAsignacion = { count_id: string } | undefined;

function knexFalso(fila: FilaAsignacion) {
  const llamadas: { where: any[]; whereIn: any[]; tablas: string[] } = { where: [], whereIn: [], tablas: [] };
  const qb: any = {
    join: () => qb,
    where: (...a: any[]) => { llamadas.where.push(a); return qb; },
    whereIn: (...a: any[]) => { llamadas.whereIn.push(a); return qb; },
    first: async () => fila,
  };
  const knex: any = (tabla: string) => { llamadas.tablas.push(tabla); return qb; };
  return { knex, llamadas };
}

function cacheFalso(permisos: Record<string, boolean>, roles: string[]) {
  return {
    getPermissionsForUser: async () => permisos,
    getRolesForUser: async () => roles,
  } as any;
}

/**
 * Handlers de prueba con sus decoradores aplicados a mano (el transform de las pruebas no compila
 * decoradores), igual que en `contar-o-asignado.guard.spec`. Nest define la metadata sobre la
 * función del handler; el guard la lee con `Reflect.getMetadata(key, getHandler())`.
 */
const Rutas = {
  panelSupOFirma: (): void => undefined, // estado / firmar: SUPERVISAR o FIRMAR_ACTA
  panelSoloSup: (): void => undefined,   // recuento-completo / teorico / board: SUPERVISAR
  panelSinGod: (): void => undefined,    // hipotética: SUPERVISAR + @SinGodMode
};
(ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR, Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA) as any)(
  Rutas, 'panelSupOFirma', { value: Rutas.panelSupOFirma });
(ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR) as any)(
  Rutas, 'panelSoloSup', { value: Rutas.panelSoloSup });
(ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR) as any)(
  Rutas, 'panelSinGod', { value: Rutas.panelSinGod });
(SinGodMode() as any)(Rutas, 'panelSinGod', { value: Rutas.panelSinGod });

function contexto(user: any, params: any = {}, handler: () => void = Rutas.panelSupOFirma, clazz: any = class {}) {
  const request = { user, params };
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => clazz,
    switchToHttp: () => ({ getRequest: () => request }),
    request,
  } as any;
}

const FOLIO = '11111111-2222-3333-4444-555555555555';
// Encargado de tienda: su rol trae ASIGNAR/AJUSTAR/VER, NO SUPERVISAR. El capitán del 13+13.
const LIDER = { sub: 'u-lider', tenant_id: 't-1', role_name: 'encargado_tienda', username: 'ana' };
const SUPER = { sub: 'u-sup', tenant_id: 't-1', role_name: 'supervisor', username: 'beto' };
const DIRECCION = { sub: 'u-dir', tenant_id: 't-1', role_name: 'direccion', username: 'caro' };

const SUPERVISAR = { COMMERCIAL_INVENTORY_SUPERVISAR: true };
const FIRMAR = { COMMERCIAL_INVENTORY_FIRMAR_ACTA: true };
const SIN_NADA = { COMMERCIAL_INVENTORY_VER: true };

describe('ICR.13+13.SUP · la clave de la ruta entra como siempre', () => {
  it('con SUPERVISAR pasa sin consultar asignaciones', async () => {
    const { knex, llamadas } = knexFalso(undefined);
    const guard = new SupervisorOAsignadoGuard(knex, cacheFalso(SUPERVISAR, ['supervisor']));
    await expect(guard.canActivate(contexto(SUPER, { id: FOLIO }, Rutas.panelSoloSup))).resolves.toBe(true);
    expect(llamadas.tablas).toHaveLength(0);
  });

  it('con FIRMAR_ACTA pasa en una ruta que la acepta (estado/firmar)', async () => {
    const { knex, llamadas } = knexFalso(undefined);
    const guard = new SupervisorOAsignadoGuard(knex, cacheFalso(FIRMAR, ['direccion']));
    await expect(guard.canActivate(contexto(DIRECCION, { id: FOLIO }, Rutas.panelSupOFirma))).resolves.toBe(true);
    expect(llamadas.tablas).toHaveLength(0);
  });

  it('⛔ negativa: FIRMAR_ACTA NO abre una ruta de sólo SUPERVISAR (recuento-completo) sin asignación', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new SupervisorOAsignadoGuard(knex, cacheFalso(FIRMAR, ['direccion']));
    await expect(guard.canActivate(contexto(DIRECCION, { id: FOLIO }, Rutas.panelSoloSup)))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('deja los permisos FRESCOS en el request, como hace RolesGuard', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new SupervisorOAsignadoGuard(knex, cacheFalso(SUPERVISAR, ['supervisor']));
    const ctx = contexto({ ...SUPER }, { id: FOLIO }, Rutas.panelSoloSup);
    await guard.canActivate(ctx);
    expect(ctx.request.user.permissions).toEqual(SUPERVISAR);
  });
});

describe('ICR.13+13.SUP · la asignación abre el panel a quien no trae la clave', () => {
  it('el líder asignado como supervisor de ESE folio (en vuelo) entra, y la consulta es la correcta', async () => {
    const { knex, llamadas } = knexFalso({ count_id: FOLIO });
    const guard = new SupervisorOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['encargado_tienda']));
    await expect(guard.canActivate(contexto(LIDER, { id: FOLIO }, Rutas.panelSoloSup))).resolves.toBe(true);
    expect(llamadas.where[0][0]).toMatchObject({
      'a.user_id': 'u-lider',
      'a.tenant_id': 't-1',
      'a.count_id': FOLIO,
      'a.assignment_role': 'supervisor',
    });
    // En vuelo = contando, en revisión o esperando reconciliarse (NO cerrado ni conciliado).
    expect(llamadas.whereIn[0]).toEqual(['c.status', ['counting', 'review', 'ready_to_reconcile']]);
  });
});

describe('ICR.13+13.SUP · negativas — lo que NO abre el panel', () => {
  it('sin clave y sin asignación: 403', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new SupervisorOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['encargado_tienda']));
    await expect(guard.canActivate(contexto(LIDER, { id: FOLIO }, Rutas.panelSoloSup)))
      .rejects.toThrow(/No supervisas este folio/);
  });

  it('asignado a OTRO folio / a uno cerrado: la consulta no devuelve fila, así que 403', async () => {
    const { knex } = knexFalso(undefined); // el filtro de folio y de estado vive en el WHERE
    const guard = new SupervisorOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['encargado_tienda']));
    await expect(guard.canActivate(contexto(LIDER, { id: FOLIO }, Rutas.panelSoloSup)))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('un :id con forma inválida se niega sin mandarlo a Postgres (un uuid basura era un 500)', async () => {
    const { knex, llamadas } = knexFalso({ count_id: FOLIO });
    const guard = new SupervisorOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['encargado_tienda']));
    await expect(guard.canActivate(contexto(LIDER, { id: 'no-es-uuid' }, Rutas.panelSoloSup)))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(llamadas.tablas).toHaveLength(0);
  });

  it('sin usuario en el request: 403 (nunca "pasa porque no sé quién es")', async () => {
    const { knex } = knexFalso({ count_id: FOLIO });
    const guard = new SupervisorOAsignadoGuard(knex, cacheFalso(SIN_NADA, []));
    await expect(guard.canActivate(contexto(undefined, { id: FOLIO }, Rutas.panelSoloSup)))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('sin el cache de permisos (arranque degradado) cae al snapshot del token, no a "deja pasar"', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new SupervisorOAsignadoGuard(knex, undefined);
    // Token sin la clave y sin asignación → sigue negando.
    await expect(guard.canActivate(contexto({ ...LIDER, permissions: SIN_NADA }, { id: FOLIO }, Rutas.panelSoloSup)))
      .rejects.toBeInstanceOf(ForbiddenException);
    // Token CON la clave → pasa, que es el comportamiento de hoy.
    await expect(guard.canActivate(contexto({ ...SUPER, permissions: SUPERVISAR }, { id: FOLIO }, Rutas.panelSoloSup)))
      .resolves.toBe(true);
  });
});

describe('ICR.13+13.SUP · god-mode de plataforma, con la misma regla que RolesGuard', () => {
  it('el admin de plataforma pasa el panel 13+13 (la ruta NO lleva @SinGodMode)', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new SupervisorOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['superadmin']));
    await expect(guard.canActivate(contexto({ ...SUPER, role_name: 'superadmin' }, { id: FOLIO }, Rutas.panelSoloSup)))
      .resolves.toBe(true);
  });

  it('⛔ con @SinGodMode el admin NO pasa (sólo lo conservaría superoot)', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new SupervisorOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['superadmin']));
    await expect(guard.canActivate(contexto({ ...SUPER, role_name: 'superadmin' }, { id: FOLIO }, Rutas.panelSinGod)))
      .rejects.toBeInstanceOf(ForbiddenException);
    // superoot sí, es la llave de emergencia.
    await expect(guard.canActivate(contexto({ ...SUPER, role_name: 'superadmin', username: 'superoot' }, { id: FOLIO }, Rutas.panelSinGod)))
      .resolves.toBe(true);
  });
});
