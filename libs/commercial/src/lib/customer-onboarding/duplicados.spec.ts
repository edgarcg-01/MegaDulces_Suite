import type { PosibleDuplicado } from '@megadulces/contracts';
import {
  fuerzaDe, frena, normalizarRfc, ordenarDuplicados, porqueDe, rfcParaComparar, senalesDe,
  telefonoComparable, type FichaCandidata, type FichaEnCaptura,
} from './duplicados';

/**
 * `[ALC.6]` **Anti-duplicados de clientes.** Cada caso de aquí viene de un patrón MEDIDO en el
 * maestro de Kepler el 2026-12-01 (2,614 clientes del concentrador), pero con datos **inventados**:
 * ⛔ el repo es público y un RFC o el nombre de una persona física no se publican. Los RFC de abajo
 * son sintéticos y pasan el dígito verificador; los nombres, de fantasía.
 *
 * Los patrones que se fijan, con su cifra:
 *  - 21 fichas traen el genérico con un `\r` pegado y se comportaban como RFC propio.
 *  - 41 claves traen el genérico mal escrito de otras formas; 11 más, un largo imposible.
 *  - 38 RFC propios se repiten en 79 claves; sólo 21 de ellos comparten también el nombre.
 *  - 120 nombres se repiten en 278 claves **sin ser duplicados**: el más repetido lo usan siete
 *    tienditas distintas, en zonas distintas.
 *  - 365 de 2,614 fichas traen un teléfono de 10 dígitos; donde se repite, suele ser el mismo.
 */

/** Sintéticos, con dígito verificador válido. No corresponden a ningún contribuyente. */
const RFC_FISICA = 'XYZA900101003';
const RFC_FISICA_2 = 'QWER880215107';
const RFC_MORAL = 'WXY900101002';

const ficha = (p: Partial<FichaCandidata> & { clave: string }): FichaCandidata =>
  ({ nombre: '', rfc: null, telefonos: [], codigo_postal: null, sucursales: ['08'], ...p });

const dup = (p: Partial<PosibleDuplicado> & { clave: string }): PosibleDuplicado =>
  ({ nombre: '', rfc: null, sucursales: [], por: 'nombre', senales: [], fuerza: 'baja', porque: '', ...p });

describe('[ALC.6] el RFC sólo identifica cuando de verdad identifica', () => {
  it('⛔ el genérico con un retorno de carro pegado NO es un RFC propio (21 fichas lo traen)', () => {
    // `btrim()` no quita `\r`: por eso la comparación se hace sobre letras y dígitos, nada más.
    expect(normalizarRfc('XAXX010101000\r')).toBe('XAXX010101000');
    expect(rfcParaComparar('XAXX010101000\r')).toEqual({ comparable: false, motivo: 'generico' });
  });

  it('⛔ el genérico mal escrito tampoco: hermanaría a cuatro desconocidos entre sí', () => {
    // Las cuatro formas medidas en el padrón, cada una en cuatro claves distintas.
    for (const malo of ['XAXX01010100', 'XAX010101000', 'XAXX0101010000', 'XAXX01010101000']) {
      expect(rfcParaComparar(malo).comparable, `${malo} no puede ser una identidad`).toBe(false);
    }
  });

  it('el genérico bien escrito se reconoce como lo que es: de todos (1,661 fichas)', () => {
    expect(rfcParaComparar('XAXX010101000')).toEqual({ comparable: false, motivo: 'generico' });
    expect(rfcParaComparar('XEXX010101000')).toEqual({ comparable: false, motivo: 'generico' });
  });

  it('un RFC propio bien formado sí identifica, venga con espacios o guiones', () => {
    expect(rfcParaComparar(` ${RFC_FISICA.toLowerCase()} `)).toEqual({ comparable: true, rfc: RFC_FISICA });
    expect(rfcParaComparar(`${RFC_MORAL.slice(0, 3)}-${RFC_MORAL.slice(3)}`)).toEqual({ comparable: true, rfc: RFC_MORAL });
  });

  it('⛔ uno con el dígito verificador cambiado no identifica a nadie', () => {
    const roto = RFC_FISICA.slice(0, -1) + (RFC_FISICA.slice(-1) === '3' ? '4' : '3');
    expect(rfcParaComparar(roto)).toEqual({ comparable: false, motivo: 'invalido' });
  });

  it('vacío se declara vacío, no inválido (99 fichas del maestro no traen RFC)', () => {
    expect(rfcParaComparar('').motivo).toBe('vacio');
    expect(rfcParaComparar(null).motivo).toBe('vacio');
  });
});

describe('[ALC.6] las señales', () => {
  const captura: FichaEnCaptura = {
    nombre: 'PALETERIA EL SOLECITO', rfc: RFC_FISICA,
    telefonos: ['443 100 2030'], codigo_postal: '58000',
  };

  it('mismo RFC y mismo nombre → alta (21 de los 38 RFC repetidos son así)', () => {
    const s = senalesDe(captura, ficha({ clave: '21092', nombre: 'PALETERIA EL SOLECITO', rfc: RFC_FISICA }));
    expect(s).toContain('rfc');
    expect(s).toContain('nombre');
    expect(fuerzaDe(s)).toBe('alta');
  });

  it('mismo RFC con nombre distinto → media: es la persona física y su negocio (17 de los 38)', () => {
    const s = senalesDe({ ...captura, telefonos: [] }, ficha({ clave: '10045', nombre: 'ESCUELA PRIMARIA LOS PINOS', rfc: RFC_FISICA }));
    expect(s).toEqual(['rfc']);
    expect(fuerzaDe(s)).toBe('media');
    // Pero sigue frenando: quitar un freno que ya existe es decisión de negocio, no de diseño.
    expect(frena([dup({ clave: '10045', senales: s, fuerza: fuerzaDe(s) })])).toBe(true);
  });

  it('el teléfono repetido basta para fuerza alta, aunque el nombre no se parezca', () => {
    const s = senalesDe(captura, ficha({ clave: '20864', nombre: 'MINISUPER LA ESQUINA', telefonos: ['4431002030'] }));
    expect(s).toEqual(['telefono']);
    expect(fuerzaDe(s)).toBe('alta');
  });

  it('un teléfono que no tiene 10 dígitos no es señal (7 fichas los traen cortos)', () => {
    expect(telefonoComparable('35214414')).toBeNull();
    expect(senalesDe({ nombre: 'UNO', telefonos: ['35214414'] }, ficha({ clave: '1', nombre: 'OTRO', telefonos: ['35214414'] }))).toEqual([]);
  });

  it('⛔⛔ NEGATIVA — siete tienditas comparten el nombre más repetido: el nombre solo NO frena', () => {
    const s = senalesDe({ nombre: 'ABARROTES EJEMPLO' }, ficha({ clave: '20877', nombre: 'ABARROTES EJEMPLO' }));
    expect(s).toEqual(['nombre']);
    expect(fuerzaDe(s)).toBe('baja');
    expect(frena([dup({ clave: '20877', senales: s, fuerza: 'baja' })])).toBe(false);
    // Y se le dice a la persona por qué no significa nada por sí solo.
    expect(porqueDe(s, 7)).toContain('7 clientes distintos');
  });

  it('el mismo nombre con el mismo CP sí sube a media: ya no es un homónimo cualquiera', () => {
    const s = senalesDe({ nombre: 'ABARROTES EJEMPLO', codigo_postal: '59300' },
      ficha({ clave: '20877', nombre: 'ABARROTES EJEMPLO', codigo_postal: '59300' }));
    expect(s).toEqual(['nombre', 'codigo_postal']);
    expect(fuerzaDe(s)).toBe('media');
  });

  it('⛔ NEGATIVA: dos clientes sin nada en común no producen señal', () => {
    expect(senalesDe({ nombre: 'DULCERIA DEL NORTE', rfc: RFC_FISICA, codigo_postal: '59300' },
      ficha({ clave: '30053', nombre: 'FERRETERIA DEL SUR', rfc: RFC_FISICA_2, codigo_postal: '60000' }))).toEqual([]);
  });

  it('⛔ NEGATIVA: dos fichas con el genérico NO se hermanan por eso (serían 1,661)', () => {
    expect(senalesDe({ nombre: 'TIENDA UNO', rfc: 'XAXX010101000' },
      ficha({ clave: '20350', nombre: 'MERCERIA DOS', rfc: 'XAXX010101000\r' }))).toEqual([]);
  });

  it('⛔ NEGATIVA: un CP igual, solo, tampoco: media colonia comparte CP', () => {
    expect(senalesDe({ nombre: 'TIENDA UNO', codigo_postal: '58000' },
      ficha({ clave: '20350', nombre: 'MERCERIA DOS', codigo_postal: '58000' }))).toEqual([]);
  });
});

describe('[ALC.6] lo que ve la persona', () => {
  it('primero lo más probable, y entre iguales por clave', () => {
    const orden = ordenarDuplicados([
      dup({ clave: '30053', fuerza: 'baja' }),
      dup({ clave: '21092', fuerza: 'alta' }),
      dup({ clave: '10045', fuerza: 'media' }),
      dup({ clave: '10044', fuerza: 'alta' }),
    ]).map((d) => d.clave);
    expect(orden).toEqual(['10044', '21092', '10045', '30053']);
  });

  it('el porqué se escribe en llano y acumula las señales', () => {
    expect(porqueDe(['rfc', 'nombre'], 1)).toBe('mismo RFC · nombre muy parecido');
    expect(porqueDe(['telefono'], 1)).toBe('mismo teléfono');
    expect(porqueDe(['nombre', 'codigo_postal'], 1)).toBe('nombre muy parecido · mismo código postal');
  });

  it('el aviso de homónimos sólo sale cuando el nombre es lo ÚNICO que coincide', () => {
    expect(porqueDe(['rfc', 'nombre'], 7)).not.toContain('distintos');
    expect(porqueDe(['nombre'], 2)).not.toContain('distintos');
  });

  it('sin ningún duplicado no se frena nada', () => {
    expect(frena([])).toBe(false);
  });
});
