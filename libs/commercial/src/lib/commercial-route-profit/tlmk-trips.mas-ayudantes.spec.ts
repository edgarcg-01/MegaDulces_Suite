import knexFactory, { type Knex } from 'knex';
import { TlmkTripsService } from './tlmk-trips.service';

/**
 * `[EMB.MAS-AYUDANTES]` Rentabilidad de los viajes de Telemarketing: la «Comisión de auxiliares» suma
 * a los ayudantes 3 a 6 (`delivery_guides.extra_helpers`, jsonb `[{driver_id, commission}]`), que
 * cobran igual que Ayudante 1 y 2 (David, 2026-12-30).
 *
 * Lo que decide algo y por eso se prueba, sobre el SQL que manda knex DE VERDAD (cliente pg, sin
 * conexión; una conexión falsa contesta):
 *   · `comision_auxiliares` = 1 + 2 + extras, con los extras envueltos en coalesce(…, 0): una guía sin
 *     extras (`'[]'`) suma cero filas → NULL → 0, y su cifra no se mueve (REGRESIÓN);
 *   · el chofer, los viáticos y los gastos de ruta no cambian;
 *   · knex no se come ningún parámetro (GOTCHAS §5): la consulta de cierres lleva un solo $1, la lista
 *     de llaves;
 *   · lo que contesta la base llega tal cual al costo del viaje.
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
  return { svc: new TlmkTripsService(tk as never), consultas };
}

const PARADA = {
  sucursal: '06', sucursal_nombre: 'SUCURSAL PRUEBA', guia: '0000101', fecha: '2026-12-10',
  cliente_code: 'C0001', destino_ciudad: 'CIUDAD PRUEBA', vendedor_code: 'V01', vendedor_nombre: 'VENDEDOR PRUEBA', total: 10000,
};
const CIERRE = {
  sucursal: '06', guia: '0000101', shipment_id: 'e1', cancelado: false, guias: 1, guias_incompletas: 0,
  km: 120, comision_chofer: 500, comision_auxiliares: 1400, viaticos: 300, gastos_ruta: 800,
};

function viajes() {
  return knexGrabador((sql) => {
    if (sql.includes('FROM logistics.shipments s')) return [CIERRE];
    if (sql.includes('min(p.fecha)')) return [];
    if (sql.includes('analytics.v_tlmk_trip_stops')) return [PARADA];
    return [];
  });
}

const sinEspacios = (s: string) => s.replace(/\s+/g, ' ');
const cierres = (consultas: Consulta[]) => consultas.find((c) => c.sql.includes('FROM logistics.shipments s'));

describe('[EMB.MAS-AYUDANTES] Viajes TLMK: la comisión de auxiliares lleva a los ayudantes 3 a 6', () => {
  it('comision_auxiliares = ayudante 1 + ayudante 2 + extras, con los extras envueltos en coalesce(…, 0)', async () => {
    const { svc, consultas } = viajes();
    await svc.viajes({ desde: '2026-12-01', hasta: '2026-12-30' });
    const c = cierres(consultas);
    expect(c, 'la consulta de cierres').toBeDefined();
    expect(sinEspacios(c!.sql)).toContain(
      "coalesce(sum(g.helper1_commission + g.helper2_commission + coalesce((SELECT sum((x->>'commission')::numeric) FROM jsonb_array_elements(g.extra_helpers) x), 0)), 0)::float8 AS comision_auxiliares",
    );
  });

  it('REGRESIÓN: el chofer, los viáticos y los gastos de ruta se calculan igual que antes', async () => {
    const { svc, consultas } = viajes();
    await svc.viajes({ desde: '2026-12-01', hasta: '2026-12-30' });
    const sql = sinEspacios(cierres(consultas)!.sql);
    expect(sql).toContain('coalesce(sum(g.driver_commission), 0)::float8 AS comision_chofer');
    expect(sql).toContain('coalesce(sum(g.per_diem_total), 0)::float8 AS viaticos');
    expect(sql).toContain('FROM logistics.shipment_expenses e WHERE e.shipment_id = s.id) AS gastos_ruta');
    // Los extras sólo entran a la comisión de auxiliares.
    expect(sql.match(/extra_helpers/g)).toHaveLength(1);
  });

  it('knex no se come ningún parámetro: un solo $1 (la lista de llaves) y sin el operador ? de jsonb', async () => {
    const { svc, consultas } = viajes();
    await svc.viajes({ desde: '2026-12-01', hasta: '2026-12-30' });
    const c = cierres(consultas)!;
    expect(c.sql.match(/\$\d+/g)).toEqual(['$1']);
    expect(c.bindings).toEqual([['06|0000101']]);
    expect(c.sql).not.toMatch(/extra_helpers\s*\?/);
  });

  it('lo que contesta la base llega tal cual al costo del viaje (auxiliares y registrado)', async () => {
    const { svc } = viajes();
    const r = await svc.viajes({ desde: '2026-12-01', hasta: '2026-12-30' });
    expect(r.viajes).toHaveLength(1);
    expect(r.viajes[0].estado_costo).toBe('capturado');
    expect(r.viajes[0].costo).toMatchObject({ comision_chofer: 500, comision_auxiliares: 1400, viaticos: 300, gastos_ruta: 800, registrado: 3000 });
  });
});
