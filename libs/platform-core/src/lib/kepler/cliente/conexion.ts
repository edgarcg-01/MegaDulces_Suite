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

import { connect, type Socket } from 'node:net';
import {
  CODIGO_COMANDO,
  CODIGO_RESET,
  desenmarcar,
  enmarcarComoLaPantalla,
  escribirComandos,
  escribirMensaje,
  leerRespuesta,
  type KComando,
  type KHijo,
  type KMensaje,
  type KNodo,
} from './mensaje';

export const PUERTO_CLIENTE_KEPLER = 1801;
/** El servicio con que se abre la conexión de las librerías (`xsp`). */
export const SERVICIO_LIBRERIAS = 'Servicio80';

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

/** Una llamada a una librería del servidor: `xsp <librería> <función> resLib <argumentos…>` y su `exec`. */
export interface LlamadaXsp {
  libreria: string;
  funcion: string;
  argumentos: ArgumentoXsp[];
}

export function comandosXsp(l: LlamadaXsp): KComando[] {
  const args: KHijo[] = [l.libreria, l.funcion, 'resLib', ...l.argumentos].map((a) =>
    typeof a === 'string' ? elm(a) : { tipo: 'elm', nodo: a },
  );
  if (args.length > ARGUMENTOS_XSP) throw new Error(`xsp ${l.libreria}.${l.funcion}: ${args.length} argumentos, el máximo es ${ARGUMENTOS_XSP}`);
  while (args.length < ARGUMENTOS_XSP) args.push(elm(''));
  return [
    { codigo: CODIGO_COMANDO, nodo: { nombre: 'xsp', valor: '', hijos: args } },
    { codigo: CODIGO_COMANDO, nodo: { nombre: 'exec', valor: '', hijos: [] } },
  ];
}

/** El `rst` que la pantalla manda al limpiar su variable de resultado (`rstXml(resLibD)`), tal como se capturó. */
export function comandoReinicio(): KComando {
  return { codigo: CODIGO_RESET, nodo: { nombre: 'rst', valor: '', hijos: [att('ok', 'Hello'), elm('resLib')] } };
}

/**
 * Una sesión: la cabecera (usuario, rol, página) una sola vez y luego los comandos en orden. Medido el
 * 2026-12-11: la pantalla de Cobros manda en la MISMA conexión `ObtenConfiguracion` del documento antes de
 * `DocNew`; `DocNew` sola, en una conexión nueva, se queda sin respuesta (el servidor cierra sin contestar).
 *
 * `servicio`: las librerías (`xsp`) van por `Servicio80`; las consultas de una pantalla, por `SERVICIO_CONSULTA`.
 */
export function mensajeSesion(s: SesionKepler, pagina: string, comandos: KComando[], servicio = SERVICIO_LIBRERIAS): KMensaje {
  return {
    servicio,
    marcas: [0, 0],
    cabecera: [
      att('usr', s.usuario),
      att('psw', s.contrasena),
      att('rol', s.rol),
      att('lng', s.idioma ?? 'ESPAÑOL'),
      att('src', ''),
      att('page', pagina),
    ],
    comandos,
  };
}

export function mensajeXsp(
  s: SesionKepler,
  pagina: string,
  libreria: string,
  funcion: string,
  argumentos: ArgumentoXsp[],
): KMensaje {
  return mensajeSesion(s, pagina, comandosXsp({ libreria, funcion, argumentos }));
}

export interface OpcionesEnvio {
  /** Tope total de la conversación. `DocNew` timbra con el PAC: medido, el alta de la captura tardó ~2 s. */
  tiempoMaximoMs?: number;
  /** Silencio tras una respuesta completa para darla por terminada si el servidor no cierra. */
  silencioMs?: number;
}

/** Manda un mensaje y devuelve la respuesta descomprimida (bytes del mensaje, sin tramas). */
export function enviarAKepler(s: SesionKepler, m: KMensaje, o: OpcionesEnvio = {}): Promise<Uint8Array> {
  const tramas = enmarcarComoLaPantalla(escribirMensaje(m), 'mensaje');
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

/** Una respuesta está completa cuando sus tramas descomprimen en un árbol que se lee entero. */
function respuestaCompleta(buf: Buffer): Uint8Array | null {
  const r = desenmarcar(new Uint8Array(buf));
  if (!r) return null;
  try {
    leerRespuesta(r.mensaje);
    return r.mensaje;
  } catch {
    return null;
  }
}

/**
 * Lo que va llegando de una respuesta. Sólo se junta y se lee cuando terminó de llegar una trama: intentarlo con cada pedazo
 * copiaba todo lo anterior cada vez, y la respuesta de una factura global grande (80 MB) congelaba el proceso 10 segundos.
 */
class Recibido {
  private partes: Buffer[] = [];
  private largo = 0;
  /** Dónde termina la trama que está llegando; mientras no se conozca, dónde termina su encabezado. */
  private meta = 8;
  private encabezado = true;

  /** La respuesta, si con este pedazo quedó completa. */
  llego(d: Buffer): Uint8Array | null {
    this.partes.push(d);
    this.largo += d.length;
    while (this.largo >= this.meta) {
      if (!this.encabezado) {
        this.encabezado = true;
        const fin = this.largo === this.meta;
        this.meta += 8;
        if (fin) return respuestaCompleta(this.junto());
        continue;
      }
      this.encabezado = false;
      this.meta += this.junto().readUInt32LE(this.meta - 8);
    }
    return null;
  }
  vaciar(): void {
    this.partes = [];
    this.largo = 0;
    this.meta = 8;
    this.encabezado = true;
  }
  private junto(): Buffer {
    if (this.partes.length > 1) this.partes = [Buffer.concat(this.partes, this.largo)];
    return this.partes[0];
  }
}

/** `[CSU.GL.6.1]` El turno no salió: Kepler no recibió nada, así que no pudo haberlo ejecutado. */
export class MensajeSinEnviar extends Error {}

/** Una sesión abierta con el servidor: se piden turnos uno por uno, cada uno con su respuesta. */
export interface SesionAbiertaKepler {
  pedir(comandos: KComando[], tiempoMaximoMs?: number): Promise<Uint8Array>;
  cerrar(): void;
}

/**
 * Una sesión por turnos, como la pantalla: la cabecera (usuario, rol, página) va en el primer turno y los
 * siguientes llevan sólo sus comandos; cada turno espera su respuesta completa antes del siguiente.
 * Medido el 2026-12-11 en la 08: dos llamadas en el mismo envío → el servidor contesta la primera y se
 * queda esperando; la segunda llamada, mandada al recibir la primera respuesta y sin cabecera, sí contesta;
 * con cabecera repetida, no contesta.
 *
 * Si un turno se queda sin respuesta, la sesión se cierra: lo que ese turno pedía pudo haberse ejecutado.
 */
export function abrirSesionKepler(s: SesionKepler, pagina: string, servicio = SERVICIO_LIBRERIAS): SesionAbiertaKepler {
  let sock: Socket | undefined;
  const recibido = new Recibido();
  let cerrada = false;
  let primero = true;
  let espera: { resolve: (b: Uint8Array) => void; reject: (e: Error) => void; reloj: NodeJS.Timeout } | undefined;
  const fallar = (e: Error): void => {
    cerrada = true;
    sock?.destroy();
    const w = espera;
    espera = undefined;
    if (w) {
      clearTimeout(w.reloj);
      w.reject(e);
    }
  };
  const conectar = (): Socket => {
    const k = connect({ host: s.host, port: s.puerto ?? PUERTO_CLIENTE_KEPLER });
    k.on('data', (d: Buffer) => {
      const r = recibido.llego(d);
      if (!r || !espera) return;
      recibido.vaciar();
      const w = espera;
      espera = undefined;
      clearTimeout(w.reloj);
      w.resolve(r);
    });
    k.on('end', () => fallar(new Error(`Kepler ${s.host}: el servidor cerró la sesión sin contestar el turno`)));
    k.on('error', (e) => fallar(new Error(`Kepler ${s.host}: ${e.message}`)));
    return k;
  };
  return {
    pedir(comandos: KComando[], tiempoMaximoMs = 60_000): Promise<Uint8Array> {
      if (cerrada) return Promise.reject(new Error(`Kepler ${s.host}: la sesión ya está cerrada`));
      if (espera) return Promise.reject(new Error(`Kepler ${s.host}: hay un turno esperando respuesta`));
      // `[CSU.GL.6.1]` Se enmarca antes de conectar: un mensaje que no se sabe partir no sale, y la sesión queda como estaba.
      let tramas: Uint8Array;
      try {
        tramas = primero
          ? enmarcarComoLaPantalla(escribirMensaje(mensajeSesion(s, pagina, comandos, servicio)), 'mensaje')
          : enmarcarComoLaPantalla(escribirComandos(comandos), 'comandos');
      } catch (e) {
        return Promise.reject(new MensajeSinEnviar(`Kepler ${s.host}: no se mandó nada, ${e instanceof Error ? e.message : String(e)}`));
      }
      primero = false;
      if (!sock) sock = conectar();
      return new Promise((resolve, reject) => {
        const reloj = setTimeout(
          () => fallar(new Error(`Kepler ${s.host}: sin respuesta en ${tiempoMaximoMs} ms — el pedido pudo haberse ejecutado, verificar antes de repetir`)),
          tiempoMaximoMs,
        );
        espera = { resolve, reject, reloj };
        sock!.write(tramas);
      });
    },
    cerrar(): void {
      cerrada = true;
      sock?.destroy();
    },
  };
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
