import type { ContactoProveedor } from '@megadulces/contracts';
import {
  agregarDeLaFicha, avisoGuardado, botonDeLaFicha, disponiblesDeLaFicha, enlaceWhatsApp, faltaEnContacto, formularioDe, keplerEnPalabras,
  OPCIONES_PAPEL, propuestaInicial, quienYCuando, respuestaContactos, whatsappLegible, type RenglonProveedor,
} from './contactos-proveedor';

/** `[PQ.3.32]` Los contactos del proveedor en su ficha: lo que la pantalla pone en palabras y lo que Citas propone. */
const c = (papel: ContactoProveedor['papel'], o: Partial<ContactoProveedor> = {}): ContactoProveedor => ({
  papel, guardado: false, nombre: null, email: null, whatsapp: null, actualizado_por: null, actualizado: null, ...o,
});
const ficha = [
  c('ejecutivo', { guardado: true, nombre: 'Ana López', email: 'ana@prov.mx', whatsapp: '523312345678' }),
  c('cobranza', { guardado: true, nombre: 'Luis Cobranza', whatsapp: '525512345678' }),
  c('mercadotecnia'),
  c('gerente', { guardado: true, actualizado_por: 'Beto', actualizado: '2026-12-04T18:00:00Z' }),
];
const vacio: RenglonProveedor = { id: null, name: '', job_title: '', email: '', contact_role: null };

describe('[PQ.3.32] en palabras', () => {
  it('el WhatsApp como se dicta (sin el 52)', () => {
    expect(whatsappLegible('523312345678')).toBe('33 1234 5678');
    expect(whatsappLegible('3312345678')).toBe('33 1234 5678');
    expect(whatsappLegible(null)).toBe('');
    expect(whatsappLegible('raro')).toBe('raro');
  });

  it('el enlace de WhatsApp saluda por su nombre', () => {
    expect(enlaceWhatsApp({ nombre: 'Ana López', whatsapp: '523312345678' })).toBe('https://wa.me/523312345678?text=Hola%2C%20Ana%20L%C3%B3pez.%20');
  });

  it('quién y cuándo; con la fila vacía, «lo quitó»; sin quién, nada', () => {
    expect(quienYCuando(ficha[3])).toBe('Lo quitó Beto el vie 4 dic.');
    expect(quienYCuando({ ...ficha[0], actualizado_por: 'Ana', actualizado: '2026-12-04T18:00:00Z' })).toBe('Lo corrigió Ana el vie 4 dic.');
    expect(quienYCuando(ficha[0])).toBeNull();
  });

  it('la respuesta dice cuántos papeles y cuántos con correo (de eso depende la invitación)', () => {
    expect(respuestaContactos({ contactos: ficha })).toBe('2 de 4 papeles con contacto; 1 con correo.');
    expect(respuestaContactos({ contactos: [ficha[1], ficha[2]] })).toBe('1 de 2 papeles con contacto; ninguno con correo: la invitación de Citas no le llega a nadie del proveedor.');
    expect(respuestaContactos({ contactos: [ficha[2], ficha[3]] })).toBe('Sin contactos todavía: la invitación de Citas no le llega a nadie del proveedor.');
  });

  it('lo de Kepler: con datos, sin datos y sin poderse leer (nunca «no hay» cuando no se leyó)', () => {
    expect(keplerEnPalabras({ measured: true, correo: 'v@k.mx', telefonos: ['33 1111 2222'], note: '' })).toBe('En Kepler: correo v@k.mx · tel. 33 1111 2222.');
    expect(keplerEnPalabras({ measured: true, correo: null, telefonos: [], note: '' })).toBe('Kepler no trae correo ni teléfono de este proveedor.');
    expect(keplerEnPalabras({ measured: false, correo: null, telefonos: [], note: 'No se pudo leer la ficha del acreedor en Kepler.' }))
      .toBe('No se pudo leer la ficha del acreedor en Kepler.');
  });

  it('el formulario: arranca con lo que hay; el porqué es el de la API; el aviso dice si se quitó', () => {
    expect(formularioDe(ficha[0])).toEqual({ nombre: 'Ana López', email: 'ana@prov.mx', whatsapp: '33 1234 5678' });
    expect(faltaEnContacto({ nombre: 'Ana', email: 'ana@', whatsapp: '' })).toBe('El correo no tiene forma de correo (nombre@dominio.com).');
    expect(faltaEnContacto({ nombre: '', email: '', whatsapp: '' })).toBeNull();
    expect(avisoGuardado('cobranza', { nombre: ' ', email: '', whatsapp: '' })).toBe('Cobranza: contacto quitado.');
    expect(avisoGuardado('gerente', { nombre: 'X' })).toBe('Gerente: guardado.');
  });
});

describe('[PQ.3.32.2] Citas propone desde la ficha', () => {
  it('reunión nueva sin nadie del proveedor: va el ejecutivo con su correo y su papel', () => {
    expect(propuestaInicial(ficha, [vacio])).toEqual([{ id: null, name: 'Ana López', job_title: '', email: 'ana@prov.mx', contact_role: 'ejecutivo' }]);
  });

  it('si ya escribieron a alguien, o la ficha no tiene ejecutivo, no se propone nada', () => {
    expect(propuestaInicial(ficha, [{ ...vacio, name: 'Otro' }])).toBeNull();
    expect(propuestaInicial(ficha.slice(1), [vacio])).toBeNull();
  });

  it('a un clic: los de la ficha con nombre cuyo papel o nombre no están ya; agregar ocupa el renglón vacío', () => {
    expect(disponiblesDeLaFicha(ficha, [vacio]).map((x) => x.papel)).toEqual(['ejecutivo', 'cobranza']);
    expect(disponiblesDeLaFicha(ficha, [{ ...vacio, name: 'ana lópez' }]).map((x) => x.papel)).toEqual(['cobranza']);
    expect(disponiblesDeLaFicha(ficha, [{ ...vacio, name: 'X', contact_role: 'cobranza' }]).map((x) => x.papel)).toEqual(['ejecutivo']);
    expect(agregarDeLaFicha([vacio], ficha[1])).toEqual([{ id: null, name: 'Luis Cobranza', job_title: '', email: '', contact_role: 'cobranza' }]);
    expect(botonDeLaFicha(ficha[1])).toBe('Cobranza: Luis Cobranza (sin correo)');
  });

  it('el papel en el renglón: «Sin papel» primero y los cuatro', () => {
    expect(OPCIONES_PAPEL.map((o) => o.value)).toEqual([null, 'ejecutivo', 'cobranza', 'mercadotecnia', 'gerente']);
  });
});
