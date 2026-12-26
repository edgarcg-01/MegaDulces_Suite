import { test, expect, type Page } from '@playwright/test';
import { prepararSesion, exigirQueNadaEscribio } from './apoyo/servidor-falso';
import { SUPERVISOR } from './apoyo/personas';
import * as F from './apoyo/folios';

/**
 * `[EA.1.5]` Nivel A de los dos 🔴 de la Fase EA, **a 390 px de ancho** (D6: el 97 % usa teléfono, dato de Edgar).
 *
 * - EA-C1: «Abrir folio» no trae método elegido, y un total no se abre sin elegirlo.
 * - EA-C2: el acta del panel se lee por código de anaquel y nombre. ⚠️ La TRADUCCIÓN la hace el servidor
 *   (`estado()`, probada contra base real en `recuento13.it.spec.ts`); aquí el estado es simulado y lo que se mide es
 *   cómo lo PINTA el componente de producción en un teléfono: que se lea, que no se corte y qué tan abajo queda.
 *
 * Las capturas quedan en `.resultados/ea/`. API simulada: nada sale a producción y nada escribe.
 */
const TELEFONO = { width: 390, height: 844 };
const SALIDA = `${__dirname}/.resultados/ea`;
const FOLIO = '00000000-0000-4000-8000-0000000013a1';

test.use({ viewport: TELEFONO, hasTouch: true, isMobile: true });

async function lista(page: Page) {
  const b = await prepararSesion(page, {
    persona: SUPERVISOR,
    mocks: [
      { cuando: /\/commercial\/inventory\/counts(\?|$)/, cuerpo: F.LISTA_COMPLETA },
      { cuando: '/commercial/warehouses', cuerpo: F.ALMACENES },
      { cuando: '/assignable-users', cuerpo: [] },
      { cuando: '/assignments', cuerpo: [] },
    ],
  });
  await page.goto('/almacen/inventory/sessions');
  await page.waitForLoadState('networkidle');
  return b;
}

test('EA-C1 · «Abrir folio» en un teléfono: el método nace vacío y el porqué de no abrir lo dice', async ({ page }) => {
  const b = await lista(page);
  await page.getByRole('button', { name: 'Abrir folio' }).first().click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toBeVisible();
  const metodo = dlg.locator('#in-metodo');
  await expect(metodo).toBeVisible();
  await expect(metodo).toContainText('Elige el método');
  // La línea que explica el método no sale hasta elegir uno.
  await expect(dlg.getByText(/una sola vez/)).toHaveCount(0);
  await page.screenshot({ path: `${SALIDA}/ea-c1-abrir-folio-390.png`, fullPage: false });
  await dlg.screenshot({ path: `${SALIDA}/ea-c1-dialogo-390.png` });
  const texto = await dlg.innerText();
  console.log('[EA-C1] diálogo a 390 px:\n' + texto);
  exigirQueNadaEscribio(b);
});

const estado = {
  folio: { id: FOLIO, folio: 'INV-2026-00013', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false },
  pausa: null,
  acta: {
    cumple: false,
    exactitud: { medida: false, inferior: null, verificados: 0, sin_verificar: 40, universo: 40, muestra: { aciertos: 0, revisados: 0 } },
    condiciones: [
      { numero: 1, nombre: 'Todos los anaqueles cerrados', medida: true, cumple: false, detalle: 'abiertos (14): BA01, BA02, BA03, BA04, BA05, BA06 y 8 más' },
      { numero: 2, nombre: 'Nada pendiente de producto', medida: false, cumple: false, detalle: 'no se puede medir con anaqueles abiertos' },
      { numero: 3, nombre: 'Exactitud', medida: false, cumple: false, detalle: 'sin muestra revisada: no medida' },
      { numero: 4, nombre: 'Nadie escalado con recuento pendiente', medida: false, cumple: false, detalle: 'sin veredicto de muestra: Ana Contadora, Beto Contador' },
      { numero: 5, nombre: 'Barridos hechos', medida: true, cumple: false, detalle: '0 de 2 barridos hechos' },
    ],
  },
  veredictos: [],
  tareas: [{ tipo: 'dirigido', pendiente: 3, tomada: 0, hecha: 0, cancelada: 0 }],
  tomadas: [],
  contadores: [{ user_id: 'u1', nombre: 'Ana Contadora', termino: null }, { user_id: 'u2', nombre: 'Beto Contador', termino: null }],
  recontadores: [{ user_id: 'u3', nombre: 'Carla Recontadora' }],
  supervisores: [{ user_id: 'u4', nombre: 'Supervisor de prueba' }],
  motor: { al_dia: true, faltan: 0, sobran: 0 },
  inconsistencias: [],
  no_modelado: [],
  capturas_vs_count_1: { renglones: 0, no_cuadran: [] },
};

test('EA-C2 · el acta del panel en un teléfono: se lee por anaquel y nombre, sin identificadores', async ({ page }) => {
  const b = await prepararSesion(page, {
    persona: SUPERVISOR,
    mocks: [
      { cuando: `/counts/${FOLIO}/trece/estado`, cuerpo: estado },
      { cuando: `/counts/${FOLIO}/rack/board`, cuerpo: { folio: 'INV-2026-00013', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false, racks: [], resumen: { libres: 12, tomados: 2, terminados: 0 } } },
    ],
  });
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(String(e?.stack ?? e).slice(0, 400)));
  page.on('console', (m) => { if (m.type() === 'error') fallos.push(m.text().slice(0, 400)); });
  test.info().annotations.push({ type: 'fallos', description: '' });
  await page.goto(`/almacen/inventory/sessions/${FOLIO}/trece`);
  await page.waitForTimeout(1500);
  console.log('[EA-C2] errores de la página:\n' + fallos.join('\n---\n'));
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.t13-c-det').first()).toContainText('abiertos (14): BA01, BA02, BA03, BA04, BA05, BA06 y 8 más');
  await expect(page.getByText('sin veredicto de muestra: Ana Contadora, Beto Contador', { exact: false })).toBeVisible();
  const cuerpo = await page.locator('body').innerText();
  expect(cuerpo).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  // Qué tan abajo queda el acta en un teléfono: la primera condición, medida desde arriba.
  const y = await page.locator('.t13-c-det').first().boundingBox();
  const yVeredicto = await page.locator('.t13-v-tit').first().boundingBox();
  console.log(`[EA-C2] el veredicto (nivel 0) a y=${Math.round(yVeredicto?.y ?? -1)} px`);
  const anchoDoc = await page.evaluate(() => document.documentElement.scrollWidth);
  console.log(`[EA-C2] condición 1 a y=${Math.round(y?.y ?? -1)} px de ${TELEFONO.height}; ancho del documento ${anchoDoc} px (pantalla ${TELEFONO.width})`);
  await page.screenshot({ path: `${SALIDA}/ea-c2-panel-390.png`, fullPage: true });
  exigirQueNadaEscribio(b);
});
