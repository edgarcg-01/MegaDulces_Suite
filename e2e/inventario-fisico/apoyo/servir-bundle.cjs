#!/usr/bin/env node
/* eslint-disable no-console */
'use strict';
/**
 * `[ICR.R6a]` Sirve el bundle de `view` armado por el CI, para que las e2e del inventario corran contra el código del
 * COMMIT y no contra lo desplegado en producción.
 *
 *   node e2e/inventario-fisico/apoyo/servir-bundle.cjs dist/apps/view 4300
 *
 * Archivos estáticos y, para toda ruta que no es un archivo, el `index.html` (la pantalla es una SPA: `/almacen/…` lo
 * resuelve Angular). Lo que pide `/api` NO lo contesta este servidor: lo contesta el servidor falso dentro del
 * navegador (`servidor-falso.ts`, `contador-falso.ts`). Si una petición a `/api` llega hasta aquí, el servidor falso
 * la dejó escapar: se contesta 599 y se escribe en la salida, para que se vea.
 *
 * Sólo escucha en 127.0.0.1. No es un servidor de producción ni de desarrollo: no compila, no recarga, no cachea.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const raiz = path.resolve(process.argv[2] || 'dist/apps/view');
const puerto = Number(process.argv[3] || 4300);
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

const indice = path.join(raiz, 'index.html');
if (!fs.existsSync(indice)) {
  console.error(`⛔ no hay ${indice}: el bundle no se armó`);
  process.exit(1);
}

http
  .createServer((req, res) => {
    const ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (ruta.startsWith('/api/') || ruta.startsWith('/socket.io')) {
      console.log(`⛔ llegó al servidor del bundle (el servidor falso la dejó escapar): ${req.method} ${ruta}`);
      res.writeHead(599, { 'content-type': 'text/plain' });
      return res.end('las e2e no tienen API');
    }
    let archivo = path.join(raiz, ruta);
    if (!archivo.startsWith(raiz)) {
      res.writeHead(400);
      return res.end();
    }
    if (!fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) archivo = indice;
    res.writeHead(200, { 'content-type': TIPOS[path.extname(archivo)] || 'application/octet-stream' });
    fs.createReadStream(archivo).pipe(res);
  })
  .listen(puerto, '127.0.0.1', () => console.log(`bundle de ${raiz} en http://127.0.0.1:${puerto}`));
