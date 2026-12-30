import { llenarConVale } from './cantidad-del-vale';
import { alFrente, aTexto, CARRETA_VACIA, delCodigo, deTexto, poner, quitar, sinFrente } from './carreta-de-recepcion';
import { anotarMes, nuevoEnCurso, type ProductoEnCurso } from './recibir-oc';

/** `[PQ.112.13]` La carreta cuando la cantidad viene puesta: abrir un producto ya no es haberlo recibido. */
const cant = { cajas: 12, sueltas: 0, kilos: null, base: 480 };
const p = (sku: string, llave: string, o: Partial<ProductoEnCurso> = {}, escaneado = false): ProductoEnCurso => ({
  ...llenarConVale(nuevoEnCurso({
    sku, nombre: sku, caja: { unidad: 'CJA', uxc: 40 }, unidad_base: 'PZA', unidad_pedida: 'CJA', fuera_de_oc: false, liga_pendiente: false, codigo: `750${sku}`,
  }, llave), { folio: 'V-9', trae: cant, falta: cant }, escaneado), ...o,
});
const llaves = (c: { productos: ProductoEnCurso[] }) => c.productos.map((x) => x.llave);

describe('la carreta con el vale', () => {
  it('⛔ el que sólo se abrió no se queda escondido detrás del siguiente', () => {
    const c = poner(poner(CARRETA_VACIA, p('A', 'k1')), p('B', 'k2', {}, true));
    expect(llaves(c)).toEqual(['k2']);
    expect(quitar(c, 'k2')).toEqual(CARRETA_VACIA);
  });

  it('el empezado sí se queda, y al guardar el otro vuelve al frente', () => {
    const c = poner(poner(CARRETA_VACIA, anotarMes(p('A', 'k1'), '2027-02')), p('B', 'k2', {}, true));
    expect(llaves(c)).toEqual(['k1', 'k2']);
    expect(quitar(c, 'k2').activo).toBe('k1');
    expect(sinFrente(c)).toEqual({ productos: c.productos, activo: null });
    expect(llaves(alFrente(c, 'k1'))).toEqual(['k1', 'k2']);
  });

  it('⛔ un código que es de dos productos se vuelve a preguntar: no suma solo al que se escogió antes', () => {
    const c = poner(CARRETA_VACIA, p('A', 'k1', { codigo_ambiguo: true }, true));
    expect(delCodigo(c, '750A')).toBeNull();
    expect(delCodigo(poner(CARRETA_VACIA, p('A', 'k1', {}, true)), '750A')?.llave).toBe('k1');
  });

  it('al recargar la página siguen el código de varios y la pregunta sin contestar', () => {
    const c = deTexto(aTexto(poner(CARRETA_VACIA, p('A', 'k1', { codigo_ambiguo: true, revisar: true }, true))));
    expect(c.productos[0]).toMatchObject({ codigo_ambiguo: true, revisar: true });
    expect(delCodigo(c, '750A')).toBeNull();
  });
});
