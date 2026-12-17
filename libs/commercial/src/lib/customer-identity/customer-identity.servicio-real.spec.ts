import knexFactory, { Knex } from 'knex';
import { ConflictException } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CustomerOnboardingService, type ActorAlta } from '../customer-onboarding/customer-onboarding.service';
import { IdentityProgressService } from './identity-progress.service';

/**
 * `[ALC.10.4.1]` + `[ALC.10.4.2]` C2 — el avance, la bandeja de repetidos y la decisión contra Postgres
 * REAL, con el rol de la app y lo que manda la pantalla. Lo que un doble de Knex no ve: que la bandeja
 * y el avance hablen de los MISMOS grupos, que decidir mueva el avance, la RLS y los tipos que
 * devuelve el motor (arreglos, `numeric` como texto, fechas).
 *
 *     ALC_TEST_DB_URL=<url de app_runtime en tu Postgres local> \
 *     ALC_TEST_ADMIN_URL=<url de postgres en tu Postgres local> \
 *       npx vitest run --config libs/commercial/vitest.config.ts customer-identity.servicio-real
 *
 * La URL admin sólo siembra y limpia claves `9904 2…` / `CZT42…` (no existen en ninguna base real).
 * Requiere la migración 20261216192359. ⚠️ Sin las dos variables se SALTA y lo dice. Nunca contra prod.
 */
const T = '00000000-0000-0000-0000-00000000d01c';
const APP = baseRealDisponible('el avance del catálogo de clientes no se ejerce contra base real', '[ALC.10.4]', { variable: 'ALC_TEST_DB_URL' });
const ADM = baseRealDisponible('el avance del catálogo de clientes no se ejerce: falta el rol que siembra', '[ALC.10.4]', { variable: 'ALC_TEST_ADMIN_URL' });

const ACTOR: ActorAlta = { userId: 'x', roleName: 'superadmin', puedeCredito: false, puedeAlta: true, puedeKepler: true };
const RFC = 'QQQZ990101ZZ1';
const A = 'CZT4201'; const B = '99004201'; const C = '99004202'; const SANA = 'CZT4202';

describe.skipIf(!APP.medir || !ADM.medir)('[ALC.10.4] el avance y la decisión (Postgres real)', () => {
  let app: Knex;
  let admin: Knex;
  let avance: IdentityProgressService;
  let alta: CustomerOnboardingService;
  let yo = '';

  const ficha = (clave: string, rfc: string, sucursal = '01') =>
    admin('kepler_ods.kdud').insert({ sucursal, c2: clave, c3: `ZT42 ${clave}`, c10: rfc, c13: 'G-01', c27: '59300' });
  const vende = (clave: string, folio: string) => admin.raw(
    `INSERT INTO kepler_ods.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c10, c43, c68)
     VALUES ('01', 'ZT42', 'U', 'D', 10, 1, ?, ?, '', now() - interval '5 days')`, [folio, clave]);
  const limpiar = async () => {
    await admin('commercial.customer_duplicate_reviews').where({ rfc_norm: RFC }).del();
    await admin('kepler_ods.kdm1').where({ c1: 'ZT42' }).del();
    await admin('kepler_ods.kdud').whereIn('c2', [A, B, C, SANA]).del();
  };
  const de = async (clave: string) => (await avance.progress()).keys.find((k) => k.code === clave);
  const grupo = async () => (await alta.duplicadosDeKepler(ACTOR)).grupos.find((g) => g.claves.some((c) => c.clave === A));

  beforeAll(async () => {
    app = knexFactory({ client: 'pg', connection: APP.URL, pool: { min: 0, max: 3 } });
    admin = knexFactory({ client: 'pg', connection: ADM.URL, pool: { min: 0, max: 2 } });
    if (!(await admin.raw(`SELECT to_regclass('commercial.v_customer_identity_resolution') IS NOT NULL AS hay`)).rows[0].hay) {
      throw new Error('Falta la migración 20261216192359 en esta base.');
    }
    await limpiar();
    yo = (await admin('identity.users').first('id')).id;
    const ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId: yo, username: 'prueba' }) } as unknown as TenantContextService;
    const tk = new TenantKnexService(app, ctx);
    avance = new IdentityProgressService(tk);
    alta = Object.create(CustomerOnboardingService.prototype) as CustomerOnboardingService;
    Object.assign(alta as object, { tk, tenantCtx: ctx, logger: { log: () => undefined } });
    // Dos claves del mismo RFC: la de C vende; la numérica ya no. Y una que Kepler ya tiene bien.
    await ficha(A, RFC); await ficha(B, RFC, '02'); await ficha(SANA, 'QQQY990101YY1');
    await vende(A, '1'); await vende(SANA, '2');
  });

  afterAll(async () => {
    if (admin) { await limpiar(); await admin.destroy(); }
    await app?.destroy();
  });

  it('el avance: la meta vigente, la ventana y cada clave con su motivo', async () => {
    const r = await avance.progress();
    expect(r.groups.map((g) => [g.group, g.goal?.target_pct, g.goal?.due_date])).toEqual([['C', 100, '2026-12-24'], ['numeric', 96, '2026-12-24']]);
    expect(await de(SANA)).toMatchObject({ resolution: 'kepler', reason: null, shares_with: [] });
    expect(await de(A)).toMatchObject({ group: 'C', resolution: 'pending', reason: 'undecided', shares_with: [B] });
    expect(await de(B), 'la que ya no vende no entra al avance').toBeUndefined();
    for (const g of r.groups) expect(g.by_kepler + g.by_person + g.pending).toBe(g.active);
  });

  it('la bandeja ve el grupo aunque sus claves vivan en sucursales distintas, sin el concentrador', async () => {
    const g = await grupo();
    expect(g).toMatchObject({ estado: 'pendiente', activas: 1, reabierto: false, pareja_clave_vieja: true });
    expect(g?.claves.map((c) => [c.clave, c.activa, c.bases, c.codigo_postal, c.saldo])).toEqual([[B, false, 1, '59300', null], [A, true, 1, '59300', null]]);
  });

  it('decidir mueve el avance: la que se queda pasa a resuelta por una persona', async () => {
    const r = await alta.decidirDuplicado({ claves: [B, A], estado: 'revisado', clave_conservar: A, nota: 'prueba' }, ACTOR);
    expect(r).toMatchObject({ estado: 'revisado', clave_conservar: A, claves_retirar: [B], nota: 'prueba' });
    expect(Date.parse(r.decidido_el ?? '')).toBeGreaterThan(Date.now() - 60_000);
    expect(await de(A)).toMatchObject({ resolution: 'person', reason: null });
    expect(await grupo()).toMatchObject({ estado: 'revisado', clave_conservar: A, decidido_el: r.decidido_el });
  });

  it('repetir la misma decisión no duplica: sigue habiendo una', async () => {
    await alta.decidirDuplicado({ claves: [A, B], estado: 'revisado', clave_conservar: A }, ACTOR);
    expect(await admin('commercial.customer_duplicate_reviews').where({ rfc_norm: RFC })).toHaveLength(1);
  });

  it('si la retirada vuelve a vender, ella queda pendiente y la otra no', async () => {
    await vende(B, '3');
    expect(await de(B)).toMatchObject({ resolution: 'pending', reason: 'retired_still_selling' });
    expect(await de(A)).toMatchObject({ resolution: 'person' });
  });

  it('⛔ entra otra clave al RFC: se reabre, y no se puede decidir sin ella', async () => {
    await ficha(C, RFC, '03');
    expect(await de(A)).toMatchObject({ resolution: 'pending', reason: 'reopened', shares_with: [B, C] });
    expect(await grupo()).toMatchObject({ estado: 'pendiente', reabierto: true, clave_conservar: null });
    const p = alta.decidirDuplicado({ claves: [A, B], estado: 'revisado', clave_conservar: A }, ACTOR);
    await expect(p).rejects.toThrow(ConflictException);
    await expect(p).rejects.toThrow(new RegExp(C));
    await alta.decidirDuplicado({ claves: [A, B, C], estado: 'no_es_duplicado' }, ACTOR);
    expect(await de(A)).toMatchObject({ resolution: 'person' });
    expect(await de(B), '«no es duplicado»: cuentan todas').toMatchObject({ resolution: 'person' });
  });

  it('⛔ una clave ajena no entra al grupo', async () => {
    await expect(alta.decidirDuplicado({ claves: [A, B, C, SANA], estado: 'no_es_duplicado' }, ACTOR)).rejects.toThrow(/no son un solo grupo/);
  });
});
