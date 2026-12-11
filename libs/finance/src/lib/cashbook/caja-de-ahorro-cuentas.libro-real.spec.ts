import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { CUENTA } from '@megadulces/contracts';

/**
 * `[CAH.0.3]` — **La base, no mi lectura del CHECK.** El item nació de leer
 * `cashbook_cuenta_fisica_no_negativa` y concluir que el ahorro y el préstamo no pueden vivir en la
 * misma cuenta. Leer una restricción no es ejercerla: acá cada forma se abre con
 * `cashbook.open_account` contra Postgres real, y se intenta a propósito la que debería rechazar.
 *
 * Corre como `app_runtime` (el rol de prod) contra la base de caja del CI, en UNA transacción con
 * rollback — una cuenta de `cashbook` es INMUTABLE, así que la prueba no deja ninguna.
 *
 * ⛔ El `set_config('app.tenant_id', …, true)` va DENTRO de la transacción: `cashbook.accounts`
 * tiene FORCE RLS y sin eso no se ve la fila que uno mismo acaba de abrir (ley 8).
 *
 * Sin `CAJA_TEST_DB_URL` se DECLARA no medido — no pasa en verde por omisión.
 */
const URL = process.env['CAJA_TEST_DB_URL'];
const USER = randomUUID();
const EMP = 'ZZTEST001';
const AHORRO = `AHORRO:${EMP}`;
const PRESTAMO = `PRESTAMO_AHORRO:${EMP}`;

if (!URL) {
  console.warn('[CAH.0.3] NO MEDIDO: sin CAJA_TEST_DB_URL no se ejercen las cuentas contra el libro real.');
}

/** Abre una cuenta tal como lo hace el libro: la forma del contrato + quién la abre. */
const abrir = (trx: Knex.Transaction, cuenta: object) =>
  trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify({ ...cuenta, user_id: USER })]);

/** Una transacción con el tenant puesto, que SIEMPRE se deshace. */
async function enTransaccion(db: Knex, cuerpo: (trx: Knex.Transaction) => Promise<void>): Promise<void> {
  await expect(
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      await cuerpo(trx);
      throw new Error('rollback');
    }),
  ).rejects.toThrow('rollback');
}

describe.skipIf(!URL)('[CAH.0.3] las cuentas de la caja de ahorro, contra el libro real', () => {
  let db: Knex;
  let hayLibro = false;

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: URL, pool: { min: 0, max: 2 } });
    hayLibro = (await db.raw(`SELECT to_regprocedure('cashbook.open_account(jsonb)') IS NOT NULL AS ok`)).rows[0].ok;
    if (!hayLibro) {
      console.warn('[CAH.0.3] NO MEDIDO: la base de prueba no tiene cashbook.open_account.');
    }
  });
  afterAll(async () => { await db?.destroy(); });

  it('el ahorro se abre, y queda custodia SIN saldo negativo', async () => {
    if (!hayLibro) return;
    await enTransaccion(db, async (trx) => {
      await abrir(trx, CUENTA.cajaDeAhorro(EMP, 'Prueba'));
      const { rows } = await trx.raw(
        `SELECT class, allows_negative, holder_kind, holder_ref, tracks_pieces, currency
           FROM cashbook.accounts WHERE code = ?`, [AHORRO]);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        class: 'custodia', allows_negative: false, holder_kind: 'empleado', holder_ref: EMP,
        tracks_pieces: false, currency: 'MXN',
      });
    });
  });

  it('el préstamo se abre aparte, y sí admite deuda', async () => {
    if (!hayLibro) return;
    await enTransaccion(db, async (trx) => {
      await abrir(trx, CUENTA.prestamoDeCajaDeAhorro(EMP, 'Prueba'));
      const { rows } = await trx.raw(
        `SELECT class, allows_negative, holder_kind FROM cashbook.accounts WHERE code = ?`, [PRESTAMO]);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ class: 'por_rendir', allows_negative: true, holder_kind: 'empleado' });
    });
  });

  it('las dos conviven: dos cuentas distintas del mismo titular', async () => {
    if (!hayLibro) return;
    await enTransaccion(db, async (trx) => {
      await abrir(trx, CUENTA.cajaDeAhorro(EMP, 'Prueba'));
      await abrir(trx, CUENTA.prestamoDeCajaDeAhorro(EMP, 'Prueba'));
      const { rows } = await trx.raw(
        `SELECT count(*)::int AS n FROM cashbook.accounts WHERE holder_ref = ? AND code = ANY(?)`,
        [EMP, [AHORRO, PRESTAMO]]);
      expect(rows[0].n).toBe(2);
    });
  });

  // ── LA negativa: es la razón de ser del item ────────────────────────────────
  it('⛔ la base RECHAZA un ahorro que admita saldo negativo — POR ESO son dos cuentas', async () => {
    if (!hayLibro) return;
    let rechazo: Error | null = null;
    await db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      // la forma prohibida: custodia que puede ir en rojo, o sea ahorro y préstamo en una cuenta
      await trx.raw('SAVEPOINT intento');
      try {
        await abrir(trx, { ...CUENTA.cajaDeAhorro(EMP, 'Prueba'), allows_negative: true });
      } catch (e) {
        rechazo = e as Error;
        await trx.raw('ROLLBACK TO SAVEPOINT intento');
      }
      throw new Error('rollback');
    }).catch(() => undefined);
    expect(rechazo, 'la base ACEPTÓ una custodia con saldo negativo: el item CAH.0.3 se cae').not.toBeNull();
    expect(String(rechazo?.message)).toMatch(/cuenta_fisica_no_negativa|violates check/i);
  });

  it('⛔ pedir la misma cuenta dos veces no crea dos', async () => {
    if (!hayLibro) return;
    await enTransaccion(db, async (trx) => {
      await abrir(trx, CUENTA.cajaDeAhorro(EMP, 'Prueba'));
      await abrir(trx, CUENTA.cajaDeAhorro(EMP, 'Prueba'));
      const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM cashbook.accounts WHERE code = ?`, [AHORRO]);
      expect(rows[0].n).toBe(1);
    });
  });
});
