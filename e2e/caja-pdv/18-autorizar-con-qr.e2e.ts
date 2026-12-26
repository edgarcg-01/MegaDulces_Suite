import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { claveDeLlave, codigoFirmado, mensajeDeCodigo } from '../../libs/contracts/src/pos/autorizacion-caja';
import { PALETA, SUC, mx } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, aviso, contar, escanear, filas, leerLibro, prepararCaja, sinFugas, teclear, total, type Sim } from './apoyo/simulador';

/**
 * `[PDV.QR]` DH — La encargada autoriza en la caja con el QR de su teléfono; el PIN es el respaldo. El teléfono es una llave
 * P-256 creada aquí y el código se TECLEA letra por letra, como lo manda el lector. La central la contesta la prueba; sin
 * central, la caja comprueba la firma sola.
 */
const par = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = par.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
const cruda = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
const KEY = claveDeLlave(createHash('sha256').update(cruda).digest());
const codigo = (ms = Date.now()): string => {
  const m = mensajeDeCodigo(KEY, ms, randomBytes(4));
  return codigoFirmado(m, sign('sha256', Buffer.from(m), { key: par.privateKey, dsaEncoding: 'ieee-p1363' }));
};

let sim: Sim;
test.afterEach(() => sinFugas(sim));
test.beforeEach(async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  sim.autorizan = { llaves: [{ key_code: KEY, public_key: cruda.toString('base64'), username: 'ENCARGADA', nombre: 'Rosa Prueba' }], hay_pin: true };
  sim.autoriza = (p) => ({ ok: true, id: p.id, metodo: p.codigo ? 'qr' : 'pin', username: 'ENCARGADA', nombre: 'Rosa Prueba' });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
  sim.pedidas.length = 0; // la apertura también se autorizó: aquí se cuenta lo de cada prueba
});

/** El lector: tecla por tecla y Enter. */
async function lector(page: Page, texto: string) {
  await page.keyboard.type(texto);
  await page.keyboard.press('Enter');
}
async function pedirCancelar(page: Page) {
  await escanear(page, PALETA.clave);
  await expect(total(page)).toHaveText(mx(7.5));
  await page.keyboard.press('Control+Delete');
  await expect(page.getByText('Pide supervisor')).toBeVisible();
  await page.keyboard.press('1');
  await expect(page.getByText('Quien autoriza pasa el QR de su teléfono por el lector.')).toBeVisible();
}
const ultimo = async (page: Page) => (await leerLibro(page)).at(-1)!;

test('el QR autoriza cancelar: se dice quién fue, y el libro lleva su usuario y el folio de la autorización', async ({ page }) => {
  await pedirCancelar(page);
  const c = codigo();
  await lector(page, c);
  await expect(aviso(page)).toHaveText('Ticket cancelado con autorización. Autorizó Rosa Prueba.');
  expect(sim.pedidas).toHaveLength(1);
  expect(sim.pedidas[0]).toMatchObject({ warehouse_code: SUC, acto: 'cancelar', codigo: c });
  expect(sim.pedidas[0].pin).toBeUndefined();
  const e = await ultimo(page);
  expect([e.kind, e.authorized_by, e.payload.autorizacion, e.payload.autorizacion_id]).toEqual(['ticket_cancelado', 'ENCARGADA', 'qr', sim.pedidas[0].id]);
});

test('NEGATIVA: un código rechazado no hace nada, dice por qué, y el siguiente sí pasa', async ({ page }) => {
  await pedirCancelar(page);
  const bueno = sim.autoriza;
  sim.autoriza = () => ({ ok: false, motivo: 'vencido', mensaje: 'Ese código ya venció. Pasa el que está ahora en el teléfono.' });
  await lector(page, codigo());
  await expect(aviso(page)).toHaveText('Ese código ya venció. Pasa el que está ahora en el teléfono.');
  await expect(page.getByText('Pide supervisor')).toBeVisible();
  expect(await filas(page)).toHaveLength(1); // el panel tapa el total: el renglón sigue en el ticket
  expect((await ultimo(page)).kind).toBe('turno_abierto');
  sim.autoriza = bueno;
  await lector(page, codigo());
  await expect(aviso(page)).toContainText('Ticket cancelado con autorización.');
});

test('sin conexión, la caja comprueba la firma sola; el mismo código no pasa dos veces', async ({ page }) => {
  await pedirCancelar(page);
  sim.autoriza = 'caida';
  const c = codigo();
  await lector(page, c);
  await expect(aviso(page)).toContainText('Autorizó Rosa Prueba.');
  const e = await ultimo(page);
  expect([e.authorized_by, e.payload.autorizacion, e.payload.codigo_autorizacion]).toEqual(['ENCARGADA', 'qr_sin_red', c]);

  await pedirCancelar(page);
  await lector(page, c);
  await expect(aviso(page)).toHaveText('Ese código ya se usó. Espera el siguiente en el teléfono.');
  await lector(page, codigo(Date.now() - 120_000));
  await expect(aviso(page)).toContainText('Ese código ya venció.');
  await page.keyboard.press('Escape');
  await expect(total(page)).toHaveText(mx(7.5));
});

test('el PIN de respaldo también dice quién; sin conexión pasa, pero queda sin comprobar', async ({ page }) => {
  await pedirCancelar(page);
  await teclear(page, '482915', 'Enter');
  await expect(aviso(page)).toContainText('Autorizó Rosa Prueba.');
  expect((await ultimo(page)).payload.autorizacion).toBe('pin');

  await pedirCancelar(page);
  sim.autoriza = 'caida';
  await teclear(page, '482915', 'Enter');
  await expect(aviso(page)).toHaveText('Ticket cancelado con autorización.');
  const e = await ultimo(page);
  expect([e.authorized_by, e.payload.autorizacion, e.payload.autorizacion_motivo]).toEqual([null, 'pin_sin_validar', 'sin_red']);
});

test('el retiro lo recibe quien pasa su QR', async ({ page }) => {
  await page.keyboard.press('F8');
  await contar(page, { '200': 0, '500': 1 }, false);
  await expect(page.getByText('Quien recibe pasa el QR de su teléfono por el lector.')).toBeVisible();
  await lector(page, codigo());
  await expect.poll(async () => (await ultimo(page)).kind).toBe('retiro');
  const e = await ultimo(page);
  expect([e.authorized_by, e.payload.autorizacion]).toEqual(['ENCARGADA', 'qr']);
  expect(sim.pedidas.at(-1)!.acto).toBe('retiro');
});
