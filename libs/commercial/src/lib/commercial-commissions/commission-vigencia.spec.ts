import { CommercialCommissionsService } from './commercial-commissions.service';

/**
 * `[RD.C3.18]` — **La lista de tabuladores dice cuál rige hoy, igual que el motor.**
 *
 * El defecto: `pg` entrega una columna `date` como objeto `Date`, y `String(Date).slice(0, 10)` da
 * «Thu Jan 01». Esa cadena nunca es menor que «2026-…», así que `vigente` salía en falso para TODAS
 * las versiones y la pantalla no sabía cuál era la actual.
 *
 * ⚠️ El doble imita lo que hace `pg`, que es donde vivía el defecto: una columna `date` pedida tal
 * cual regresa un `Date`; pedida con `to_char`, regresa texto. No ejecuta SQL.
 */
interface Version { id: string; familia: string; valid_from: string | null; valid_to: string | null }

const comoPg = (f: string | null) => (f ? new Date(`${f}T00:00:00`) : null);

function trxCon(versiones: Version[]) {
  const qb = (tabla: string) => {
    const self: Record<string, unknown> = {};
    for (const m of ['whereNull', 'whereIn', 'where', 'orderBy']) self[m] = () => self;
    self['select'] = async (...cols: (string | { sql: string })[]) => {
      if (tabla !== 'commercial.commission_scales') return [];
      return versiones.map((v) => Object.fromEntries(cols.map((c) => {
        if (typeof c !== 'string') {
          const m = /to_char\((\w+), 'YYYY-MM-DD'\) AS (\w+)/.exec(c.sql);
          if (!m) throw new Error(`el doble no conoce: ${c.sql}`);
          return [m[2], v[m[1] as keyof Version]];
        }
        if (c === 'valid_from' || c === 'valid_to') return [c, comoPg(v[c])];
        return [c, v[c as keyof Version] ?? null];
      })));
    };
    return self;
  };
  return Object.assign((tabla: string) => qb(tabla), {
    raw: (sql: string) => (sql.startsWith('to_char') ? { sql } : Promise.resolve({ rows: [{ ultimo_cerrado: null }] })),
  });
}

function listar(versiones: Version[]) {
  const trx = trxCon(versiones);
  const tk = { run: async (cb: (t: unknown) => unknown) => cb(trx) } as never;
  return new CommercialCommissionsService(tk, {} as never).listScales();
}

describe('[RD.C3.18] qué versión del tabulador rige hoy', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-24T18:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });

  it('el doble entrega un `date` como lo entrega pg: un Date, no un texto', async () => {
    const trx = trxCon([{ id: 'a', familia: 'ruta_directa', valid_from: '2026-01-01', valid_to: null }]);
    const [f] = await (trx('commercial.commission_scales') as never as { select: (c: string) => Promise<{ valid_from: unknown }[]> }).select('valid_from');
    expect(f.valid_from).toBeInstanceOf(Date);
  });

  it.each([
    ['abierta desde enero', '2026-01-01', null, true],
    ['empieza hoy', '2026-12-24', null, true],
    ['empieza mañana', '2026-12-25', null, false],
    ['se cierra mañana', '2026-01-01', '2026-12-25', true],
    ['se cerró hoy: ese día ya rige la siguiente', '2026-01-01', '2026-12-24', false],
    ['sin fecha de inicio', null, null, false],
  ])('%s', async (_caso, valid_from, valid_to, esperado) => {
    const r = await listar([{ id: 'a', familia: 'ruta_directa', valid_from, valid_to }]);
    expect(r.escalas[0].vigente).toBe(esperado);
  });

  it('con una versión futura ya capturada, la actual sigue siendo la que rige, en cada familia', async () => {
    const r = await listar([
      { id: 'rd-2027', familia: 'ruta_directa', valid_from: '2027-01-14', valid_to: null },
      { id: 'vec', familia: 'vecinal', valid_from: '2026-10-22', valid_to: null },
      { id: 'rd-2026', familia: 'ruta_directa', valid_from: '2026-01-01', valid_to: '2027-01-14' },
    ]);
    expect(r.escalas.filter((e: { vigente: boolean }) => e.vigente).map((e: { id: string }) => e.id)).toEqual(['vec', 'rd-2026']);
    expect(r.escalas[0].valid_from).toBe('2027-01-14');
  });
});
