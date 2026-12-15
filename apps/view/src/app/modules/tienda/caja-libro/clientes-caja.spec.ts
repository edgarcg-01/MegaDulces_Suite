/**
 * `[PDV.CLI]` La búsqueda de clientes de la caja y la revisión por sucursal. Los clientes son inventados; lo esperado está
 * escrito a mano.
 */
import { buscarClientes, clienteDelTicket, MAX_RESULTADOS_CLIENTE, revisarClienteEnSucursal, type ClienteCaja } from './clientes-caja';

const c = (o: Partial<ClienteCaja>): ClienteCaja => ({
  clave: '10001', nombre: 'ABARROTES LA PIÑA SA DE CV', nombre_comercial: 'La Piña', rfc: 'ALP010101AA1',
  sucursales: ['01', '04'], otra_persona: [], ...o,
});
const LISTA = [
  c({}),
  c({ clave: '10002', nombre: 'DULCERÍA MORELIA', nombre_comercial: null, rfc: 'DUM020202BB2' }),
  c({ clave: '20003', nombre: 'JUAN PÉREZ LÓPEZ', nombre_comercial: 'Tienda Juanito', rfc: 'PELJ800101CC3' }),
];

describe('clientes de la caja', () => {
  it('busca sin acentos, en cualquier orden y en nombre, nombre comercial, RFC o clave', () => {
    const claves = (q: string) => buscarClientes(LISTA, q).hits.map((x) => x.clave);
    expect(claves('pina')).toEqual(['10001']);
    expect(claves('morelia dulceria')).toEqual(['10002']);
    expect(claves('juanito')).toEqual(['20003']);
    expect(claves('pelj800101')).toEqual(['20003']);
    expect(claves('1000')).toEqual(['10001', '10002']);
  });

  it('NEGATIVA: vacío no lista a nadie, y lo que no existe no aparece', () => {
    expect(buscarClientes(LISTA, '   ')).toEqual({ hits: [], total: 0 });
    expect(buscarClientes(LISTA, 'pina morelia').hits).toEqual([]);
  });

  it('muestra los primeros 8 y dice cuántos son', () => {
    const muchos = Array.from({ length: 12 }, (_, i) => c({ clave: String(30000 + i), nombre: 'CLIENTE ' + i }));
    const r = buscarClientes(muchos, 'cliente');
    expect([r.hits.length, r.total]).toEqual([MAX_RESULTADOS_CLIENTE, 12]);
  });

  it('en una sucursal donde su ficha existe con el mismo RFC, pasa sin aviso', () => {
    expect(revisarClienteEnSucursal(c({}), '04')).toBeNull();
  });

  it('donde su ficha no está, avisa pero deja ponerlo', () => {
    expect(revisarClienteEnSucursal(c({}), '07')?.tipo).toBe('avisa');
  });

  it('NEGATIVA: donde su clave es de otra persona, frena', () => {
    const r = revisarClienteEnSucursal(c({ sucursales: ['01'], otra_persona: ['04'] }), '04');
    expect(r?.tipo).toBe('frena');
    expect(r?.texto).toContain('10001');
  });

  it('el ticket guarda sólo clave, nombre y RFC', () => {
    expect(clienteDelTicket(c({}))).toEqual({ clave: '10001', nombre: 'ABARROTES LA PIÑA SA DE CV', rfc: 'ALP010101AA1' });
  });
});
