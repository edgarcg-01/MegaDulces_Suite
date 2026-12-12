import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { semanaDeCajaDeAhorro, type Contexto, type Propuesta } from './reglas';

/**
 * `[CAH.1.2]` — **La idempotencia de la semana, dicha por el libro y no por mí.**
 *
 * Lo que se ejerce acá no se puede probar leyendo: que reaplicar una semana **no duplique**, que
 * corregir un importe **no pase en silencio**, y que la semana **no mande la jornada**.
 *
 * ⛔⛔ La prueba que importa es la cuarta: **sin `event_hash`, `cashbook._post` compara `NULL`
 * contra `NULL`, concluye «es el mismo hecho» y devuelve el asiento viejo sin un solo error.** Un
 * importe corregido se perdería y el saldo quedaría mal sin que nadie se entere. Por eso la regla
 * manda huella siempre, y por eso esto se mide en vez de confiar.
 *
 * Corre como `app_runtime` contra la base de caja del CI, en UNA transacción con rollback: no
 * deja un asiento, que es inmutable. Sin `CAJA_TEST_DB_URL` se DECLARA no medido.
 */
const URL = process.env['CAJA_TEST_DB_URL'];
const USER = randomUUID();
const OTRO = randomUUID();   // `[CAH.1.3]` quien FIRMA: la base exige que no sea quien pidió
const EMP = 'ZZSEM001';
const SEMANA = '2026-06-13';
const AHORRO = `AHORRO:${EMP}`;
const FONDO = 'FONDO_CAJA_AHORRO';
const TESORERIA: Contexto = { actor: { kind: 'persona', user_id: USER, employee_id: randomUUID() }, valueAt: '2026-06-19T12:00:00-06:00' };

if (!URL) {
  console.warn('[CAH.1.2] NO MEDIDO: sin CAJA_TEST_DB_URL no se ejerce la semana contra el libro real.');
}

const hecho = (centavos: string) => ({ empleado: EMP, nombre: 'Persona de prueba', semana: SEMANA, concepto: '056', centavos });

/** Abre las cuentas que el asiento toca y lo registra, como lo hará la API. */
async function registrar(trx: Knex.Transaction, p: Propuesta): Promise<string> {
  for (const c of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify({ ...c, user_id: USER })]);
  return (await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p.asiento)])).rows[0].id as string;
}
const saldo = async (trx: Knex.Transaction, code: string): Promise<string> =>
  String((await trx.raw(
    `SELECT b.balance_minor FROM cashbook.account_balances b JOIN cashbook.accounts a ON a.id = b.account_id WHERE a.code = ?`, [code])).rows[0]?.balance_minor ?? 'sin cuenta');

/** Una transacción con tenant y jornada abierta, que SIEMPRE se deshace. */
async function enJornada(db: Knex, cuerpo: (trx: Knex.Transaction) => Promise<void>): Promise<void> {
  await expect(
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      await trx.raw('SELECT cashbook.open_day(?, ?)', ['2099-05-04', USER]);
      await cuerpo(trx);
      throw new Error('rollback');
    }),
  ).rejects.toThrow('rollback');
}

describe.skipIf(!URL)('[CAH.1.2] la semana de caja de ahorro, contra el libro real', () => {
  let db: Knex;
  let hayLibro = false;

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: URL, pool: { min: 0, max: 2 } });
    hayLibro = (await db.raw(`SELECT to_regprocedure('cashbook.post_entry(jsonb)') IS NOT NULL AS ok`)).rows[0].ok;
    if (!hayLibro) console.warn('[CAH.1.2] NO MEDIDO: la base de prueba no tiene cashbook.post_entry.');
  });
  afterAll(async () => { await db?.destroy(); });

  it('la semana entra: dos líneas, y el fondo queda debiendo lo que la persona ahorró', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      const id = await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      expect(id).toBeTruthy();
      expect(await saldo(trx, AHORRO)).toBe('20000');
      expect(await saldo(trx, FONDO)).toBe('-20000');
      const n = (await trx.raw('SELECT count(*)::int n FROM cashbook.entry_lines WHERE entry_id = ?', [id])).rows[0].n;
      expect(n).toBe(2);
    });
  });

  it('⭐ reaplicar la MISMA semana no duplica: devuelve el mismo asiento y el saldo no se mueve', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      const a = await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      const b = await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      expect(b).toBe(a);
      expect(await saldo(trx, AHORRO)).toBe('20000');
      const n = (await trx.raw(`SELECT count(*)::int n FROM cashbook.entries WHERE event_kind = 'caja_ahorro_semana'`)).rows[0].n;
      expect(n).toBe(1);
    });
  });

  it('⛔ corregir el importe NO pasa como «el mismo hecho»: el libro exige reversar y versionar', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      await expect(registrar(trx, semanaDeCajaDeAhorro(hecho('30000'), TESORERIA)))
        .rejects.toThrow(/cashbook_evento_cambio|ya se registró con otro contenido/i);
    });
  });

  it('⛔⛔ SIN event_hash el libro se traga el cambio en silencio — por eso la regla la manda siempre', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      const p1 = semanaDeCajaDeAhorro(hecho('20000'), TESORERIA);
      const p2 = semanaDeCajaDeAhorro(hecho('30000'), TESORERIA);
      // La huella que la regla SÍ pone, quitada a propósito para medir qué pasa sin ella.
      delete (p1.asiento as { event_hash?: string }).event_hash;
      delete (p2.asiento as { event_hash?: string }).event_hash;
      const a = await registrar(trx, p1);
      const b = await registrar(trx, p2);   // ← otro importe, y NO falla
      expect(b).toBe(a);
      expect(await saldo(trx, AHORRO)).toBe('20000');   // los 30000 se perdieron, sin un solo error
    });
  });

  it('⚠️ la jornada la pone el libro: el asiento de una semana de junio se registra en el día abierto', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      const id = await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      const e = (await trx.raw('SELECT business_date::text bd, value_at::text va, event_ref FROM cashbook.entries WHERE id = ?', [id])).rows[0];
      expect(e.bd).toBe('2099-05-04');            // la jornada abierta, no la semana
      expect(e.va).toMatch(/^2026-06-19/);        // la semana vive en la fecha valor…
      expect(e.event_ref).toBe(`cah:${EMP}:${SEMANA}:056`);  // …y en la llave del hecho
    });
  });

  it('el 057 abona al préstamo y lo acerca a cero, sin tocar el ahorro', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      await registrar(trx, semanaDeCajaDeAhorro({ ...hecho('5000'), concepto: '057' }, TESORERIA));
      expect(await saldo(trx, `PRESTAMO_AHORRO:${EMP}`)).toBe('5000');
      expect(await saldo(trx, AHORRO)).toBe('sin cuenta');
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════════
  // `[CAH.1.3]` Deshacer la semana. ⭐ Esto es lo ÚNICO que puede probar que el reverso existe de
  // verdad: las cuatro garantías viven dentro de Postgres (un `UNIQUE`, un `CHECK` y dos
  // `PERFORM _falla`), y un doble que las fingiera daría verde con la restricción borrada.
  // ═══════════════════════════════════════════════════════════════════════════════════════════

  /** Pide la reversa como lo hace el servicio: sin líneas, con motivo y con llave determinista. */
  const pedir = (trx: Knex.Transaction, entry: string, motivo: string, quien: string, key: string) =>
    trx.raw(`SELECT cashbook.create_request(?::jsonb, clock_timestamp() + interval '72 hours') AS id`, [
      JSON.stringify({ reverses_entry_id: entry, reason: motivo, request_id: key, actor: { kind: 'persona', user_id: quien }, lines: [] }),
    ]).then((r: { rows: { id: string }[] }) => r.rows[0].id);

  it('⭐ la reversa devuelve el saldo al valor anterior, y el importe contrario lo arma el LIBRO', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      const id = await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      expect(await saldo(trx, AHORRO)).toBe('20000');
      expect(await saldo(trx, FONDO)).toBe('-20000');

      const req = await pedir(trx, id, 'se asentó la semana equivocada', USER, randomUUID());
      // Pedir NO revierte nada: el saldo no se movió.
      expect(await saldo(trx, AHORRO)).toBe('20000');

      await trx.raw('SELECT cashbook.authorize_request(?, ?, NULL)', [req, OTRO]);
      expect(await saldo(trx, AHORRO)).toBe('0');
      expect(await saldo(trx, FONDO)).toBe('0');
    });
  });

  it('⛔ quien PIDIÓ no puede firmar: lo impide la base, no un if nuestro', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      const id = await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      const req = await pedir(trx, id, 'un motivo', USER, randomUUID());
      await expect(trx.raw('SELECT cashbook.authorize_request(?, ?, NULL)', [req, USER]))
        .rejects.toThrow(/cashbook_autoriza_quien_registra/);
    });
  });

  it('⛔ un asiento no se revierte DOS veces, aunque alguien pida la segunda', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      const id = await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      await trx.raw('SELECT cashbook.authorize_request(?, ?, NULL)', [await pedir(trx, id, 'la primera', USER, randomUUID()), OTRO]);
      const segunda = await pedir(trx, id, 'la segunda', USER, randomUUID());
      await expect(trx.raw('SELECT cashbook.authorize_request(?, ?, NULL)', [segunda, OTRO]))
        .rejects.toThrow(/cashbook_asiento_una_reversa/);
      expect(await saldo(trx, AHORRO)).toBe('0');
    });
  });

  it('⛔ una reversa SIN motivo no se pide: la base la rechaza antes de llegar al asiento', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      const id = await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      await expect(pedir(trx, id, '   ', USER, randomUUID())).rejects.toThrow(/cashbook_reversa_con_motivo/);
    });
  });

  it('⭐ la MISMA llave no crea dos solicitudes: por eso el servicio la deriva del asiento', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      const id = await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      const key = randomUUID();
      const a = await pedir(trx, id, 'el mismo motivo', USER, key);
      const b = await pedir(trx, id, 'el mismo motivo', USER, key);
      expect(b).toBe(a);
      const n = (await trx.raw(`SELECT count(*)::int n FROM cashbook.requests WHERE event_kind = 'reversa'`)).rows[0].n;
      expect(n).toBe(1);
    });
  });

  it('⛔ la misma llave con OTRO motivo falla: cambiar el porqué en silencio borraría el rastro', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      const id = await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      const key = randomUUID();
      await pedir(trx, id, 'el primero', USER, key);
      await expect(pedir(trx, id, 'otro distinto', USER, key)).rejects.toThrow(/cashbook_peticion_reusada/);
    });
  });

  it('⛔ no se revierte una reversa', async () => {
    if (!hayLibro) return;
    await enJornada(db, async (trx) => {
      const id = await registrar(trx, semanaDeCajaDeAhorro(hecho('20000'), TESORERIA));
      await trx.raw('SELECT cashbook.authorize_request(?, ?, NULL)', [await pedir(trx, id, 'la primera', USER, randomUUID()), OTRO]);
      const rev = (await trx.raw('SELECT id FROM cashbook.entries WHERE reverses_entry_id = ?', [id])).rows[0].id as string;
      const req = await pedir(trx, rev, 'revertir la reversa', USER, randomUUID());
      await expect(trx.raw('SELECT cashbook.authorize_request(?, ?, NULL)', [req, OTRO]))
        .rejects.toThrow(/cashbook_reversa_de_reversa/);
    });
  });
});
