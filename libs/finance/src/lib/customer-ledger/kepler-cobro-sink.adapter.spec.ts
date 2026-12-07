import type { PoolClient } from 'pg';
import { referenciaDeCobroTerminal } from './cobro.armador';
import {
  KeplerCobroSinkAdapter, escrituraDeCobroTerminalEncendida, type EntregaCobroTerminal,
} from './kepler-cobro-sink.adapter';

/**
 * `[CB.103]` Las guardas del cobro de terminal (`entregarTerminal`) contra un Kepler **simulado**: el interruptor por
 * sucursal, el reparto, la idempotencia, el candado en vivo, la regla del día y la plantilla. No toca ninguna base.
 * Cada guarda con su control: el mismo escenario, sin la causa, pasa hasta `BEGIN`.
 *
 * La escritura misma (los `INSERT`, la póliza, `kdc126`) la probó el **ensayo con ROLLBACK** del 2026-12-06 desde `md`
 * contra el Kepler vivo de la 04 y la 05 (`ops/prod/ensayo-cobro-terminal-kepler/`): cuatro cobros escritos y leídos de
 * vuelta, cero fallas, y ninguna fila con su referencia después del `ROLLBACK`. Datos de aquí inventados.
 */

interface Escenario {
  previos?: string[];
  vivos?: { folio: string; fecha: string; importe: number }[];
  plantilla?: boolean;
  corte?: { saldo?: number; referencia?: string; estatus?: string } | null;
  tienda?: string | null;
}

function clienteFalso(s: Escenario) {
  const sql: string[] = [];
  const q = async (text: string) => {
    const t = text.replace(/\s+/g, ' ').trim();
    sql.push(t);
    if (/c4 = \$2::numeric AND btrim\(c11\) = \$3/.test(t)) {
      return { rows: (s.previos ?? []).map((folio) => ({ folio })), rowCount: (s.previos ?? []).length };
    }
    if (/btrim\(c45\) = \$3 .* c9::date BETWEEN/.test(t)) return { rows: s.vivos ?? [], rowCount: (s.vivos ?? []).length };
    if (/btrim\(k\.c45\) = \$4/.test(t)) {
      return (s.plantilla ?? true)
        ? { rows: [{ folio: '0000100', caja: '10001', cliente: 'CONTADO', cuenta: '9001', fecha: '2026-12-05' }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
    }
    if (/FROM md\.kdm1 k WHERE k\.c1 = \$1 AND k\.c2 = 'U' AND k\.c3 = 'D'/.test(t)) {
      if (s.corte === null) return { rows: [], rowCount: 0 };
      const k = s.corte ?? {};
      return { rows: [{ importe: 5000, saldo: k.saldo ?? 5000, referencia: k.referencia ?? 'Caja 1-50', estatus: k.estatus ?? 'N' }], rowCount: 1 };
    }
    if (/FROM md\.kdm5 m JOIN md\.kdm1 k/.test(t)) return s.tienda ? { rows: [{ folio: s.tienda }], rowCount: 1 } : { rows: [], rowCount: 0 };
    if (/FROM md\.kdud/.test(t)) return { rows: [{ nombre: 'CLIENTE CONTADO', rfc: '' }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  };
  return { cliente: { query: q, release: () => undefined } as unknown as PoolClient, sql };
}

class AdaptadorDePrueba extends KeplerCobroSinkAdapter {
  constructor(private readonly e: Record<string, string>) { super(); }
  protected override get env() { return this.e; }
  protected override get hoy() { return '2026-12-06'; }
  protected override get ahora() { return '10:30'; }
}

const ENV = { KEPLER_COBRO_TERMINAL_ESCRITURA_01: 'encendida', KEPLER_PUSH_URL_01: 'postgres://x' };
const entrega = (o: Partial<EntregaCobroTerminal> = {}): EntregaCobroTerminal => ({
  sucursal: '01', deposito: { id: 'renglon-banco-1', cuenta: '9001', fecha: '2026-12-06', importe: 1000 },
  diaVenta: '2026-12-05', aplicaciones: [{ corte: '0000050', referencia: 'Caja 1-50', importe: 1000 }], ...o,
});

function adaptador(env: Record<string, string>, s: Escenario = {}) {
  const f = clienteFalso(s);
  const a = new AdaptadorDePrueba(env);
  // `poolDe` es privado: se sustituye por uno que devuelve el cliente falso.
  (a as unknown as { poolDe: () => { connect: () => Promise<PoolClient> } }).poolDe = () => ({ connect: async () => f.cliente });
  return { a, sql: f.sql };
}
const llegoABegin = (sql: string[]): boolean => sql.includes('BEGIN');

describe('[CB.103] el interruptor del cobro de terminal, por sucursal', () => {
  it('apagado salvo «encendida» en ESA sucursal', () => {
    expect(escrituraDeCobroTerminalEncendida('01', { KEPLER_COBRO_TERMINAL_ESCRITURA_01: 'encendida' }).ok).toBe(true);
    expect(escrituraDeCobroTerminalEncendida('01', { KEPLER_COBRO_TERMINAL_ESCRITURA_01: ' encendida ' }).ok).toBe(true);
    for (const v of [undefined, '', 'true', '1', 'ENCENDIDA', 'apagada']) {
      expect(escrituraDeCobroTerminalEncendida('01', { KEPLER_COBRO_TERMINAL_ESCRITURA_01: v }).ok).toBe(false);
    }
    // ⛔ Encender una sucursal no enciende otra: el canario es una sola.
    expect(escrituraDeCobroTerminalEncendida('02', { KEPLER_COBRO_TERMINAL_ESCRITURA_01: 'encendida' }).ok).toBe(false);
    expect(escrituraDeCobroTerminalEncendida('1', { KEPLER_COBRO_TERMINAL_ESCRITURA_1: 'encendida' }).ok).toBe(false);
  });

  it('[CB.103.1] sucursalesTerminalEncendidas: sólo las encendidas Y con su URL; la pasada no lee nada si sale vacía', () => {
    expect(new AdaptadorDePrueba({}).sucursalesTerminalEncendidas()).toEqual([]);
    expect(new AdaptadorDePrueba({
      KEPLER_COBRO_TERMINAL_ESCRITURA_05: 'encendida', KEPLER_PUSH_URL_05: 'postgres://x', // CONTROL: ésta sí
      KEPLER_COBRO_TERMINAL_ESCRITURA_01: 'encendida', KEPLER_PUSH_URL_01: 'postgres://x',
      KEPLER_COBRO_TERMINAL_ESCRITURA_07: 'encendida', // sin URL: no está configurada
      KEPLER_COBRO_TERMINAL_ESCRITURA_03: 'apagada', KEPLER_PUSH_URL_03: 'postgres://x',
      KEPLER_PUSH_URL_08: 'postgres://x', // con URL pero sin interruptor
      KEPLER_COBRO_ESCRITURA_04: 'encendida', KEPLER_PUSH_URL_04: 'postgres://x', // el interruptor del cobro de CLIENTE no cuenta
    }).sucursalesTerminalEncendidas()).toEqual(['01', '05']);
  });

  it('⛔ apagado NO abre ninguna conexión a Kepler', async () => {
    const { a, sql } = adaptador({ KEPLER_PUSH_URL_01: 'postgres://x' });
    expect((await a.entregarTerminal(entrega())).estado).toBe('apagado');
    expect(sql).toEqual([]);
  });

  it('sin la URL de esa sucursal queda apagado, no roto', async () => {
    const { a, sql } = adaptador({ KEPLER_COBRO_TERMINAL_ESCRITURA_01: 'encendida' });
    expect((await a.entregarTerminal(entrega())).estado).toBe('apagado');
    expect(sql).toEqual([]);
  });
});

describe('[CB.103] las guardas antes de escribir', () => {
  it('CONTROL: sin ninguna causa, pasa todas las guardas y llega a BEGIN', async () => {
    const { a, sql } = adaptador(ENV);
    await a.entregarTerminal(entrega());
    expect(llegoABegin(sql)).toBe(true);
  });

  it('⛔ un reparto que no suma el depósito no se escribe (ni se abre la conexión)', async () => {
    const { a, sql } = adaptador(ENV);
    const r = await a.entregarTerminal(entrega({ aplicaciones: [{ corte: '0000050', referencia: 'Caja 1-50', importe: 999.99 }] }));
    expect(r.estado).toBe('rechazado');
    expect(sql).toEqual([]);
    expect((await adaptador(ENV).a.entregarTerminal(entrega({ aplicaciones: [] }))).estado).toBe('rechazado');
  });

  it('idempotencia: si la referencia ya está, ya_estaba, sin BEGIN', async () => {
    const { a, sql } = adaptador(ENV, { previos: ['0000777'] });
    const r = await a.entregarTerminal(entrega());
    expect(r).toEqual({ estado: 'ya_estaba', folio: '0000777', referencia: referenciaDeCobroTerminal('renglon-banco-1') });
    expect(llegoABegin(sql)).toBe(false);
  });

  it('⛔ el candado en vivo: un U-A-5 a 94 ¢ y 5 días del depósito lo cobró la tienda → cede', async () => {
    const { a, sql } = adaptador(ENV, { vivos: [{ folio: '0000400', fecha: '2026-12-11', importe: 999.06 }] });
    const r = await a.entregarTerminal(entrega());
    expect(r.estado).toBe('cede');
    if (r.estado === 'cede') expect(r.folio).toBe('0000400');
    expect(llegoABegin(sql)).toBe(false);
  });

  it('el control del candado: a $1.01 o a 8 días ya no es su cobro', async () => {
    for (const v of [{ folio: '1', fecha: '2026-12-06', importe: 998.99 }, { folio: '2', fecha: '2026-12-14', importe: 1000 }]) {
      const { a, sql } = adaptador(ENV, { vivos: [v] });
      await a.entregarTerminal(entrega());
      expect(llegoABegin(sql)).toBe(true);
    }
  });

  it('⛔ la regla del día: si la tienda ya cobró con tarjeta el corte, cede — aunque ningún cobro case con el depósito', async () => {
    // Medido en el ensayo: la tienda teclea a veces UN cobro por la suma de varios depósitos, que el candado no ve.
    const { a, sql } = adaptador(ENV, { tienda: '0000146' });
    const r = await a.entregarTerminal(entrega());
    expect(r.estado).toBe('cede');
    expect(llegoABegin(sql)).toBe(false);
  });

  it('⛔ sin un cobro de terminal anterior de la cuenta, no se inventan la caja ni el cliente', async () => {
    const { a, sql } = adaptador(ENV, { plantilla: false });
    const r = await a.entregarTerminal(entrega());
    expect(r.estado).toBe('rechazado');
    // ⛔ Por la guarda, no por un tropiezo: un rechazo por excepción también diría «rechazado» (mutante medido).
    if (r.estado === 'rechazado') expect(r.motivo).toMatch(/no se inventan/);
    expect(llegoABegin(sql)).toBe(false);
  });

  it('⛔ el corte: que exista, que esté vivo y que sea el de esa referencia', async () => {
    for (const corte of [null, { estatus: 'C' }, { referencia: 'Caja 2-50' }]) {
      const { a, sql } = adaptador(ENV, { corte });
      expect((await a.entregarTerminal(entrega())).estado).toBe('rechazado');
      expect(llegoABegin(sql)).toBe(false);
    }
  });

  it('⛔ nunca aplica más de lo que el corte debe hoy (lo niega el armador)', async () => {
    const { a, sql } = adaptador(ENV, { corte: { saldo: 999.99 } });
    expect((await a.entregarTerminal(entrega())).estado).toBe('rechazado');
    expect(llegoABegin(sql)).toBe(false);
    const ok = adaptador(ENV, { corte: { saldo: 1000 } });
    await ok.a.entregarTerminal(entrega());
    expect(llegoABegin(ok.sql)).toBe(true);   // el control: al centavo, sí
  });
});
