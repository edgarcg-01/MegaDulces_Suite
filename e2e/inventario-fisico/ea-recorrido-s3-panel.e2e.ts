import { test, expect, type Page, type Locator, type Route } from '@playwright/test';
import { cpSync } from 'fs';
import { prepararSesion, tokenDe, type Bitacora } from './apoyo/servidor-falso';
import { SUPERVISOR } from './apoyo/personas';
import { Recorrido } from './apoyo/recorrido';

/**
 * `[EA.1.2]` Recorrido clic a clic de **S3, el panel del supervisor del 13+13** (`/almacen/inventory/sessions/:id/trece`),
 * en un teléfono (390 × 844, táctil). La pregunta de la pantalla: «¿qué detiene el acta ahora, y qué hago?».
 *
 * Un `test` por MOMENTO del día; en cada uno, un estado simulado y lo que el supervisor haría, con `antes()` antes de cada
 * acción. Las capturas y `pasos.md` quedan en `.resultados/ea/s3-panel/<momento>/`.
 *
 * ⚠️ Lo que este recorrido NO prueba (declarado):
 *  - Las formas de `Estado13`, `InventoryRackBoard` y la búsqueda salen de los TIPOS del front y de las plantillas de
 *    texto del servidor (`modelo.ts` `acta()`, `entradas-de-la-base.ts`); los nombres, códigos y horas son inventados.
 *  - Las ESCRITURAS no se recorren: «Soltar» y «Ver su teórico» son POST y el servidor falso los bloquea con un 403. Lo
 *    que se ve es el camino de FALLA de esos dos botones, no el de éxito.
 *  - «Hacer un tercer conteo» se anota y no se toca: sale a S2 («Recontar»), que pide una tarea con un POST.
 *  - Corre sobre el bundle PÚBLICO de producción: lo que se mide es lo desplegado, no lo que hay en disco.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FOLIO = '00000000-0000-4000-8000-0000000013a3';
/** El `sub` que el front lee del token del SUPERVISOR de prueba: así la pantalla lo reconoce como supervisor del folio. */
const YO = JSON.parse(Buffer.from(tokenDe(SUPERVISOR).split('.')[1], 'base64').toString('utf8')).sub as string;
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const dentroDe = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const uuid = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;

// ── Formas, armadas con los tipos `Estado13` e `InventoryRackBoard` ──────────────────────────────────────────────
type Cond = { numero: 1 | 2 | 3 | 4 | 5; nombre: string; medida: boolean; cumple: boolean; detalle: string };
const C = {
  anaqueles: (abiertos: string | null): Cond => ({ numero: 1, nombre: 'Todos los anaqueles cerrados', medida: true, cumple: !abiertos, detalle: abiertos ? `abiertos${abiertos}` : 'todos cerrados' }),
  recuentos: (det: string | null, cumple = false): Cond => ({ numero: 2, nombre: 'Recuentos, búsquedas y terceros conteos resueltos', medida: det !== null, cumple, detalle: det ?? 'no se puede medir con anaqueles abiertos' }),
  exactitud: (inferior: string | null): Cond => ({ numero: 3, nombre: 'Exactitud del inventario, límite inferior ≥ 95 %', medida: inferior !== null, cumple: inferior !== null && parseFloat(inferior) >= 95, detalle: inferior ? `límite inferior ${inferior} %` : 'sin muestra revisada: no medida' }),
  escalados: (sinVeredicto: string | null, pendientes = 0): Cond => ({ numero: 4, nombre: 'Nadie escalado con recuento pendiente', medida: !sinVeredicto, cumple: !sinVeredicto && pendientes === 0, detalle: sinVeredicto ? `sin veredicto de muestra: ${sinVeredicto}` : `${pendientes} recuentos de escalados pendientes` }),
  barrido: (hechos: number, de: number, medida: boolean): Cond => ({ numero: 5, nombre: 'Barrido hecho', medida, cumple: medida && de > 0 && hechos === de, detalle: `${hechos} de ${de} barridos hechos` }),
};

const CONTADORES = [
  { user_id: 'c-ana', nombre: 'Ana Contadora' },
  { user_id: 'c-beto', nombre: 'Beto Contador' },
  { user_id: 'c-elsa', nombre: 'Elsa Contadora' },
  { user_id: 'c-fito', nombre: 'Fito Contador' },
];
const RECONTADORES = [{ user_id: 'r-carla', nombre: 'Carla Recontadora' }, { user_id: 'r-dario', nombre: 'Dario Recontador' }];

function estadoBase(over: Record<string, unknown> = {}) {
  return {
    folio: { id: FOLIO, folio: 'INV-2026-00099', status: 'counting', sucursal: 'Sucursal de ensayo', es_prueba: true },
    pausa: null,
    acta: { cumple: false, exactitud: { medida: false, inferior: null, verificados: 0, sin_verificar: 0, universo: 0, muestra: { aciertos: 0, revisados: 0 } }, condiciones: [] as Cond[] },
    veredictos: [] as { user_id: string; nombre: string | null; ronda: 1 | 2; errores: number; veredicto: string }[],
    tareas: [] as { tipo: string; pendiente: number; tomada: number; hecha: number; cancelada: number }[],
    tomadas: [] as { tarea_id: string; tipo: string; user_id: string; nombre: string | null; desde: string | null }[],
    contadores: CONTADORES.map((c) => ({ ...c, termino: null as string | null })),
    recontadores: RECONTADORES,
    // ⚠️ UN supervisor: el ensayo es de 3 a 5 anaqueles y la regla es 1 por cada 8 contadores.
    supervisores: [{ user_id: YO, nombre: 'Supervisor de prueba' }],
    motor: { al_dia: true, faltan: 0, sobran: 0 },
    inconsistencias: [] as { codigo: string; motivo: string; entrada: string; ref: string | null }[],
    no_modelado: [] as string[],
    capturas_vs_count_1: { renglones: 0, no_cuadran: [] as string[] },
    ...over,
  };
}

type Rack = { code: string; status: 'free' | 'taken' | 'done'; holder?: string; silencio?: number | null; tomado?: number };
function tablero(racks: Rack[]) {
  const r = racks.map((x, i) => ({
    aisle_id: uuid(100 + i), code: x.code, name: null, pass: 1, status: x.status, walk_sequence: i + 1,
    holder: x.holder ? { user_id: `h-${x.holder}`, name: x.holder } : null,
    taken_at: x.status === 'taken' ? hace(x.tomado ?? 30) : null, minutos_tomado: x.status === 'taken' ? (x.tomado ?? 30) : null,
    finished_at: x.status === 'done' ? hace(60) : null, released_at: null, release_reason: null, personas: x.holder ? 1 : 0,
    productos_capturados: x.status === 'free' ? 0 : 12, ultima_captura: x.silencio == null ? null : hace(x.silencio),
    minutos_sin_capturar: x.silencio ?? null, closed_empty: x.status === 'done' ? false : null,
  }));
  return {
    folio: 'INV-2026-00099', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false, racks: r,
    resumen: { libres: racks.filter((x) => x.status === 'free').length, tomados: racks.filter((x) => x.status === 'taken').length, terminados: racks.filter((x) => x.status === 'done').length },
  };
}
const codigos = (n: number, desde = 1) => Array.from({ length: n }, (_, i) => `BA${String(desde + i).padStart(2, '0')}`);

/** Media mañana: 7 de 12 cerrados, un tercer conteo sin tomar, dos tareas tomadas hace mucho, muestras en curso. */
function mediaManana(over: Record<string, unknown> = {}) {
  return estadoBase({
    acta: {
      cumple: false,
      exactitud: { medida: false, inferior: null, verificados: 0, sin_verificar: 0, universo: 0, muestra: { aciertos: 0, revisados: 0 } },
      condiciones: [C.anaqueles(': BA08, BA09, BA10, BA11, BA12'), C.recuentos(null), C.exactitud(null), C.escalados('Ana Contadora, Beto Contador, Fito Contador'), C.barrido(0, 1, false)],
    },
    veredictos: [
      { user_id: 'c-ana', nombre: 'Ana Contadora', ronda: 1, errores: 0, veredicto: 'en_curso' },
      { user_id: 'c-beto', nombre: 'Beto Contador', ronda: 1, errores: 1, veredicto: 'en_curso' },
      { user_id: 'c-beto', nombre: 'Beto Contador', ronda: 2, errores: 0, veredicto: 'en_curso' },
      { user_id: 'c-elsa', nombre: 'Elsa Contadora', ronda: 1, errores: 0, veredicto: 'aprobado' },
    ],
    tareas: [
      { tipo: 'barrido', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
      { tipo: 'dirigido', pendiente: 3, tomada: 1, hecha: 4, cancelada: 0 },
      { tipo: 'muestra', pendiente: 8, tomada: 1, hecha: 12, cancelada: 0 },
      { tipo: 'tercer_conteo', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
    ],
    tomadas: [
      { tarea_id: 't-carla', tipo: 'dirigido', user_id: 'r-carla', nombre: 'Carla Recontadora', desde: hace(32) },
      { tarea_id: 't-dario', tipo: 'muestra', user_id: 'r-dario', nombre: 'Dario Recontador', desde: hace(18) },
    ],
    contadores: [
      { user_id: 'c-ana', nombre: 'Ana Contadora', termino: null },
      { user_id: 'c-beto', nombre: 'Beto Contador', termino: null },
      { user_id: 'c-elsa', nombre: 'Elsa Contadora', termino: hace(50) },
      { user_id: 'c-fito', nombre: 'Fito Contador', termino: null },
    ],
    ...over,
  });
}
const TABLERO_MEDIA = tablero([
  ...codigos(7).map((code) => ({ code, status: 'done' as const })),
  { code: 'BA08', status: 'taken', holder: 'Ana Contadora', silencio: 2, tomado: 40 },
  { code: 'BA09', status: 'taken', holder: 'Fito Contador', silencio: 27, tomado: 55 },
  { code: 'BA10', status: 'taken', holder: 'Beto Contador', silencio: null, tomado: 6 },
  { code: 'BA11', status: 'free' },
  { code: 'BA12', status: 'free' },
]);

// ── El servidor de esta superficie: sólo lectura, con un estado que la prueba cambia a media marcha ────────────────
type Respuesta = { cuerpo: unknown } | { status: number; cuerpo: unknown } | 'red';
interface Escena { estado: Respuesta; tablero: Respuesta; busqueda?: unknown }

async function abrir(page: Page, escena: Escena): Promise<{ b: Bitacora; fallos: string[] }> {
  const b = await prepararSesion(page, { persona: SUPERVISOR });
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(String(e?.stack ?? e).slice(0, 400)));
  const servir = async (route: Route, r: Respuesta) => {
    if (r === 'red') return route.abort('internetdisconnected');
    const status = 'status' in r ? r.status : 200;
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(r.cuerpo) });
  };
  // Registrada DESPUÉS del atrapa-todo: se evalúa antes. ⛔ Sólo contesta GET; lo demás cae al atrapa-todo, que lo bloquea.
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = req.url();
    if (req.method() !== 'GET') return route.fallback();
    if (url.includes(`/counts/${FOLIO}/trece/estado`)) return servir(route, escena.estado);
    if (url.includes(`/counts/${FOLIO}/rack/board`)) return servir(route, escena.tablero);
    if (url.includes(`/counts/${FOLIO}/products/search`)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(escena.busqueda ?? { q: '', aisle_id: null, modo: 'nada', productos: [], total: 0, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null }) });
    return route.fallback();
  });
  await page.goto(`/almacen/inventory/sessions/${FOLIO}/trece`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(600);
  return { b, fallos };
}

/** Al cierre de cada momento: ninguna escritura fuera de las que el recorrido intentó a propósito, y ningún error de la página. */
async function cerrar(page: Page, r: Recorrido, x: { b: Bitacora; fallos: string[] }, escriturasEsperadas: RegExp[] = []) {
  r.guardar();
  // Otra corrida de la suite limpia `.resultados/` al arrancar: con EA_COPIA, el recorrido se copia a un lugar que nadie limpia.
  if (process.env.EA_COPIA) cpSync(`${__dirname}/.resultados/ea/${r.superficie}`, `${process.env.EA_COPIA}/${r.superficie}`, { recursive: true });
  const ajenas = x.b.escrituras.filter((e) => !/\/api\/(telemetry|uso)(\/|$|\?)/.test(e) && !escriturasEsperadas.some((p) => p.test(e)));
  console.log(`[${r.superficie}] escrituras bloqueadas: ${x.b.escrituras.length ? x.b.escrituras.join(' | ') : '(ninguna)'}`);
  console.log(`[${r.superficie}] GET sin simular: ${x.b.sinSimular.length ? [...new Set(x.b.sinSimular.map((u) => u.replace(/\?.*$/, '')))].join(' | ') : '(ninguno)'}`);
  expect(ajenas, 'una escritura que el recorrido no intentó').toEqual([]);
  expect(x.fallos, 'errores de la página (hueco de la simulación)').toEqual([]);
  await expect(page.getByText('Algo falló en esta pantalla')).toHaveCount(0);
}

/**
 * ⚠️ El instrumento cuenta como «primera vista» todo lo que cae dentro de los 844 px, pero la barra de abajo de la suite
 * (Inventario · Ubicaciones · Conteo · Más) es fija y TAPA el final de la pantalla. Aquí se mide dónde empieza: lo que
 * queda debajo de esa raya no se ve aunque el instrumento diga que sí.
 */
async function rayaDeAbajo(page: Page): Promise<number> {
  return page.evaluate(() => {
    const H = window.innerHeight;
    const W = window.innerWidth;
    // Lo que está pintado en el último renglón de la pantalla, y su ancestro más alto que siga siendo «la barra»
    // (ancho de pantalla y abajo): ahí empieza lo que tapa. Sin barra, la raya es el borde de la pantalla.
    let top = H;
    for (let el = document.elementFromPoint(W / 2, H - 6) as Element | null; el && el !== document.body; el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (r.top > H * 0.6 && r.bottom >= H - 2 && r.width > W * 0.8) top = Math.min(top, r.top);
      else if (r.top <= H * 0.6) break;
    }
    return Math.round(top);
  });
}

/** Lo que el supervisor tiene que tocar: se anota donde está (¿se ve sin bajar?) y, si está abajo o tapado, se baja y se anota otra vez. */
async function hastaAlli(page: Page, r: Recorrido, nombre: string, loc: Locator) {
  const raya = await rayaDeAbajo(page);
  const p = await r.antes(nombre, loc);
  const o = p.objetivo;
  if (o && (!o.enLaPrimeraVista || o.y + o.alto > raya)) {
    console.log(`[${r.superficie}] «${o.rotulo}» a y=${o.y} (alto ${o.alto}); la barra de abajo empieza en y=${raya}: hay que bajar`);
    await loc.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await r.antes(`${nombre} (tras bajar: estaba a y=${o.y}, la barra de abajo tapa desde y=${raya})`, loc);
  }
}
async function yDe(page: Page, sel: string) {
  const bb = await page.locator(sel).first().boundingBox().catch(() => null);
  return bb ? Math.round(bb.y) : -1;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
test('M1 · al arrancar: todo abierto, nada que recontar todavía', async ({ page }) => {
  const x = await abrir(page, {
    estado: { cuerpo: estadoBase({ acta: { cumple: false, exactitud: estadoBase().acta.exactitud, condiciones: [C.anaqueles(' (12): BA01, BA02, BA03, BA04, BA05, BA06 y 6 más'), C.recuentos(null), C.exactitud(null), C.escalados(null, 0), C.barrido(0, 0, false)] } }) },
    tablero: { cuerpo: tablero([
      { code: 'BA01', status: 'taken', holder: 'Ana Contadora', silencio: null, tomado: 3 },
      { code: 'BA02', status: 'taken', holder: 'Beto Contador', silencio: 1, tomado: 3 },
      { code: 'BA03', status: 'taken', holder: 'Elsa Contadora', silencio: null, tomado: 2 },
      ...codigos(9, 4).map((code) => ({ code, status: 'free' as const })),
    ]) },
  });
  const r = new Recorrido(page, 's3-panel/m1-arranque');
  await expect(page.locator('.t13-v-tit')).toContainText(/Contando: \d+ de \d+ anaqueles cerrados/);
  console.log(`[M1] la barra de abajo tapa desde y=${await rayaDeAbajo(page)} · el encabezado del panel termina en y=${await page.locator('.t13-head').boundingBox().then((x) => Math.round((x?.y ?? 0) + (x?.height ?? 0)))}`);
  console.log(`[M1] veredicto y=${await yDe(page, '.t13-v-tit')} · «Lo que espera» y=${await yDe(page, '#t13-espera')} · «El acta» y=${await yDe(page, '#t13-acta')}`);
  await r.antes('llega al panel: ¿qué detiene el acta?');
  const actualizar = page.getByRole('button', { name: /Actualizar/ });
  await hastaAlli(page, r, 'quiere saber si lo que ve es de ahora: «Actualizar»', actualizar);
  await actualizar.click();
  await page.waitForTimeout(500);
  const ayuda = page.getByRole('button', { name: /Ayuda: Inventario 13\+13/ });
  await hastaAlli(page, r, 'no entiende «NO MEDIDA» ni «Falta» en rojo a primera hora: abre la ayuda', ayuda);
  await ayuda.click();
  await page.waitForTimeout(700);
  const cajon = await page.locator('.p-drawer').first().boundingBox().catch(() => null);
  console.log(`[M1] cajón de ayuda: x=${Math.round(cajon?.x ?? NaN)} ancho=${Math.round(cajon?.width ?? NaN)} (pantalla 390)`);
  await r.antes('lee la ayuda en el teléfono');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await r.antes('cierra la ayuda; vuelve al panel');
  await cerrar(page, r, x);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
test('M2 · media mañana: tercer conteo sin tomar, tareas tomadas viejas, muestras en curso, un anaquel callado', async ({ page }) => {
  const x = await abrir(page, {
    estado: { cuerpo: mediaManana() },
    tablero: { cuerpo: TABLERO_MEDIA },
    busqueda: {
      q: 'mazapan', aisle_id: null, modo: 'busqueda', total: 2, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null,
      productos: [
        { product_id: uuid(501), nombre: 'MAZAPAN CHICO 30 PZ', marca: null, sku: '10234', barcode: null, presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }], en_este_anaquel: false, por: 'nombre' },
        { product_id: uuid(502), nombre: 'MAZAPAN GRANDE 16 PZ', marca: null, sku: '10235', barcode: null, presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }], en_este_anaquel: false, por: 'nombre' },
      ],
    },
  });
  const r = new Recorrido(page, 's3-panel/m2-media-manana');
  await expect(page.locator('.t13-v-tit')).toContainText(/Contando: \d+ de \d+ anaqueles cerrados/);
  console.log(`[M2] veredicto y=${await yDe(page, '.t13-v-tit')} · botón tercer conteo y=${await yDe(page, '.t13-v-btn')} · «Tomadas hace más» y=${await yDe(page, '.t13-h3')} · «El acta» y=${await yDe(page, '#t13-acta')} · «Anaqueles» y=${await yDe(page, '#t13-anaq')}`);

  // 1. El tercer conteo: se anota, NO se toca (sale a S2 con un POST).
  const tercer = page.getByRole('button', { name: /Hacer un tercer conteo/ });
  await hastaAlli(page, r, 'hay un tercer conteo sin tomar: «Hacer un tercer conteo» (NO se toca: sale a S2)', tercer);
  await page.evaluate(() => window.scrollTo(0, 0));

  // 2. Soltar la tarea de quien se fue.
  const soltar = page.getByRole('button', { name: 'Soltar la tarea de Carla Recontadora' });
  await hastaAlli(page, r, 'Carla lleva 32 min con un recuento: «Soltar» su tarea', soltar);
  await soltar.click();
  await page.waitForTimeout(900);
  await r.antes('después de «Soltar» (el servidor falso bloquea el POST: se ve el camino de FALLA)');

  // 3. El anaquel callado: el protocolo dice «suelta el anaquel».
  const anaq = page.getByRole('heading', { name: 'Anaqueles', exact: true });
  await hastaAlli(page, r, 'el protocolo: «un anaquel tomado hace mucho y sin avance → suelta el anaquel». Busca cómo', anaq);
  await page.getByText('BA09', { exact: true }).scrollIntoViewIfNeeded().catch(() => undefined);
  await r.antes('BA09 lleva 27 min sin capturas: ¿dónde se suelta? (no hay control)');

  // 4. Ver el teórico de UN producto.
  const teo = page.locator('summary', { hasText: 'Ver el teórico de un producto' });
  await hastaAlli(page, r, 'quiere el teórico de un producto: abre «Ver el teórico de un producto»', teo);
  await teo.click();
  await page.waitForTimeout(300);
  const campo = page.locator('#t13-q');
  await hastaAlli(page, r, 'lee el aviso y toca el campo «Producto»', campo);
  await campo.click();
  await page.keyboard.type('mazapan');
  const buscar = page.getByRole('button', { name: 'Buscar' });
  await hastaAlli(page, r, 'escribió «mazapan»: toca «Buscar» (el teclado del teléfono NO se simula)', buscar);
  await buscar.click();
  await page.waitForTimeout(600);
  const ver = page.getByRole('button', { name: 'Ver su teórico' }).first();
  await hastaAlli(page, r, 'dos candidatos: toca «Ver su teórico» del primero (sin confirmación)', ver);
  await ver.click();
  await page.waitForTimeout(900);
  await r.antes('después de «Ver su teórico» (POST bloqueado: camino de FALLA)');
  await cerrar(page, r, x, [/\/trece\/recuento\/t-carla\/soltar/, /\/trece\/teorico/]);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
test('M3 · anaqueles cerrados, con inconsistencias del motor', async ({ page }) => {
  const x = await abrir(page, {
    estado: { cuerpo: estadoBase({
      acta: { cumple: false, exactitud: { medida: true, inferior: 0.934, verificados: 180, sin_verificar: 60, universo: 240, muestra: { aciertos: 50, revisados: 52 } },
        condiciones: [C.anaqueles(null), C.recuentos('2 tareas pendientes, 1 productos en espera'), C.exactitud('93.4'), C.escalados(null, 0), C.barrido(1, 1, true)] },
      tareas: [
        { tipo: 'busqueda', pendiente: 2, tomada: 0, hecha: 3, cancelada: 0 },
        { tipo: 'dirigido', pendiente: 0, tomada: 0, hecha: 9, cancelada: 1 },
        { tipo: 'muestra', pendiente: 0, tomada: 0, hecha: 52, cancelada: 0 },
        { tipo: 'barrido', pendiente: 0, tomada: 0, hecha: 1, cancelada: 0 },
      ],
      contadores: CONTADORES.map((c, i) => ({ ...c, termino: hace(40 + i * 5) })),
      veredictos: CONTADORES.map((c) => ({ user_id: c.user_id, nombre: c.nombre, ronda: 1 as const, errores: 0, veredicto: 'aprobado' })),
      // ⚠️ Formas de las plantillas del servidor (`modelo.ts` exigir(), `entradas-de-la-base.ts`): el modelo trabaja con ids.
      inconsistencias: [{ codigo: 'NIVEL_DESCONOCIDO', motivo: `${uuid(104)}-${uuid(904)}: fuera del croquis`, entrada: 'captura', ref: uuid(7001) }],
      no_modelado: [`captura ${uuid(7002)} sin equivalencia a la unidad de Kepler: entra con el número tal como se tecleó`, `anaquel ${uuid(111)} sin niveles activos en el croquis`],
      capturas_vs_count_1: { renglones: 240, no_cuadran: [uuid(8001), uuid(8002), uuid(8003)] },
    }) },
    tablero: { cuerpo: tablero(codigos(12).map((code) => ({ code, status: 'done' as const }))) },
  });
  const r = new Recorrido(page, 's3-panel/m3-inconsistencias');
  await expect(page.locator('.t13-v-tit')).toContainText('Falta: Recuentos, búsquedas y terceros conteos resueltos');
  console.log(`[M3] veredicto y=${await yDe(page, '.t13-v-tit')} · desplegable y=${await yDe(page, 'summary')}`);
  await r.antes('todos los anaqueles cerrados: ¿qué detiene el acta ahora?');
  const inc = page.locator('summary', { hasText: 'Lo que el motor no pudo reconstruir' });
  await hastaAlli(page, r, 've «Lo que el motor no pudo reconstruir · N»: lo abre', inc);
  await inc.click();
  await page.waitForTimeout(300);
  await inc.scrollIntoViewIfNeeded();
  await r.antes('lee lo que el motor no pudo reconstruir: ¿qué hace con esto?');
  await cerrar(page, r, x);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
test('M4 · el motor no está al día, y después el tablero de anaqueles no se lee', async ({ page }) => {
  const escena: Escena = { estado: { cuerpo: mediaManana({ motor: { al_dia: false, faltan: 3, sobran: 1 } }) }, tablero: { cuerpo: TABLERO_MEDIA } };
  const x = await abrir(page, escena);
  const r = new Recorrido(page, 's3-panel/m4-motor-y-tablero');
  await expect(page.getByText(/el motor no está al día/)).toBeVisible();
  console.log(`[M4] veredicto y=${await yDe(page, '.t13-v-tit')} · aviso del motor y=${await yDe(page, '.t13-aviso')}`);
  await r.antes('el motor no está al día: ¿le cree a lo que ve?');
  escena.tablero = { status: 500, cuerpo: { message: 'Internal server error' } };
  const actualizar = page.getByRole('button', { name: /Actualizar/ });
  await hastaAlli(page, r, 'toca «Actualizar» (esta vez el tablero de anaqueles falla)', actualizar);
  await actualizar.click();
  await page.waitForTimeout(800);
  await r.antes('con el tablero sin leer: la tira y la sección de anaqueles');
  await page.getByRole('heading', { name: 'Anaqueles', exact: true }).scrollIntoViewIfNeeded();
  await r.antes('la sección «Anaqueles» sin tablero');
  await cerrar(page, r, x);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
test('M5 · alto temprano: conteo en pausa, cuatro contadores escalados', async ({ page }) => {
  const x = await abrir(page, {
    estado: { cuerpo: mediaManana({
      pausa: { hasta: dentroDe(12), motivo: 'Alto temprano (D-F10): 4 de los primeros 5 contadores escalaron. Se repasan los 3 errores más frecuentes.' } /* el texto LITERAL que escribe `reconciliador.ts` */,
      // Con los cuatro escalados, la 4 ya está medida y no cumple: quedan sus recuentos (`modelo.ts` acta()).
      acta: { cumple: false, exactitud: estadoBase().acta.exactitud, condiciones: [C.anaqueles(': BA08, BA09, BA10, BA11, BA12'), C.recuentos(null), C.exactitud(null), C.escalados(null, 4), C.barrido(0, 1, false)] },
      veredictos: CONTADORES.map((c) => ({ user_id: c.user_id, nombre: c.nombre, ronda: 2 as const, errores: 2, veredicto: 'escalado' })),
      tareas: [
        { tipo: 'escalamiento', pendiente: 4, tomada: 0, hecha: 0, cancelada: 0 },
        { tipo: 'muestra', pendiente: 0, tomada: 0, hecha: 40, cancelada: 0 },
        { tipo: 'tercer_conteo', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
      ],
      tomadas: [],
    }) },
    tablero: { cuerpo: TABLERO_MEDIA },
  });
  const r = new Recorrido(page, 's3-panel/m5-pausa');
  await expect(page.getByText(/Conteo en pausa hasta las/)).toBeVisible();
  console.log(`[M5] pausa y=${await yDe(page, '.t13-pausa')} · veredicto y=${await yDe(page, '.t13-v-tit')} · «Personas» y=${await yDe(page, '#t13-gente')}`);
  await r.antes('hay pausa: ¿hasta cuándo, por qué y qué hago?');
  const gente = page.getByRole('heading', { name: 'Personas', exact: true });
  await hastaAlli(page, r, 'el capitán busca a los escalados (el protocolo: «dos o más escalados → alto temprano»)', gente);
  await cerrar(page, r, x);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
test('M6 · al final: el acta cumple sus cinco condiciones', async ({ page }) => {
  const x = await abrir(page, {
    estado: { cuerpo: estadoBase({
      folio: { id: FOLIO, folio: 'INV-2026-00099', status: 'review', sucursal: 'Sucursal de ensayo', es_prueba: true },
      acta: { cumple: true, exactitud: { medida: true, inferior: 0.962, verificados: 230, sin_verificar: 10, universo: 240, muestra: { aciertos: 52, revisados: 52 } },
        condiciones: [C.anaqueles(null), C.recuentos('0 tareas pendientes, 0 productos en espera', true), C.exactitud('96.2'), C.escalados(null, 0), C.barrido(1, 1, true)] },
      tareas: [
        { tipo: 'busqueda', pendiente: 0, tomada: 0, hecha: 5, cancelada: 0 },
        { tipo: 'dirigido', pendiente: 0, tomada: 0, hecha: 9, cancelada: 1 },
        { tipo: 'muestra', pendiente: 0, tomada: 0, hecha: 52, cancelada: 0 },
        { tipo: 'tercer_conteo', pendiente: 0, tomada: 0, hecha: 2, cancelada: 0 },
        { tipo: 'barrido', pendiente: 0, tomada: 0, hecha: 1, cancelada: 0 },
      ],
      contadores: CONTADORES.map((c, i) => ({ ...c, termino: hace(90 + i * 5) })),
      veredictos: CONTADORES.map((c) => ({ user_id: c.user_id, nombre: c.nombre, ronda: 1 as const, errores: 0, veredicto: 'aprobado' })),
    }) },
    tablero: { cuerpo: tablero(codigos(12).map((code) => ({ code, status: 'done' as const }))) },
  });
  const r = new Recorrido(page, 's3-panel/m6-final');
  await expect(page.locator('.t13-v-tit')).toContainText('El acta cumple sus 5 condiciones.');
  console.log(`[M6] veredicto y=${await yDe(page, '.t13-v-tit')}`);
  await r.antes('todo cumple: ¿y ahora qué hago?');
  const acta = page.getByRole('heading', { name: 'El acta', exact: true });
  await hastaAlli(page, r, 'baja a confirmar las cinco condiciones', acta);
  await cerrar(page, r, x);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
test('M7 · sin red: al abrir, y en una relectura con el panel ya leído', async ({ page }) => {
  const escena: Escena = { estado: 'red', tablero: 'red' };
  const x = await abrir(page, escena);
  const r = new Recorrido(page, 's3-panel/m7-sin-red');
  const reintentar = page.getByRole('button', { name: /Reintentar/ });
  await hastaAlli(page, r, 'abre el panel sin red: «Reintentar»', reintentar);
  escena.estado = { cuerpo: mediaManana() };
  escena.tablero = { cuerpo: TABLERO_MEDIA };
  await reintentar.click();
  await page.waitForTimeout(800);
  await r.antes('volvió la red: el panel leído');
  escena.estado = 'red';
  escena.tablero = 'red';
  const actualizar = page.getByRole('button', { name: /Actualizar/ });
  await hastaAlli(page, r, 'se cae la red y toca «Actualizar» (lo mismo pasa sola cada minuto)', actualizar);
  await actualizar.click();
  await page.waitForTimeout(800);
  await r.antes('la relectura falló: ¿qué queda del panel?');
  await cerrar(page, r, x);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
test('M8 · 403: el servidor le niega el estado', async ({ page }) => {
  const x = await abrir(page, { estado: { status: 403, cuerpo: { statusCode: 403, message: 'Forbidden resource' } }, tablero: { status: 403, cuerpo: { statusCode: 403, message: 'Forbidden resource' } } });
  const r = new Recorrido(page, 's3-panel/m8-403');
  await r.antes('abre el panel de un folio que no le toca');
  await cerrar(page, r, x);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
test('M9 · el capitán (no es supervisor de este folio) a media mañana', async ({ page }) => {
  const x = await abrir(page, { estado: { cuerpo: mediaManana({ supervisores: [{ user_id: 's-otro', nombre: 'Supervisor del piso' }] }) }, tablero: { cuerpo: TABLERO_MEDIA } });
  const r = new Recorrido(page, 's3-panel/m9-capitan');
  await expect(page.getByRole('link', { name: 'Detalle del folio' })).toBeVisible();
  await r.antes('el capitán llega: ¿qué detiene el acta y qué hace él?');
  const viejas = page.locator('.t13-h3', { hasText: 'Tomadas hace más' });
  await hastaAlli(page, r, 've las tareas viejas: ¿puede soltarlas?', viejas);
  await cerrar(page, r, x);
});
