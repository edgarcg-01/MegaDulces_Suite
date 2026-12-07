import { ForbiddenException } from '@nestjs/common';
import { NoContadorDelFolioGuard, CODIGO_ERES_CONTADOR } from './no-contador-del-folio.guard';

/**
 * ⭐⭐ `[ICR.M27]` — **Quien cuenta un folio no ve el teórico de ese folio.**
 *
 * Edgar, 2026-12-01, mirando el ensayo: *«los superadmin, aunque sean contadores, les aparece
 * toda la información»*.
 *
 * ⛔ **Lo primero que se probó NO era el arreglo.** El reflejo fue quitar el god-mode de
 * plataforma, y hay que quitarlo — pero medido en prod ese día, los tres participantes marcados
 * `superadmin` **no pasaban por el atajo**: el rol `superadmin` tiene
 * `COMMERCIAL_INVENTORY_SUPERVISAR: true` escrito literalmente en `role_permissions`, igual que
 * `supervisor`. Pasaban por la puerta de adelante. Por eso la regla no puede ser sobre el
 * permiso: tiene que ser sobre **lo que la persona está haciendo en ese folio**.
 *
 * La mitad de este archivo son los controles negativos, porque una puerta que se cierra de más
 * le quita la pantalla a quien sí tiene que supervisar.
 */

function knexFalso(fila: unknown) {
  const visto: { tablas: string[]; where: unknown[][]; andWhere: unknown[][]; whereIn: unknown[][]; raw: unknown[][] } = {
    tablas: [], where: [], andWhere: [], whereIn: [], raw: [],
  };
  const qb: Record<string, unknown> = {};
  Object.assign(qb, {
    join: () => qb,
    where: (...a: unknown[]) => { visto.where.push(a); return qb; },
    andWhere: (...a: unknown[]) => { visto.andWhere.push(a); return qb; },
    whereIn: (...a: unknown[]) => { visto.whereIn.push(a); return qb; },
    andWhereRaw: (...a: unknown[]) => { visto.raw.push(a); return qb; },
    select: () => qb,
    first: async () => fila,
  });
  const knex = ((t: string) => { visto.tablas.push(t); return qb; }) as never;
  return { knex, visto };
}

/**
 * `[ICR.M52]` El reflector del guard. Por omisión la ruta **no** está en la lista blanca,
 * que es la mitad del cambio: lo que no se marcó se niega.
 */
function reflectorFalso(contadorPuede = false) {
  return { getAllAndOverride: () => contadorPuede } as never;
}

function contexto(user: unknown, params: Record<string, string> = {}) {
  return {
    getType: () => 'http',
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => ({ user, params, method: 'GET', url: '/x' }) }),
  } as never;
}

const FOLIO = '11111111-2222-3333-4444-555555555555';
const SUPERADMIN = { sub: 'u-1', tenant_id: 't-1', role_name: 'superadmin', username: 'david_cisneros' };
const SUPERVISOR = { sub: 'u-2', tenant_id: 't-1', role_name: 'supervisor', username: 'claudia_mata' };
const LLAVE_MAESTRA = { sub: 'u-9', tenant_id: 't-1', role_name: 'superadmin', username: 'superoot' };

describe('ICR.M27 · el contador NO ve el teórico de su folio', () => {
  it('un SUPERADMIN asignado como contador en un folio ciego queda FUERA', async () => {
    const { knex } = knexFalso({ folio: 'INV-2026-00013' });
    const g = new NoContadorDelFolioGuard(reflectorFalso(), knex);
    await expect(g.canActivate(contexto(SUPERADMIN, { id: FOLIO }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('el mensaje dice qué hacer, no sólo que no se puede', async () => {
    const { knex } = knexFalso({ folio: 'INV-2026-00013' });
    const g = new NoContadorDelFolioGuard(reflectorFalso(), knex);
    await g.canActivate(contexto(SUPERADMIN, { id: FOLIO })).catch((e: Error) => {
      expect(e.message).toContain('conteo es ciego');
      expect(e.message).toContain('quítate del equipo de contadores');
    });
  });

  it('pregunta por las CUATRO condiciones, no sólo por la asignación', async () => {
    const { knex, visto } = knexFalso(undefined);
    const g = new NoContadorDelFolioGuard(reflectorFalso(), knex);
    await g.canActivate(contexto(SUPERADMIN, { id: FOLIO }));
    const planas = JSON.stringify([...visto.where, ...visto.andWhere, ...visto.whereIn, ...visto.raw]);
    expect(planas).toContain('counter');            // el papel, no cualquier asignación
    expect(planas).toContain('a.user_id');          // esta persona
    expect(planas).toContain('blind_double_count'); // sólo folios ciegos
    expect(planas).toContain('counting');           // y vivos
  });

  // ⭐ `[ICR.13+13.O6.C2]` El 13+13 es de UNA vuelta y también es ciego, para el contador y para el recontador
  // de fuera. La prueba que lo ejerce contra la base es `trece-mas-trece/recuento13.it.spec.ts`; ésta fija la forma.
  it('13+13: también cierra al RECONTADOR y a los folios trece_mas_trece aunque no sean de doble vuelta', async () => {
    const { knex, visto } = knexFalso(undefined);
    const g = new NoContadorDelFolioGuard(reflectorFalso(), knex);
    await g.canActivate(contexto(SUPERADMIN, { id: FOLIO }));
    expect(JSON.stringify(visto.whereIn)).toContain('recounter');
    expect(JSON.stringify(visto.raw)).toContain('trece_mas_trece');
  });
});

describe('ICR.M27 · CONTROLES NEGATIVOS — a quién NO debe cerrarle la puerta', () => {
  it('un supervisor que NO está asignado como contador PASA', async () => {
    const { knex } = knexFalso(undefined); // sin fila = sin asignación de contador
    const g = new NoContadorDelFolioGuard(reflectorFalso(), knex);
    await expect(g.canActivate(contexto(SUPERVISOR, { id: FOLIO }))).resolves.toBe(true);
  });

  it('`superoot` PASA aunque esté asignado: es la llave de emergencia', async () => {
    const { knex } = knexFalso({ folio: 'INV-2026-00013' });
    const g = new NoContadorDelFolioGuard(reflectorFalso(), knex);
    await expect(g.canActivate(contexto(LLAVE_MAESTRA, { id: FOLIO }))).resolves.toBe(true);
  });

  it('sin folio en la ruta, quien NO cuenta nada PASA', async () => {
    const { knex } = knexFalso(undefined); // no cuenta ningún folio ciego vivo
    const g = new NoContadorDelFolioGuard(reflectorFalso(), knex);
    await expect(g.canActivate(contexto(SUPERADMIN, {}))).resolves.toBe(true);
  });

  it('una ruta marcada @ContadorPuede() PASA aunque la persona cuente el folio', async () => {
    const { knex } = knexFalso({ folio: 'INV-2026-00013' });
    const g = new NoContadorDelFolioGuard(reflectorFalso(true), knex);
    await expect(g.canActivate(contexto(SUPERADMIN, { id: FOLIO }))).resolves.toBe(true);
  });

  it('un id con forma inválida PASA, para que conteste el 400 de la ruta y no un 403 confuso', async () => {
    const { knex } = knexFalso({ folio: 'X' });
    const g = new NoContadorDelFolioGuard(reflectorFalso(), knex);
    await expect(g.canActivate(contexto(SUPERADMIN, { id: 'no-es-uuid' }))).resolves.toBe(true);
  });

  it('sin sesión PASA: autenticar es trabajo del guard de antes, no de éste', async () => {
    const { knex } = knexFalso({ folio: 'X' });
    const g = new NoContadorDelFolioGuard(reflectorFalso(), knex);
    await expect(g.canActivate(contexto(undefined, { id: FOLIO }))).resolves.toBe(true);
  });

  it('sin knex PASA en vez de reventar: este guard no puede tirar la API', async () => {
    const g = new NoContadorDelFolioGuard(reflectorFalso(), undefined);
    await expect(g.canActivate(contexto(SUPERADMIN, { id: FOLIO }))).resolves.toBe(true);
  });
});

/**
 * `[ICR.M28]` La pantalla tiene que distinguir «sos el contador de este folio» —que no es un
 * error, es que estás en el lugar equivocado— de «te falta la clave». Si tuviera que
 * reconocerlo por el texto del mensaje, cambiar una palabra acá la rompería en silencio.
 */
/**
 * ⭐⭐ `[ICR.M52]` La prueba negativa del cambio de forma: **lo que no se marcó, se niega**.
 *
 * Sin esto, la inversión sería una intención. Medido el 2026-12-01, antes del cambio: de 29
 * rutas del controlador, 11 tenían el guard y 18 no — y entre las 18 estaba el equipo del
 * folio, que es justamente «información de supervisor» que vio una contadora.
 */
describe('ICR.M52 · niega por omisión, no por lista', () => {
  it('una ruta NO marcada se le niega a quien cuenta el folio', async () => {
    const { knex } = knexFalso({ folio: 'INV-2026-00013' });
    const g = new NoContadorDelFolioGuard(reflectorFalso(false), knex);
    await expect(g.canActivate(contexto(SUPERADMIN, { id: FOLIO }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('una ruta SIN folio en la URL también se niega si la persona cuenta un folio ciego', async () => {
    const { knex, visto } = knexFalso({ folio: 'INV-2026-00013' });
    const g = new NoContadorDelFolioGuard(reflectorFalso(false), knex);
    await expect(g.canActivate(contexto(SUPERADMIN, {}))).rejects.toBeInstanceOf(ForbiddenException);
    // y sin `:id` no se filtra por folio: se pregunta por CUALQUIERA que esté contando
    const planas = JSON.stringify([...visto.where, ...visto.andWhere, ...visto.whereIn]);
    expect(planas).not.toContain('a.count_id');
  });
});

describe('ICR.M28 · el 403 lleva un código que la pantalla puede leer', () => {
  it('responde con code ERES_CONTADOR_DE_ESTE_FOLIO, no sólo con texto', async () => {
    const { knex } = knexFalso({ folio: 'INV-2026-00014' });
    const g = new NoContadorDelFolioGuard(reflectorFalso(), knex);
    let cuerpo: { code?: string; message?: string } | null = null;
    await g
      .canActivate(contexto(SUPERADMIN, { id: FOLIO }))
      .catch((e: ForbiddenException) => { cuerpo = e.getResponse() as typeof cuerpo; });
    expect(cuerpo).not.toBeNull();
    expect(cuerpo!.code).toBe(CODIGO_ERES_CONTADOR);
    expect(cuerpo!.message).toContain('conteo es ciego');
  });
});
