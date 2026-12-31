import { ConflictException } from '@nestjs/common';
import knexFactory, { type Knex } from 'knex';
import { LogisticsFleetService } from './logistics-fleet.service';

/**
 * `[EMB.MAS-AYUDANTES]` Dar de baja a una persona del padrón se frena si va en una guía activa, también
 * cuando va de ayudante 3 a 6 (`delivery_guides.extra_helpers`, jsonb `[{driver_id, commission}]`).
 *
 * Lo que decide algo y por eso se prueba, sobre el SQL que arma knex DE VERDAD (cliente pg, sin
 * conexión; una conexión falsa contesta):
 *   · la búsqueda de guías activas lleva el filtro de extras con `@>` y la persona como parámetro;
 *   · NEGATIVA: si la persona va de extra en una guía activa, no se da de baja (409) y no se escribe;
 *   · REGRESIÓN: sin guías activas se da de baja como siempre, y los tres filtros de antes siguen.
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
      const comando = /^\s*update/i.test(cfg.text) ? 'UPDATE' : 'SELECT';
      listo(null, { command: comando, rows: responder(cfg.text, bindings), rowCount: comando === 'UPDATE' ? 1 : 0 });
    },
  };
  Object.assign(db.client, { acquireConnection: async () => conexion, releaseConnection: async () => undefined });
  const tk = { run: <T>(fn: (trx: Knex) => Promise<T>) => fn(db) };
  return { svc: new LogisticsFleetService(tk as never), consultas };
}

const marcadores = (sql: string) => (sql.match(/\$\d+/g) ?? []).length;

const PERSONA = 'a3aaaaaa-0000-4000-8000-000000000003';

/** El padrón tiene a la persona; las guías activas, las que se le pasen. */
function padronCon(guiasActivas: unknown[]) {
  return knexGrabador((sql) => {
    if (sql.includes('from "logistics"."drivers" where "id" = $1')) return [{ id: PERSONA, full_name: 'PERSONA TRES' }];
    if (sql.includes('from "logistics"."delivery_guides"')) return guiasActivas;
    return [];
  });
}

const busquedaDeGuias = (consultas: Consulta[]) => consultas.find((c) => c.sql.includes('from "logistics"."delivery_guides"'));
const escrituras = (consultas: Consulta[]) => consultas.filter((c) => /^\s*update/i.test(c.sql));

describe('[EMB.MAS-AYUDANTES] Baja de una persona del padrón con guías activas', () => {
  it('la búsqueda de guías activas lleva chofer, ayudante 1, ayudante 2 y los extras', async () => {
    const { svc, consultas } = padronCon([]);
    await svc.softDeleteDriver(PERSONA);
    const c = busquedaDeGuias(consultas)!;
    // Tal cual lo compila knex: orWhere({…}) en forma de objeto sale entre paréntesis.
    expect(c.sql).toBe(
      'select * from "logistics"."delivery_guides" where ("driver_id" = $1 or ("helper1_id" = $2) or ("helper2_id" = $3) or extra_helpers @> $4::jsonb) and "status" in ($5, $6) limit $7',
    );
    expect(c.bindings).toEqual([PERSONA, PERSONA, PERSONA, JSON.stringify([{ driver_id: PERSONA }]), 'pendiente', 'en_ruta', 1]);
    expect(marcadores(c.sql)).toBe(c.bindings.length);
  });

  it('NEGATIVA: si va de ayudante extra en una guía activa, no se da de baja y no se escribe nada', async () => {
    const { svc, consultas } = padronCon([{ number: 'GUIA-2026-00099', extra_helpers: [{ driver_id: PERSONA, commission: 0 }] }]);
    const error = await svc.softDeleteDriver(PERSONA).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as Error).message).toContain('GUIA-2026-00099');
    expect(escrituras(consultas)).toHaveLength(0);
  });

  it('REGRESIÓN: sin guías activas se da de baja como siempre', async () => {
    const { svc, consultas } = padronCon([]);
    await expect(svc.softDeleteDriver(PERSONA)).resolves.toEqual({ deleted: true, id: PERSONA });
    const [u] = escrituras(consultas);
    expect(u.sql).toContain('update "logistics"."drivers" set');
    expect(u.bindings).toContain('inactivo');
  });
});
