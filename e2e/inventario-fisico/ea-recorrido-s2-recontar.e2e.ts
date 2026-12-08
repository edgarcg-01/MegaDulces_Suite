import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { prepararSesion, exigirQueNadaEscribio } from './apoyo/servidor-falso';
import { SUPERVISOR, type Persona } from './apoyo/personas';
import { Recorrido } from './apoyo/recorrido';

/**
 * `[EA.1.2]` Recorrido clic a clic de **S2 «Recontar»** (`/almacen/inventory/recuento`), el teléfono del recontador de
 * fuera y del supervisor del folio en su tercer conteo. Ficha: `docs/IMPLEMENTACION/FASES/FASE_EA_FICHAS/S2_RECONTAR.md`.
 *
 * Corre contra el bundle de PRODUCCIÓN (baseURL del config) y contesta TODA la API dentro del navegador. Nada escribe:
 * las POST del recuento las contesta `Piso` (abajo) con `route.fulfill`, que no sale a la red; las websockets se cortan.
 *
 * ⚠️ FORMAS INVENTADAS (declaradas): los productos, claves, códigos de anaquel/nivel, folios y unidades son de mentira.
 * Las FORMAS de las respuestas salen de los tipos reales (`trece-mas-trece.api.ts`: `Siguiente13`, `Hecho13`,
 * `FolioDondeRecuento`; `comercial.service.ts`: `BuscadorDelFolioRespuesta`) y los MENSAJES del servidor son copia
 * literal de `recuento13.service.ts` (`MENSAJES` y `motivoSinTareas`). `Piso` imita las reglas del servicio que la
 * pantalla puede notar (ya_era_tuya, tarea ajena, cancelada, cantidad inválida, soltar), no el modelo.
 */
const FOLIO = '00000000-0000-4000-8000-000000000213';
const FOLIO_2 = '00000000-0000-4000-8000-000000000214';
const BASE = '/api/commercial/inventory/counts';

// ── Copia literal del servidor (recuento13.service.ts 146–158 y 644–650) ────────────────────────────────────────────
const MENSAJES: Record<string, string> = {
  TAREA_NO_DISPONIBLE: 'Esa tarea ya la tomó alguien más.',
  NO_ES_RECONTADOR: 'No eres recontador de este inventario.',
  NO_ES_SUPERVISOR: 'El tercer conteo lo hace un supervisor del folio.',
  RECONTADOR_YA_LO_CONTO: 'Tú contaste eso: lo recuenta otra persona (regla 5).',
  RECONTADOR_VIO_EL_TEORICO: 'Viste el teórico de ese producto: ya no puedes recontarlo (regla 6).',
  TAREA_NO_ES_TUYA: 'Esa tarea no está tomada por ti.',
  TAREA_CANCELADA: 'Esa tarea ya no hace falta: se canceló. Pide la siguiente.',
  TAREA_DE_OTRO_TIPO: 'Esa tarea pide otra captura.',
  CANTIDAD_INVALIDA: 'La cantidad tiene que ser un número entero, de 0 en adelante (en el barrido, de 1 en adelante).',
  NIVEL_DESCONOCIDO: 'Ese nivel no es de este anaquel.',
  EL_MODELO_NO_LA_PIDE: 'el motor ya no la pide',
};
function motivoSinTareas(pendientes: number, rechazos: Record<string, number>): string {
  if (!pendientes) return 'No hay recuentos pendientes por ahora.';
  const partes = Object.entries(rechazos)
    .sort((a, b) => b[1] - a[1])
    .map(([c, n]) => `${n}: ${(MENSAJES[c] ?? c).replace(/\.$/, '').replace(/^./, (x) => x.toLowerCase())}`);
  return `Quedan ${pendientes} recuento(s) y ninguno puede ser tuyo (${partes.join('; ')}).`;
}

// ── Las tareas (forma `TareaCiega13`) ──────────────────────────────────────────────────────────────────────────────
type Lugar = { id: string; codigo: string | null };
interface Tarea {
  tarea_id: string;
  tipo: 'dirigido' | 'tercer_conteo' | 'busqueda' | 'muestra' | 'recuento_completo' | 'escalamiento' | 'anaquel' | 'barrido';
  pide: 'cantidad' | 'encontrado' | 'vistos';
  producto: { item_id: string; product_id: string | null; sku: string | null; nombre: string | null; unidad: string | null } | null;
  anaquel: Lugar | null;
  nivel: Lugar | null;
  donde_se_anoto: Lugar[];
  donde_lo_vio_el_barrido?: Lugar[];
  niveles: Lugar[];
  tomada_desde: string | null;
}
const lugar = (codigo: string): Lugar => ({ id: `id-${codigo}`, codigo });
const prod = (n: number, nombre: string, sku: string, unidad: string | null) => ({ item_id: `item-${n}`, product_id: `prod-${n}`, sku, nombre, unidad });
const tarea = (id: string, t: Partial<Tarea> & Pick<Tarea, 'tipo' | 'pide'>): Tarea => ({
  tarea_id: `00000000-0000-4000-8000-00000000${id}`,
  producto: null, anaquel: null, nivel: null, donde_se_anoto: [], donde_lo_vio_el_barrido: [], niveles: [], tomada_desde: new Date().toISOString(),
  ...t,
});

const D1 = tarea('0001', { tipo: 'dirigido', pide: 'cantidad', producto: prod(1, 'Chocolate de prueba 20 g', 'PRB-001', 'PZA'), donde_se_anoto: [lugar('BA03'), lugar('BA07')], donde_lo_vio_el_barrido: [lugar('BA12')] });
const B1 = tarea('0002', { tipo: 'busqueda', pide: 'encontrado', producto: prod(2, 'Galleta de prueba surtida', 'PRB-002', 'CJA') });
const R1 = tarea('0003', { tipo: 'recuento_completo', pide: 'cantidad', producto: prod(3, 'Paleta de prueba sabor fresa', 'PRB-003', null), anaquel: lugar('BA05'), nivel: lugar('BA053') });
const NIVELES_BA09 = ['BA091', 'BA092', 'BA093', 'BA094'].map(lugar);
const W1 = tarea('0004', { tipo: 'barrido', pide: 'vistos', anaquel: lugar('BA09'), niveles: NIVELES_BA09 });
const D2 = tarea('0005', { tipo: 'dirigido', pide: 'cantidad', producto: prod(5, 'Caramelo de prueba macizo', 'PRB-005', 'PAQ'), donde_se_anoto: [] });
const W2 = tarea('0006', { tipo: 'barrido', pide: 'vistos', anaquel: lugar('BA11'), niveles: ['BA111', 'BA112', 'BA113'].map(lugar) });
const T1 = tarea('0007', { tipo: 'tercer_conteo', pide: 'cantidad', producto: prod(7, 'Gomita de prueba enchilada', 'PRB-007', 'PZA'), donde_se_anoto: [lugar('BA02')], donde_lo_vio_el_barrido: [lugar('BA08')] });
const LARGO = tarea('0008', { tipo: 'dirigido', pide: 'cantidad', producto: prod(8, 'Paleta de caramelo macizo con chile enchilado sabor mango, bolsa con 40 piezas de 12 g', 'PRB-008-LARGO', 'PZA'), donde_se_anoto: [lugar('BA01'), lugar('BA04'), lugar('BA10')], donde_lo_vio_el_barrido: [lugar('BA14')] });

// ── Productos del buscador del folio (forma `BuscadorProducto`) ──────────────────────────────────────────────────────
const cand = (n: number, nombre: string, sku: string, por: 'codigo' | 'nombre' | 'anaquel') => ({
  product_id: `prod-b${n}`, nombre, marca: null, sku, barcode: `75010000000${n}`, presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }, { unidad: 'CJA', factor: 24, es_nativa: false }], en_este_anaquel: n % 2 === 0, por,
});
const BUSQUEDAS: Record<string, ReturnType<typeof cand>[]> = {
  galleta: [cand(11, 'Galleta de prueba con chispas 30 g', 'PRB-011', 'nombre'), cand(12, 'Galleta de prueba rellena fresa 40 g', 'PRB-012', 'nombre')],
  '7501000000013': [cand(13, 'Chicle de prueba menta 10 piezas', 'PRB-013', 'codigo')],
  chicle: [cand(14, 'Chicle de prueba hierbabuena 5 piezas', 'PRB-014', 'nombre')],
};

type Resp = { status: number; body: unknown } | 'red';

/** El piso simulado: una fila de tareas, la que trae la persona, y las fallas que se inyectan en orden. */
class Piso {
  fila: Tarea[];
  actual: Tarea | null = null;
  hechas: { tarea: string; tipo: string; dto: unknown }[] = [];
  /** Lo que quedaría pendiente y NO puede ser de esta persona, con su código (para el motivo de «sin tareas»). */
  ajenas: Record<string, number> = {};
  redSiguiente = 0;
  redHacer = 0;
  cancelarAlHacer = new Set<string>();
  motorFallaAlHacer = new Set<string>();
  llamadas: string[] = [];
  constructor(fila: Tarea[]) { this.fila = [...fila]; }

  siguiente(): Resp {
    if (this.redSiguiente > 0) { this.redSiguiente--; return 'red'; }
    return { status: 200, body: this.siguienteCuerpo() };
  }
  private siguienteCuerpo() {
    if (this.actual) return { estado: 'ya_era_tuya', tarea: this.actual, motivo: null, rechazos: {} };
    const t = this.fila.shift();
    if (t) { this.actual = t; return { estado: 'asignada', tarea: t, motivo: null, rechazos: { ...this.ajenas } }; }
    const pendientes = Object.values(this.ajenas).reduce((a, b) => a + b, 0);
    return { estado: 'sin_tareas', tarea: null, motivo: motivoSinTareas(pendientes, this.ajenas), rechazos: { ...this.ajenas } };
  }
  hacer(id: string, dto: Record<string, unknown>): Resp {
    if (this.redHacer > 0) { this.redHacer--; return 'red'; }
    if (this.cancelarAlHacer.has(id)) { this.cancelarAlHacer.delete(id); this.actual = null; return rechazo(409, 'TAREA_CANCELADA'); }
    if (!this.actual || this.actual.tarea_id !== id) return rechazo(409, 'TAREA_NO_ES_TUYA');
    const t = this.actual;
    const v = t.pide === 'vistos' ? dto['vistos'] : dto[t.pide];
    if (t.pide === 'vistos') {
      if (!Array.isArray(v) || v.some((x: any) => !Number.isInteger(x?.cantidad) || x.cantidad < 1)) return rechazo(400, 'CANTIDAD_INVALIDA');
      if (v.some((x: any) => !t.niveles.some((n) => n.id === x.bin_id))) return rechazo(400, 'NIVEL_DESCONOCIDO');
    } else if (!Number.isInteger(v) || (v as number) < 0) return rechazo(400, 'CANTIDAD_INVALIDA');
    this.hechas.push({ tarea: t.tarea_id, tipo: t.tipo, dto });
    this.actual = null;
    const motor = this.motorFallaAlHacer.has(id) ? 'NO_MEDIDO' : 'al_dia';
    return { status: 200, body: { hecho: { tarea_id: id, tipo: t.tipo }, motor, siguiente: this.siguienteCuerpo() } };
  }
  soltar(id: string): Resp {
    if (!this.actual || this.actual.tarea_id !== id) return rechazo(409, 'TAREA_NO_TOMADA', 'Esa tarea no está tomada por nadie.');
    this.fila.unshift(this.actual);
    this.actual = null;
    return { status: 200, body: { soltada: true, tarea_id: id } };
  }
}
function rechazo(status: number, code: string, message = MENSAJES[code] ?? code): Resp {
  return { status, body: { statusCode: status, error: status === 400 ? 'Bad Request' : 'Conflict', code, message } };
}

/** El folio donde recuenta (forma `FolioDondeRecuento`). */
const folioDe = (id: string, folio: string, papeles: ('recounter' | 'supervisor')[], es_prueba = true) => ({ id, folio, status: 'counting', sucursal: 'Sucursal de prueba', es_prueba, papeles });

/** Recontador de fuera: no pide permiso de puesto (la llave es la asignación en el folio; espec. O12). */
const RECONTADOR: Persona = {
  nombre: 'Recontador de fuera', username: 'prueba.recontador', role_name: 'promotor', permissions: {},
  porque: 'La gente de fuera del equipo que recuenta: sin ninguna llave del módulo, sólo asignada al folio.',
};

interface Escena { persona: Persona; piso: Piso; mios: Resp[] }

async function montar(page: Page, e: Escena) {
  const fallos: string[] = [];
  page.on('pageerror', (x) => fallos.push(`pageerror: ${String(x?.message ?? x).slice(0, 300)}`));
  page.on('console', (m) => { if (m.type() === 'error') fallos.push(`console: ${m.text().slice(0, 300)}`); });
  await page.routeWebSocket(/.*/, () => undefined);
  const bitacora = await prepararSesion(page, { persona: e.persona });
  const json = (route: Route, r: Resp) => (r === 'red' ? route.abort('internetdisconnected') : route.fulfill({ status: r.status, contentType: 'application/json', body: JSON.stringify(r.body) }));
  // Registrada DESPUÉS del atrapa-todo de `prepararSesion`: se evalúa primero. Ninguna sale a la red.
  await page.route(`**${BASE}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname;
    e.piso.llamadas.push(`${req.method()} ${p}${u.search} ${req.postData() ?? ''}`);
    if (p === `${BASE}/trece/mios`) return json(route, e.mios.length > 1 ? e.mios.shift()! : e.mios[0]);
    let m = p.match(/\/counts\/[^/]+\/trece\/recuento\/siguiente$/);
    if (m) return json(route, e.piso.siguiente());
    m = p.match(/\/trece\/recuento\/([^/]+)\/hacer$/);
    if (m) return json(route, e.piso.hacer(m[1], JSON.parse(req.postData() || '{}')));
    m = p.match(/\/trece\/recuento\/([^/]+)\/soltar$/);
    if (m) return json(route, e.piso.soltar(m[1]));
    if (p.endsWith('/products/search')) {
      const q = (u.searchParams.get('q') || '').trim().toLowerCase();
      const productos = BUSQUEDAS[q] ?? [];
      return json(route, { status: 200, body: { q, aisle_id: u.searchParams.get('aisle_id'), modo: 'busqueda', productos, total: productos.length, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null } });
    }
    return route.fallback();
  });
  return { fallos, bitacora };
}

/** ¿El foco quedó en este control (o sea, la persona puede teclear sin tocarlo)? */
const tieneFoco = (l: Locator) => l.evaluate((el) => el === document.activeElement).catch(() => false);
async function teclear(page: Page, campo: Locator, texto: string, notas: string[], paso: string) {
  if (!(await tieneFoco(campo))) { notas.push(`${paso}: el campo NO tenía el foco; hubo que tocarlo`); await campo.tap(); }
  else notas.push(`${paso}: el campo ya tenía el foco`);
  await page.keyboard.type(texto);
}
async function cerrar(page: Page, r: Recorrido, s: { fallos: string[] }, b: Parameters<typeof exigirQueNadaEscribio>[0], piso: Piso, notas: string[]) {
  r.guardar();
  const algoFallo = await page.getByText('Algo falló en esta pantalla').count();
  console.log(`[${r.superficie}] notas:\n  ${notas.join('\n  ')}`);
  console.log(`[${r.superficie}] llamadas simuladas:\n  ${piso.llamadas.join('\n  ')}`);
  console.log(`[${r.superficie}] errores de página/consola (${s.fallos.length}):\n  ${s.fallos.join('\n  ')}`);
  expect(algoFallo, '«Algo falló en esta pantalla»: hueco de la simulación').toBe(0);
  expect(s.fallos.filter((f) => f.startsWith('pageerror')), 'excepciones de la página').toEqual([]);
  exigirQueNadaEscribio(b);
}

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('S2 · el recontador camina su tarea entera: dirigido, búsqueda en 0, nivel sin unidad, barrido, red, cancelada, soltar, sin tareas', async ({ page }) => {
  test.setTimeout(180_000);
  const piso = new Piso([D1, B1, R1, W1, D2, W2]);
  piso.motorFallaAlHacer.add(R1.tarea_id);
  piso.cancelarAlHacer.add(D2.tarea_id);
  const s = await montar(page, { persona: RECONTADOR, piso, mios: [{ status: 200, body: [folioDe(FOLIO, 'INV-PRUEBA-0213', ['recounter'])] }] });
  const notas: string[] = [];
  const r = new Recorrido(page, 's2-recontar');
  await page.goto('/almacen/inventory/recuento');

  const campo = page.locator('input.rc-num').first();
  const listo = page.locator('button.rc-listo');
  const buscador = page.locator('input.rc-texto');

  // 1–2 · dirigido
  await expect(page.getByRole('heading', { name: 'Chocolate de prueba 20 g' })).toBeVisible();
  await page.waitForTimeout(150);
  await r.antes('llega el dirigido: teclea la cantidad', campo);
  await teclear(page, campo, '12', notas, 'dirigido');
  await r.antes('tecleó 12: toca «Listo»', listo);
  await listo.tap();

  // 3–4 · búsqueda, encontró cero
  await expect(page.getByRole('heading', { name: 'Galleta de prueba surtida' })).toBeVisible();
  await page.waitForTimeout(150);
  await r.antes('llega la búsqueda: teclea 0 (no la encontró)', campo);
  await teclear(page, campo, '0', notas, 'búsqueda');
  await r.antes('tecleó 0: toca «Listo»', listo);
  await listo.tap();

  // 5–8 · recuento en un nivel, sin unidad; Listo vacío; formato malo; corrige
  await expect(page.getByRole('heading', { name: 'Paleta de prueba sabor fresa' })).toBeVisible();
  await page.waitForTimeout(150);
  await r.antes('llega un recuento en un nivel SIN unidad: toca «Listo» sin escribir', listo);
  await listo.tap();
  await r.antes('le dice que falta el número: teclea 2.5', campo);
  await teclear(page, campo, '2.5', notas, 'nivel');
  await r.antes('el error de formato sale al teclear: borra y teclea 7', campo);
  await campo.press('Backspace'); await campo.press('Backspace'); await campo.press('Backspace');
  await page.keyboard.type('7');
  await r.antes('tecleó 7: toca «Listo»', listo);
  await listo.tap();

  // 9–17 · barrido (con el aviso del motor NO_MEDIDO)
  await expect(page.getByText('Barrido del anaquel', { exact: true })).toBeVisible();
  await page.waitForTimeout(150);
  await r.antes('llega el barrido (y el aviso de que el sistema no repartió): teclea un nombre', buscador);
  await teclear(page, buscador, 'galleta', notas, 'barrido-nombre');
  await r.antes('tecleó «galleta»: toca «Buscar»', page.getByRole('button', { name: 'Buscar' }));
  await page.getByRole('button', { name: 'Buscar' }).tap();
  const primero = page.locator('button.rc-candidato').first();
  await expect(primero).toBeVisible();
  await r.antes('dos candidatos: elige el primero', primero);
  await primero.tap();
  const campoVisto = page.locator('.rc-elegido ~ label input.rc-num');
  await expect(campoVisto).toBeVisible();
  await page.waitForTimeout(100);
  await r.antes('producto elegido: teclea cuántas hay en el nivel', campoVisto);
  await teclear(page, campoVisto, '6', notas, 'barrido-cantidad');
  const anotar = page.getByRole('button', { name: 'Anotar' });
  await r.antes('tecleó 6: toca «Anotar»', anotar);
  await anotar.tap();
  const nivel3 = page.getByRole('button', { name: 'BA093' });
  await r.antes('anotado: cambia al nivel BA093', nivel3);
  await nivel3.tap();
  await r.antes('nivel BA093: el lector escanea un código (teclea y Enter)', buscador);
  await teclear(page, buscador, '7501000000013', notas, 'barrido-codigo');
  await page.keyboard.press('Enter');
  await expect(campoVisto).toBeVisible();
  await page.waitForTimeout(100);
  await r.antes('el código lo eligió solo: teclea 4 y Enter', campoVisto);
  await teclear(page, campoVisto, '4', notas, 'barrido-cantidad-2');
  await page.keyboard.press('Enter');
  await expect(page.locator('.rc-vistos li')).toHaveCount(2);
  await r.antes('dos renglones anotados: toca «Terminé el barrido»', listo);
  await listo.tap();

  // 18–20 · dirigido sin «dónde», sin red, y luego cancelado por el motor
  await expect(page.getByRole('heading', { name: 'Caramelo de prueba macizo' })).toBeVisible();
  await page.waitForTimeout(150);
  await r.antes('dirigido sin dónde se anotó: teclea 3', campo);
  await teclear(page, campo, '3', notas, 'dirigido-2');
  piso.redHacer = 1;
  await r.antes('tecleó 3 (la red se cae): toca «Listo»', listo);
  await listo.tap();
  await expect(page.getByText(/Sin conexión/)).toBeVisible();
  await r.antes('sin conexión: vuelve a tocar «Listo» (el motor ya canceló la tarea)', listo);
  await listo.tap();

  // 21–28 · barrido 2: anota, suelta, vuelve vacío, confirma «no vi nada»
  await expect(page.getByText(/Esa tarea ya no hacía falta/)).toBeVisible();
  await expect(page.getByText('Barrido del anaquel', { exact: true })).toBeVisible();
  await page.waitForTimeout(150);
  await r.antes('tarea retirada, llega otro barrido: teclea «chicle» y Enter', buscador);
  await teclear(page, buscador, 'chicle', notas, 'barrido2-nombre');
  await page.keyboard.press('Enter');
  await expect(primero).toBeVisible();
  await r.antes('un candidato por nombre (no se elige solo): lo toca', primero);
  await primero.tap();
  await page.waitForTimeout(100);
  await teclear(page, campoVisto, '5', notas, 'barrido2-cantidad');
  await r.antes('tecleó 5: toca «Anotar»', anotar);
  await anotar.tap();
  const soltar = page.getByRole('button', { name: 'Soltar' });
  await r.antes('un renglón anotado: toca «Soltar» (¿por error?)', soltar);
  const caja = await soltar.boundingBox();
  const cajaListo = await listo.boundingBox();
  notas.push(`«Soltar» mide ${Math.round(caja!.width)}×${Math.round(caja!.height)} a y=${Math.round(caja!.y)}; «Terminé el barrido» termina en y=${Math.round(cajaListo!.y + cajaListo!.height)} (separación ${Math.round(caja!.y - cajaListo!.y - cajaListo!.height)} px)`);
  await soltar.tap();
  // ⛔ [EA.1.6] (S2-3) Antes soltaba sin preguntar y se perdía lo anotado. Arreglado: con algo escrito, confirma.
  const siSoltar = page.getByRole('button', { name: 'Sí, soltarla' });
  await expect(siSoltar).toBeVisible();
  await r.antes('[EA.1.6] con algo anotado, «Soltar» pregunta: «Si la sueltas se borra lo que escribiste…»', siSoltar);
  await siSoltar.tap();
  const pedir = page.locator('button.rc-listo');
  await expect(page.getByText(/Soltaste la tarea/)).toBeVisible();
  await r.antes('soltó tras confirmar: toca «Pedir un recuento»', pedir);
  await pedir.tap();
  await expect(page.getByText('Barrido del anaquel', { exact: true })).toBeVisible();
  await page.waitForTimeout(150);
  notas.push(`tras soltar y volver a pedir, renglones anotados en pantalla: ${await page.locator('.rc-vistos li').count()}`);
  await r.antes('le volvió el MISMO barrido, sin lo anotado: toca «Terminé el barrido»', listo);
  piso.ajenas = { NO_ES_SUPERVISOR: 1, RECONTADOR_VIO_EL_TEORICO: 1 };
  await listo.tap();
  await r.antes('pide confirmar que no vio nada: toca «Confirmo: no vi nada»', listo);
  await listo.tap();

  // 29–31 · sin tareas: motivo con rechazos; sin red; ya no hay
  await expect(page.getByText(/Quedan 2 recuento/)).toBeVisible();
  piso.redSiguiente = 1;
  await r.antes('sin tareas, con el motivo del servidor: toca «Buscar otra vez» (sin red)', pedir);
  await pedir.tap();
  await expect(page.locator('.rc-vacio .rc-error')).toBeVisible();
  piso.ajenas = {};
  await r.antes('error de red al pedir: toca «Buscar otra vez»', pedir);
  await pedir.tap();
  await expect(page.getByText('No hay recuentos pendientes por ahora.')).toBeVisible();
  await r.antes('no hay pendientes: toca «Salir»', page.getByRole('button', { name: 'Salir de Recontar' }));

  notas.push(`hechas: ${JSON.stringify(piso.hechas.map((h) => [h.tipo, h.dto]))}`);
  await cerrar(page, r, s, s.bitacora, piso, notas);
});

test('S2 · supervisor del folio con dos folios: elige folio y hace el tercer conteo', async ({ page }) => {
  const piso = new Piso([T1]);
  const s = await montar(page, {
    persona: SUPERVISOR,
    piso,
    mios: [{ status: 200, body: [folioDe(FOLIO, 'INV-PRUEBA-0213', ['supervisor']), folioDe(FOLIO_2, 'INV-PRUEBA-0214', ['recounter'], false)] }],
  });
  const notas: string[] = [];
  const r = new Recorrido(page, 's2-recontar-supervisor');
  await page.goto('/almacen/inventory/recuento');
  const boton = page.getByRole('button', { name: /INV-PRUEBA-0213/ });
  await expect(boton).toBeVisible();
  await r.antes('dos folios: elige en cuál recuenta', boton);
  await boton.tap();
  const campo = page.locator('input.rc-num').first();
  await expect(page.getByRole('heading', { name: 'Gomita de prueba enchilada' })).toBeVisible();
  await page.waitForTimeout(150);
  await r.antes('llega el tercer conteo: teclea la cantidad', campo);
  await teclear(page, campo, '9', notas, 'tercer');
  await r.antes('tecleó 9: toca «Listo»', page.locator('button.rc-listo'));
  await page.locator('button.rc-listo').tap();
  await expect(page.getByText('No hay recuentos pendientes por ahora.')).toBeVisible();
  await r.antes('hecho y sin más: lo que ve al final', page.locator('button.rc-listo'));
  await cerrar(page, r, s, s.bitacora, piso, notas);
});

test('S2 · la entrada: no se pudieron leer los folios, reintenta, y no tiene folios', async ({ page }) => {
  const piso = new Piso([]);
  const s = await montar(page, { persona: RECONTADOR, piso, mios: ['red', { status: 200, body: [] }] });
  const notas: string[] = [];
  const r = new Recorrido(page, 's2-recontar-entrada');
  await page.goto('/almacen/inventory/recuento');
  const reintentar = page.getByRole('button', { name: /Reintentar/ });
  await expect(reintentar).toBeVisible();
  await r.antes('no se pudieron leer los folios: toca «Reintentar»', reintentar);
  await reintentar.tap();
  await expect(page.getByText('No tienes folios 13+13 para recontar.')).toBeVisible();
  await r.antes('no tiene folios: lo que ve');
  await cerrar(page, r, s, s.bitacora, piso, notas);
});

test.describe('con el teclado abierto (390 × 490)', () => {
  test.use({ viewport: { width: 390, height: 490 } });
  test('S2 · teclear con el teclado abierto: dirigido de nombre largo y el campo del barrido', async ({ page }) => {
    const piso = new Piso([LARGO, W1]);
    const s = await montar(page, { persona: RECONTADOR, piso, mios: [{ status: 200, body: [folioDe(FOLIO, 'INV-PRUEBA-0213', ['recounter'])] }] });
    const notas: string[] = [];
    const r = new Recorrido(page, 's2-recontar-teclado');
    await page.goto('/almacen/inventory/recuento');
    const campo = page.locator('input.rc-num').first();
    const listo = page.locator('button.rc-listo');
    await expect(page.getByRole('heading', { name: /Paleta de caramelo macizo/ })).toBeVisible();
    await page.waitForTimeout(150);
    await r.antes('teclado abierto, nombre largo: ¿se ve el campo?', campo);
    await teclear(page, campo, '24', notas, 'largo');
    await r.antes('tecleó 24: ¿se ve «Listo»?', listo);
    await listo.tap();
    await expect(page.getByText('Barrido del anaquel', { exact: true })).toBeVisible();
    const buscador = page.locator('input.rc-texto');
    await teclear(page, buscador, 'galleta', notas, 'barrido');
    await page.keyboard.press('Enter');
    await page.locator('button.rc-candidato').first().tap();
    const campoVisto = page.locator('.rc-elegido ~ label input.rc-num');
    await page.waitForTimeout(100);
    await teclear(page, campoVisto, '6', notas, 'barrido-cantidad');
    await r.antes('teclado abierto en el barrido: ¿se ven la cantidad y «Anotar»?', page.getByRole('button', { name: 'Anotar' }));
    await page.getByRole('button', { name: 'Anotar' }).tap();
    await r.antes('anotado con el teclado abierto: ¿se ve lo anotado y «Terminé el barrido»?', listo);
    // Un segundo producto: lo elige y teclea su cantidad, y toca el botón GRANDE en vez de «Anotar».
    await teclear(page, buscador, 'chicle', notas, 'barrido-2');
    await page.keyboard.press('Enter');
    await page.locator('button.rc-candidato').first().tap();
    await page.waitForTimeout(100);
    await teclear(page, campoVisto, '3', notas, 'barrido-cantidad-2');
    await r.antes('eligió otro producto y tecleó 3, pero toca «Terminé el barrido» (no «Anotar»)', listo);
    await listo.tap();
    await expect(page.getByText('No hay recuentos pendientes por ahora.')).toBeVisible();
    const ultimo = piso.hechas[piso.hechas.length - 1];
    notas.push(`el barrido se envió con: ${JSON.stringify(ultimo.dto)} — el 3 del segundo producto ${JSON.stringify(ultimo.dto).includes('prod-b14') ? 'SÍ viajó' : 'NO viajó y nadie lo avisó'}`);
    await r.antes('barrido cerrado: lo que ve después');
    await cerrar(page, r, s, s.bitacora, piso, notas);
  });
});
