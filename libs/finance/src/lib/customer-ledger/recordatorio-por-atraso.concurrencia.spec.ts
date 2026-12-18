import 'reflect-metadata';
import { RecordatorioPorAtrasoService } from './recordatorio-por-atraso.service';

/**
 * `[CAU.5]` Dos pasadas cruzadas no mandan dos veces el mismo correo.
 *
 * Medido el 2026-12-17 en el ensayo: la mirada lanzó una segunda pasada mientras la primera seguía mandando, y la
 * segunda reclamó un renglón que la primera tenía en vuelo (seguía `pendiente`, con `attempts` 1): 51 envíos para 50
 * renglones. El arreglo tiene dos capas, y cada una se prueba aquí por separado:
 *  · `correr()` no arranca una pasada si otra sigue en curso;
 *  · el reclamo sólo gana de `attempts` 0 a 1, así que aun con dos procesos cada renglón sale a lo más una vez.
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ENV = {
  CAU_RECORDATORIO_06: 'encendido', CAU_RECORDATORIO_DIAS_VENCIDO: '3', CAU_RECORDATORIO_CADA_DIAS: '7',
  CAU_RECORDATORIO_TOPE_DIA: '10', CAU_RECORDATORIO_HORA_DESDE: '09:00',
};

interface Fila { id: string; sucursal: string; cliente_code: string; reminder_date: string; email: string; status: string; attempts: number; overdue_amount: string; max_days_overdue: number; rehearsal: boolean }

function base() {
  const filas: Fila[] = [];
  const raw = async (sql: string, b: unknown[] = []) => {
    if (/receivables_refresh_runs/.test(sql)) return { rows: [{ '?column?': 1 }] };
    if (/customer_receivables_current/.test(sql)) return { rows: [{ sucursal: '06', cliente_code: 'C1001', dias: 40 }, { sucursal: '06', cliente_code: 'C3003', dias: 20 }] };
    if (/kepler_ods\.kdud/.test(sql)) return { rows: [{ sucursal: '06', cliente_code: 'C1001', correo: 'uno@correo.com' }, { sucursal: '06', cliente_code: 'C3003', correo: 'tres@correo.com' }] };
    if (/max\(reminder_date\)/.test(sql)) return { rows: [] };
    if (/count\(\*\)/.test(sql)) return { rows: [{ n: filas.filter((f) => f.reminder_date === b[1]).length }] };
    if (/^\s*INSERT INTO/.test(sql)) {
      const [, sucursal, cliente_code, reminder_date, email, , rehearsal, overdue_amount, max_days_overdue] = b as [string, string, string, string, string, string, boolean, number, number];
      if (filas.some((f) => f.sucursal === sucursal && f.cliente_code === cliente_code && f.reminder_date === reminder_date)) return { rowCount: 0 };
      filas.push({ id: `id${filas.length}`, sucursal, cliente_code, reminder_date, email, status: 'pendiente', attempts: 0, overdue_amount: String(overdue_amount), max_days_overdue, rehearsal });
      return { rowCount: 1 };
    }
    throw new Error(`SQL no esperado: ${sql.slice(0, 60)}`);
  };
  const tabla = () => {
    let w: Partial<Fila> = {};
    let dia: string | null = null;
    const q = {
      where: (o: Partial<Fila>) => { w = { ...w, ...o }; return q; },
      andWhereRaw: (_s: string, b: string[]) => { dia = b[0]; return q; },
      orderBy: () => q,
      sel: () => filas.filter((f) => Object.entries(w).every(([k, v]) => k === 'tenant_id' || (f as never)[k] === v) && (!dia || f.reminder_date === dia)),
      select: async () => q.sel().map((f) => ({ ...f })),
      update: async (u: Partial<Fila>) => { const hit = q.sel(); hit.forEach((f) => Object.assign(f, u)); return hit.length; },
    };
    return q;
  };
  const trx = Object.assign(tabla, { raw, fn: { now: () => 'now()' } });
  return { tk: { run: async (fn: (t: unknown) => unknown) => fn(trx) }, filas };
}

function servicio(b: ReturnType<typeof base>, mailer: { isConfigured: () => boolean; send: ReturnType<typeof vi.fn> }) {
  const ledger = {
    cartera: vi.fn(async () => ({ clientes: [
      { sucursal: '06', cliente_code: 'C1001', cliente_nombre: 'UNO', cuenta_kind: 'cliente_final', saldo: 900, vencido: 700, solo_resto_vencido: false },
      { sucursal: '06', cliente_code: 'C3003', cliente_nombre: 'TRES', cuenta_kind: 'cliente_final', saldo: 400, vencido: 400, solo_resto_vencido: false },
    ] })),
  };
  const doc = { render: vi.fn(async () => ({ pdf: Buffer.from('%PDF'), nombre: 'estado.pdf' })) };
  return new RecordatorioPorAtrasoService(null as never, b.tk as never, { requireTenantId: () => TENANT } as never, null as never, ledger as never, doc as never, mailer as never);
}

/** Un correo que no contesta hasta que la prueba lo suelta: deja la primera pasada a la mitad del envío. */
function correoLento() {
  const soltar: Array<() => void> = [];
  const send = vi.fn(() => new Promise<{ ok: boolean }>((res) => soltar.push(() => res({ ok: true }))));
  return { mailer: { isConfigured: () => true, send }, soltarTodo: () => soltar.splice(0).forEach((f) => f()), send };
}

const vuelta = () => new Promise<void>((r) => setImmediate(r));

describe('[CAU.5] dos pasadas cruzadas no mandan dos veces', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-17T16:00:00Z')); }); // 10:00 de México
  afterEach(() => vi.useRealTimers());

  it('una segunda pasada mientras la primera manda no reclama el renglón en vuelo', async () => {
    const b = base();
    const c = correoLento();
    const s = servicio(b, c.mailer);

    const p1 = s.pasada(ENV);
    for (let i = 0; i < 20 && c.send.mock.calls.length === 0; i++) await vuelta();
    expect(c.send).toHaveBeenCalledTimes(1); // la primera pasada tiene un correo en vuelo

    const p2 = s.pasada(ENV);
    for (let i = 0; i < 20; i++) { await vuelta(); c.soltarTodo(); }
    const [r1, r2] = await Promise.all([p1, p2]);

    expect(c.send).toHaveBeenCalledTimes(2); // dos renglones, un correo cada uno
    expect(c.send.mock.calls.map((x) => x[0].to[0]).sort()).toEqual(['tres@correo.com', 'uno@correo.com']);
    expect(r1.enviados + r2.enviados).toBe(2);
    expect(b.filas.map((f) => [f.status, f.attempts])).toEqual([['enviado', 1], ['enviado', 1]]);
  });

  it('dos pasadas arrancadas a la vez (las dos leen el renglón antes de reclamarlo) lo mandan una sola vez', async () => {
    const b = base();
    const c = correoLento();
    const s = servicio(b, c.mailer);
    const p1 = s.pasada(ENV);
    const p2 = s.pasada(ENV);
    for (let i = 0; i < 40; i++) { await vuelta(); c.soltarTodo(); }
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(c.send).toHaveBeenCalledTimes(2);
    expect(r1.enviados + r2.enviados).toBe(2);
    expect(b.filas.map((f) => f.attempts)).toEqual([1, 1]);
  });

  it('un renglón reclamado que quedó a la mitad (attempts 1) no se vuelve a mandar', async () => {
    const b = base();
    b.filas.push({ id: 'viejo', sucursal: '06', cliente_code: 'C1001', reminder_date: '2026-12-17', email: 'uno@correo.com', status: 'pendiente', attempts: 1, overdue_amount: '700', max_days_overdue: 40, rehearsal: false });
    const send = vi.fn(async () => ({ ok: true }));
    const s = servicio(b, { isConfigured: () => true, send });
    await s.pasada(ENV);
    expect(send.mock.calls.map((x) => x[0].to[0])).toEqual(['tres@correo.com']);
    expect(b.filas.find((f) => f.id === 'viejo')).toMatchObject({ status: 'pendiente', attempts: 1 });
  });

  it('correr() no arranca otra pasada mientras una sigue en curso', async () => {
    const s = servicio(base(), correoLento().mailer);
    let soltar: () => void = () => undefined;
    const una = vi.fn<() => Promise<void>>()
      .mockImplementationOnce(() => new Promise<void>((r) => { soltar = r; }))
      .mockResolvedValue(undefined);
    (s as unknown as { correrUnaVez: () => Promise<void> }).correrUnaVez = una;

    const a = s.correr();
    const b2 = s.correr();
    await b2;
    expect(una).toHaveBeenCalledTimes(1);
    soltar();
    await a;

    await s.correr(); // terminada la primera, la siguiente sí corre
    expect(una).toHaveBeenCalledTimes(2);
  });
});
