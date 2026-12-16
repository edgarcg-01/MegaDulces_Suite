import { clientesDeCaja } from './pos-clientes';

/**
 * `[PDV.AUT]` AUT.4 R2 — La forma de cada cliente de la caja, sin base: lo que salga de la consulta, la respuesta lleva
 * sólo `id`, `clave`, `nombre`, `nombre_comercial` y `rfc`. Lo que la consulta hace con la base lo prueba
 * `pos-clientes.it.spec.ts` contra Postgres real.
 */
describe('[PDV.AUT] AUT.4 R2 — el cliente de la caja no trae nada de Kepler', () => {
  it('no manda «sucursales» ni «otra_persona», aunque la fila traiga columnas de más', async () => {
    const fila = { id: 'a1', clave: '10001', nombre: 'X', nombre_comercial: null, rfc: 'XAXX010101000', status: 'ligada', sucursales: ['04'] };
    const trx = { raw: async () => ({ rows: [fila] }) };
    const [c] = await clientesDeCaja(trx as never, '00000000-0000-0000-0000-00000000d01c');
    expect(Object.keys(c).sort()).toEqual(['clave', 'id', 'nombre', 'nombre_comercial', 'rfc']);
    expect(c).toEqual({ id: 'a1', clave: '10001', nombre: 'X', nombre_comercial: null, rfc: 'XAXX010101000' });
  });
});
