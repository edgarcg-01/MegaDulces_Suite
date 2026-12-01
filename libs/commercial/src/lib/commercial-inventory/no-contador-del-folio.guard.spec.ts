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
  const visto: { tablas: string[]; where: unknown[][]; andWhere: unknown[][]; whereIn: unknown[][] } = {
    tablas: [], where: [], andWhere: [], whereIn: [],
  };
  const qb: Record<string, unknown> = {};
  Object.assign(qb, {
    join: () => qb,
    where: (...a: unknown[]) => { visto.where.push(a); return qb; },
    andWhere: (...a: unknown[]) => { visto.andWhere.push(a); return qb; },
    whereIn: (...a: unknown[]) => { visto.whereIn.push(a); return qb; },
    select: () => qb,
    first: async () => fila,
  });
  const knex = ((t: string) => { visto.tablas.push(t); return qb; }) as never;
  return { knex, visto };
}

function contexto(user: unknown, params: Record<string, string> = {}) {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ user, params }) }),
  } as never;
}

const FOLIO = '11111111-2222-3333-4444-555555555555';
const SUPERADMIN = { sub: 'u-1', tenant_id: 't-1', role_name: 'superadmin', username: 'david_cisneros' };
const SUPERVISOR = { sub: 'u-2', tenant_id: 't-1', role_name: 'supervisor', username: 'claudia_mata' };
const LLAVE_MAESTRA = { sub: 'u-9', tenant_id: 't-1', role_name: 'superadmin', username: 'superoot' };

describe('ICR.M27 · el contador NO ve el teórico de su folio', () => {
  it('un SUPERADMIN asignado como contador en un folio ciego queda FUERA', async () => {
    const { knex } = knexFalso({ folio: 'INV-2026-00013' });
    const g = new NoContadorDelFolioGuard(knex);
    await expect(g.canActivate(contexto(SUPERADMIN, { id: FOLIO }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('el mensaje dice qué hacer, no sólo que no se puede', async () => {
    const { knex } = knexFalso({ folio: 'INV-2026-00013' });
    const g = new NoContadorDelFolioGuard(knex);
    await g.canActivate(contexto(SUPERADMIN, { id: FOLIO })).catch((e: Error) => {
      expect(e.message).toContain('conteo es ciego');
      expect(e.message).toContain('quítate del equipo de contadores');
    });
  });

  it('pregunta por las CUATRO condiciones, no sólo por la asignación', async () => {
    const { knex, visto } = knexFalso(undefined);
    const g = new NoContadorDelFolioGuard(knex);
    await g.canActivate(contexto(SUPERADMIN, { id: FOLIO }));
    const planas = JSON.stringify([...visto.where, ...visto.andWhere, ...visto.whereIn]);
    expect(planas).toContain('counter');            // el papel, no cualquier asignación
    expect(planas).toContain('a.user_id');          // esta persona
    expect(planas).toContain('blind_double_count'); // sólo folios ciegos
    expect(planas).toContain('counting');           // y vivos
  });
});

describe('ICR.M27 · CONTROLES NEGATIVOS — a quién NO debe cerrarle la puerta', () => {
  it('un supervisor que NO está asignado como contador PASA', async () => {
    const { knex } = knexFalso(undefined); // sin fila = sin asignación de contador
    const g = new NoContadorDelFolioGuard(knex);
    await expect(g.canActivate(contexto(SUPERVISOR, { id: FOLIO }))).resolves.toBe(true);
  });

  it('`superoot` PASA aunque esté asignado: es la llave de emergencia', async () => {
    const { knex } = knexFalso({ folio: 'INV-2026-00013' });
    const g = new NoContadorDelFolioGuard(knex);
    await expect(g.canActivate(contexto(LLAVE_MAESTRA, { id: FOLIO }))).resolves.toBe(true);
  });

  it('sin folio en la ruta PASA (no hay nada que proteger)', async () => {
    const { knex } = knexFalso({ folio: 'X' });
    const g = new NoContadorDelFolioGuard(knex);
    await expect(g.canActivate(contexto(SUPERADMIN, {}))).resolves.toBe(true);
  });

  it('un id con forma inválida PASA, para que conteste el 400 de la ruta y no un 403 confuso', async () => {
    const { knex } = knexFalso({ folio: 'X' });
    const g = new NoContadorDelFolioGuard(knex);
    await expect(g.canActivate(contexto(SUPERADMIN, { id: 'no-es-uuid' }))).resolves.toBe(true);
  });

  it('sin sesión PASA: autenticar es trabajo del guard de antes, no de éste', async () => {
    const { knex } = knexFalso({ folio: 'X' });
    const g = new NoContadorDelFolioGuard(knex);
    await expect(g.canActivate(contexto(undefined, { id: FOLIO }))).resolves.toBe(true);
  });

  it('sin knex PASA en vez de reventar: este guard no puede tirar la API', async () => {
    const g = new NoContadorDelFolioGuard(undefined);
    await expect(g.canActivate(contexto(SUPERADMIN, { id: FOLIO }))).resolves.toBe(true);
  });
});

/**
 * `[ICR.M28]` La pantalla tiene que distinguir «sos el contador de este folio» —que no es un
 * error, es que estás en el lugar equivocado— de «te falta la clave». Si tuviera que
 * reconocerlo por el texto del mensaje, cambiar una palabra acá la rompería en silencio.
 */
describe('ICR.M28 · el 403 lleva un código que la pantalla puede leer', () => {
  it('responde con code ERES_CONTADOR_DE_ESTE_FOLIO, no sólo con texto', async () => {
    const { knex } = knexFalso({ folio: 'INV-2026-00014' });
    const g = new NoContadorDelFolioGuard(knex);
    let cuerpo: { code?: string; message?: string } | null = null;
    await g
      .canActivate(contexto(SUPERADMIN, { id: FOLIO }))
      .catch((e: ForbiddenException) => { cuerpo = e.getResponse() as typeof cuerpo; });
    expect(cuerpo).not.toBeNull();
    expect(cuerpo!.code).toBe(CODIGO_ERES_CONTADOR);
    expect(cuerpo!.message).toContain('conteo es ciego');
  });
});
