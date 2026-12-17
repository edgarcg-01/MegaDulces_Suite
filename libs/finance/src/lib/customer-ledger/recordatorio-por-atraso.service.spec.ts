import 'reflect-metadata';
import { RecordatorioPorAtrasoService } from './recordatorio-por-atraso.service';

/**
 * `[CAU.5]` El oyente del recordatorio, con una base falsa: apagado no toca nada; sin el recálculo del día espera; una
 * pasada anota y manda; la segunda pasada del mismo día no manda otra vez; lo que el correo no acepta queda fallido.
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ENV = {
  CAU_RECORDATORIO_06: 'encendido', CAU_RECORDATORIO_DIAS_VENCIDO: '3', CAU_RECORDATORIO_CADA_DIAS: '7',
  CAU_RECORDATORIO_TOPE_DIA: '10', CAU_RECORDATORIO_HORA_DESDE: '09:00',
};

interface Fila { id: string; sucursal: string; cliente_code: string; reminder_date: string; email: string; status: string; attempts: number; overdue_amount: string; max_days_overdue: number; rehearsal: boolean; error?: string | null }

function base(opts: { completo?: boolean } = {}) {
  const filas: Fila[] = [];
  const sqls: string[] = [];
  const raw = async (sql: string, b: unknown[] = []) => {
    sqls.push(sql);
    if (/receivables_refresh_runs/.test(sql)) return { rows: opts.completo === false ? [] : [{ '?column?': 1 }] };
    if (/customer_receivables_current/.test(sql)) return { rows: [{ sucursal: '06', cliente_code: 'C1001', dias: 40 }, { sucursal: '06', cliente_code: 'C2002', dias: 1 }] };
    if (/kepler_ods\.kdud/.test(sql)) return { rows: [{ sucursal: '06', cliente_code: 'C1001', correo: 'uno@correo.com' }, { sucursal: '06', cliente_code: 'C2002', correo: 'dos@correo.com' }] };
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
  const tk = { run: vi.fn(async (fn: (t: unknown) => unknown) => fn(trx)) };
  return { tk, filas, sqls };
}

function servicio(b: ReturnType<typeof base>, mailer: { isConfigured: () => boolean; send: ReturnType<typeof vi.fn> } | undefined) {
  const tenantCtx = { requireTenantId: () => TENANT };
  const ledger = {
    cartera: vi.fn(async () => ({ clientes: [
      { sucursal: '06', cliente_code: 'C1001', cliente_nombre: 'UNO', cuenta_kind: 'cliente_final', saldo: 900, vencido: 700, solo_resto_vencido: false },
      { sucursal: '06', cliente_code: 'C2002', cliente_nombre: 'DOS', cuenta_kind: 'cliente_final', saldo: 50, vencido: 50, solo_resto_vencido: false },
    ] })),
  };
  const doc = { render: vi.fn(async () => ({ pdf: Buffer.from('%PDF'), nombre: 'estado.pdf' })) };
  return {
    s: new RecordatorioPorAtrasoService(null as never, b.tk as never, tenantCtx as never, null as never, ledger as never, doc as never, mailer as never),
    ledger, doc,
  };
}

describe('[CAU.5] el oyente del recordatorio por atraso', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-17T16:00:00Z')); }); // 10:00 de México
  afterEach(() => vi.useRealTimers());

  it('apagado: no toca la base ni el correo, y los avisos no lo despiertan', async () => {
    const b = base();
    const mailer = { isConfigured: () => true, send: vi.fn() };
    const { s } = servicio(b, mailer);
    const r = await s.pasada({});
    expect(r).toMatchObject({ hecha: false, enviados: 0 });
    expect(r.nota).toContain('apagado');
    expect(b.tk.run).not.toHaveBeenCalled();
    expect(s.clave({})).toBe('apagado');
  });

  it('antes de la hora y sin correo configurado no sale nada', async () => {
    const b = base();
    const { s } = servicio(b, { isConfigured: () => false, send: vi.fn() });
    expect((await s.pasada({ ...ENV, CAU_RECORDATORIO_HORA_DESDE: '11:00' })).nota).toBe('antes de las 11:00');
    expect((await s.pasada(ENV)).nota).toContain('SMTP');
    expect(b.tk.run).not.toHaveBeenCalled();
  });

  it('sin el recálculo completo de hoy, espera: no anota ni manda', async () => {
    const b = base({ completo: false });
    const mailer = { isConfigured: () => true, send: vi.fn() };
    const { s } = servicio(b, mailer);
    const r = await s.pasada(ENV);
    expect(r).toMatchObject({ hecha: false, anotados: 0 });
    expect(b.filas).toHaveLength(0);
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('anota y manda con el PDF; la segunda pasada del día no manda otra vez', async () => {
    const b = base();
    const mailer = { isConfigured: () => true, send: vi.fn(async () => ({ ok: true })) };
    const { s } = servicio(b, mailer);
    const r = await s.pasada(ENV);
    expect(r).toMatchObject({ hecha: true, anotados: 1, enviados: 1, fallidos: 0 });
    expect(r.nota).toContain('1 poco_atraso');
    expect(b.filas).toEqual([expect.objectContaining({ cliente_code: 'C1001', status: 'enviado', attempts: 1, email: 'uno@correo.com' })]);
    const msg = mailer.send.mock.calls[0][0];
    expect(msg).toMatchObject({ to: ['uno@correo.com'], adjuntos: [expect.objectContaining({ nombre: 'estado.pdf', tipo: 'application/pdf' })] });
    expect(msg.text).toContain('MD06C1001');

    const r2 = await s.pasada(ENV);
    expect(r2).toMatchObject({ anotados: 0, enviados: 0 });
    expect(mailer.send).toHaveBeenCalledTimes(1);
  });

  it('en ensayo sale al buzón interno y no al cliente', async () => {
    const b = base();
    const mailer = { isConfigured: () => true, send: vi.fn(async () => ({ ok: true })) };
    const { s } = servicio(b, mailer);
    const r = await s.pasada({ ...ENV, CAU_RECORDATORIO_ENSAYO_A: 'credito@megadulces.com.mx' });
    expect(r.nota).toContain('ENSAYO');
    expect(mailer.send.mock.calls[0][0].to).toEqual(['credito@megadulces.com.mx']);
    expect(b.filas[0]).toMatchObject({ rehearsal: true, email: 'credito@megadulces.com.mx' });
  });

  it('lo que el correo no acepta queda fallido con su error, y no se reintenta en la misma pasada', async () => {
    const b = base();
    const mailer = { isConfigured: () => true, send: vi.fn(async () => ({ ok: false, error: '550 buzón inexistente' })) };
    const { s } = servicio(b, mailer);
    const r = await s.pasada(ENV);
    expect(r).toMatchObject({ enviados: 0, fallidos: 1 });
    expect(b.filas[0]).toMatchObject({ status: 'fallido', error: '550 buzón inexistente' });
    expect(mailer.send).toHaveBeenCalledTimes(1);
  });
});
