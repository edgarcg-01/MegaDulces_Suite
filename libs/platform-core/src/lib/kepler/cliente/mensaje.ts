/**
 * `[CC.40]` **El mensaje del cliente de Kepler, leído y escrito.** Medido el 2026-12-10 sobre la captura de
 * un alta real de cobro CFDI (ver `lzo1x.ts`). Ya descomprimido, todo es una secuencia de cadenas
 * `[u32 n][n caracteres UTF-16LE]` (la vacía es `u32 0`), con esta gramática:
 *
 * ```
 * mensaje   := servicio u32 u32 hijos "end" (código nodo)*
 * nodo      := nombre valor hijos "end"
 * hijos     := ( "att" nombre valor | "elm" nodo )*
 * código    := u32        (8888 antes de `xsp` y `exec`; 9 antes de `rst`)
 * ```
 *
 * La cabecera lleva la sesión (`usr`, `psw`, `rol`, `lng`, `src`, `page`). ⛔ La contraseña viaja en claro
 * (sólo comprimida): el mensaje armado no se registra ni se imprime entero, y `describir` la tacha.
 *
 * Esta capa traduce y no decide (ley 7): no sabe qué es un cobro. Se prueba en `mensaje.spec.ts`, y la
 * prueba de fondo es que leer el mensaje capturado y volverlo a escribir da los mismos bytes.
 */

import { comprimirLzo1x, comprimirLzo1xConCoincidencias, descomprimirLzo1x } from './lzo1x';

export interface KAtributo {
  tipo: 'att';
  nombre: string;
  valor: string;
}
export interface KElemento {
  tipo: 'elm';
  nodo: KNodo;
}
export type KHijo = KAtributo | KElemento;

export interface KNodo {
  nombre: string;
  valor: string;
  hijos: KHijo[];
}

export interface KComando {
  codigo: number;
  nodo: KNodo;
}

export interface KMensaje {
  servicio: string;
  /** Los dos `u32` que siguen al nombre del servicio (en la captura, los dos en 0). */
  marcas: [number, number];
  cabecera: KHijo[];
  comandos: KComando[];
}

export const CODIGO_COMANDO = 8888;
export const CODIGO_RESET = 9;

// ── lectura ───────────────────────────────────────────────────────────────────────────────

class Lector {
  private p = 0;
  /** Los mismos bytes: `toString` lee la cadena entera de una vez. Letra por letra, la respuesta de un día grande tardaba segundos. */
  private readonly letras: Buffer;
  constructor(private readonly b: Uint8Array) {
    this.letras = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  }
  get fin(): boolean {
    return this.p >= this.b.length;
  }
  u32(): number {
    if (this.p + 4 > this.b.length) throw new Error(`mensaje Kepler: se acabó en ${this.p} esperando un número`);
    const v = (this.b[this.p] | (this.b[this.p + 1] << 8) | (this.b[this.p + 2] << 16)) + this.b[this.p + 3] * 2 ** 24;
    this.p += 4;
    return v;
  }
  cadena(): string {
    const n = this.u32();
    if (n > 1_000_000 || this.p + 2 * n > this.b.length) {
      throw new Error(`mensaje Kepler: cadena de ${n} caracteres en ${this.p - 4} no cabe en el mensaje`);
    }
    const s = this.letras.toString('utf16le', this.p, this.p + 2 * n);
    this.p += 2 * n;
    return s;
  }
}

function leerHijos(l: Lector): KHijo[] {
  const hijos: KHijo[] = [];
  for (;;) {
    const etiqueta = l.cadena();
    if (etiqueta === 'end') return hijos;
    if (etiqueta === 'att') hijos.push({ tipo: 'att', nombre: l.cadena(), valor: l.cadena() });
    else if (etiqueta === 'elm') hijos.push({ tipo: 'elm', nodo: leerNodo(l) });
    else throw new Error(`mensaje Kepler: se esperaba att, elm o end y vino «${etiqueta.slice(0, 20)}»`);
  }
}

function leerNodo(l: Lector): KNodo {
  const nombre = l.cadena();
  const valor = l.cadena();
  return { nombre, valor, hijos: leerHijos(l) };
}

export function leerMensaje(b: Uint8Array): KMensaje {
  const l = new Lector(b);
  const servicio = l.cadena();
  const marcas: [number, number] = [l.u32(), l.u32()];
  const cabecera = leerHijos(l);
  const comandos: KComando[] = [];
  while (!l.fin) comandos.push({ codigo: l.u32(), nodo: leerNodo(l) });
  return { servicio, marcas, cabecera, comandos };
}

/**
 * La respuesta del servidor (medida el 2026-12-11 con `GetDatosCliente` en la 08, 36,252 bytes):
 * `u32 u32 hijos "end"` — dos marcas en 0 y la misma gramática de hijos, sin servicio ni cabecera. El primer
 * elemento es `ok` (valor 1 si la sesión entró, con `code` y `mssg`), y el resultado de la librería viene en
 * `resLib`. Un usuario que no es del programa (p. ej. `sa`, el de la base) no recibe respuesta: el servidor
 * cierra la conexión sin mandar nada.
 */
export function leerRespuesta(b: Uint8Array): KNodo {
  const l = new Lector(b);
  l.u32();
  l.u32();
  const hijos = leerHijos(l);
  if (!l.fin) throw new Error('respuesta Kepler: sobran bytes después del end final');
  return { nombre: '', valor: '', hijos };
}

/** El valor de un atributo `@nombre` de un nodo. */
export function atributo(n: KNodo | undefined, nombre: string): string | undefined {
  const a = n?.hijos.find((h) => h.tipo === 'att' && h.nombre === nombre);
  return a && a.tipo === 'att' ? a.valor : undefined;
}

/** Los hijos-elemento directos de un nodo, en orden (`r0`, `r1`, … en las listas de Kepler). */
export function elementos(n: KNodo | undefined): KNodo[] {
  return (n?.hijos ?? []).flatMap((h) => (h.tipo === 'elm' ? [h.nodo] : []));
}

// ── escritura ─────────────────────────────────────────────────────────────────────────────

class Escritor {
  private partes: Uint8Array[] = [];
  private largo = 0;
  u32(v: number): void {
    const a = new Uint8Array(4);
    a[0] = v & 0xff;
    a[1] = (v >>> 8) & 0xff;
    a[2] = (v >>> 16) & 0xff;
    a[3] = (v >>> 24) & 0xff;
    this.partes.push(a);
    this.largo += 4;
  }
  cadena(s: string): void {
    this.u32(s.length);
    const a = Buffer.from(s, 'utf16le');
    this.partes.push(a);
    this.largo += a.length;
  }
  bytes(): Uint8Array {
    const out = new Uint8Array(this.largo);
    let p = 0;
    for (const x of this.partes) {
      out.set(x, p);
      p += x.length;
    }
    return out;
  }
}

function escribirHijos(e: Escritor, hijos: KHijo[]): void {
  for (const h of hijos) {
    if (h.tipo === 'att') {
      e.cadena('att');
      e.cadena(h.nombre);
      e.cadena(h.valor);
    } else {
      e.cadena('elm');
      escribirNodo(e, h.nodo);
    }
  }
  e.cadena('end');
}

function escribirNodo(e: Escritor, n: KNodo): void {
  e.cadena(n.nombre);
  e.cadena(n.valor);
  escribirHijos(e, n.hijos);
}

/**
 * Los comandos solos, sin servicio ni cabecera: así viaja cada petición después de la primera en la misma
 * conexión (la cabecera va una sola vez, al abrir la sesión).
 */
export function escribirComandos(comandos: KComando[]): Uint8Array {
  const e = new Escritor();
  for (const c of comandos) {
    e.u32(c.codigo);
    escribirNodo(e, c.nodo);
  }
  return e.bytes();
}

export function escribirMensaje(m: KMensaje): Uint8Array {
  const e = new Escritor();
  e.cadena(m.servicio);
  e.u32(m.marcas[0]);
  e.u32(m.marcas[1]);
  escribirHijos(e, m.cabecera);
  for (const c of m.comandos) {
    e.u32(c.codigo);
    escribirNodo(e, c.nodo);
  }
  return e.bytes();
}

// ── tramas ────────────────────────────────────────────────────────────────────────────────

const u32le = (b: Uint8Array, p: number): number =>
  (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16)) + b[p + 3] * 2 ** 24;

/**
 * Enmarca un mensaje en tramas `[u32 comprimido][u32 original][LZO1X]`. Por omisión va en UNA sola trama, como
 * la pantalla: medido en la 08 el 2026-12-11, la pantalla manda cada turno en una trama, también el `DocNew` de
 * 46,226 B; partido en tramas de 8 KB, Kepler cortó la conexión (ECONNRESET) sin contestar ni escribir nada.
 * `maximo` queda sólo para probar el desenmarcado de varias tramas.
 */
export function enmarcar(mensaje: Uint8Array, maximo = Number.POSITIVE_INFINITY): Uint8Array {
  const tramas: Uint8Array[] = [];
  for (let p = 0; p < mensaje.length; p += maximo) {
    let trozo = mensaje.subarray(p, Math.min(p + maximo, mensaje.length));
    // Un último trozo de menos de 4 bytes no se escribe con sólo literales: se le suma al anterior.
    if (mensaje.length - p - trozo.length > 0 && mensaje.length - p - trozo.length < 4) {
      trozo = mensaje.subarray(p, mensaje.length);
      p = mensaje.length;
    }
    const z = comprimirLzo1x(trozo);
    const t = new Uint8Array(8 + z.length);
    const dv = new DataView(t.buffer);
    dv.setUint32(0, z.length, true);
    dv.setUint32(4, trozo.length, true);
    t.set(z, 8);
    tramas.push(t);
  }
  const total = tramas.reduce((s, x) => s + x.length, 0);
  const out = new Uint8Array(total);
  let q = 0;
  for (const t of tramas) {
    out.set(t, q);
    q += t.length;
  }
  return out;
}

/**
 * `[CSU.GL.6.1]` Lo más que lleva una trama, ya descomprimida. Medido en las capturas de las globales `04/0000316` (2026-12-20) y
 * `04/0000320` (2026-12-28): la pantalla partió su `DocNew` de 3.7 y 3.2 MB en tramas de 1,999,986 y 1,999,988 bytes, siempre al
 * terminar una cadena, porque la siguiente (14 bytes) la dejaba en 2,000,000 o más; y el servidor, al contestar, nunca pasó de
 * 1,999,990. Qué hace la pantalla entre 1,999,991 y 1,999,999 NO está medido: aquí se corta antes, que es lo que ya se vio aceptar.
 */
export const TRAMA_MAXIMA = 1_999_990;

/** Un mensaje entero (servicio, cabecera y comandos: el primer turno) o sólo comandos (los turnos que siguen en la misma sesión). */
export type FormaDelMensaje = 'mensaje' | 'comandos';

/**
 * Dónde termina cada cadena del mensaje, recorriendo su gramática: ahí, y sólo ahí, corta la pantalla. Un número suelto (las marcas
 * o el código de un comando) no es corte: va con la cadena que le sigue. Si el mensaje no se lee entero, no hay dónde cortar.
 */
export function cortesDelMensaje(mensaje: Uint8Array, forma: FormaDelMensaje): number[] {
  const b = Buffer.from(mensaje.buffer, mensaje.byteOffset, mensaje.byteLength);
  const cortes: number[] = [];
  let p = 0;
  const u32 = (): number => {
    if (p + 4 > b.length) throw new Error(`mensaje Kepler: se acabó en ${p} esperando un número`);
    const v = b.readUInt32LE(p);
    p += 4;
    return v;
  };
  /** Avanza una cadena; sólo lee su texto si es corta (las etiquetas `att`, `elm` y `end`). */
  const cadena = (): string => {
    const n = u32();
    if (p + 2 * n > b.length) throw new Error(`mensaje Kepler: cadena de ${n} caracteres en ${p - 4} no cabe en el mensaje`);
    const s = n === 3 ? b.toString('utf16le', p, p + 6) : '';
    p += 2 * n;
    cortes.push(p);
    return s;
  };
  const hijos = (): void => {
    for (;;) {
      const e = cadena();
      if (e === 'end') return;
      if (e === 'att') {
        cadena();
        cadena();
      } else if (e === 'elm') nodo();
      else throw new Error(`mensaje Kepler: se esperaba att, elm o end en ${p}`);
    }
  };
  const nodo = (): void => {
    cadena();
    cadena();
    hijos();
  };
  if (forma === 'mensaje') {
    cadena();
    u32();
    u32();
    hijos();
  }
  while (p < b.length) {
    u32();
    nodo();
  }
  return cortes;
}

/** Una trama de un mensaje partido, comprimida con coincidencias y comprobada: si no vuelve igual, no sale. */
function tramaComprobada(trozo: Uint8Array): Uint8Array {
  const z = comprimirLzo1xConCoincidencias(trozo);
  const d = descomprimirLzo1x(z, trozo.length);
  if (!Buffer.from(d.buffer, d.byteOffset, d.byteLength).equals(Buffer.from(trozo.buffer, trozo.byteOffset, trozo.byteLength))) {
    throw new Error('mensaje Kepler: la trama comprimida no vuelve igual');
  }
  const t = new Uint8Array(8 + z.length);
  const dv = new DataView(t.buffer);
  dv.setUint32(0, z.length, true);
  dv.setUint32(4, trozo.length, true);
  t.set(z, 8);
  return t;
}

/**
 * `[CSU.GL.6.1]` Enmarca como la pantalla: lo que cabe en una trama sale igual que con `enmarcar`, byte por byte; lo que no, en
 * tramas de a lo más `TRAMA_MAXIMA`, cada una cortada al terminar una cadena y llenada hasta donde la siguiente ya no cabe. Partir
 * donde no termina una cadena es lo que hizo que Kepler cortara la conexión sin escribir nada (`enmarcar`). Una sola cadena más
 * grande que una trama no se sabe partir: se niega. Las tramas partidas van comprimidas de verdad, como las de la pantalla
 * (`comprimirLzo1xConCoincidencias`).
 */
export function enmarcarComoLaPantalla(mensaje: Uint8Array, forma: FormaDelMensaje): Uint8Array {
  if (mensaje.length <= TRAMA_MAXIMA) return enmarcar(mensaje);
  const tramas: Uint8Array[] = [];
  let inicio = 0;
  let ultimo = 0;
  for (const c of cortesDelMensaje(mensaje, forma)) {
    if (c - inicio > TRAMA_MAXIMA) {
      if (ultimo === inicio) throw new Error(`mensaje Kepler: una cadena de ${c - inicio} bytes en ${inicio} no cabe en una trama`);
      tramas.push(tramaComprobada(mensaje.subarray(inicio, ultimo)));
      inicio = ultimo;
      if (c - inicio > TRAMA_MAXIMA) throw new Error(`mensaje Kepler: una cadena de ${c - inicio} bytes en ${inicio} no cabe en una trama`);
    }
    ultimo = c;
  }
  if (ultimo !== mensaje.length) throw new Error('mensaje Kepler: no termina en una cadena');
  tramas.push(tramaComprobada(mensaje.subarray(inicio)));
  const out = new Uint8Array(tramas.reduce((s, t) => s + t.length, 0));
  let q = 0;
  for (const t of tramas) {
    out.set(t, q);
    q += t.length;
  }
  return out;
}

/** Junta las tramas que llegaron y devuelve el mensaje descomprimido, o null si todavía falta algo. */
export function desenmarcar(recibido: Uint8Array): { mensaje: Uint8Array; consumido: number } | null {
  const partes: Uint8Array[] = [];
  let p = 0;
  while (p + 8 <= recibido.length) {
    const cl = u32le(recibido, p);
    const ul = u32le(recibido, p + 4);
    if (p + 8 + cl > recibido.length) return null;
    partes.push(descomprimirLzo1x(recibido.subarray(p + 8, p + 8 + cl), ul));
    p += 8 + cl;
  }
  if (p !== recibido.length || partes.length === 0) return null;
  const total = partes.reduce((s, x) => s + x.length, 0);
  const out = new Uint8Array(total);
  let q = 0;
  for (const x of partes) {
    out.set(x, q);
    q += x.length;
  }
  return { mensaje: out, consumido: p };
}

// ── ayudas para leer un árbol ────────────────────────────────────────────────────────────

/** El primer elemento con ese nombre, buscando en profundidad. */
export function buscar(n: KNodo, nombre: string): KNodo | undefined {
  for (const h of n.hijos) {
    if (h.tipo !== 'elm') continue;
    if (h.nodo.nombre === nombre) return h.nodo;
    const r = buscar(h.nodo, nombre);
    if (r) return r;
  }
  return undefined;
}

/** Texto legible del mensaje, con la contraseña tachada. Para bitácoras y errores. */
export function describir(m: KMensaje, max = 2000): string {
  const h = (hs: KHijo[]): string =>
    hs
      .map((x) =>
        x.tipo === 'att'
          ? `@${x.nombre}=${x.nombre === 'psw' ? '***' : x.valor}`
          : `(${x.nodo.nombre}${x.nodo.valor ? ' ' + x.nodo.valor : ''}${x.nodo.hijos.length ? ' ' + h(x.nodo.hijos) : ''})`,
      )
      .join(' ');
  const s = `${m.servicio} ${h(m.cabecera)} ${m.comandos.map((c) => `[${c.codigo}] ${c.nodo.nombre} ${h(c.nodo.hijos)}`).join(' ')}`;
  return s.length > max ? s.slice(0, max) + '…' : s;
}
