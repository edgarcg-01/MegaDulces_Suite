import { test, expect, type Page } from '@playwright/test';
import { AGUA, PALETA, SUC } from './apoyo/catalogo';
import { aCobro, abrirCaja, aviso, conectarGaveta, contar, escanear, hallazgo, leerLibro, prepararCaja, registrarCaja, sinFugas, teclear, type Sim } from './apoyo/simulador';

/**
 * Caso 8: la gaveta por el programa de la caja. La «gaveta» es del simulador: se abre con el pulso ESC p que llega a
 * `/v1/enviar`, la prueba la cierra (`sim.agente.abierta = false`) y su sensor se puede descomponer: `mudo` (no avisa) o
 * en corto (se queda en «abierta»). Cada caso mira la cabecera, el aviso, el botón Cobrar y el libro.
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));

const cabecera = (page: Page) => page.locator('.cj-head');
const cobrar = (page: Page) => page.getByRole('button', { name: /Cobrar/ });
const gavetas = async (page: Page) => (await leerLibro(page)).filter((e) => e.kind === 'gaveta_abierta' || e.kind === 'gaveta_sensor').map((e) => e.kind === 'gaveta_sensor' ? `sensor:${e.payload.estado}${e.payload.causa ? ':' + e.payload.causa : ''}` : e.payload.motivo + (e.payload.orden ? '(orden)' : ''));
const cerrar = async (page: Page) => { sim!.agente.abierta = false; await expect(cabecera(page).getByText('Gaveta cerrada')).toBeVisible(); };

/** Caja registrada, gaveta conectada (sensor que avisa) y cerrada, turno abierto con $500 y la gaveta cerrada otra vez. */
async function lista(page: Page): Promise<void> {
  await abrirCaja(page);
  await registrarCaja(page);
  await conectarGaveta(page);
  await expect(aviso(page)).toHaveText('Gaveta conectada: se abrió para calibrarla, ciérrala para cobrar. Se abre sola al cobrar en efectivo, y abierta no deja cobrar.');
  await expect(cabecera(page).getByText('Gaveta abierta: ciérrala para cobrar')).toBeVisible();
  await cerrar(page);
  await contar(page, { '500': 1 });
  await expect(page.getByText('Turno abierto con $500.00 de fondo. Escanea el primer producto.')).toBeVisible();
  // Abrir el turno abre la gaveta (para meter el fondo).
  await expect(cabecera(page).getByText('Gaveta abierta: ciérrala para cobrar')).toBeVisible();
  await cerrar(page);
}

test('sensor que avisa: calibra, cada apertura va al libro con su motivo, abierta bloquea Cobrar, y con tarjeta no se abre', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await lista(page);
  expect(sim.agente.pulsos).toBe(2);
  await page.getByRole('button', { name: /Turno y equipo/ }).click();
  await expect(page.getByRole('menu')).toContainText('Gaveta conectada');
  await expect(page.getByRole('menu')).toContainText('Programa de la caja 1.2.0-e2e · impresora contesta');
  await page.keyboard.press('Escape');

  // Alguien la abre con la llave: sin orden de la caja. Con el ticket listo, Cobrar no se puede.
  await escanear(page, PALETA.clave);
  sim.agente.abierta = true;
  await expect(page.locator('.cj-panel [role=alert]')).toHaveText('Cierra la gaveta para cobrar.');
  await expect(cobrar(page)).toBeDisabled();
  await teclear(page, '10', 'F12');
  await expect(aviso(page)).toHaveText('Cierra la gaveta para cobrar.');
  expect((await leerLibro(page)).some((e) => e.kind === 'ticket_cerrado')).toBe(false);
  await cerrar(page);
  await expect(cobrar(page)).toBeEnabled();

  // Efectivo: el pulso sale al cerrar el ticket y la gaveta se abre.
  await teclear(page, '10', 'F12');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  await expect.poll(() => sim!.agente.pulsos).toBe(3);
  await expect(page.locator('.cj-panel').getByText('Entrega el cambio y cierra la gaveta')).toBeVisible();
  await cerrar(page);

  // CONTROL: con tarjeta no hay nada que guardar: no hay pulso.
  await escanear(page, AGUA.clave);
  await aCobro(page);
  await page.keyboard.press('F3');
  await teclear(page, '998877', 'Enter');
  await expect(page.locator('.cj-box-ok .cj-lbl')).toHaveText('Cobrado con tarjeta de débito');
  await page.waitForTimeout(1000);
  expect(sim.agente.pulsos).toBe(3);

  expect(await gavetas(page)).toEqual(['calibracion', 'apertura_turno', 'sin_orden', 'cobro_efectivo']);
});

test('sin sensor (el cable no avisa): lo dice fijo, lo anota (G3), sigue abriendo al cobrar, y «Volver a conectar» lo restablece', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC, agente: { sensor: 'mudo' } });
  await abrirCaja(page);
  await registrarCaja(page);
  await conectarGaveta(page);
  await expect(aviso(page)).toHaveText('La gaveta no avisó al abrirse. Si estaba abierta, ciérrala y vuelve a conectar; si no, revisa su cable a la impresora. Mientras, la caja la sigue abriendo al cobrar.', { timeout: 15_000 });
  await expect(cabecera(page).getByText('Gaveta sin sensor: revisa su cable a la impresora')).toBeVisible();
  await contar(page, { '500': 1 });
  await escanear(page, PALETA.clave);
  // Sin sensor la caja no puede saber si está abierta: no bloquea Cobrar.
  await expect(cobrar(page)).toBeEnabled();
  const antes = sim.agente.pulsos;
  await teclear(page, '10', 'F12');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  await expect.poll(() => sim!.agente.pulsos, { message: 'sin sensor la caja sigue abriendo la gaveta al cobrar' }).toBe(antes + 1);

  // Se arregla el cable y se vuelve a conectar desde el menú.
  sim.agente.sensor = 'avisa';
  await conectarGaveta(page);
  await expect(cabecera(page).getByText('Gaveta abierta: ciérrala para cobrar')).toBeVisible({ timeout: 15_000 });
  await expect(cabecera(page).getByText('Gaveta sin sensor')).toHaveCount(0);
  await expect.poll(() => gavetas(page)).toContain('sensor:restablecido');
  expect((await gavetas(page)).filter((g) => g.startsWith('sensor:'))).toEqual(['sensor:caido:calibracion', 'sensor:restablecido']);
});

test('R9: un sensor en corto deja la gaveta «abierta»; a los 30 s, y no antes, «Ya está cerrada» destraba Cobrar y queda anotado «declarado»', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await page.clock.install();
  await lista(page);
  await escanear(page, PALETA.clave);
  await teclear(page, '10', 'F12');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  // Se abrió con el cobro y el sensor ya no regresa a «cerrada» (corto).
  sim.agente.sensor = 'corto';
  await expect(cabecera(page).getByText('Gaveta abierta: ciérrala para cobrar')).toBeVisible();
  await escanear(page, AGUA.clave);
  await expect(cobrar(page)).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Ya está cerrada' })).toHaveCount(0);
  // CONTROL: a los 25 s todavía no se ofrece.
  await page.clock.fastForward(25_000);
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: 'Ya está cerrada' })).toHaveCount(0);
  await page.clock.fastForward(6_000);
  await expect(page.getByRole('button', { name: 'Ya está cerrada' })).toBeVisible();
  await expect(aviso(page)).toHaveText('La gaveta lleva 30 segundos abierta: ciérrala.');
  await page.getByRole('button', { name: 'Ya está cerrada' }).click();
  await expect(aviso(page)).toHaveText('La caja sigue sin sensor de gaveta; quedó anotado. Avisa a Sistemas para revisar su cable.');
  await expect(cabecera(page).getByText('Gaveta sin sensor: revisa su cable a la impresora')).toBeVisible();
  await expect(cobrar(page)).toBeEnabled();
  await expect.poll(() => gavetas(page)).toContain('sensor:caido:declarado');
  // Y se cobra: el pulso sigue saliendo.
  const antes = sim.agente.pulsos;
  await teclear(page, '20', 'F12');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  await expect.poll(() => sim!.agente.pulsos).toBe(antes + 1);
});

test('R5 y R6: la orden de abrir que no llega a la impresora se dice, no se cuenta contra el sensor y no queda vigente', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await lista(page);
  sim.agente.fallaEnvio = 503;
  for (const codigo of [PALETA.clave, AGUA.clave]) {
    await escanear(page, codigo);
    await teclear(page, '20', 'F12');
    await expect(aviso(page)).toHaveText('No se abrió la gaveta. La impresora no contestó. Revisa que esté prendida y con su cable de red.');
    await expect(page.locator('.cj-box-ok')).toBeVisible();
  }
  // G1 revisa a los 3.5 s; dos órdenes que no llegaron NO son «el sensor no confirma».
  await page.waitForTimeout(4500);
  await expect(cabecera(page).getByText('Gaveta sin sensor')).toHaveCount(0);
  // Abrirla con la llave justo después de la orden fallida es «sin orden», no «cobro en efectivo».
  sim.agente.abierta = true;
  await expect(cabecera(page).getByText('Gaveta abierta: ciérrala para cobrar')).toBeVisible();
  await expect.poll(() => gavetas(page)).toEqual(['calibracion', 'apertura_turno', 'sin_orden']);
});

test('R6 al conectar: si el pulso de calibrar no llega, lo dice y NO declara «sin sensor»', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC, agente: { fallaEnvio: 503 } });
  await abrirCaja(page);
  await registrarCaja(page);
  await conectarGaveta(page);
  await expect(aviso(page)).toHaveText('No se pudo abrir la gaveta para conectarla. La impresora no contestó. Revisa que esté prendida y con su cable de red.');
  await expect(cabecera(page).getByText('Gaveta sin sensor')).toHaveCount(0);
  await page.getByRole('button', { name: /Turno y equipo/ }).click();
  await expect(page.getByRole('menuitem', { name: /^Conectar gaveta/ })).toBeVisible();
  expect(await gavetas(page)).toEqual([]);
});

test('G1: el sensor deja de ver DOS aperturas que la caja mandó → «sin sensor» y al libro (no_confirma); una sola no basta', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await lista(page);
  sim.agente.sensor = 'mudo';
  await escanear(page, PALETA.clave);
  await teclear(page, '10', 'F12');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  await page.waitForTimeout(4500);
  // CONTROL: una apertura que no se vio puede ser un cajón trabado; todavía no se declara.
  await expect(cabecera(page).getByText('Gaveta sin sensor')).toHaveCount(0);
  await escanear(page, AGUA.clave);
  await teclear(page, '20', 'F12');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  await expect(cabecera(page).getByText('Gaveta sin sensor: revisa su cable a la impresora')).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => gavetas(page)).toContain('sensor:caido:no_confirma');
});

test('el programa de la caja emparejado con otro navegador: lo dice y no finge la gaveta', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC, agente: { llave: 'LLAVE-DE-OTRO-NAVEGADOR' } });
  await abrirCaja(page);
  await conectarGaveta(page);
  await expect(aviso(page)).toHaveText('El programa de la caja de esta computadora está emparejado con otro navegador. Pide a Sistemas que lo vuelva a emparejar.');
  await expect(cabecera(page).getByText(/Gaveta (abierta|cerrada)/)).toHaveCount(0);
  expect(sim.agente.pulsos).toBe(0);
});

test('HALLAZGO: sin Web Serial (la Suite por http en el nodo de la LAN, o Firefox) la caja dice «este navegador no la maneja» y nunca busca el programa de la caja, aunque esté instalado', async ({ page, context }) => {
  // Medido el 2026-12-18 corriendo esta batería contra http://192.168.0.222:30080: F9 y la gaveta se quedaban sin
  // programa. `soportado` = Web Serial || programa «listo»; el programa sólo se busca si ya se emparejó, y emparejarse
  // pasa por «Conectar gaveta», que sólo sale si `soportado`. Sin Web Serial, el huevo y la gallina: nunca se empareja.
  // Aquí se reproduce en cualquier base quitándole Web Serial al navegador (lo que hace http en una IP de la LAN).
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'serial', { get: () => undefined, configurable: true }); });
  await abrirCaja(page);
  await page.getByRole('button', { name: /Turno y equipo/ }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const ofreceConectar = await menu.getByRole('menuitem', { name: /Conectar gaveta/ }).count();
  const diceQueNoLaManeja = (await menu.innerText()).includes('este navegador no la maneja');
  const preguntoAlPrograma = sim.vistas.some((v) => v.includes('agente/v1/hola'));
  await hallazgo(async () => {
    expect({ ofreceConectar, diceQueNoLaManeja, preguntoAlPrograma }).toEqual({ ofreceConectar: 1, diceQueNoLaManeja: false, preguntoAlPrograma: true });
  });
});
