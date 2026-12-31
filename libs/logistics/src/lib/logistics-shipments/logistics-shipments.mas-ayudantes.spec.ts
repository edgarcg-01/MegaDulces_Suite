import knexFactory, { type Knex } from 'knex';
import { LogisticsShipmentsService, comoAyudanteExtra } from './logistics-shipments.service';

/**
 * `[EMB.MAS-AYUDANTES]` Los embarques de una persona incluyen aquéllos donde va de ayudante 3 a 6
 * (`delivery_guides.extra_helpers`, jsonb `[{driver_id, commission}]`), igual que al 1 y al 2.
 *
 * Lo que decide algo y por eso se prueba, sobre el SQL que arma knex DE VERDAD (cliente pg, sin
 * conexión; una conexión falsa contesta):
 *   · el listado, los conteos por estado y «mis embarques» del chofer llevan el filtro de extras,
 *     con `@>` y un parámetro jsonb que contiene SÓLO a esa persona;
 *   · REGRESIÓN: los tres filtros de siempre (chofer, ayudante 1, ayudante 2) siguen ahí, y sin
 *     persona no se agrega nada;
 *   · knex no se come ningún parámetro (GOTCHAS §5): tantos $n como valores;
 *   · NEGATIVA: el parámetro nunca es `[{}]`, que contendría a CUALQUIER guía con extras.
 */

interface Consulta { sql: string; bindings: readonly unknown[] }

/** knex pg sin conexión: anota el SQL ya numerado ($1, $2…) y contesta con `responder`. */
function knexGrabador(responder: (sql: string, bindings: readonly unknown[]) => unknown[]) {
  const db = knexFactory({ client: 'pg' });
  const consultas: Consulta[] = [];
  const conexion = {
    query(cfg: { text: string; values?: unknown[] }, listo: (err: Error | null, res?: unknown) => void) {
      const bindings = cfg.values ?? [];
      consultas.push({ sql: cfg.text, bindings });
      listo(null, { command: 'SELECT', rows: responder(cfg.text, bindings), rowCount: 0 });
    },
  };
  Object.assign(db.client, { acquireConnection: async () => conexion, releaseConnection: async () => undefined });
  const tk = { run: <T>(fn: (trx: Knex) => Promise<T>) => fn(db) };
  return { tk, consultas };
}

const marcadores = (sql: string) => (sql.match(/\$\d+/g) ?? []).length;

const PERSONA = 'a3aaaaaa-0000-4000-8000-000000000003';
const USUARIO = 'cccccccc-0000-4000-8000-000000000001';
const CONTIENE_A_LA_PERSONA = JSON.stringify([{ driver_id: PERSONA }]);

function servicio(responder: (sql: string, bindings: readonly unknown[]) => unknown[] = () => []) {
  const { tk, consultas } = knexGrabador(responder);
  const ctx = { get: () => ({ tenantId: '00000000-0000-0000-0000-00000000d01c', userId: USUARIO }) };
  const svc = new LogisticsShipmentsService(tk as never, ctx as never, {} as never, {} as never);
  return { svc, consultas };
}

/** Las consultas que filtran por la tripulación de las guías. */
const porTripulacion = (consultas: Consulta[]) => consultas.filter((c) => c.sql.includes('from "logistics"."delivery_guides"'));

describe('[EMB.MAS-AYUDANTES] Listado de embarques filtrado por persona', () => {
  it('el filtro lleva chofer, ayudante 1, ayudante 2 y los extras (con @> y la persona como parámetro jsonb)', async () => {
    const { svc, consultas } = servicio((sql) => (sql.startsWith('select count') ? [{ total: '0' }] : []));
    await svc.list({ driver_id: PERSONA });
    const filtradas = porTripulacion(consultas);
    // El conteo y la página: las dos con el mismo filtro.
    expect(filtradas).toHaveLength(2);
    for (const c of filtradas) {
      expect(c.sql).toContain(
        '(select "shipment_id" from "logistics"."delivery_guides" where ("driver_id" = $1 or "helper1_id" = $2 or "helper2_id" = $3 or extra_helpers @> $4::jsonb))',
      );
      expect(c.bindings.slice(0, 4)).toEqual([PERSONA, PERSONA, PERSONA, CONTIENE_A_LA_PERSONA]);
      expect(marcadores(c.sql)).toBe(c.bindings.length);
    }
  });

  it('REGRESIÓN: sin persona no hay subconsulta a las guías (ni de extras)', async () => {
    const { svc, consultas } = servicio((sql) => (sql.startsWith('select count') ? [{ total: '0' }] : []));
    await svc.list({});
    expect(porTripulacion(consultas)).toHaveLength(0);
    expect(consultas.map((c) => c.sql).join('\n')).not.toContain('extra_helpers');
  });
});

describe('[EMB.MAS-AYUDANTES] Conteo por estado filtrado por persona', () => {
  it('cuenta también los embarques donde la persona va de ayudante 3 a 6', async () => {
    const { svc, consultas } = servicio();
    await svc.counts({ driver_id: PERSONA });
    const [c] = porTripulacion(consultas);
    expect(c.sql).toContain('("driver_id" = $1 or "helper1_id" = $2 or "helper2_id" = $3 or extra_helpers @> $4::jsonb)');
    expect(c.bindings).toEqual([PERSONA, PERSONA, PERSONA, CONTIENE_A_LA_PERSONA]);
    expect(marcadores(c.sql)).toBe(c.bindings.length);
  });
});

describe('[EMB.MAS-AYUDANTES] «Mis embarques» del chofer logueado', () => {
  it('quien va de ayudante 3 a 6 ve sus embarques: la persona sale del padrón por su usuario', async () => {
    const { svc, consultas } = servicio((sql) => (sql.includes('from "logistics"."drivers"') ? [{ id: PERSONA }] : []));
    await svc.myDriverShipments();
    const [c] = porTripulacion(consultas);
    expect(c.sql).toContain(
      '(select "shipment_id" from "logistics"."delivery_guides" where ("driver_id" = $1 or "helper1_id" = $2 or "helper2_id" = $3 or extra_helpers @> $4::jsonb) and "deleted_at" is null)',
    );
    expect(c.bindings.slice(0, 4)).toEqual([PERSONA, PERSONA, PERSONA, CONTIENE_A_LA_PERSONA]);
    expect(marcadores(c.sql)).toBe(c.bindings.length);
    // La persona se buscó por el usuario de la sesión.
    expect(consultas[0].bindings[0]).toBe(USUARIO);
  });

  it('REGRESIÓN: un usuario sin chofer en el padrón sigue recibiendo lista vacía, sin consultar guías', async () => {
    const { svc, consultas } = servicio(() => []);
    await expect(svc.myDriverShipments()).resolves.toEqual([]);
    expect(porTripulacion(consultas)).toHaveLength(0);
  });
});

describe('[EMB.MAS-AYUDANTES] comoAyudanteExtra: el parámetro del filtro', () => {
  it('contiene a la persona y a nadie más', () => {
    expect(comoAyudanteExtra(PERSONA).map((x) => JSON.parse(x))).toEqual([[{ driver_id: PERSONA }]]);
  });

  it('NEGATIVA: sin persona no se arma [{}] (contendría a cualquier guía con extras): va null, que no está en ninguna', () => {
    for (const vacio of [undefined, null, '']) {
      const [json] = comoAyudanteExtra(vacio);
      expect(json).not.toBe('[{}]');
      expect(JSON.parse(json)).toEqual([{ driver_id: null }]);
    }
  });
});
