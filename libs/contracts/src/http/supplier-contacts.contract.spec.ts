import {
  esPapelContacto, ETIQUETA_PAPEL_CONTACTO, PAPELES_CONTACTO, tieneContacto, USO_PAPEL_CONTACTO, validarCampoContacto, validarGuardarContacto,
} from './supplier-contacts.contract';

/** `[PQ.3.32]` Los contactos del proveedor: lo que la pantalla y la API aceptan (el mismo texto en las dos). */
describe('[PQ.3.32] los papeles (DC65)', () => {
  it('cuatro, en el orden de la ficha, cada uno con su rótulo y para qué sirve', () => {
    expect(PAPELES_CONTACTO).toEqual(['ejecutivo', 'cobranza', 'mercadotecnia', 'gerente']);
    for (const p of PAPELES_CONTACTO) {
      expect(ETIQUETA_PAPEL_CONTACTO[p]).toBeTruthy();
      expect(USO_PAPEL_CONTACTO[p]).toBeTruthy();
    }
  });

  it('sólo esos cuatro son papel', () => {
    expect(PAPELES_CONTACTO.every(esPapelContacto)).toBe(true);
    for (const x of ['', 'Ejecutivo', 'ventas', null, undefined, 3]) expect(esPapelContacto(x)).toBe(false);
  });
});

describe('[PQ.3.32] cada campo', () => {
  it('vacío o con espacios es null (no un error)', () => {
    for (const c of ['nombre', 'email', 'whatsapp'] as const) {
      expect(validarCampoContacto(c, '   ')).toEqual({ valor: null });
      expect(validarCampoContacto(c, null)).toEqual({ valor: null });
    }
  });

  it('el nombre: espacios de más fuera; más de 120, rechazado', () => {
    expect(validarCampoContacto('nombre', '  Ana   María  López ')).toEqual({ valor: 'Ana María López' });
    expect(validarCampoContacto('nombre', 'x'.repeat(121))).toHaveProperty('error');
  });

  it('el correo: en minúsculas; sin forma de correo, rechazado con el porqué', () => {
    expect(validarCampoContacto('email', ' Ana@Proveedor.MX ')).toEqual({ valor: 'ana@proveedor.mx' });
    for (const malo of ['ana', 'ana@', 'ana@proveedor', 'ana @proveedor.mx', 'a@b.mx;c@d.mx']) {
      expect(validarCampoContacto('email', malo)).toEqual({ error: 'El correo no tiene forma de correo (nombre@dominio.com).' });
    }
  });

  it('el WhatsApp: lo que la gente teclea se normaliza a 52 + 10; otro país o incompleto, rechazado', () => {
    expect(validarCampoContacto('whatsapp', '33 1234 5678')).toEqual({ valor: '523312345678' });
    expect(validarCampoContacto('whatsapp', '+52 1 33 1234 5678')).toEqual({ valor: '523312345678' });
    for (const malo of ['12345', '+1 555 123 4567']) expect(validarCampoContacto('whatsapp', malo)).toHaveProperty('error');
  });
});

describe('[PQ.3.32] el papel completo desde la ficha', () => {
  it('normaliza los tres', () => {
    expect(validarGuardarContacto({ nombre: ' Ana ', email: 'ANA@P.MX', whatsapp: '3312345678' }))
      .toEqual({ nombre: 'Ana', email: 'ana@p.mx', whatsapp: '523312345678' });
  });

  it('los tres vacíos = quitar el contacto (no es un error)', () => {
    expect(validarGuardarContacto({ nombre: '', email: null })).toEqual({ nombre: null, email: null, whatsapp: null });
    expect(validarGuardarContacto(null)).toEqual({ nombre: null, email: null, whatsapp: null });
  });

  it('lanza el primer porqué', () => {
    expect(() => validarGuardarContacto({ nombre: 'Ana', email: 'ana' })).toThrow('El correo no tiene forma de correo');
  });

  it('una fila con los tres vacíos no tiene contacto', () => {
    expect(tieneContacto({ nombre: null, email: null, whatsapp: null })).toBe(false);
    expect(tieneContacto({ nombre: null, email: null, whatsapp: '523312345678' })).toBe(true);
  });
});
