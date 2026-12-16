import {
  ordenarPorFaltante, propuestaDeKepler, resumenDeContactos, tieneADonde, validarContactoEditado, type ProveedorPorAvisar,
} from './contactos-de-cobranza.contract';

/** Vectores SINTÉTICOS (el repo es público). */
const prov = (codigo: string, nombre: string, contacto: ProveedorPorAvisar['contacto'] = null): ProveedorPorAvisar =>
  ({ codigo, nombre, pagos: 1, contacto, kepler: { correo: null, telefonos: [] } });
const con = (email: string | null, whatsapp: string | null = null) => ({ nombre: null, email, whatsapp });

describe('[PGP.261] validarContactoEditado', () => {
  it('⭐ normaliza lo que llega y deja fuera lo que no llegó (ausente = no se toca)', () => {
    expect(validarContactoEditado({ codigo: 'P1', email: ' Cobranza@Proveedor.COM ' })).toEqual({ datos: { email: 'cobranza@proveedor.com' } });
    expect(validarContactoEditado({ codigo: 'P1', whatsapp: '351 123 4567' })).toEqual({ datos: { whatsapp: '523511234567' } });
  });
  it('vacío o null = se quita, que no es lo mismo que no tocarlo', () => {
    expect(validarContactoEditado({ codigo: 'P1', email: '  ', whatsapp: null })).toEqual({ datos: { email: null, whatsapp: null } });
    expect(validarContactoEditado({ codigo: 'P1' })).toEqual({ datos: {} });
  });
  it('⛔ NEGATIVA: mal escrito dice qué campo y por qué', () => {
    expect(validarContactoEditado({ codigo: 'P1', email: 'no-es-correo' })).toMatchObject({ campo: 'email', error: expect.stringMatching(/forma de correo/) });
    expect(validarContactoEditado({ codigo: 'P1', email: 'a@b.mx', whatsapp: '12345' })).toMatchObject({ campo: 'whatsapp', error: expect.stringMatching(/10 dígitos/) });
  });
});

describe('[PGP.261] propuestaDeKepler', () => {
  it('⭐ el correo que más se repite entre sucursales y los teléfonos sin repetir', () => {
    expect(propuestaDeKepler([
      { correo: 'UNO@P.MX', telefonos: ['351 123 4567', null, ''] },
      { correo: 'dos@p.mx', telefonos: ['(351)123-4567', '3521112233'] },
      { correo: 'dos@p.mx', telefonos: [null] },
    ])).toEqual({ correo: 'dos@p.mx', telefonos: ['523511234567', '523521112233'] });
  });
  it('⛔ NEGATIVA: lo que no se puede usar tal cual no se propone', () => {
    expect(propuestaDeKepler([{ correo: 'S/C', telefonos: ['351 123 4567 EXT 12', '1234567', '3511234567 / 3521112233'] }])).toEqual({ correo: null, telefonos: [] });
    expect(propuestaDeKepler([])).toEqual({ correo: null, telefonos: [] });
  });
});

describe('[PGP.261] a quién le falta', () => {
  it('⛔ un nombre solo no es a dónde mandar', () => {
    expect(tieneADonde({ nombre: 'Ana', email: null, whatsapp: null })).toBe(false);
    expect(tieneADonde(null)).toBe(false);
    expect(tieneADonde(con(null, '523511234567'))).toBe(true);
  });
  it('⭐ primero los que no tienen nada, luego los de sólo WhatsApp, luego los completos; por nombre', () => {
    const xs = [prov('1', 'ZETA', con('z@z.mx')), prov('2', 'BETA'), prov('3', 'ALFA', con(null, '523511234567')), prov('4', 'ÁRBOL')];
    expect(ordenarPorFaltante(xs).map((p) => p.nombre)).toEqual(['ÁRBOL', 'BETA', 'ALFA', 'ZETA']);
    expect(xs[0].nombre).toBe('ZETA'); // no mueve el arreglo que le dieron
  });
  it('el resumen dice la respuesta, con singular y plural', () => {
    expect(resumenDeContactos([prov('1', 'A'), prov('2', 'B', con('b@b.mx')), prov('3', 'C', con(null, '523511234567'))]))
      .toBe('1 de 3 proveedores sin correo ni WhatsApp. 1 tiene sólo WhatsApp.');
    expect(resumenDeContactos([prov('1', 'A')])).toBe('1 de 1 proveedor sin correo ni WhatsApp.');
    expect(resumenDeContactos([prov('1', 'A', con('a@a.mx')), prov('2', 'B', con('b@b.mx'))])).toBe('Los 2 proveedores de este día ya tienen contacto.');
    expect(resumenDeContactos([prov('1', 'A', con('a@a.mx'))])).toBe('El proveedor de este día ya tiene contacto.');
    expect(resumenDeContactos([])).toBe('Ningún proveedor con pago por transferencia este día.');
  });
});
