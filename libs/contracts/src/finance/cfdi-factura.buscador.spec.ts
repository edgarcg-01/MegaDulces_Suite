/**
 * `[CPAG.2]` El buscador por total da EXACTAMENTE lo mismo que la regla directa (`candidatosCfdi`): mismos CFDI y en el
 * mismo orden. La prueba no dicta el valor (ley 16): el testigo es la propia regla de `[PGP.108]` sobre la lista entera.
 */
import { buscadorDeCandidatos, candidatosCfdi, cfdisDeFacturas, TOLERANCIA_CFDI, type CfdiRecibido, type FacturaParaCfdi } from './cfdi-factura.contract';

const RFCS = ['GAM010101AB1', 'OTR010101AB1', ' gam010101ab1 '];
let semilla = 20261213;
const azar = (): number => ((semilla = (semilla * 16807) % 2147483647) / 2147483647);
const elegir = <T>(xs: readonly T[]): T => xs[Math.floor(azar() * xs.length)];
const dia = (n: number): string => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000).toISOString().slice(0, 10);

function cfdi(i: number, total: number, fecha: string, rfc = RFCS[0]): CfdiRecibido {
  return { uuid: `U${i}`, emisor_rfc: rfc, total, fecha, metodo_pago: 'PPD', forma_pago: '99', iva: null, ieps: null, retenido: null };
}
const uuids = (xs: CfdiRecibido[]): string[] => xs.map((c) => c.uuid);

describe('[CPAG.2] buscadorDeCandidatos = candidatosCfdi, más rápido', () => {
  it('⭐ en los bordes de ±$1: adentro exacto, afuera por un centavo, y el total que llega como texto', () => {
    const lista = [
      cfdi(1, 1000 + TOLERANCIA_CFDI, dia(10)), cfdi(2, 1000 - TOLERANCIA_CFDI, dia(10)),
      cfdi(3, 1000 + TOLERANCIA_CFDI + 0.01, dia(10)), cfdi(4, 1000 - TOLERANCIA_CFDI - 0.01, dia(10)),
      cfdi(5, '1000.50' as unknown as number, dia(10)), cfdi(6, Number.NaN, dia(10)), cfdi(7, 1000, dia(10), RFCS[2]),
    ];
    const f: FacturaParaCfdi = { item_id: 'F', rfc: RFCS[0], importe: 1000, fecha: dia(12) };
    const directo = candidatosCfdi(f, lista);
    expect(uuids(directo)).toEqual(['U1', 'U2', 'U5', 'U7']);   // control: la regla directa
    expect(uuids(buscadorDeCandidatos(lista)(f))).toEqual(uuids(directo));
  });

  it('⛔ sin importe, sin RFC o sin fecha: ninguno, igual que la regla', () => {
    const lista = [cfdi(1, 0, dia(10)), cfdi(2, 1000, dia(10))];
    const buscar = buscadorDeCandidatos(lista);
    for (const f of [
      { item_id: 'A', rfc: RFCS[0], importe: null, fecha: dia(10) },
      { item_id: 'B', rfc: null, importe: 1000, fecha: dia(10) },
      { item_id: 'C', rfc: RFCS[0], importe: 1000, fecha: null },
    ] as FacturaParaCfdi[]) expect(buscar(f)).toEqual(candidatosCfdi(f, lista));
  });

  it('⭐ 3,000 facturas al azar contra 4,000 CFDI con empates: mismos candidatos, mismo orden y la misma liga', () => {
    const lista: CfdiRecibido[] = [];
    for (let i = 0; i < 4000; i++) {
      const gemelo = i > 0 && azar() < 0.1;   // empates de total y fecha: ejercen «varios»
      lista.push(gemelo ? { ...lista[i - 1], uuid: `U${i}` } : cfdi(i, Math.round(azar() * 200_000) / 100, dia(Math.floor(azar() * 120)), elegir(RFCS)));
    }
    const facturas: FacturaParaCfdi[] = [];
    for (let i = 0; i < 3000; i++) {
      const base = azar() < 0.7 ? elegir(lista) : null;   // casi siempre cerca de un CFDI real; a veces nada
      facturas.push({
        item_id: `F${i}`, rfc: azar() < 0.05 ? null : (base ? base.emisor_rfc : elegir(RFCS)),
        importe: azar() < 0.03 ? null : Math.round(((base ? Number(base.total) : azar() * 2000) + (azar() - 0.5) * 2.2) * 100) / 100,
        fecha: dia(Math.floor(azar() * 120)),
      });
    }
    const buscar = buscadorDeCandidatos(lista);
    let conCandidatos = 0;
    for (const f of facturas) {
      const directo = candidatosCfdi(f, lista);
      if (directo.length) conCandidatos++;
      expect(uuids(buscar(f))).toEqual(uuids(directo));
    }
    expect(conCandidatos).toBeGreaterThan(500);   // control: la prueba sí ejerce candidatos, no compara listas vacías
    // La liga uno a uno usa el buscador por dentro. Testigo: el algoritmo de antes, tal cual, con la regla directa.
    const cand = new Map(facturas.map((f) => [f.item_id, candidatosCfdi(f, lista)]));
    const unicoDe = new Map<string, number>();
    for (const c of cand.values()) if (c.length === 1) unicoDe.set(c[0].uuid, (unicoDe.get(c[0].uuid) ?? 0) + 1);
    const antes = (f: FacturaParaCfdi): string => {
      const c = cand.get(f.item_id) ?? [];
      if (f.importe === null || !f.fecha) return 'sin_documento';
      if (!f.rfc) return 'sin_rfc';
      if (!c.length) return 'ninguno';
      return c.length > 1 || (unicoDe.get(c[0].uuid) ?? 0) > 1 ? 'varios' : `unico:${c[0].uuid}`;
    };
    const r = cfdisDeFacturas(facturas, lista);
    const ahora = (f: FacturaParaCfdi): string => {
      const x = r.get(f.item_id);
      return x?.estado === 'unico' ? `unico:${x.cfdi?.uuid}` : String(x?.estado);
    };
    expect(facturas.map(ahora)).toEqual(facturas.map(antes));
    const estados = new Set(facturas.map(antes).map((e) => e.split(':')[0]));
    expect([...estados].sort()).toEqual(['ninguno', 'sin_documento', 'sin_rfc', 'unico', 'varios']);   // control: ejerce los cinco
  });
});
