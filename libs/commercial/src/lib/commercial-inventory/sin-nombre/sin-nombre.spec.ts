import { evaluarCompuerta, type EntradaCompuerta } from '../compuerta/compuerta';
import { BLOQUEO_SIN_NOMBRE_NO_MEDIDO, bloqueoSinNombre, mensajeNombrePuesto, unidadEnPalabras } from './sin-nombre';

/** `[ICR.Z1.17]` Lo puro: el bloqueo de la compuerta y los textos. */
const nm = { medido: false as const, motivo: 'prueba' };
const entrada = (sin_nombre?: EntradaCompuerta['sin_nombre']): EntradaCompuerta => ({
  lectura: { ok: true, leida_en: new Date().toISOString() } as EntradaCompuerta['lectura'],
  folio: { id: 'f', folio: 'INV-1', tipo: 'full', status: 'counting' } as EntradaCompuerta['folio'],
  mapa: nm,
  productos: nm,
  recuentos: nm,
  revisiones_de_sobrante: nm,
  fuera_de_recorrido: nm,
  muestra_por_zona: nm,
  ...(sin_nombre ? { sin_nombre } : {}),
});
const conTexto = (e: EntradaCompuerta) => evaluarCompuerta(e).bloqueos.filter((b) => /sin nombre/.test(b));

describe('[ICR.Z1.17] la compuerta no firma con productos sin nombre', () => {
  it('3 pendientes: bloqueo con su número y la instrucción', () => {
    expect(conTexto(entrada({ medido: true, datos: 3 }))).toEqual(['Faltan 3 productos sin nombre: ponles nombre antes de firmar.']);
    expect(evaluarCompuerta(entrada({ medido: true, datos: 3 })).puede_aplicar_cero).toBe(false);
  });
  it('1 pendiente: en singular', () => {
    expect(conTexto(entrada({ medido: true, datos: 1 }))).toEqual([bloqueoSinNombre(1)]);
    expect(bloqueoSinNombre(1)).toBe('Falta 1 producto sin nombre: ponle nombre antes de firmar.');
  });
  it('no medido (sin la migración) NO es cero: también bloquea', () => {
    expect(evaluarCompuerta(entrada({ medido: false, motivo: 'x' })).bloqueos).toContain(BLOQUEO_SIN_NOMBRE_NO_MEDIDO);
  });
  it('CONTROL: cero pendientes no agrega bloqueo', () => {
    expect(conTexto(entrada({ medido: true, datos: 0 }))).toEqual([]);
  });
});

describe('[ICR.Z1.17] textos', () => {
  it('la confirmación dice cantidad, unidad, producto, anaquel y nivel', () => {
    expect(mensajeNombrePuesto({ cantidad: 12, unit: 'PZA', product_name: 'Kinder Delice', anaquel: 'TC06', nivel: 2 }))
      .toBe('Le pusiste nombre: 12 piezas de Kinder Delice en TC06 · nivel 2.');
    expect(mensajeNombrePuesto({ cantidad: 1, unit: 'CJA', product_name: 'Ferrero 24P', anaquel: 'Sin rack', nivel: null }))
      .toBe('Le pusiste nombre: 1 caja de Ferrero 24P en sin rack.');
  });
  it('una unidad desconocida se dice tal cual, nunca se inventa', () => {
    expect(unidadEnPalabras('DSP', 3)).toBe('DSP');
    expect(unidadEnPalabras(null, 3)).toBe('unidades');
  });
});
