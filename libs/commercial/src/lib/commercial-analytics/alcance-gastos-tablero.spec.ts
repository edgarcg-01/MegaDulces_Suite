import knexFactory from 'knex';
import { alcanceDeGastos, aplicarAlcanceDeGastos } from '@megadulces/platform-core';
import { CommercialAnalyticsController } from './commercial-analytics.controller';
import { CommercialAnalyticsService } from './commercial-analytics.service';

/**
 * ⛔ `[GZ.3b]` — **El alcance por sucursal de la pantalla de Gastos (`/finanzas/gastos-tablero`).**
 *
 * Esta pantalla no sale del servicio de comprobaciones que acotó `[GZ.3]`: sale de
 * `CommercialAnalyticsService.expenseRequests`, donde la sucursal era un filtro que la PERSONA
 * elige, con «Todas» por defecto. Lo que se prueba acá son las dos mitades del candado:
 *
 *  1. que el controlador **resuelva** el alcance y lo haga viajar (y que falle CERRADO si no
 *     puede resolverlo), y
 *  2. que el primitivo, sobre un query builder de knex **de verdad**, produzca el SQL que
 *     corresponde. Hasta ahora `aplicarAlcanceDeGastos` sólo se había probado contra un doble de
 *     tres líneas: un doble no puede equivocarse al escribir SQL, y knex sí.
 *
 * El builder de knex se arma SIN conexión (`client: 'pg'` basta para compilar a texto): no hay
 * base de por medio, así que esto corre en cualquier máquina y en el CI.
 */
const sqlDe = (modo: 'todas' | 'algunas' | 'ninguna', sucursales: string[] = []) => {
  const knex = knexFactory({ client: 'pg' });
  const qb = knex('analytics.expense_requests as r').where('r.tenant_id', 't');
  aplicarAlcanceDeGastos(qb, { modo, sucursales, porque: 'prueba' }, 'r.sucursal');
  return qb.toQuery();
};

describe('[GZ.3b] El alcance por sucursal llega al SQL de la pantalla de Gastos', () => {
  it('⭐ «algunas» se traduce a un IN con esas sucursales, y nada más', () => {
    const sql = sqlDe('algunas', ['06', '08']);
    expect(sql).toContain('"r"."sucursal" in (\'06\', \'08\')');
    expect(sql).not.toContain('false');
  });

  it('⛔ «ninguna» NO devuelve la empresa entera: devuelve cero filas', () => {
    // El modo que se dispara cuando el alcance no se pudo resolver. Si acá saliera un query
    // sin filtro, el fail-closed del controlador sería decorativo.
    expect(sqlDe('ninguna')).toContain('false');
  });

  it('«todas» no agrega ningún filtro de sucursal — ni una lista congelada', () => {
    const sql = sqlDe('todas');
    expect(sql).not.toContain('"r"."sucursal"');
    expect(sql).not.toContain('false');
  });
});

describe('[GZ.3b] El controlador resuelve el alcance y lo hace viajar', () => {
  /** Un servicio espía: no consulta nada, sólo guarda con qué alcance lo llamaron. */
  const espia = () => {
    const visto: Array<{ modo: string; sucursales: string[] }> = [];
    const service = {
      expenseRequests: (_q: unknown, a: { modo: string; sucursales: string[] }) => { visto.push(a); return Promise.resolve('ok'); },
      expensesSucursales: (a: { modo: string; sucursales: string[] }) => { visto.push(a); return Promise.resolve([]); },
    };
    return { visto, service };
  };

  const ctrl = (service: unknown, scope: unknown) =>
    new CommercialAnalyticsController(
      service as never, null as never, null as never, null as never, null as never, scope as never,
    );

  const scopeDe = (mode: string, values: string[] = []) =>
    ({ current: async () => ({ dims: { warehouse: { mode, values } } }) });

  it('⭐ la lista se pide con las sucursales que la persona alcanza', async () => {
    const { visto, service } = espia();
    await ctrl(service, scopeDe('own', ['06'])).expenseRequests(
      undefined, undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined,
      { user: { sub: 'u1', permissions: {} } },
    );
    expect(visto).toHaveLength(1);
    expect(visto[0]).toMatchObject({ modo: 'algunas', sucursales: ['06'] });
  });

  it('⭐ el SELECTOR de sucursales ofrece sólo lo mismo: no puede ofrecer lo que la lista no trae', async () => {
    const { visto, service } = espia();
    await ctrl(service, scopeDe('listed', ['05', '06'])).expensesSucursales({ user: { permissions: {} } });
    expect(visto).toHaveLength(1);
    expect(visto[0]).toMatchObject({ modo: 'algunas', sucursales: ['05', '06'] });
  });

  it('⛔ si el alcance NO se puede resolver, se pide NINGUNA — no la empresa entera', async () => {
    // El peor camino: se dispara justo cuando algo falla, y si fallara hacia afuera nadie lo vería.
    const { visto, service } = espia();
    const roto = { current: async () => { throw new Error('sin contexto de usuario'); } };
    await ctrl(service, roto).expenseRequests(
      undefined, undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined,
      { user: { sub: 'u1', permissions: {} } },
    );
    expect(visto[0].modo).toBe('ninguna');
  });

  it('✅ quien tiene la llave «ver los gastos de todos» sigue viendo todo: el candado acota, no bloquea', async () => {
    const { visto, service } = espia();
    await ctrl(service, scopeDe('own', ['06'])).expenseRequests(
      undefined, undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined,
      { user: { sub: 'u1', permissions: { FINANCE_EXPENSES_VER_ALL: true } } },
    );
    expect(visto[0].modo).toBe('todas');
  });

  it('el alcance que el controlador arma es exactamente el del primitivo (sin traducción propia)', () => {
    expect(alcanceDeGastos({ dims: { warehouse: { mode: 'own', values: ['06'] } } }).modo).toBe('algunas');
  });
});

/**
 * ⛔ **El espía de arriba sustituye al servicio, así que NO ve el filtro de adentro.** Lo midió
 * un mutante: quitarle el alcance a `expensesSucursales` dejaba las ocho pruebas en verde. Acá
 * el servicio es el de verdad y lo sustituido es la BASE — un `trx` que no consulta nada y
 * apunta todo lo que le piden. Es lo que convierte «el alcance viaja» en «el alcance filtra».
 */
describe('[GZ.3b] El servicio APLICA el alcance, no sólo lo recibe', () => {
  /** Un builder encadenable que anota cada filtro. Al `await`, cero filas. */
  const trxFalso = () => {
    const whereIn: Array<[string, readonly string[]]> = [];
    const whereRaw: string[] = [];
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    for (const m of ['where', 'andWhere', 'leftJoin', 'select', 'orderBy', 'limit', 'groupBy', 'join', 'andOn', 'on']) {
      builder[m] = chain;
    }
    builder['whereIn'] = (col: string, vals: readonly string[]) => { whereIn.push([col, vals]); return builder; };
    builder['whereRaw'] = (sql: string) => { whereRaw.push(sql); return builder; };
    builder['first'] = async () => ({});
    builder['then'] = (res: (v: unknown[]) => unknown) => res([]);
    const trx = Object.assign(() => builder, { raw: (sql: string) => sql });
    return { trx, whereIn, whereRaw, builder };
  };

  const servicioCon = (trx: unknown) => {
    // `CommercialAnalyticsService` es un god service de 5,000 líneas con 3 dependencias; acá
    // interesa UN método, así que se le presta su prototipo en vez de construirlo entero.
    const svc = Object.create(CommercialAnalyticsService.prototype) as Record<string, any>;
    svc.tenantCtx = { requireTenantId: () => 't1' };
    svc.tk = { run: async (cb: (t: unknown) => unknown) => cb(trx) };
    svc.expenseRequestCols = async () => new Set<string>();
    svc.misClavesDeGasto = async () => ({ keys: [], areas: 0, nombre: null });
    return svc;
  };

  it('⭐ la lista pide un IN por la sucursal alcanzada, aunque la persona no filtre nada', async () => {
    const { trx, whereIn } = trxFalso();
    await servicioCon(trx).expenseRequests({}, { modo: 'algunas', sucursales: ['06'], porque: 'p' });
    expect(whereIn.some(([col, vals]) => col === 'r.sucursal' && [...vals].join() === '06')).toBe(true);
  });

  it('⛔ con alcance «ninguna» la lista pide CERO filas, no la empresa entera', async () => {
    const { trx, whereRaw, whereIn } = trxFalso();
    await servicioCon(trx).expenseRequests({}, { modo: 'ninguna', sucursales: [], porque: 'p' });
    expect(whereRaw).toContain('false');
    expect(whereIn.filter(([c]) => c === 'r.sucursal')).toHaveLength(0);
  });

  it('⭐ y el SELECTOR de sucursales aplica el mismo alcance — el mutante que sobrevivió', async () => {
    const { trx, whereIn } = trxFalso();
    await servicioCon(trx).expensesSucursales({ modo: 'algunas', sucursales: ['05'], porque: 'p' });
    expect(whereIn.some(([col, vals]) => col === 'e.sucursal' && [...vals].join() === '05')).toBe(true);
  });

  it('el alcance por sucursal NO se puede ensanchar mandando más códigos en la query', async () => {
    // El ataque barato: la pantalla manda `sucursal=00,01,…` esperando que gane el filtro elegido.
    const { trx, whereIn } = trxFalso();
    await servicioCon(trx).expenseRequests(
      { sucursal: ['00', '01', '08'] }, { modo: 'algunas', sucursales: ['06'], porque: 'p' },
    );
    const porAlcance = whereIn.filter(([c, v]) => c === 'r.sucursal' && [...v].join() === '06');
    expect(porAlcance.length).toBeGreaterThan(0); // el alcance sigue puesto…
    expect(whereIn.some(([c, v]) => c === 'r.sucursal' && [...v].includes('00'))).toBe(true); // …además del elegido
    // Los dos conviven como AND: el elegido recorta DENTRO del alcance, nunca lo ensancha.
  });
});
