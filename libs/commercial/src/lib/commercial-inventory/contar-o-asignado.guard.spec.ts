import { ForbiddenException } from '@nestjs/common';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ContarOAsignadoGuard, PapelesDelFolio } from './contar-o-asignado.guard';

/**
 * `[IC.27]` — **La asignación es la llave, y acá se prueba que lo sea SIN dejar de ser un gate.**
 *
 * La decisión (Edgar, 2026-11-24): el equipo de un inventario se arma con cualquier persona
 * activa —promotoras incluidas—, así que contar no puede depender de la clave del puesto.
 * El riesgo obvio de aflojar un permiso es aflojarlo de más, por eso la mitad de este archivo
 * son las **pruebas negativas**: sin clave y sin asignación no se pasa, y una asignación a OTRO
 * folio o a uno cerrado tampoco abre éste.
 *
 * *Cifra: 90 de las 263 personas activas son promotoras y ninguna tiene
 * `COMMERCIAL_INVENTORY_CONTAR` (prod, 2026-11-24). En junio se asignó a contar a dos
 * `promotor_ruta` y no podían abrir su propio folio.*
 */

type FilaAsignacion = { count_id: string } | undefined;

/**
 * Un knex de mentira que **registra lo que se le pidió**. No alcanza con devolver una fila:
 * si el guard se olvidara del `whereIn(status)` o del `user_id`, una prueba que sólo mira el
 * resultado seguiría verde. Acá las condiciones quedan guardadas y se comprueban.
 */
function knexFalso(fila: FilaAsignacion) {
  const llamadas: { where: any[]; whereIn: any[]; andWhere: any[]; tablas: string[] } = {
    where: [], whereIn: [], andWhere: [], tablas: [],
  };
  const qb: any = {
    join: () => qb,
    where: (...a: any[]) => { llamadas.where.push(a); return qb; },
    whereIn: (...a: any[]) => { llamadas.whereIn.push(a); return qb; },
    andWhere: (...a: any[]) => { llamadas.andWhere.push(a); return qb; },
    first: async () => fila,
  };
  const knex: any = (tabla: string) => { llamadas.tablas.push(tabla); return qb; };
  return { knex, llamadas };
}

function contexto(user: any, params: any = {}) {
  const request = { user, params };
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request }),
    request,
  } as any;
}

const CONTADOR = { sub: 'u-1', tenant_id: 't-1', role_name: 'almacenista', username: 'luis' };
const PROMOTORA = { sub: 'u-2', tenant_id: 't-1', role_name: 'promotor', username: 'maria' };

/** Cache de permisos de mentira: devuelve el mapa y los roles que se le digan. */
function cacheFalso(permisos: Record<string, boolean>, roles: string[]) {
  return {
    getPermissionsForUser: async () => permisos,
    getRolesForUser: async () => roles,
  } as any;
}

const CONTAR = { COMMERCIAL_INVENTORY_CONTAR: true };
const SIN_NADA = { COMMERCIAL_INVENTORY_VER: true };

describe('IC.27 · quien trae la clave entra como siempre', () => {
  it('con COMMERCIAL_INVENTORY_CONTAR pasa sin consultar asignaciones', async () => {
    const { knex, llamadas } = knexFalso(undefined);
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(CONTAR, ['almacenista']));
    await expect(guard.canActivate(contexto(CONTADOR, { id: 'f-1' }))).resolves.toBe(true);
    // Si hubiera ido a la base, el `first()` habría devuelto undefined y habría negado.
    expect(llamadas.tablas).toHaveLength(0);
  });

  /**
   * ⛔⛔ `[ICR.M27]` **Esta prueba decía lo contrario hasta el 2026-12-01, y la decisión la dio
   * vuelta.** Edgar, mirando el ensayo: *«en inventarios no existe god mode, sólo para
   * superoot»*. Antes un `superadmin` sin la clave y sin asignación entraba igual; el precio
   * era que el folio **no sabía quién era su contador**, y de esa asignación dependen el
   * reparto de racks y la regla de que la segunda vuelta no caiga en quien hizo la primera.
   * Un superadmin entrando por el atajo rompía el doble conteo sin que nada lo marcara.
   */
  it('⛔ el admin de plataforma YA NO pasa sin clave y sin asignación', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['superadmin']));
    await expect(guard.canActivate(contexto(CONTADOR, { id: 'f-1' }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('`superoot` SÍ pasa: es la única excepción que se conserva', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['superadmin']));
    const llaveMaestra = { ...CONTADOR, username: 'superoot', role_name: 'superadmin' };
    await expect(guard.canActivate(contexto(llaveMaestra, { id: 'f-1' }))).resolves.toBe(true);
  });

  it('un superadmin que SÍ trae la clave sigue entrando (no se le quitó nada ganado)', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(CONTAR, ['superadmin']));
    await expect(guard.canActivate(contexto(CONTADOR, { id: 'f-1' }))).resolves.toBe(true);
  });

  it('deja los permisos FRESCOS en el request, como hace RolesGuard', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(CONTAR, ['almacenista']));
    const ctx = contexto({ ...CONTADOR }, { id: 'f-1' });
    await guard.canActivate(ctx);
    expect(ctx.request.user.permissions).toEqual(CONTAR);
  });
});

describe('IC.27 · la asignación abre la puerta a quien no tiene la clave', () => {
  it('una promotora asignada a ESE folio puede contarlo', async () => {
    const { knex, llamadas } = knexFalso({ count_id: 'f-1' });
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['promotor']));
    await expect(guard.canActivate(contexto(PROMOTORA, { id: '11111111-2222-3333-4444-555555555555' }))).resolves.toBe(true);
    // Y la consulta es la correcta: su user, como contadora, en un folio que se está contando.
    expect(llamadas.where[0][0]).toMatchObject({
      'a.user_id': 'u-2',
      'a.assignment_role': 'counter',
      'a.tenant_id': 't-1',
    });
    expect(llamadas.whereIn[0][1]).toEqual(['counting', 'review']);
    expect(llamadas.andWhere[0]).toEqual(['a.count_id', '11111111-2222-3333-4444-555555555555']);
  });

  it('en las rutas sin :id (mine, resolve) basta con tener UNA asignación viva', async () => {
    const { knex, llamadas } = knexFalso({ count_id: 'f-9' });
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['promotor']));
    await expect(guard.canActivate(contexto(PROMOTORA, {}))).resolves.toBe(true);
    expect(llamadas.andWhere).toHaveLength(0);
  });
});

describe('IC.27 · pruebas negativas — lo que NO abre', () => {
  it('sin clave y sin asignación: 403', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['promotor']));
    await expect(guard.canActivate(contexto(PROMOTORA, { id: '11111111-2222-3333-4444-555555555555' })))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('un folio cerrado no tiene asignación viva, así que tampoco abre', async () => {
    // El filtro de estado vive en la consulta: el folio cerrado no devuelve fila.
    const { knex } = knexFalso(undefined);
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['promotor']));
    await expect(guard.canActivate(contexto(PROMOTORA, { id: '11111111-2222-3333-4444-555555555555' })))
      .rejects.toThrow(/No estás asignado/);
  });

  it('un :id con forma inválida se niega sin mandarlo a Postgres (un uuid basura era un 500)', async () => {
    const { knex, llamadas } = knexFalso({ count_id: 'f-1' });
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['promotor']));
    await expect(guard.canActivate(contexto(PROMOTORA, { id: 'no-es-uuid' })))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(llamadas.tablas).toHaveLength(0);
  });

  it('sin usuario en el request: 403 (nunca "pasa porque no sé quién es")', async () => {
    const { knex } = knexFalso({ count_id: 'f-1' });
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(SIN_NADA, []));
    await expect(guard.canActivate(contexto(undefined))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('sin el cache de permisos (arranque degradado) cae al snapshot del token, no a "deja pasar"', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new ContarOAsignadoGuard(knex, undefined);
    // Token sin la clave y sin asignación → sigue negando.
    await expect(guard.canActivate(contexto({ ...PROMOTORA, permissions: SIN_NADA }, { id: '11111111-2222-3333-4444-555555555555' })))
      .rejects.toBeInstanceOf(ForbiddenException);
    // Token CON la clave → pasa, que es el comportamiento de hoy.
    await expect(guard.canActivate(contexto({ ...CONTADOR, permissions: CONTAR }, { id: '11111111-2222-3333-4444-555555555555' })))
      .resolves.toBe(true);
  });
});

/**
 * El candado de rutas: qué puertas usan esta llave y —sobre todo— cuál NO.
 *
 * ⚠️ Lee el FUENTE del controlador: comprueba el decorador, no que el guard lo honre en
 * runtime (eso son los describes de arriba). Mismo alcance que `inventory-count.asignar.spec`.
 */
const CONTROLLER = readFileSync(join(__dirname, 'inventory-count.controller.ts'), 'utf8');

function gateDe(metodo: string, ruta: string): string {
  const i = CONTROLLER.indexOf(`@${metodo}('${ruta}')`);
  if (i < 0) throw new Error(`No existe la ruta @${metodo}('${ruta}')`);
  const resto = CONTROLLER.slice(i + 1);
  const siguiente = resto.search(/@(Get|Post|Delete|Put|Patch)\(/);
  return siguiente < 0 ? CONTROLLER.slice(i) : CONTROLLER.slice(i, i + 1 + siguiente);
}

describe('IC.27 · qué rutas abre la asignación', () => {
  it('el extractor devuelve el bloque de la ruta, no una cadena vacía', () => {
    const g = gateDe('Post', ':id/count');
    expect(g.length).toBeGreaterThan(40);
    expect(() => gateDe('Get', ':id/no-existe')).toThrow(/No existe la ruta/);
  });

  it.each([
    ['Get', 'mine'],
    ['Get', 'resolve'],
    ['Post', ':id/count'],
    ['Get', ':id/count-progress'],
    ['Get', ':id/catalog'],
    ['Post', ':id/session/start'],
    ['Post', ':id/session/finish'],
    ['Post', ':id/interruption'],
  ])('%s %s es trabajo del contador: lleva el guard y ya no exige la clave', (metodo, ruta) => {
    const g = gateDe(metodo, ruta);
    expect(g).toContain('ContarOAsignadoGuard');
    expect(g).not.toContain('RequirePermissions(Permission.COMMERCIAL_INVENTORY_CONTAR)');
  });

  /**
   * ⛔ **La línea que no se cruza.** `:id/items` devuelve `expected_qty` fila por fila. Si un
   * día lleva este guard, quien cuenta sabría el número antes de contar y el conteo deja de ser
   * ciego sin que ninguna pantalla cambie de aspecto.
   */
  it.each([
    ['Get', ':id/items'],
    ['Get', ':id/progress'],
    ['Post', ':id/compute'],
    ['Post', ':id/reconcile'],
    ['Post', 'open'],
  ])('%s %s NO se abre por asignación', (metodo, ruta) => {
    expect(gateDe(metodo, ruta)).not.toContain('ContarOAsignadoGuard');
  });
});

/**
 * ⭐ `[ICR.13+13.O6.C2]` Las acciones de recuento del 13+13 abren la ruta al RECONTADOR de fuera y al SUPERVISOR
 * del folio, no al contador. La ruta lo dice con `@PapelesDelFolio()`; sin la marca, todo queda como antes.
 */
// Se aplica a mano, como lo hace Nest al decorar: el transform de las pruebas no compila decoradores.
const RutasDePrueba = { recontar: (): void => undefined, contar: (): void => undefined };
(PapelesDelFolio('recounter', 'supervisor') as any)(RutasDePrueba, 'recontar', { value: RutasDePrueba.recontar });
function contextoDeRuta(user: any, params: any, handler: () => void) {
  const request = { user, params };
  return {
    getType: () => 'http',
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => request }),
    request,
  } as any;
}
const FOLIO_13 = '11111111-2222-3333-4444-555555555555';
const RECONTADORA = { sub: 'u-7', tenant_id: 't-1', role_name: 'promotor', username: 'rosa' };

describe('ICR.13+13 · @PapelesDelFolio abre la ruta a otros papeles del equipo', () => {
  it('en una ruta de recuento, la consulta pregunta por recontador o supervisor, NO por contador', async () => {
    const { knex, llamadas } = knexFalso({ count_id: FOLIO_13 });
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['promotor']));
    await expect(guard.canActivate(contextoDeRuta(RECONTADORA, { id: FOLIO_13 }, RutasDePrueba.recontar))).resolves.toBe(true);
    expect(llamadas.where[0][0]).toMatchObject({ 'a.user_id': 'u-7', 'a.tenant_id': 't-1' });
    expect(llamadas.where[0][0]).not.toHaveProperty('a.assignment_role');
    expect(llamadas.whereIn).toContainEqual(['a.assignment_role', ['recounter', 'supervisor']]);
    expect(llamadas.whereIn).toContainEqual(['c.status', ['counting', 'review']]);
  });

  it('negativa: en una ruta de recuento, sin asignación de recontador ni supervisor NO pasa', async () => {
    const { knex } = knexFalso(undefined);
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['promotor']));
    await expect(guard.canActivate(contextoDeRuta(RECONTADORA, { id: FOLIO_13 }, RutasDePrueba.recontar))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('una ruta SIN la marca sigue pidiendo papel de contador (lo de siempre)', async () => {
    const { knex, llamadas } = knexFalso({ count_id: FOLIO_13 });
    const guard = new ContarOAsignadoGuard(knex, cacheFalso(SIN_NADA, ['promotor']));
    await guard.canActivate(contextoDeRuta(RECONTADORA, { id: FOLIO_13 }, RutasDePrueba.contar));
    expect(llamadas.where[0][0]).toMatchObject({ 'a.assignment_role': 'counter' });
    expect(llamadas.whereIn).not.toContainEqual(expect.arrayContaining(['a.assignment_role']));
  });
});
