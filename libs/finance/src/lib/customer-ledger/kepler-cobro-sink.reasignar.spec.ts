import type { PoolClient } from 'pg';
import { KeplerCobroSinkAdapter, reasignacionDeCorteEncendida } from './kepler-cobro-sink.adapter';
import type { ReasignacionCorte } from '../bank/depositos-terminal/reasignar-corte-de-mas';

/**
 * `[CB.103.7]` El reasignador del corte cobrado de más (`reasignarCorteDeMas`) contra un Kepler **simulado que aplica lo
 * que se le pide**: los `UPDATE` de `kdm5` mueven el saldo de los cortes y los de la póliza mueven sus abonos, así la
 * verificación del efecto corre de verdad. Cada guarda con su control. No toca ninguna base; lo que el SQL hace en el
 * Kepler vivo lo prueba el ensayo con `ROLLBACK` desde `md`. Datos inventados.
 */

interface App { renglon: number; c11: string; c12: number; c13?: number }
interface Renglon { renglon: number; cuenta: string; ca: string; importe: number; poliza?: number; tabla?: string }
interface Escenario {
  doc?: { estatus: string; capturista: string; total: number } | null;
  apps?: App[];
  poliza?: Renglon[];
  /** Lo que debe cada corte SIN las aplicaciones de este cobro. */
  base?: Record<string, number>;
  referencias?: Record<string, string>;
  /** Para romper el acto: el UPDATE de kdm5 dice que tocó esto, y no mueve nada si es 0. */
  kdm5Filas?: number;
  /** Para romper el efecto: el UPDATE de kdm5 dice que tocó la fila pero no la mueve. */
  kdm5NoMueve?: boolean;
}

const A = '0000210';
const B = '0000212';
function kepler(s: Escenario) {
  const sql: { t: string; p: unknown[] }[] = [];
  const apps: App[] = (s.apps ?? [{ renglon: 1, c11: A, c12: 3000 }, { renglon: 2, c11: B, c12: 2000 }]).map((a) => ({ c13: a.c12, ...a }));
  const pol: Renglon[] = (s.poliza ?? [
    { renglon: 1, cuenta: '115', ca: 'A', importe: 3000 }, { renglon: 2, cuenta: '115', ca: 'A', importe: 2000 },
    { renglon: 3, cuenta: '102', ca: 'C', importe: 5000 },
  ]).map((r) => ({ poliza: 100, tabla: 'kdc22612', ...r }));
  const base = s.base ?? { [A]: 2000, [B]: 9000 };
  const refs = s.referencias ?? { [A]: 'Caja 2-113', [B]: 'Caja 3-104' };
  const doc = s.doc === undefined ? { estatus: 'N', capturista: '50LGVO', total: 5000 } : s.doc;
  const q = async (text: string, p: unknown[] = []) => {
    const t = text.replace(/\s+/g, ' ').trim();
    sql.push({ t, p });
    if (/FROM md\.kdm1 WHERE .* FOR UPDATE/.test(t)) {
      return doc ? { rows: [{ ...doc, total: String(doc.total), fecha: '2026-12-03', capturado: '2026-12-04' }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (/^SELECT c7::int AS renglon, .* FROM md\.kdm5/.test(t)) {
      const r = apps.map((a) => ({ renglon: a.renglon, c8: 'D', c9: 23, c10: 1, c11: a.c11, c12: a.c12, c13: a.c13 }));
      return { rows: r, rowCount: r.length };
    }
    if (/FROM md\.kdm1 k WHERE k\.c1 = \$1 AND k\.c2 = 'U' AND k\.c3 = 'D'/.test(t)) {
      const corte = String(p[3]);
      if (!(corte in base)) return { rows: [], rowCount: 0 };
      const delCobro = apps.filter((a) => a.c11 === corte).reduce((x, a) => x + a.c12, 0);
      return { rows: [{ importe: 99999, saldo: Math.round((base[corte] - delCobro) * 100) / 100, referencia: refs[corte], estatus: 'N' }], rowCount: 1 };
    }
    if (/to_regclass/.test(t)) return { rows: [{ ok: p[0] === 'md.kdc22612' }], rowCount: 1 };
    if (/^SELECT c1::int AS poliza, c10::int AS renglon/.test(t)) {
      const tb = /FROM md\.(kdc2\d{4})/.exec(t)?.[1];
      const r = pol.filter((x) => x.tabla === tb).map(({ tabla: _t, ...x }) => x);
      return { rows: r, rowCount: r.length };
    }
    if (/^UPDATE md\.kdm5 SET c12 = c12 \+ \$6/.test(t)) {
      const a = apps.find((x) => x.renglon === Number(p[4]));
      if (s.kdm5Filas === 0 || !a) return { rows: [], rowCount: s.kdm5Filas ?? 0 };
      if (!s.kdm5NoMueve) { a.c12 = Math.round((a.c12 + Number(p[5])) * 100) / 100; a.c13 = a.c12; }
      return { rows: [], rowCount: s.kdm5Filas ?? 1 };
    }
    if (/^UPDATE md\.kdc22612 SET c5 = c5 \+ \$6/.test(t)) {
      const r = pol.find((x) => x.renglon === Number(p[4]) && x.cuenta === '115');
      if (!r) return { rows: [], rowCount: 0 };
      r.importe = Math.round((r.importe + Number(p[5])) * 100) / 100;
      return { rows: [], rowCount: 1 };
    }
    if (/^SELECT round\(coalesce\(sum\(c12::numeric\)/.test(t)) return { rows: [{ s: apps.reduce((x, a) => x + a.c12, 0) }], rowCount: 1 };
    if (/^SELECT round\(coalesce\(sum\(CASE/.test(t)) {
      const abonos = pol.filter((x) => x.ca === 'A').reduce((x, r) => x + r.importe, 0);
      const cargos = pol.filter((x) => x.ca === 'C').reduce((x, r) => x + r.importe, 0);
      return { rows: [{ abonos, cargos }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };
  return { cliente: { query: q, release: () => undefined } as unknown as PoolClient, sql, apps, pol };
}

class AdaptadorDePrueba extends KeplerCobroSinkAdapter {
  constructor(private readonly e: Record<string, string>) { super(); }
  protected override get env() { return this.e; }
}

const ENV = { KEPLER_COBRO_TERMINAL_REASIGNAR_06: 'encendida', KEPLER_PUSH_URL_06: 'postgres://x' };
const pedido = (o: Partial<ReasignacionCorte> = {}): ReasignacionCorte => ({
  sucursal: '06', folioTienda: '0000553', diaVenta: '2026-12-02', monto: 1000,
  desde: { corte: A, referencia: 'Caja 2-113', aplicado: 3000 }, hacia: { corte: B, referencia: 'Caja 3-104', aplicado: 2000 }, ...o,
});
function adaptador(env: Record<string, string>, s: Escenario = {}) {
  const k = kepler(s);
  const a = new AdaptadorDePrueba(env);
  (a as unknown as { poolDe: () => { connect: () => Promise<PoolClient> } }).poolDe = () => ({ connect: async () => k.cliente });
  return { a, ...k };
}
const toco = (sql: { t: string }[]): boolean => sql.some((x) => /^UPDATE/.test(x.t));
const confirmo = (sql: { t: string }[]): boolean => sql.some((x) => x.t === 'COMMIT');

describe('[CB.103.7] el interruptor del reasignador, por sucursal y aparte de escribir y cancelar', () => {
  it('apagado salvo «encendida» en ESA sucursal; los otros interruptores no lo encienden', () => {
    expect(reasignacionDeCorteEncendida('06', { KEPLER_COBRO_TERMINAL_REASIGNAR_06: 'encendida' }).ok).toBe(true);
    for (const v of [undefined, '', 'true', 'ENCENDIDA']) expect(reasignacionDeCorteEncendida('06', { KEPLER_COBRO_TERMINAL_REASIGNAR_06: v }).ok).toBe(false);
    expect(reasignacionDeCorteEncendida('07', { KEPLER_COBRO_TERMINAL_REASIGNAR_06: 'encendida' }).ok).toBe(false);
    expect(reasignacionDeCorteEncendida('06', { KEPLER_COBRO_TERMINAL_CANCELAR_06: 'encendida', KEPLER_COBRO_TERMINAL_ESCRITURA_06: 'encendida' }).ok).toBe(false);
  });
  it('⛔ apagado NO abre ninguna conexión a Kepler', async () => {
    const { a, sql } = adaptador({ KEPLER_PUSH_URL_06: 'postgres://x', KEPLER_COBRO_TERMINAL_CANCELAR_06: 'encendida' });
    expect((await a.reasignarCorteDeMas(pedido())).estado).toBe('apagado');
    expect(sql).toEqual([]);
  });
});

describe('[CB.103.7] mueve lo que sobra entre dos aplicaciones del mismo cobro, y comprueba el efecto antes de confirmar', () => {
  it('CONTROL: el corte de más queda en cero, la caja destino debe 1,000 menos; kdm5 y la póliza se mueven en sus dos renglones', async () => {
    const { a, sql, apps, pol } = adaptador(ENV);
    const r = await a.reasignarCorteDeMas(pedido());
    expect(r).toEqual({
      estado: 'reasignado', poliza: 100, tabla: 'kdc22612',
      desde: { corte: A, antes: -1000, despues: 0 }, hacia: { corte: B, antes: 7000, despues: 6000 },
    });
    expect(apps.map((x) => [x.renglon, x.c12, x.c13])).toEqual([[1, 2000, 2000], [2, 3000, 3000]]);
    expect(pol.map((x) => [x.renglon, x.cuenta, x.importe])).toEqual([[1, '115', 2000], [2, '115', 3000], [3, '102', 5000]]);
    // Nada más se toca: ni el documento, ni la cartera, ni kdc126.
    expect(sql.filter((x) => /^UPDATE/.test(x.t)).map((x) => /^UPDATE md\.(\w+)/.exec(x.t)?.[1])).toEqual(['kdm5', 'kdc22612', 'kdm5', 'kdc22612']);
    expect(confirmo(sql)).toBe(true);
  });

  it('NEGATIVA: si la tienda ya lo corrigió (las aplicaciones cambiaron), no se toca', async () => {
    const { a, sql } = adaptador(ENV, { apps: [{ renglon: 1, c11: A, c12: 2000 }, { renglon: 2, c11: B, c12: 3000 }] });
    const r = await a.reasignarCorteDeMas(pedido());
    expect(r).toMatchObject({ estado: 'rechazado', reintentable: false });
    expect((r as { motivo: string }).motivo).toMatch(/cambiaron desde que se leyeron/);
    expect(toco(sql)).toBe(false);
  });

  it('NEGATIVA: un cobro cancelado, o uno de la Suite, no se reparte', async () => {
    for (const [doc, re] of [[{ estatus: 'C', capturista: '50LGVO', total: 5000 }, /está cancelado/], [{ estatus: 'N', capturista: 'SUITE', total: 5000 }, /es de la Suite/]] as const) {
      const { a, sql } = adaptador(ENV, { doc });
      expect(await a.reasignarCorteDeMas(pedido())).toMatchObject({ estado: 'rechazado', motivo: expect.stringMatching(re) });
      expect(toco(sql)).toBe(false);
    }
  });

  it('NEGATIVA: el cobro ya no está aplicado a la caja destino → no se le inventa una aplicación', async () => {
    const { a, sql } = adaptador(ENV, {
      apps: [{ renglon: 1, c11: A, c12: 5000 }],
      poliza: [{ renglon: 1, cuenta: '115', ca: 'A', importe: 5000 }, { renglon: 2, cuenta: '102', ca: 'C', importe: 5000 }],
    });
    expect(await a.reasignarCorteDeMas(pedido({ desde: { corte: A, referencia: 'Caja 2-113', aplicado: 5000 } }))).toMatchObject({ estado: 'rechazado', motivo: expect.stringMatching(/ya no está aplicado/) });
    expect(toco(sql)).toBe(false);
  });

  it('NEGATIVA: el corte ya no está cobrado de más, o la caja destino ya no debe lo que se mueve', async () => {
    const yaNoDeMas = adaptador(ENV, { base: { [A]: 3000, [B]: 9000 } });
    expect(await yaNoDeMas.a.reasignarCorteDeMas(pedido())).toMatchObject({ estado: 'rechazado', motivo: expect.stringMatching(/ya no está cobrado de más/) });
    expect(toco(yaNoDeMas.sql)).toBe(false);
    const yaNoDebe = adaptador(ENV, { base: { [A]: 2000, [B]: 2500 } });
    expect(await yaNoDebe.a.reasignarCorteDeMas(pedido())).toMatchObject({ estado: 'rechazado', motivo: expect.stringMatching(/ya no debe/) });
    expect(toco(yaNoDebe.sql)).toBe(false);
  });

  it('NEGATIVA: otra referencia de corte en Kepler → no se toca', async () => {
    const { a, sql } = adaptador(ENV, { referencias: { [A]: 'Caja 9-9', [B]: 'Caja 3-104' } });
    expect(await a.reasignarCorteDeMas(pedido())).toMatchObject({ estado: 'rechazado', motivo: expect.stringMatching(/«Caja 9-9»/) });
    expect(toco(sql)).toBe(false);
  });

  it('NEGATIVA: si los abonos 115 no corresponden renglón por renglón a las aplicaciones, no se toca', async () => {
    const { a, sql } = adaptador(ENV, { poliza: [
      { renglon: 1, cuenta: '115', ca: 'A', importe: 2000 }, { renglon: 2, cuenta: '115', ca: 'A', importe: 3000 },
      { renglon: 3, cuenta: '102', ca: 'C', importe: 5000 },
    ] });
    expect(await a.reasignarCorteDeMas(pedido())).toMatchObject({ estado: 'rechazado', motivo: expect.stringMatching(/no corresponden renglón por renglón/) });
    expect(toco(sql)).toBe(false);
  });

  it('NEGATIVA: una póliza que no cuadra con el cobro no se toca', async () => {
    const { a, sql } = adaptador(ENV, { poliza: [
      { renglon: 1, cuenta: '115', ca: 'A', importe: 3000 }, { renglon: 2, cuenta: '115', ca: 'A', importe: 2000 },
      { renglon: 3, cuenta: '102', ca: 'C', importe: 4999 },
    ] });
    expect(await a.reasignarCorteDeMas(pedido())).toMatchObject({ estado: 'rechazado', motivo: expect.stringMatching(/no cuadra con el cobro/) });
    expect(toco(sql)).toBe(false);
  });

  it('⛔ si el UPDATE no mueve lo que dice, el efecto no cuadra: ROLLBACK, nunca COMMIT', async () => {
    const { a, sql } = adaptador(ENV, { kdm5NoMueve: true });
    const r = await a.reasignarCorteDeMas(pedido());
    expect(r.estado).toBe('rechazado');
    expect((r as { motivo: string }).motivo).toMatch(/algo más se movió/);
    expect(confirmo(sql)).toBe(false);
    expect(sql.some((x) => x.t === 'ROLLBACK')).toBe(true);
  });

  it('⛔ si el UPDATE de kdm5 no encuentra su fila: ROLLBACK, nunca COMMIT', async () => {
    const { a, sql } = adaptador(ENV, { kdm5Filas: 0 });
    expect(await a.reasignarCorteDeMas(pedido())).toMatchObject({ estado: 'rechazado', motivo: expect.stringMatching(/se actualizó 0 veces/) });
    expect(confirmo(sql)).toBe(false);
  });
});
