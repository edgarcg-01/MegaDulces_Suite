import { decidirEmbarcado, permisosEmbarcado, sentenciasEmbarcado, type EntradaEmbarcado } from './kepler-pedido-embarcado';
import { KeplerPedidoEmbarcadoAdapter } from './kepler-pedido-embarcado.adapter';
import { EmbarcadoKeplerService, porQueNoSeEmbarca, type PedidoCargado } from './embarcado-kepler.service';
import { pasadaDeBandeja, type BandejaEstatus, type CorreEnTenant } from './kepler-bandeja-estatus';

/** `[GP.12.5]` EMBARCADO en Kepler: la regla, las sentencias, la bandeja y el adaptador contra un Kepler falso. */

const E = (p: Partial<NonNullable<EntradaEmbarcado['pedido']>> = {}, extra: Partial<EntradaEmbarcado> = {}): EntradaEmbarcado => ({
  pedido: { estatus: 'CHECADO', estado: 'N', renglones: 4, sin_checada: 0, ...p }, coincidencias: 1, renglones_suite: 4, ...extra,
});

describe('[GP.12.5] decidirEmbarcado', () => {
  it('el caso medido: CHECADO, abierto, mismos renglones, todos checados → se escribe', () => {
    expect(decidirEmbarcado(E())).toEqual({ ok: true });
  });
  it('ya EMBARCADO: no se repite y se marca (en_duda en la bandeja)', () => {
    expect(decidirEmbarcado(E({ estatus: 'EMBARCADO', estado: 'A' }))).toMatchObject({ ok: false, ya_estaba: true });
  });
  it('sólo desde CHECADO: SURTIDO se rechaza', () => {
    expect(decidirEmbarcado(E({ estatus: 'SURTIDO' }))).toMatchObject({ ok: false, ya_estaba: false });
  });
  it('sólo abierto: cancelado (C) o cerrado (F) se rechaza', () => {
    expect(decidirEmbarcado(E({ estado: 'C' })).ok).toBe(false);
    expect(decidirEmbarcado(E({ estado: 'F' })).ok).toBe(false);
  });
  it('Kepler cambió después del checado (otros renglones) → no', () => {
    expect(decidirEmbarcado(E({ renglones: 5 }))).toMatchObject({ ok: false, motivo: expect.stringContaining('cambió') });
  });
  it('un renglón sin cantidad checada → no', () => {
    expect(decidirEmbarcado(E({ sin_checada: 1 })).ok).toBe(false);
  });
  it('llave sin pedido o repetida → no', () => {
    expect(decidirEmbarcado({ pedido: null, coincidencias: 0, renglones_suite: 4 }).ok).toBe(false);
    expect(decidirEmbarcado(E({}, { coincidencias: 2 })).ok).toBe(false);
  });
});

describe('[GP.12.5] sentenciasEmbarcado', () => {
  const s = sentenciasEmbarcado({ sucursal: '01', serie: 1, folio: '0002781', renglones: 4, hora: '16:05' });
  it('cabecera: EMBARCADO, hora y c43 N→A, sólo si sigue CHECADO y abierto (1 fila)', () => {
    expect(s[0].sql).toMatch(/SET c11 = 'EMBARCADO', c69 = \$4, c43 = 'A'/);
    expect(s[0].sql).toMatch(/= 'CHECADO' AND btrim\(c43\) = 'N'/);
    expect(s[0].params).toEqual(['01', '1', '0002781', '16:05']);
    expect(s[0].esperadas).toBe(1);
  });
  it('renglones: embarcada = checada, exactamente los renglones leídos', () => {
    expect(s[1].sql).toMatch(/SET c54 = c53/);
    expect(s[1].esperadas).toBe(4);
  });
  it('no toca lo no decodificado: c85, c103, c61, c62/c63 ni la salida (c86, c42, c24)', () => {
    const todo = s.map((x) => x.sql).join(' ');
    for (const c of ['c85', 'c103', 'c61', 'c62', 'c63', 'c86', 'c42', 'c24']) expect(todo).not.toMatch(new RegExp(`\\b${c}\\b`));
  });
  it('las tablas se pueden cambiar (el ensayo escribe sobre copias)', () => {
    const t = sentenciasEmbarcado({ sucursal: '01', serie: 1, folio: '0002781', renglones: 4, hora: '16:05' }, { kdm1: '_h', kdm2: '_l' });
    expect(t[0].sql).toContain('UPDATE _h');
    expect(t[1].sql).toContain('UPDATE _l');
  });
  it('pide permiso de cada columna que escribe', () => {
    const p = permisosEmbarcado().join(' ');
    for (const c of ["'md.kdm1', 'c11'", "'md.kdm1', 'c69'", "'md.kdm1', 'c43'", "'md.kdm2', 'c54'"]) expect(p).toContain(c);
  });
});

describe('[GP.12.5] qué entra a la bandeja', () => {
  const P = (checado: PedidoCargado['checado']): PedidoCargado => ({ check_id: 'k', checado });
  const escrito = { status: 'escrito', branch: '01', order_series: 1, order_folio: '0002781', lines: 4 };
  it('su CHECADO lo escribió la Suite y el interruptor está encendido → entra', () => {
    expect(porQueNoSeEmbarca(P(escrito), { encendida: true })).toBeNull();
  });
  it('apagado o sin interruptor → no', () => {
    expect(porQueNoSeEmbarca(P(escrito), { encendida: false })).toContain('apagado');
    expect(porQueNoSeEmbarca(P(escrito), null)).toContain('interruptor');
  });
  it('CHECADO que no escribió la Suite, o que quedó pendiente/rechazado → no (se recaptura en Kepler)', () => {
    expect(porQueNoSeEmbarca(P(null), { encendida: true })).toContain('no lo escribió la Suite');
    expect(porQueNoSeEmbarca(P({ ...escrito, status: 'pendiente' }), { encendida: true })).toContain('pendiente');
    expect(porQueNoSeEmbarca(P({ ...escrito, status: 'en_duda' }), { encendida: true })).toContain('en_duda');
  });
});

/**
 * Knex falso: graba cada consulta (tabla, operaciones) y contesta con `responde`. Basta para la forma de `encolar` y
 * de la pasada; lo que la base garantiza (RLS, únicos) lo prueba el CI con Postgres real, no esto.
 */
function knexFalso(responde: (tabla: string, ops: string[], args: unknown[][]) => unknown, raw: (sql: string) => unknown = () => ({ rows: [{ hay: true }] })) {
  const log: { tabla: string; ops: string[]; args: unknown[][] }[] = [];
  const trx = ((tabla: string) => {
    const ops: string[] = [];
    const args: unknown[][] = [];
    const entry = { tabla, ops, args };
    log.push(entry);
    const b: Record<string, unknown> = {};
    for (const m of ['where', 'orWhere', 'whereRaw', 'orderBy', 'limit', 'select', 'first', 'count', 'update', 'insert', 'onConflict', 'ignore', 'returning']) {
      b[m] = (...a: unknown[]) => {
        ops.push(m); args.push(a);
        if (typeof a[0] === 'function') (a[0] as (q: unknown) => void)(b);
        return b;
      };
    }
    b['then'] = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve().then(() => responde(tabla, ops, args)).then(ok, ko);
    return b;
  }) as unknown as Record<string, unknown> & ((t: string) => unknown);
  trx.raw = async (sql: string) => raw(sql);
  trx.fn = { now: () => 'now()' };
  return { trx, log };
}

describe('[GP.12.5] encolar dentro de «Terminar carga»', () => {
  const fila = (check_id: string, status: string | null) => ({ check_id, status, branch: status ? '01' : null, order_series: 1, order_folio: `000278${check_id.slice(-1)}`, lines: 4 });
  function servicio(pedidos: ReturnType<typeof fila>[], encendida: boolean) {
    const { trx, log } = knexFalso(
      (tabla, ops) => {
        if (tabla === 'commercial.kepler_push_switch') return { encendida, tope_dia: 1 };
        if (tabla === 'commercial.order_ship_kepler_writes' && ops.includes('insert')) return [{ id: 'nuevo' }];
        return [];
      },
      (sql) => (/vehicle_load_orders/.test(sql) ? { rows: pedidos } : { rows: [{ hay: true }] }),
    );
    const svc = new EmbarcadoKeplerService({} as never, {} as never);
    return { run: () => svc.encolar(trx as never, 'T', 'L', 'U'), log };
  }
  it('sólo encola los pedidos cuyo CHECADO escribió la Suite', async () => {
    const { run, log } = servicio([fila('c1', 'escrito'), fila('c2', null), fila('c3', 'rechazado')], true);
    expect(await run()).toBe(1);
    const ins = log.filter((l) => l.tabla === 'commercial.order_ship_kepler_writes' && l.ops.includes('insert'));
    expect(ins).toHaveLength(1);
    expect(ins[0].args[0][0]).toMatchObject({ check_id: 'c1', branch: '01', order_series: 1, lines: 4, load_id: 'L', shipped_by: 'U' });
    // Idempotente: repetir «Terminar» no duplica (la llave del pedido).
    expect(ins[0].ops).toEqual(expect.arrayContaining(['onConflict', 'ignore']));
  });
  it('con el interruptor apagado no encola nada', async () => {
    const { run, log } = servicio([fila('c1', 'escrito')], false);
    expect(await run()).toBe(0);
    expect(log.some((l) => l.ops.includes('insert'))).toBe(false);
  });
});

describe('[GP.12.5] la pasada común de las bandejas de estatus', () => {
  const logger = { warn: vi.fn(), log: vi.fn(), error: vi.fn() } as never;
  function correr(filas: object[], sw: { encendida: boolean; tope_dia: number | null }, escribir: BandejaEstatus['escribir'], hoyEscritos = 0) {
    const { trx, log } = knexFalso((tabla, ops) => {
      if (tabla === 'commercial.kepler_push_switch') return sw;
      if (ops.includes('count')) return { n: hoyEscritos };
      if (ops.includes('update')) return 1;
      if (ops.includes('select')) return filas;
      return [];
    });
    const tk: CorreEnTenant = { run: (_t, fn) => fn(trx as never) };
    return { r: pasadaDeBandeja(tk, 'T', '2026-12-14', { tabla: 'commercial.order_ship_kepler_writes', tipo: 'embarcado_pedido', ordenarPor: 'shipped_at', etiqueta: '[GP.12.5]', escribir }, logger), log };
  }
  const F = (id: string) => ({ id, branch: '01', order_series: 1, order_folio: '0002781', lines: 4, status: 'pendiente', attempts: 0 });

  it('escribe lo pendiente y lo marca escrito', async () => {
    const escribir = vi.fn(async () => ({ estado: 'escrito' as const }));
    const { r, log } = correr([F('a')], { encendida: true, tope_dia: null }, escribir);
    expect(await r).toMatchObject({ candidatos: 1, escritos: 1 });
    expect(escribir).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), expect.stringMatching(/^\d{2}:\d{2}$/));
    const marca = log.filter((l) => l.ops.includes('update')).map((l) => l.args[l.ops.indexOf('update')][0] as { status: string });
    expect(marca.map((m) => m.status)).toEqual(['escribiendo', 'escrito']);
  });
  it('con el interruptor apagado no escribe nada', async () => {
    const escribir = vi.fn(async () => ({ estado: 'escrito' as const }));
    const { r } = correr([F('a')], { encendida: false, tope_dia: null }, escribir);
    expect((await r).escritos).toBe(0);
    expect(escribir).not.toHaveBeenCalled();
  });
  it('respeta el tope del día (el canario: 1)', async () => {
    const escribir = vi.fn(async () => ({ estado: 'escrito' as const }));
    const { r } = correr([F('a'), F('b')], { encendida: true, tope_dia: 1 }, escribir);
    expect((await r).escritos).toBe(1);
    expect(escribir).toHaveBeenCalledTimes(1);
  });
  it('Kepler ya lo traía EMBARCADO → en_duda, no se reintenta', async () => {
    const { r } = correr([F('a')], { encendida: true, tope_dia: null }, async () => ({ estado: 'rechazado', motivo: 'ya', ya_estaba: true }));
    expect((await r).en_duda).toBe(1);
  });
});

describe('[GP.12.5] KeplerPedidoEmbarcadoAdapter', () => {
  class Prueba extends KeplerPedidoEmbarcadoAdapter {
    constructor(private readonly e: Record<string, string>) { super(); }
    protected override get env() { return this.e; }
  }
  it('sin KEPLER_PUSH_URL de la sucursal: rechaza sin intentar', async () => {
    const r = await new Prueba({}).escribir({ sucursal: '01', serie: 1, folio: '0002781', renglones: 4, hora: '16:05' });
    expect(r).toMatchObject({ estado: 'rechazado', reintentable: false });
  });
  async function correr(cab: { estatus: string; estado: string }[], ren: { n: number; sin_checada: number }, afecta: number[]) {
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
    const a = new Prueba({ KEPLER_PUSH_URL_01: 'postgres://x' });
    (a as unknown as { poolDe: () => unknown }).poolDe = () => ({ connect: async () => ({ query, release: vi.fn() }) });
    return { r: await a.escribir({ sucursal: '01', serie: 1, folio: '0002781', renglones: 4, hora: '16:05' }), q };
  }
  it('el caso medido: cabecera y renglones, y confirma', async () => {
    const { r, q } = await correr([{ estatus: 'CHECADO', estado: 'N' }], { n: 4, sin_checada: 0 }, [1, 4]);
    expect(r).toEqual({ estado: 'escrito' });
    expect(q).toContain('COMMIT');
    expect(q).not.toContain('ROLLBACK');
  });
  it('si los renglones cambiaron entre leer y escribir: ROLLBACK, nada escrito, se reintenta', async () => {
    const { r, q } = await correr([{ estatus: 'CHECADO', estado: 'N' }], { n: 4, sin_checada: 0 }, [1, 3]);
    expect(r).toMatchObject({ estado: 'rechazado', reintentable: true });
    expect(q).toContain('ROLLBACK');
    expect(q).not.toContain('COMMIT');
  });
  it('todavía SURTIDO (el CHECADO no llegó): no escribe', async () => {
    const { r, q } = await correr([{ estatus: 'SURTIDO', estado: 'N' }], { n: 4, sin_checada: 0 }, []);
    expect(r.estado).toBe('rechazado');
    expect(q.some((x) => x.startsWith('UPDATE'))).toBe(false);
  });
});
