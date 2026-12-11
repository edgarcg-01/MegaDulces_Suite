import type { FormaKepler, PlantillaKeplerDeRenglon } from '@megadulces/contracts';
import {
  cuerpoDePlantilla, esLaMasUsada, estadoDePlantilla, formaDeLaHistoria, mismaPlantilla, nombreKepler, otrasFormas, partirFormas, plantillaInicial, textoVeces,
} from './contratos-cargo-kepler-vista';

const A: FormaKepler = { acreedor: 'GAR001', sucursal: '00', modo: 'gasto', concepto: '115', cuenta: '602-001', proyecto: '1-20-26-02', departamento: '1-01-10-20', documento: null };
const B: FormaKepler = { ...A, proyecto: '1-20-26-03' };
const ABONO: FormaKepler = { ...A, modo: 'abono', documento: '0010185' };

function renglon(over: Partial<PlantillaKeplerDeRenglon> = {}): PlantillaKeplerDeRenglon {
  return {
    renglon_id: 'r1', descripcion: 'Renta',
    historia: {
      calidad: 'firme', cargos: 5, legibles: 4, sin_documento: 0, ilegibles: [{ motivo: 'el pago es por otro importe', cargos: 1 }],
      formas: [{ forma: A, veces: 3, ultima: '2026-11-05', gasto: { sucursal: '00', folio: '0000611' } }, { forma: B, veces: 1, ultima: '2026-10-05', gasto: { sucursal: '00', folio: '0000510' } }],
      propuesta: A,
    },
    guardada: null,
    ...over,
  };
}

describe('[PGP.216.1] la plantilla de Kepler en el detalle del contrato', () => {
  it('el cuerpo de un gasto lleva las tres claves y no el documento; el de un abono, sólo el documento', () => {
    expect(cuerpoDePlantilla(A)).toEqual({ acreedor: 'GAR001', sucursal: '00', modo: 'gasto', concepto: '115', proyecto: '1-20-26-02', departamento: '1-01-10-20', documento: null });
    expect(cuerpoDePlantilla(ABONO)).toEqual({ acreedor: 'GAR001', sucursal: '00', modo: 'abono', concepto: null, proyecto: null, departamento: null, documento: '0010185' });
  });

  it('misma plantilla: el proyecto distinto la hace otra; el folio del abono se compara sin los ceros', () => {
    expect(mismaPlantilla(cuerpoDePlantilla(A), cuerpoDePlantilla(B))).toBe(false);
    expect(mismaPlantilla(cuerpoDePlantilla(ABONO), { ...cuerpoDePlantilla(ABONO), documento: '10185' })).toBe(true);
    expect(mismaPlantilla(cuerpoDePlantilla(A), null)).toBe(false);
    expect(mismaPlantilla(null, null)).toBe(true);
  });

  it('arranca con la confirmada; sin ella, con la propuesta; ambigua o sin historia, con nada', () => {
    const conf = { ...cuerpoDePlantilla(B), acreedor: 'GAR001', confirmada: { por: 'tesoreria', el: '2026-12-09T10:00:00Z' } };
    expect(plantillaInicial(renglon({ guardada: conf }))?.proyecto).toBe('1-20-26-03');
    expect(plantillaInicial(renglon())?.proyecto).toBe('1-20-26-02');
    expect(plantillaInicial(renglon({ historia: { ...renglon().historia!, calidad: 'ambigua', propuesta: null } }))).toBeNull();
    expect(plantillaInicial(renglon({ historia: null }))).toBeNull();
  });

  it('«N de M» y el último gasto salen de la forma de la historia que es la elegida; las demás se ofrecen', () => {
    const r = renglon();
    expect(formaDeLaHistoria(r, cuerpoDePlantilla(A))?.gasto.folio).toBe('0000611');
    expect(otrasFormas(r, cuerpoDePlantilla(A)).map((f) => f.forma.proyecto)).toEqual(['1-20-26-03']);
    expect(formaDeLaHistoria(r, { ...cuerpoDePlantilla(A), concepto: '999' })).toBeNull();
    expect(textoVeces(3, 4, 5)).toBe('3 de 4 cargos que se dejan leer (5 en el último año)');
    expect(textoVeces(1, 1, 1)).toBe('1 de 1 cargo que se deja leer');
    expect(esLaMasUsada(r, formaDeLaHistoria(r, cuerpoDePlantilla(A)))).toBe(true);
    expect(esLaMasUsada(r, formaDeLaHistoria(r, cuerpoDePlantilla(B)))).toBe(false);
    expect(esLaMasUsada(r, null)).toBe(false);
  });

  it('el estado: falta elegir, por confirmar, confirmada, y cambiada si se toca lo confirmado', () => {
    const conf = { ...cuerpoDePlantilla(A), confirmada: { por: 'tesoreria', el: '2026-12-09T10:00:00Z' } };
    expect(estadoDePlantilla(renglon(), null)).toBe('falta_elegir');
    expect(estadoDePlantilla(renglon(), cuerpoDePlantilla(A))).toBe('por_confirmar');
    expect(estadoDePlantilla(renglon({ guardada: conf }), cuerpoDePlantilla(A))).toBe('confirmada');
    expect(estadoDePlantilla(renglon({ guardada: conf }), cuerpoDePlantilla(B))).toBe('cambiada');
  });

  it('el nombre es el de la sucursal de la clave; sin él, null (no se inventa)', () => {
    const n = { acreedores: { '00|GAR001': 'ARRENDADORA' }, conceptos: {}, proyectos: {}, departamentos: {} };
    expect(nombreKepler(n, 'acreedores', '00', 'GAR001')).toBe('ARRENDADORA');
    expect(nombreKepler(n, 'acreedores', '03', 'GAR001')).toBeNull();
    expect(nombreKepler(n, 'conceptos', '00', '')).toBeNull();
  });

  it('partir las formas: lo común una vez y lo que distingue a cada una; con una sola o nada en común, completas', () => {
    const C: FormaKepler = { ...A, proyecto: '1-20-26-04' };
    const cuerpos = (...fs: FormaKepler[]) => fs.map(cuerpoDePlantilla);
    expect(partirFormas(cuerpos(A, B, C), null)).toEqual({ comunes: ['acreedor', 'modo', 'concepto', 'departamento', 'sucursal'], distinguen: ['proyecto'] });
    // Con la elegida a la vista se compara también contra ella: una sola forma más ya se parte; sin elegida, no hay contra qué.
    expect(partirFormas(cuerpos(B), cuerpoDePlantilla(A))).toEqual({ comunes: ['acreedor', 'modo', 'concepto', 'departamento', 'sucursal'], distinguen: ['proyecto'] });
    expect(partirFormas(cuerpos(B), null)).toBeNull();
    // Un abono contra un gasto: comparten acreedor y sucursal; lo demás distingue (el documento vacío del gasto no es «común»).
    expect(partirFormas(cuerpos(A, ABONO), null)).toEqual({ comunes: ['acreedor', 'sucursal'], distinguen: ['modo', 'documento', 'concepto', 'proyecto', 'departamento'] });
  });

  it('[negativa] la misma clave en otra sucursal es otra cosa: no se dice como común, y sólo la forma de captura en común no parte nada', () => {
    const OTRA: FormaKepler = { ...B, sucursal: '03' };
    expect(partirFormas([A, OTRA].map(cuerpoDePlantilla), null)).toBeNull();
    const OTRA_MISMO_PROYECTO: FormaKepler = { ...A, sucursal: '03' };
    expect(partirFormas([A, OTRA_MISMO_PROYECTO].map(cuerpoDePlantilla), null)).toBeNull();
  });
});
