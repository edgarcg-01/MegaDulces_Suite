import { decidirSurtido, permisosSurtido, sentenciasSurtido, type ClaveSurtida, type PedidoSurtidoEnKepler, type RenglonSurtidoEnKepler } from './kepler-pedido-surtido';
import { modoDelPedido, porQueNoSeEncolaSurtido, type FilaSurtidoDelPedido } from './surtido-kepler.service';
import { filaNoEscrito } from './kepler-no-escrito.service';
import { KeplerPedidoSurtidoAdapter } from './kepler-pedido-surtido.adapter';

/**
 * `[GP.12.1]` `[GP.12.2]` `[GP.12.3]` (2026-12-14) Pasar a SURTIDO en Kepler un pedido de Telemarketing que la Suite surtió.
 * R1 (completo): `c11` = SURTIDO, `c69`, `kdm2.c52` = `c56`, nada más. R2 (claves sin surtir): borra, renumera y recalcula
 * la cabecera con `totalesCotizacion`. Los importes esperados de R2 están hechos A MANO con la fórmula medida en GP.12.0d
 * (`c16 = round(Σc13 × (1 − c19/100), 2)`, IVA/IEPS en cascada), no copiados de lo que devuelve el código.
 */
const R = (renglon: string, sku: string, c56: string, c58: string, c12: string, c17 = '-16', c18 = '0'): RenglonSurtidoEnKepler => {
  const c9 = String(Number(c56) * Number(c58));
  return { renglon, sku, c9, c12, c13: (Math.round(Number(c9) * Number(c12) * 100) / 100).toFixed(2), c17, c18, c56, c58 };
};
// A: 2 CJA de 24 a 10.50 la pieza = 504.00 · B: 5 PZA a 20.00 = 100.00 (IVA e IEPS 8 %) · C: 1 CJA de 12 a 8.25 = 99.00 (tasa 0)
const RENGLONES = [R('1', 'A', '2', '24', '10.50'), R('2', 'B', '5', '1', '20.00', '-16', '-8'), R('3', 'C', '1', '12', '8.25', '0', '0')];
const P = (x: Partial<PedidoSurtidoEnKepler> = {}): PedidoSurtidoEnKepler => ({
  estatus: 'AUTORIZADO', estado: 'N', c13: '0.00', c14: '83.31', c15: '6.39', c16: '703.00', c19: '0', c42: '703.00',
  renglones: RENGLONES, ...x,
});
const COMPLETO: ClaveSurtida[] = [{ sku: 'A', pedido: 48, surtido: 48 }, { sku: 'B', pedido: 5, surtido: 5 }, { sku: 'C', pedido: 12, surtido: 12 }];
const SIN_B: ClaveSurtida[] = [{ sku: 'A', pedido: 48, surtido: 48 }, { sku: 'B', pedido: 5, surtido: 0 }, { sku: 'C', pedido: 12, surtido: 12 }];

describe('[GP.12.1] decidirSurtido — completo (R1)', () => {
  it('AUTORIZADO, abierto, el mismo pedido y todo surtido: se escribe sin borrar ni recalcular', () => {
    const d = decidirSurtido({ pedido: P(), coincidencias: 1, modo: 'completo', esperado: COMPLETO });
    expect(d).toEqual({ ok: true, plan: { borrar: [], renumerar: [], quedan: 3, cabecera: null } });
  });
  it('ya SURTIDO: no se escribe otra vez y se marca para revisar', () => {
    expect(decidirSurtido({ pedido: P({ estatus: 'SURTIDO' }), coincidencias: 1, modo: 'completo', esperado: COMPLETO })).toMatchObject({ ok: false, ya_estaba: true });
  });
  it.each([
    ['no existe', { pedido: null, coincidencias: 0 }, 'no tiene ese pedido'],
    ['llave repetida', { pedido: P(), coincidencias: 2 }, '2 pedidos'],
    ['cancelado', { pedido: P({ estado: 'C' }), coincidencias: 1 }, 'estado C'],
    ['creado', { pedido: P({ estatus: 'CREADO' }), coincidencias: 1 }, 'CREADO'],
    ['ya checado', { pedido: P({ estatus: 'CHECADO' }), coincidencias: 1 }, 'CHECADO'],
    ['sin renglones', { pedido: P({ renglones: [] }), coincidencias: 1 }, 'no tiene renglones'],
    ['Kepler agregó un renglón', { pedido: P({ renglones: [...RENGLONES, R('4', 'D', '1', '1', '5.00')] }), coincidencias: 1 }, 'clave D agregada'],
    ['Kepler quitó un renglón', { pedido: P({ renglones: RENGLONES.slice(0, 2) }), coincidencias: 1 }, 'clave C ya no está'],
    ['Kepler cambió una cantidad', { pedido: P({ renglones: [R('1', 'A', '3', '24', '10.50'), ...RENGLONES.slice(1)] }), coincidencias: 1 }, 'Kepler pide 72'],
    ['un renglón en cero', { pedido: P({ renglones: [{ ...RENGLONES[0], c56: '0' }, ...RENGLONES.slice(1)] }), coincidencias: 1 }, 'no tiene cantidad'],
  ])('%s: no se escribe', (_n, e, motivo) => {
    const d = decidirSurtido({ ...(e as { pedido: PedidoSurtidoEnKepler | null; coincidencias: number }), modo: 'completo', esperado: COMPLETO });
    expect(d.ok).toBe(false);
    if (!d.ok) { expect(d.motivo).toContain(motivo); expect(d.ya_estaba).toBe(false); }
  });
  it('lo surtido con diferencias no pasa por R1 (la guarda del modo completo)', () => {
    const d = decidirSurtido({ pedido: P(), coincidencias: 1, modo: 'completo', esperado: SIN_B });
    expect(d).toMatchObject({ ok: false, motivo: expect.stringContaining('diferencias') });
    const parcial = decidirSurtido({ pedido: P(), coincidencias: 1, modo: 'completo', esperado: [{ sku: 'A', pedido: 48, surtido: 24 }, ...COMPLETO.slice(1)] });
    expect(parcial.ok).toBe(false);
  });
  it('el mismo producto en dos renglones se compara por su suma', () => {
    const dos = [R('1', 'A', '1', '24', '10.50'), R('2', 'A', '1', '24', '10.50')];
    expect(decidirSurtido({ pedido: P({ renglones: dos }), coincidencias: 1, modo: 'completo', esperado: [{ sku: 'A', pedido: 48, surtido: 48 }] }).ok).toBe(true);
  });
});

describe('[GP.12.1] sentenciasSurtido — completo', () => {
  const s = sentenciasSurtido({ sucursal: '01', serie: 1, folio: '0002781', hora: '12:15', cambios: { borrar: [], renumerar: [], quedan: 3, cabecera: null } });
  it('la cabecera repite en el WHERE lo leído (AUTORIZADO y abierto) y sólo toca c11 y c69', () => {
    expect(s).toHaveLength(2);
    expect(s[0].sql).toMatch(/SET c11 = 'SURTIDO', c69 = \$4 WHERE/);
    expect(s[0].sql).toContain(`upper(btrim(c11::text)) = 'AUTORIZADO'`);
    expect(s[0].sql).toContain(`btrim(c43) = 'N'`);
    expect(s[0].params).toEqual(['01', '1', '0002781', '12:15']);
    expect(s[0].esperadas).toBe(1);
  });
  it('los renglones copian la cantidad vigente a la surtida, en su presentación, y deben ser todos', () => {
    expect(s[1].sql).toMatch(/SET c52 = c56 WHERE/);
    expect(s[1].esperadas).toBe(3);
  });
  it('no toca lo no decodificado ni lo de P-GP.11, ni recalcula, ni borra', () => {
    const todo = s.map((x) => x.sql).join(' ');
    for (const c of ['c67', 'c100', 'c30', 'c88', 'c83', 'c84', 'c59', 'c62', 'c63', 'c13', 'c14', 'c15', 'c16', 'c42', 'c7', 'c9', 'c56']) {
      expect(todo).not.toMatch(new RegExp(`\\b${c}\\s*=\\s*[^c]`));
    }
    expect(todo).not.toMatch(/DELETE/);
  });
  it('pide sólo los permisos de GP.12.0e que usa', () => {
    expect(permisosSurtido('completo')).toEqual([
      `has_column_privilege(current_user, 'md.kdm1', 'c11', 'UPDATE')`,
      `has_column_privilege(current_user, 'md.kdm1', 'c69', 'UPDATE')`,
      `has_column_privilege(current_user, 'md.kdm2', 'c52', 'UPDATE')`,
    ]);
  });
});

describe('[GP.12.2] decidirSurtido — diferencias (R2)', () => {
  it('B no se surtió: se borra, C pasa de 3 a 2 y la cabecera queda como la calcula Kepler (a mano: 603.00 · IVA 69.52 · IEPS 0)', () => {
    const d = decidirSurtido({ pedido: P(), coincidencias: 1, modo: 'diferencias', esperado: SIN_B });
    expect(d).toEqual({ ok: true, plan: {
      borrar: ['2'], renumerar: [{ de: '3', a: '2' }], quedan: 2,
      cabecera: { c13: 0, c14: 69.52, c15: 0, c16: 603, c42: 603 },
    } });
  });
  it('con 5 % del cliente (a mano: hoy 667.85 · IVA 79.14 · IEPS 6.07 · desc. 30.67 → sin B 572.85 · 66.04 · 0 · 26.67)', () => {
    const p5 = P({ c19: '5', c16: '667.85', c42: '667.85', c14: '79.14', c15: '6.07', c13: '30.67' });
    const d = decidirSurtido({ pedido: p5, coincidencias: 1, modo: 'diferencias', esperado: SIN_B });
    expect(d).toMatchObject({ ok: true, plan: { cabecera: { c13: 26.67, c14: 66.04, c15: 0, c16: 572.85, c42: 572.85 } } });
  });
  it('renumera sin choques aunque c7 sea llave única: cada destino está libre al momento de moverse', () => {
    const seis = ['1', '2', '3', '4', '5', '6'].map((n, i) => R(n, `S${i}`, '1', '1', '1.00'));
    const esperado = seis.map((r, i) => ({ sku: r.sku, pedido: 1, surtido: i === 1 || i === 3 ? 0 : 1 }));
    const tot = (6 * 1).toFixed(2);
    const iva = (Math.round((6 * 0.16 / 1.16) * 100) / 100).toFixed(2);
    const d = decidirSurtido({ pedido: P({ renglones: seis, c16: tot, c42: tot, c14: iva, c15: '0', c13: '0' }), coincidencias: 1, modo: 'diferencias', esperado });
    if (!d.ok) throw new Error(d.motivo);
    expect(d.plan.borrar).toEqual(['2', '4']);
    expect(d.plan.renumerar).toEqual([{ de: '3', a: '2' }, { de: '5', a: '3' }, { de: '6', a: '4' }]);
    const ocupados = new Set(['1', '3', '5', '6']);
    for (const x of d.plan.renumerar) {
      expect(ocupados.has(x.a)).toBe(false);
      ocupados.delete(x.de); ocupados.add(x.a);
    }
    expect([...ocupados].sort()).toEqual(['1', '2', '3', '4']);
  });
  it.each([
    ['surtido en parte', [{ sku: 'A', pedido: 48, surtido: 24 }, ...SIN_B.slice(1)], {}, 'en parte'],
    ['nada surtido', COMPLETO.map((x) => ({ ...x, surtido: 0 })), {}, 'No se surtió nada'],
    ['sin diferencias', COMPLETO, {}, 'va por el SURTIDO completo'],
    ['la cabecera de Kepler no cuadra con la cuenta', SIN_B, { c16: '704.00', c42: '704.00' }, 'no cuadra con sus renglones'],
    ['el saldo no es el total', SIN_B, { c42: '0.00' }, 'saldo'],
    ['un renglón cuyo importe no es c9 × c12', SIN_B, { renglones: [{ ...RENGLONES[0], c13: '505.00' }, ...RENGLONES.slice(1)] }, 'el importe no es cantidad por precio'],
    ['sin IVA en un renglón', SIN_B, { renglones: [{ ...RENGLONES[0], c17: null }, ...RENGLONES.slice(1)] }, 'IVA o IEPS'],
  ])('%s: no se escribe', (_n, esperado, x, motivo) => {
    const d = decidirSurtido({ pedido: P(x as Partial<PedidoSurtidoEnKepler>), coincidencias: 1, modo: 'diferencias', esperado: esperado as ClaveSurtida[] });
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.motivo).toContain(motivo);
  });
});

describe('[GP.12.2] sentenciasSurtido — diferencias', () => {
  const s = sentenciasSurtido({ sucursal: '01', serie: 1, folio: '0002781', hora: '12:15',
    cambios: { borrar: ['2'], renumerar: [{ de: '3', a: '2' }], quedan: 2, cabecera: { c13: 0, c14: 69.52, c15: 0, c16: 603, c42: 603 } } });
  it('cabecera con importe → borrar → renumerar → c52 de los que quedan, cada una con sus filas', () => {
    expect(s.map((x) => [x.que.split(' ')[0], x.esperadas])).toEqual([['cabecera', 1], ['renglón', 1], ['renumerar', 1], ['renglones', 2]]);
    expect(s[0].sql).toMatch(/c13 = \$5, c14 = \$6, c15 = \$7, c16 = \$8, c42 = \$9/);
    expect(s[0].sql).toContain(`'AUTORIZADO'`);
    expect(s[0].params.slice(4)).toEqual(['0.00', '69.52', '0.00', '603.00', '603.00']);
    expect(s[1].sql).toMatch(/^DELETE FROM md\.kdm2 WHERE .* AND btrim\(c7::text\) = \$4$/s);
    expect(s[1].params[3]).toBe('2');
    expect(s[2].sql).toMatch(/SET c7 = \$5 WHERE .* btrim\(c7::text\) = \$4/s);
    expect(s[2].params.slice(3)).toEqual(['3', '2']);
  });
  it('no toca las columnas del renglón que no están medidas al surtir (c56, c9, c13)', () => {
    const renglones = s.filter((x) => /md\.kdm2/.test(x.sql)).map((x) => x.sql).join(' ');
    for (const c of ['c56', 'c9', 'c13', 'c51']) expect(renglones).not.toMatch(new RegExp(`SET[^W]*\\b${c}\\s*=`));
  });
  it('pide además DELETE en kdm2, c7 y el importe de la cabecera', () => {
    const p = permisosSurtido('diferencias');
    expect(p).toContain(`has_table_privilege(current_user, 'md.kdm2', 'DELETE')`);
    expect(p).toContain(`has_column_privilege(current_user, 'md.kdm2', 'c7', 'UPDATE')`);
    expect(p).toContain(`has_column_privilege(current_user, 'md.kdm1', 'c42', 'UPDATE')`);
  });
});

describe('[GP.12.1] modoDelPedido y la bandeja', () => {
  const F = (sku: string, pedido: number, surtido: number, x: Partial<FilaSurtidoDelPedido> = {}): FilaSurtidoDelPedido =>
    ({ sku, pedido, surtido, estado_renglon: surtido === pedido ? 'surtido' : surtido === 0 ? 'agotado' : 'faltante', motivo: surtido === pedido ? null : 'agotado', ...x });
  const T = { origen: 'TELEMARK', cambios: [] as string[] };
  it('todo completo y sin motivo: completo', () => {
    expect(modoDelPedido([F('A', 48, 48), F('B', 5, 5)], T)).toEqual({ modo: 'completo', esperado: [{ sku: 'A', pedido: 48, surtido: 48 }, { sku: 'B', pedido: 5, surtido: 5 }] });
  });
  it('una clave en cero: diferencias', () => {
    expect(modoDelPedido([F('A', 48, 48), F('B', 5, 0)], T)).toMatchObject({ modo: 'diferencias' });
  });
  it.each([
    ['en parte', [F('A', 48, 24)], T, 'NO MEDIDO'],
    ['nada', [F('A', 48, 0)], T, 'no se surtió nada'],
    ['completo pero la ola trae motivo (otro pedido)', [F('A', 48, 48, { estado_renglon: 'faltante', motivo: 'agotado' })], T, 'motivo'],
    ['de Sucursal', [F('A', 48, 48)], { origen: 'SUCURSAL', cambios: [] }, 'no de Telemarketing'],
    ['de origen mixto', [F('A', 48, 48)], { origen: null, cambios: [] }, 'origen mixto'],
    ['cambió en Kepler', [F('A', 48, 48)], { origen: 'TELEMARK', cambios: ['clave X agregada (1)'] }, 'cambió'],
    ['clave fuera del catálogo', [F('A', 48, 48, { sku: null })], T, 'catálogo'],
    ['sin congelado', [], T, 'congelado'],
  ])('%s: no va a Kepler', (_n, filas, ctx, motivo) => {
    const m = modoDelPedido(filas as FilaSurtidoDelPedido[], ctx as typeof T);
    expect(m.modo).toBeNull();
    if (m.modo === null) expect(m.motivo).toContain(motivo);
  });
  it('entra sólo con el interruptor de SU modo encendido y la llave completa', () => {
    const m = modoDelPedido([F('A', 48, 48)], T);
    const llave = { sucursal: '01', serie: 1, folio: '2781' };
    expect(porQueNoSeEncolaSurtido(m, llave, { encendida: true })).toBeNull();
    expect(porQueNoSeEncolaSurtido(m, llave, { encendida: false })).toContain('surtido_pedido de la 01 está apagado');
    expect(porQueNoSeEncolaSurtido(m, llave, null)).toContain('no tiene interruptor');
    expect(porQueNoSeEncolaSurtido(m, { ...llave, folio: 'X' }, { encendida: true })).toContain('folio');
    expect(porQueNoSeEncolaSurtido(modoDelPedido([F('A', 48, 48), F('B', 5, 0)], T), llave, { encendida: false })).toContain('surtido_pedido_diferencias');
  });
});

describe('[GP.12.3] la fila de lo no escrito', () => {
  const base = { id: 'x', branch: '01', order_series: 1, order_folio: '0002781', note: 'Kepler cambió', attempts: 2, cuando: '2026-12-14T18:00:00.000Z', retried_by_name: null, retried_at: null };
  it('rechazado y en duda se reintentan; pendiente no (ya está en la fila)', () => {
    expect(filaNoEscrito('surtido', { ...base, status: 'rechazado' })).toMatchObject({ code: 'UD4001-0002781', estado: 'rechazado', puede_reintentar: true, intentos: 2, motivo: 'Kepler cambió' });
    expect(filaNoEscrito('checado', { ...base, status: 'en_duda' }).puede_reintentar).toBe(true);
    expect(filaNoEscrito('embarcado', { ...base, status: 'escribiendo' })).toMatchObject({ estado: 'pendiente', puede_reintentar: false });
  });
});

/** El adaptador contra un Kepler falso: todo o nada, y sin URL no se conecta. */
describe('[GP.12.1] KeplerPedidoSurtidoAdapter', () => {
  class Prueba extends KeplerPedidoSurtidoAdapter {
    constructor(private readonly e: Record<string, string>) { super(); }
    protected override get env() { return this.e; }
  }
  const pedido = { sucursal: '01', serie: 1, folio: '0002781', modo: 'completo' as const, esperado: COMPLETO, hora: '12:15' };
  it('sin KEPLER_PUSH_URL de la sucursal: rechaza sin intentar', async () => {
    expect(await new Prueba({}).escribir(pedido)).toMatchObject({ estado: 'rechazado', reintentable: false });
  });

  async function correr(cab: Array<Partial<PedidoSurtidoEnKepler>>, afecta: number[], modo: 'completo' | 'diferencias' = 'completo', esperado = COMPLETO) {
    const q: string[] = [];
    let i = 0;
    const query = vi.fn(async (sql: string) => {
      q.push(sql.trim().split(/\s+/).slice(0, 2).join(' '));
      if (/FROM md\.kdm1/.test(sql) && /^SELECT/.test(sql.trim())) return { rowCount: cab.length, rows: cab.map((c) => ({ ...P(), ...c })) };
      if (/FROM md\.kdm2/.test(sql) && /^SELECT/.test(sql.trim())) return { rowCount: RENGLONES.length, rows: RENGLONES };
      if (/has_(column|table)_privilege/.test(sql)) return { rows: [{ ok: true }] };
      if (/^(UPDATE|DELETE)/.test(sql.trim())) return { rowCount: afecta[i++] };
      return { rowCount: 0, rows: [] };
    });
    const a = new Prueba({ KEPLER_PUSH_URL_01: 'postgres://x' });
    (a as unknown as { poolDe: () => unknown }).poolDe = () => ({ connect: async () => ({ query, release: vi.fn() }) });
    return { r: await a.escribir({ ...pedido, modo, esperado }), q };
  }

  it('el caso medido: escribe cabecera y renglones y confirma', async () => {
    const { r, q } = await correr([{}], [1, 3]);
    expect(r).toEqual({ estado: 'escrito' });
    expect(q).toContain('COMMIT');
    expect(q).not.toContain('ROLLBACK');
  });
  it('si un renglón cambió entre leer y escribir: ROLLBACK y nada escrito (reintentable)', async () => {
    const { r, q } = await correr([{}], [1, 2]);
    expect(r).toMatchObject({ estado: 'rechazado', reintentable: true });
    expect(q).toContain('ROLLBACK');
    expect(q).not.toContain('COMMIT');
  });
  it('ya SURTIDO: no escribe y lo marca', async () => {
    const { r, q } = await correr([{ estatus: 'SURTIDO' }], []);
    expect(r).toMatchObject({ estado: 'rechazado', ya_estaba: true });
    expect(q.some((x) => /^(UPDATE|DELETE)/.test(x))).toBe(false);
  });
  it('diferencias: cabecera, DELETE, renumerar y c52, todo en una transacción', async () => {
    const { r, q } = await correr([{}], [1, 1, 1, 2], 'diferencias', SIN_B);
    expect(r).toEqual({ estado: 'escrito' });
    expect(q.filter((x) => /^(UPDATE|DELETE)/.test(x))).toEqual(['UPDATE md.kdm1', 'DELETE FROM', 'UPDATE md.kdm2', 'UPDATE md.kdm2']);
    expect(q).toContain('COMMIT');
  });
});
