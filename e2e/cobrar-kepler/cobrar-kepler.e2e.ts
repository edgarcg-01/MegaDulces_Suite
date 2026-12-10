import { test, expect, type Page } from '@playwright/test';
import { prepararSesion, exigirQueNadaEscribio, type Bitacora } from '../inventario-fisico/apoyo/servidor-falso';
import type { Persona } from '../inventario-fisico/apoyo/personas';

/**
 * `[MCP.40.4.1]` «Cobrar en Kepler» en `/almacen/pedidos/revision`, con el componente REAL del bundle de producción.
 *
 * Lo que una cajera sin capacitación tiene que poder leer y hacer antes del canario:
 *   · sólo quien tiene la clave ve el panel (y sin ella ni se le pregunta al servidor);
 *   · «listo» dice cuánto, con impuestos, en qué sucursal y caja, y qué renglones;
 *   · cobrar pide confirmación, y dos toques escriben UNA vez;
 *   · lo que no se puede dice TODOS los motivos y no ofrece cobrar;
 *   · un pedido ya cobrado no ofrece cobrar otra vez;
 *   · si la respuesta se pierde, la pantalla NO afirma que no se cobró.
 *
 * ⛔ Nivel `[C]`: `/api` está simulada. Nada de esto toca el servidor ni Kepler (ver `playwright.config.ts`).
 */

const RUTA = '/almacen/pedidos/revision?pedido=o-rev';
const HOY = new Date().toISOString().slice(0, 10);

const CLAVE_CAJA = 'PREVENTA_GUIAS_GESTIONAR';
const CLAVE_COBRAR = 'PREVENTA_COBRAR_EN_KEPLER';

/** La cajera de la caja 4 de Padre Hidalgo, con la clave de cobrar. */
const CAJERA: Persona = {
  nombre: 'Cajera con la clave', username: 'prueba.cajera', role_name: 'cajero', warehouse_code: '01',
  permissions: { [CLAVE_CAJA]: true, [CLAVE_COBRAR]: true },
  porque: 'Es quien revisa y cobra en la 01 (D15).',
};
/** Cualquier otro cajero: entra a Revisión, pero la clave de cobrar no se le repartió. */
const CAJERA_SIN_CLAVE: Persona = {
  nombre: 'Cajera sin la clave', username: 'prueba.cajera2', role_name: 'cajero', warehouse_code: '02',
  permissions: { [CLAVE_CAJA]: true },
  porque: 'Los 28 cajeros tienen la clave de la caja; la de cobrar en Kepler es aparte.',
};

const PEDIDO = {
  order_id: 'o-rev', code: 'PD-2026-03010', customer_name: 'ABARROTES CARMELITA', seller_name: 'Vendedor PH',
  warehouse_name: 'Padre Hidalgo', requested_delivery_date: HOY, lines: 2, total: 1430.39,
  finished: { user_id: 's1', name: 'Juan Surtidor', at: `${HOY}T15:00:00.000Z` },
  pick_outcome: 'completo', state: 'revisado',
  reviewed: { user_id: 'c1', name: 'Prueba Cajera', at: `${HOY}T15:20:00.000Z` },
  group_code: null, instructions: null,
};
const BANDEJA = { today: HOY, pending: 0, truncated: false, scope: 'propios', data: [PEDIDO] };
const DETALLE = {
  order: PEDIDO,
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'PALETA PAYASO GRANDE', sku: '44340', unit: 'CJA', factor: 24, ordered: 2, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'CHICLE MOTITA', sku: '10449', unit: null, factor: null, ordered: 3, picked: 3, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
  ],
};

const previa = (p: Record<string, unknown> = {}) => ({
  order_id: 'o-rev', order_code: 'PD-2026-03010', can_write: true, reasons: [], branch: '01', register: 4,
  opening: { number: 144, opened_on: HOY }, linked_document: null,
  lines: [
    { sku: '44340', description: 'PALETA PAYASO GRANDE', quantity: 48, unit: 'CJA', unit_factor: 24, amount_with_taxes: 1408.75 },
    { sku: '10449', description: 'CHICLE MOTITA', quantity: 3, unit: null, unit_factor: null, amount_with_taxes: 21.64 },
  ],
  total_with_taxes: 1430.39, ...p,
});

interface Cobro {
  /** Los `POST` de cobrar que la pantalla intentó. Se contestan aquí: no salen a la red. */
  intentos: string[];
  /** Las veces que la pantalla preguntó la vista previa. (Los mocks contestan antes del atrapa-todo y no pasan por la bitácora.) */
  previas: string[];
}

async function entrar(
  page: Page,
  persona: Persona,
  o: { previa?: unknown; previaEstado?: number; cobro?: { estado?: number; cuerpo?: unknown; esperaMs?: number; cortar?: boolean } } = {},
): Promise<{ bitacora: Bitacora; cobro: Cobro }> {
  const bitacora = await prepararSesion(page, {
    persona,
    mocks: [
      { cuando: /\/warehouse\/presale-review(\?|$)/, cuerpo: BANDEJA },
      { cuando: '/warehouse/presale-review/o-rev', cuerpo: DETALLE },
      { cuando: '/warehouse/presale/o-rev/kepler-ticket', estado: o.previaEstado ?? 200, cuerpo: o.previa ?? previa() },
    ],
    ignorar: [/\/api\/(?!warehouse\/presale)/],
  });
  // El cobro. Se registra al final para que gane sobre todo lo anterior, y SÓLO atiende el POST de este pedido.
  const cobro: Cobro = { intentos: [], previas: [] };
  await page.route('**/api/warehouse/presale/o-rev/kepler-ticket**', async (route) => {
    if (route.request().method() !== 'POST') { cobro.previas.push(route.request().url()); return route.fallback(); }
    cobro.intentos.push(route.request().url());
    if (o.cobro?.esperaMs) await new Promise((r) => setTimeout(r, o.cobro?.esperaMs));
    if (o.cobro?.cortar) return route.abort('connectionreset');
    return route.fulfill({
      status: o.cobro?.estado ?? 200, contentType: 'application/json',
      body: JSON.stringify(o.cobro?.cuerpo ?? { status: 'escrito', folio_digital: '01UD1004-0004015', invoice: 'UD1201-0003464', total_with_taxes: 1430.39, reasons: [] }),
    });
  });
  await page.goto(RUTA);
  await page.waitForLoadState('networkidle');
  return { bitacora, cobro };
}

const panel = (page: Page) => page.locator('app-cobrar-kepler');
const botonCobrar = (page: Page) => panel(page).getByRole('button', { name: /^Cobrar en Kepler/ });
/** El veredicto VISIBLE (el mismo texto vive además en la región `aria-live`, oculta a la vista). */
const veredicto = (page: Page) => panel(page).locator('.ck-veredicto');
const foto = (page: Page, nombre: string) => page.screenshot({ path: `${__dirname}/.resultados/fotos/${nombre}.png`, fullPage: true });

// ───────────────────────────────────────────────────────────────────────────────
test.describe('CONTROL — el arnés mide lo que dice medir', () => {
  test('CONTROL · carga el componente real, abre el pedido revisado y nada sale a la red', async ({ page }) => {
    const { bitacora, cobro } = await entrar(page, CAJERA);
    await expect(page.getByText('PD-2026-03010').first()).toBeVisible();
    await expect(panel(page).getByRole('heading', { name: 'Cobrar en Kepler' })).toBeVisible();
    expect(cobro.previas).toHaveLength(1);
    expect(cobro.intentos).toEqual([]);
    exigirQueNadaEscribio(bitacora);
  });

  test('NEGATIVA · sin la clave no hay panel y ni siquiera se le pregunta al servidor', async ({ page }) => {
    const { bitacora, cobro } = await entrar(page, CAJERA_SIN_CLAVE);
    await expect(page.getByText('PD-2026-03010').first()).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    expect(cobro.previas).toEqual([]);
    expect(cobro.intentos).toEqual([]);
    exigirQueNadaEscribio(bitacora);
  });
});

// ───────────────────────────────────────────────────────────────────────────────
test.describe('Listo para cobrar', () => {
  test('dice cuánto con impuestos, la sucursal por su nombre, la caja y la apertura, y cada renglón con su unidad', async ({ page }) => {
    const { bitacora } = await entrar(page, CAJERA);
    const p = panel(page);
    await expect(p.getByText('Listo para cobrar')).toBeVisible();
    await expect(p.locator('.ck-total')).toContainText('$1,430.39');
    await expect(p.locator('.ck-total')).toContainText('con impuestos');
    await expect(p.locator('.ck-caja')).toContainText('Padre Hidalgo');
    await expect(p.locator('.ck-caja')).toContainText('caja 4');
    await expect(p.locator('.ck-caja')).toContainText('apertura 144');
    const renglones = p.locator('.ck-lineas li');
    await expect(renglones).toHaveCount(2);
    // 48 con factor 24 se dice en la presentación vendida; sin presentación se dice que es la unidad base.
    await expect(renglones.nth(0)).toContainText('2 CJA');
    await expect(renglones.nth(0)).toContainText('$1,408.75');
    await expect(renglones.nth(0)).toContainText('con impuestos');
    await expect(renglones.nth(1)).toContainText('3 en unidad base');
    await expect(botonCobrar(page)).toHaveText(/Cobrar en Kepler · \$1,430\.39/);
    await foto(page, '1-listo');
    exigirQueNadaEscribio(bitacora);
  });

  test('cobrar pide confirmación con el pedido y el importe; «Cancelar» no escribe', async ({ page }) => {
    const { bitacora, cobro } = await entrar(page, CAJERA);
    await botonCobrar(page).click();
    const dialogo = page.locator('.p-confirmdialog');
    await expect(dialogo).toContainText('PD-2026-03010');
    await expect(dialogo).toContainText('$1,430.39 con impuestos');
    await expect(dialogo).toContainText('no se puede deshacer');
    await foto(page, '2-confirmacion');
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialogo).toBeHidden();
    await expect(botonCobrar(page)).toBeEnabled();
    expect(cobro.intentos).toEqual([]);
    exigirQueNadaEscribio(bitacora);
  });

  test('«Sí, cobrar» escribe UNA vez y deja en pantalla el ticket, la factura y el total con impuestos', async ({ page }) => {
    const { cobro } = await entrar(page, CAJERA);
    await botonCobrar(page).click();
    await page.getByRole('button', { name: 'Sí, cobrar' }).click();
    const p = panel(page);
    await expect(veredicto(page)).toContainText('Cobrado en Kepler');
    await expect(p).toContainText('01UD1004-0004015');
    await expect(p).toContainText('UD1201-0003464');
    await expect(p).toContainText('$1,430.39');
    await expect(botonCobrar(page)).toHaveCount(0);
    expect(cobro.intentos).toHaveLength(1);
    await foto(page, '3-cobrado');
  });

  test('con el servidor lento, el botón se apaga en el primer toque: no hay manera de escribir dos veces', async ({ page }) => {
    const { cobro } = await entrar(page, CAJERA, { cobro: { esperaMs: 1500 } });
    await botonCobrar(page).click();
    await page.getByRole('button', { name: 'Sí, cobrar' }).click();
    const escribiendo = panel(page).getByRole('button', { name: /Escribiendo en Kepler/ });
    await expect(escribiendo).toBeDisabled();
    // Un segundo toque, forzado: el botón apagado no dispara nada.
    await escribiendo.click({ force: true }).catch(() => undefined);
    await expect(veredicto(page)).toContainText('Cobrado en Kepler');
    expect(cobro.intentos).toHaveLength(1);
  });
});

// ───────────────────────────────────────────────────────────────────────────────
test.describe('Cuando no se puede, o ya se cobró', () => {
  test('dice TODOS los motivos y no ofrece cobrar', async ({ page }) => {
    const motivos = ['La caja 4 no está abierta en Kepler', 'Hoy la Suite ya escribió 1 ticket: es el tope del día (1)'];
    const { bitacora, cobro } = await entrar(page, CAJERA, { previa: previa({ can_write: false, reasons: motivos, opening: null }) });
    const p = panel(page);
    await expect(p.getByText('Todavía no se puede cobrar en Kepler')).toBeVisible();
    for (const m of motivos) await expect(p.getByText(m)).toBeVisible();
    await expect(botonCobrar(page)).toHaveCount(0);
    await expect(p.getByRole('button', { name: 'Volver a preguntar' })).toBeVisible();
    await foto(page, '4-no-se-puede');
    expect(cobro.intentos).toEqual([]);
    exigirQueNadaEscribio(bitacora);
  });

  test('«Volver a preguntar» pregunta otra vez al servidor', async ({ page }) => {
    const { bitacora, cobro } = await entrar(page, CAJERA, { previa: previa({ can_write: false, reasons: ['La caja 4 no está abierta en Kepler'], opening: null }) });
    const antes = cobro.previas.length;
    await panel(page).getByRole('button', { name: 'Volver a preguntar' }).click();
    expect(antes).toBe(1);
    await expect.poll(() => cobro.previas.length).toBe(2);
    exigirQueNadaEscribio(bitacora);
  });

  test('un pedido con su ticket ya ligado dice que está cobrado, muestra el ticket y no ofrece cobrar', async ({ page }) => {
    // Con liga el servidor también contesta `can_write: false` con motivos: no se debe leer como «falta algo».
    const { bitacora, cobro } = await entrar(page, CAJERA, {
      previa: previa({ can_write: false, reasons: ['El pedido ya tiene su documento de Kepler'], linked_document: '01UD1004-0004013' }),
    });
    const p = panel(page);
    await expect(p.getByText('Este pedido ya está cobrado en Kepler')).toBeVisible();
    await expect(p).toContainText('01UD1004-0004013');
    await expect(p.getByText('Todavía no se puede cobrar en Kepler')).toHaveCount(0);
    await expect(botonCobrar(page)).toHaveCount(0);
    await foto(page, '5-ya-cobrado');
    expect(cobro.intentos).toEqual([]);
    exigirQueNadaEscribio(bitacora);
  });

  test('si la vista previa falla, lo dice y deja reintentar; no ofrece cobrar', async ({ page }) => {
    const { cobro } = await entrar(page, CAJERA, { previaEstado: 500, previa: { message: 'Se cayó la base' } });
    await expect(panel(page).getByText('No se pudo preguntar si se puede cobrar')).toBeVisible();
    await expect(botonCobrar(page)).toHaveCount(0);
    expect(cobro.intentos).toEqual([]);
  });
});

// ───────────────────────────────────────────────────────────────────────────────
test.describe('Cuando cobrar no sale bien', () => {
  test('el servidor contesta «apagado»: lo dice con su motivo y no afirma que se cobró', async ({ page }) => {
    const { cobro } = await entrar(page, CAJERA, {
      cobro: { cuerpo: { status: 'apagado', reasons: ['La escritura de tickets de la preventa a Kepler está apagada en Padre Hidalgo'] } },
    });
    await botonCobrar(page).click();
    await page.getByRole('button', { name: 'Sí, cobrar' }).click();
    const p = panel(page);
    await expect(veredicto(page)).toContainText('Cobrar en Kepler está apagado');
    await expect(veredicto(page)).toContainText('está apagada en Padre Hidalgo');
    await expect(p).not.toContainText('Cobrado en Kepler');
    expect(cobro.intentos).toHaveLength(1);
  });

  test('se pierde la respuesta: NO afirma que no se cobró, y manda a volver a preguntar antes de reintentar', async ({ page }) => {
    const { cobro } = await entrar(page, CAJERA, { cobro: { cortar: true } });
    await botonCobrar(page).click();
    await page.getByRole('button', { name: 'Sí, cobrar' }).click();
    const p = panel(page);
    await expect(p.getByRole('alert')).toContainText('Puede que el ticket sí se haya escrito');
    await expect(p.getByText(/no se cobr[oó]/i)).toHaveCount(0);
    // El botón de cobrar desaparece: el único camino es volver a preguntar.
    await expect(botonCobrar(page)).toHaveCount(0);
    await expect(p.getByRole('button', { name: 'Volver a preguntar' })).toBeVisible();
    await foto(page, '6-respuesta-perdida');
    expect(cobro.intentos).toHaveLength(1);
  });

  test('el servidor contesta 409 con el folio que Kepler ya tiene: se muestra tal cual', async ({ page }) => {
    await entrar(page, CAJERA, { cobro: { estado: 409, cuerpo: { message: 'Kepler ya tiene el ticket 01UD1004-0004015 de este pedido' } } });
    await botonCobrar(page).click();
    await page.getByRole('button', { name: 'Sí, cobrar' }).click();
    await expect(panel(page).getByRole('alert')).toContainText('01UD1004-0004015');
  });
});
