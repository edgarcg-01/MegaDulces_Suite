/**
 * `[CC.40]` El protocolo del cliente de Kepler. Los valores esperados NO salen de este código:
 * - el vector LZO1X está armado a mano desde la especificación (corrida de 4 literales + coincidencia M2
 *   de 4 bytes a distancia 4 + marcador de fin), y
 * - la gramática es la medida en la captura del 2026-12-10, donde leer y volver a escribir el alta real
 *   (49,772 bytes) dio los mismos bytes. Esa captura no se sube: lleva datos de un cliente.
 */
import { comprimirLzo1x, descomprimirLzo1x } from './lzo1x';
import {
  CODIGO_COMANDO,
  CODIGO_RESET,
  buscar,
  describir,
  desenmarcar,
  enmarcar,
  escribirMensaje,
  leerMensaje,
  type KMensaje,
} from './mensaje';
import { mensajeXsp } from './conexion';

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const texto = (b: Uint8Array): string => new TextDecoder().decode(b);

describe('LZO1X', () => {
  it('descomprime una coincidencia hacia atrás (vector armado a mano)', () => {
    // 21 = 17 + 4 literales «abcd»; 0x6c 0x00 = M2: copia 4 bytes desde 4 atrás; 11 00 00 = fin.
    const z = new Uint8Array([21, 0x61, 0x62, 0x63, 0x64, 0x6c, 0x00, 0x11, 0x00, 0x00]);
    expect(texto(descomprimirLzo1x(z, 8))).toBe('abcdabcd');
  });

  it('rechaza el flujo si sale un largo distinto del que declara la trama', () => {
    const z = new Uint8Array([21, 0x61, 0x62, 0x63, 0x64, 0x6c, 0x00, 0x11, 0x00, 0x00]);
    expect(() => descomprimirLzo1x(z, 9)).toThrow(/declaraba 9/);
  });

  it.each([4, 17, 238, 239, 255 + 18, 255 + 19, 3000, 70_000])('comprime y descomprime %i bytes', (n) => {
    const d = new Uint8Array(n).map((_, i) => (i * 7 + 3) & 0xff);
    const z = comprimirLzo1x(d);
    expect(Buffer.from(descomprimirLzo1x(z, n)).equals(Buffer.from(d))).toBe(true);
  });

  it('no escribe con sólo literales una trama de menos de 4 bytes', () => {
    expect(() => comprimirLzo1x(bytes('ab'))).toThrow(/menos de 4/);
  });
});

const ejemplo: KMensaje = {
  servicio: 'Servicio80',
  marcas: [0, 0],
  cabecera: [
    { tipo: 'att', nombre: 'usr', valor: 'X1' },
    { tipo: 'att', nombre: 'psw', valor: 'secreta' },
    { tipo: 'att', nombre: 'page', valor: 'Pagina.kpl' },
  ],
  comandos: [
    {
      codigo: CODIGO_COMANDO,
      nodo: {
        nombre: 'xsp',
        valor: '',
        hijos: [
          { tipo: 'elm', nodo: { nombre: '', valor: 'libX', hijos: [] } },
          {
            tipo: 'elm',
            nodo: {
              nombre: '',
              valor: '',
              hijos: [
                { tipo: 'elm', nodo: { nombre: 'Operacion', valor: 'ALTA', hijos: [] } },
                { tipo: 'elm', nodo: { nombre: 'k_impData', valor: '', hijos: [{ tipo: 'att', nombre: 'Tasa', valor: '.16' }] } },
              ],
            },
          },
        ],
      },
    },
    { codigo: CODIGO_RESET, nodo: { nombre: 'rst', valor: '', hijos: [] } },
  ],
};

describe('el mensaje', () => {
  it('se escribe con la gramática medida: cadenas [u32 n][UTF-16LE], marcas y códigos', () => {
    const b = escribirMensaje(ejemplo);
    // «Servicio80» = 10 caracteres
    expect(Array.from(b.subarray(0, 6))).toEqual([10, 0, 0, 0, 0x53, 0x00]);
    // tras el nombre (4 + 20 bytes) van las dos marcas en 0 y luego «att»
    expect(Array.from(b.subarray(24, 32))).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(Array.from(b.subarray(32, 36))).toEqual([3, 0, 0, 0]);
  });

  it('leer lo escrito devuelve el mismo árbol, y escribirlo otra vez los mismos bytes', () => {
    const b = escribirMensaje(ejemplo);
    const m = leerMensaje(b);
    expect(m).toEqual(ejemplo);
    expect(Buffer.from(escribirMensaje(m)).equals(Buffer.from(b))).toBe(true);
  });

  it('rechaza una etiqueta que no es att, elm ni end', () => {
    const b = escribirMensaje(ejemplo);
    const roto = Buffer.from(b);
    // la primera etiqueta de la cabecera es «att» (bytes 36..41): se cambia por «xyz»
    roto.write('x\0y\0z\0', 36, 'latin1');
    expect(() => leerMensaje(new Uint8Array(roto))).toThrow(/att, elm o end/);
  });

  it('describir tacha la contraseña', () => {
    const d = describir(ejemplo);
    expect(d).toContain('@psw=***');
    expect(d).not.toContain('secreta');
  });

  it('buscar encuentra un elemento en profundidad', () => {
    expect(buscar(ejemplo.comandos[0].nodo, 'Operacion')?.valor).toBe('ALTA');
    expect(buscar(ejemplo.comandos[0].nodo, 'NoExiste')).toBeUndefined();
  });
});

describe('las tramas', () => {
  it.each([10, 8192, 8193, 8195, 8196, 40_000])('enmarcar y desenmarcar %i bytes devuelve lo mismo', (n) => {
    const d = new Uint8Array(n).map((_, i) => (i * 13) & 0xff);
    const r = desenmarcar(enmarcar(d));
    expect(r).not.toBeNull();
    expect(Buffer.from(r!.mensaje).equals(Buffer.from(d))).toBe(true);
  });

  it('un mensaje grande va en UNA trama, como la pantalla (medido en la 08: DocNew de 46,226 B en una trama)', () => {
    const d = new Uint8Array(46_226).map((_, i) => (i * 7) & 0xff);
    const t = enmarcar(d);
    const comprimido = t[0] | (t[1] << 8) | (t[2] << 16) | (t[3] << 24);
    const original = t[4] | (t[5] << 8) | (t[6] << 16) | (t[7] << 24);
    expect(original).toBe(46_226);
    expect(t.length).toBe(8 + comprimido);
    expect(Buffer.from(desenmarcar(t)!.mensaje).equals(Buffer.from(d))).toBe(true);
  });

  it('desenmarcar junta varias tramas cuando vienen partidas', () => {
    const d = new Uint8Array(20_000).map((_, i) => (i * 13) & 0xff);
    expect(Buffer.from(desenmarcar(enmarcar(d, 8192))!.mensaje).equals(Buffer.from(d))).toBe(true);
  });

  it('una respuesta a medias no se da por completa', () => {
    const t = enmarcar(new Uint8Array(500).fill(7));
    expect(desenmarcar(t.subarray(0, t.length - 1))).toBeNull();
  });
});

describe('el pedido xsp', () => {
  it('lleva la sesión en la cabecera y 19 argumentos posicionales, como en la captura', () => {
    const m = mensajeXsp(
      { host: 'h', usuario: 'U', contrasena: 'P', rol: 'R' },
      'FE4Cobro.kpl',
      'FE4LibPrPagos',
      'GetDatosCliente',
      ['08', 'C1', '2026-12-10', '1'],
    );
    expect(m.cabecera.map((h) => (h.tipo === 'att' ? h.nombre : ''))).toEqual(['usr', 'psw', 'rol', 'lng', 'src', 'page']);
    const xsp = m.comandos[0].nodo;
    expect(xsp.nombre).toBe('xsp');
    expect(xsp.hijos).toHaveLength(19);
    expect(xsp.hijos.slice(0, 7).map((h) => (h.tipo === 'elm' ? h.nodo.valor : ''))).toEqual([
      'FE4LibPrPagos',
      'GetDatosCliente',
      'resLib',
      '08',
      'C1',
      '2026-12-10',
      '1',
    ]);
    expect(m.comandos[1].nodo.nombre).toBe('exec');
    expect(leerMensaje(escribirMensaje(m))).toEqual(m);
  });

  it('se niega a pasar de 19 argumentos', () => {
    const muchos = Array.from({ length: 17 }, (_, i) => String(i));
    expect(() => mensajeXsp({ host: 'h', usuario: 'U', contrasena: 'P', rol: 'R' }, 'p', 'l', 'f', muchos)).toThrow(/máximo es 19/);
  });
});
