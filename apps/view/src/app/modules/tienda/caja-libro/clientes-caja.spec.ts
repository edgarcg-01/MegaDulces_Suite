/**
 * `[PDV.CLI]` La búsqueda de clientes de la caja. Los clientes son inventados; lo esperado está escrito a mano.
 * `[PDV.AUT]` AUT.4 (D2 de Edgar, 2026-12-16): la revisión por el Kepler de cada sucursal salió de la caja.
 */
import { buscarClientes, clienteDelTicket, identidadDeCliente, MAX_RESULTADOS_CLIENTE, type ClienteCaja } from './clientes-caja';
import * as modulo from './clientes-caja';

const c = (o: Partial<ClienteCaja>): ClienteCaja => ({
  id: 'alta-1', clave: '10001', nombre: 'ABARROTES LA PIÑA SA DE CV', nombre_comercial: 'La Piña', rfc: 'ALP010101AA1', ...o,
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

  it('el que espera su clave se encuentra por nombre y RFC, y no truena la búsqueda', () => {
    const lista = [...LISTA, c({ id: 'alta-9', clave: null, nombre: 'ESPERA SU CLAVE', nombre_comercial: null, rfc: 'XAXX010101000' })];
    expect(buscarClientes(lista, 'espera').hits.map((x) => x.id)).toEqual(['alta-9']);
    expect(buscarClientes(lista, 'xaxx').hits.map((x) => x.id)).toEqual(['alta-9']);
  });

  it('NEGATIVA: la caja ya no revisa el Kepler de su sucursal (AUT.4, D2)', () => {
    expect('revisarClienteEnSucursal' in modulo).toBe(false);
  });

  it('el ticket guarda el alta, la clave, el nombre y el RFC; sin clave, null', () => {
    expect(clienteDelTicket(c({}))).toEqual({ id: 'alta-1', clave: '10001', nombre: 'ABARROTES LA PIÑA SA DE CV', rfc: 'ALP010101AA1' });
    expect(clienteDelTicket(c({ id: 'alta-9', clave: null }))).toMatchObject({ id: 'alta-9', clave: null });
  });

  it('una copia del equipo bajada antes de AUT.4 (sin alta) da null, nunca undefined', () => {
    const viejo = { clave: '10001', nombre: 'X', nombre_comercial: null, rfc: 'ALP010101AA1', sucursales: ['04'], otra_persona: [] } as unknown as ClienteCaja;
    expect(clienteDelTicket(viejo)).toEqual({ id: null, clave: '10001', nombre: 'X', rfc: 'ALP010101AA1' });
  });

  it('la fila dice la clave, o «clave pendiente» si aún no la tiene', () => {
    expect(identidadDeCliente(c({}))).toBe('ALP010101AA1 · clave 10001');
    expect(identidadDeCliente(c({ clave: null }))).toBe('ALP010101AA1 · clave pendiente');
  });
});
