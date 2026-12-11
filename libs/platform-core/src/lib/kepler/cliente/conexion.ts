/**
 * `[CC.40]` **Hablar con el servidor de Kepler como lo hace su propio cliente.** TCP 1801 al servidor de la
 * sucursal, una conexión por pedido (medido el 2026-12-10: las 31 conversaciones de la captura abrieron
 * cada una su conexión). Se manda el mensaje en tramas y se juntan las tramas de la respuesta.
 *
 * Ésta es la capa que traduce (ley 7): arma el pedido `xsp <librería> <función>` con la sesión y devuelve
 * lo que contestó el servidor. No decide nada del negocio. Quién puede llamarla —y con qué interruptor—
 * lo decide el escritor de cada documento.
 *
 * ⛔ La contraseña de Kepler viaja en claro dentro del mensaje (así funciona el cliente de Kepler). Por eso
 * el mensaje armado nunca se registra entero: para bitácoras está `describir`, que la tacha.
 */

import { connect } from 'node:net';
import {
  CODIGO_COMANDO,
  desenmarcar,
  enmarcar,
  escribirMensaje,
  type KHijo,
  type KMensaje,
  type KNodo,
} from './mensaje';

export const PUERTO_CLIENTE_KEPLER = 1801;

/** Usuario de Kepler con el que la Suite habla con el servidor de una sucursal. */
export interface SesionKepler {
  host: string;
  puerto?: number;
  usuario: string;
  contrasena: string;
  rol: string;
  idioma?: string;
}

/** En la captura, toda llamada `xsp` lleva 19 argumentos posicionales: librería, función, `resLib` y 16 más. */
const ARGUMENTOS_XSP = 19;

const elm = (valor: string, hijos: KHijo[] = [], nombre = ''): KHijo => ({ tipo: 'elm', nodo: { nombre, valor, hijos } });
const att = (nombre: string, valor: string): KHijo => ({ tipo: 'att', nombre, valor });

/** Un argumento de `xsp`: texto suelto, o un árbol (como el formulario completo de `DocNew`). */
export type ArgumentoXsp = string | KNodo;

export function mensajeXsp(
  s: SesionKepler,
  pagina: string,
  libreria: string,
  funcion: string,
  argumentos: ArgumentoXsp[],
): KMensaje {
  const args: KHijo[] = [libreria, funcion, 'resLib', ...argumentos].map((a) =>
    typeof a === 'string' ? elm(a) : { tipo: 'elm', nodo: a },
  );
  if (args.length > ARGUMENTOS_XSP) throw new Error(`xsp ${libreria}.${funcion}: ${args.length} argumentos, el máximo es ${ARGUMENTOS_XSP}`);
  while (args.length < ARGUMENTOS_XSP) args.push(elm(''));
  return {
    servicio: 'Servicio80',
    marcas: [0, 0],
    cabecera: [
      att('usr', s.usuario),
      att('psw', s.contrasena),
      att('rol', s.rol),
      att('lng', s.idioma ?? 'ESPAÑOL'),
      att('src', ''),
      att('page', pagina),
    ],
    comandos: [
      { codigo: CODIGO_COMANDO, nodo: { nombre: 'xsp', valor: '', hijos: args } },
      { codigo: CODIGO_COMANDO, nodo: { nombre: 'exec', valor: '', hijos: [] } },
    ],
  };
}

export interface OpcionesEnvio {
  /** Tope total de la conversación. `DocNew` timbra con el PAC: medido, el alta de la captura tardó ~2 s. */
  tiempoMaximoMs?: number;
  /** Silencio tras una respuesta completa para darla por terminada si el servidor no cierra. */
  silencioMs?: number;
}

/** Manda un mensaje y devuelve la respuesta descomprimida (bytes del mensaje, sin tramas). */
export function enviarAKepler(s: SesionKepler, m: KMensaje, o: OpcionesEnvio = {}): Promise<Uint8Array> {
  const tramas = enmarcar(escribirMensaje(m));
  const tope = o.tiempoMaximoMs ?? 60_000;
  const silencio = o.silencioMs ?? 1_500;
  return new Promise((resolve, reject) => {
    const partes: Buffer[] = [];
    let listo = false;
    let reloj: NodeJS.Timeout | undefined;
    const sock = connect({ host: s.host, port: s.puerto ?? PUERTO_CLIENTE_KEPLER });
    const terminar = (err?: Error): void => {
      if (listo) return;
      listo = true;
      clearTimeout(reloj);
      clearTimeout(limite);
      sock.destroy();
      if (err) return reject(err);
      const r = desenmarcar(new Uint8Array(Buffer.concat(partes)));
      if (!r) return reject(new Error(`Kepler ${s.host}: la respuesta llegó incompleta (${Buffer.concat(partes).length} bytes)`));
      resolve(r.mensaje);
    };
    const limite = setTimeout(
      () => terminar(new Error(`Kepler ${s.host}: sin respuesta completa en ${tope} ms — el pedido pudo haberse ejecutado, verificar antes de repetir`)),
      tope,
    );
    sock.on('connect', () => sock.write(tramas));
    sock.on('data', (d: Buffer) => {
      partes.push(d);
      clearTimeout(reloj);
      if (desenmarcar(new Uint8Array(Buffer.concat(partes)))) reloj = setTimeout(() => terminar(), silencio);
    });
    sock.on('end', () => terminar());
    sock.on('error', (e) => terminar(new Error(`Kepler ${s.host}: ${e.message}`)));
  });
}

// ── la respuesta ──────────────────────────────────────────────────────────────────────────

/**
 * Lee la respuesta como una lista de cadenas `[u32 n][UTF-16]`. Su gramática exacta todavía NO está medida
 * (la captura se borró por llevar la contraseña): hasta medirla, quien la use busca por nombre y no
 * por posición.
 */
export function cadenasDeRespuesta(b: Uint8Array): string[] {
  const out: string[] = [];
  let p = 0;
  while (p + 4 <= b.length) {
    const n = (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16)) + b[p + 3] * 2 ** 24;
    p += 4;
    if (n === 0) {
      out.push('');
      continue;
    }
    if (n > 1_000_000 || p + 2 * n > b.length) {
      out.push(`<${n}>`);
      continue;
    }
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(b[p + 2 * i] | (b[p + 2 * i + 1] << 8));
    out.push(s);
    p += 2 * n;
  }
  return out;
}
