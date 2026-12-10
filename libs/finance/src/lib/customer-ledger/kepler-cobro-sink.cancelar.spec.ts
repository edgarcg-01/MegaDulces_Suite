import type { PoolClient } from 'pg';
import {
  KeplerCobroSinkAdapter, cancelacionDeDuplicadoEncendida, type CancelacionDuplicado,
} from './kepler-cobro-sink.adapter';

/**
 * `[CB.103.5]` El cancelador del duplicado de la tienda (`cancelarDuplicadoDeTienda`) contra un Kepler **simulado que
 * aplica lo que se le pide**: los `DELETE` quitan las aplicaciones del saldo del corte, así la verificación del efecto
 * corre de verdad. Cada guarda con su control: el mismo escenario, sin la causa, cancela. No toca ninguna base.
 * Lo que el SQL hace en el Kepler vivo lo prueba el ensayo con `ROLLBACK` desde `md`. Datos inventados.
 */

interface Doc { estatus: string; capturista: string; total: number; referencia?: string; fecha?: string; capturado?: string }
interface Escenario {
  suite?: Doc | null;
  tienda?: Doc | null;
  aplicaciones?: { c8: string; c9: number; c10: number; c11: string; c12: number }[];
  kdue?: number;
  poliza?: { tabla: string; poliza: number; cuenta: string; ca: string; importe: number }[];
  /** Lo que el corte debe sin el cobro de la tienda. */
  saldoSinTienda?: number;
  /** Para romper el efecto: el DELETE de kdm5 dice que borró esto. */
  borraKdm5?: number;
  kdc126Filas?: number;
  /** Para romper el efecto: el DELETE de la póliza dice que borró, pero los renglones siguen. */
  polizaSigue?: boolean;
}

const CORTE = '0000050';
function kepler(s: Escenario) {
  const sql: { t: string; p: unknown[] }[] = [];
  let kdm5Borrado = false;
  let polizaBorrada = false;
  const aplic = s.aplicaciones ?? [{ c8: 'D', c9: 23, c10: 1, c11: CORTE, c12: 1000 }];
  const pol = s.poliza ?? [
    { tabla: 'kdc22612', poliza: 77, cuenta: '102', ca: 'C', importe: 1000 },
    { tabla: 'kdc22612', poliza: 77, cuenta: '115', ca: 'A', importe: 1000 },
  ];
  const q = async (text: string, p: unknown[] = []) => {
    const t = text.replace(/\s+/g, ' ').trim();
    sql.push({ t, p });
    if (/FROM md\.kdm1 WHERE .* FOR UPDATE/.test(t)) {
      const d = p[3] === '0000900' ? s.suite : s.tienda;
      if (d === null) return { rows: [], rowCount: 0 };
      const base = p[3] === '0000900'
        ? (d ?? { estatus: 'N', capturista: 'SUITE', total: 1000, referencia: 'SUITE-DT-abc' })
        : (d ?? { estatus: 'N', capturista: '10EIMP', total: 1000, fecha: '2026-12-07', capturado: '2026-12-08' });
      return { rows: [{ referencia: '', fecha: '2026-12-07', capturado: '2026-12-08', ...base, total: String(base.total) }], rowCount: 1 };
    }
    if (/^SELECT .* FROM md\.kdm5 WHERE/.test(t)) return kdm5Borrado ? { rows: [], rowCount: 0 } : { rows: aplic, rowCount: aplic.length };
    if (/FROM md\.kdue WHERE/.test(t)) return { rows: [{ n: s.kdue ?? 1 }], rowCount: 1 };
    if (/to_regclass/.test(t)) return { rows: [{ ok: p[0] === 'md.kdc22612' }], rowCount: 1 };
    if (/SELECT c1::int AS poliza/.test(t)) {
      const tb = /FROM md\.(kdc2\d{4})/.exec(t)?.[1];
      const r = polizaBorrada ? [] : pol.filter((x) => x.tabla === tb).map(({ tabla: _t, ...x }) => x);
      return { rows: r, rowCount: r.length };
    }
    if (/FROM md\.kdm1 k WHERE k\.c1 = \$1 AND k\.c2 = 'U' AND k\.c3 = 'D'/.test(t)) {
      const deTienda = kdm5Borrado ? 0 : aplic.filter((a) => a.c11 === p[3]).reduce((x, a) => x + a.c12, 0);
      return { rows: [{ importe: 5000, saldo: (s.saldoSinTienda ?? 3000) - deTienda, referencia: 'Caja 1-50', estatus: 'N' }], rowCount: 1 };
    }
    if (/^DELETE FROM md\.kdm5/.test(t)) { kdm5Borrado = true; return { rows: [], rowCount: s.borraKdm5 ?? aplic.length }; }
    if (/^DELETE FROM md\.kdc2/.test(t)) { polizaBorrada = !s.polizaSigue; return { rows: [], rowCount: pol.length }; }
    if (/^UPDATE md\.kdc126/.test(t)) return { rows: [], rowCount: s.kdc126Filas ?? 1 };
    if (/^UPDATE md\.kdm1 SET c43 = 'C'/.test(t)) return { rows: [], rowCount: 1 };
    if (/^UPDATE md\.kdue/.test(t)) return { rows: [], rowCount: 1 };
    if (/SELECT count\(\*\)::int AS n FROM md\.kdc2/.test(t)) return { rows: [{ n: polizaBorrada ? 0 : pol.length }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  };
  return { cliente: { query: q, release: () => undefined } as unknown as PoolClient, sql };
}

class AdaptadorDePrueba extends KeplerCobroSinkAdapter {
  constructor(private readonly e: Record<string, string>) { super(); }
  protected override get env() { return this.e; }
  protected override get hoy() { return '2026-12-08'; }
  protected override get ahora() { return '11:15'; }
}

const ENV = { KEPLER_COBRO_TERMINAL_CANCELAR_01: 'encendida', KEPLER_PUSH_URL_01: 'postgres://x' };
const pedido = (o: Partial<CancelacionDuplicado> = {}): CancelacionDuplicado => ({
  sucursal: '01', folioTienda: '0000700', folioSuite: '0000900', importeDeposito: 1000, cortesDelDia: [CORTE, '0000051'], ...o,
});
function adaptador(env: Record<string, string>, s: Escenario = {}) {
  const k = kepler(s);
  const a = new AdaptadorDePrueba(env);
  (a as unknown as { poolDe: () => { connect: () => Promise<PoolClient> } }).poolDe = () => ({ connect: async () => k.cliente });
  return { a, sql: k.sql };
}
const hubo = (sql: { t: string }[], re: RegExp): boolean => sql.some((x) => re.test(x.t));
const toco = (sql: { t: string }[]): boolean => hubo(sql, /^(DELETE|UPDATE)/);

describe('[CB.103.5] el interruptor del cancelador, por sucursal y aparte del de escribir', () => {
  it('apagado salvo «encendida» en ESA sucursal; el de escribir no lo enciende', () => {
    expect(cancelacionDeDuplicadoEncendida('01', { KEPLER_COBRO_TERMINAL_CANCELAR_01: 'encendida' }).ok).toBe(true);
    for (const v of [undefined, '', 'true', 'ENCENDIDA']) expect(cancelacionDeDuplicadoEncendida('01', { KEPLER_COBRO_TERMINAL_CANCELAR_01: v }).ok).toBe(false);
    expect(cancelacionDeDuplicadoEncendida('02', { KEPLER_COBRO_TERMINAL_CANCELAR_01: 'encendida' }).ok).toBe(false);
    expect(cancelacionDeDuplicadoEncendida('01', { KEPLER_COBRO_TERMINAL_ESCRITURA_01: 'encendida' }).ok).toBe(false);
  });

  it('⛔ apagado NO abre ninguna conexión a Kepler', async () => {
    const { a, sql } = adaptador({ KEPLER_PUSH_URL_01: 'postgres://x', KEPLER_COBRO_TERMINAL_ESCRITURA_01: 'encendida' });
    expect((await a.cancelarDuplicadoDeTienda(pedido())).estado).toBe('apagado');
    expect(sql).toEqual([]);
  });
});

describe('[CB.103.5] cancela como Kepler, y comprueba el efecto antes de confirmar', () => {
  it('CONTROL: borra la aplicación y la póliza, resta kdc126 en los dos juegos, deja el documento en C y confirma', async () => {
    const { a, sql } = adaptador(ENV);
    const r = await a.cancelarDuplicadoDeTienda(pedido());
    expect(r).toEqual({ estado: 'cancelado', folio: '0000700', poliza: 77, tabla: 'kdc22612', cortes: [{ folio: CORTE, antes: 2000, despues: 3000 }] });
    expect(hubo(sql, /^DELETE FROM md\.kdm5/)).toBe(true);
    expect(hubo(sql, /^DELETE FROM md\.kdc22612 WHERE c1 = \$1/)).toBe(true);
    // diciembre: cargo c38/c62, abono c74/c86; 102 sólo cargo y 115 sólo abono, por el total
    const kdc = sql.filter((x) => /^UPDATE md\.kdc126/.test(x.t));
    expect(kdc.map((x) => x.p)).toEqual([[1000, 0, '102'], [0, 1000, '115']]);
    expect(kdc[0].t).toContain('c38 = c38 - $1, c62 = c62 - $1, c74 = c74 - $2, c86 = c86 - $2');
    const doc = sql.find((x) => /^UPDATE md\.kdm1 SET c43 = 'C'/.test(x.t));
    expect(doc?.t).toContain('c16 = 0, c42 = 0');
    expect(doc?.p.slice(4)).toEqual(['DUP SUITE 0000900', 'SUITE', '2026-12-08', '11:15']);
    expect(hubo(sql, /^UPDATE md\.kdue SET c11 = 0, c17 = 0/)).toBe(true);
    expect(sql.map((x) => x.t)).toContain('COMMIT');
  });

  it('⛔ si el cobro de la Suite ya no está vigente, no cancela el de la tienda (el depósito quedaría sin cobro)', async () => {
    for (const suite of [null, { estatus: 'C', capturista: 'SUITE', total: 1000, referencia: 'SUITE-DT-abc' },
      { estatus: 'N', capturista: '10EIMP', total: 1000, referencia: 'SUITE-DT-abc' }, { estatus: 'N', capturista: 'SUITE', total: 1000, referencia: 'OTRA' },
      { estatus: 'N', capturista: 'SUITE', total: 999, referencia: 'SUITE-DT-abc' }]) {
      const { a, sql } = adaptador(ENV, { suite });
      expect((await a.cancelarDuplicadoDeTienda(pedido())).estado).toBe('rechazado');
      expect(toco(sql)).toBe(false);
      expect(sql.map((x) => x.t)).toContain('ROLLBACK');
    }
  });

  it('la tienda ya canceló el suyo: ya_estaba, sin tocar nada', async () => {
    const { a, sql } = adaptador(ENV, { tienda: { estatus: 'C', capturista: '10EIMP', total: 0 } });
    expect(await a.cancelarDuplicadoDeTienda(pedido())).toEqual({ estado: 'ya_estaba', folio: '0000700' });
    expect(toco(sql)).toBe(false);
  });

  it('⛔ no cancela lo que no es exactamente un cobro de terminal de ese día (cada guarda con su motivo)', async () => {
    const casos: [string, Escenario][] = [
      ['otro día', { aplicaciones: [{ c8: 'D', c9: 23, c10: 1, c11: '0000099', c12: 1000 }] }],
      ['no es corte', { aplicaciones: [{ c8: 'D', c9: 8, c10: 1, c11: CORTE, c12: 1000 }] }],
      ['importe', { tienda: { estatus: 'N', capturista: '10EIMP', total: 1200 } }],
      ['cartera', { kdue: 2 }],
      ['cuentas', { poliza: [{ tabla: 'kdc22612', poliza: 77, cuenta: '102', ca: 'C', importe: 1000 }, { tabla: 'kdc22612', poliza: 77, cuenta: '401', ca: 'A', importe: 1000 }] }],
      ['sin póliza', { poliza: [] }],
      ['de la Suite', { tienda: { estatus: 'N', capturista: 'SUITE', total: 1000 } }],
    ];
    for (const [, s] of casos) {
      const { a, sql } = adaptador(ENV, s);
      const r = await a.cancelarDuplicadoDeTienda(pedido());
      expect(r.estado).toBe('rechazado');
      expect(toco(sql)).toBe(false);
    }
  });

  it('⛔ si el efecto no es el esperado, no confirma: ROLLBACK y rechazado', async () => {
    for (const s of [{ borraKdm5: 0 }, { kdc126Filas: 0 }, { kdc126Filas: 2 }, { polizaSigue: true }] as Escenario[]) {
      const { a, sql } = adaptador(ENV, s);
      const r = await a.cancelarDuplicadoDeTienda(pedido());
      expect(r.estado).toBe('rechazado');
      expect(sql.map((x) => x.t)).not.toContain('COMMIT');
      expect(sql.map((x) => x.t)).toContain('ROLLBACK');
    }
  });
});
