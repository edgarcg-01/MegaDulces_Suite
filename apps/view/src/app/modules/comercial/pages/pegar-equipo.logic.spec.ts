/** `[ICR.8E.11]` La lista pegada: quién tiene cuenta, a quién hay que preguntar y quién no la tiene. Nombres inventados. */
import { leerListaPegada, nombreDelRenglon, palabrasDelNombre, resumenDeLaLista, type CuentaParaPegar } from './pegar-equipo.logic';

const cuenta = (id: string, username: string, nombre: string | null): CuentaParaPegar => ({ id, username, nombre, role_name: 'auxiliar_almacen', warehouse_code: '03' });
const CUENTAS = [
  cuenta('1', 'ana_robles', 'Ana Lucía Robles Peña'),
  cuenta('2', 'beto.solis', 'Alberto Solís Ibáñez'),
  cuenta('3', 'maria_luna', 'María Guadalupe Luna Ortiz'),
  cuenta('4', 'maria_luna2', 'María Guadalupe Luna Ortiz'),
  cuenta('5', 'carla_nava', 'Carla Nava'),
  cuenta('6', 'sin_nombre', null),
];
const leer = (t: string) => leerListaPegada(t, CUENTAS);

describe('[ICR.8E.11] leer la lista pegada', () => {
  it('⭐ pegada de Excel con sus columnas: encuentra a cada quien sin importar acentos ni orden', () => {
    const l = leer('EQUIPO\tNOMBRE\tSUC\tASISTENCIA\n1\tROBLES PEÑA ANA LUCIA\t8 ESQ\tLIDER\n1\tALBERTO SOLIS IBAÑEZ\tADMIN\tCAPTURISTA');
    expect(l.renglones.map((r) => [r.estado, r.cuentas[0]?.id])).toEqual([['encontrada', '1'], ['encontrada', '2']]);
    expect(l.sinNombre).toBe(1);
  });

  it('de WhatsApp, con viñetas y números; y también por usuario', () => {
    const l = leer('1. Ana Lucia Robles Peña\n- beto.solis\n• Beto_Solis\n\n3) carla nava');
    expect(l.renglones.map((r) => r.cuentas[0].id)).toEqual(['1', '2', '2', '5']);
    expect(l.renglones.every((r) => r.estado === 'encontrada')).toBe(true);
  });

  it('⛔ dos cuentas con el mismo nombre no se escogen solas', () => {
    const [r] = leer('Ma. Guadalupe Luna Ortiz').renglones;
    expect(r.estado).toBe('por_confirmar');
    expect(r.cuentas.map((c) => c.id)).toEqual(['3', '4']);
  });

  it('⛔ lo parecido se propone, nunca entra solo', () => {
    const [r] = leer('ANA ROBLES').renglones;
    expect(r).toEqual({ texto: 'ANA ROBLES', estado: 'por_confirmar', cuentas: [CUENTAS[0]] });
  });

  it('quien no tiene cuenta se nombra; compartir una sola palabra no es parecerse', () => {
    expect(leer('Luna Castro Vega').renglones).toEqual([{ texto: 'Luna Castro Vega', estado: 'sin_cuenta', cuentas: [] }]);
  });

  it('el título y los encabezados no son personas, y se cuentan', () => {
    const l = leer('INVENTARIO SUCURSAL 27 DE DICIEMBRE 2026\nEQUIPO\tNOMBRE\nLIDER\n');
    expect(l).toEqual({ renglones: [], sinNombre: 3 });
    expect(resumenDeLaLista(l)).toBe('No se leyó ningún nombre. Pega un nombre completo por renglón.');
  });

  it('el resumen dice cuántos y qué falta', () => {
    expect(resumenDeLaLista(leer('Carla Nava'))).toBe('1 nombre: 1 con cuenta');
    expect(resumenDeLaLista(leer('Carla Nava\nAna Robles\nPedro Paz Gil'))).toBe('3 nombres: 1 con cuenta · 1 por confirmar · 1 sin cuenta');
  });

  it('las palabras: abreviados, partículas e iniciales', () => {
    expect(palabrasDelNombre('Ma. de los Ángeles P. Ruiz')).toEqual(['angeles', 'maria', 'ruiz']);
    expect(nombreDelRenglon('7\t8 ESQ', new Set())).toBeNull();
  });
});
