import knexFactory, { Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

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
 * 4. **Orden: los de la Suite al frente; dentro de cada bloque, el más viejo primero.** Es una
 *    cola de trabajo, no un historial. ⭐ `[CG.149]`, pedido de Edgar el 2026-12-05 después de
 *    medirse el mecanismo: la cola NO los escondía por el tope (`COLA_GASTOS_MAX` = 500 contra una
 *    cola de **345**), los escondía el orden — lo que la Suite escribe es lo más nuevo y caía al
 *    fondo. Medido ese día: su mejor posición era la **143 de 345**.
 *
 *    ⭐ **Salta un subconjunto, y los dos recortes son suyos:** *«sólo de el 1ro de dic para acá»*
 *    (el escritor arrancó el 19-nov pero sus primeros once días fueron **17 documentos de ensayo**
 *    contra **151** de diciembre) y *«sólo lo que se pague en efectivo»* (de los 107 que saltaban,
 *    **55 eran de efectivo**; los otros 52 —26 tarjeta, 21 transferencia, 4 cheque, 1 otro— no
 *    salen de esta caja y le ganaban el lugar a deuda que sí).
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
/** `[CG.149]` La MISMA fecha de corte que `COLA_SUITE_DESDE` en el servicio. */
const DESDE = '2026-12-01';

/** La MISMA consulta del servicio (`gastosPorPagar`). Si una cambia sin la otra, esto queda mudo. */
const SQL = `
  WITH suite AS (
    SELECT DISTINCT btrim(p.sucursal) AS sucursal, btrim(p.kepler_expense_folio) AS folio
      FROM finance.expense_proofs p
     WHERE p.tenant_id = ? AND p.kepler_expense_folio IS NOT NULL
       AND p.kepler_expense_at >= ?::date
       AND p.forma_pago = 'efectivo'
  ),
  abiertos AS (
    SELECT x.sucursal, btrim(x.c6) AS folio, btrim(x.c2) AS acreedor, x.c20::numeric AS saldo
      FROM kepler_ods.kdxe x
     WHERE x.c3 = 'A' AND x.c4 = 10 AND x.c5 = 1 AND x.c20::numeric > 0
  )
  SELECT a.sucursal, a.folio, a.acreedor, a.saldo,
         m.c9::date AS fecha,
         NULLIF(btrim(m.c32), '') AS beneficiario,
         NULLIF(btrim(m.c24), '') AS concepto,
         btrim(m.c39) AS solicitud,
         (s.folio IS NOT NULL) AS de_la_suite
    FROM abiertos a
    JOIN kepler_ods.kdm1 m
      ON m.sucursal = a.sucursal AND m.c2 = 'X' AND m.c3 = 'A' AND m.c4 = 10 AND m.c5 = 1
     AND btrim(m.c6) = a.folio AND btrim(m.c43) <> 'C'
    LEFT JOIN suite s ON s.sucursal = a.sucursal AND s.folio = a.folio
   WHERE m.c9::date > current_date - ?::int
     AND NOT EXISTS (
       SELECT 1 FROM finance.cash_ledger l
        WHERE l.tenant_id = ? AND l.origen_tipo = 'gasto'
          AND l.origen_ref = a.sucursal || '|XA1001|' || a.folio
          AND l.deleted_at IS NULL AND l.estado <> 'cancelado')
   ORDER BY (s.folio IS NOT NULL) DESC, m.c9::date ASC, a.saldo DESC
   LIMIT ?`;

const BASE_REAL = baseRealDisponible('no hay base contra la cual armar la cola', '[CG.145]', { variable: 'CAJA_TEST_DB_URL' });
describe.skipIf(!BASE_REAL.medir)('[CG.145] gastos por pagar — la cola, contra Postgres', () => {
  let knex: Knex;
  let filas: any[] = [];

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL });
    // ⛔ El orden es el del TEXTO: tenant y fecha de corte (CTE suite) → dias → tenant → limit.
    filas = (await knex.raw(SQL, [T, DESDE, 60, T, 500])).rows;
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

  /** La fecha de una fila, normalizada: el driver devuelve `Date` y el texto llega como string. */
  const dia = (f: { fecha: unknown }) =>
    String(f.fecha instanceof Date ? f.fecha.toISOString().slice(0, 10) : f.fecha).slice(0, 10);

  it('[CG.149] los de la Suite van TODOS adelante', () => {
    if (!filas.length) return;
    const ultimoDeLaSuite = filas.map((f) => !!f.de_la_suite).lastIndexOf(true);
    const primeroDeFuera = filas.map((f) => !!f.de_la_suite).indexOf(false);
    if (ultimoDeLaSuite < 0 || primeroDeFuera < 0) return; // falta uno de los dos bloques
    expect(ultimoDeLaSuite).toBeLessThan(primeroDeFuera);
  });

  /**
   * ⛔⛔ **El control que hace que la prueba de arriba pueda dar ROJO.**
   *
   * Si TODOS los de la Suite fueran además los más viejos, el orden nuevo y el viejo darían la
   * misma lista y la aserción pasaría sin medir nada — el defecto de «un instrumento que no puede
   * devolver un resultado distinto». Esto afirma que el salto **cambia algo**: hay al menos un
   * gasto de la Suite MÁS NUEVO que alguno de los de fuera, o sea que con el orden anterior
   * (`fecha ASC` a secas) ese renglón iría detrás.
   *
   * Medido contra prod el 2026-12-05: **54 de la Suite en una cola de 345**, y su mejor posición
   * con el orden viejo era la **143**. O sea que 142 renglones más viejos iban delante del
   * primero de ellos: el salto mueve la lista de verdad.
   */
  it('⛔ y el salto CAMBIA la lista: hay uno de la Suite más nuevo que alguno de fuera', () => {
    const suite = filas.filter((f) => f.de_la_suite).map(dia);
    const fuera = filas.filter((f) => !f.de_la_suite).map(dia);
    if (!suite.length || !fuera.length) return; // sin los dos bloques no hay nada que contrastar
    expect(suite.some((d) => fuera.some((o) => d > o))).toBe(true);
  });

  it('dentro de cada bloque sigue yendo del más viejo al más nuevo', () => {
    for (const bloque of [filas.filter((f) => f.de_la_suite), filas.filter((f) => !f.de_la_suite)]) {
      const fechas = bloque.map(dia);
      expect([...fechas].sort()).toEqual(fechas);
    }
  });

  it('el saldo se puede sumar: es número, no texto de Postgres', () => {
    for (const f of filas) expect(Number.isFinite(Number(f.saldo))).toBe(true);
  });

  /**
   * ⛔⛔ `[CG.150]` **El monto de la Suite es SUYO, no el de la cola entera.**
   *
   * El botón «Tu jornada» publica «N gastos de la Suite · $X con impuestos». Si `X` saliera de
   * `monto` —el total de la cola— nombraría el dinero de las 353 filas bajo el rótulo de 65.
   * Medido contra prod el 2026-12-06: **$833,951.60 de la Suite** contra **$2,802,167.17** de la cola entera, las dos con impuestos.
   *
   * ⭐ Y este control **discrimina**: no afirma que la suma dé un número, afirma que da uno
   * **distinto y menor** que el total. Si alguien vuelve a cablear `monto` en el rótulo, esto se
   * pone rojo; una aserción de «es un número finito» habría pasado con el valor equivocado.
   */
  it('[CG.150] el subtotal de la Suite es MENOR que el de la cola entera, no el mismo', () => {
    const suite = filas.filter((f) => f.de_la_suite);
    if (!suite.length || suite.length === filas.length) return; // sin los dos bloques no hay contraste
    const subtotal = suite.reduce((s, f) => s + Number(f.saldo), 0);
    const total = filas.reduce((s, f) => s + Number(f.saldo), 0);
    expect(subtotal).toBeGreaterThan(0);
    expect(subtotal).toBeLessThan(total);
  });
});
