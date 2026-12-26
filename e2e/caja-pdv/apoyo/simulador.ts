import { createHash } from 'node:crypto';
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import { CELULARES, CLIENTES, SUC, SUC_NOMBRE, cent, copiaDePrecios } from './catalogo';
// [PDV.AUT.5] La huella de la lista de precios la calculan igual el servidor y la caja: el simulador usa la del contrato.
// El testigo de las pruebas no es la huella sino el PRECIO que cobra la caja, que pone la prueba.
import { huellaDelCatalogo, huellasDelCatalogo, huellasEnTexto } from '../../../libs/contracts/src/http/huella-catalogo';

/**
 * El simulador de la caja: la API de la Suite y el programa local de la caja (`127.0.0.1:17411`), los dos dentro del
 * navegador de la prueba. Reutilizable por cualquier e2e de la caja.
 *
 * ⛔⛔ La garantía es una frase: `route.fulfill()` y `route.abort()` NO salen a la red. Mientras el atrapa-todo esté
 * puesto, ninguna petición de la caja llega a producción, ni de lectura. Lo que nadie contesta se aborta y queda en
 * `sim.fugas`, que `afterEach` exige vacío.
 *
 * La central de mentira VERIFICA lo que le sube la caja (huella SHA-256 del texto canónico y la cadena `prev_hash`),
 * con su propio código: si la caja sella mal, la central de la prueba lo rechaza y la prueba lo ve.
 */

// ── La sesión: un JWT que el front decodifica y no verifica (la firma es trabajo del servidor) ──
export const CAJERA = 'cajera.e2e';
export const PIN_ENCARGADA = '482915';
export const CAJERA_MAYUS = 'CAJERA.E2E';
export const PERMISOS_CAJERA = { STORE_ARQUEO_CAPTURAR: true, STORE_POS_CAJA_REGISTRAR: true, STORE_POS_LIBRO_SUBIR: true };

export function tokenDe(o: { warehouse_code?: string | null; permissions?: Record<string, boolean> } = {}): string {
  const ahora = Math.floor(Date.now() / 1000);
  const b64 = (x: unknown) => Buffer.from(JSON.stringify(x), 'utf8').toString('base64');
  const payload = {
    sub: '00000000-0000-4000-8000-0000000000e2', username: CAJERA, rol: 'cajera', role_name: 'cajera',
    tenant_id: '00000000-0000-0000-0000-00000000d01c',
    ...(o.warehouse_code ? { warehouse_code: o.warehouse_code } : {}),
    permissions: o.permissions ?? PERMISOS_CAJERA, iat: ahora, exp: ahora + 12 * 3600,
  };
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.firma-de-prueba`;
}

// ── Lo que la central de mentira guarda ──
export interface EventoSubido {
  v: number; event_id: string; device_id: string; seq: number; kind: string; occurred_at: string; warehouse_code: string;
  actor: string; authorized_by: string | null; payload: Record<string, any>; prev_hash: string | null; hash: string;
}

/** El texto canónico, escrito aquí sin copiar el del contrato: JSON con llaves ordenadas en todos los niveles. */
function canonico(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonico).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + canonico(o[k])).join(',') + '}';
}
export const huellaDe = (e: EventoSubido): string => {
  const { hash: _h, ...resto } = e;
  return createHash('sha256').update(canonico(resto), 'utf8').digest('hex');
};

// ── La gaveta y la impresora del programa de la caja ──
/**
 * `avisa`: el sensor dice abierta/cerrada (bit 2 del DLE EOT 1); `mudo`: la impresora contesta pero el nivel nunca cambia
 * (sensor sin cable); `corto`: tras abrirse, el sensor se queda en «abierta» aunque la cierren.
 */
export type Sensor = 'avisa' | 'mudo' | 'corto';
export interface Agente {
  presente: boolean;
  sensor: Sensor;
  abierta: boolean;
  /** La impresora contesta a DLE EOT 1. */
  responde: boolean;
  /** Si no es null, `/v1/enviar` contesta este estado (503 = la impresora no contestó). */
  fallaEnvio: number | null;
  llave: string | null;
  /** Cada envío a la impresora: su id y sus bytes. */
  envios: { id: string; bytes: Buffer }[];
  /** Cuántos pulsos de apertura (ESC p) llegaron. */
  pulsos: number;
}

export interface PedidaAutorizacion { id: string; warehouse_code: string; device_id: string | null; acto: string; codigo?: string; pin?: string }

export interface Sim {
  fugas: string[];
  /** Otros orígenes que la página intentó (fuentes, etc.): se abortan. */
  externos: string[];
  /** Cada lote que subió la caja, tal cual llegó. */
  lotes: { device_id: string; events: EventoSubido[] }[];
  /** Lo que la central aceptó, por seq. */
  central: Map<number, EventoSubido>;
  rechazos: { seq: number; motivo: string }[];
  registros: { device_id: string; warehouse_code: string; label: string }[];
  agente: Agente;
  /** Si es true, los lotes contestan 503 (la central no contesta). */
  centralCaida: boolean;
  /** El límite de gaveta que contesta la central (null = sin límite fijado). */
  limite: { aviso: number; maximo: number } | null;
  /** Peticiones contestadas, en orden (para depurar). */
  vistas: string[];
  /** [PDV.QR] Quién autoriza en la sucursal (sus llaves públicas). Vacío = nadie se ha registrado, como hasta el QR. */
  autorizan: { llaves: { key_code: string; public_key: string; username: string; nombre: string | null }[]; hay_pin: boolean };
  /** [PDV.QR] Lo que contesta la central a cada autorización; `caida` = 503. */
  autoriza: ((p: PedidaAutorizacion) => object) | 'caida';
  /** [PDV.QR] Cada autorización que pidió la caja, tal cual llegó. */
  pedidas: PedidaAutorizacion[];
  /** [PDV.AUT.5] La lista de precios vigente del «servidor»: la prueba la cambia con `cambiarPrecio`. */
  precios: ReturnType<typeof copiaDePrecios>;
}

/** [PDV.AUT.5] Cambia en el «servidor» el precio con impuestos de la unidad base de un producto. */
export function cambiarPrecio(sim: Sim, clave: string, precio: number): void {
  const it = sim.precios.productos.find((x) => x.c === clave);
  if (!it) throw new Error('no está en la lista: ' + clave);
  const [iva, ieps] = it.t;
  it.u[0] = { ...it.u[0], p: precio, s: cent(precio / (1 + iva / 100) / (1 + ieps / 100)) };
  sim.precios.generado = new Date().toISOString();
}

export interface Opciones {
  /** La sucursal de la cajera en su ficha; sin ella la caja ofrece elegir. */
  sucursalPropia?: string | null;
  agente?: Partial<Agente>;
  limite?: { aviso: number; maximo: number } | null;
  permisos?: Record<string, boolean>;
}

const json = (r: Route, status: number, body: unknown) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** Byte de DLE EOT 1: bits fijos 0x12; el bit 2 es el nivel del pin del cajón (aquí, 1 = abierta). */
function byteDeEstado(a: Agente): number | null {
  if (!a.responde) return null;
  if (a.sensor === 'mudo') return 0x12;
  return a.abierta ? 0x16 : 0x12;
}

export async function prepararCaja(page: Page, context: BrowserContext, o: Opciones = {}): Promise<Sim> {
  const sim: Sim = {
    fugas: [], externos: [], lotes: [], central: new Map(), rechazos: [], registros: [], vistas: [],
    agente: { presente: true, sensor: 'avisa', abierta: false, responde: true, fallaEnvio: null, llave: null, envios: [], pulsos: 0, ...o.agente },
    centralCaida: false,
    // [PDV.SIM] Sin quien autorice no se abre turno: la sucursal de la prueba tiene a su encargada con PIN.
    autorizan: { llaves: [], hay_pin: true },
    autoriza: (p) => ({ ok: true, id: p.id, metodo: p.codigo ? 'qr' : 'pin', username: 'ENCARGADA', nombre: 'Rosa Prueba' }),
    pedidas: [],
    limite: o.limite ?? null,
    precios: copiaDePrecios(new Date(Date.now() - 5 * 60_000).toISOString()),
  };
  const base = new URL(process.env.E2E_BASE_URL || 'https://megadulcessuite.com');

  // ── 1. Todo lo que no es la Suite ni el programa de la caja se aborta (y se anota). Se registra PRIMERO: las rutas
  //       que se registran después ganan, así que el programa de la caja y la API se atienden antes que esto.
  await context.route((u) => u.host !== base.host && !(u.hostname === '127.0.0.1' && u.port === '17411'), (r) => {
    sim.externos.push(r.request().method() + ' ' + r.request().url());
    return r.abort();
  });

  // ── 2. El programa local de la caja ──
  let byteAt = 0;
  await page.route(/^http:\/\/127\.0\.0\.1:17411\//, async (r) => {
    const a = sim.agente;
    const req = r.request();
    const ruta = new URL(req.url()).pathname;
    sim.vistas.push(req.method() + ' agente' + ruta);
    if (!a.presente) return r.abort('connectionrefused');
    const llaveOk = !!a.llave && req.headers()['x-caja-llave'] === a.llave;
    if (req.method() === 'GET' && ruta === '/v1/hola') {
      return json(r, 200, { emparejado: !!a.llave, impresora: 'red 192.168.0.240:9100 (simulada)', version: '1.2.0-e2e', responde: a.responde, columnas: 42 });
    }
    if (req.method() === 'POST' && ruta === '/v1/emparejar') {
      if (a.llave) return json(r, 409, { error: 'ya emparejado' });
      a.llave = 'LLAVE-E2E-' + Math.random().toString(36).slice(2);
      return json(r, 200, { llave: a.llave });
    }
    if (!llaveOk) return json(r, 401, { error: 'llave' });
    if (req.method() === 'GET' && ruta === '/v1/estado') {
      byteAt++;
      const b = byteDeEstado(a);
      return json(r, 200, { impresora: 'red 192.168.0.240:9100', conectada: true, responde: a.responde, byte: b, byteAt: b === null ? null : byteAt });
    }
    if (req.method() === 'POST' && ruta === '/v1/enviar') {
      const body = req.postDataJSON() as { id: string; datos: string };
      if (a.fallaEnvio) return json(r, a.fallaEnvio, { error: 'simulada' });
      const bytes = Buffer.from(body.datos, 'base64');
      a.envios.push({ id: body.id, bytes });
      // ESC p m t1 t2: el pulso al cajón. Con sensor que avisa (o en corto), la gaveta se abre.
      if (bytes[0] === 0x1b && bytes[1] === 0x70) { a.pulsos++; if (a.sensor !== 'mudo') a.abierta = true; }
      return json(r, 200, { ok: true });
    }
    sim.fugas.push(`agente ${req.method()} ${ruta}`);
    return r.abort();
  });

  // ── 3. El socket de la tienda no se conecta ──
  await page.routeWebSocket(/socket\.io/, (ws) => ws.close());

  // ── 4. La API de la Suite, entera ──
  const generado = new Date(Date.now() - 5 * 60_000).toISOString();
  await page.route('**/api/**', async (r) => {
    const req = r.request();
    const url = new URL(req.url());
    const ruta = url.pathname.replace(/^\/api\//, '');
    const m = req.method();
    sim.vistas.push(`${m} ${ruta}${url.search}`);
    if (m === 'GET') {
      if (ruta === 'users/me/access') return json(r, 200, { permissions: o.permisos ?? PERMISOS_CAJERA });
      if (ruta === 'users/me/scope') {
        const opts = [{ value: '01', label: 'Padre Hidalgo' }, { value: SUC, label: SUC_NOMBRE }];
        return json(r, 200, { user_id: 'u-e2e', role_name: 'cajera', dimensions: { warehouse: { mode: 'listed', modeWrite: 'listed', source: 'e2e', options: opts, valuesWrite: opts.map((x) => x.value) } } });
      }
      if (ruta === 'sucursales') {
        return json(r, 200, [
          { codigo: '01', nombre: 'Padre Hidalgo', direccion: '', ciudad: '', almacenes: ['01'], datos_al: generado },
          { codigo: SUC, nombre: SUC_NOMBRE, direccion: '', ciudad: '', almacenes: [SUC], datos_al: generado },
        ]);
      }
      if (ruta === 'kp/precios-todos') {
        if (url.searchParams.get('sucursal') !== SUC) return json(r, 200, { v: 7, total: 0, sucursal: url.searchParams.get('sucursal'), generado, productos: [] });
        return json(r, 200, sim.precios);
      }
      if (ruta === 'kp/precios-huella' || ruta === 'kp/precios-de') {
        if (url.searchParams.get('sucursal') !== SUC) return json(r, 400, { message: 'otra sucursal (e2e)' });
        const lista = sim.precios;
        const hs = huellasDelCatalogo(lista.productos as never, lista.pr);
        const huella = huellaDelCatalogo(hs);
        if (ruta === 'kp/precios-huella') {
          const igual = url.searchParams.get('huella') === huella;
          return json(r, 200, { v: lista.v, sucursal: SUC, generado: lista.generado, huella, igual, ...(igual ? {} : { h: huellasEnTexto(hs) }) });
        }
        const claves = (url.searchParams.get('c') || '').split(',').filter(Boolean);
        const productos = lista.productos.filter((x) => claves.includes(x.c));
        const faltan = claves.filter((c) => !productos.some((x) => x.c === c));
        return json(r, 200, { v: lista.v, sucursal: SUC, generado: lista.generado, huella, productos, pr: [], faltan });
      }
      // La caja cobra desde su copia; la consulta en vivo sólo se usa sin copia. Si llega, «no encontrado».
      if (ruta === 'kp/precio') return json(r, 200, { ok: false, error: 'no encontrado (simulado)' });
      if (ruta === 'commercial/pos/customers') return json(r, 200, { clientes: CLIENTES, generated_at: generado });
      if (ruta === 'commercial/pos/customers/phone-prints') return json(r, 200, { celulares: CELULARES, generated_at: generado });
      if (ruta === 'commercial/pos/approvals/keys') return json(r, 200, { warehouse_code: url.searchParams.get('warehouse_code'), ...sim.autorizan, generated_at: new Date().toISOString() });
      if (ruta === 'commercial/pos/devices') {
        return json(r, 200, sim.registros.filter((x) => x.warehouse_code === url.searchParams.get('warehouse_code')).map((x) => ({ label: x.label })));
      }
      if (ruta === 'commercial/pos/cash-limits/current') {
        const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
        const l = sim.limite;
        return json(r, 200, {
          device_id: url.searchParams.get('device_id'), warehouse_code: SUC, fecha: hoy, generated_at: new Date().toISOString(),
          limite: l ? { id: 'lim-e2e', aviso: l.aviso, maximo: l.maximo, moneda: 'MXN', alcance: 'sucursal', vigente_desde: '2026-01-01', vigente_hasta: null } : null,
          freshness: { status: 'fresh', stale: false, data_as_of: new Date().toISOString(), age_human: 'ahora', inputs: [] },
        });
      }
      // Lo demás del marco (menú, avisos…) no es de esta prueba: se contesta «no existe», no se inventa.
      return json(r, 404, { message: 'no simulado (e2e)' });
    }
    if (m === 'POST' && ruta === 'commercial/pos/approvals') {
      const p = req.postDataJSON() as PedidaAutorizacion;
      sim.pedidas.push(p);
      return sim.autoriza === 'caida' ? json(r, 503, { message: 'central caída (simulada)' }) : json(r, 200, sim.autoriza(p));
    }
    if (m === 'POST' && ruta === 'commercial/pos/devices') {
      const b = req.postDataJSON() as { device_id: string; warehouse_code: string; label: string };
      sim.registros.push(b);
      return json(r, 201, { nuevo: true });
    }
    const lote = /^commercial\/pos\/devices\/([^/]+)\/events$/.exec(ruta);
    if (m === 'POST' && lote) {
      if (sim.centralCaida) return json(r, 503, { message: 'central caída (simulada)' });
      const deviceId = decodeURIComponent(lote[1]);
      const { events } = req.postDataJSON() as { events: EventoSubido[] };
      sim.lotes.push({ device_id: deviceId, events });
      const resultados = events.map((e) => {
        const ya = sim.central.get(e.seq);
        if (ya) return ya.hash === e.hash ? { event_id: e.event_id, seq: e.seq, estado: 'duplicado' } : rechazo(e, 'seq_ocupado');
        if (huellaDe(e) !== e.hash) return rechazo(e, 'huella_no_coincide');
        const previo = sim.central.get(e.seq - 1);
        if (e.seq === 1 ? e.prev_hash !== null : previo && previo.hash !== e.prev_hash) return rechazo(e, 'cadena_rota');
        sim.central.set(e.seq, e);
        return { event_id: e.event_id, seq: e.seq, estado: 'nuevo' };
      });
      let marca = 0;
      while (sim.central.has(marca + 1)) marca++;
      const max = Math.max(0, ...sim.central.keys());
      const huecos: number[] = [];
      for (let s = 1; s <= max; s++) if (!sim.central.has(s)) huecos.push(s);
      return json(r, 200, { device_id: deviceId, marca, max, huecos, resultados });
    }
    if (m === 'POST' && ruta.startsWith('telemetry')) return r.fulfill({ status: 204 });
    sim.fugas.push(`${m} ${ruta}`);
    return r.abort();
  });
  function rechazo(e: EventoSubido, motivo: string) {
    sim.rechazos.push({ seq: e.seq, motivo });
    return { event_id: e.event_id, seq: e.seq, estado: 'rechazado', motivo };
  }

  await page.addInitScript(({ t }) => { try { localStorage.setItem('auth_token', t); } catch { /* */ } }, { t: tokenDe({ warehouse_code: o.sucursalPropia ?? null, permissions: o.permisos }) });
  return sim;
}

/**
 * Un HALLAZGO vivo (convención de `caja-adversarial.spec.ts`): el cuerpo afirma lo que DEBERÍA pasar y hoy falla; la
 * prueba pasa MIENTRAS el defecto siga ahí. El día que lo arreglen se pone roja: entonces se pasa a prueba normal.
 * Lo medido (el mensaje del fallo) queda como anotación del reporte.
 */
export async function hallazgo(fn: () => Promise<void>): Promise<void> {
  let fallo: unknown = null;
  try { await fn(); } catch (e) { fallo = e; }
  expect(fallo, 'el hallazgo ya no se reproduce: pásalo a prueba normal').not.toBeNull();
  test.info().annotations.push({ type: 'HALLAZGO', description: String((fallo as Error)?.message ?? fallo).replace(/\u001b\[[0-9;]*m/g, '').slice(0, 900) });
}

/** El afterEach de toda la batería: nada se escapó. */
export function sinFugas(sim: Sim | undefined): void {
  if (!sim) return;
  expect(sim.fugas, '⛔ la caja pidió algo que la prueba no contesta (en local eso iría a PROD)').toEqual([]);
  expect(sim.rechazos, 'la central de la prueba rechazó eventos de la caja').toEqual([]);
}

// ── El libro de la caja en el equipo (IndexedDB `md-caja-libro`), leído sin pasar por el código de la caja ──
export interface FilaLibro extends EventoSubido { destino: string }
export async function leerLibro(page: Page): Promise<FilaLibro[]> {
  return page.evaluate(() => new Promise<FilaLibro[]>((res, rej) => {
    const r = indexedDB.open('md-caja-libro');
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('eventos')) { db.close(); res([]); return; }
      const q = db.transaction('eventos').objectStore('eventos').getAll();
      q.onsuccess = () => { db.close(); res((q.result as { ev: EventoSubido; destino: string }[]).map((f) => ({ ...f.ev, destino: f.destino })).sort((a, b) => a.seq - b.seq)); };
      q.onerror = () => rej(q.error);
    };
  }));
}
export const tipos = (l: { kind: string }[]): string[] => l.map((e) => e.kind);

// ── Las manos de la cajera ──
export const cmd = (page: Page) => page.locator('#cj-cmd');
export const total = (page: Page) => page.locator('.cj-panel .cj-total').first();
/** El aviso de arriba (el de la acción); los del panel («Entrega el cambio…») se miran aparte. */
export const aviso = (page: Page) => page.locator('.cj-trabajo > .cj-aviso');

/** Teclea en la línea de comandos (dispara `input`) y, si se pide, una tecla. */
export async function teclear(page: Page, texto: string, tecla?: string): Promise<void> {
  const c = cmd(page);
  await c.focus();
  await c.fill(texto);
  if (tecla) await page.keyboard.press(tecla);
}

/** Entra a la caja. Sin sucursal propia, la elige en el selector. */
export async function abrirCaja(page: Page, o: { elegir?: boolean } = {}): Promise<void> {
  await page.goto('/tienda/caja');
  await expect(page.getByRole('heading', { name: 'Caja' })).toBeVisible({ timeout: 60_000 });
  if (o.elegir !== false) {
    const sel = page.getByRole('combobox', { name: 'Sucursal de la caja' });
    if (await sel.count()) {
      await sel.click();
      await page.getByRole('option', { name: SUC_NOMBRE }).click();
    }
  }
}

/** «Turno y equipo» → «Registrar caja». Deja el libro activo en la sucursal de la prueba. */
export async function registrarCaja(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Turno y equipo/ }).click();
  await page.getByRole('menuitem', { name: 'Registrar caja' }).click();
  await expect(page.getByText(`Caja 1 registrada en ${SUC_NOMBRE}.`)).toBeVisible();
}

/** Cuenta por pieza: un número por denominación, en el orden de la pantalla ($1,000 … 50¢), y al final el PIN de la encargada. */
export const DENOMS = ['1000', '500', '200', '100', '50', '20', '20m', '10', '5', '2', '1', '0.5'] as const;
export async function contar(page: Page, piezas: Partial<Record<(typeof DENOMS)[number], number>>, confirmar = true): Promise<void> {
  for (const d of DENOMS) await teclear(page, piezas[d] ? String(piezas[d]) : '', 'Enter');
  if (confirmar) await teclear(page, PIN_ENCARGADA, 'Enter');
}

/** Registra la caja y abre el turno con el fondo dado. */
export async function abrirTurno(page: Page, fondo: Partial<Record<(typeof DENOMS)[number], number>>, textoFondo: string): Promise<void> {
  await registrarCaja(page);
  await expect(page.getByText('Abrir turno · cuenta el fondo que recibes')).toBeVisible();
  await contar(page, fondo);
  await expect(page.getByText(`Turno abierto con ${textoFondo} de fondo. Escanea el primer producto.`)).toBeVisible();
}

/** Escanea o teclea un código (o `cantidad*código`) y espera a que la caja lo procese. */
export async function escanear(page: Page, codigo: string): Promise<void> {
  await teclear(page, codigo, 'Enter');
}

/**
 * Las filas del ticket EN EL ORDEN DEL TICKET: [nombre, presentación, cantidad, precio, importe]. La pantalla las pinta del
 * más nuevo al más viejo (Edgar, 2026-12-19); cada fila lleva su índice en el ticket (`data-i`) y aquí se ordena por él.
 * Lo que se ve en pantalla, en su orden: {@link filasEnPantalla}.
 */
export async function filas(page: Page): Promise<string[][]> {
  return page.locator('.cj-ticket tbody tr').evaluateAll((trs) => trs
    .filter((tr) => tr.querySelectorAll('td').length >= 5)
    .sort((a, b) => Number(a.getAttribute('data-i') ?? 0) - Number(b.getAttribute('data-i') ?? 0))
    .map((tr) => [...tr.querySelectorAll('td')].map((td) => (td.textContent || '').replace(/\s+/g, ' ').trim())));
}

/** Los nombres de los productos como se ven en la pantalla, de arriba abajo. */
export async function filasEnPantalla(page: Page): Promise<string[]> {
  return page.locator('.cj-ticket tbody tr .cj-desc').allInnerTexts();
}

/** «Conectar gaveta» por el programa de la caja (la primera vez se empareja). */
export async function conectarGaveta(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Turno y equipo/ }).click();
  await page.getByRole('menuitem', { name: /Conectar gaveta|Volver a conectar la gaveta/ }).click();
}

/** F12 con el ticket listo y espera el panel «Por cobrar» (lo que la cajera ve antes de elegir la forma de pago). */
export async function aCobro(page: Page): Promise<void> {
  await page.keyboard.press('F12');
  await expect(page.locator('.cj-panel .cj-lbl', { hasText: 'Por cobrar' })).toBeVisible();
}
