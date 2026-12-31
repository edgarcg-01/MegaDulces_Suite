import type { CobroLlegada } from '@megadulces/contracts';
import { clasificarLlegada, type EvidenciaCruda } from '../../cortes-sucursales/llegada-al-banco';
import { armarDepositos, llaveCobro, quienLoEscribio, rangoDe, type CobroCrudo } from './depositos.armado';
import { SQL_ESCRITOS } from './depositos.query';

/**
 * `[CAU.8.6]` La marca de Kepler en «Depósitos»: cada cobro dice quién lo escribió en Kepler (la Suite o una persona) y, si lo
 * capturó una persona, el cobro de la Suite que podría repetir. Sin bitácora no se dice nada: «a mano» por omisión sería inventar.
 */

const HOY = '2026-12-21';
const rango = rangoDe({}, HOY);
const FRESCO = { data_as_of: '2026-12-21T16:00:00.000Z', status: 'fresh', stale: false, age_human: '1 min', inputs: [] } as const;

function ev(folio: string, sucursal = '08'): EvidenciaCruda {
  return {
    sucursal, folio, c4: 7, c5: 1, fecha: '2026-12-19', total: '13948.00', cuenta: '4176',
    renglones: [], asientos: [], cuenta_bancos: 'BBVA 4176', libro_hasta: '2026-12-20',
  };
}
function cobro(folio: string, sucursal = '08'): CobroCrudo {
  return { sucursal, folio, fecha: '2026-12-19', cliente_code: 'C2061', cliente_nombre: 'Cliente', monto: '13948.00', medio_cobro: 'banco', cuenta_tesoreria: 'BBVA 4176' };
}
function armar(cobros: CobroCrudo[], escritos: Map<string, string[]> | null | undefined) {
  const llegadas = new Map<string, CobroLlegada & { fecha_documento: string | null }>();
  for (const c of cobros) llegadas.set(llaveCobro(c.sucursal, c.folio), { ...clasificarLlegada('banco', ev(c.folio, c.sucursal)), fecha_documento: c.fecha });
  return armarDepositos({ rango, calculado_en: HOY, freshness: FRESCO, cobros, llegadas, vendedores: new Map(), posibles: [], escritos });
}

describe('[CAU.8.6] quién escribió cada cobro en Kepler', () => {
  const cobros = [cobro('0000780'), cobro('0000816'), cobro('0000900'), cobro('0000780', '06')];

  it('el de la bitácora lo escribió la Suite; los demás, una persona', () => {
    const r = armar(cobros, new Map([[llaveCobro('08', '0000780'), []]]));
    const de = (s: string, f: string) => r.cobros.find((c) => c.sucursal === s && c.folio === f);
    expect(de('08', '0000780')?.escrito_por).toBe('suite');
    expect(de('08', '0000816')?.escrito_por).toBe('mano');
    // El mismo folio en otra sucursal es otro cobro: no hereda la marca.
    expect(de('06', '0000780')?.escrito_por).toBe('mano');
  });

  it('el cobro a mano que repite uno de la Suite dice cuál (sólo en su sucursal)', () => {
    const r = armar(cobros, new Map([[llaveCobro('08', '0000780'), ['0000816']]]));
    expect(r.cobros.find((c) => c.folio === '0000816')).toMatchObject({ escrito_por: 'mano', duplica_a: '0000780' });
    expect(r.cobros.find((c) => c.folio === '0000900')?.duplica_a).toBeNull();
    expect(r.cobros.find((c) => c.sucursal === '08' && c.folio === '0000780')?.duplica_a).toBeNull();
  });

  it('sin bitácora, ningún cobro dice quién lo escribió (nunca «a mano» por omisión)', () => {
    for (const sin of [null, undefined]) {
      const r = armar(cobros, sin);
      expect(r.cobros.every((c) => c.escrito_por === null && c.duplica_a === null)).toBe(true);
    }
  });

  it('un cobro de la Suite que otra regla señala como duplicado sigue siendo de la Suite', () => {
    const q = quienLoEscribio(new Map([[llaveCobro('08', '0000780'), ['0000779']], [llaveCobro('08', '0000779'), []]]));
    expect(q('08', '0000779')).toEqual({ escrito_por: 'suite', duplica_a: null });
  });

  it('si un cobro a mano parece repetir a dos de la Suite, gana el de folio menor (siempre el mismo)', () => {
    const q = quienLoEscribio(new Map([[llaveCobro('08', '0000790'), ['0000816']], [llaveCobro('08', '0000780'), ['0000816']]]));
    expect(q('08', '0000816').duplica_a).toBe('0000780');
  });

  it('la marca no cambia las cifras: la suma de las clases sigue dando el total', () => {
    const con = armar(cobros, new Map([[llaveCobro('08', '0000780'), ['0000816']]]));
    const sin = armar(cobros, null);
    expect(con.rango).toEqual(sin.rango);
    expect(con.cobros.map((c) => c.folio)).toEqual(sin.cobros.map((c) => c.folio));
  });
});

describe('[CAU.8.6] SQL_ESCRITOS lee la bitácora y no otra cosa', () => {
  it('sólo lo escrito, con folio, del tenant y las sucursales pedidas, con la regla de duplicados de Cartera', () => {
    expect(SQL_ESCRITOS).toContain('finance.bank_customer_payment_kepler_writes');
    expect(SQL_ESCRITOS).toContain("w.status = 'escrito'");
    expect(SQL_ESCRITOS).toContain('w.kepler_folio IS NOT NULL');
    expect(SQL_ESCRITOS).toContain('w.tenant_id = ?::uuid');
    expect(SQL_ESCRITOS).toContain('w.kepler_branch = ANY(?::text[])');
    expect(SQL_ESCRITOS).toContain('abs(d.c16::numeric - w.amount) < 0.5');
    expect(SQL_ESCRITOS.match(/\?/g)?.length).toBe(3);
  });
});
