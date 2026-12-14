import { cargosDelComplemento, type EscritoDelDia } from './comisiones-kepler.query';
import { llaveDelGrupo, marcaDeComisiones } from './comisiones-kepler.escritor';
import { complementoDeComisionesEncendido } from './comisiones-kepler.escritor.service';

// La forma del caso medido en prod (la 06 del 1-dic): la Suite escribió el gasto con UNA comisión y su IVA; otras
// dos comisiones con su IVA se ubicaron en ese día después, cuando la tienda capturó sus depósitos.
type C = { id: string; kepler_pago: string | null; kepler_gasto: string | null; kepler_gasto_propio: boolean | null };
const c = (id: string, o: Partial<C> = {}): C => ({ id, kepler_pago: null, kepler_gasto: null, kepler_gasto_propio: null, ...o });
const escritos: C[] = [
  c('com1', { kepler_pago: 'pago 0000901', kepler_gasto: 'gasto 0000395', kepler_gasto_propio: true }),
  c('iva1', { kepler_pago: 'pago 0000902' }),
];
const nuevos: C[] = [c('com2'), c('iva2'), c('com3'), c('iva3')];
const ESCRITO: EscritoDelDia = { estado: 'escrito', gasto_folio: '0000395', cargos: new Set(['com1', 'iva1']) };
const DE_LA_SUITE = new Set(['com1', 'iva1']);
const PROPIA = [{ etiqueta: 'gasto 0000395 ($881.55)', propia: true }];

describe('[CB.135] el complemento de un día que la Suite ya escribió', () => {
  it('⭐ lo que quedó fuera del gasto de la Suite es el complemento', () => {
    expect(cargosDelComplemento([...escritos, ...nuevos], ESCRITO, PROPIA, DE_LA_SUITE)).toEqual(['com2', 'iva2', 'com3', 'iva3']);
  });
  it('CONTROL: si no falta nada, no hay complemento', () => {
    expect(cargosDelComplemento(escritos, ESCRITO, PROPIA, DE_LA_SUITE)).toBeNull();
  });
  it('⛔ sin el gasto escrito completo en la bitácora, no se complementa', () => {
    expect(cargosDelComplemento([...escritos, ...nuevos], null, PROPIA, DE_LA_SUITE)).toBeNull();
    expect(cargosDelComplemento([...escritos, ...nuevos], { ...ESCRITO, estado: 'reintento' }, PROPIA, DE_LA_SUITE)).toBeNull();
    expect(cargosDelComplemento([...escritos, ...nuevos], { ...ESCRITO, gasto_folio: null }, PROPIA, DE_LA_SUITE)).toBeNull();
  });
  it('⛔ un documento de Finanzas de esa fecha lo frena', () => {
    const ajena = [...PROPIA, { etiqueta: 'solicitud 0000500 ($10.00)', propia: false }];
    expect(cargosDelComplemento([...escritos, ...nuevos], ESCRITO, ajena, DE_LA_SUITE)).toBeNull();
  });
  it('⛔ una comisión en un gasto ajeno o de dueño desconocido lo frena', () => {
    const ajeno = [...escritos, c('com2', { kepler_gasto: 'gasto 0000777', kepler_gasto_propio: false }), c('iva2')];
    expect(cargosDelComplemento(ajeno, ESCRITO, PROPIA, DE_LA_SUITE)).toBeNull();
    const sinDueno = [...escritos, c('com2', { kepler_gasto: 'gasto 0000777', kepler_gasto_propio: null }), c('iva2')];
    expect(cargosDelComplemento(sinDueno, ESCRITO, PROPIA, DE_LA_SUITE)).toBeNull();
  });
  it('⛔ un pago que no escribió la Suite lo frena', () => {
    const conPagoAjeno = [...escritos, c('com2', { kepler_pago: 'pago 0000999' }), c('iva2')];
    expect(cargosDelComplemento(conPagoAjeno, ESCRITO, PROPIA, DE_LA_SUITE)).toBeNull();
  });
  it('⛔ si un cargo que la Suite pagó ya no es de este día, no se adivina', () => {
    expect(cargosDelComplemento([escritos[0], ...nuevos], ESCRITO, PROPIA, DE_LA_SUITE)).toBeNull();
  });
  it('el complemento a medias (su gasto escrito, faltan pagos) sigue saliendo, para que el escritor lo retome', () => {
    const aMedias = [...escritos, c('com2', { kepler_gasto: 'gasto 0000410', kepler_gasto_propio: true, kepler_pago: 'pago 0000950' }), c('iva2', { kepler_pago: 'pago 0000951' }), c('com3', { kepler_gasto: 'gasto 0000410', kepler_gasto_propio: true }), c('iva3')];
    expect(cargosDelComplemento(aMedias, ESCRITO, PROPIA, new Set([...DE_LA_SUITE, 'com2', 'iva2']))).toEqual(['com2', 'iva2', 'com3', 'iva3']);
  });
});

describe('[CB.135] el complemento lleva su propia llave y su propia marca', () => {
  it('⛔ no comparte la marca del grupo del depósito (si no, el escritor daría por suya la solicitud ya escrita)', () => {
    expect(llaveDelGrupo('06', '2026-12-01', 'GB004', 'complemento')).toBe('06|2026-12-01|GB004|complemento');
    expect(marcaDeComisiones('06', '2026-12-01', 'GB004', 'complemento')).not.toBe(marcaDeComisiones('06', '2026-12-01', 'GB004', 'deposito'));
  });
  it('CONTROL: las llaves de siempre no cambian (sus solicitudes ya escritas llevan esa marca)', () => {
    expect(llaveDelGrupo('06', '2026-12-01', 'GB004', 'deposito')).toBe('06|2026-12-01|GB004');
    expect(llaveDelGrupo('06', '2026-12-01', 'GB004', 'terminal')).toBe('06|2026-12-01|GB004|terminal');
  });
  it('⛔ nace apagado y tiene su propio interruptor', () => {
    expect(complementoDeComisionesEncendido({})).toBe(false);
    expect(complementoDeComisionesEncendido({ KEPLER_COMISIONES_TERMINAL: 'encendida' })).toBe(false);
    expect(complementoDeComisionesEncendido({ KEPLER_COMISIONES_COMPLEMENTO: 'encendida' })).toBe(true);
  });
});
