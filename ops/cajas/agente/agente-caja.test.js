'use strict';
/**
 * `[PDV.AGT]` R1 — Pruebas del programa local de la caja contra una impresora FALSA de red (un servidor TCP que contesta
 * DLE EOT 1 con el byte que se le diga y guarda lo que recibe). Corre en el CI: `node --test ops/cajas/agente/`.
 *
 * Cada falla tiene su control: el mismo pedido sin la falla pasa. Una revisión que también pasa sin su falla no revisa.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { crearAgente, EnlaceRed, esRespuesta, leerConfig } = require('./agente-caja.js');

const ORIGEN = 'https://megadulcessuite.com';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** Una impresora de red de mentira. `byte` es lo que contesta a DLE EOT 1; `null` = no contesta. */
async function impresoraFalsa(puerto = 0) {
  const f = { byte: 0x12, recibido: [], conexiones: 0, sockets: new Set() };
  f.server = net.createServer((s) => {
    f.conexiones++;
    f.sockets.add(s);
    s.on('close', () => f.sockets.delete(s));
    s.on('data', (d) => {
      for (let i = 0; i < d.length; i++) {
        if (d[i] === 0x10 && d[i + 1] === 0x04 && d[i + 2] === 0x01) { i += 2; if (f.byte !== null) s.write(Buffer.from([f.byte])); continue; }
        f.recibido.push(d[i]);
      }
    });
    s.on('error', () => {});
  });
  await new Promise((r) => f.server.listen(puerto, '127.0.0.1', r));
  f.puerto = f.server.address().port;
  f.apagar = () => new Promise((r) => { for (const s of f.sockets) s.destroy(); f.server.close(() => r()); });
  return f;
}

async function agente(impresora) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agente-caja-'));
  const config = { puerto: 0, origenes: [ORIGEN], impresora: { tipo: 'red', host: '127.0.0.1', puerto: impresora.puerto } };
  const enlace = new EnlaceRed({ ...config.impresora, cadaMs: 50, reintentoMs: 100, silencioMs: 400 });
  const a = crearAgente(config, { dirLlave: dir, enlace });
  enlace.arrancar();
  await new Promise((r) => a.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${a.server.address().port}`;
  const pedir = async (ruta, { metodo = 'GET', origen = ORIGEN, llave, cuerpo, host } = {}) => {
    const h = {};
    if (origen) h.Origin = origen;
    if (llave) h['X-Caja-Llave'] = llave;
    if (cuerpo) h['Content-Type'] = 'application/json';
    if (host) h.Host = host;
    const r = await fetchCrudo(base + ruta, metodo, h, cuerpo ? JSON.stringify(cuerpo) : undefined);
    return r;
  };
  return { a, dir, pedir, enlace, base };
}

/** `fetch` de Node no deja poner `Host` ni `Origin` a mano: se hace con http.request. */
function fetchCrudo(url, metodo, headers, cuerpo) {
  const http = require('node:http');
  return new Promise((ok, mal) => {
    const req = http.request(url, { method: metodo, headers }, (res) => {
      const partes = [];
      res.on('data', (d) => partes.push(d));
      res.on('end', () => {
        const txt = Buffer.concat(partes).toString('utf8');
        let json = null;
        try { json = txt ? JSON.parse(txt) : null; } catch { /* sin cuerpo */ }
        ok({ status: res.statusCode, headers: res.headers, json });
      });
    });
    req.on('error', mal);
    if (cuerpo) req.write(cuerpo);
    req.end();
  });
}

async function emparejado(impresora) {
  const x = await agente(impresora);
  const r = await x.pedir('/v1/emparejar', { metodo: 'POST' });
  assert.equal(r.status, 200);
  x.llave = r.json.llave;
  return x;
}

test('esRespuesta reconoce los bits fijos de DLE EOT 1 (0x12, 0x16, 0x1E) y rechaza lo demás', () => {
  assert.equal(esRespuesta(0x12), true);
  assert.equal(esRespuesta(0x16), true);
  assert.equal(esRespuesta(0x1e), true);
  assert.equal(esRespuesta(0x00), false);
  assert.equal(esRespuesta(0x13), false);
  assert.equal(esRespuesta(0x92), false);
});

test('sólo atiende a un origen de la lista: otro origen o sin origen = 403; el de la lista = 200 (control)', async () => {
  const imp = await impresoraFalsa();
  const x = await agente(imp);
  try {
    assert.equal((await x.pedir('/v1/hola', { origen: 'https://otra-pagina.com' })).status, 403);
    assert.equal((await x.pedir('/v1/hola', { origen: null })).status, 403);
    const ok = await x.pedir('/v1/hola');
    assert.equal(ok.status, 200);
    assert.equal(ok.headers['access-control-allow-origin'], ORIGEN);
    assert.equal(ok.json.emparejado, false);
  } finally { await x.a.cerrar(); await imp.apagar(); }
});

test('rechaza un Host que no es la propia PC (rebinding de DNS); con 127.0.0.1 sí (control)', async () => {
  const imp = await impresoraFalsa();
  const x = await agente(imp);
  try {
    assert.equal((await x.pedir('/v1/hola', { host: 'pagina-mala.com' })).status, 403);
    assert.equal((await x.pedir('/v1/hola', { host: '127.0.0.1:17411' })).status, 200);
  } finally { await x.a.cerrar(); await imp.apagar(); }
});

test('el permiso previo de Chrome (OPTIONS) trae Allow-Private-Network y los encabezados de la llave', async () => {
  const imp = await impresoraFalsa();
  const x = await agente(imp);
  try {
    const r = await x.pedir('/v1/enviar', { metodo: 'OPTIONS' });
    assert.equal(r.status, 204);
    assert.equal(r.headers['access-control-allow-private-network'], 'true');
    assert.match(r.headers['access-control-allow-headers'], /X-Caja-Llave/);
    assert.equal((await x.pedir('/v1/enviar', { metodo: 'OPTIONS', origen: 'https://otra-pagina.com' })).status, 403);
  } finally { await x.a.cerrar(); await imp.apagar(); }
});

test('el emparejamiento da la llave UNA vez; la segunda caja recibe 409', async () => {
  const imp = await impresoraFalsa();
  const x = await agente(imp);
  try {
    const a = await x.pedir('/v1/emparejar', { metodo: 'POST' });
    assert.equal(a.status, 200);
    assert.match(a.json.llave, /^[0-9a-f]{48}$/);
    assert.equal((await x.pedir('/v1/emparejar', { metodo: 'POST' })).status, 409);
    assert.equal((await x.pedir('/v1/hola')).json.emparejado, true);
  } finally { await x.a.cerrar(); await imp.apagar(); }
});

test('sin llave o con otra llave no da el estado ni manda nada; con la suya sí (control)', async () => {
  const imp = await impresoraFalsa();
  const x = await emparejado(imp);
  try {
    assert.equal((await x.pedir('/v1/estado')).status, 401);
    assert.equal((await x.pedir('/v1/estado', { llave: 'f'.repeat(48) })).status, 401);
    const env = await x.pedir('/v1/enviar', { metodo: 'POST', llave: 'f'.repeat(48), cuerpo: { id: 'x1', datos: Buffer.from('HOLA').toString('base64') } });
    assert.equal(env.status, 401);
    await espera(200);
    assert.equal(imp.recibido.length, 0, 'con otra llave no llegó nada a la impresora');
    assert.equal((await x.pedir('/v1/estado', { llave: x.llave })).status, 200);
  } finally { await x.a.cerrar(); await imp.apagar(); }
});

test('el estado trae el byte que contesta la impresora, y cambia cuando cambia el sensor', async () => {
  const imp = await impresoraFalsa();
  const x = await emparejado(imp);
  try {
    await espera(250);
    let e = (await x.pedir('/v1/estado', { llave: x.llave })).json;
    assert.equal(e.conectada, true);
    assert.equal(e.responde, true);
    assert.equal(e.byte, 0x12);
    imp.byte = 0x16; // el pin 3 del cajón cambia de nivel
    await espera(250);
    e = (await x.pedir('/v1/estado', { llave: x.llave })).json;
    assert.equal(e.byte, 0x16);
  } finally { await x.a.cerrar(); await imp.apagar(); }
});

test('una impresora que no contesta el estado se declara «no responde» y sin byte (no se finge cerrada)', async () => {
  const imp = await impresoraFalsa();
  imp.byte = null;
  const x = await emparejado(imp);
  try {
    await espera(300);
    const e = (await x.pedir('/v1/estado', { llave: x.llave })).json;
    assert.equal(e.conectada, true);
    assert.equal(e.responde, false);
    assert.equal(e.byte, null);
  } finally { await x.a.cerrar(); await imp.apagar(); }
});

test('el saludo dice, sin llave, si la impresora contesta: no contesta = false; contesta = true (control)', async () => {
  const imp = await impresoraFalsa();
  imp.byte = null;
  const x = await agente(imp);
  try {
    await espera(300);
    assert.equal((await x.pedir('/v1/hola')).json.responde, false);
    imp.byte = 0x16;
    await espera(300);
    const h = (await x.pedir('/v1/hola')).json;
    assert.equal(h.responde, true);
    assert.equal(h.emparejado, false);
    assert.equal('byte' in h, false, 'el byte del sensor sigue pidiendo llave');
  } finally { await x.a.cerrar(); await imp.apagar(); }
});

test('salir en orden: emparejado pide la llave (sin ella 401 y sigue); con ella, o sin emparejar, sale', async () => {
  const imp = await impresoraFalsa();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agente-caja-'));
  let salidas = 0;
  const config = { puerto: 0, origenes: [ORIGEN], impresora: { tipo: 'red', host: '127.0.0.1', puerto: imp.puerto } };
  const enlace = new EnlaceRed({ ...config.impresora, cadaMs: 50, reintentoMs: 100, silencioMs: 400 });
  const a = crearAgente(config, { dirLlave: dir, enlace, alSalir: () => { salidas++; } });
  await new Promise((r) => a.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${a.server.address().port}`;
  const salir = (llave) => fetchCrudo(base + '/v1/salir', 'POST', { Origin: ORIGEN, ...(llave ? { 'X-Caja-Llave': llave } : {}) });
  try {
    assert.equal((await salir()).status, 200, 'sin emparejar basta el origen');
    await espera(20);
    assert.equal(salidas, 1);
    const llave = (await fetchCrudo(base + '/v1/emparejar', 'POST', { Origin: ORIGEN })).json.llave;
    assert.equal((await salir()).status, 401);
    assert.equal((await salir('otra')).status, 401);
    await espera(20);
    assert.equal(salidas, 1, 'sin su llave no sale');
    assert.equal((await salir(llave)).status, 200);
    await espera(20);
    assert.equal(salidas, 2);
    assert.equal((await fetchCrudo(base + '/v1/salir', 'POST', { Origin: 'https://otra-pagina.com' })).status, 403);
  } finally { await a.cerrar(); await imp.apagar(); }
});

test('manda los bytes tal cual, y el mismo id repetido NO imprime dos veces; otro id sí (control)', async () => {
  const imp = await impresoraFalsa();
  const x = await emparejado(imp);
  try {
    await espera(200);
    const datos = Buffer.from([0x48, 0x4f, 0x4c, 0x41, 0x0a, 0x1d, 0x56, 0x01]).toString('base64');
    const a = await x.pedir('/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo: { id: 'ticket-1', datos } });
    assert.equal(a.status, 200);
    assert.equal(a.json.repetido, false);
    const b = await x.pedir('/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo: { id: 'ticket-1', datos } });
    assert.equal(b.json.repetido, true);
    await espera(150);
    assert.deepEqual(imp.recibido, [0x48, 0x4f, 0x4c, 0x41, 0x0a, 0x1d, 0x56, 0x01]);
    await x.pedir('/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo: { id: 'ticket-2', datos } });
    await espera(150);
    assert.equal(imp.recibido.length, 16);
  } finally { await x.a.cerrar(); await imp.apagar(); }
});

test('rechaza un pedido mal armado (sin id, sin datos, JSON roto)', async () => {
  const imp = await impresoraFalsa();
  const x = await emparejado(imp);
  try {
    assert.equal((await x.pedir('/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo: { datos: 'SE9MQQ==' } })).status, 400);
    assert.equal((await x.pedir('/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo: { id: 'a' } })).status, 400);
  } finally { await x.a.cerrar(); await imp.apagar(); }
});

test('impresora apagada: el envío da 503 y el estado dice desconectada; al volver, se reconecta sola y manda', async () => {
  const imp = await impresoraFalsa();
  const puerto = imp.puerto;
  const x = await emparejado(imp);
  try {
    await espera(200);
    await imp.apagar();
    await espera(250);
    const e = (await x.pedir('/v1/estado', { llave: x.llave })).json;
    assert.equal(e.conectada, false);
    assert.equal(e.byte, null);
    const r = await x.pedir('/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo: { id: 't-apagada', datos: 'SE9MQQ==' } });
    assert.equal(r.status, 503);
    // Vuelve en el mismo puerto: el programa se reconecta sin que nadie lo toque.
    const otra = await impresoraFalsa(puerto);
    try {
      await espera(500);
      assert.equal((await x.pedir('/v1/estado', { llave: x.llave })).json.conectada, true);
      // El que falló no quedó como «ya enviado»: reintentarlo sí imprime.
      const r2 = await x.pedir('/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo: { id: 't-apagada', datos: 'SE9MQQ==' } });
      assert.equal(r2.status, 200);
      assert.equal(r2.json.repetido, false);
      await espera(150);
      assert.deepEqual(otra.recibido, [0x48, 0x4f, 0x4c, 0x41]);
    } finally { await otra.apagar(); }
  } finally { await x.a.cerrar(); }
});

test('usa UNA sola conexión con la impresora para estado y tickets (la BSC10 LAN acepta una sesión)', async () => {
  const imp = await impresoraFalsa();
  const x = await emparejado(imp);
  try {
    await espera(200);
    for (let i = 0; i < 3; i++) await x.pedir('/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo: { id: 'u' + i, datos: 'SE9MQQ==' } });
    await espera(200);
    assert.equal(imp.conexiones, 1);
  } finally { await x.a.cerrar(); await imp.apagar(); }
});

test('T1: el ancho del ticket sale de la configuración (42 si no lo dice) y el saludo lo dice', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agente-caja-cfg-'));
  const cfg = (impresora) => { const f = path.join(dir, 'c.json'); fs.writeFileSync(f, JSON.stringify({ origenes: [ORIGEN], impresora: { tipo: 'red', host: '127.0.0.1', ...impresora } })); return leerConfig(f); };
  assert.equal(cfg({}).impresora.columnas, 42);
  assert.equal(cfg({ columnas: 48 }).impresora.columnas, 48);
  assert.throws(() => cfg({ columnas: 10 }), /24 a 80/);
  assert.throws(() => cfg({ columnas: '48' }), /24 a 80/);
  const imp = await impresoraFalsa();
  const a = crearAgente({ puerto: 0, origenes: [ORIGEN], impresora: { tipo: 'red', host: '127.0.0.1', puerto: imp.puerto, columnas: 48 } }, { dirLlave: dir });
  await new Promise((r) => a.server.listen(0, '127.0.0.1', r));
  try {
    const r = await fetchCrudo(`http://127.0.0.1:${a.server.address().port}/v1/hola`, 'GET', { Origin: ORIGEN });
    assert.equal(r.json.columnas, 48);
  } finally { await a.cerrar(); await imp.apagar(); }
});
