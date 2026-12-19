import { test, expect, type Page } from '@playwright/test';
import { prepararSesion, exigirQueNadaEscribio } from '../inventario-fisico/apoyo/servidor-falso';
import type { Persona } from '../inventario-fisico/apoyo/personas';

/**
 * `[MCP.71] F2b` «Corte del turno» en Tienda › Cajas abiertas: con la caja de la ruta abierta, la encargada revisa si cuadra
 * antes de cortar en Kepler (anexo TK §22). No escribe nada.
 *
 * ⛔ Nivel `[C]`: `/api` está simulada; nada toca el servidor ni Kepler. Contra el front local:
 * `SUITE_URL=http://localhost:4200 PW_CHANNEL=msedge npx playwright test -c e2e/cobrar-kepler/playwright.config.ts corte-de-ruta`.
 */
if (process.env.PW_CHANNEL) test.use({ channel: process.env.PW_CHANNEL });

const RUTA = '/tienda/cajas';
const HOY = '2026-12-17';
const ENCARGADA: Persona = {
  nombre: 'Encargada con la clave', username: 'prueba.encargada', role_name: 'encargado_tienda', warehouse_code: '01',
  permissions: { PREVENTA_GUIAS_GESTIONAR: true, PREVENTA_ABRIR_CAJA_KEPLER: true }, porque: 'Es quien abre la caja y revisa el corte.',
};

const abierta = {
  branch: '01', branches: ['01'], register: 4, state: 'abierta_hoy', can_open: false, proposal: null,
  reasons: ['La caja 4 ya está abierta hoy con la apertura 153'],
  opening: { number: 153, opened_on: HOY, opened_at: '07:01:09', cashier_code: 'PRUEBA1', cashier_name: 'CAJERA DE PRUEBA UNO' },
};
const base = {
  branch: '01', branches: ['01'], register: 4, state: 'abierta_hoy',
  opening: { ...abierta.opening, shift: '01' },
  tickets: { count: 38, total: 41250.5, without_form: 0, cancelled: 0 },
  credit_notes: { count: 1, total: 250 },
  fund: { amount: 500, source: 'opening' },
  kepler_cut_amount: null,
};
const faltan = {
  ...base,
  lines: [
    { form: 'cash', expected: 35750.5, counted: 35730.5, difference: -20 },
    { form: 'card', expected: 4300, counted: 4300, difference: 0 },
    { form: 'transfer', expected: 1200, counted: 1200, difference: 0 },
  ],
  withdrawals: { kepler: 30000, counted: 30000, unverified: 0 },
  count: { captured_at: `${HOY}T20:01:00Z`, captured_by: 'prueba.cajera', drawer: 5730.5 },
  verdict: { measured: true, difference: -20, reason: null },
  reasons: ['Haz el corte en Kepler'],
};
const cuadra = {
  ...faltan,
  lines: faltan.lines.map((l) => (l.form === 'cash' ? { ...l, counted: 35750.5, difference: 0 } : l)),
  count: { ...faltan.count, drawer: 5750.5 },
  verdict: { measured: true, difference: 0, reason: null },
};
const sinConteo = {
  ...base,
  lines: faltan.lines.map((l) => ({ ...l, counted: null, difference: null })),
  withdrawals: { kepler: 30000, counted: 20000, unverified: 10000 },
  count: null, fund: { amount: 500, source: 'branch' },
  verdict: { measured: false, difference: null, reason: 'Pide a la cajera que cuente su caja en Arqueo' },
  reasons: ['Haz el corte en Kepler', 'Pide a la cajera que cuente su caja en Arqueo'],
};

async function entrar(page: Page, corte: unknown) {
  const bitacora = await prepararSesion(page, { persona: ENCARGADA, ignorar: [/\/api\/(?!warehouse\/presale-register)/] });
  const visto = { errores: [] as string[], cortes: 0 };
  await page.route('**/api/warehouse/presale-register**', async (route) => {
    if (route.request().method() !== 'GET') return route.abort('failed');
    if (/\/presale-register\/cut/.test(route.request().url())) {
      visto.cortes++;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(corte) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(abierta) });
  });
  page.on('pageerror', (e) => visto.errores.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') visto.errores.push(m.text()); });
  await page.goto(RUTA);
  await expect(page.getByRole('heading', { name: 'Cajas abiertas' })).toBeVisible({ timeout: 30_000 });
  return { bitacora, visto };
}
const panel = (page: Page) => page.locator('app-caja-de-ruta');
const foto = (page: Page, n: string) => page.screenshot({ path: `${__dirname}/.resultados/fotos/corte-${n}.png`, fullPage: true });
const sinLado = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [nombre, size, esquema] of [['escritorio', { width: 1366, height: 768 }, 'light'], ['telefono', { width: 390, height: 844 }, 'light'], ['oscuro', { width: 1366, height: 768 }, 'dark']] as const) {
  test(`faltan · ${nombre}: arriba cuánto falta, abajo por forma de pago, sin desplazamiento de lado`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ colorScheme: esquema });
    const { bitacora, visto } = await entrar(page, faltan);
    if (esquema === 'dark') await page.evaluate(() => document.documentElement.classList.add('dark', 'app-dark', 'p-dark'));
    // A pedido: hasta que la encargada lo abre, nadie le pregunta a Kepler por el corte.
    await expect(panel(page).getByRole('button', { name: 'Revisar corte' })).toBeVisible();
    expect(visto.cortes).toBe(0);
    await panel(page).getByRole('button', { name: 'Revisar corte' }).click();
    await expect(panel(page).getByText('Faltan $20.00 en efectivo')).toBeVisible();
    await expect(panel(page).getByText('La cajera contó $35,730.50 de $35,750.50 esperados en efectivo.')).toBeVisible();
    await expect(panel(page).getByText('Haz el corte en Kepler')).toBeVisible();
    await foto(page, `faltan-${nombre}`);
    expect(await sinLado(page)).toBeLessThanOrEqual(0);
    expect(visto.cortes).toBe(1);
    exigirQueNadaEscribio(bitacora);
  });
}

test('cuadra: lo dice con palabra e icono', async ({ page }) => {
  await entrar(page, cuadra);
  await panel(page).getByRole('button', { name: 'Revisar corte' }).click();
  await expect(panel(page).getByText('Cuadra el efectivo')).toBeVisible();
  await foto(page, 'cuadra');
});

test('sin conteo de la cajera: no pinta ceros y dice qué hacer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { bitacora } = await entrar(page, sinConteo);
  await panel(page).getByRole('button', { name: 'Revisar corte' }).click();
  await expect(panel(page).getByText('Sin comparar')).toBeVisible();
  await expect(panel(page).getByText('Retiros sin contar en Arqueo: $10,000.00 de $30,000.00')).toBeVisible();
  await expect(panel(page).locator('app-corte-de-ruta')).not.toContainText('$0.00');
  await foto(page, 'sin-conteo-telefono');
  expect(await sinLado(page)).toBeLessThanOrEqual(0);
  exigirQueNadaEscribio(bitacora);
});
