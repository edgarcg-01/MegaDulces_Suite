import type { PoolClient } from 'pg';
import type { Env } from '@megadulces/platform-core';

import { CATALOGO_UD12_MEDIDO } from './factura-no-fiscal.armador';
import {
  KeplerFacturaNoFiscalSinkAdapter, type EntregaFacturaNoFiscal, type EscrituraFacturaNoFiscal, type ResultadoFacturaNoFiscal,
} from './kepler-factura-no-fiscal-sink.adapter';

/**
 * `[CSU.46]` C2 — el escritor acepta el ticket de un cliente con nombre (anexo TF §8f), contra un Kepler DE MENTIRA que
 * contesta cada consulta del escritor. El folio del contador y el armado de la póliza en tablas temporales se sustituyen:
 * los prueba `platform-core`, y el ensayo contra el Kepler real (`*.ensayo.spec.ts`, `KEPLER_ENSAYO_CLIENTE`) los ejerce
 * juntos. Aquí se prueba lo que C2 agrega: qué ticket acepta, de dónde salen el nombre, la dirección y la cuenta de ventas,
 * y que CONTADO siga igual. Los nombres son de mentira: el repo es público.
 */
vi.mock('@megadulces/platform-core', async (importOriginal) => {
  const real = await importOriginal<typeof import('@megadulces/platform-core')>();
  return {
    ...real,
    reservarFolioKepler: vi.fn(async () => ({ ok: true, valor: { folio: '0000900' } })),
    prepararFacturaNoFiscal: vi.fn(async () => ({ ok: true, poliza: 77 })),
  };
});

interface Ticket { fecha: string; cliente: string; nombre: string; estado: string; iva: number; ieps: number; total: number; saldo: number; descuento: string }
interface Ficha { clave: string; nombre: string; rfc: string; grupo: string; calle: string; ciudad: string; estado: string; cp: string; cuentas: string[] | null }

const TICKET: Ticket = {
  fecha: '2026-12-09', cliente: '20625', nombre: 'CLIENTE 20625 DEL TICKET', estado: 'N', iva: 16, ieps: 0, total: 116, saldo: 116, descuento: '2',
};
const FICHA: Ficha = {
  clave: '20625', nombre: 'CLIENTE 20625', rfc: 'XAXX010101000', grupo: '*V001', calle: 'CALLE 1', ciudad: 'MORELIA', estado: 'MICHOACAN', cp: '58000',
  cuentas: ['401-004'],
};
const CONTADO_DIR = { calle: 'MOSTRADOR', ciudad: 'MORELIA', estado: 'MICHOACAN', cp: '58000' };

/** El Kepler de mentira: contesta por la forma de la consulta y guarda las que recibió. */
function keplerDeMentira(tk: Ticket | null, fichas: Ficha[]) {
  const consultas: string[] = [];
  const c = {
    consultas,
    query: async (sql: string) => {
      consultas.push(sql);
      const s = sql.replace(/\s+/g, ' ');
      if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL)/.test(s.trim())) return { rows: [] };
      if (/FROM md\.kdm1 WHERE c1 = \$1 .* FOR UPDATE/.test(s)) return { rows: tk ? [tk] : [] };
      if (/FROM md\.kdm2 WHERE c1 = \$1/.test(s)) return { rows: [{ renglon: 1, sku: '17086', cantidad: 1, pendiente: 1, importe: 116 }] };
      if (/AS cabecera/.test(s)) return { rows: [{ cabecera: 0, global: 0 }] };
      if (/FROM md\.kdmm/.test(s)) return { rows: [{ c7: 'N', c19: '115', c20: '401-001', c21: '205-001', c22: '205-002' }] };
      if (/FROM md\.kdud WHERE btrim\(c2\) = 'CONTADO'/.test(s)) return { rows: [CONTADO_DIR] };
      if (/FROM md\.kdud d WHERE btrim\(d\.c2\) = \$1/.test(s)) return { rows: fichas };
      if (/FROM md\.kdii/.test(s)) return { rows: [{ sku: '17086', costo: 50 }] };
      throw new Error(`consulta no esperada: ${s.slice(0, 120)}`);
    },
    release: () => undefined,
  };
  return c;
}

/** El escritor real, con la conexión cambiada por el Kepler de mentira y el paso que escribe por guardar lo armado. */
class EscritorDePrueba extends KeplerFacturaNoFiscalSinkAdapter {
  public armado: EscrituraFacturaNoFiscal | null = null;
  constructor(public readonly kepler: ReturnType<typeof keplerDeMentira>) {
    super();
    (this as unknown as { poolDe: () => { connect: () => Promise<unknown> } }).poolDe = () => ({ connect: async () => kepler });
  }
  protected override get env(): Env { return { KEPLER_FACTURA_NO_FISCAL_ESCRITURA: 'encendida', KEPLER_PUSH_URL_08: 'postgresql://kepler-de-mentira/md_08' }; }
  protected override get hoy(): string { return '2026-12-11'; }
  protected override get hora(): string { return '10:00'; }
  protected override async confirmar(_c: PoolClient, w: EscrituraFacturaNoFiscal): Promise<void> { this.armado = w; }
}

async function convertir(e: Partial<EntregaFacturaNoFiscal>, tk: Ticket | null = TICKET, fichas: Ficha[] = [FICHA]) {
  const w = new EscritorDePrueba(keplerDeMentira(tk, fichas));
  const r: ResultadoFacturaNoFiscal = await w.convertir({ sucursal: '08', caja: 4, folio: '0011073', ...e });
  return { r, w, consultas: w.kepler.consultas };
}
const motivo = (r: ResultadoFacturaNoFiscal) => (r.estado === 'escrito' ? '' : r.motivo);
const ventas = (w: EscritorDePrueba) => w.armado?.plan.poliza.renglones.find((x) => String(x['c3']).startsWith('401'))?.['c3'];

describe('[CSU.46] el escritor y el ticket de un cliente con nombre', () => {
  it('con su cliente: escribe a nombre del maestro, con su dirección y la cuenta de ventas de su grupo (kduj)', async () => {
    const { r, w } = await convertir({ cliente: '20625' });
    expect(r.estado).toBe('escrito');
    const cab = w.armado?.plan.cabecera ?? {};
    expect(cab['c32']).toBe('CLIENTE 20625');
    expect([cab['c33'], cab['c34'], cab['c35']]).toEqual(['CALLE 1', 'MORELIA', 'MICHOACAN 58000']);
    expect(ventas(w)).toBe('401-004');
    // El descuento del ticket no se pisa (C1): la factura lo copia.
    expect(cab).not.toHaveProperty('c19');
  });

  it('cliente sin grupo: la cuenta de ventas del catálogo de la UD1201', async () => {
    const { r, w } = await convertir({ cliente: '20625' }, TICKET, [{ ...FICHA, grupo: '', cuentas: null }]);
    expect(r.estado).toBe('escrito');
    expect(ventas(w)).toBe(CATALOGO_UD12_MEDIDO.ventas);
  });

  it('❌ el ticket es de otro cliente que el confirmado: no se factura a nombre de otro', async () => {
    const { r, w } = await convertir({ cliente: '20625' }, { ...TICKET, cliente: '30000' });
    expect(motivo(r)).toMatch(/es de 30000 y se confirmó para 20625: no se factura a nombre de otro/);
    expect(w.armado).toBeNull();
  });

  it('❌ pedido con cliente, pero el ticket es de CONTADO', async () => {
    const { r } = await convertir({ cliente: '20625' }, { ...TICKET, cliente: 'CONTADO' });
    expect(motivo(r)).toMatch(/es de CONTADO y se confirmó para 20625/);
  });

  it('❌ «CONTADO» o vacío no son un cliente con nombre: se rechaza antes de conectar', async () => {
    for (const cliente of ['CONTADO', '  ']) {
      const { r, consultas } = await convertir({ cliente });
      expect(motivo(r)).toMatch(/no es un cliente con nombre/);
      expect(consultas).toEqual([]);
    }
  });

  it('❌ el cliente no está en kdud, está dos veces, o su grupo no está en kduj: no se escribe y dice por qué', async () => {
    expect(motivo((await convertir({ cliente: '20625' }, TICKET, [])).r)).toMatch(/no está en el catálogo de clientes de la sucursal \(kdud\)/);
    expect(motivo((await convertir({ cliente: '20625' }, TICKET, [FICHA, FICHA])).r)).toMatch(/está dos veces en el catálogo de clientes/);
    expect(motivo((await convertir({ cliente: '20625' }, TICKET, [{ ...FICHA, cuentas: null }])).r)).toMatch(/no está en el catálogo de grupos de la sucursal \(kduj\)/);
    expect(motivo((await convertir({ cliente: '20625' }, TICKET, [{ ...FICHA, cuentas: ['401-004', '401-003'] }])).r)).toMatch(/más de una vez en el catálogo de grupos/);
  });

  it('el maestro sin nombre: la factura conserva el del ticket (no se escribe un nombre vacío)', async () => {
    const { r, w } = await convertir({ cliente: '20625' }, TICKET, [{ ...FICHA, nombre: '' }]);
    expect(r.estado).toBe('escrito');
    expect(w.armado?.plan.cabecera).not.toHaveProperty('c32');
  });
});

describe('[CSU.46] CONTADO, como siempre', () => {
  it('sin cliente, un ticket de CONTADO: la dirección de CONTADO, sin nombre del maestro y a la cuenta del catálogo', async () => {
    const { r, w, consultas } = await convertir({}, { ...TICKET, cliente: 'CONTADO', nombre: '' });
    expect(r.estado).toBe('escrito');
    expect(w.armado?.plan.cabecera['c33']).toBe('MOSTRADOR');
    expect(w.armado?.plan.cabecera).not.toHaveProperty('c32');
    expect(ventas(w)).toBe(CATALOGO_UD12_MEDIDO.ventas);
    expect(consultas.some((q) => /md\.kduj/.test(q))).toBe(false);
  });

  it('❌ sin cliente, un ticket con nombre: se rechaza como antes de CSU.46', async () => {
    const { r } = await convertir({});
    expect(motivo(r)).toBe('El ticket 4-0011073 es de 20625, no de CONTADO');
  });
});
