import { describe, expect, it } from 'vitest';
import { type Carreta, alFrente, apartar, aTexto, delCodigo, deTexto, enLaCarreta, llaveDeCarreta, porEnviar, quitar, sinGuardarEnElEquipo } from './carreta-de-recepcion';
import type { ProductoEnCurso } from './recibir-oc';

const prod = (llave: string, x: Partial<ProductoEnCurso> = {}): ProductoEnCurso =>
  ({ llave, sku: llave.toUpperCase(), nombre: llave, codigo: `750-${llave}`, caja: { unidad: 'CJA', uxc: 40 }, cajas: [{ mes: '2027-08' }], kilos: '', sueltas: null, totalTecleado: null, ...x }) as ProductoEnCurso;
const c: Carreta = { productos: [prod('a'), prod('b')], activo: 'a' };

describe('[PQ.112.23] Lo guardado sin señal se aparta', () => {
  it('⭐ se queda tal cual para enviarse, y al frente no queda ninguno', () => {
    const r = apartar(c, 'a');
    expect(r.activo).toBeNull();
    expect(porEnviar(r).map((p) => p.llave)).toEqual(['a']);
    expect(r.productos[0].cajas).toEqual(c.productos[0].cajas);
  });

  it('⛔ otra caja del mismo producto es otro envío: ni el código ni la clave lo vuelven a abrir', () => {
    const r = apartar(c, 'a');
    expect(delCodigo(r, '750-a')).toBeNull();
    expect(enLaCarreta(r, 'A')).toBeNull();
    expect(delCodigo(r, '750-b')?.llave).toBe('b');
    expect(quitar(alFrente(r, 'b'), 'b').activo).toBeNull();
  });

  it('⭐ sobrevive a cerrar la app, sin ponerse al frente, y la lista dice cuántos salen solos', () => {
    const vuelto = deTexto(aTexto(apartar({ productos: [prod('a')], activo: 'a' }, 'a')));
    expect(vuelto.activo).toBeNull();
    expect(porEnviar(vuelto)).toHaveLength(1);
    const k = llaveDeCarreta('ana', '01', '0000700');
    const equipo = { length: 1, key: () => k, getItem: () => aTexto(apartar(c, 'a'), Date.now()) };
    expect(sinGuardarEnElEquipo(equipo, 'ana', '01').get('0000700')).toMatchObject({ productos: 2, listos: 1 });
    expect(sinGuardarEnElEquipo(equipo, 'ana', '08').size).toBe(0);
  });
});
