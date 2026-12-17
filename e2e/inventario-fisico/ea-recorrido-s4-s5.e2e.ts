import { test, expect, type Page, type Locator } from '@playwright/test';
import { mkdirSync } from 'fs';
import { prepararSesion, exigirQueNadaEscribio, type Bitacora, type Mock } from './apoyo/servidor-falso';
import { SUPERVISOR, CONTADOR, LLAVE, type Persona } from './apoyo/personas';
import { Recorrido } from './apoyo/recorrido';
import * as F from './apoyo/folios';

/**
 * `[EA.1.2]` Recorrido clic a clic de S4 (lista de folios: «Abrir folio» y «Asignar») y S5 (las entradas: «Mi trabajo»
 * y la fila del 13+13), en un TELÉFONO (390 × 844, táctil): el 97 % usa teléfono (dato de Edgar, D6 de la Fase EA).
 *
 * Antes de CADA acción de la persona, `Recorrido.antes()` anota la primera vista y el control que va a tocar. Las capturas
 * y `pasos.json` quedan en `.resultados/ea/s4-s5/<tarea>/` (no se versionan), o en `$EA_SALIDA/s4-s5/<tarea>/`: otra
 * corrida de la suite borra `.resultados/` al arrancar. Ficha: `docs/IMPLEMENTACION/FASES/FASE_EA_FICHAS/S4_S5_FOLIOS_Y_ENTRADAS.md`.
 *
 * ⛔ API simulada en el navegador (`apoyo/servidor-falso.ts`): nada sale a producción y ninguna escritura sale. Por eso
 * «Abrir el folio», «Guardar» y el «siguiente» de «Recontar» terminan en el 403 del servidor falso: se recorre hasta el
 * clic y lo que sigue queda NO RECORRIDO. Los sockets se abortan.
 *
 * ⚠️ FORMAS INVENTADAS (no medidas en prod), declaradas:
 *  - las personas asignables (nombres «Persona 02-01»…, sucursales, puestos) y su número;
 *  - `CAPITAN` (VER + SUPERVISAR + ASIGNAR), `PROMOTORA` (sin ninguna llave) y `RECONTADOR` (almacenista de otra
 *    sucursal con las llaves del almacenista): perfiles plausibles, no personas medidas;
 *  - el folio 13+13 de la lista y el de «Mi trabajo» (forma de `listCounts` + `method`);
 *  - `users/me/work` vacío (la persona no tiene tareas propias): es lo que decide si «Mi trabajo» la redirige sola.
 */
const TELEFONO = { width: 390, height: 844 };
test.use({ viewport: TELEFONO, hasTouch: true, isMobile: true });

const LISTA = /\/commercial\/inventory\/counts(\?|$)/;
const TRECE_ID = '00000000-0000-4000-8000-0000000013a1';

/** El `sub` que `tokenDe()` fabrica para una persona (misma cuenta que `servidor-falso.ts`). */
function subDe(username: string): string {
  let h = 0;
  for (const c of username) h = (h * 31 + c.charCodeAt(0)) | 0;
  return `00000000-0000-0000-0000-0000000000${Math.abs(h) % 90 + 10}`;
}
const p = (...llaves: string[]) => Object.fromEntries(llaves.map((k) => [k, true]));

/** INVENTADA: quien abre el folio y arma el equipo (las dos llaves). */
const CAPITAN: Persona = {
  nombre: 'Capitán (supervisa y asigna)', username: 'prueba.capitan', role_name: 'gerente_operaciones',
  permissions: p(LLAVE.VER, LLAVE.SUPERVISAR, LLAVE.ASIGNAR), porque: 'abre el 13+13 y arma su equipo',
};
/** INVENTADA: contadora asignada SIN la llave CONTAR (promotora de otra área). */
const PROMOTORA: Persona = {
  nombre: 'Promotora asignada como contadora', username: 'prueba.promotora', role_name: 'promotora',
  permissions: {}, porque: 'O12: contar no pide llave, basta la asignación',
};
/** INVENTADA: recontador de fuera = almacenista de otra sucursal. */
const RECONTADOR: Persona = { ...CONTADOR, nombre: 'Recontador de fuera', username: 'prueba.recontador', warehouse_code: '05', porque: 'recuenta a ciegas' };

/** El 13+13 en curso, con la forma de `listCounts` + `method`. */
const TRECE = {
  ...F.VIVO, id: TRECE_ID, folio: 'INV-2026-00013', warehouse_id: '88888888-8888-8888-8888-888888888888', warehouse_code: '02',
  warehouse_name: 'La Piedad Abastos', method: 'trece_mas_trece', blind_double_count: false, current_pass: 1, es_prueba: false,
  items_total: 1500, items_counted: 0, last_count_at: null,
};

/** INVENTADAS: 14 de la sucursal 02, 4 de otras sucursales, 2 de oficina. */
const ASIGNABLES = [
  ...Array.from({ length: 14 }, (_, i) => ({ id: `c0000000-0000-4000-8000-0000000002${String(i + 1).padStart(2, '0')}`, username: `p02_${i + 1}`, nombre: `Persona 02-${String(i + 1).padStart(2, '0')}`, role_name: 'almacenista', warehouse_code: '02', puede_contar: true, folio_vivo: null })),
  ...['05', '05', '01', '07'].map((w, i) => ({ id: `c0000000-0000-4000-8000-0000000009${String(i + 1).padStart(2, '0')}`, username: `px_${i + 1}`, nombre: `Fuera ${w}-${i + 1}`, role_name: 'almacenista', warehouse_code: w, puede_contar: true, folio_vivo: null })),
  ...[1, 2].map((i) => ({ id: `c0000000-0000-4000-8000-0000000008${String(i).padStart(2, '0')}`, username: `po_${i}`, nombre: `Oficina ${i}`, role_name: 'promotora', warehouse_code: null, puede_contar: false, folio_vivo: null })),
];
const SUPERVISABLES = [
  { id: subDe(CAPITAN.username), username: CAPITAN.username, nombre: 'Capitan Prueba', role_name: 'gerente_operaciones', warehouse_code: null },
  { id: 'd0000000-0000-4000-8000-000000000001', username: 'sup_1', nombre: 'Supervisora Uno', role_name: 'supervisor', warehouse_code: null },
  { id: 'd0000000-0000-4000-8000-000000000002', username: 'sup_2', nombre: 'Supervisor Dos', role_name: 'supervisor', warehouse_code: null },
  { id: 'd0000000-0000-4000-8000-000000000003', username: 'sup_3', nombre: 'Supervisora Tres', role_name: 'supervisor', warehouse_code: null },
];
const ANAQUELES = [
  { id: 'a1', code: 'BA01', name: 'Bodega A · anaquel 1', zona: 'B', walk_sequence: 1, niveles: 5, productos: 42 },
  { id: 'a2', code: 'BA02', name: 'Bodega A · anaquel 2', zona: 'B', walk_sequence: 2, niveles: 5, productos: 37 },
  { id: 'a3', code: 'TA01', name: 'Tienda A · anaquel 1', zona: 'T', walk_sequence: 3, niveles: 4, productos: 0 },
];

/** Lo que «Mi trabajo» lee para pintarse (formas del contrato `MeWork`/`MeContext` y de los specs de la pantalla). */
function mocksDeMiTrabajo(persona: Persona): Mock[] {
  const ahora = new Date().toISOString();
  return [
    { cuando: '/users/me/context', cuerpo: { user_id: subDe(persona.username), username: persona.username, nombre: persona.nombre, role_name: persona.role_name, kind: 'interno', warehouse_code: persona.warehouse_code ?? null, zona: null, department: null, position: null } },
    { cuando: /\/users\/me\/work(\?|$)/, cuerpo: { tareas: [], pendientes: [], ciclos: [], zonas: [], consolidado: null, no_medido: [], tiene_responsabilidades: false, delegacion: { activa: false, claves: [], ocultas: 0 }, medido_at: ahora } },
    { cuando: '/users/me/work/zona', cuerpo: { zonas: [], consolidado: null, motivo: null, medido_at: ahora } },
    { cuando: '/users/me/scope', cuerpo: { user_id: subDe(persona.username), role_name: persona.role_name, dimensions: {} } },
    { cuando: '/telemetry/suite/mios', cuerpo: { medido_at: ahora, ventana_dias: 30, propias: 0, accesos: [] } },
  ];
}

/** Errores de la página y sockets fuera. */
async function vigilar(page: Page): Promise<string[]> {
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(`pageerror: ${String(e?.message ?? e).slice(0, 300)}`));
  page.on('console', (m) => { if (m.type() === 'error') fallos.push(`console: ${m.text().slice(0, 300)}`); });
  await page.route('**/socket.io/**', (r) => r.abort('blockedbyclient'));
  await page.routeWebSocket(/.*/, () => undefined);
  return fallos;
}

/** Cuenta los toques de la persona: cada `toca()` es un dedo sobre la pantalla. */
class Toques {
  n = 0;
  constructor(private readonly r: Recorrido) {}
  async toca(nombre: string, objetivo: Locator): Promise<void> {
    await this.r.antes(nombre, objetivo);
    this.n += 1;
    await objetivo.click();
  }
}

/**
 * ⚠️ `.resultados/` es el `outputDir` de Playwright y CADA corrida de la suite lo borra al arrancar: con varias sesiones
 * corriendo a la vez, las capturas de este recorrido desaparecían a media prueba (medido el 2026-12-07). Con
 * `EA_SALIDA=<carpeta>` el recorrido escribe ahí, fuera del `outputDir`; sin ella, en `.resultados/ea/` como siempre.
 */
function nuevoRecorrido(page: Page, superficie: string): Recorrido {
  const r = new Recorrido(page, superficie);
  const salida = process.env.EA_SALIDA;
  if (salida) {
    const dir = `${salida}/${superficie}`;
    mkdirSync(dir, { recursive: true });
    // `dir` es privado de `Recorrido` sólo para el compilador; se redirige sin tocar el instrumento compartido.
    (r as unknown as { dir: string }).dir = dir;
  }
  return r;
}
function conservar(r: Recorrido): void {
  r.guardar();
}

async function algoFallo(page: Page): Promise<boolean> {
  return (await page.getByText('Algo falló en esta pantalla').count()) > 0;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// TAREA 1 · Abrir un folio 13+13
// ─────────────────────────────────────────────────────────────────────────────────────────────────
async function entrarALaLista(page: Page, persona: Persona, folios: unknown[]): Promise<Bitacora> {
  const b = await prepararSesion(page, {
    persona,
    mocks: [
      { cuando: LISTA, cuerpo: folios },
      { cuando: '/commercial/warehouses', cuerpo: F.ALMACENES },
      { cuando: /assignable-users\?role=counter/, cuerpo: ASIGNABLES },
      { cuando: /assignable-users\?role=supervisor/, cuerpo: SUPERVISABLES },
      { cuando: '/counts/test-aisles', cuerpo: ANAQUELES },
    ],
  });
  // ⛔ Equipo y capitán se LEEN con GET y se GUARDAN con POST en la MISMA ruta. Un `Mock` no distingue el método y
  // contestaría el guardado con un 200 (un éxito inventado). Aquí sólo el GET se simula; lo demás cae al atrapa-todo,
  // que lo registra como escritura y lo bloquea.
  await page.route(/\/counts\/[^/]+\/(assignments|captain)$/, (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const cuerpo = route.request().url().endsWith('/captain')
      ? { captain_user_id: subDe(CAPITAN.username), nombre: 'Capitan Prueba', username: CAPITAN.username }
      : [];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cuerpo) });
  });
  await page.goto('/almacen/inventory/sessions');
  await page.waitForLoadState('networkidle');
  return b;
}

for (const prueba of [false, true]) {
  test(`T1 · abrir un 13+13 ${prueba ? 'DE PRUEBA (el simulacro del 7)' : 'real (el 8)'}: de la lista al clic en «Abrir el folio»`, async ({ page }) => {
    const fallos = await vigilar(page);
    const b = await entrarALaLista(page, CAPITAN, [F.CANCELADO]);
    const r = nuevoRecorrido(page, `s4-s5/t1-abrir${prueba ? '-prueba' : ''}`);
    const t = new Toques(r);

    await t.toca('la lista: «Abrir folio»', page.getByRole('button', { name: 'Abrir folio', exact: true }));
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    await page.waitForTimeout(400);

    await t.toca('el diálogo recién abierto: elegir el almacén', dlg.locator('#in-almacen'));
    await t.toca('la lista de almacenes: «02 · La Piedad Abastos»', page.getByRole('option', { name: '02 · La Piedad Abastos' }));
    // «Tipo de conteo» ya viene en Total: no se toca (se anota igual qué dice).
    await r.antes('tipo ya en «Total (todo el almacén)»: no se toca', dlg.locator('#in-tipo'));
    await t.toca('elegir el método', dlg.locator('#in-metodo'));
    await t.toca('la lista de métodos: «13+13…»', page.getByRole('option', { name: /^13\+13/ }));
    // El capitán: precargado con quien abre (está en la lista de supervisores). Se anota y no se toca.
    await r.antes('el capitán precargado (no se toca)', dlg.locator('#in-capitan'));

    if (prueba) {
      await t.toca('prender «Folio de prueba»', dlg.locator('p-toggleswitch').first());
      await page.waitForTimeout(300);
      await t.toca('abrir «Anaqueles de la prueba»', dlg.locator('p-multiselect').first());
      await t.toca('elegir el anaquel BA01', page.getByRole('option', { name: /^BA01/ }));
      await t.toca('cerrar la lista de anaqueles (toque en el título del diálogo)', page.locator('.in-dlg-head'));
    }

    const abrir = page.getByRole('button', { name: 'Abrir el folio' });
    await expect(abrir).toBeEnabled();
    await t.toca('«Abrir el folio»', abrir);
    // El POST lo bloquea el servidor falso: lo que sigue (toast de éxito, «Quién cuenta» que se abre solo) NO se recorre.
    await page.waitForTimeout(800);
    await r.antes('después del clic (POST bloqueado por el servidor falso)');
    conservar(r);

    test.info().annotations.push({ type: 'toques', description: String(t.n) });
    console.log(`[T1${prueba ? '-prueba' : ''}] toques para abrir: ${t.n}`);
    console.log(`[T1${prueba ? '-prueba' : ''}] fallos de la página:\n${fallos.join('\n') || '(ninguno)'}`);
    expect(await algoFallo(page)).toBe(false);
    // Lo único que intentó escribir: abrir el folio (y la telemetría de la casa).
    const escrituras = b.escrituras.filter((e) => !/telemetry|\/uso/.test(e));
    expect(escrituras.length).toBe(1);
    expect(escrituras[0]).toMatch(/POST .*\/inventory\/counts\/open/);
  });
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// TAREA 2 · Armar el equipo de un 13+13: 10 contadores, 3 recontadores, 2 supervisores
// ─────────────────────────────────────────────────────────────────────────────────────────────────
test('T2 · armar el equipo de un 13+13 (10 + 3 + 2) y el caso de una persona en dos listas', async ({ page }) => {
  const fallos = await vigilar(page);
  test.setTimeout(120_000); // ~30 pasos, cada uno con su captura
  const b = await entrarALaLista(page, CAPITAN, [TRECE, F.CANCELADO]);
  const r = nuevoRecorrido(page, 's4-s5/t2-equipo');
  const t = new Toques(r);
  const fila = page.locator('tr', { hasText: 'INV-2026-00013' });

  await t.toca('la lista: «Asignar» en la fila del 13+13', fila.getByRole('button', { name: /Asignar/ }));
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Recontadores de fuera')).toBeVisible();
  await page.waitForTimeout(400);
  const ms = dlg.locator('p-multiselect');

  // Contadores: los 10 primeros de la sucursal 02.
  await t.toca('abrir «Contadores»', ms.nth(0));
  for (let i = 1; i <= 10; i++) {
    await t.toca(`contador ${i}`, page.getByRole('option', { name: new RegExp(`^Persona 02-${String(i).padStart(2, '0')}`) }));
  }
  await t.toca('cerrar la lista de contadores (otro toque en el mismo campo)', ms.nth(0));

  // Supervisores: dos.
  await t.toca('abrir «Supervisores responsables»', ms.nth(1));
  await t.toca('supervisor 1', page.getByRole('option', { name: /^Supervisora Uno/ }));
  await t.toca('supervisor 2', page.getByRole('option', { name: /^Supervisor Dos/ }));
  await t.toca('cerrar la lista de supervisores (otro toque en el mismo campo)', ms.nth(1));

  // Recontadores de fuera: tres de otras sucursales, buscándolos por el filtro (con teclado).
  await t.toca('abrir «Recontadores de fuera»', ms.nth(2));
  await t.toca('tocar el buscador de la lista', page.locator('.p-multiselect-overlay input[type="text"], .p-multiselect-filter').first());
  await page.keyboard.type('Fuera');
  await page.waitForTimeout(300);
  for (const n of ['Fuera 05-1', 'Fuera 05-2', 'Fuera 01-3']) {
    await t.toca(`recontador ${n}`, page.getByRole('option', { name: new RegExp(`^${n}`) }));
  }
  await t.toca('cerrar la lista de recontadores (otro toque en el mismo campo)', ms.nth(2));

  await t.toca('«Guardar» (equipo válido)', dlg.getByRole('button', { name: 'Guardar' }));
  const toquesEquipo = t.n;
  await page.waitForTimeout(600);
  await r.antes('después de «Guardar» (POST bloqueado por el servidor falso)');

  // ── El caso de una persona en dos listas (EA-C8): «Persona 02-01» también como recontadora.
  if (!(await dlg.isVisible())) {
    await t.toca('volver a «Asignar»', fila.getByRole('button', { name: /Asignar/ }));
  }
  await page.waitForTimeout(400);
  // Con el servidor falso nada se guardó: el diálogo vuelve con lo que hay (nada). Se elige UNA contadora y la misma
  // persona como recontadora, que es el error que EA-C8 describe.
  const ms2 = page.getByRole('dialog').locator('p-multiselect');
  const contadoresVacios = (await ms2.nth(0).innerText()).includes('Busca a cualquier persona activa');
  if (contadoresVacios) {
    await t.toca('[dos listas] abrir «Contadores»', ms2.nth(0));
    await t.toca('[dos listas] contadora Persona 02-01', page.getByRole('option', { name: /^Persona 02-01/ }));
    await t.toca('[dos listas] cerrar la lista', ms2.nth(0));
  }
  await t.toca('[dos listas] abrir «Recontadores de fuera»', ms2.nth(2));
  // La lista vuelve a abrir con el filtro de antes («Fuera»): Persona 02-01 no aparece hasta borrarlo.
  const filtroQuedo = (await page.getByRole('option', { name: /^Persona 02-01/ }).count()) === 0;
  console.log(`[T2] al reabrir «Recontadores de fuera» el filtro anterior sigue puesto: ${filtroQuedo}`);
  if (filtroQuedo) {
    await t.toca('[dos listas] la lista reabre con el filtro «Fuera» puesto: tocar el buscador', page.locator('.p-multiselect-overlay input[type="text"], .p-multiselect-filter').first());
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('02-01');
    await page.waitForTimeout(300);
  }
  await r.antes('[dos listas] la lista de recontadores: ¿avisa que Persona 02-01 ya cuenta?', page.getByRole('option', { name: /^Persona 02-01/ }));
  await t.toca('[dos listas] elegir a Persona 02-01 también como recontadora', page.getByRole('option', { name: /^Persona 02-01/ }));
  await t.toca('[dos listas] cerrar la lista', ms2.nth(2));
  await t.toca('[dos listas] «Guardar»', page.getByRole('dialog').getByRole('button', { name: 'Guardar' }));
  await page.waitForTimeout(250);
  const enSeguida = await r.antes('[dos listas] en seguida de «Guardar»: el aviso');
  await page.waitForTimeout(5000);
  const despues = await r.antes('[dos listas] 5 s después: ¿sigue el aviso?');
  conservar(r);

  const aviso = /Contadores y en Recontadores/;
  const estabaAntes = enSeguida.textos.some((x) => aviso.test(x.texto));
  const seguia = despues.textos.some((x) => aviso.test(x.texto));
  console.log(`[T2] toques para el equipo 10+3+2 (desde «Asignar» hasta «Guardar»): ${toquesEquipo}`);
  console.log(`[T2] aviso de dos listas: en seguida=${estabaAntes} · a los 5 s=${seguia} · aria-live en seguida: ${JSON.stringify(enSeguida.avisosVivos)}`);
  console.log(`[T2] fallos de la página:\n${fallos.join('\n') || '(ninguno)'}`);
  expect(await algoFallo(page)).toBe(false);
  // Las únicas escrituras: el guardado del equipo válido (bloqueado). El de dos listas lo frena la pantalla antes.
  const escrituras = b.escrituras.filter((e) => !/telemetry|\/uso/.test(e));
  expect(escrituras.length).toBeGreaterThan(0);
  expect(escrituras.every((e) => /\/assignments$/.test(e))).toBe(true);
  console.log(`[T2] escrituras bloqueadas: ${JSON.stringify(escrituras)}`);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// TAREA 3 · Desde «Mi trabajo» hasta la pantalla del inventario, por papel; con el aviso bien y con su consulta fallando
// ─────────────────────────────────────────────────────────────────────────────────────────────────
const ESTADO_13 = {
  folio: { id: TRECE_ID, folio: 'INV-2026-00013', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false },
  pausa: null,
  acta: {
    cumple: false,
    exactitud: { medida: false, inferior: null, verificados: 0, sin_verificar: 0, universo: 0, muestra: { aciertos: 0, revisados: 0 } },
    condiciones: [
      { numero: 1, nombre: 'Todos los anaqueles cerrados', medida: true, cumple: false, detalle: 'abiertos (2): BA01, BA02' },
      { numero: 5, nombre: 'Barridos hechos', medida: true, cumple: false, detalle: '0 de 1 barridos hechos' },
    ],
  },
  veredictos: [], tareas: [], tomadas: [], contadores: [], recontadores: [], supervisores: [],
  motor: { al_dia: true, faltan: 0, sobran: 0 }, inconsistencias: [], no_modelado: [], capturas_vs_count_1: { renglones: 0, no_cuadran: [] },
};

type Papel = 'contador' | 'contador-sin-llave' | 'recontador' | 'recontador-sin-llave' | 'supervisor';
/** INVENTADA: recontador de fuera sin ninguna llave del módulo (O12: recontar no pide llave). */
const RECONTADOR_SIN_LLAVE: Persona = { ...PROMOTORA, nombre: 'Recontador sin llave', username: 'prueba.recontador2' };
const PERSONA: Record<Papel, Persona> = { contador: CONTADOR, 'contador-sin-llave': PROMOTORA, recontador: RECONTADOR, 'recontador-sin-llave': RECONTADOR_SIN_LLAVE, supervisor: SUPERVISOR };
const AVISO: Record<Papel, RegExp> = { contador: /Tienes el conteo/, 'contador-sin-llave': /Tienes el conteo/, recontador: /Tienes recuentos/, 'recontador-sin-llave': /Tienes recuentos/, supervisor: /Supervisas el inventario/ };

for (const papel of ['contador', 'contador-sin-llave', 'recontador', 'recontador-sin-llave', 'supervisor'] as Papel[]) {
  for (const falla of [false, true]) {
    test(`T3 · ${papel}: de «Mi trabajo» a su pantalla, ${falla ? 'con la consulta del aviso 13+13 FALLANDO' : 'con el aviso bien'}`, async ({ page }) => {
      const fallos = await vigilar(page);
      const persona = PERSONA[papel];
      const misFolios = papel.startsWith('recontador') ? [{ id: TRECE_ID, folio: 'INV-2026-00013', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['recounter'] }]
        : papel === 'supervisor' ? [{ id: TRECE_ID, folio: 'INV-2026-00013', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['supervisor'] }] : [];
      const contando = papel.startsWith('contador') ? [{ id: TRECE_ID, folio: 'INV-2026-00013', warehouse_id: TRECE.warehouse_id, warehouse_code: '02', warehouse_name: 'La Piedad Abastos', type: 'full', status: 'counting', method: 'trece_mas_trece' }] : [];
      const b = await prepararSesion(page, {
        persona,
        mocks: [
          ...mocksDeMiTrabajo(persona),
          { cuando: '/counts/mine', cuerpo: contando },
          { cuando: '/counts/trece/mios', estado: falla ? 500 : 200, cuerpo: falla ? { message: 'Se cayo la base' } : misFolios },
          { cuando: `/counts/${TRECE_ID}/count-progress`, cuerpo: { folio: 'INV-2026-00013', status: 'counting', current_pass: 1, total: 1500, counted: 0, remaining: 1500, mine: 0 } },
          { cuando: `/counts/${TRECE_ID}/trece/estado`, cuerpo: ESTADO_13 },
          { cuando: `/counts/${TRECE_ID}/rack/board`, cuerpo: { folio: 'INV-2026-00013', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false, racks: [], resumen: { libres: 2, tomados: 0, terminados: 0 } } },
        ],
      });
      const r = nuevoRecorrido(page, `s4-s5/t3-${papel}${falla ? '-falla' : ''}`);
      const t = new Toques(r);

      // Entrar a la Suite: el inicio de sesión (un POST) no se recorre; la sesión ya está sembrada y se llega a «Mi trabajo».
      await page.goto('/projects');
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await page.waitForTimeout(2500);
      const url1 = new URL(page.url()).pathname;
      const aviso = page.locator('a.mt-conteo', { hasText: AVISO[papel] });
      let hayAviso = (await aviso.count()) > 0;
      const volver = page.locator('a[href="/projects"]:visible').first();
      const hayVolver = (await volver.count()) > 0;
      await r.antes(`al entrar a la Suite (url ${url1}) · aviso del inventario ${hayAviso ? 'VISIBLE' : 'NO está'}${url1 !== '/projects' ? ` · «Mi trabajo» la redirigió sola · liga visible a «Mi trabajo»: ${hayVolver ? 'sí' : 'no'}` : ''}`, hayAviso ? aviso : hayVolver ? volver : undefined);
      let redirigida = false;
      if (!hayAviso && url1 !== '/projects') {
        // SIMULADO: la persona vuelve a «Mi trabajo» como lo hace el menú (`state: { stay: true }`, que apaga la
        // auto-entrada). Cuántos toques le cuesta encontrar ese menú en el teléfono queda NO MEDIDO.
        redirigida = true;
        await page.evaluate(() => history.pushState({ stay: true }, '', '/projects'));
        await page.reload();
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await page.waitForTimeout(2500);
        hayAviso = (await aviso.count()) > 0;
        await r.antes(`[simulado] de vuelta en «Mi trabajo» desde el menú (url ${new URL(page.url()).pathname}) · aviso ${hayAviso ? 'VISIBLE' : 'NO está'}`, hayAviso ? aviso : undefined);
      }

      let destino = '(no llegó)';
      if (hayAviso) {
        await t.toca('el aviso del inventario', aviso!);
        await page.waitForTimeout(2000);
        destino = new URL(page.url()).pathname;
        await r.antes(`su pantalla del inventario (url ${destino})`);
      }
      conservar(r);
      const escrituras = b.escrituras.filter((e) => !/telemetry|\/uso/.test(e));
      console.log(`[T3 ${papel}${falla ? ' falla' : ''}] url al entrar: ${url1} · redirigida: ${redirigida} · liga visible a Mi trabajo: ${hayVolver} · aviso: ${hayAviso} · toques: ${t.n} · destino: ${destino} · escrituras: ${JSON.stringify(escrituras)}`);
      console.log(`[T3 ${papel}${falla ? ' falla' : ''}] «Algo falló»: ${await algoFallo(page)} · fallos de la página:\n${fallos.join('\n') || '(ninguno)'}`);
      // Lo que la pantalla de aterrizaje PIDIÓ (si la persona fue redirigida): ¿lee existencia de Kepler?
      const lecturas = b.todas.filter((u) => /\/api\/commercial\/inventory\/(?!counts)/.test(u)).map((u) => u.replace(/^GET https?:\/\/[^/]+/, ''));
      console.log(`[T3 ${papel}${falla ? ' falla' : ''}] lecturas de inventario fuera de los folios: ${JSON.stringify([...new Set(lecturas)])}`);
      // Lo único que puede intentar escribir es el «siguiente» que «Recontar» pide solo al entrar (bloqueado).
      expect(escrituras.every((e) => /trece\/recuento\/siguiente/.test(e))).toBe(true);
      if (!papel.startsWith('recontador')) exigirQueNadaEscribio(b);
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// TAREA 4 · Desde la lista de folios: el 13+13 en curso abre su panel (fila, folio, «Abrir»)
// ─────────────────────────────────────────────────────────────────────────────────────────────────
test('T4 · el capitán, desde la lista, llega al panel del 13+13', async ({ page }) => {
  const fallos = await vigilar(page);
  const b = await prepararSesion(page, {
    persona: CAPITAN,
    mocks: [
      { cuando: LISTA, cuerpo: [TRECE, F.CANCELADO] },
      { cuando: `/counts/${TRECE_ID}/trece/estado`, cuerpo: ESTADO_13 },
      { cuando: `/counts/${TRECE_ID}/rack/board`, cuerpo: { folio: 'INV-2026-00013', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false, racks: [], resumen: { libres: 2, tomados: 0, terminados: 0 } } },
    ],
  });
  await page.goto('/almacen/inventory/sessions');
  await page.waitForLoadState('networkidle');
  const r = nuevoRecorrido(page, 's4-s5/t4-lista-al-panel');
  const t = new Toques(r);
  await t.toca('la fila del 13+13: «Abrir»', page.locator('tr', { hasText: 'INV-2026-00013' }).getByRole('link', { name: /Abrir/ }));
  await page.waitForTimeout(2000);
  await r.antes(`el panel (url ${new URL(page.url()).pathname})`);
  conservar(r);
  console.log(`[T4] destino: ${new URL(page.url()).pathname} · fallos:\n${fallos.join('\n') || '(ninguno)'}`);
  expect(page.url()).toContain(`/sessions/${TRECE_ID}/trece`);
  exigirQueNadaEscribio(b);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// TAREA 5 · Quien fue redirigida sola: ¿la barra de abajo («Conteo») la lleva a su pantalla?
// ─────────────────────────────────────────────────────────────────────────────────────────────────
for (const papel of ['contador', 'recontador', 'supervisor'] as Papel[]) {
  test(`T5 · ${papel} redirigido: la barra de abajo «Conteo»`, async ({ page }) => {
    const fallos = await vigilar(page);
    const persona = PERSONA[papel];
    const misFolios = papel === 'recontador' ? [{ id: TRECE_ID, folio: 'INV-2026-00013', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['recounter'] }]
      : papel === 'supervisor' ? [{ id: TRECE_ID, folio: 'INV-2026-00013', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['supervisor'] }] : [];
    const b = await prepararSesion(page, {
      persona,
      mocks: [
        ...mocksDeMiTrabajo(persona),
        { cuando: LISTA, cuerpo: [TRECE] },
        { cuando: '/counts/mine', cuerpo: papel === 'contador' ? [{ id: TRECE_ID, folio: 'INV-2026-00013', warehouse_id: TRECE.warehouse_id, warehouse_code: '02', warehouse_name: 'La Piedad Abastos', type: 'full', status: 'counting', method: 'trece_mas_trece' }] : [] },
        { cuando: '/counts/trece/mios', cuerpo: misFolios },
        // `[ICR.R6a]` El supervisor aterriza en el panel del 13+13, que pide el estado y el tablero. Sin respuesta
        // simulada el servidor falso daba `[]`, la pantalla tronaba en `estado().folio.status` y el aviso de error
        // tapaba «Conteo» en la barra de abajo: según quién llegaba primero, el clic pasaba o no (12 de 22 rojas).
        { cuando: `/counts/${TRECE_ID}/trece/estado`, cuerpo: ESTADO_13 },
        { cuando: `/counts/${TRECE_ID}/rack/board`, cuerpo: { folio: 'INV-2026-00013', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false, racks: [], resumen: { libres: 2, tomados: 0, terminados: 0 } } },
      ],
    });
    const r = nuevoRecorrido(page, `s4-s5/t5-${papel}-barra`);
    const t = new Toques(r);
    await page.goto('/projects');
    // `[ICR.R6a]` (firmado por Edgar, 2026-12-17) Con tope de 5 s: el panel del supervisor sigue consultando y la
    // red no siempre se calma; sin tope, esta espera se comía los 30 s de la prueba (roja en 12 de 22 corridas del CI).
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(2500);
    const url1 = new URL(page.url()).pathname;
    const conteo = page.getByRole('link', { name: /^Conteo$/ }).last();
    const hay = (await conteo.count()) > 0 && (await conteo.isVisible());
    let destino = '(no hay «Conteo» en la barra)';
    if (hay) {
      await t.toca(`aterrizó en ${url1}: tocar «Conteo» en la barra de abajo`, conteo);
      await page.waitForTimeout(2000);
      destino = new URL(page.url()).pathname;
      await r.antes(`a donde lo llevó «Conteo» (url ${destino})`);
    } else {
      await r.antes(`aterrizó en ${url1}: no hay «Conteo» a la vista`);
    }
    conservar(r);
    console.log(`[T5 ${papel}] aterrizó: ${url1} · «Conteo» en la barra: ${hay} · destino: ${destino} · fallos: ${fallos.filter((f) => f.startsWith('pageerror')).join(' | ') || '(ninguno)'}`);
    // ⛔ [EA.1.6] (S5-1) Antes los tres aterrizaban en «Existencia y apartados» (Kepler). Ahora, en su pantalla.
    expect(url1).toBe({ contador: '/almacen/inventory/count', recontador: '/almacen/inventory/recuento', supervisor: `/almacen/inventory/sessions/${TRECE_ID}/trece` }[papel]);
    // «Recontar» toma una tarea al entrar (🟠 de S2, sin tocar nada): ésa es la única escritura que se le permite.
    if (papel !== 'recontador') exigirQueNadaEscribio(b);
  });
}
