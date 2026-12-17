import { ConflictException } from '@nestjs/common';
import { clavesDeLaMeta, resumirAvance, sinMedir, type FilaMeta, type FilaResolucion } from './identity-progress';
import { IdentityProgressService } from './identity-progress.service';

/**
 * `[ALC.10.4.1]` El avance del catálogo contra su meta.
 *
 * El valor esperado NO sale de este código: es el conteo que se corrió en prod el 2026-12-15 y que
 * quedó en la ficha de la fase — C 353 activas con 275 limpias, numéricas 1,869 con 1,614.
 */

const META: FilaMeta[] = [
  { key_group: 'C', target_pct: '100.00', due_date: '2026-12-24', owner_area: 'Crédito y Cobranza' },
  { key_group: 'numeric', target_pct: '96.00', due_date: '2026-12-24', owner_area: 'Crédito y Cobranza' },
];

let folio = 0;
const fila = (p: Partial<FilaResolucion>): FilaResolucion => ({
  kepler_code: `${++folio}`, key_group: 'numeric', name: 'Cliente', resolution: 'kepler', pending_reason: null,
  divergent_labels: null, group_codes: null, ...p,
});
const varias = (n: number, p: Partial<FilaResolucion>): FilaResolucion[] => Array.from({ length: n }, () => fila(p));

describe('[ALC.10.4.1] clavesDeLaMeta', () => {
  it('redondea hacia arriba: con el entero de abajo la meta no se alcanza', () => {
    expect(clavesDeLaMeta(1869, 96)).toBe(1795);
    expect((1794 / 1869) * 100).toBeLessThan(96);
    expect((1795 / 1869) * 100).toBeGreaterThanOrEqual(96);
  });

  it('un porcentaje exacto no sube de más', () => {
    expect(clavesDeLaMeta(353, 100)).toBe(353);
    expect(clavesDeLaMeta(50, 96)).toBe(48);
    expect(clavesDeLaMeta(0, 96)).toBe(0);
  });
});

describe('[ALC.10.4.1] resumirAvance', () => {
  const testigo = (): FilaResolucion[] => [
    ...varias(275, { key_group: 'C' }),
    ...varias(62, { key_group: 'C', resolution: 'pending', pending_reason: 'divergent', divergent_labels: 'Nombre' }),
    ...varias(14, { key_group: 'C', resolution: 'pending', pending_reason: 'undecided', group_codes: ['A', 'B'] }),
    ...varias(2, { key_group: 'C', resolution: 'pending', pending_reason: 'two_rfc' }),
    ...varias(1614, {}),
    ...varias(92, { resolution: 'pending', pending_reason: 'divergent' }),
    ...varias(144, { resolution: 'pending', pending_reason: 'undecided', group_codes: ['A', 'B'] }),
    ...varias(19, { resolution: 'pending', pending_reason: 'two_rfc' }),
    ...varias(13, { resolution: 'excluded' }),
    ...varias(22, { key_group: 'other' }),
    ...varias(10, { key_group: 'other', resolution: 'pending', pending_reason: 'divergent' }),
  ];

  it('da lo que se midió en prod el 2026-12-15: faltan 78 con C y 181 numéricas', () => {
    const { groups, outside_goal } = resumirAvance(testigo(), META);
    const [c, n] = groups;
    expect(c).toMatchObject({ group: 'C', active: 353, by_kepler: 275, by_person: 0, pending: 78, missing: 78 });
    expect(n).toMatchObject({ group: 'numeric', active: 1869, by_kepler: 1614, by_person: 0, pending: 255, missing: 181 });
    expect(n.goal).toEqual({ target_pct: 96, target_codes: 1795, due_date: '2026-12-24', owner_area: 'Crédito y Cobranza' });
    expect(outside_goal).toEqual({ internal: 13, other: 32 });
  });

  it('cada cifra cuadra: las partes suman el grupo, los motivos suman lo pendiente y todo suma las claves', () => {
    const { groups, outside_goal, keys } = resumirAvance(testigo(), META);
    for (const g of groups) {
      expect(g.by_kepler + g.by_person + g.pending).toBe(g.active);
      expect(Object.values(g.pending_by_reason).reduce((a, b) => a + b, 0)).toBe(g.pending);
    }
    expect(groups.reduce((a, g) => a + g.active, 0) + outside_goal.internal + outside_goal.other).toBe(keys.length);
  });

  it('D-g: lo que decide una persona cuenta para la meta, y se separa de lo que Kepler ya decía', () => {
    const filas = testigo();
    for (const f of filas.filter((x) => x.key_group === 'C' && x.pending_reason === 'undecided').slice(0, 10)) {
      f.resolution = 'person';
      f.pending_reason = null;
    }
    const [c] = resumirAvance(filas, META).groups;
    expect(c).toMatchObject({ by_kepler: 275, by_person: 10, pending: 68, missing: 68 });
  });

  it('pasada la meta, faltan 0 y no un número negativo', () => {
    const [, n] = resumirAvance(varias(100, {}), META).groups;
    expect(n.missing).toBe(0);
  });

  it('⛔ NEGATIVA: sin meta vigente no se inventa una', () => {
    const [c] = resumirAvance(testigo(), []).groups;
    expect(c.goal).toBeNull();
    expect(c.missing).toBeNull();
  });

  it('una clave de un grupo dice con cuáles comparte, sin nombrarse a sí misma', () => {
    const { keys } = resumirAvance([fila({ kepler_code: '10045', group_codes: ['10045', 'C1003'] })], META);
    expect(keys[0].shares_with).toEqual(['C1003']);
  });
});

describe('[ALC.10.4.1] IdentityProgressService.progress', () => {
  function armar(o: { filas?: FilaResolucion[]; latido?: () => unknown } = {}) {
    const sql: string[] = [];
    const raw = async (q: string) => {
      sql.push(q);
      if (q.includes('alc10:avance')) return { rows: o.filas ?? [fila({})] };
      if (q.includes('alc10:metas')) return { rows: META };
      return { rows: [o.latido ? o.latido() : { last_push_at: '2026-12-16T12:00:00Z' }] };
    };
    const trx = { raw, transaction: async (fn: (t: unknown) => unknown) => fn({ raw }) };
    const svc = new IdentityProgressService({ run: async (fn: (t: unknown) => unknown) => fn(trx) } as never);
    return { svc, sql };
  }

  it('publica la ventana y la edad del maestro', async () => {
    const r = await armar().svc.progress();
    expect(r.window_days).toBe(90);
    expect(r.kepler_as_of).toBe('2026-12-16T12:00:00.000Z');
  });

  it('si la edad no se puede leer, el avance sale y la edad queda sin dato', async () => {
    const r = await armar({ latido: () => { throw new Error('permission denied'); } }).svc.progress();
    expect(r.kepler_as_of).toBeNull();
    expect(r.keys).toHaveLength(1);
  });

  it('⛔ NEGATIVA: si no se ven las decisiones se dice; no sale un avance a medias', async () => {
    const filas = [fila({}), fila({ resolution: null })];
    expect(sinMedir(filas)).toBe(1);
    await expect(armar({ filas }).svc.progress()).rejects.toThrow(ConflictException);
  });

  it('⛔ no escribe nada: sólo SELECT', async () => {
    const { svc, sql } = armar();
    await svc.progress();
    for (const q of sql) expect(q).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|ALTER)\b/);
  });
});
