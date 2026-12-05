/**
 * `[ECA.10.5]` Las piezas puras que comparten la pestaña «Notas del SAT» y el estado de cuenta: la llave del documento,
 * qué grupo va bajo qué factura, y la cuenta de lo que falta con la marca viva.
 */
import type { NotaSat, NotaSatFacturaKepler, NotaSatGrupo, NotaSatRevision } from '@megadulces/contracts';
import { gruposSatPorDocumento, llaveDocKepler, resumenNotasSat, todasNoAplica } from './notas-sat.ui';

const marca = (estado: NotaSatRevision['estado']): NotaSatRevision => ({ estado, motivo: estado === 'no_aplica' ? 'la canceló el SAT' : null, por: 'Ana', el: '2026-12-05T16:00:00.000Z' });
const nota = (folio: string, total: number, revision: NotaSatRevision | null = null): NotaSat => ({
  uuid: `00000000-0000-4000-8000-${folio.padStart(12, '0')}`, serie: 'NC', folio, fecha: '2026-11-20', total, en_contpaqi: true, revision,
});
const fk = (folio: string, over: Partial<NotaSatFacturaKepler> = {}): NotaSatFacturaKepler => ({
  acreedor: 'CB005', sucursal: '00', tipo: 20, sub: 1, folio, fecha: '2026-11-11', referencia: null, importe: 10_000, saldo: 10_000,
  notas_aplicadas: 0, pagado_con_dinero: 0, cfdi_uuid: `cfdi-${folio}`, forma: 'total', ...over,
});
const grupo = (id: string, over: Partial<NotaSatGrupo>): NotaSatGrupo => ({
  id, clase: 'C1', rfc: 'AAA010101AAA', emisor: 'X', acreedores: ['CB005'], nombre: 'X', notas: [nota(id, 1_000)], facturas_cfdi: [],
  facturas_kepler: [fk(`F${id}`)], notas_sat: 1_000, notas_kepler: 0, capturado_de_menos: 0, falta: 1_000, en_saldo_abierto: 1_000, nota_kepler: null, ...over,
});

describe('[ECA.10.5] notas del SAT: piezas compartidas', () => {
  it('la llave del documento es la del motor del estado de cuenta: tipo y sub como número, folio sin espacios', () => {
    expect(llaveDocKepler('05', '20', '1', ' 0003499 ')).toBe('05|20|1|0003499');
    expect(llaveDocKepler('05', 20, 1, '0003499')).toBe(llaveDocKepler('05', '20', '01', '0003499'));
    // ⛔ Otro subtipo es otro documento.
    expect(llaveDocKepler('05', 20, 2, '0003499')).not.toBe(llaveDocKepler('05', 20, 1, '0003499'));
  });

  it('bajo cada factura van SÓLO los grupos que Kepler no tiene (C*) y sólo las facturas de esa clave', () => {
    const dosFacturas = grupo('2', { facturas_kepler: [fk('A'), fk('B', { sucursal: '05' })] });
    const otraClave = grupo('3', { facturas_kepler: [fk('C', { acreedor: 'CB999' })] });
    const probable = grupo('4', { clase: 'B', facturas_kepler: [fk('D')], falta: null, en_saldo_abierto: null });
    const m = gruposSatPorDocumento([grupo('1', {}), dosFacturas, otraClave, probable], 'CB005');
    expect([...m.keys()].sort()).toEqual(['00|20|1|A', '00|20|1|F1', '05|20|1|B']);
    expect(m.get('00|20|1|A')).toEqual([dosFacturas]);
    expect(m.get('05|20|1|B')).toEqual([dosFacturas]); // la misma nota, bajo las dos facturas que abarca
    expect(m.has('00|20|1|C')).toBe(false); // ⛔ la factura de otra clave del mismo RFC
    expect(m.has('00|20|1|D')).toBe(false); // ⛔ «probablemente en Kepler» no es una franja
  });

  const abierta = grupo('1', {});
  const pagada = grupo('2', { clase: 'C2', falta: 500, en_saldo_abierto: 0, notas: [nota('2', 500, marca('reclamada_al_proveedor'))] });
  const noAplica = grupo('3', { falta: 300, en_saldo_abierto: 300, notas: [nota('3', 300, marca('no_aplica'))] });
  const mitad = grupo('4', { falta: 200, en_saldo_abierto: 200, notas: [nota('4', 100, marca('no_aplica')), nota('5', 100)] });
  const fuera = grupo('6', { clase: 'D4', falta: null, en_saldo_abierto: null, notas_sat: 9_999 });

  it('lo que falta es la cifra de la pestaña; «no aplica» en TODAS sus notas no se resta ni se cobra', () => {
    const r = resumenNotasSat([abierta, pagada, noAplica, mitad, fuera]);
    expect(r).toEqual({ grupos: 4, notas: 5, marcadas: 3, falta: 2_000, no_aplica: 300, cambiaron: 0, abierto: 1_200, pagado: 500, rebajado: 0, a_restar: 1_700 });
    expect(r.abierto + r.pagado + r.no_aplica + r.cambiaron).toBe(r.falta);
    expect(todasNoAplica(mitad)).toBe(false); // una de dos «no aplica»: el grupo sigue restando
  });

  it('⛔ lo que Kepler movió después de la lectura no se resta (si ya la capturó, se contaría dos veces)', () => {
    const r = resumenNotasSat([abierta, pagada, noAplica, mitad], { cambio: (g) => g.id === '1' });
    expect(r).toMatchObject({ falta: 2_000, cambiaron: 1_000, abierto: 200, pagado: 500, a_restar: 700 });
  });

  it('⛔ lo que Kepler ya rebajó de más en otras facturas se descuenta de lo que se resta (el neto de la pestaña), sin pasar de cero', () => {
    expect(resumenNotasSat([abierta, pagada], { rebajado: 100 })).toMatchObject({ rebajado: 100, a_restar: 1_400 });
    expect(resumenNotasSat([abierta, pagada], { rebajado: 9_000 })).toMatchObject({ rebajado: 1_500, a_restar: 0 });
  });

  it('un abierto mayor que lo que falta no se cuenta de más (el motor ya lo topa; la vista no confía)', () => {
    expect(resumenNotasSat([grupo('1', { falta: 100, en_saldo_abierto: 900 })])).toMatchObject({ abierto: 100, pagado: 0 });
  });
});
