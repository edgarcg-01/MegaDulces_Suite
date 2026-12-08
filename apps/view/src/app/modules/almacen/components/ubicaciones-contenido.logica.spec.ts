import { describe, expect, it } from 'vitest';
import type { ProductLocationsList } from '@megadulces/contracts';
import { TOPE_CONTENIDO, avisoDeTope, codigoDeNivel, leerContenidoDeNivel, pedidoDeNivel, rotuloDeContenido } from './ubicaciones-contenido.logica';

const fila = (id: string) => ({ product_id: id, sku: id.toUpperCase(), nombre: `Prod ${id}`, surtido_fijo: [], asignaciones: 1, lugares: [] });
const lista = (n: number, total: number) =>
  ({ filas: Array.from({ length: n }, (_, i) => fila(`p${i}`)), total }) as Pick<ProductLocationsList, 'filas' | 'total'>;

describe('[UB.VN.7] el pedido va por NIVEL, no por rack', () => {
  it('pide el nivel exacto, sin búsqueda ni filtro de lugar, con el tope del panel', () => {
    expect(pedidoDeNivel('BA051')).toEqual({ q: '', filtro: 'todos', limit: TOPE_CONTENIDO, offset: 0, bin: 'BA051' });
  });

  it('acepta un tope distinto cuando la pantalla lo pide', () => {
    expect(pedidoDeNivel('BA051', 25).limit).toBe(25);
  });

  it('el código de nivel se normaliza, y lo que no es un nivel no se pide', () => {
    expect(codigoDeNivel('ba051')).toBe('BA051');
    expect(codigoDeNivel(' BA051 ')).toBe('BA051');
    expect(codigoDeNivel('BA05')).toBeNull(); // un rack no es un nivel
    expect(codigoDeNivel('')).toBeNull();
    expect(codigoDeNivel(null)).toBeNull();
  });
});

describe('[UB.VN.7] el rótulo dice de qué universo habla', () => {
  it('nombra el nivel, nunca «aquí» a secas', () => {
    expect(rotuloDeContenido('BA051', 28)).toBe('Los 28 de BA051');
    expect(rotuloDeContenido('BA051', 1)).toBe('1 producto en BA051');
    expect(rotuloDeContenido('BA051', 0)).toBe('BA051 no tiene productos');
  });
});

describe('[UB.VN.7] si se topa, se dice con palabras', () => {
  // ⛔ PRUEBA NEGATIVA: el aviso no puede aparecer cuando se muestra todo.
  it('NO avisa cuando la lista trae todo lo que hay', () => {
    expect(avisoDeTope(28, 28)).toBeNull();
    expect(avisoDeTope(0, 0)).toBeNull();
    expect(leerContenidoDeNivel('BA051', lista(28, 28)).tope).toBeNull();
  });

  it('avisa cuando la lista trae menos de lo que hay', () => {
    expect(avisoDeTope(50, 97)).toBe('Se muestran 50 de 97');
    expect(leerContenidoDeNivel('TA011', lista(50, 97)).tope).toBe('Se muestran 50 de 97');
  });

  it('NO inventa un tope si el servidor devolviera un total menor que las filas', () => {
    const c = leerContenidoDeNivel('BA051', lista(4, 0));
    expect(c.total).toBe(4);
    expect(c.tope).toBeNull();
  });
});

describe('[UB.VN.7] leer la respuesta NO filtra en el cliente', () => {
  it('devuelve las filas tal como vinieron: filtrar acá era el defecto', () => {
    const c = leerContenidoDeNivel('BA051', lista(3, 3));
    expect(c.filas).toHaveLength(3);
    expect(c.code).toBe('BA051');
    expect(c.rotulo).toBe('Los 3 de BA051');
  });

  it('un nivel con 28 productos detrás de un rack de 97 ya no se lee vacío', () => {
    // Antes: rack con limit 50 → los 28 podían caer fuera del corte y la lista quedaba en 0.
    const c = leerContenidoDeNivel('BA051', lista(28, 28));
    expect(c.filas).toHaveLength(28);
    expect(c.rotulo).toBe('Los 28 de BA051');
    expect(c.tope).toBeNull();
  });
});
