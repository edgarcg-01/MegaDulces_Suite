/**
 * `[CSU.GL.6.1]` Partir un mensaje grande en tramas como la pantalla de Kepler. Lo esperado sale de dos capturas, no de este
 * código: el `DocNew` de la global `04/0000316` (2026-12-20) salió en tramas de 1,999,986 y 1,676,438 bytes, y el de la
 * `04/0000320` (2026-12-28), en 1,999,988 y 1,153,236; en las dos, la cadena que seguía medía 14 bytes. Las solicitudes reales
 * llevan importes y no entran al repo: que la Suite corta en esos mismos bytes se comprobó sobre ellas, fuera del repo; aquí,
 * mensajes inventados con la misma frontera.
 */
import { createServer } from 'node:net';
import { abrirSesionKepler, MensajeSinEnviar } from './conexion';
import {
  cortesDelMensaje,
  desenmarcar,
  enmarcar,
  enmarcarComoLaPantalla,
  escribirComandos,
  escribirMensaje,
  TRAMA_MAXIMA,
  type KComando,
  type KHijo,
} from './mensaje';

const att = (nombre: string, valor: string): KHijo => ({ tipo: 'att', nombre, valor });
const xsp = (hijos: KHijo[]): KComando[] => [{ codigo: 8888, nodo: { nombre: 'xsp', valor: '', hijos } }];

/**
 * Un turno cuyo relleno de `n` caracteres termina en el byte `60 + 2n`, justo al cerrar la etiqueta `att` que sigue: la cadena
 * siguiente es `PESOS`, de 14 bytes, como en las dos capturas. La cola lo lleva más allá de una trama.
 */
const conFrontera = (n: number, cola = 600_000): Uint8Array =>
  escribirComandos(xsp([att('relleno', 'x'.repeat(n)), att('PESOS', 'M.N.'), att('cola', 'y'.repeat(cola))]));

/** Lo que mide cada trama ya descomprimida, leyendo sus encabezados. */
function largos(t: Uint8Array): number[] {
  const b = Buffer.from(t);
  const out: number[] = [];
  for (let p = 0; p < b.length; p += 8 + b.readUInt32LE(p)) out.push(b.readUInt32LE(p + 4));
  return out;
}

describe('[CSU.GL.6.1] tramas como la pantalla', () => {
  it.each([
    ['la 0000316', 999_963, 1_999_986],
    ['la 0000320', 999_964, 1_999_988],
  ])('corta donde cortó la pantalla en %s: al terminar la cadena que deja fuera a la de 14 bytes', (_n, n, corte) => {
    const m = conFrontera(n);
    expect(cortesDelMensaje(m, 'comandos')).toContain(corte);
    const t = enmarcarComoLaPantalla(m, 'comandos');
    expect(largos(t)).toEqual([corte, m.length - corte]);
    expect(Buffer.from(desenmarcar(t)!.mensaje).equals(Buffer.from(m))).toBe(true);
  });

  it('llena la trama hasta donde la cadena siguiente ya no cabe, y no más', () => {
    // Termina en 1,999,976: con los 14 de PESOS llega a 1,999,990, que sí cabe; lo siguiente (valor de 4 + 2·4) ya no.
    const m = conFrontera(999_958);
    expect(largos(enmarcarComoLaPantalla(m, 'comandos'))[0]).toBe(1_999_990);
  });

  it('lo que cabe en una trama sale igual que hoy, byte por byte, en las dos formas', () => {
    // 48 + 2·999,971 = TRAMA_MAXIMA justo.
    const justo = escribirComandos(xsp([att('k', 'x'.repeat(999_971))]));
    expect(justo.length).toBe(TRAMA_MAXIMA);
    expect(Buffer.from(enmarcarComoLaPantalla(justo, 'comandos')).equals(Buffer.from(enmarcar(justo)))).toBe(true);
    const chico = escribirMensaje({ servicio: 'Servicio80', marcas: [0, 0], cabecera: [att('usr', 'U'), att('page', 'x.kpl')], comandos: xsp([att('a', 'b')]) });
    expect(Buffer.from(enmarcarComoLaPantalla(chico, 'mensaje')).equals(Buffer.from(enmarcar(chico)))).toBe(true);
  });

  it('dos bytes de más ya van en dos tramas, cortadas antes del end', () => {
    const m = escribirComandos(xsp([att('k', 'x'.repeat(999_972))]));
    expect(largos(enmarcarComoLaPantalla(m, 'comandos'))).toEqual([TRAMA_MAXIMA - 8, 10]);
  });

  it('un mensaje entero (con servicio y cabecera) se recorre con su gramática y vuelve igual', () => {
    const m = escribirMensaje({ servicio: 'Servicio80', marcas: [0, 0], cabecera: [att('usr', 'U'), att('psw', 'P')], comandos: xsp([att('a', 'z'.repeat(700_000)), att('b', 'w'.repeat(700_000)), att('c', 'v'.repeat(700_000))]) });
    const t = enmarcarComoLaPantalla(m, 'mensaje');
    const l = largos(t);
    expect(l.length).toBe(3);
    const cortes = new Set(cortesDelMensaje(m, 'mensaje'));
    let p = 0;
    for (const x of l) {
      expect(x).toBeLessThanOrEqual(TRAMA_MAXIMA);
      p += x;
      expect(cortes.has(p)).toBe(true);
    }
    expect(Buffer.from(desenmarcar(t)!.mensaje).equals(Buffer.from(m))).toBe(true);
  });

  it('una sola cadena más grande que una trama se niega: no se sabe partir', () => {
    expect(() => enmarcarComoLaPantalla(escribirComandos(xsp([att('k', 'x'.repeat(1_000_000))])), 'comandos')).toThrow(/no cabe en una trama/);
  });

  it('bytes grandes que no siguen la gramática se niegan, en vez de cortarse a ciegas', () => {
    expect(() => enmarcarComoLaPantalla(new Uint8Array(TRAMA_MAXIMA + 100).fill(7), 'comandos')).toThrow(/mensaje Kepler/);
  });

  it('en la sesión, lo que no se sabe partir no sale: ni conecta, y lo dice con su tipo', async () => {
    let conexiones = 0;
    const srv = createServer(() => conexiones++);
    await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', () => ok()));
    const puerto = (srv.address() as { port: number }).port;
    try {
      const ses = abrirSesionKepler({ host: '127.0.0.1', puerto, usuario: 'U', contrasena: 'P', rol: 'R' }, 'x.kpl');
      const r = ses.pedir(xsp([att('k', 'x'.repeat(1_000_000))]));
      await expect(r).rejects.toBeInstanceOf(MensajeSinEnviar);
      await expect(r).rejects.toThrow(/no se mandó nada/);
      await new Promise((ok) => setTimeout(ok, 50));
      expect(conexiones).toBe(0);
      ses.cerrar();
    } finally {
      srv.close();
    }
  });
});
