import { CARRETA_VACIA, aTexto, alFrente, deTexto, delCodigo, enLaCarreta, poner, quitar, resumenEnCarreta } from './carreta-de-recepcion';
import { anotarMes, nuevoEnCurso, sumarCaja } from './recibir-oc';

const p = (sku: string, codigo: string, llave: string) => nuevoEnCurso({
  sku, nombre: sku, caja: { unidad: 'CJA', uxc: 12 }, unidad_base: 'PZA', unidad_pedida: 'CJA', fuera_de_oc: false, liga_pendiente: false, codigo,
}, llave);

describe('la carreta de Recibir camión', () => {
  const a = sumarCaja(p('PQ1', '7501', 'k1'));
  const b = sumarCaja(p('PQ2', '7502', 'k2'));

  it('pone al frente lo último que se tocó; quitar deja al frente el último que sigue', () => {
    let c = poner(poner(CARRETA_VACIA, a), b);
    expect(c.activo).toBe('k2');
    c = alFrente(c, 'k1');
    expect(c.activo).toBe('k1');
    c = poner(c, sumarCaja(c.productos[0]));
    expect(c.productos.map((x) => x.cajas.length)).toEqual([2, 1]);
    expect(quitar(c, 'k1')).toEqual({ productos: [c.productos[1]], activo: 'k2' });
  });

  it('encuentra por clave y por código, sin importar mayúsculas ni espacios', () => {
    const c = poner(poner(CARRETA_VACIA, a), b);
    expect(enLaCarreta(c, ' pq2 ')?.llave).toBe('k2');
    expect(delCodigo(c, '7501 ')?.llave).toBe('k1');
    expect(delCodigo(c, '')).toBeNull();
  });

  it('dice cuánto lleva y si le falta la caducidad', () => {
    expect(resumenEnCarreta(a)).toEqual({ cantidad: '1 caja', falta: 'Falta la caducidad' });
    expect(resumenEnCarreta({ ...anotarMes(sumarCaja(a), '2027-08'), sueltas: 3 })).toEqual({ cantidad: '2 cajas y 3 piezas', falta: null });
  });

  it('⭐ ida y vuelta por el equipo: caducidad anotada, la que falta y «no trae» se conservan', () => {
    const x = anotarMes(sumarCaja(sumarCaja(p('PQ3', '7503', 'k3'))), null, 0);
    const c = poner(poner(CARRETA_VACIA, anotarMes(a, '2027-08')), x);
    const vuelta = deTexto(aTexto(c, 1000), 2000);
    expect(vuelta).toEqual(c);
    expect(vuelta.productos[1].cajas.map((y) => y.mes)).toEqual([null, undefined]);
  });

  it('⛔ lo roto, de otra versión o de hace más de 7 días no se carga', () => {
    const c = poner(CARRETA_VACIA, a);
    expect(deTexto('{no es json', 0)).toEqual(CARRETA_VACIA);
    expect(deTexto(JSON.stringify({ v: 2, at: 0, productos: [] }), 0)).toEqual(CARRETA_VACIA);
    expect(deTexto(aTexto(c, 0), 8 * 24 * 3600_000)).toEqual(CARRETA_VACIA);
    expect(deTexto(JSON.stringify({ v: 1, at: 0, activo: 'k1', productos: [{ sku: 1 }, a] }), 0).productos).toEqual([a]);
  });
});
