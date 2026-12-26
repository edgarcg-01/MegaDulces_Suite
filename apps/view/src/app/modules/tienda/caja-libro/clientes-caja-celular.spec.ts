import { createHash } from 'node:crypto';
import { buscarClientesCaja, type ClienteCaja } from './clientes-caja';

/**
 * F5 por celular — la caja encuentra al cliente por la huella de su celular. La huella esperada se calcula aquí con node
 * (SHA-256 de «celular-v1:» + 10 dígitos), no con el código de la caja. Datos sintéticos.
 */
const h = (c: string) => createHash('sha256').update(`celular-v1:${c}`, 'utf8').digest('hex');
const LISTA: ClienteCaja[] = [
  { id: 'a1', clave: '10001', nombre: 'ABARROTES UNO', nombre_comercial: null, rfc: 'AAA010101AA1' },
  { id: 'a2', clave: null, nombre: 'DULCERIA DOS', nombre_comercial: null, rfc: 'BBB020202BB2' },
  { id: 'a3', clave: '3531234567', nombre: 'CLAVE RARA', nombre_comercial: null, rfc: 'CCC030303CC3' },
];
const CELS = [{ huella: h('3531234567'), id: 'a1' }, { huella: h('3531234567'), id: 'a2' }, { huella: h('3510000000'), id: 'fuera' }];

describe('F5 por celular en la caja', () => {
  it('10 dígitos, como los dicte el cliente, buscan por celular: dos clientes con el mismo celular salen los dos', () => {
    for (const q of ['3531234567', '353 123 4567', '353-123-4567', '+52 353 123 4567', '+52 1 353 123 4567']) {
      const r = buscarClientesCaja(LISTA, CELS, q);
      expect(r.porCelular).toBe(true);
      expect(r.hits.map((c) => c.id)).toEqual(['a1', 'a2']);
    }
  });

  it('un celular que es de un cliente que no está en la lista, o de nadie, no inventa cliente', () => {
    expect(buscarClientesCaja(LISTA, CELS, '3510000000')).toEqual({ hits: [], total: 0, porCelular: true });
    expect(buscarClientesCaja(LISTA, CELS, '3539999999').hits).toEqual([]);
    expect(buscarClientesCaja(LISTA, [], '3531234567')).toEqual({ hits: [], total: 0, porCelular: true });
  });

  it('lo que no es un celular sigue buscando por nombre, RFC o clave', () => {
    expect(buscarClientesCaja(LISTA, CELS, 'dulceria')).toMatchObject({ porCelular: false, total: 1 });
    expect(buscarClientesCaja(LISTA, CELS, '10001').hits.map((c) => c.id)).toEqual(['a1']);   // 5 dígitos: una clave
    expect(buscarClientesCaja(LISTA, CELS, 'abarrotes 353').porCelular).toBe(false);          // letras: no es celular
  });
});
