import { test, expect, type Page, type Route } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { sesion, contexto, quieta } from '../reestructura/comun';
import { cortados, medir } from '../reestructura/medir';

/**
 * `[CB.62.4]` **Bancos › Contra Kepler › Comisiones, medido contra PRODUCCIÓN.**
 *
 * Contesta tres preguntas que ninguna compuerta contesta, y ninguna se cree sin su control:
 *
 *   0. ¿El instrumento ve? Una ruta real contesta 200 y una **inventada** 404. Si ese control falla, ninguna
 *      medición de abajo se publica (skill `auditoria-diseno` §4: todo instrumento arranca con una respuesta
 *      que ya se conoce).
 *   1. ¿La pantalla **dice la verdad**? Lo que pinta en «Listos» se cruza contra un **testigo independiente**:
 *      la misma consulta pedida por el runner, que no pasa por la página. ⭐ Ese es el cruce que caza el
 *      defecto canónico —una lista que esconde filas mientras el rótulo afirma otra cosa— y el que el
 *      control negativo `E2E_MUTANTE=esconde` ejerce a propósito.
 *   2. ⭐⭐ `[CB.62.41]` ¿Los endpoints que ESCRIBÍAN se retiraron de verdad? `POST …/generar` y
 *      `POST …/terminar-finanzas` tienen que contestar **404** en el servidor desplegado. Un botón quitado
 *      del template con el endpoint vivo detrás sigue estando a un `curl` de distancia (D6, D3).
 *
 * ── Lo que esta prueba NO puede decir ────────────────────────────────────────────────────────────────────
 *   - Que el escritor escribe BIEN: eso es el canario de una cuenta real, documento por documento
 *     (`ops/prod/ensayo-comisiones-kepler/README.md`), no esto.
 *   - Que la bitácora quedó en cero filas: desde el navegador no se ve la base. Se mide aparte, leyendo
 *     `finance.bank_commission_kepler_days` en sólo lectura, y se declara en el informe.
 *   - Que el motor esté escribiendo BIEN hoy: el caso 3 lee la línea del motor y la reporta, pero que diga
 *     «escribió 0» puede ser lo normal (no había nada) o un atasco. Eso se mide en la bitácora, aparte.
 */

const BASE = process.env.E2E_BASE_URL || 'https://megadulcessuite.com';
const RES = path.join(__dirname, '.resultados');
/** El periodo de Bancos (el resto de la pantalla); la propuesta de comisiones va por días, no por periodo. */
const PERIODO = process.env.E2E_PERIODO || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
const RUTA = `/finanzas/bancos?view=comisiones&period=${PERIODO}`;
/** Control negativo: la página recibe UN día listo de menos y el resumen intacto. El caso 1 debe salir ROJO. */
const MUTANTE = process.env.E2E_MUTANTE === 'esconde';
/* [CB.62.41] Acá vivia EJERCER_DIAL (E2E_ESCRIBE_GENERAR): el interruptor que hacia falta para que
   el caso 4 mandara un POST real. Ya no hay POST que mandar, asi que el caso 4 corre SIEMPRE. */

const { token, rol, vence } = sesion();
const SIN_SESION = !token
  && 'Sin sesión: corré primero `node e2e/reestructura/iniciar-sesion.js "$HOME/.md-token"` y pasá MD_TOKEN_FILE.';

interface Cargo { id: string; importe: number; kepler_pago: string | null }
interface Dia { sucursal: string; dia_venta: string; banco: string; estado: string; total: number; cargos: Cargo[] }
interface Propuesta {
  medido: boolean; motivo: string | null; desde: string; hasta: string;
  descarga: { hasta: string | null; subida_en: string | null };
  dias: Dia[]; por_revisar: unknown[]; huerfanos: unknown[];
  resumen: { cargos: number; listos: number; ya_en_kepler: number; gasto_capturado_sin_pago: number; esperando_sucursal: number; por_revisar: number; monto_listo: number };
}

/** Lo que se guarda al final, para poder citarlo. ⛔ No se versiona: trae cifras reales del negocio. */
const informe: Record<string, unknown> = { base: BASE, ruta: RUTA, cuando: new Date().toISOString(), rol, vence, mutante: MUTANTE };
const anotar = (k: string, v: unknown): void => { informe[k] = v; };

test.afterAll(() => {
  fs.mkdirSync(RES, { recursive: true });
  fs.writeFileSync(path.join(RES, 'comisiones-kepler.json'), JSON.stringify(informe, null, 2));
});

/**
 * La página, blindada: **sólo `GET` sale**; cualquier escritura se aborta y se anota. Con `E2E_MUTANTE=esconde`
 * además le quita un día listo a la respuesta de la propuesta **sin tocar el resumen**, que es el defecto que
 * el caso 1 tiene que cazar. Guarda la URL exacta que la página pidió, para que el testigo repita ESA y no una
 * parecida.
 */
async function blindarYRegistrar(page: Page): Promise<{ abortadas: string[]; telemetria: string[]; urlPropuesta: string | null; mutadas: number; msPropuesta: number | null }> {
  const reg = { abortadas: [] as string[], telemetria: [] as string[], urlPropuesta: null as string | null, mutadas: 0, msPropuesta: null as number | null };
  // El tiempo de la consulta de comisiones SOLA: sin él, los segundos del arranque de toda la Suite se le
  // cargan a esta pantalla y se acusa al lugar equivocado.
  page.on('requestfinished', (q) => {
    if (!new URL(q.url()).pathname.endsWith('/finance/bank/comisiones-kepler')) return;
    try {
      const t = q.timing(); // síncrono: devuelve ResourceTiming, no una promesa
      if (t.responseEnd > 0) reg.msPropuesta = Math.round(t.responseEnd);
    } catch { /* la petición ya no está */ }
  });
  await page.route('**/api/**', async (r: Route) => {
    const q = r.request();
    const u = new URL(q.url());
    if (q.method() !== 'GET') {
      // La telemetría de uso (`analytics.ui_usage`) la manda CUALQUIER pantalla de la Suite y no es del flujo:
      // se aborta igual —esta visita no debe contar como uso real— pero se anota aparte, para que no se lea
      // como «la pantalla de Comisiones intentó escribir».
      (/\/telemetry\//.test(u.pathname) ? reg.telemetria : reg.abortadas).push(`${q.method()} ${u.pathname}`);
      return r.abort('blockedbyclient');
    }
    const esPropuesta = u.pathname.endsWith('/finance/bank/comisiones-kepler');
    if (esPropuesta) reg.urlPropuesta = u.pathname + u.search;
    if (!esPropuesta || !MUTANTE) return r.continue();

    const resp = await r.fetch();
    const j = (await resp.json()) as Propuesta;
    const i = (j.dias ?? []).findIndex((d) => d.estado === 'lista');
    if (i >= 0) { j.dias.splice(i, 1); reg.mutadas++; }
    return r.fulfill({ response: resp, body: JSON.stringify(j), headers: { 'content-type': 'application/json' } });
  });
  return reg;
}

test.describe.configure({ mode: 'serial' });

test.describe('[CB.62.4] Comisiones de terminal, contra producción', () => {
  test('0 · control del instrumento: la consulta real contesta y una inventada NO', async ({ playwright }) => {
    test.skip(!!SIN_SESION, SIN_SESION || '');
    const api = await playwright.request.newContext({ baseURL: BASE, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

    const real = await api.get('/api/finance/bank/comisiones-kepler?dias=14');
    const inventada = await api.get('/api/finance/bank/comisiones-kepler-que-no-existe');
    const sinSesion = await (await playwright.request.newContext({ baseURL: BASE })).get('/api/finance/bank/comisiones-kepler?dias=14');
    anotar('control', { real: real.status(), inventada: inventada.status(), sin_sesion: sinSesion.status() });

    // Si estas tres no se cumplen, lo que midan los casos siguientes no significa nada.
    expect(real.status(), 'la consulta real debe contestar 200').toBe(200);
    expect(inventada.status(), 'una ruta inventada debe dar 404 (si da 200, el instrumento no distingue)').toBe(404);
    expect(sinSesion.status(), 'sin sesión debe dar 401 (si da 200, la pantalla está abierta a cualquiera)').toBe(401);

    const p = (await real.json()) as Propuesta;
    anotar('propuesta', {
      medido: p.medido, motivo: p.motivo, desde: p.desde, hasta: p.hasta, descarga: p.descarga,
      resumen: p.resumen, dias: p.dias.length, listos_dias: p.dias.filter((d) => d.estado === 'lista').length,
    });
    await api.dispose();
  });

  test('1 · la pantalla abre con su veredicto y no esconde ni una fila', async ({ browser, playwright }) => {
    test.skip(!!SIN_SESION, SIN_SESION || '');
    const ctx = await contexto(browser, token);
    const page = await ctx.newPage();
    const errores: string[] = [];
    page.on('pageerror', (e) => errores.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errores.push(m.text().slice(0, 200)); });
    const reg = await blindarYRegistrar(page);

    const t0 = Date.now();
    await page.goto(RUTA);
    await expect(page.locator('#cm-titulo'), 'la pantalla de Comisiones debe abrir').toBeVisible({ timeout: 45_000 });
    const t = await quieta(page, t0);

    // El testigo INDEPENDIENTE: la misma consulta que pidió la página, pedida de nuevo sin pasar por ella.
    // ⛔ `urlPropuesta` ya viene con su `/api` (es el pathname que pidió el navegador): anteponerle otro da
    // /api/api/… → 404, y el 404 llega acá como un objeto sin `dias`, que es un TypeError y no un diagnóstico.
    const api = await playwright.request.newContext({ baseURL: BASE, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
    const tApi = Date.now();
    const resp = await api.get(reg.urlPropuesta ?? '/api/finance/bank/comisiones-kepler?dias=14');
    const verdad = (await resp.json()) as Propuesta;
    const msApi = Date.now() - tApi;
    await api.dispose();
    expect(resp.status(), `el testigo independiente debe contestar 200 (pidió ${reg.urlPropuesta})`).toBe(200);
    expect(Array.isArray(verdad.dias), 'el testigo debe traer la propuesta con sus días').toBe(true);

    const listosApi = verdad.dias.filter((d) => d.estado === 'lista');
    const filas = page.locator('#cm-listos').locator('xpath=../..').locator('tbody tr');
    const pintadas = (await filas.count()) - (await page.locator('#cm-listos').locator('xpath=../..').locator('tbody .surf-empty').count());
    const m = await medir(page);
    const vacio = await page.locator('.cm-vacio').count();

    // ⭐ CONTROL DEL INSTRUMENTO, con la respuesta sabida de antemano: se planta un texto que NO cabe en
    // su caja y se comprueba que `cortados()` lo encuentra. Sin esto, un `[]` no distingue «la pantalla
    // está bien» de «la medición no ve nada» — que es justo lo que pasó el 2026-11-26: la primera versión
    // sólo miraba el desborde de la VENTANA y habría dado cero para siempre.
    const CEBO = 'CONTROL: este texto no cabe en su caja y tiene que salir en la lista';
    await page.evaluate((t) => {
      const d = document.createElement('div');
      d.id = 'control-cortado';
      d.textContent = t;
      d.setAttribute('style', 'position:fixed;top:0;left:0;width:60px;overflow-x:hidden;white-space:nowrap;z-index:-1');
      document.body.appendChild(d);
    }, CEBO);
    const conCebo = await cortados(page, 30);
    await page.evaluate(() => document.getElementById('control-cortado')?.remove());
    const textosCortados = await cortados(page);
    // ⭐ El segundo cruce, entre dos cosas que la persona VE: el titular dice «N cargos» y la tabla agrupa esos
    // cargos por día de venta. Medido el 2026-11-26: 16 cargos en 5 días, 214 en 46, 180 en 4 cuentas, 20 en 10
    // bloques — o sea las secciones **agrupan**, no esconden. Si alguna vez la suma de la columna «Cargos» no da
    // el número del titular, o el titular cuenta otra cosa, o la tabla está dejando filas fuera.
    const cargosPintados = (await filas.locator('td:nth-child(4)').allInnerTexts())
      .map((s) => Number(s.replace(/[^\d]/g, ''))).filter((n) => Number.isFinite(n))
      .reduce((s, n) => s + n, 0);

    anotar('pantalla', {
      // Tres relojes distintos, para no acusar al lugar equivocado: la pantalla entera (incluye arrancar la
      // Suite), la consulta de comisiones dentro del navegador, y la misma consulta sin navegador.
      ms_hasta_quieta: t.ms, ms_consulta_en_pantalla: reg.msPropuesta, ms_consulta_sola: msApi,
      seguia_cargando: t.seguia_cargando, errores_de_consola: errores.slice(0, 6),
      escrituras_abortadas: reg.abortadas, telemetria_abortada: reg.telemetria,
      url_que_pidio: reg.urlPropuesta, mutadas: reg.mutadas,
      primario: (await page.locator('.cm-primary').first().textContent())?.replace(/\s+/g, ' ').trim(),
      secundario: (await page.locator('.cm-secondary').first().textContent())?.replace(/\s+/g, ' ').trim(),
      cifras_del_strip: await page.locator('app-metric-strip').getByRole('button').allInnerTexts().catch(() => []),
      listos_pintados: pintadas, listos_segun_api: listosApi.length, seccion_vacia: vacio === 1,
      cargos_pintados: cargosPintados, cargos_del_titular: verdad.resumen.listos,
      monto_listo_api: verdad.resumen.monto_listo, suma_total_dias_listos: listosApi.reduce((s, d) => s + Number(d.total), 0),
      medicion: m, textos_cortados: textosCortados, control_del_cebo: conCebo.some((x) => x.includes('CONTROL:')),
    });
    await page.screenshot({ path: path.join(RES, 'comisiones-prod.png'), fullPage: true });

    // ⛔ Ninguna escritura salió del navegador.
    expect(reg.abortadas, 'la pantalla no debe intentar ninguna escritura').toEqual([]);
    expect(errores.filter((e) => !/cloudflareinsights|beacon\.min\.js/.test(e)), 'sin errores de la app en consola').toEqual([]);
    // ⭐ El cruce: lo pintado contra el testigo. El mutante `esconde` lo pone rojo aquí.
    if (listosApi.length === 0) {
      expect(vacio, 'con cero días listos la sección debe decirlo, no quedar en blanco').toBe(1);
    } else {
      expect(pintadas, 'la tabla de «Listos» debe pintar TODOS los días listos que la API reporta').toBe(listosApi.length);
      expect(cargosPintados, 'los cargos de la tabla deben sumar los que anuncia el titular (agrupar sí, esconder no)').toBe(verdad.resumen.listos);
    }
    expect(t.seguia_cargando, 'la pantalla no puede quedarse en «Cargando»').toBe(false);
    // Primero el control: si el cebo NO sale, la lista de textos cortados no significa nada y no se publica.
    expect(conCebo.some((x) => x.includes('CONTROL:')), 'el medidor de textos cortados debe encontrar el cebo plantado').toBe(true);
    expect(textosCortados, 'ningún texto de la pantalla puede quedar recortado sin forma de leerlo').toEqual([]);
    await ctx.close();
  });

  test('2 · cada sección se abre y dice lo que contiene', async ({ browser }) => {
    test.skip(!!SIN_SESION, SIN_SESION || '');
    const ctx = await contexto(browser, token);
    const page = await ctx.newPage();
    const reg = await blindarYRegistrar(page);
    await page.goto(RUTA);
    await expect(page.locator('#cm-titulo')).toBeVisible({ timeout: 45_000 });
    await quieta(page);

    const secciones: Record<string, unknown> = {};
    for (const id of ['cm-medias', 'cm-espera', 'cm-revisar']) {
      const cab = page.locator(`#${id} .cm-toggle`);
      if (!(await cab.count())) { secciones[id] = 'no existe en la pantalla desplegada'; continue; }
      const rotulo = (await cab.innerText()).replace(/\s+/g, ' ').trim();
      await cab.click();
      await expect(page.locator(`#${id}-cuerpo`), `${id} debe abrir su cuerpo`).toBeVisible({ timeout: 10_000 });
      const filas = await page.locator(`#${id}-cuerpo tbody tr`).count();
      const vacia = await page.locator(`#${id}-cuerpo .surf-empty`).count();
      secciones[id] = { rotulo, filas: vacia ? 0 : filas, dice_que_esta_vacia: vacia > 0 };
      // Un rótulo que anuncia N y un cuerpo sin filas ni aviso de vacío es el defecto que esto caza.
      expect(vacia > 0 || filas > 0, `${id}: si no hay filas, la sección tiene que DECIR que está vacía`).toBe(true);
      await cab.click();
    }
    anotar('secciones', { ...secciones, telemetria_abortada: reg.telemetria });
    expect(reg.abortadas, 'abrir secciones no debe escribir nada del dominio').toEqual([]);
    await ctx.close();
  });

  test('3 · ⛔ la pantalla NO ofrece escribir, y dice quién escribe', async ({ browser }) => {
    test.skip(!!SIN_SESION, SIN_SESION || '');
    const ctx = await contexto(browser, token);
    const page = await ctx.newPage();
    await blindarYRegistrar(page);
    await page.goto(RUTA);
    await expect(page.locator('#cm-titulo')).toBeVisible({ timeout: 45_000 });
    await quieta(page);

    // ⛔⛔ Lo que esta prueba cuida es que la capacidad no vuelva por la puerta de atrás. Un botón
    //    reintroducido "por comodidad" es Finanzas operando otra vez (D3), y nadie lo notaría.
    const escriben = page.getByRole('button', { name: /Generar en Kepler|Escribir .* en Kepler|se pueden terminar/ });
    await expect(escriben, 'la pantalla no puede ofrecer ningún control que escriba en Kepler').toHaveCount(0);

    // Y a cambio tiene que decir QUIÉN hace el trabajo: una pantalla sin acciones que tampoco lo dice
    // se lee como abandonada, que es peor que el botón que se quitó.
    const motor = page.locator('.cm-motor').first();
    const visto = (await motor.count()) ? (await motor.textContent())?.replace(/\s+/g, ' ').trim() ?? null : null;
    anotar('motor', { botones_que_escriben: await escriben.count(), linea: visto });
    expect(visto, 'la banda tiene que decir qué hizo el motor la última vez').toBeTruthy();
    expect(visto).toMatch(/El motor corrió|no ha corrido|falló/);
    await ctx.close();
  });
  /**
   * ⭐⭐ `[CB.62.41]` **La capacidad se retiró, no se escondió.** Antes este caso mandaba un `POST` real
   * a `/generar` para comprobar que el dial frenaba, y por eso nacía SALTADO salvo que alguien pusiera
   * `E2E_ESCRIBE_GENERAR=1`: o sea, NO MEDIDO casi siempre. Ahora mide algo más fuerte y sin riesgo —
   * que los dos endpoints de escritura **ya no existen en el servidor desplegado**. Un botón quitado del
   * template con el endpoint vivo detrás sigue estando a un `curl` de distancia.
   */
  test('4 · ⛔⛔ los endpoints que escribían comisiones ya no existen', async ({ playwright }) => {
    test.skip(!!SIN_SESION, SIN_SESION || '');
    const api = await playwright.request.newContext({ baseURL: BASE, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

    const vistos: { ruta: string; status: number }[] = [];
    for (const ruta of ['/api/finance/bank/comisiones-kepler/generar', '/api/finance/bank/comisiones-kepler/terminar-finanzas']) {
      const r = await api.post(ruta, { data: { dias: 14, dry_run: true } });
      vistos.push({ ruta, status: r.status() });
    }

    // El GET tiene que seguir vivo: lo que se retiró es la escritura, no la pantalla.
    const g = await api.get('/api/finance/bank/comisiones-kepler?dias=14');
    const propuesta = g.ok() ? ((await g.json()) as { motor?: { escribir?: { medido?: boolean; ultima?: string | null } } }) : null;
    anotar('endpoints_retirados', { vistos, get_status: g.status(), motor: propuesta?.motor ?? null });
    await api.dispose();

    for (const v of vistos) {
      expect(v.status, ``${v.ruta} debe haber desaparecido (404), no contestar``).toBe(404);
    }
    expect(g.status(), 'el GET de la propuesta sigue vivo: lo que se fue es la escritura').toBe(200);
    // ⛔ Y trae el latido: sin él la pantalla no podría decir quién escribe, que es lo que reemplazó al botón.
    expect(propuesta?.motor?.escribir, 'la propuesta tiene que traer el latido del motor').toBeTruthy();
  });
});
