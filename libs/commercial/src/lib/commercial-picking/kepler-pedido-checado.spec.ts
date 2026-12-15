import { camposDelResultado, decidirChecado, INTENTOS_MAX, permisosChecado, sentenciasChecado, type PedidoEnKepler } from './kepler-pedido-checado';
import { llaveFolio, porQueNoSeEncola, type ChecadoTerminado } from './checado-kepler.service';
import { KeplerPedidoChecadoAdapter } from './kepler-pedido-checado.adapter';

/**
 * `[GP.12.4]` (2026-12-14) Pasar a CHECADO en Kepler un pedido que la Suite checó sin diferencias (primer tiempo de D27,
 * ADR-117). La regla es la medida en §2.2 del plan: sólo SURTIDO y abierto; `c53` = `c52`; la cabecera no se recalcula.
 */
const P = (x: Partial<PedidoEnKepler> = {}): PedidoEnKepler => ({ estatus: 'SURTIDO', estado: 'N', renglones: 4, sin_surtida: 0, ...x });

describe('[GP.12.4] decidirChecado', () => {
  it('SURTIDO, abierto, mismos renglones y todo surtido: se escribe', () => {
    expect(decidirChecado({ pedido: P(), coincidencias: 1, renglones_suite: 4 })).toEqual({ ok: true });
  });
  it('ya CHECADO: no se escribe otra vez y se marca para revisar', () => {
    expect(decidirChecado({ pedido: P({ estatus: 'CHECADO' }), coincidencias: 1, renglones_suite: 4 })).toMatchObject({ ok: false, ya_estaba: true });
  });
  it.each([
    ['no existe', { pedido: null, coincidencias: 0, renglones_suite: 4 }, 'no tiene ese pedido'],
    ['llave repetida', { pedido: P(), coincidencias: 2, renglones_suite: 4 }, '2 pedidos'],
    ['cancelado', { pedido: P({ estado: 'C' }), coincidencias: 1, renglones_suite: 4 }, 'estado C'],
    ['autorizado', { pedido: P({ estatus: 'AUTORIZADO' }), coincidencias: 1, renglones_suite: 4 }, 'AUTORIZADO'],
    ['embarcado', { pedido: P({ estatus: 'EMBARCADO', estado: 'A' }), coincidencias: 1, renglones_suite: 4 }, 'estado A'],
    ['cambió de renglones', { pedido: P({ renglones: 5 }), coincidencias: 1, renglones_suite: 4 }, 'cambió después de surtirlo'],
    ['sin surtida', { pedido: P({ sin_surtida: 1 }), coincidencias: 1, renglones_suite: 4 }, 'sin cantidad surtida'],
    ['sin renglones', { pedido: P({ renglones: 0 }), coincidencias: 1, renglones_suite: 0 }, 'no tiene renglones'],
  ])('%s: no se escribe', (_n, e, motivo) => {
    const d = decidirChecado(e as Parameters<typeof decidirChecado>[0]);
    expect(d.ok).toBe(false);
    if (!d.ok) { expect(d.motivo).toContain(motivo); expect(d.ya_estaba).toBe(false); }
  });
});

describe('[GP.12.4] sentenciasChecado', () => {
  const s = sentenciasChecado({ sucursal: '01', serie: 1, folio: '0002781', renglones: 4, hora: '16:05' });
  it('la cabecera repite en el WHERE lo leído (SURTIDO y abierto) y sólo toca c11 y c69', () => {
    expect(s[0].sql).toMatch(/SET c11 = 'CHECADO', c69 = \$4\s/);
    expect(s[0].sql).toContain(`upper(btrim(c11::text)) = 'SURTIDO'`);
    expect(s[0].sql).toContain(`btrim(c43) = 'N'`);
    expect(s[0].params).toEqual(['01', '1', '0002781', '16:05']);
    expect(s[0].esperadas).toBe(1);
  });
  it('los renglones copian la surtida a la checada, en su unidad, y deben ser todos', () => {
    expect(s[1].sql).toMatch(/SET c53 = c52 WHERE/);
    expect(s[1].esperadas).toBe(4);
  });
  it('no toca lo no decodificado (c83, c84, c102) ni recalcula importes', () => {
    const todo = s.map((x) => x.sql).join(' ');
    for (const c of ['c83', 'c84', 'c102', 'c13', 'c14', 'c15', 'c16', 'c42']) expect(todo).not.toMatch(new RegExp(`\\b${c}\\s*=`));
  });
  it('pide sólo los permisos de GP.12.0e que usa', () => {
    expect(permisosChecado()).toEqual([
      `has_column_privilege(current_user, 'md.kdm1', 'c11', 'UPDATE')`,
      `has_column_privilege(current_user, 'md.kdm1', 'c69', 'UPDATE')`,
      `has_column_privilege(current_user, 'md.kdm2', 'c53', 'UPDATE')`,
    ]);
  });
});

describe('[GP.12.4] la bandeja', () => {
  const C = (x: Partial<ChecadoTerminado> = {}): ChecadoTerminado =>
    ({ check_id: 'c', sucursal: '01', serie: 1, folio: '2781', renglones: 4, diferencias: 0, checked_by: 'u', ...x });
  it('entra sólo sin diferencias y con el interruptor encendido', () => {
    expect(porQueNoSeEncola(C(), { encendida: true })).toBeNull();
    expect(porQueNoSeEncola(C({ diferencias: 1 }), { encendida: true })).toContain('diferencias');
    expect(porQueNoSeEncola(C(), { encendida: false })).toContain('apagado');
    expect(porQueNoSeEncola(C(), null)).toContain('no tiene interruptor');
    expect(porQueNoSeEncola(C({ folio: 'X1' }), { encendida: true })).toContain('folio');
    expect(porQueNoSeEncola(C({ serie: null }), { encendida: true })).toContain('serie');
  });
  it('el folio va con 7 dígitos, como lo guarda Kepler', () => {
    expect(llaveFolio('2781')).toBe('0002781');
    expect(llaveFolio('0002781')).toBe('0002781');
    expect(llaveFolio('12345678')).toBeNull();
    expect(llaveFolio(null)).toBeNull();
  });
  it('tras un intento: escrito, reintento, en duda o rechazado', () => {
    const ahora = '2026-12-14T22:00:00.000Z';
    expect(camposDelResultado({ estado: 'escrito' }, 1, ahora)).toEqual({ status: 'escrito', note: null, written_at: ahora });
    expect(camposDelResultado({ estado: 'rechazado', motivo: 'no responde', reintentable: true }, 1, ahora).status).toBe('pendiente');
    expect(camposDelResultado({ estado: 'rechazado', motivo: 'no responde', reintentable: true }, INTENTOS_MAX, ahora).status).toBe('rechazado');
    expect(camposDelResultado({ estado: 'rechazado', ya_estaba: true }, 1, ahora).status).toBe('en_duda');
    expect(camposDelResultado({ estado: 'rechazado', motivo: 'cancelado' }, 1, ahora).status).toBe('rechazado');
  });
});

/** El adaptador contra un Kepler falso: todo o nada, y sin URL no se conecta. */
describe('[GP.12.4] KeplerPedidoChecadoAdapter', () => {
  class Prueba extends KeplerPedidoChecadoAdapter {
    constructor(private readonly e: Record<string, string>) { super(); }
    protected override get env() { return this.e; }
  }
  it('sin KEPLER_PUSH_URL de la sucursal: rechaza sin intentar', async () => {
    const r = await new Prueba({}).escribir({ sucursal: '01', serie: 1, folio: '0002781', renglones: 4, hora: '16:05' });
    expect(r).toMatchObject({ estado: 'rechazado', reintentable: false });
  });

  function cliente(cab: { estatus: string; estado: string }[], ren: { n: number; sin_surtida: number }, afecta: number[]) {
    const q: string[] = [];
    let i = 0;
    const query = vi.fn(async (sql: string) => {
      q.push(sql.trim().split(/\s+/).slice(0, 2).join(' '));
      if (/FROM md\.kdm1/.test(sql) && /SELECT/.test(sql)) return { rowCount: cab.length, rows: cab };
      if (/FROM md\.kdm2/.test(sql) && /SELECT/.test(sql)) return { rowCount: 1, rows: [ren] };
      if (/has_column_privilege/.test(sql)) return { rows: [{ ok: true }] };
      if (/^UPDATE/.test(sql.trim())) return { rowCount: afecta[i++] };
      return { rowCount: 0, rows: [] };
    });
    return { c: { query, release: vi.fn() }, q };
  }
  async function correr(cab: { estatus: string; estado: string }[], ren: { n: number; sin_surtida: number }, afecta: number[]) {
    const { c, q } = cliente(cab, ren, afecta);
    const a = new Prueba({ KEPLER_PUSH_URL_01: 'postgres://x' });
    (a as unknown as { poolDe: () => unknown }).poolDe = () => ({ connect: async () => c });
    return { r: await a.escribir({ sucursal: '01', serie: 1, folio: '0002781', renglones: 4, hora: '16:05' }), q };
  }

  it('el caso medido: escribe cabecera y renglones y confirma', async () => {
    const { r, q } = await correr([{ estatus: 'SURTIDO', estado: 'N' }], { n: 4, sin_surtida: 0 }, [1, 4]);
    expect(r).toEqual({ estado: 'escrito' });
    expect(q).toContain('COMMIT');
    expect(q).not.toContain('ROLLBACK');
  });
  it('si un renglón cambió entre leer y escribir: ROLLBACK y nada escrito', async () => {
    const { r, q } = await correr([{ estatus: 'SURTIDO', estado: 'N' }], { n: 4, sin_surtida: 0 }, [1, 3]);
    expect(r.estado).toBe('rechazado');
    expect(q).toContain('ROLLBACK');
    expect(q).not.toContain('COMMIT');
  });
  it('ya CHECADO: no escribe y lo marca', async () => {
    const { r, q } = await correr([{ estatus: 'CHECADO', estado: 'N' }], { n: 4, sin_surtida: 0 }, []);
    expect(r).toMatchObject({ estado: 'rechazado', ya_estaba: true });
    expect(q.some((x) => x.startsWith('UPDATE'))).toBe(false);
  });
});
