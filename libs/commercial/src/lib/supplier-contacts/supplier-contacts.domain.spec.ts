import { ContactosError, exigirCodigo, exigirPapel, fusionarContacto, mismoNombre } from './supplier-contacts.domain';

/** `[PQ.3.32]` El dominio de los contactos del proveedor (anexo C §10.27; DC58, DC66, DC68). */
describe('[PQ.3.32] la clave y el papel de la ruta', () => {
  it('la clave sin espacios; vacía o larga, 400', () => {
    expect(exigirCodigo('  C0123 ')).toBe('C0123');
    expect(() => exigirCodigo('')).toThrow(ContactosError);
    expect(() => exigirCodigo('x'.repeat(41))).toThrow('Falta la clave');
  });

  it('sólo los cuatro papeles', () => {
    expect(exigirPapel('gerente')).toBe('gerente');
    expect(() => exigirPapel('ventas')).toThrow('Papel desconocido');
  });
});

describe('[PQ.3.32] el mismo nombre', () => {
  it('aunque cambien mayúsculas, acentos o espacios', () => {
    expect(mismoNombre('José  Pérez', 'jose perez')).toBe(true);
    expect(mismoNombre('Ana López', 'Ana Lopez ')).toBe(true);
  });

  it('otro nombre, o vacío, no es el mismo', () => {
    expect(mismoNombre('Ana López', 'Ana Martínez')).toBe(false);
    expect(mismoNombre('', '')).toBe(false);
    expect(mismoNombre(null, 'Ana')).toBe(false);
  });
});

describe('[PQ.3.32] recordar a alguien de un papel (Visitas, Citas)', () => {
  const ANA = { nombre: 'Ana López', email: 'ana@p.mx', whatsapp: '523312345678' };

  it('sin nadie guardado: lo que se dijo', () => {
    expect(fusionarContacto(null, { nombre: 'Ana López', email: 'ana@p.mx' })).toEqual({ nombre: 'Ana López', email: 'ana@p.mx', whatsapp: null });
  });

  it('la MISMA persona: se completa sin borrar lo demás (Visitas trae el WhatsApp; el correo de la ficha se queda)', () => {
    expect(fusionarContacto({ ...ANA, whatsapp: null }, { nombre: 'ana lopez', whatsapp: '525512345678' }))
      .toEqual({ nombre: 'ana lopez', email: 'ana@p.mx', whatsapp: '525512345678' });
  });

  it('OTRA persona: se reemplaza entera; su correo y su WhatsApp no eran de la nueva', () => {
    expect(fusionarContacto(ANA, { nombre: 'Pedro Ruiz' })).toEqual({ nombre: 'Pedro Ruiz', email: null, whatsapp: null });
  });

  it('la ficha sin nombre (lo dejó el aviso de pago): se completa', () => {
    expect(fusionarContacto({ nombre: null, email: null, whatsapp: '523312345678' }, { nombre: 'Ana López', email: 'ana@p.mx' }))
      .toEqual({ nombre: 'Ana López', email: 'ana@p.mx', whatsapp: '523312345678' });
  });

  it('un campo vacío no borra nada', () => {
    expect(fusionarContacto(ANA, { nombre: 'Ana López', email: '', whatsapp: null })).toBeNull();
  });

  it('nada que decir, o lo mismo que ya está: null (no se reescribe ni se mueve quién y cuándo)', () => {
    expect(fusionarContacto(ANA, {})).toBeNull();
    expect(fusionarContacto(ANA, { nombre: 'Ana López', email: 'ana@p.mx' })).toBeNull();
  });
});
