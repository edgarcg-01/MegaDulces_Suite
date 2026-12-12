import type { Knex } from 'knex';
import { AnalyticsRefreshService } from './analytics-refresh.service';

/**
 * `[NP.13]`/`[NP.14]` — **Algunas matvistas se refrescan con ajustes propios**, y una matvista
 * vacía no espera su cadencia.
 *
 *  · Sin JIT (`[NP.13]`): en `mv_new_products` las estimaciones infladas disparaban la compilación
 *    JIT. Medido en local, **4.8 s con JIT contra 70 ms sin él**, mismo resultado.
 *  · Con tope de tiempo (`[NP.14]`): su primer poblado en prod corrió más de 9 min con un plan
 *    cuadrático, y mientras tanto el ciclo de 15 min no refrescó ninguna otra matvista.
 *
 * Los ajustes van con `SET LOCAL` dentro de una transacción para que valgan SÓLO para ese REFRESH:
 * un `SET` suelto quedaría pegado a la conexión del pool y afectaría a todo lo que la use después.
 *
 * ⚠️ Esto NO ejecuta SQL: comprueba qué sentencias se mandan y en qué orden. Que el REFRESH con
 * esos ajustes funcione dentro de una transacción (también CONCURRENTLY) se verificó contra
 * Postgres 18 local; la matvista la cubre `database/tests/test-newdb-new-products.js`.
 */

type Fila = Record<string, unknown>;

/**
 * Un knex falso que anota cada sentencia, si iba dentro de una transacción, y responde las
 * consultas a `pg_class`. `vacias` = las matvistas que nacieron `WITH NO DATA` y nadie pobló.
 */
function knexFalso(vacias: string[] = []) {
  const sentencias: string[] = [];
  let dentro = 0;
  const raw = async (sql: string, binds?: unknown[]): Promise<{ rows: Fila[] }> => {
    sentencias.push(`${dentro ? '[trx] ' : ''}${sql}`);
    if (/FROM pg_class/.test(sql)) {
      const mv = String(binds?.[0]);
      return { rows: [{ relkind: 'm', relispopulated: !vacias.includes(mv) }] };
    }
    return { rows: [] };
  };
  const k = {
    raw,
    transaction: async (fn: (trx: { raw: typeof raw }) => Promise<unknown>) => {
      dentro += 1;
      try {
        return await fn({ raw });
      } finally {
        dentro -= 1;
      }
    },
  } as unknown as Knex;
  const refrescos = (): string[] => sentencias.filter((s) => s.includes('REFRESH MATERIALIZED VIEW'));
  return { k, sentencias, refrescos };
}

type ConRefresco = { refrescarMv(admin: Knex, mv: string, concurrently: string): Promise<void> };

const NUEVOS = 'analytics.mv_new_products';
/** Otra matvista de `everyMin: 30`, para comprobar que la cadencia sigue mandando sobre las pobladas. */
const OTRA_DE_30 = 'analytics.mv_rd_route_daily_200d';

describe('[NP.13][NP.14] REFRESH con ajustes propios', () => {
  it('mv_new_products: sin JIT, sin merge join [OPS.IO.4], con tope de tiempo, y el REFRESH en la MISMA transacción', async () => {
    const { k, sentencias } = knexFalso();
    const svc = new AnalyticsRefreshService(k) as unknown as ConRefresco;
    await svc.refrescarMv(k, NUEVOS, 'CONCURRENTLY ');
    expect(sentencias).toEqual([
      '[trx] SET LOCAL jit = off',
      '[trx] SET LOCAL enable_mergejoin = off',
      "[trx] SET LOCAL statement_timeout = '180s'",
      `[trx] REFRESH MATERIALIZED VIEW CONCURRENTLY ${NUEVOS}`,
    ]);
  });

  it('el primer poblado (sin CONCURRENTLY) también lleva los ajustes', async () => {
    const { k, sentencias } = knexFalso();
    const svc = new AnalyticsRefreshService(k) as unknown as ConRefresco;
    await svc.refrescarMv(k, NUEVOS, '');
    expect(sentencias).toEqual([
      '[trx] SET LOCAL jit = off',
      '[trx] SET LOCAL enable_mergejoin = off',
      "[trx] SET LOCAL statement_timeout = '180s'",
      `[trx] REFRESH MATERIALIZED VIEW ${NUEVOS}`,
    ]);
  });

  it('[PR.V12][OPS.IO.6] la cascada de precio: CON nested loops (sin ellos lee kdm1 entera por renglón), tope de 10 min, en la MISMA transacción', async () => {
    const { k, sentencias } = knexFalso();
    const svc = new AnalyticsRefreshService(k) as unknown as ConRefresco;
    await svc.refrescarMv(k, 'analytics.mv_price_waterfall_sku', 'CONCURRENTLY ');
    expect(sentencias).toEqual([
      '[trx] SET LOCAL jit = off',
      "[trx] SET LOCAL statement_timeout = '600s'",
      '[trx] REFRESH MATERIALIZED VIEW CONCURRENTLY analytics.mv_price_waterfall_sku',
    ]);
  });

  it('[VEX.6] la venta diaria de Kepler: sin nested loops, con tope de 10 min, en la MISMA transacción', async () => {
    const { k, sentencias } = knexFalso();
    const svc = new AnalyticsRefreshService(k) as unknown as ConRefresco;
    await svc.refrescarMv(k, 'analytics.mv_kepler_sales_daily', 'CONCURRENTLY ');
    expect(sentencias).toEqual([
      '[trx] SET LOCAL enable_nestloop = off',
      "[trx] SET LOCAL statement_timeout = '600s'",
      '[trx] REFRESH MATERIALIZED VIEW CONCURRENTLY analytics.mv_kepler_sales_daily',
    ]);
  });

  it('[PQ.150] la factura ligada a su aplicación: con tope de 2 min, en la MISMA transacción', async () => {
    const { k, sentencias } = knexFalso();
    const svc = new AnalyticsRefreshService(k) as unknown as ConRefresco;
    await svc.refrescarMv(k, 'analytics.mv_supplier_invoice_application', 'CONCURRENTLY ');
    expect(sentencias).toEqual([
      "[trx] SET LOCAL statement_timeout = '120s'",
      '[trx] REFRESH MATERIALIZED VIEW CONCURRENTLY analytics.mv_supplier_invoice_application',
    ]);
  });

  it('[negativa] las demás matvistas se refrescan como siempre: sin transacción ni ajustes', async () => {
    const { k, sentencias } = knexFalso();
    const svc = new AnalyticsRefreshService(k) as unknown as ConRefresco;
    await svc.refrescarMv(k, 'analytics.mv_wincaja_sales_daily', 'CONCURRENTLY ');
    expect(sentencias).toEqual(['REFRESH MATERIALIZED VIEW CONCURRENTLY analytics.mv_wincaja_sales_daily']);
    expect(sentencias.some((s) => /jit|statement_timeout|nestloop/i.test(s))).toBe(false);
  });
});

describe('[NP.14] una matvista VACÍA no espera su cadencia', () => {
  // 11:20 = fuera del turno de las de `everyMin: 30` (sólo tocan en :00-:14 y :30-:44).
  const fueraDeTurno = new Date(2026, 9, 8, 11, 20, 0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(fueraDeTurno);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('vacía: se puebla en el tick aunque no le toque, y sin CONCURRENTLY', async () => {
    const { k, refrescos } = knexFalso([NUEVOS]);
    await new AnalyticsRefreshService(k).refreshAll('cron');
    expect(refrescos()).toContain(`[trx] REFRESH MATERIALIZED VIEW ${NUEVOS}`);
    // La cadencia sigue mandando sobre las pobladas: la otra de 30 min no se toca a las 11:20.
    expect(refrescos().some((s) => s.includes(OTRA_DE_30))).toBe(false);
  });

  it('[negativa] poblada: a las 11:20 no le toca y no se refresca', async () => {
    const { k, refrescos } = knexFalso();
    await new AnalyticsRefreshService(k).refreshAll('cron');
    expect(refrescos().some((s) => s.includes(NUEVOS))).toBe(false);
  });
});

/**
 * `[PQ.61]` La venta diaria de Kepler pasa a ser TABLA mantenida por evento. En el ciclo nocturno ya
 * no se refresca: se llama a su árbitro. Lo que importa es lo que cuelga de ella: con el árbitro sano
 * sus dependientes se refrescan; con el árbitro en contra, no (igual que con una matvista rota).
 * Y mientras siga siendo matvista (este código va desplegado ANTES de la migración), nada cambia.
 */
describe('[PQ.61] el ciclo nocturno y la venta diaria mantenida por evento', () => {
  const KEPLER = 'analytics.mv_kepler_sales_daily';
  const MENSUAL = 'analytics.mv_sellout_monthly'; // depende de KEPLER en el ciclo nocturno

  function knexNocturno(relkindKepler: 'm' | 'r', arbitro: Fila | null) {
    const sentencias: string[] = [];
    const raw = async (sql: string, binds?: unknown[]): Promise<{ rows: Fila[] }> => {
      sentencias.push(sql);
      if (/FROM pg_class/.test(sql)) {
        const mv = String(binds?.[0]);
        return { rows: [{ relkind: mv === KEPLER ? relkindKepler : 'm', relispopulated: true }] };
      }
      if (/kepler_sales_daily_arbitro\(\)/.test(sql)) return { rows: [{ r: arbitro }] };
      return { rows: [] };
    };
    const k = { raw, transaction: async (fn: (trx: { raw: typeof raw }) => Promise<unknown>) => fn({ raw }) } as unknown as Knex;
    const refrescos = (): string[] => sentencias.filter((s) => s.includes('REFRESH MATERIALIZED VIEW'));
    return { k, sentencias, refrescos };
  }

  it('tabla con árbitro sano: no la refresca, llama al árbitro y SÍ refresca a sus dependientes', async () => {
    const { k, sentencias, refrescos } = knexNocturno('r', { ok: true, pendientes: 0, errores_24h: 0 });
    await new AnalyticsRefreshService(k).refreshWincajaDaily();
    expect(sentencias).toContain('SELECT analytics.kepler_sales_daily_arbitro() AS r');
    expect(refrescos().some((s) => s.includes(KEPLER))).toBe(false);
    expect(refrescos().some((s) => s.includes(MENSUAL))).toBe(true);
  });

  it('[negativa] árbitro en contra: sus dependientes NO se refrescan', async () => {
    const { k, refrescos } = knexNocturno('r', { ok: false, pendientes: 12, errores_24h: 0 });
    await new AnalyticsRefreshService(k).refreshWincajaDaily();
    expect(refrescos().some((s) => s.includes(MENSUAL))).toBe(false);
  });

  it('[negativa] el árbitro no contesta: cuenta como falla', async () => {
    const { k, refrescos } = knexNocturno('r', null);
    await new AnalyticsRefreshService(k).refreshWincajaDaily();
    expect(refrescos().some((s) => s.includes(MENSUAL))).toBe(false);
  });

  it('mientras siga siendo matvista se refresca como siempre y el árbitro no se llama', async () => {
    const { k, sentencias, refrescos } = knexNocturno('m', null);
    await new AnalyticsRefreshService(k).refreshWincajaDaily();
    expect(refrescos()).toContain(`REFRESH MATERIALIZED VIEW CONCURRENTLY ${KEPLER}`);
    expect(sentencias.some((s) => s.includes('kepler_sales_daily_arbitro'))).toBe(false);
    expect(refrescos().some((s) => s.includes(MENSUAL))).toBe(true);
  });
});

/**
 * `[OPS.WAL.1]` El sello del refresco va FUERA de las filas de la matvista (`analytics.mv_refresh_stamps`).
 *
 * Un `now()` en cada fila hacía que `REFRESH … CONCURRENTLY` reescribiera la matvista entera aunque el dato
 * no se moviera: medido el 2026-12-08, `mv_unit_truth` escribía 126 MB de WAL por refresco con 0 de 251,372
 * filas cambiadas de verdad. Lo que se prueba acá es el contrato del sello, no el SQL (el doble no ejecuta).
 */
describe('[OPS.WAL.1] cada refresco bueno deja su sello, y el sello nunca dice «más nuevo»', () => {
  const UNIT = 'analytics.mv_unit_truth';

  type Llamada = { sql: string; binds: unknown[]; at: number };
  function knexSello(opts: { fallaRefrescoDe?: string; fallaSello?: boolean; nocturno?: boolean } = {}) {
    const llamadas: Llamada[] = [];
    const raw = async (sql: string, binds: unknown[] = []): Promise<{ rows: Fila[] }> => {
      llamadas.push({ sql, binds, at: Date.now() });
      if (/FROM pg_class/.test(sql)) return { rows: [{ relkind: 'm', relispopulated: true }] };
      if (opts.fallaRefrescoDe && sql.includes(`REFRESH MATERIALIZED VIEW CONCURRENTLY ${opts.fallaRefrescoDe}`)) {
        throw new Error('el refresco se cayó');
      }
      if (opts.fallaSello && sql.includes('mv_refresh_stamps')) {
        throw new Error('relation "analytics.mv_refresh_stamps" does not exist');
      }
      return { rows: [] };
    };
    const k = { raw, transaction: async (fn: (trx: { raw: typeof raw }) => Promise<unknown>) => fn({ raw }) } as unknown as Knex;
    const sellos = () => llamadas.filter((l) => l.sql.includes('INSERT INTO analytics.mv_refresh_stamps'));
    return { k, llamadas, sellos };
  }

  it('el ciclo de 30 min sella cada matvista que refresca, DESPUÉS del REFRESH y con la hora de ANTES', async () => {
    const { k, llamadas, sellos } = knexSello();
    await new AnalyticsRefreshService(k).refreshAll('manual');

    const iRefresco = llamadas.findIndex((l) => l.sql === `REFRESH MATERIALIZED VIEW CONCURRENTLY ${UNIT}`);
    const iSello = llamadas.findIndex((l) => l.sql.includes('mv_refresh_stamps') && l.binds[0] === UNIT);
    expect(iRefresco).toBeGreaterThanOrEqual(0);
    expect(iSello).toBeGreaterThan(iRefresco); // sólo se sella lo que ya terminó bien
    // La hora del sello no es posterior al momento en que se MANDÓ el REFRESH: la foto es la de su arranque.
    expect(Date.parse(String(llamadas[iSello].binds[1]))).toBeLessThanOrEqual(llamadas[iRefresco].at);
    // Una fila por matvista refrescada, no una por pasada.
    const refrescadas = llamadas.filter((l) => l.sql.startsWith('REFRESH MATERIALIZED VIEW')).length;
    expect(sellos()).toHaveLength(refrescadas);
    // Y nunca retrocede: el ciclo nocturno sella la misma matvista.
    expect(sellos()[0].sql).toMatch(/WHERE s\.refreshed_at < EXCLUDED\.refreshed_at/);
  });

  it('[negativa] un REFRESH que falla NO deja sello', async () => {
    const { k, sellos } = knexSello({ fallaRefrescoDe: UNIT });
    const r = await new AnalyticsRefreshService(k).refreshAll('manual');
    expect(r.results.find((x) => x.mv === UNIT)?.ok).toBe(false);
    expect(sellos().some((l) => l.binds[0] === UNIT)).toBe(false);
  });

  it('[negativa] si el sello no se puede escribir, el refresco sigue contando como bueno', async () => {
    const { k } = knexSello({ fallaSello: true });
    const r = await new AnalyticsRefreshService(k).refreshAll('manual');
    expect(r.results.find((x) => x.mv === UNIT)?.ok).toBe(true);
    expect(r.results.filter((x) => !x.ok)).toEqual([]);
  });

  it('el ciclo nocturno también sella lo que refresca, con la hora de ANTES', async () => {
    const { k, llamadas } = knexSello();
    await new AnalyticsRefreshService(k).refreshWincajaDaily();
    const refresco = llamadas.find((l) => l.sql === `REFRESH MATERIALIZED VIEW CONCURRENTLY ${UNIT}`);
    const sello = llamadas.find((l) => l.sql.includes('mv_refresh_stamps') && l.binds[0] === UNIT);
    expect(refresco).toBeDefined();
    expect(sello).toBeDefined();
    expect(Date.parse(String(sello!.binds[1]))).toBeLessThanOrEqual(refresco!.at);
  });
});

/**
 * `[OPS.MV.1]` El turno de una matvista se puede correr 15 min (`offsetMin`) para que no caigan todas a
 * la hora en punto. `mv_logistics_guide_cost` (30 min, desfase 15) toca en :15 y :45; la de 30 min sin
 * desfase sigue en :00 y :30.
 */
describe('[OPS.MV.1] el desfase reparte el refresco en la hora', () => {
  const GUIA = 'analytics.mv_logistics_guide_cost';
  afterEach(() => {
    vi.useRealTimers();
  });
  async function aLas(h: number, m: number): Promise<string[]> {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 11, h, m, 0));
    const { k, refrescos } = knexFalso();
    await new AnalyticsRefreshService(k).refreshAll('cron');
    return refrescos();
  }

  it('con desfase: se refresca a las 11:15 y a las 11:45', async () => {
    expect((await aLas(11, 15)).some((s) => s.includes(GUIA))).toBe(true);
    expect((await aLas(11, 45)).some((s) => s.includes(GUIA))).toBe(true);
  });

  it('[negativa] con desfase: a las 11:00 y a las 11:30 no le toca', async () => {
    expect((await aLas(11, 0)).some((s) => s.includes(GUIA))).toBe(false);
    expect((await aLas(11, 30)).some((s) => s.includes(GUIA))).toBe(false);
  });

  it('sin desfase: la otra de 30 min sigue a las 11:00 y no a las 11:15', async () => {
    expect((await aLas(11, 0)).some((s) => s.includes(OTRA_DE_30))).toBe(true);
    expect((await aLas(11, 15)).some((s) => s.includes(OTRA_DE_30))).toBe(false);
  });
});
