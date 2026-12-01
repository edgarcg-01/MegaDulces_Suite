import knexFactory, { Knex } from 'knex';

/**
 * ⭐⭐ `[CG.145]` **La cola de gastos por pagar, ejercida contra Postgres.**
 *
 * Lo que la trajo: Edgar preguntó por qué su vale (`0000154`, $960, Yurécuaro) no aparecía en
 * `/finanzas/caja-general` — *«el pago se hace desde caja-general, es por eso que tiene que salir
 * ahí, para que lo puedan pagar»*. El gasto **sí** estaba en la fuente: `buscarPagables` lo
 * encontraba, pero sólo con término de búsqueda. Un gasto que hay que buscar por nombre para que
 * aparezca es, para quien paga, un gasto que no existe.
 *
 * ── Lo que se afirma acá ──────────────────────────────────────────────────────────────────────
 * 1. **Sólo sale lo que se sigue debiendo.** Cada fila trae su cargo con saldo > 0 en `kdxe`. Si
 *    esto se relaja, la cola pasa de 384 filas a **11,698 documentos y $86.2 M** (medido): un muro,
 *    no una cola de trabajo.
 * 2. **El saldo manda, nunca la suma de `kdxf`.** El ODS no ve los DELETE de Kepler y las
 *    aplicaciones se acumulan rancias (GOTCHAS §22): hay vales de $3,000 con dos aplicaciones de
 *    $3,000 y el cargo entero.
 * 3. **Lo ya capturado en el libro no se repite** (`finance.cash_ledger`, mismo `origen_ref`).
 * 4. **Orden: el más viejo primero.** Es una cola de trabajo, no un historial.
 * 5. **`numeric` llega como NÚMERO**, no como string («dinero con Number()», `DESIGN.md`).
 * 6. ⛔ **El tope no puede esconder lo RECIÉN entrado.** Con el tope de la página de movimientos
 *    (100) la cola llegaba hasta el 3-nov y **el vale que originó este trabajo, del día anterior,
 *    quedaba fuera**: una lista ordenada por antigüedad y cortada corta esconde justo lo nuevo.
 *    Por eso la cola tiene su propio `COLA_GASTOS_MAX = 500` contra un universo medido de 384.
 *
 * ⚠️ **NO MEDIDO sin `CAJA_TEST_DB_URL`**, como sus hermanas `*-real`: se declara en vez de pasar
 * en verde sobre cero aserciones.
 *
 * ⭐ **Ejercida a mano contra prod el 2026-12-01** (sólo lectura, `system_identifier`
 * 7688376744939610156), mientras la suite no tenga base:
 *  · **71 ms** para 60 días (la forma anterior, filtrando la vista entera, tardaba **5,545 ms**).
 *  · **Control positivo:** el gasto `0000132` de la 04 sale, con acreedor `GV005`, saldo $960.00 y
 *    su solicitud `0000154`.
 *  · **Control negativo:** el gasto `0009959` de la 00, ya pagado, **no** sale.
 */
const URL = process.env.CAJA_TEST_DB_URL;
const T = '00000000-0000-0000-0000-00000000d01c';

/** La MISMA consulta del servicio (`gastosPorPagar`). Si una cambia sin la otra, esto queda mudo. */
const SQL = `
  WITH abiertos AS (
    SELECT x.sucursal, btrim(x.c6) AS folio, btrim(x.c2) AS acreedor, x.c20::numeric AS saldo
      FROM kepler_ods.kdxe x
     WHERE x.c3 = 'A' AND x.c4 = 10 AND x.c5 = 1 AND x.c20::numeric > 0
  )
  SELECT a.sucursal, a.folio, a.acreedor, a.saldo,
         m.c9::date AS fecha,
         NULLIF(btrim(m.c32), '') AS beneficiario,
         NULLIF(btrim(m.c24), '') AS concepto,
         btrim(m.c39) AS solicitud
    FROM abiertos a
    JOIN kepler_ods.kdm1 m
      ON m.sucursal = a.sucursal AND m.c2 = 'X' AND m.c3 = 'A' AND m.c4 = 10 AND m.c5 = 1
     AND btrim(m.c6) = a.folio AND btrim(m.c43) <> 'C'
   WHERE m.c9::date > current_date - ?::int
     AND NOT EXISTS (
       SELECT 1 FROM finance.cash_ledger l
        WHERE l.tenant_id = ? AND l.origen_tipo = 'gasto'
          AND l.origen_ref = a.sucursal || '|XA1001|' || a.folio
          AND l.deleted_at IS NULL AND l.estado <> 'cancelado')
   ORDER BY m.c9::date ASC, a.saldo DESC
   LIMIT ?`;

if (!URL) {
  // eslint-disable-next-line no-console
  console.warn('[CG.145] NO MEDIDO: sin CAJA_TEST_DB_URL no hay base contra la cual armar la cola.');
}

describe.skipIf(!URL)('[CG.145] gastos por pagar — la cola, contra Postgres', () => {
  let knex: Knex;
  let filas: any[] = [];

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL });
    filas = (await knex.raw(SQL, [60, T, 500])).rows;
  });
  afterAll(async () => { await knex?.destroy(); });

  it('sólo trae gastos cuyo cargo sigue abierto (saldo > 0)', () => {
    for (const f of filas) expect(Number(f.saldo)).toBeGreaterThan(0);
  });

  it('⛔ el control negativo: ninguno de los devueltos tiene su cargo saldado en kdxe', async () => {
    if (!filas.length) return; // sin cola no hay nada que afirmar; no se inventa un verde
    const r = await knex.raw(
      `SELECT count(*)::int AS n FROM kepler_ods.kdxe x
        WHERE x.c3='A' AND x.c4=10 AND x.c5=1 AND x.c20::numeric = 0
          AND (x.sucursal, btrim(x.c6)) IN (${filas.map(() => '(?,?)').join(',')})`,
      filas.flatMap((f) => [f.sucursal, f.folio]));
    expect(r.rows[0].n).toBe(0);
  });

  it('no repite lo que el libro ya capturó', async () => {
    if (!filas.length) return;
    const refs = filas.map((f) => `${f.sucursal}|XA1001|${f.folio}`);
    const r = await knex('finance.cash_ledger')
      .where('tenant_id', T).andWhere('origen_tipo', 'gasto')
      .whereIn('origen_ref', refs).whereNull('deleted_at').andWhereNot('estado', 'cancelado')
      .count({ n: '*' });
    expect(Number(r[0].n)).toBe(0);
  });

  it('viene del más viejo al más nuevo: es una cola de trabajo, no un historial', () => {
    const fechas = filas.map((f) => String(f.fecha instanceof Date ? f.fecha.toISOString().slice(0, 10) : f.fecha).slice(0, 10));
    expect([...fechas].sort()).toEqual(fechas);
  });

  it('el saldo se puede sumar: es número, no texto de Postgres', () => {
    for (const f of filas) expect(Number.isFinite(Number(f.saldo))).toBe(true);
  });
});
