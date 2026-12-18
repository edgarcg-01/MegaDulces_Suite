'use strict';
/**
 * QA ADVERSARIAL del programa local de la caja (pedido de Edgar, 2026-12-17). Cada prueba con «HALLAZGO» afirma lo que
 * la caja HACE HOY y pasa mientras el defecto siga vivo; al arreglarlo se pone roja y se invierte. Las «CUBIERTO»
 * son ataques que ya resiste. Con una impresora FALSA (enlace en memoria): nada va a la impresora real.
 *
 *   node --test --test-reporter=tap ops/cajas/agente/agente-caja.adversarial.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { crearAgente } = require('./agente-caja.js');

const ORIGEN = 'https://megadulcessuite.com';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** Un enlace de impresora en memoria que tarda `ms` en aceptar cada envío (la impresora de red ocupada). */
function enlaceLento(ms) {
  const e = { recibidos: [], falla: false };
  e.enviar = async (buf) => { await espera(ms); if (e.falla) throw new Error('La impresora no está conectada'); e.recibidos.push(buf); };
  e.estado = () => ({ conectada: true, responde: true, byte: 0x12, byteAt: Date.now(), error: null });
  e.cerrar = () => {};
  return e;
}

function pedirCrudo(base, ruta, { metodo = 'GET', llave, cuerpo, crudo } = {}) {
  return new Promise((ok, mal) => {
    const h = { Origin: ORIGEN };
    if (llave) h['X-Caja-Llave'] = llave;
    const data = crudo ?? (cuerpo ? JSON.stringify(cuerpo) : undefined);
    if (data) h['Content-Type'] = 'application/json';
    const req = http.request(base + ruta, { method: metodo, headers: h }, (res) => {
      const p = []; res.on('data', (d) => p.push(d));
      res.on('end', () => { const t = Buffer.concat(p).toString(); let j = null; try { j = JSON.parse(t); } catch { /* */ } ok({ status: res.statusCode, json: j }); });
    });
    req.on('error', mal);
    if (data) req.write(data);
    req.end();
  });
}

async function agenteCon(enlace) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agente-adv-'));
  const config = { puerto: 0, origenes: [ORIGEN], impresora: { tipo: 'red', host: '127.0.0.1', puerto: 9 } };
  const a = crearAgente(config, { dirLlave: dir, enlace });
  await new Promise((r) => a.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${a.server.address().port}`;
  const llave = (await pedirCrudo(base, '/v1/emparejar', { metodo: 'POST' })).json.llave;
  return { a, base, llave, dir };
}

const b64 = (s) => Buffer.from(s).toString('base64');

test('ARREGLADO [PDV.SEG]: dos envíos SIMULTÁNEOS con el MISMO id imprimen UNA vez; el segundo dice «en curso»', async () => {
  const enlace = enlaceLento(150);
  const x = await agenteCon(enlace);
  try {
    const cuerpo = { id: 'ticket-1', datos: b64('TICKET\n') };
    const [r1, r2] = await Promise.all([
      pedirCrudo(x.base, '/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo }),
      pedirCrudo(x.base, '/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo }),
    ]);
    assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
    assert.equal([r1, r2].find((r) => r.status === 409).json.error, 'en_curso');
    assert.equal(enlace.recibidos.length, 1, 'el reintento no vuelve a imprimir ni a abrir la gaveta');
    // Control: el mismo id DESPUÉS de terminar sí se reconoce como repetido.
    const r3 = await pedirCrudo(x.base, '/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo });
    assert.equal(r3.json.repetido, true);
    assert.equal(enlace.recibidos.length, 1);
  } finally { await x.a.cerrar(); }
});

test('HALLAZGO: el «ya lo imprimí» sólo recuerda 200 ids: el 201 hace olvidar el primero y su reintento vuelve a imprimir', async () => {
  const enlace = enlaceLento(0);
  const x = await agenteCon(enlace);
  try {
    for (let i = 0; i <= 200; i++) await pedirCrudo(x.base, '/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo: { id: 'id-' + i, datos: b64('x') } });
    const r = await pedirCrudo(x.base, '/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo: { id: 'id-0', datos: b64('x') } });
    assert.equal(r.json.repetido, false);
    assert.equal(enlace.recibidos.length, 202);
  } finally { await x.a.cerrar(); }
});

test('ARREGLADO [PDV.SEG]: con un archivo de llave VACÍO, /v1/emparejar empareja y el programa sigue vivo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agente-adv-llave-'));
  fs.writeFileSync(path.join(dir, 'agente-caja.llave'), '   \n');
  const modulo = path.join(__dirname, 'agente-caja.js').replace(/\\/g, '/');
  const codigo = `
    const { crearAgente } = require(${JSON.stringify(modulo)});
    const enlace = { enviar: async () => {}, estado: () => ({ conectada: false, responde: false, byte: null, byteAt: null, error: null }), cerrar() {} };
    const a = crearAgente({ puerto: 0, origenes: [${JSON.stringify(ORIGEN)}], impresora: { tipo: 'red', host: '127.0.0.1', columnas: 42 } }, { dirLlave: ${JSON.stringify(dir)}, enlace });
    a.server.listen(0, '127.0.0.1', () => console.log('PUERTO ' + a.server.address().port));
  `;
  const hijo = spawn(process.execPath, ['-e', codigo], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  hijo.stderr.on('data', (d) => (err += d));
  const puerto = await new Promise((ok, mal) => {
    hijo.stdout.on('data', (d) => { const m = /PUERTO (\d+)/.exec(String(d)); if (m) ok(Number(m[1])); });
    hijo.on('exit', () => mal(new Error('salió antes de escuchar: ' + err)));
  });
  const base = `http://127.0.0.1:${puerto}`;
  // Control: el saludo funciona y dice «sin emparejar» (el archivo vacío cuenta como sin llave).
  const hola = await pedirCrudo(base, '/v1/hola');
  assert.equal(hola.json.emparejado, false);
  const salida = new Promise((ok) => hijo.on('exit', (c) => ok(c)));
  const par = await pedirCrudo(base, '/v1/emparejar', { metodo: 'POST' }).catch(() => null);
  const codigoSalida = await Promise.race([salida, espera(1500).then(() => 'sigue vivo')]);
  try {
    assert.equal(codigoSalida, 'sigue vivo', 'no muere: ' + err);
    assert.equal(par?.status, 200);
    assert.match(par.json.llave, /^[0-9a-f]{48}$/);
    assert.equal((await pedirCrudo(base, '/v1/hola')).json.emparejado, true);
    assert.equal((await pedirCrudo(base, '/v1/emparejar', { metodo: 'POST' })).status, 409, 'el segundo ya no se lleva la llave');
  } finally { hijo.kill(); }
});

test('CUBIERTO: JSON malformado, campos de otro tipo, id de 65, base64 basura y cuerpo de más de 256 KB no imprimen ni lo tumban', async () => {
  const enlace = enlaceLento(0);
  const x = await agenteCon(enlace);
  try {
    const env = (o) => pedirCrudo(x.base, '/v1/enviar', { metodo: 'POST', llave: x.llave, ...o });
    assert.equal((await env({ crudo: '{"id":' })).status, 400);
    assert.equal((await env({ crudo: 'null' })).status, 400);
    assert.equal((await env({ cuerpo: { id: 5, datos: b64('x') } })).status, 400);
    assert.equal((await env({ cuerpo: { id: 'a'.repeat(65), datos: b64('x') } })).status, 400);
    assert.equal((await env({ cuerpo: { id: 'z', datos: '%%%%' } })).status, 400);
    assert.equal((await env({ cuerpo: { id: { toString: 1 }, datos: [] } })).status, 400);
    await env({ cuerpo: { id: 'grande', datos: 'A'.repeat(300 * 1024) } }).catch(() => null);
    // Sigue vivo y sin haber impreso nada:
    assert.equal((await pedirCrudo(x.base, '/v1/hola')).status, 200);
    assert.equal(enlace.recibidos.length, 0);
  } finally { await x.a.cerrar(); }
});

test('CUBIERTO: si la impresora falla, el id NO queda como impreso y el reintento sí imprime', async () => {
  const enlace = enlaceLento(0);
  const x = await agenteCon(enlace);
  try {
    enlace.falla = true;
    const cuerpo = { id: 'reintento', datos: b64('x') };
    assert.equal((await pedirCrudo(x.base, '/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo })).status, 503);
    enlace.falla = false;
    const r = await pedirCrudo(x.base, '/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo });
    assert.equal(r.json.repetido, false);
    assert.equal(enlace.recibidos.length, 1);
  } finally { await x.a.cerrar(); }
});

test('HALLAZGO (diseño): /v1/enviar acepta CUALQUIER byte, incluido el pulso de la gaveta (ESC p): quien tenga la llave abre el cajón sin acto en el libro', async () => {
  const enlace = enlaceLento(0);
  const x = await agenteCon(enlace);
  try {
    const pulso = Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]).toString('base64');
    const r = await pedirCrudo(x.base, '/v1/enviar', { metodo: 'POST', llave: x.llave, cuerpo: { id: 'abre', datos: pulso } });
    assert.equal(r.status, 200);
    assert.deepEqual([...enlace.recibidos[0]], [0x1b, 0x70, 0x00, 0x19, 0xfa]);
  } finally { await x.a.cerrar(); }
});
