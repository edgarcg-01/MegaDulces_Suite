#!/usr/bin/env node
'use strict';
/**
 * `[PDV.AGT]` R1 — El programa local de la caja: lleva a la impresora de tickets lo que manda la caja de la Suite
 * (el ticket y el pulso de la gaveta) y le pregunta a la impresora, cada 300 ms, si la gaveta está abierta.
 *
 * Por qué existe (D-I3 V2, ficha firmada por Edgar el 2026-12-17, D1–D5): el navegador no alcanza ni a una impresora
 * de red ni a una BSC10 por USB con su driver de Windows. Este programa corre en la PC de la caja y escucha SÓLO en
 * 127.0.0.1, así que sigue funcionando sin red hacia el servidor (la directiva de que la caja no dependa de nada).
 *
 * No decide nada: no arma tickets ni sabe de ventas. Recibe bytes y los manda; lee el byte de estado y lo devuelve.
 * La caja interpreta el byte con la misma lógica que ya usa por puerto COM (`leerEstadoGaveta`, `calibrarGaveta`).
 *
 * Quién puede hablarle (D2): sólo una página de un origen de la lista (`origenes` en la configuración) y, salvo para
 * presentarse y emparejarse, con la llave que el programa le dio a esa caja la primera vez. Sin esto cualquier página
 * abierta en la PC podría abrir la gaveta. El encabezado `Host` también se revisa (rebinding de DNS).
 *
 * R1 sólo maneja impresora de RED (ESC/POS por el puerto 9100). La USB es R2.
 *
 * Uso:  node agente-caja.js [ruta-de-la-configuracion.json]
 * La configuración por omisión es `agente-caja.json` junto a este archivo (ver `agente-caja.ejemplo.json`). La llave
 * queda en `agente-caja.llave` en la misma carpeta; para volver a emparejar se borra ese archivo.
 */
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSION = '1.2.1';
/** DLE EOT 1: estado de la impresora en tiempo real (contesta aunque esté imprimiendo). */
const ESTADO = Buffer.from([0x10, 0x04, 0x01]);
/** Bits fijos de la respuesta a DLE EOT 1 (0 y 7 en 0; 1 y 4 en 1). Un byte que no los trae no es la respuesta. */
const esRespuesta = (b) => (b & 0x93) === 0x12;
const MAX_CUERPO = 256 * 1024;
const IDS_RECORDADOS = 200;

/**
 * El enlace con una impresora de red: UNA conexión que se queda abierta. La BSC10 LAN acepta una sola sesión en el 9100
 * («9100 Multi Session: DISABLE», medido el 2026-12-17): abrir una por ticket choca con la de la consulta de estado.
 */
class EnlaceRed {
  constructor({ host, puerto = 9100, cadaMs = 300, reintentoMs = 2000, silencioMs = 3000 }) {
    Object.assign(this, { host, puerto, cadaMs, reintentoMs, silencioMs });
    this.socket = null;
    this.conectada = false;
    this.byte = null;
    this.byteAt = 0;
    this.error = null;
    this.cerrado = false;
    this.timer = null;
    this.reintento = null;
  }

  arrancar() { this.conectar(); this.timer = setInterval(() => this.consultar(), this.cadaMs); }

  conectar() {
    if (this.cerrado) return;
    const s = net.connect({ host: this.host, port: this.puerto });
    s.setNoDelay(true);
    s.setKeepAlive(true, 5000);
    s.setTimeout(0);
    s.on('connect', () => { this.socket = s; this.conectada = true; this.error = null; });
    s.on('data', (d) => { for (const b of d) if (esRespuesta(b)) { this.byte = b; this.byteAt = Date.now(); } });
    s.on('error', (e) => { this.error = e.code || e.message; });
    s.on('close', () => {
      if (this.socket === s) this.socket = null;
      this.conectada = false;
      if (!this.cerrado && !this.reintento) this.reintento = setTimeout(() => { this.reintento = null; this.conectar(); }, this.reintentoMs);
    });
  }

  consultar() { if (this.socket && this.conectada) this.socket.write(ESTADO); }

  /** Si la impresora contesta: hubo un byte de estado hace menos de `silencioMs`. */
  responde() { return this.conectada && this.byteAt > 0 && Date.now() - this.byteAt < this.silencioMs; }

  enviar(buf) {
    return new Promise((ok, mal) => {
      if (!this.socket || !this.conectada) return mal(new Error('La impresora no está conectada' + (this.error ? ' (' + this.error + ')' : '')));
      this.socket.write(buf, (e) => (e ? mal(e) : ok()));
    });
  }

  estado() {
    return { conectada: this.conectada, responde: this.responde(), byte: this.responde() ? this.byte : null, byteAt: this.byteAt || null, error: this.error };
  }

  cerrar() {
    this.cerrado = true;
    clearInterval(this.timer);
    clearTimeout(this.reintento);
    this.socket?.destroy();
  }
}

function leerConfig(ruta) {
  const c = JSON.parse(fs.readFileSync(ruta, 'utf8'));
  if (!Array.isArray(c.origenes) || !c.origenes.length) throw new Error('La configuración no trae «origenes»: sin ella nadie puede usar el programa.');
  if (!c.impresora || c.impresora.tipo !== 'red' || !c.impresora.host) throw new Error('R1 sólo maneja impresora de red: «impresora»: { "tipo": "red", "host": "…" }.');
  // T1 (D1): caracteres por renglón de la impresora; la caja arma el ticket a ese ancho. 42 = la Star de red (Font A).
  const columnas = c.impresora.columnas ?? 42;
  if (!Number.isInteger(columnas) || columnas < 24 || columnas > 80) throw new Error('«impresora.columnas» va de 24 a 80 caracteres por renglón.');
  return { puerto: 17411, ...c, impresora: { ...c.impresora, columnas } };
}

/**
 * Arma el programa. `opciones.dirLlave` es la carpeta donde vive la llave; `opciones.enlace` permite probarlo con otro
 * enlace; `opciones.alSalir`, lo que se hace cuando el instalador pide salir. Devuelve el servidor HTTP (todavía sin
 * escuchar), el enlace y `cerrar()`.
 */
function crearAgente(config, opciones = {}) {
  const dirLlave = opciones.dirLlave || __dirname;
  const archivoLlave = path.join(dirLlave, 'agente-caja.llave');
  const enlace = opciones.enlace || new EnlaceRed(config.impresora);
  const destino = `red ${config.impresora.host}:${config.impresora.puerto || 9100}`;
  const recientes = new Map();
  // [PDV.SEG] Los envíos que se están mandando: dos pedidos iguales al mismo tiempo imprimían dos veces.
  const enCurso = new Set();

  const llave = () => { try { return fs.readFileSync(archivoLlave, 'utf8').trim() || null; } catch { return null; } };
  const iguales = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

  const server = http.createServer((req, res) => {
    const origen = req.headers.origin;
    const responder = (codigo, cuerpo) => {
      const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' };
      if (origen && config.origenes.includes(origen)) h['Access-Control-Allow-Origin'] = origen;
      res.writeHead(codigo, h);
      res.end(JSON.stringify(cuerpo));
    };
    // Rebinding de DNS: una página de afuera que resuelve su nombre a 127.0.0.1 llega con su propio Host.
    const host = String(req.headers.host || '').toLowerCase();
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return responder(403, { error: 'host' });
    if (!origen || !config.origenes.includes(origen)) return responder(403, { error: 'origen' });

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': origen,
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Content-Type, X-Caja-Llave',
        // Chrome pide este permiso para que una página pública hable con la propia PC (Private Network Access).
        'Access-Control-Allow-Private-Network': 'true',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin',
      });
      return res.end();
    }

    const url = new URL(req.url, 'http://127.0.0.1');
    // `responde` va aquí, sin llave, para que el instalador y la caja digan si la impresora contesta antes de emparejar (R3).
    if (req.method === 'GET' && url.pathname === '/v1/hola') {
      return responder(200, { version: VERSION, emparejado: !!llave(), impresora: destino, responde: enlace.estado().responde, columnas: config.impresora.columnas ?? 42 });
    }

    if (req.method === 'POST' && url.pathname === '/v1/emparejar') {
      // La primera caja que se presenta desde un origen permitido se lleva la llave; después, nadie más.
      if (llave()) return responder(409, { error: 'ya_emparejado' });
      const nueva = crypto.randomBytes(24).toString('hex');
      try {
        fs.writeFileSync(archivoLlave, nueva, { encoding: 'utf8', flag: 'wx' });
      } catch (e) {
        // [PDV.SEG] Un archivo de llave vacío (o de puros espacios) tumbaba el programa con EEXIST. Vacío es «sin emparejar»;
        // si otro pedido ganó la carrera y ya escribió una llave, ése se queda con ella.
        if (e.code !== 'EEXIST' || llave()) return responder(409, { error: 'ya_emparejado' });
        fs.writeFileSync(archivoLlave, nueva, { encoding: 'utf8', flag: 'w' });
      }
      return responder(200, { llave: nueva });
    }

    // R3: el instalador pide salir en orden antes de actualizar o quitar el programa. Cerrar la conexión en orden deja a
    // la Star libre en ~3 s; matarlo a la fuerza la dejó ocupada más de 200 s en 1 de 3 pruebas (2026-12-17).
    // Emparejado, pide la llave (el instalador la lee de su archivo); sin emparejar, basta el origen.
    if (req.method === 'POST' && url.pathname === '/v1/salir') {
      const suya = llave();
      if (suya && !iguales(req.headers['x-caja-llave'] || '', suya)) return responder(401, { error: 'llave' });
      responder(200, { ok: true });
      setImmediate(() => opciones.alSalir?.());
      return;
    }

    const actual = llave();
    if (!actual || !iguales(req.headers['x-caja-llave'] || '', actual)) return responder(401, { error: 'llave' });

    if (req.method === 'GET' && url.pathname === '/v1/estado') return responder(200, { version: VERSION, impresora: destino, ...enlace.estado() });

    if (req.method === 'POST' && url.pathname === '/v1/enviar') {
      let largo = 0;
      const partes = [];
      req.on('data', (d) => { largo += d.length; if (largo > MAX_CUERPO) req.destroy(); else partes.push(d); });
      req.on('end', async () => {
        let id, datos;
        try { ({ id, datos } = JSON.parse(Buffer.concat(partes).toString('utf8'))); } catch { return responder(400, { error: 'json' }); }
        if (typeof id !== 'string' || !id || id.length > 64 || typeof datos !== 'string' || !datos) return responder(400, { error: 'campos' });
        // Repetir el mismo envío (un reintento de red) no vuelve a imprimir ni a abrir la gaveta.
        if (recientes.has(id)) return responder(200, { ok: true, repetido: true });
        if (enCurso.has(id)) return responder(409, { error: 'en_curso' });
        const buf = Buffer.from(datos, 'base64');
        if (!buf.length) return responder(400, { error: 'vacio' });
        enCurso.add(id);
        try {
          await enlace.enviar(buf);
        } catch (e) {
          return responder(503, { error: 'impresora', detalle: e.message });
        } finally {
          enCurso.delete(id);
        }
        recientes.set(id, Date.now());
        if (recientes.size > IDS_RECORDADOS) recientes.delete(recientes.keys().next().value);
        return responder(200, { ok: true, repetido: false, bytes: buf.length });
      });
      return;
    }
    return responder(404, { error: 'ruta' });
  });

  return { server, enlace, cerrar: () => new Promise((ok) => { enlace.cerrar(); server.close(() => ok()); server.closeAllConnections(); }) };
}

module.exports = { crearAgente, EnlaceRed, leerConfig, esRespuesta, VERSION };

if (require.main === module) {
  const ruta = process.argv[2] || path.join(__dirname, 'agente-caja.json');
  let config;
  try { config = leerConfig(ruta); } catch (e) { console.error('No se pudo leer la configuración (' + ruta + '): ' + e.message); process.exit(1); }
  const a = crearAgente(config, { dirLlave: path.dirname(ruta), alSalir: () => fin() });
  a.enlace.arrancar();
  // Otro programa ya escucha en el puerto (casi siempre, otra copia de éste): se sale y lo dice, no se queda colgado.
  a.server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `El puerto ${config.puerto} ya está ocupado: el programa ya está corriendo.` : 'No se pudo escuchar: ' + e.message);
    process.exit(2);
  });
  a.server.listen(config.puerto, '127.0.0.1', () => {
    console.log(`Programa de la caja ${VERSION} escuchando en http://127.0.0.1:${config.puerto} · impresora red ${config.impresora.host}`);
  });
  // Si algo no deja cerrar (una conexión colgada), a los 2 s se sale igual: la de la impresora ya se cerró primero.
  const fin = () => { setTimeout(() => process.exit(0), 2000).unref(); return a.cerrar().then(() => process.exit(0)); };
  process.on('SIGINT', fin);
  process.on('SIGTERM', fin);
}
