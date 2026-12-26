import { test, expect, type Page } from '@playwright/test';
import { prepararSesion, exigirQueNadaEscribio } from '../inventario-fisico/apoyo/servidor-falso';
import type { Persona } from '../inventario-fisico/apoyo/personas';

/**
 * `[MCP.71]` «Caja de la ruta» en Tienda › Cajas abiertas (`/tienda/cajas`, D-71.9): la encargada la abre sin ir a Kepler
 * (anexo TK §19). En Revisión sólo queda un aviso con liga.
 *
 * ⛔ Nivel `[C]`: `/api` está simulada; nada toca el servidor ni Kepler (ver `playwright.config.ts`). Mientras el código no
 * esté en producción se corre contra el front local: `SUITE_URL=http://localhost:4200 npx playwright test -c … caja-de-ruta`.
 */
// En una máquina sin el Chromium de Playwright: PW_CHANNEL=msedge usa el navegador instalado.
if (process.env.PW_CHANNEL) test.use({ channel: process.env.PW_CHANNEL });

const RUTA = '/tienda/cajas';
const REVISION = '/almacen/pedidos/revision';
const HOY = '2026-12-17';
const VER = 'PREVENTA_GUIAS_GESTIONAR';
const ENCARGADA: Persona = {
  nombre: 'Encargada con la clave', username: 'prueba.encargada', role_name: 'encargado_tienda', warehouse_code: '01',
  permissions: { [VER]: true, PREVENTA_ABRIR_CAJA_KEPLER: true }, porque: 'Es quien abre la caja y elige a la cajera (D-71.1).',
};
const SUPERVISOR: Persona = {
  nombre: 'Supervisor', username: 'prueba.supervisor', role_name: 'supervisor_tienda', warehouse_code: '01',
  permissions: { STORE_LIVE_VER: true }, porque: 'Ve el monitor de cajas, pero no abre (D-71.9).',
};
const CAJERA: Persona = {
  nombre: 'Cajera', username: 'prueba.cajera', role_name: 'cajero', warehouse_code: '01',
  permissions: { [VER]: true, PREVENTA_COBRAR_EN_KEPLER: true }, porque: 'Cobra, pero no abre (D-71.2).',
};

const cerrada = {
  branch: '01', branches: ['01'], register: 4, state: 'cerrada', opening: null, can_open: true, reasons: [],
  proposal: {
    cashiers: [
      { code: 'PRUEBA1', name: 'CAJERA DE PRUEBA UNO', recent: true }, { code: 'PRUEBA2', name: 'CAJERA DE PRUEBA DOS', recent: true },
      ...Array.from({ length: 120 }, (_, i) => ({ code: `OTRA${i}`, name: `PERSONA DEL CATALOGO ${i}`, recent: false })),
    ],
    cashier_code: 'PRUEBA1', shift: '01', fund: 500, cash_warn: 50000, cash_max: 60000,
  },
};
const abierta = {
  ...cerrada, state: 'abierta_hoy', can_open: false, reasons: ['La caja 4 ya está abierta hoy con la apertura 153'], proposal: null,
  opening: { number: 153, opened_on: HOY, opened_at: '07:01:09', cashier_code: 'PRUEBA1', cashier_name: 'CAJERA DE PRUEBA UNO' },
};
const abiertaDos = { ...abierta, opening: { ...abierta.opening, cashier_code: 'PRUEBA2', cashier_name: 'CAJERA DE PRUEBA DOS' } };
const deAyer = {
  ...abierta, state: 'abierta_otro_dia', opening: { ...abierta.opening, number: 152, opened_on: '2026-12-16' },
  reasons: ['La caja 4 tiene sin corte la apertura 152 del 16/12/2026: haz su corte en Kepler y vuelve a intentar'],
};

async function entrar(page: Page, persona: Persona, estados: unknown[], abrir?: { cuerpo?: unknown; cortar?: boolean; esperaMs?: number }, ruta = RUTA) {
  const bitacora = await prepararSesion(page, {
    persona,
    mocks: [{ cuando: /\/warehouse\/presale-review(\?|$)/, cuerpo: { today: HOY, pending: 0, truncated: false, scope: 'propios', data: [] } }],
    ignorar: [/\/api\/(?!warehouse\/presale-register)/],
  });
  const visto = { errores: [] as string[], preguntas: 0, aperturas: [] as Record<string, unknown>[] };
  await page.route('**/api/warehouse/presale-register**', async (route) => {
    if (route.request().method() !== 'POST') {
      const cuerpo = estados[Math.min(visto.preguntas++, estados.length - 1)];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cuerpo) });
    }
    visto.aperturas.push(route.request().postDataJSON());
    if (abrir?.esperaMs) await new Promise((r) => setTimeout(r, abrir.esperaMs));
    if (abrir?.cortar) return route.abort('connectionreset');
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(abrir?.cuerpo) });
  });
  page.on('pageerror', (e) => visto.errores.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') visto.errores.push(m.text()); });
  await page.goto(ruta);
  await expect(page.getByRole('heading', { name: ruta === RUTA ? 'Cajas abiertas' : 'Revisión de pedidos' })).toBeVisible({ timeout: 30_000 });
  return { bitacora, visto };
}
const panel = (page: Page) => page.locator('app-caja-de-ruta');
const foto = (page: Page, n: string) => page.screenshot({ path: `${__dirname}/.resultados/fotos/caja-${n}.png`, fullPage: true });
const ABIERTA = { status: 'abierta', branch: '01', register: 4, opening: 153, cashier_code: 'PRUEBA1', opened_at: '07:01:09' };

const aviso = (page: Page) => page.locator('app-aviso-caja-ruta');

test('NEGATIVA · en Revisión, quien cobra pero no abre no ve el aviso ni pregunta', async ({ page }) => {
  const { visto, bitacora } = await entrar(page, CAJERA, [cerrada], undefined, REVISION);
  await expect(aviso(page)).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
  expect(visto.preguntas).toBe(0);
  exigirQueNadaEscribio(bitacora);
});

for (const [nombre, size, esquema] of [['escritorio', { width: 1366, height: 768 }, 'light'], ['telefono', { width: 390, height: 844 }, 'light'], ['oscuro', { width: 1366, height: 768 }, 'dark']] as const) {
  test(`cerrada · ${nombre}: se lee entera, sin desplazamiento de lado`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ colorScheme: esquema });
    await entrar(page, ENCARGADA, [cerrada]);
    if (esquema === 'dark') await page.evaluate(() => document.documentElement.classList.add('dark', 'app-dark', 'p-dark'));
    await expect(panel(page).getByText('Fondo que le entregas: $500.00')).toBeVisible();
    await expect(panel(page).getByText('CAJERA DE PRUEBA UNO · PRUEBA1')).toBeVisible();
    await foto(page, `cerrada-${nombre}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

test('abre: busca a otra cajera, confirma y doble clic manda UNA', async ({ page }) => {
  const { visto } = await entrar(page, ENCARGADA, [cerrada, abiertaDos], { cuerpo: ABIERTA, esperaMs: 400 });
  await panel(page).locator('p-select').click();
  await page.keyboard.type('prueba dos');
  await foto(page, 'buscar');
  await page.getByRole('option', { name: /PRUEBA DOS/ }).click();
  await panel(page).getByRole('button', { name: 'Abrir caja 4' }).click();
  const dialogo = page.locator('[role=alertdialog][aria-modal=true]');
  await expect(dialogo).toContainText('CAJERA DE PRUEBA DOS');
  await expect(dialogo).toContainText('$500.00');
  await expect(dialogo.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await foto(page, 'confirmar');
  await dialogo.getByRole('button', { name: 'Sí, abrir caja' }).dblclick();
  await expect(panel(page).getByText('Abierta', { exact: true })).toBeVisible();
  await expect(panel(page).getByText(/desde las 07:01/)).toBeVisible();
  await foto(page, 'abierta');
  expect(visto.errores.filter((e) => !/WebSocket|AlertsSocket|status of 403/.test(e))).toEqual([]); // el socket y /api simulada, ajenos
  await expect(page.getByText('Algo falló en esta pantalla')).toHaveCount(0);
  expect(visto.aperturas).toHaveLength(1);
  expect(visto.aperturas[0]).toMatchObject({ branch: '01', register: 4, cashier_code: 'PRUEBA2', shift: '01', fund: 500, cash_warn: 50000, cash_max: 60000 });
});

test('los límites se teclean en el panel sin que la pantalla se lleve las teclas', async ({ page }) => {
  await entrar(page, ENCARGADA, [cerrada]);
  const maximo = panel(page).getByLabel('Máximo en caja');
  await maximo.fill('');
  await maximo.pressSequentially('45,000');
  await expect(maximo).toHaveValue('45,000');
  await expect(panel(page).getByText('El aviso de retiro no puede ser mayor')).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Abrir caja 4' })).toBeDisabled();
  await foto(page, 'falta');
});

test('se corta la red al abrir: no afirma que no se abrió', async ({ page }) => {
  await entrar(page, ENCARGADA, [cerrada], { cortar: true });
  await panel(page).getByRole('button', { name: 'Abrir caja 4' }).click();
  await page.getByRole('button', { name: 'Sí, abrir caja' }).click();
  await expect(panel(page).getByText('No se sabe si la caja quedó abierta').last()).toBeVisible();
  await expect(panel(page).getByRole('button', { name: /^Abrir/ })).toHaveCount(0);
  await foto(page, 'duda');
});

test('la de ayer sin corte: dice qué hacer y no ofrece abrir', async ({ page }) => {
  await entrar(page, ENCARGADA, [deAyer]);
  await expect(panel(page).getByText('Falta el corte del 16 dic')).toBeVisible();
  await expect(panel(page).getByRole('button', { name: /Abrir/ })).toHaveCount(0);
  await foto(page, 'de-ayer');
});

test('varias sucursales: se elige por nombre', async ({ page }) => {
  await entrar(page, ENCARGADA, [{ ...cerrada, branch: null, branches: ['01', '05'], register: null, state: 'sin_caja', can_open: false, proposal: null, reasons: ['Elige la sucursal'] }, cerrada]);
  await panel(page).locator('p-select').click();
  await foto(page, 'sucursal');
  await page.getByRole('option', { name: 'Padre Hidalgo' }).click();
  await expect(panel(page).getByRole('button', { name: 'Abrir caja 4' })).toBeVisible();
  await foto(page, 'sucursal-elegida');
});

test('NEGATIVA · quien sólo ve el monitor no ve el panel ni pregunta', async ({ page }) => {
  const { visto, bitacora } = await entrar(page, SUPERVISOR, [cerrada]);
  await expect(panel(page)).toHaveCount(0);
  expect(visto.preguntas).toBe(0);
  exigirQueNadaEscribio(bitacora);
});

test('en Revisión, la caja cerrada se avisa y «Abrirla» lleva a Cajas abiertas', async ({ page }) => {
  await entrar(page, ENCARGADA, [cerrada], undefined, REVISION);
  await expect(panel(page)).toHaveCount(0);
  await expect(aviso(page)).toContainText('La caja de la ruta está cerrada');
  await foto(page, 'aviso-revision');
  await aviso(page).getByRole('link', { name: 'Abrirla' }).click();
  await expect(page).toHaveURL(/\/tienda\/cajas$/);
  await expect(panel(page).getByRole('button', { name: 'Abrir caja 4' })).toBeVisible();
});

test('en Revisión, con la caja abierta hoy no hay aviso', async ({ page }) => {
  const { visto } = await entrar(page, ENCARGADA, [abierta], undefined, REVISION);
  await expect.poll(() => visto.preguntas).toBeGreaterThan(0);
  await expect(aviso(page).locator('p')).toHaveCount(0);
});

test('a media apertura, salir pregunta; quedarse no pierde el resultado', async ({ page }) => {
  await entrar(page, ENCARGADA, [cerrada, abierta], { cuerpo: ABIERTA, esperaMs: 1500 });
  await panel(page).getByRole('button', { name: 'Abrir caja 4' }).click();
  await page.getByRole('button', { name: 'Sí, abrir caja' }).click();
  await expect(page.locator('[role=alertdialog][aria-modal=true]')).toHaveCount(0);
  const pregunta = new Promise<string>((ok) => page.once('dialog', (d) => { ok(d.message()); void d.dismiss(); }));
  await page.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, REVISION);
  expect(await pregunta).toContain('Se está abriendo la caja en Kepler');
  await expect(panel(page).getByText('Abierta', { exact: true })).toBeVisible();
});
