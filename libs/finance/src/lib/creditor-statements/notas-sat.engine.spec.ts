/**
 * `[ECA.10.1]` Pruebas del clasificador de notas de crédito del SAT contra Kepler (anexo NS de ECA).
 *
 * Un caso por clase, con datos sintéticos de la forma que trae prod, y las negativas que la medición enseñó:
 *  · una factura de $200,000 contra Kepler +$100 NO casa por importe (una tolerancia relativa la dejaba pasar: el
 *    control +$100 casó 450 de 1,056 en la primera medición);
 *  · dos notas sobre la misma factura se juzgan juntas: el faltante no se cuenta dos veces;
 *  · la factura de Kepler fuera de la ventana de días no casa.
 */
import type { NotaSatRevision } from '@megadulces/contracts';
import {
  aplicarRevisiones, aprenderFactores, clasificarNotasSat, emparejar, notasDeAcreedor, tolerancia,
  type EntradaNotasSat, type FacturaCfdiCruda, type FacturaKeplerCruda, type NotaKeplerCruda, type NotaSatCruda,
} from './notas-sat.engine';

const RFC = 'PRO010101AB1';
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rel = (...uuids: string[]) => `CfdiRelacionados TipoRelacion="01"><cfdi:CfdiRelacionado UUID="${uuids.join('"/><cfdi:CfdiRelacionado UUID="')}"/></cfdi:`;

const nota = (n: number, total: number, fecha: string, relaciona: string[] | null, over: Partial<NotaSatCruda> = {}): NotaSatCruda => ({
  uuid: uid(n), rfc: RFC, emisor: 'PROVEEDOR SINTETICO', serie: 'NC', folio: String(n), fecha, total, en_contpaqi: true,
  relaciones_xml: relaciona ? rel(...relaciona) : null, ...over,
});
const factura = (n: number, total: number, fecha: string, over: Partial<FacturaCfdiCruda> = {}): FacturaCfdiCruda => ({
  uuid: uid(n), rfc: RFC, serie: 'F', folio: String(n), fecha, total, tipo: 'I', ...over,
});
const kepler = (folio: string, importe: number, fecha: string, over: Partial<FacturaKeplerCruda> = {}): FacturaKeplerCruda => ({
  sucursal: '00', acreedor: 'CP999', tipo: 20, sub: 1, folio, fecha, referencia: null, importe, notas: 0, dinero: 0, otros: 0, ...over,
});
const notaK = (folio: string, importe: number, fecha: string): NotaKeplerCruda => ({ sucursal: '00', acreedor: 'CP999', tipo: 55, folio, fecha, importe });

function correr(p: Partial<EntradaNotasSat>) {
  return clasificarNotasSat({
    hoy: '2026-12-04', desde: '2026-01-01', al: '2026-12-04T12:00:00.000Z',
    notas: [], facturas: [], rfcs: [{ acreedor: 'CP999', rfc: RFC, nombre: 'PROVEEDOR EN KEPLER' }],
    facturasKepler: [], notasKepler: [], revisiones: new Map(), ...p,
  });
}
/** La clase de cada grupo, en el orden en que viaja. */
const clase = (r: ReturnType<typeof correr>, c: string) => r.clases[c as keyof typeof r.clases];

describe('[ECA.10.1] la nota del SAT contra Kepler', () => {
  it('A1: Kepler aplicó la nota a su factura', () => {
    const r = correr({
      notas: [nota(1, 1_000, '2026-03-10', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-03-01')],
      facturasKepler: [kepler('0000001', 10_000, '2026-03-02', { notas: 1_000, dinero: 9_000 })],
    });
    expect(clase(r, 'A1')).toMatchObject({ grupos: 1, notas: 1, monto: 1_000 });
    expect(r.grupos).toHaveLength(0); // lo que está en Kepler no viaja con detalle
  });

  it('A2: Kepler capturó la factura por el neto', () => {
    const r = correr({
      notas: [nota(1, 1_000, '2026-03-10', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-03-01')],
      facturasKepler: [kepler('0000001', 9_000, '2026-03-02', { dinero: 9_000 })],
    });
    expect(clase(r, 'A2').grupos).toBe(1);
  });

  it('C1: no está en Kepler y la factura sigue debiendo la nota', () => {
    const r = correr({
      notas: [nota(1, 1_000, '2026-11-20', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-11-10')],
      facturasKepler: [kepler('0000001', 10_000, '2026-11-11')],
    });
    expect(r.grupos).toHaveLength(1);
    expect(r.grupos[0]).toMatchObject({ clase: 'C1', falta: 1_000, en_saldo_abierto: 1_000, acreedores: ['CP999'], nombre: 'PROVEEDOR EN KEPLER' });
    expect(r.grupos[0].facturas_kepler[0]).toMatchObject({ saldo: 10_000, forma: 'total', cfdi_uuid: uid(101) });
    expect(r.proveedores[0]).toMatchObject({ codigo: 'CP999', falta: 1_000, neto: 1_000, en_saldo_abierto: 1_000 });
  });

  it('C2: no está en Kepler y la factura se pagó completa', () => {
    const r = correr({
      notas: [nota(1, 1_000, '2026-04-20', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-04-10')],
      facturasKepler: [kepler('0000001', 10_000, '2026-04-11', { dinero: 10_000 })],
    });
    expect(r.grupos[0]).toMatchObject({ clase: 'C2', falta: 1_000, en_saldo_abierto: 0 });
  });

  it('C4: la nota anula la factura entera y Kepler la pagó con dinero', () => {
    const r = correr({
      notas: [nota(1, 76_499.64, '2026-07-14', [uid(101)])],
      facturas: [factura(101, 76_499.64, '2026-05-12')],
      facturasKepler: [kepler('0000001', 76_499.64, '2026-05-13', { dinero: 76_499.64 })],
    });
    expect(r.grupos[0]).toMatchObject({ clase: 'C4', falta: 76_499.64 });
  });

  it('N: la nota anula una factura que Kepler nunca registró — sin efecto, no se pide revisar', () => {
    const r = correr({
      notas: [nota(1, 27_513.58, '2026-01-15', [uid(101)])],
      facturas: [factura(101, 27_513.58, '2026-01-10')],
    });
    expect(clase(r, 'N').grupos).toBe(1);
    expect(r.grupos).toHaveLength(0);
  });

  it('D4: la factura no tiene pareja en Kepler y la nota no la anula', () => {
    const r = correr({ notas: [nota(1, 1_000, '2026-03-10', [uid(101)])], facturas: [factura(101, 10_000, '2026-03-01')] });
    expect(r.grupos[0]).toMatchObject({ clase: 'D4', falta: null });
  });

  it('D0: el emisor no es acreedor en Kepler', () => {
    const r = correr({ notas: [nota(1, 1_000, '2026-03-10', [uid(101)], { rfc: 'OTR020202CD2' })], facturas: [factura(101, 10_000, '2026-03-01', { rfc: 'OTR020202CD2' })] });
    expect(r.grupos[0]).toMatchObject({ clase: 'D0', acreedores: [], nombre: 'PROVEEDOR SINTETICO' });
  });

  it('D1: la nota no relaciona factura', () => {
    const r = correr({ notas: [nota(1, 1_000, '2026-03-10', null)] });
    expect(r.grupos[0].clase).toBe('D1');
    expect(r.universo).toMatchObject({ notas: 1, con_relacion: 0 });
  });

  it('D2: relaciona un CFDI que no es factura de ingreso', () => {
    const r = correr({ notas: [nota(1, 1_000, '2026-03-10', [uid(101)])], facturas: [factura(101, 1_000, '2026-03-01', { tipo: 'E' })] });
    expect(r.grupos[0].clase).toBe('D2');
  });

  it('B: lo que falta está en Kepler como nota suelta del mismo importe', () => {
    const r = correr({
      notas: [nota(1, 1_000, '2026-04-20', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-04-10')],
      facturasKepler: [kepler('0000001', 10_000, '2026-04-11', { dinero: 10_000 })],
      notasKepler: [notaK('0000077', 1_000, '2026-04-25')],
    });
    expect(r.grupos[0]).toMatchObject({ clase: 'B', nota_kepler: '00:55-0000077', falta: null });
    expect(r.proveedores).toHaveLength(0);
  });

  it('B (negativa): la nota suelta fuera de la ventana de 90 días no cuenta', () => {
    const r = correr({
      notas: [nota(1, 1_000, '2026-04-20', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-04-10')],
      facturasKepler: [kepler('0000001', 10_000, '2026-04-11', { dinero: 10_000 })],
      notasKepler: [notaK('0000077', 1_000, '2026-08-20')],
    });
    expect(r.grupos[0].clase).toBe('C2');
  });

  it('E: Kepler rebajó más que el SAT, y eso se descuenta del faltante del mismo proveedor', () => {
    const r = correr({
      notas: [nota(1, 1_000, '2026-04-20', [uid(101)]), nota(2, 500, '2026-04-21', [uid(102)])],
      facturas: [factura(101, 10_000, '2026-04-10'), factura(102, 20_000, '2026-04-12')],
      facturasKepler: [
        kepler('0000001', 10_000, '2026-04-11', { dinero: 10_000 }), // C2: falta 1,000
        kepler('0000002', 20_000, '2026-04-13', { notas: 900, dinero: 19_100 }), // E: 400 de más
      ],
    });
    expect(clase(r, 'E').grupos).toBe(1);
    expect(r.proveedores[0]).toMatchObject({ falta: 1_000, rebajado_de_mas: 400, neto: 600 });
  });

  it('dos notas sobre la misma factura son UN grupo: el faltante no se duplica', () => {
    const r = correr({
      notas: [nota(1, 300, '2026-05-01', [uid(101)]), nota(2, 700, '2026-05-02', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-04-20')],
      facturasKepler: [kepler('0000001', 10_000, '2026-04-21', { dinero: 10_000 })],
    });
    expect(r.grupos).toHaveLength(1);
    expect(r.grupos[0]).toMatchObject({ clase: 'C2', falta: 1_000, notas_sat: 1_000 });
    expect(r.grupos[0].notas.map((n) => n.uuid)).toEqual([uid(1), uid(2)]);
    expect(clase(r, 'C2')).toMatchObject({ grupos: 1, notas: 2, falta: 1_000 });
  });

  it('⛔ negativa: Kepler +$100 sobre una factura de $200,000 NO casa por importe (la tolerancia es de $1)', () => {
    const r = correr({
      notas: [nota(1, 5_000, '2026-05-01', [uid(101)])],
      facturas: [factura(101, 200_000, '2026-04-20')],
      facturasKepler: [kepler('0000001', 200_100, '2026-04-21', { dinero: 200_100 })],
    });
    expect(r.grupos[0].clase).toBe('D4');
  });

  it('⛔ negativa: la factura de Kepler 100 días después del CFDI no casa', () => {
    const r = correr({
      notas: [nota(1, 1_000, '2026-04-20', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-01-10')],
      facturasKepler: [kepler('0000001', 10_000, '2026-04-20', { dinero: 10_000 })],
    });
    expect(r.grupos[0].clase).toBe('D4');
  });

  it('por folio: la referencia de Kepler termina en el folio del CFDI y el importe está entre 60 % y 105 %', () => {
    const r = correr({
      notas: [nota(1, 1_000, '2026-05-01', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-04-20', { folio: 'A-0003826' })],
      facturasKepler: [kepler('0000001', 9_500, '2026-04-21', { referencia: '50-3826', notas: 500, dinero: 9_000 })],
    });
    // 500 de nota + 500 capturados de menos = la nota del SAT → en Kepler.
    expect(clase(r, 'A3').grupos).toBe(1);
  });

  /**
   * Como CD015: Kepler captura cada factura dividida entre 1.052 y la nota relaciona VARIAS facturas, así que ni el
   * total, ni el neto (sólo aplica con una factura), ni el folio la encuentran: sólo el factor aprendido.
   */
  function conFactor(paresQueEnsenan: number) {
    const facturas: FacturaCfdiCruda[] = [];
    const ks: FacturaKeplerCruda[] = [];
    const notas: NotaSatCruda[] = [];
    // Facturas casadas por folio con razón 1.052; sus notas (de $100) no cuadran con el neto, para que case el folio.
    for (let i = 0; i < paresQueEnsenan; i++) {
      const tot = 10_520 * (i + 1);
      facturas.push(factura(200 + i, tot, '2026-06-01', { folio: String(5000 + i) }));
      ks.push(kepler(String(9000 + i), tot / 1.052, '2026-06-02', { referencia: `30-${5000 + i}`, dinero: tot / 1.052 }));
      notas.push(nota(50 + i, 100, '2026-06-05', [uid(200 + i)]));
    }
    // Una nota sobre dos facturas sin folio que case: Kepler las tiene por CFDI / 1.052.
    facturas.push(factura(300, 21_040, '2026-06-03', { folio: 'X' }), factura(301, 31_560, '2026-06-03', { folio: 'Y' }));
    ks.push(kepler('0009998', 20_000, '2026-06-04', { dinero: 20_000 }), kepler('0009999', 30_000, '2026-06-04', { dinero: 30_000 }));
    notas.push(nota(1, 2_600, '2026-06-10', [uid(300), uid(301)]));
    return correr({ notas, facturas, facturasKepler: ks });
  }

  it('factor: aprende el factor fijo del proveedor y con él encuentra las facturas que nada más encontraba', () => {
    const r = conFactor(5);
    expect(r.factores).toEqual([{ acreedor: 'CP999', factor: 1.052, pares: 5 }]);
    expect(clase(r, 'A2').grupos).toBe(1); // los 2,600 son lo que Kepler capturó de menos en las dos facturas
  });

  it('⛔ negativa: con 4 pares no hay factor, y la nota queda sin pareja en Kepler', () => {
    const r = conFactor(4);
    expect(r.factores).toEqual([]);
    expect(r.grupos.find((g) => g.id === uid(1))?.clase).toBe('D4');
  });

  it('la marca de una persona viaja con su nota', () => {
    const marca: NotaSatRevision = { estado: 'reclamada_al_proveedor', motivo: null, por: 'francisco', el: '2026-12-04T18:00:00.000Z' };
    const r = correr({
      notas: [nota(1, 1_000, '2026-11-20', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-11-10')],
      facturasKepler: [kepler('0000001', 10_000, '2026-11-11')],
      revisiones: new Map([[uid(1), marca]]),
    });
    expect(r.grupos[0].notas[0].revision).toEqual(marca);
    expect(r.proveedores[0]).toMatchObject({ notas: 1, revisadas: 1 });
  });

  it('la marca se sobrepone a una lectura guardada: se ve al instante y se puede quitar', () => {
    const base = correr({
      notas: [nota(1, 1_000, '2026-11-20', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-11-10')],
      facturasKepler: [kepler('0000001', 10_000, '2026-11-11')],
    });
    const marca: NotaSatRevision = { estado: 'capturada_en_kepler', motivo: null, por: 'tesoreria', el: '2026-12-04T19:00:00.000Z' };
    const marcada = aplicarRevisiones(base, new Map([[uid(1), marca]]));
    expect(marcada.grupos[0].notas[0].revision).toEqual(marca);
    expect(marcada.proveedores[0].revisadas).toBe(1);
    expect(base.grupos[0].notas[0].revision).toBeNull(); // no muta la lectura guardada
    const sinMarca = aplicarRevisiones(marcada, new Map());
    expect(sinMarca.grupos[0].notas[0].revision).toBeNull();
    expect(sinMarca.proveedores[0].revisadas).toBe(0);
  });

  it('con un RFC de dos claves, el acreedor que TIENE la factura va primero (nombre, neto y liga)', () => {
    const r = correr({
      rfcs: [{ acreedor: 'CA000', rfc: RFC, nombre: 'OTRA CLAVE DEL MISMO RFC' }, { acreedor: 'CP999', rfc: RFC, nombre: 'PROVEEDOR EN KEPLER' }],
      notas: [nota(1, 1_000, '2026-11-20', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-11-10')],
      facturasKepler: [kepler('0000001', 10_000, '2026-11-11')],
    });
    expect(r.grupos[0]).toMatchObject({ acreedores: ['CP999', 'CA000'], nombre: 'PROVEEDOR EN KEPLER' });
    expect(r.grupos[0].facturas_kepler[0].acreedor).toBe('CP999');
    expect(r.proveedores[0].codigo).toBe('CP999');
  });

  it('D3: la nota relaciona una factura cuyo CFDI no tenemos (no es «no es factura»)', () => {
    const r = correr({ notas: [nota(1, 1_000, '2026-03-10', [uid(101)])], facturas: [] });
    expect(r.grupos[0].clase).toBe('D3');
  });

  it('⛔ una factura del CFDI sin fecha no tumba la lectura: no casa y se declara', () => {
    const r = correr({
      notas: [nota(1, 1_000, '2026-03-10', [uid(101)])],
      facturas: [factura(101, 10_000, '2026-03-01', { fecha: null })],
      facturasKepler: [kepler('0000001', 10_000, '2026-03-02')],
    });
    expect(r.grupos[0]).toMatchObject({ clase: 'D4' });
    expect(r.grupos[0].facturas_cfdi[0].fecha).toBeNull();
  });

  it('una factura del CFDI casa con UNA sola de Kepler aunque haya dos del mismo importe', () => {
    const r = correr({
      notas: [nota(1, 1_000, '2026-04-20', [uid(101)]), nota(2, 1_000, '2026-04-20', [uid(102)])],
      facturas: [factura(101, 10_000, '2026-04-10'), factura(102, 10_000, '2026-04-10')],
      facturasKepler: [kepler('0000001', 10_000, '2026-04-11', { notas: 1_000 })],
    });
    expect(clase(r, 'A1').grupos).toBe(1);
    expect(clase(r, 'D4').grupos).toBe(1);
  });
});

describe('[ECA.10.1] piezas', () => {
  it('tolerancia: $1 o 0.1 %', () => {
    expect(tolerancia(500)).toBe(1);
    expect(tolerancia(152_506.8)).toBeCloseTo(152.5068, 4);
  });

  it('emparejar: la mejor pareja mutua, en rondas', () => {
    const casado = new Map();
    const usado = new Set<number>();
    emparejar([
      { cfdi: 'a', kid: 1, forma: 'total', costo: 1 }, { cfdi: 'a', kid: 2, forma: 'total', costo: 5 },
      { cfdi: 'b', kid: 1, forma: 'total', costo: 2 }, { cfdi: 'b', kid: 2, forma: 'total', costo: 3 },
    ], casado, usado);
    expect(casado.get('a').kid).toBe(1);
    expect(casado.get('b').kid).toBe(2);
  });

  it('emparejar: una cadena de 20 empates en la que cada ronda casa sólo uno se casa COMPLETA (sin tope de rondas)', () => {
    // c_i prefiere k_i; k_i prefiere c_{i+1}: sólo el último par es mutuo en cada ronda.
    const pares = [];
    for (let i = 1; i <= 20; i++) {
      pares.push({ cfdi: `c${String(i).padStart(2, '0')}`, kid: i, forma: 'total' as const, costo: 100 - i });
      if (i > 1) pares.push({ cfdi: `c${String(i).padStart(2, '0')}`, kid: i - 1, forma: 'total' as const, costo: 100 - i + 0.5 });
    }
    const casado = new Map();
    emparejar(pares, casado, new Set<number>());
    expect(casado.size).toBe(20);
  });

  it('aprenderFactores: menos de 5 pares no es un factor; razón 1 no cuenta', () => {
    const p = (r: number, n: number) => Array.from({ length: n }, () => ({ acreedor: 'X', cfdi: 1000 * r, kepler: 1000 }));
    expect(aprenderFactores(p(1.052, 4)).size).toBe(0);
    expect(aprenderFactores(p(1, 9)).size).toBe(0);
    expect(aprenderFactores([...p(1.052, 5), ...p(1.1, 3)]).get('X')).toEqual({ factor: 1.052, pares: 5 });
  });
});

describe('[ECA.10.5] las notas de UN acreedor, para su estado de cuenta', () => {
  // Un RFC con dos claves (CP999 tiene la factura; CA000 no): un C1 casado, un D1 sin relación y un D0 de otro RFC.
  const dosClaves = () => correr({
    rfcs: [{ acreedor: 'CA000', rfc: RFC, nombre: 'OTRA CLAVE DEL MISMO RFC' }, { acreedor: 'CP999', rfc: RFC, nombre: 'PROVEEDOR EN KEPLER' }],
    notas: [
      nota(1, 1_000, '2026-11-20', [uid(101)]),
      nota(2, 700, '2026-11-21', null),
      nota(3, 300, '2026-11-22', [uid(103)], { rfc: 'OTR990101ZZ9', emisor: 'SIN CLAVE EN KEPLER' }),
    ],
    facturas: [factura(101, 10_000, '2026-11-10')],
    facturasKepler: [kepler('0000001', 10_000, '2026-11-11', { sucursal: '05', sub: 7 })],
  });

  it('el grupo casado sale SÓLO en la clave que tiene la factura, con su llave completa (sucursal, tipo, sub, folio)', () => {
    const r = dosClaves();
    const cp = notasDeAcreedor(r, 'CP999', [RFC]);
    const c1 = cp.grupos.find((g) => g.clase === 'C1');
    expect(c1?.facturas_kepler[0]).toMatchObject({ acreedor: 'CP999', sucursal: '05', tipo: 20, sub: 7, folio: '0000001' });
    expect(cp.proveedor).toMatchObject({ codigo: 'CP999', falta: 1_000, en_saldo_abierto: 1_000 });
    const ca = notasDeAcreedor(r, 'CA000', [RFC]);
    expect(ca.grupos.some((g) => g.clase === 'C1')).toBe(false); // ⛔ no se le cobra a la otra clave
    expect(ca.proveedor).toBeNull();
  });

  it('lo que no casó ninguna factura sale en TODAS las claves de su RFC (no se sabe a cuál toca); el RFC sin clave, en ninguna', () => {
    const r = dosClaves();
    for (const k of ['CP999', 'CA000']) {
      expect(notasDeAcreedor(r, k, [RFC]).grupos.filter((g) => g.clase === 'D1').map((g) => g.notas[0].folio)).toEqual(['2']);
    }
    expect(r.grupos.some((g) => g.clase === 'D0')).toBe(true); // control: el D0 existe en la lectura…
    expect([...notasDeAcreedor(r, 'CP999', [RFC]).grupos, ...notasDeAcreedor(r, 'CA000', [RFC]).grupos].some((g) => g.clase === 'D0')).toBe(false); // …y no cae en nadie
  });

  it('una clave sin notas: lista vacía y sin proveedor (no un error); los RFC con que se buscó viajan tal cual', () => {
    const r = notasDeAcreedor(dosClaves(), 'ZZ001', []);
    expect(r).toMatchObject({ acreedor: 'ZZ001', rfcs: [], grupos: [], proveedor: null, desde: '2026-01-01' });
  });
});
