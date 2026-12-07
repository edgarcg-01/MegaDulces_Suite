import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { NEVER, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ENVIO_DE_CAPTURA_TIMEOUT_MS, InventoryOfflineService, type CapturaEnCola } from './inventory-offline.service';
import { OfflineDatabaseService, type InventoryCatalogEntry, type InventoryScanPending } from './offline-database.service';
import {
  CLASIFICADOR_DE_FALLOS, clasificarFalloDeCaptura, esperaTrasRechazoMs, hayCapturaMasNuevaSincronizada, mismaCaptura,
  rechazoVencido,
  type ClasificadorDeFallos,
} from './cola-de-captura.fallo';

/**
 * `[ICR.T0]` V13 — qué hace la cola offline con una captura que el servidor no aceptó.
 *
 * Dos niveles, y en los dos la negativa corre las MISMAS aserciones contra la regla vieja:
 * 1. La regla (`clasificarFalloDeCaptura`) con los casos que de verdad devuelve el backend.
 * 2. `flush()` real con un Dexie y un HttpClient de mentira. El clasificador es inyectable
 *    (`CLASIFICADOR_DE_FALLOS`): la suite de la cola corre una vez con la regla real (debe pasar)
 *    y otra con las reglas viejas (debe tronar).
 */

/** Un error HTTP como lo entrega Angular: `status` + cuerpo ya parseado (o texto, o nada). */
const errApi = (status: number, cuerpo: Record<string, unknown> = {}) =>
  ({ status, error: { statusCode: status, ...cuerpo } });
const errCrudo = (status: number, error: unknown) => ({ status, error });

// ─────────────────────────────── 1. La regla ───────────────────────────────

function afirmarRegla(clasificar: ClasificadorDeFallos) {
  const destino = (e: unknown, c?: { barcode?: string | null; product_id?: string | null }) => clasificar(e, c).destino;
  const porCodigo = { barcode: '7501', product_id: null };
  const porProducto = { barcode: null, product_id: 'p-1' };

  // Transitorios: red, 5xx, sesión, tiempo, ritmo.
  expect(destino(errCrudo(0, null))).toBe('reintentar');
  expect(destino(errApi(503))).toBe('reintentar');
  for (const s of [401, 408, 429]) expect(destino(errApi(s, { message: 'x' })), String(s)).toBe('reintentar');
  // d) Un 4xx que NO es un error de la API (HTML de Cloudflare, sin cuerpo, texto) es la red.
  expect(destino(errCrudo(403, '<html><body>Cloudflare</body></html>')), '403 con HTML').toBe('reintentar');
  expect(destino(errCrudo(404, null)), '404 sin cuerpo').toBe('reintentar');
  expect(destino(errCrudo(400, 'Bad Request')), '400 con texto').toBe('reintentar');

  // Ambiguo.
  expect(destino(errApi(409, { code: 'CODIGO_AMBIGUO', message: 'coincide con 2' }), porCodigo)).toBe('ambiguo');
  // c) Código sin producto → la bandeja de ambiguos (sólo si iba por código).
  expect(destino(errApi(404, { message: "Sin producto para el código '7501'" }), porCodigo)).toBe('sin-producto');
  expect(destino(errApi(404, { message: "Sin producto para 'p-1'" }), porProducto), 'iba por producto: no hay código que buscar')
    .toBe('rechazado');

  // a) Terminal SÓLO el folio que ya no admite conteos.
  for (const st of ['closed', 'cancelled', 'reconciled']) {
    expect(destino(errApi(409, { message: `El folio está en estado '${st}'; no admite conteos.` })), st).toBe('descartado');
  }
  // a) Lo demás que dice el servidor se arregla en el servidor o con el supervisor: rechazado.
  const rechazos: [number, string][] = [
    [403, 'No estás asignado a este conteo. Pídele a quien arma el equipo que te agregue como contador.'],
    [403, 'Sesión sin usuario; no se puede registrar el conteo.'],
    [403, 'Este SKU no pertenece a tu pasillo asignado. Si está mal mapeado, avisa al supervisor.'],
    [404, 'Ese rack no existe en este almacén.'],
    [404, 'Folio no encontrado'],
    [400, 'aisle_id inválido'],
    [422, 'algo'],
  ];
  for (const [s, m] of rechazos) expect(destino(errApi(s, { message: m }), porCodigo), `${s} ${m}`).toBe('rechazado');
  // Punto 4: lo que no se resuelve solo tiene su propio destino.
  expect(destino(errApi(409, { code: 'UNIDAD_NO_DECLARADA', message: 'Decí en qué unidad contaste.' }), porCodigo)).toBe('falta-unidad');
  expect(destino(errApi(409, { message: 'No puedes hacer el segundo conteo de un SKU que tú mismo contaste en la primera pasada.' }))).toBe('segregacion');
  expect(destino(errApi(409, { message: 'No puedes hacer el tercer conteo (desempate) de un SKU que tú mismo contaste antes.' }))).toBe('segregacion');

  // El motivo guarda el código y el mensaje del servidor; la lista de class-validator se une.
  expect(clasificar(errApi(400, { message: ['quantity debe ser número', 'unit inválida'] })).motivo)
    .toBe('El servidor la rechazó (400): quantity debe ser número; unit inválida');
}

describe('[ICR.T0] la regla: qué hacer con una captura que el servidor no aceptó', () => {
  it('la regla real cumple todos los casos del backend', () => {
    afirmarRegla(clasificarFalloDeCaptura);
  });

  it('NEGATIVA — la regla original («todo lo que no es 409, reintentar») no pasa las mismas aserciones', () => {
    const original: ClasificadorDeFallos = (e) => {
      const x = e as { status?: number; error?: { code?: string } };
      if (x?.status === 409 && x.error?.code === 'CODIGO_AMBIGUO') return { destino: 'ambiguo', motivo: null };
      if (x?.status === 409) return { destino: 'descartado', motivo: null };
      return { destino: 'reintentar', motivo: null };
    };
    expect(() => afirmarRegla(original)).toThrow();
  });

  it('NEGATIVA — la primera corrección («todo 4xx es definitivo») tampoco: deja capturas fuera para siempre', () => {
    const todoDefinitivo: ClasificadorDeFallos = (e) => {
      const s = (e as { status?: number })?.status ?? 0;
      return s >= 400 && s < 500 && ![401, 408, 429].includes(s)
        ? { destino: 'descartado', motivo: 'x' } : { destino: 'reintentar', motivo: null };
    };
    expect(() => afirmarRegla(todoDefinitivo)).toThrow();
  });

  it('la espera entre intentos crece 2, 5, 15, 30 min y se queda en 30 (nunca en bucle)', () => {
    expect([1, 2, 3, 4, 9].map((n) => esperaTrasRechazoMs(n) / 60_000)).toEqual([2, 5, 15, 30, 30]);
    expect(esperaTrasRechazoMs(0) / 60_000, 'el piso es 2 min').toBe(2);
    expect(rechazoVencido(undefined, 1000)).toBe(true);
    expect(rechazoVencido(new Date(5000).toISOString(), 1000)).toBe(false);
    expect(rechazoVencido(new Date(500).toISOString(), 1000)).toBe(true);
  });
});

// ───────────────────── 2. flush() de verdad, con dobles ─────────────────────

function dobleDeDexie(filas: InventoryScanPending[], catalogo: InventoryCatalogEntry[] = []) {
  const tabla = new Map(filas.map((f) => [f.scan_uuid, { ...f }]));
  const borradas: string[] = [];
  // ⛔ `[ICR.T0]` Como el Dexie real: `toArray()` devuelve por LLAVE PRIMARIA (`scan_uuid`), no en el
  // orden en que se guardó. Sin esto la prueba no puede ver el defecto del orden de envío.
  const porLlave = () => [...tabla.values()].sort((a, b) => (a.scan_uuid < b.scan_uuid ? -1 : a.scan_uuid > b.scan_uuid ? 1 : 0));
  const inventoryScans = {
    toArray: async () => porLlave().map((f) => ({ ...f })),
    get: async (k: string) => { const f = tabla.get(k); return f ? { ...f } : undefined; },
    update: async (k: string, cambios: Partial<InventoryScanPending>) => {
      const f = tabla.get(k);
      if (!f) return 0;
      tabla.set(k, { ...f, ...cambios });
      return 1;
    },
    put: async (f: InventoryScanPending) => { tabla.set(f.scan_uuid, { ...f }); return f.scan_uuid; },
    delete: async (k: string) => { borradas.push(k); tabla.delete(k); },
    bulkDelete: async (ks: string[]) => { borradas.push(...ks); ks.forEach((k) => tabla.delete(k)); },
    clear: async () => { borradas.push(...tabla.keys()); tabla.clear(); },
    where: (_campo: string) => ({
      equals: (v: string) => ({
        toArray: async () => porLlave().filter((f) => f.count_id === v).map((f) => ({ ...f })),
        delete: async () => {
          const ks = [...tabla.values()].filter((f) => f.count_id === v).map((f) => f.scan_uuid);
          borradas.push(...ks); ks.forEach((k) => tabla.delete(k));
        },
      }),
    }),
  };
  const inventoryCatalog = {
    where: (_campo: string) => ({ equals: (v: string) => ({ toArray: async () => catalogo.filter((c) => c.count_id === v) }) }),
  };
  // `[ICR.13+13.O5]` La cola lee-y-escribe dentro de una transacción de Dexie. Aquí corre de corrido: el doble no
  // da la atomicidad (ésa es de IndexedDB), sólo deja pasar el camino.
  const transaction = async <T>(_modo: string, _tabla: unknown, fn: () => Promise<T>): Promise<T> => fn();
  return { db: { inventoryScans, inventoryCatalog, transaction }, tabla, borradas };
}

const captura = (scan_uuid: string, extra: Partial<InventoryScanPending> = {}): InventoryScanPending => ({
  scan_uuid, count_id: 'folio-1', product_id: null, barcode: '7501', quantity: 8,
  capture_pass: 1, client_ts: '2026-12-01T10:00:00Z', sincronizado: false,
  intentos_fallidos: 0, ultimo_intento: '', estado: 'pendiente', ...extra,
});

/** Lo que contesta el servidor, por captura. */
const RESPUESTAS: Record<string, unknown> = {
  'asignacion-403': errApi(403, { message: 'No estás asignado a este conteo. Pídele a quien arma el equipo que te agregue como contador.' }),
  'folio-cerrado-409': errApi(409, { message: "El folio está en estado 'closed'; no admite conteos." }),
  'sin-producto-404': errApi(404, { message: "Sin producto para el código '7501'" }),
  'proxy-403-html': errCrudo(403, '<html>Cloudflare</html>'),
  'caida-503': errApi(503),
  'buena': {},
};

interface Observado {
  tabla: Map<string, InventoryScanPending>;
  borradas: string[];
  reenviadasEnElSegundoFlush: string[];
  pending: number;
  rechazadas: number;
  resumen: { total: number; pendientes: number; sinFase: number; esperando: number; rechazadas: number; reemplazadas: number; subidas: number };
}

/** Corre la cola real con el clasificador dado y devuelve lo que se observó. */
async function correrCola(clasificar: ClasificadorDeFallos): Promise<Observado> {
  const doble = dobleDeDexie(Object.keys(RESPUESTAS).map((u) => captura(u)));
  const post = vi.fn((_url: string, body: { scan_uuid: string }) => {
    const r = RESPUESTAS[body.scan_uuid];
    return r && typeof r === 'object' && 'status' in (r as object) ? throwError(() => r) : of(r ?? {});
  });
  TestBed.configureTestingModule({
    providers: [
      { provide: OfflineDatabaseService, useValue: doble.db },
      { provide: HttpClient, useValue: { post } },
      { provide: CLASIFICADOR_DE_FALLOS, useValue: clasificar },
    ],
  });
  const svc = TestBed.inject(InventoryOfflineService);
  await svc.flush();
  post.mockClear();
  await svc.flush();
  const reenviadasEnElSegundoFlush = post.mock.calls.map((c) => (c[1] as { scan_uuid: string }).scan_uuid);
  const resumen = await svc.resumenDelFolio('folio-1');
  const obs = { tabla: doble.tabla, borradas: doble.borradas, reenviadasEnElSegundoFlush, pending: svc.pending(), rechazadas: svc.rechazadas(), resumen };
  TestBed.resetTestingModule();
  return obs;
}

function afirmarCola(o: Observado) {
  const estado = (u: string) => o.tabla.get(u)?.estado;
  expect(o.tabla.get('buena')?.sincronizado).toBe(true);
  // a) La asignación se arregla con el supervisor: rechazada, con su motivo y su próximo intento.
  expect(estado('asignacion-403')).toBe('rechazado');
  expect(o.tabla.get('asignacion-403')?.motivo_descarte).toContain('No estás asignado');
  expect(o.tabla.get('asignacion-403')?.proximo_intento, 'sin próximo intento: queda fuera para siempre').toBeTruthy();
  // a) Terminal sólo el folio cerrado.
  expect(estado('folio-cerrado-409')).toBe('descartado');
  // c) El código sin producto va a la bandeja de ambiguos, sin candidatos.
  expect(estado('sin-producto-404')).toBe('ambiguo');
  expect(o.tabla.get('sin-producto-404')?.candidatos).toEqual([]);
  // d) Un 403 con HTML es la red: sigue pendiente.
  expect(estado('proxy-403-html')).toBe('pendiente');
  expect(estado('caida-503')).toBe('pendiente');
  // Nunca en bucle: la rechazada NO se reenvía en el siguiente flush; lo transitorio sí.
  expect(o.reenviadasEnElSegundoFlush).not.toContain('asignacion-403');
  expect(o.reenviadasEnElSegundoFlush).toEqual(expect.arrayContaining(['caida-503', 'proxy-403-html']));
  // Nada se borra.
  expect(o.borradas).toEqual([]);
  expect(o.tabla.size).toBe(Object.keys(RESPUESTAS).length);
  // Los contadores dicen cada cosa por su nombre: lo que sube solo, lo que espera, lo rechazado.
  expect(o.pending).toBe(2);
  expect(o.rechazadas).toBe(1);
  expect(o.resumen).toEqual({ total: 5, pendientes: 2, sinFase: 0, esperando: 0, sinNombre: 1, rechazadas: 1, reemplazadas: 0, subidas: 1 }); // [EA.1.5] el 404 sin producto lo guardó el servidor sin nombre: no espera al contador
}

describe('[ICR.T0] flush(): cada rechazo a su lugar, ninguno perdido ni en bucle', () => {
  beforeEach(() => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it('con la regla real, la cola cumple a)–d)', async () => {
    afirmarCola(await correrCola(clasificarFalloDeCaptura));
  });

  it('NEGATIVA — la misma cola con la regla original (4xx → reintentar) no pasa las mismas aserciones', async () => {
    const original: ClasificadorDeFallos = (e) => {
      const x = e as { status?: number; error?: { code?: string } };
      if (x?.status === 409 && x.error?.code === 'CODIGO_AMBIGUO') return { destino: 'ambiguo', motivo: null };
      if (x?.status === 409) return { destino: 'descartado', motivo: null };
      return { destino: 'reintentar', motivo: null };
    };
    const o = await correrCola(original);
    expect(() => afirmarCola(o)).toThrow();
  });

  it('NEGATIVA — y con la primera corrección (todo 4xx definitivo) tampoco', async () => {
    const todoDefinitivo: ClasificadorDeFallos = (e) => {
      const s = (e as { status?: number })?.status ?? 0;
      return s >= 400 && s < 500 && ![401, 408, 429].includes(s)
        ? { destino: 'descartado', motivo: 'x' } : { destino: 'reintentar', motivo: null };
    };
    const o = await correrCola(todoDefinitivo);
    expect(() => afirmarCola(o)).toThrow();
  });
});

describe('[ICR.T0] las rechazadas se reintentan solas cuando la causa pudo cambiar, y en un toque', () => {
  let doble: ReturnType<typeof dobleDeDexie>;
  let respuesta: unknown;
  let post: ReturnType<typeof vi.fn>;

  function montar() {
    post = vi.fn((_url: string, _body: { scan_uuid: string }) =>
      respuesta && typeof respuesta === 'object' && 'status' in (respuesta as object) ? throwError(() => respuesta) : of({}));
    TestBed.configureTestingModule({
      providers: [
        { provide: OfflineDatabaseService, useValue: doble.db },
        { provide: HttpClient, useValue: { post } },
      ],
    });
    return TestBed.inject(InventoryOfflineService);
  }

  beforeEach(() => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); vi.useRealTimers(); });

  it('5) una lectura buena del avance (o sesión, fase, rack) ADELANTA el intento, pero nunca antes del piso de 2 min', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    doble = dobleDeDexie([captura('r1')]);
    respuesta = errApi(403, { message: 'No estás asignado a este conteo.' });
    const svc = montar();
    await svc.flush();                                   // rechazo 1 → próximo 10:02
    vi.setSystemTime(new Date('2026-12-01T10:02:00Z'));
    await svc.flush();                                   // rechazo 2 → próximo 10:07
    expect(doble.tabla.get('r1')?.proximo_intento).toBe('2026-12-01T10:07:00.000Z');
    // El supervisor la agrega al folio: no cambia token ni permisos, pero el avance ya contesta.
    respuesta = {};
    post.mockClear();
    vi.setSystemTime(new Date('2026-12-01T10:03:00Z'));
    await svc.reintentarRechazadas('avance');
    expect(post, 'un disparador la reenvió a 1 min del último intento: eso es un bucle').not.toHaveBeenCalled();
    vi.setSystemTime(new Date('2026-12-01T10:04:00Z'));
    const res = await svc.reintentarRechazadas('avance'); // 2 min después: adelanta (no espera a 10:07)
    expect(post).toHaveBeenCalledTimes(1);
    expect(res.synced).toBe(1);
    expect(doble.tabla.get('r1')).toMatchObject({ sincronizado: true, estado: 'pendiente', motivo_descarte: undefined });
    expect(svc.rechazadas()).toBe(0);
  });

  it('con la espera vencida, el siguiente flush la intenta solo; la espera crece con cada rechazo', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    doble = dobleDeDexie([captura('r1')]);
    respuesta = errApi(404, { message: 'Ese rack no existe en este almacén.' });
    const svc = montar();
    await svc.flush();
    expect(doble.tabla.get('r1')?.proximo_intento).toBe('2026-12-01T10:02:00.000Z');
    expect(svc.hayRechazoVencido()).toBe(false);
    vi.setSystemTime(new Date('2026-12-01T10:02:01Z'));
    expect(svc.hayRechazoVencido()).toBe(true);
    post.mockClear();
    await svc.flush();
    expect(post).toHaveBeenCalledTimes(1);
    expect(doble.tabla.get('r1')?.rechazos).toBe(2);
    expect(doble.tabla.get('r1')?.proximo_intento, 'el segundo rechazo espera 5 min').toBe('2026-12-01T10:07:01.000Z');
  });

  it('«Reenviar» de una sola: también rescata una descartada vieja (antes de T0 ahí caía todo 409)', async () => {
    doble = dobleDeDexie([
      captura('vieja', { estado: 'descartado', motivo_descarte: 'No puedes hacer el segundo conteo…' }),
      captura('otra', { estado: 'rechazado', proximo_intento: '2999-01-01T00:00:00Z' }),
    ]);
    respuesta = {};
    const svc = montar();
    await svc.reintentarRechazadas('manual', ['vieja']);
    expect(doble.tabla.get('vieja')?.sincronizado).toBe(true);
    expect(doble.tabla.get('otra')?.sincronizado, 'sólo la que se eligió').toBe(false);
  });

  it('las listas traen el NOMBRE del producto (del catálogo descargado), no el UUID', async () => {
    doble = dobleDeDexie(
      [captura('r1', { estado: 'rechazado', product_id: 'uuid-1', barcode: null }), captura('d1', { estado: 'descartado' })],
      [
        { id: 'folio-1:7501', count_id: 'folio-1', barcode: '7501', product_id: 'uuid-2', sku: 'A1', product_name: 'ESCOBON MARA', location: null } as InventoryCatalogEntry,
        // ⚠️ El tipo dice `barcode: string`, pero `[ICR.M39]` siembra productos SIN código (llave
        // por SKU) con `barcode: null`: así llegan de verdad, y así se prueban.
        { id: 'folio-1:sku:B1', count_id: 'folio-1', barcode: null, product_id: 'uuid-1', sku: 'B1', product_name: 'GOMITA CANELS', location: null } as unknown as InventoryCatalogEntry,
      ],
    );
    const svc = montar();
    expect((await svc.rechazadasFor('folio-1'))[0].nombre).toBe('GOMITA CANELS');
    expect((await svc.discardedFor('folio-1'))[0].nombre).toBe('ESCOBON MARA');
  });
});

// ─────────────── Puntos 1, 3 y 4 del segundo retrabajo, EJERCIDOS (no leídos del fuente) ───────────────

/** Un Dexie compartido entre dos «sesiones» del servicio: así se simula recargar la pantalla. */
function montarCon(doble: ReturnType<typeof dobleDeDexie>, post: ReturnType<typeof vi.fn>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: OfflineDatabaseService, useValue: doble.db },
      { provide: HttpClient, useValue: { post } },
    ],
  });
  return TestBed.inject(InventoryOfflineService);
}

const respondeCon = (porUuid: (uuid: string, body: Record<string, unknown>) => unknown) =>
  vi.fn((_url: string, body: Record<string, unknown>) => {
    const r = porUuid(String(body['scan_uuid']), body);
    return r && typeof r === 'object' && 'status' in (r as object) ? throwError(() => r) : of(r ?? {});
  });

const enviados = (post: ReturnType<typeof vi.fn>) => post.mock.calls.map((c) => c[1] as Record<string, unknown>);

describe('[ICR.T0] 1) una captura SIN fase se guarda, espera y viaja con la fase fresca', () => {
  beforeEach(() => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  /** El recorrido completo; `faseAlCapturar` es lo que la pantalla le pasa a `queueScan`. */
  async function recorrido(faseAlCapturar: number | null) {
    const doble = dobleDeDexie([]);
    const post = respondeCon(() => ({}));
    // Sesión 1: dos escaneos sin fase (sin rack, el avance no se pudo leer).
    let svc = montarCon(doble, post);
    await svc.queueScan({ scan_uuid: 'a', count_id: 'folio-1', barcode: '7501', quantity: 8, unit: 'CJA', aisle_id: 'rack-3', capture_pass: faseAlCapturar });
    await svc.flush();
    const antesDeLaFase = enviados(post).length;
    await svc.queueScan({ scan_uuid: 'b', count_id: 'folio-1', product_id: 'p-9', quantity: 0, capture_pass: faseAlCapturar });
    const enDexie = [...doble.tabla.keys()];
    const esperandoAntes = svc.esperandoFase();
    // Recarga: un servicio nuevo sobre el MISMO Dexie. Llega la lectura fresca: vuelta 2.
    svc = montarCon(doble, post);
    post.mockClear();
    const asignadas = (await svc.asignarFase('folio-1', 2)).asignadas;
    await svc.flush();
    return { antesDeLaFase, enDexie, esperandoAntes, asignadas, mandados: enviados(post), svc, doble };
  }

  function afirmarRecorrido(r: Awaited<ReturnType<typeof recorrido>>) {
    expect(r.antesDeLaFase, 'se envió sin fase').toBe(0);
    expect(r.enDexie, 'la captura no quedó guardada en el momento').toEqual(['a', 'b']);
    expect(r.esperandoAntes).toBe(2);
    expect(r.asignadas).toBe(2);
    const a = r.mandados.find((m) => m['scan_uuid'] === 'a');
    const b = r.mandados.find((m) => m['scan_uuid'] === 'b');
    // Viajan con la fase FRESCA y con sus datos congelados.
    expect(a).toMatchObject({ capture_pass: 2, barcode: '7501', quantity: 8, unit: 'CJA', aisle_id: 'rack-3' });
    expect(typeof a?.['captured_at']).toBe('string');
    expect(b).toMatchObject({ capture_pass: 2, product_id: 'p-9', quantity: 0 });
    expect(r.svc.esperandoFase()).toBe(0);
  }

  it('captura sin fase → queda en Dexie → nuevo escaneo → recarga → llega la fase → se envía con ella', async () => {
    afirmarRecorrido(await recorrido(null));
  });

  it('NEGATIVA — con la regla vieja (la pantalla suponía la vuelta 1) las MISMAS aserciones truenan', async () => {
    const r = await recorrido(1);
    expect(() => afirmarRecorrido(r)).toThrow();
  });

  it('la fase es de ESE folio: asignar la de otro no toca estas', async () => {
    const doble = dobleDeDexie([]);
    const svc = montarCon(doble, respondeCon(() => ({})));
    await svc.queueScan({ scan_uuid: 'a', count_id: 'folio-1', barcode: '7501', quantity: 1, capture_pass: null });
    expect((await svc.asignarFase('folio-2', 2)).asignadas).toBe(0);
    expect((await svc.asignarFase('folio-1', null)).asignadas).toBe(0);
    expect(doble.tabla.get('a')?.capture_pass).toBeNull();
  });
});

describe('[ICR.T0] 3) ni el reintento automático ni «Reenviar las N» mandan una vieja si ya subió una más nueva', () => {
  beforeEach(() => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); vi.useRealTimers(); });

  async function escenario(comparar: boolean) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    const doble = dobleDeDexie([]);
    let rack404 = true;
    const post = respondeCon((uuid) => (uuid === 'vieja' && rack404 ? errApi(404, { message: 'Ese rack no existe en este almacén.' }) : {}));
    const svc = montarCon(doble, post);
    await svc.queueScan({ scan_uuid: 'vieja', count_id: 'folio-1', barcode: '7501', quantity: 8, aisle_id: 'rack-3', capture_pass: 1 });
    await svc.flush();                               // rechazada
    vi.setSystemTime(new Date('2026-12-01T10:01:00Z'));
    if (comparar) {
      await svc.queueScan({ scan_uuid: 'nueva', count_id: 'folio-1', barcode: '7501', quantity: 5, aisle_id: 'rack-3', capture_pass: 1 });
      await svc.flush();                             // la nueva YA SUBIÓ (mismo rack, misma vuelta)
    }
    rack404 = false;                                  // se arregló el rack en el servidor
    vi.setSystemTime(new Date('2026-12-01T10:10:00Z'));
    post.mockClear();
    await svc.flush();                               // intento AUTOMÁTICO, ya vencido
    const automatico = enviados(post).map((m) => m['scan_uuid']);
    const trasAutomatico = { ...doble.tabla.get('vieja')! };
    post.mockClear();
    await svc.reintentarRechazadas('manual', ['vieja']); // «Reenviar las N»: forzado, pero no desde su fila
    const forzadoSinFila = enviados(post).map((m) => m['scan_uuid']);
    post.mockClear();
    await svc.reintentarRechazadas('manual', ['vieja'], { desdeSuFila: true }); // «Reenviar» de SU fila
    return { automatico, trasAutomatico, forzadoSinFila, manual: enviados(post).map((m) => m['scan_uuid']), doble };
  }

  function afirmar(e: Awaited<ReturnType<typeof escenario>>) {
    expect(e.automatico, 'el reintento automático mandó la vieja: pisaría o se sumaría a la nueva').not.toContain('vieja');
    expect(e.trasAutomatico).toMatchObject({ estado: 'rechazado', solo_manual: 'reemplazada' });
    expect(e.forzadoSinFila, '«Reenviar las N» (forzado) la mandó: pisaría la nueva').toEqual([]);
    expect(e.manual, 'el «Reenviar» de su fila sí la manda').toEqual(['vieja']);
    expect(e.doble.tabla.get('vieja')?.sincronizado).toBe(true);
  }

  it('se salta, queda «reemplazada», «Reenviar las N» no la manda; sólo el «Reenviar» de su fila', async () => {
    afirmar(await escenario(true));
  });

  it('CONTROL — sin captura más nueva, el reintento automático SÍ la manda (las mismas aserciones truenan)', async () => {
    const e = await escenario(false);
    expect(e.automatico).toContain('vieja');
    expect(() => afirmar(e)).toThrow();
  });
});

describe('[ICR.T0] 4) lo que no se resuelve solo no se reintenta para siempre', () => {
  beforeEach(() => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); vi.useRealTimers(); });

  it('UNIDAD_NO_DECLARADA → «elige la unidad» → se reenvía con el MISMO scan_uuid y esa unidad', async () => {
    const doble = dobleDeDexie([captura('u1')]);
    const post = respondeCon((_u, body) => (body['unit'] ? {} : errApi(409, {
      code: 'UNIDAD_NO_DECLARADA', message: 'El código que escaneaste es el de CJA…',
      units_available: [{ unit: 'PZA', factor: 1, es_nativa: true }, { unit: 'CJA', factor: null, es_nativa: false }],
    })));
    const svc = montarCon(doble, post);
    await svc.flush();
    expect(doble.tabla.get('u1')).toMatchObject({ estado: 'falta_unidad', unidades_posibles: [{ unit: 'PZA', factor: 1 }, { unit: 'CJA', factor: null }] });
    expect(svc.esperandoEleccion()).toBe(1);
    post.mockClear();
    await svc.flush();
    expect(post, 'se reintentó sola contra el mismo 409').not.toHaveBeenCalled();
    expect((await svc.faltaUnidadFor('folio-1')).map((x) => x.scan_uuid)).toEqual(['u1']);
    await svc.declararUnidad('u1', 'CJA');
    await svc.flush();
    expect(enviados(post)).toEqual([expect.objectContaining({ scan_uuid: 'u1', unit: 'CJA' })]);
    expect(doble.tabla.get('u1')?.sincronizado).toBe(true);
  });

  it('segregación → «otra persona en esta vuelta», sin reintento automático ni por disparadores', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    const doble = dobleDeDexie([captura('s1')]);
    const post = respondeCon(() => errApi(409, { message: 'No puedes hacer el segundo conteo de un SKU que tú mismo contaste en la primera pasada.' }));
    const svc = montarCon(doble, post);
    await svc.flush();
    expect(doble.tabla.get('s1')).toMatchObject({ estado: 'rechazado', solo_manual: 'segregacion', motivo_descarte: 'Este producto lo debe contar otra persona en esta vuelta.' });
    post.mockClear();
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    await svc.flush();
    await svc.reintentarRechazadas('fase');
    await svc.reintentarRechazadas('sesion');
    expect(post, 'la segregación se reintentó sola').not.toHaveBeenCalled();
    expect(svc.hayRechazoVencido(), 'el temporizador la seguiría despertando').toBe(false);
    await svc.reintentarRechazadas('manual', ['s1']);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('folio que ya no está activo → descartado ANTES del reintento automático, aunque el servidor dijera 403', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    const doble = dobleDeDexie([captura('p1'), captura('p2', { count_id: 'folio-2' })]);
    const post = respondeCon(() => errApi(403, { message: 'No estás asignado a este conteo.' }));
    const svc = montarCon(doble, post);
    await svc.flush();
    expect(doble.tabla.get('p1')?.estado).toBe('rechazado');
    // La lista de folios abiertos ya no trae folio-1; el avance de folio-2 dice «closed».
    svc.declararFoliosAbiertos(['folio-2']);
    svc.marcarFolioInactivo('folio-2', 'closed');
    vi.setSystemTime(new Date('2026-12-01T10:05:00Z'));
    post.mockClear();
    await svc.flush();
    expect(post, 'se reintentó en un folio inactivo').not.toHaveBeenCalled();
    expect(doble.tabla.get('p1')).toMatchObject({ estado: 'descartado' });
    expect(doble.tabla.get('p1')?.motivo_descarte).toContain('ya no está entre tus folios abiertos');
    expect(doble.tabla.get('p2')?.motivo_descarte).toContain("'closed'");
    expect(doble.borradas).toEqual([]);
  });

  it('sin la lista de folios (no se pudo leer) NO se descarta nada por su ausencia', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    const doble = dobleDeDexie([captura('p1')]);
    const post = respondeCon(() => errApi(403, { message: 'No estás asignado a este conteo.' }));
    const svc = montarCon(doble, post);
    await svc.flush();
    svc.declararFoliosAbiertos(null);
    vi.setSystemTime(new Date('2026-12-01T10:05:00Z'));
    await svc.flush();
    expect(doble.tabla.get('p1')?.estado).toBe('rechazado');
  });
});

// ─────────────── Tercer retrabajo: orden de envío, fase que cambió, otros folios ───────────────

/** Un servidor de mentira que hace lo que el real: por (folio, rack, vuelta, producto) se queda con la ÚLTIMA. */
function servidorUltimaGana() {
  const folio = new Map<string, number>();
  const orden: string[] = [];
  const post = vi.fn((_url: string, body: Record<string, unknown>) => {
    orden.push(String(body['scan_uuid']));
    const prod = String(body['product_id'] ?? body['barcode']);
    folio.set(`${body['aisle_id'] ?? '-'}|${body['capture_pass']}|${prod}`, Number(body['quantity']));
    return of({});
  });
  return { post, folio, orden };
}

describe('[ICR.T0] 1) se envía en el ORDEN DE CAPTURA, y una pendiente reemplazada no sale', () => {
  beforeEach(() => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false); });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); vi.useRealTimers(); });

  /** Captura sin red a las horas dadas; después vuelve la señal y se drena. */
  async function sinRedYLuegoSube(capturas: { uuid: string; hora: string; cantidad: number; producto: string; rack?: string | null }[]) {
    vi.useFakeTimers({ toFake: ['Date'] });
    const doble = dobleDeDexie([]);
    const srv = servidorUltimaGana();
    const svc = montarCon(doble, srv.post);
    for (const c of capturas) {
      vi.setSystemTime(new Date(c.hora));
      await svc.queueScan({ scan_uuid: c.uuid, count_id: 'folio-1', product_id: c.producto, quantity: c.cantidad, aisle_id: c.rack ?? 'rack-1', capture_pass: 1 });
    }
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    await svc.flush();
    return { srv, doble };
  }

  it('dos pendientes del mismo rack: salen LAS DOS, la vieja primero, y la nueva gana (10 → 12)', async () => {
    const { srv, doble } = await sinRedYLuegoSube([
      { uuid: 'zz-vieja', hora: '2026-12-01T10:00:00Z', cantidad: 10, producto: 'p-1' },
      { uuid: 'aa-nueva', hora: '2026-12-01T10:01:00Z', cantidad: 12, producto: 'p-1' },
    ]);
    expect(srv.orden, 'no salieron las dos en orden de captura').toEqual(['zz-vieja', 'aa-nueva']);
    expect(srv.folio.get('rack-1|1|p-1'), 'el folio se quedó con la captura vieja').toBe(12);
    // Ninguna queda reemplazada: el servidor devuelve previous_own_qty y la pantalla ofrece «Sumar».
    expect(doble.tabla.get('zz-vieja')).toMatchObject({ sincronizado: true });
    expect(doble.tabla.get('zz-vieja')?.solo_manual).toBeUndefined();
    expect(doble.borradas).toEqual([]);
  });

  it('un «Borrar» (0) hecho sin red gana contra el 10 de antes', async () => {
    const { srv } = await sinRedYLuegoSube([
      { uuid: 'zz', hora: '2026-12-01T10:00:00Z', cantidad: 10, producto: 'p-1' },
      { uuid: 'aa', hora: '2026-12-01T10:05:00Z', cantidad: 0, producto: 'p-1' },
    ]);
    expect(srv.folio.get('rack-1|1|p-1')).toBe(0);
  });

  it('productos distintos salen en el orden en que se capturaron, no por scan_uuid', async () => {
    const { srv } = await sinRedYLuegoSube([
      { uuid: 'c', hora: '2026-12-01T10:00:00Z', cantidad: 1, producto: 'p-1' },
      { uuid: 'b', hora: '2026-12-01T10:01:00Z', cantidad: 2, producto: 'p-2' },
      { uuid: 'a', hora: '2026-12-01T10:02:00Z', cantidad: 3, producto: 'p-3' },
    ]);
    expect(srv.orden).toEqual(['c', 'b', 'a']);
  });

  it('en OTRO rack las dos son ciertas: la vieja sí se manda (se suman)', async () => {
    const { srv } = await sinRedYLuegoSube([
      { uuid: 'zz', hora: '2026-12-01T10:00:00Z', cantidad: 10, producto: 'p-1', rack: 'rack-1' },
      { uuid: 'aa', hora: '2026-12-01T10:01:00Z', cantidad: 4, producto: 'p-1', rack: 'rack-2' },
    ]);
    expect(srv.orden).toEqual(['zz', 'aa']);
  });

  it('la misma captura: mismo product_id, o el mismo código si alguna no lo tiene; dos product_id distintos NUNCA', () => {
    const vieja = { scan_uuid: 'v', count_id: 'f', product_id: 'p-1', barcode: '7501', aisle_id: 'r', capture_pass: 1, client_ts: '2026-12-01T10:00:00Z' };
    const porCodigo = { scan_uuid: 'n', count_id: 'f', product_id: null, barcode: '7501', aisle_id: 'r', capture_pass: 1, client_ts: '2026-12-01T10:01:00Z', sincronizado: true };
    expect(mismaCaptura(vieja, porCodigo)).toBe(true);
    expect(hayCapturaMasNuevaSincronizada(vieja, [vieja, porCodigo])).toBe(true);
    // Cuchara y tenedor con el mismo código: NO son la misma.
    expect(mismaCaptura(vieja, { ...porCodigo, product_id: 'p-2' })).toBe(false);
    // Sólo en la MISMA vuelta, el mismo rack, y si la nueva YA subió.
    expect(hayCapturaMasNuevaSincronizada(vieja, [vieja, { ...porCodigo, capture_pass: 2 }])).toBe(false);
    expect(hayCapturaMasNuevaSincronizada(vieja, [vieja, { ...porCodigo, aisle_id: 'otro' }])).toBe(false);
    expect(hayCapturaMasNuevaSincronizada(vieja, [vieja, { ...porCodigo, sincronizado: false }])).toBe(false);
  });

  it('dos productos DISTINTOS con el mismo código (cuchara y tenedor): ninguno se marca reemplazado', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const doble = dobleDeDexie([]);
    let cucharaFalla = true;
    const post = respondeCon((uuid) => (uuid === 'cuchara' && cucharaFalla ? errApi(503) : {}));
    const svc = montarCon(doble, post);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    await svc.queueScan({ scan_uuid: 'cuchara', count_id: 'folio-1', product_id: 'p-cuchara', barcode: '7501', quantity: 6, aisle_id: 'rack-1', capture_pass: 1 });
    vi.setSystemTime(new Date('2026-12-01T10:01:00Z'));
    await svc.queueScan({ scan_uuid: 'tenedor', count_id: 'folio-1', product_id: 'p-tenedor', barcode: '7501', quantity: 4, aisle_id: 'rack-1', capture_pass: 1 });
    await svc.flush();                               // la cuchara falla (503), el tenedor sube
    expect(doble.tabla.get('tenedor')?.sincronizado).toBe(true);
    cucharaFalla = false;
    post.mockClear();
    await svc.flush();                               // la cuchara, más vieja, con el tenedor ya arriba
    expect(enviados(post).map((m) => m['scan_uuid']), 'la cuchara se tomó por «reemplazada» por el tenedor').toEqual(['cuchara']);
    expect(doble.tabla.get('cuchara')?.solo_manual).toBeUndefined();
  });
});

describe('[ICR.T0] 2) si la fase cambió mientras esperaba, nada se envía solo: decide la persona', () => {
  beforeEach(() => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it('vista 1, leída 2 → bandeja «fase_cambio»; con «a la vuelta 1» sale con la 1', async () => {
    const doble = dobleDeDexie([]);
    const srv = servidorUltimaGana();
    const svc = montarCon(doble, srv.post);
    await svc.queueScan({ scan_uuid: 'a', count_id: 'folio-1', product_id: 'p-1', quantity: 7, capture_pass: null, fase_vista: 1 });
    const r = await svc.asignarFase('folio-1', 2);
    expect(r).toEqual({ asignadas: 0, cambio: 1, descartadas: 0 });
    await svc.flush();
    expect(srv.orden, 'se mandó sola con una vuelta que nadie eligió').toEqual([]);
    expect(svc.esperandoEleccion()).toBe(1);
    expect(svc.esperandoFase(), 'ya no «espera la fase»: espera a la persona').toBe(0);
    const lista = await svc.faseCambioFor('folio-1');
    expect(lista).toEqual([expect.objectContaining({ scan_uuid: 'a', fase_vista: 1, fase_propuesta: 2 })]);
    await svc.elegirVuelta(['a'], 1);
    await svc.flush();
    expect(srv.post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ scan_uuid: 'a', capture_pass: 1 }));
  });

  it('vista igual a la leída, o nunca vista: se asigna y sale sola', async () => {
    const doble = dobleDeDexie([]);
    const srv = servidorUltimaGana();
    const svc = montarCon(doble, srv.post);
    await svc.queueScan({ scan_uuid: 'igual', count_id: 'folio-1', product_id: 'p-1', quantity: 1, capture_pass: null, fase_vista: 2 });
    await svc.queueScan({ scan_uuid: 'nunca', count_id: 'folio-1', product_id: 'p-2', quantity: 1, capture_pass: null, fase_vista: null });
    expect(await svc.asignarFase('folio-1', 2)).toEqual({ asignadas: 2, cambio: 0, descartadas: 0 });
    await svc.flush();
    expect([...srv.orden].sort()).toEqual(['igual', 'nunca']);
  });
});

describe('[ICR.T0] 3) capturas sin fase de OTRO folio: su fase, o descartadas si el folio ya no está activo', () => {
  beforeEach(() => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it('cada folio recibe la SUYA; el cerrado descarta las suyas, visibles; nada se borra', async () => {
    const doble = dobleDeDexie([]);
    const srv = servidorUltimaGana();
    const svc = montarCon(doble, srv.post);
    for (const [u, f] of [['a1', 'folio-1'], ['b1', 'folio-2'], ['c1', 'folio-3'], ['d1', 'folio-4']] as const) {
      await svc.queueScan({ scan_uuid: u, count_id: f, product_id: `p-${u}`, quantity: 1, capture_pass: null });
    }
    expect(svc.esperandoFasePorFolio()).toEqual({ 'folio-1': 1, 'folio-2': 1, 'folio-3': 1, 'folio-4': 1 });
    // Avance de folio-2 (no el seleccionado): vuelta 2.
    expect((await svc.asignarFase('folio-2', 2)).asignadas).toBe(1);
    // folio-3: su avance dice «closed».
    svc.marcarFolioInactivo('folio-3', 'closed');
    expect((await svc.asignarFase('folio-3', 1)).descartadas).toBe(1);
    // folio-4: su avance no contesta y ya no está en la lista de folios abiertos.
    svc.declararFoliosAbiertos(['folio-1', 'folio-2']);
    expect((await svc.asignarFase('folio-4', null)).descartadas).toBe(1);
    await svc.flush();
    expect(srv.orden).toEqual(['b1']);
    expect(doble.tabla.get('b1')?.capture_pass).toBe(2);
    expect(doble.tabla.get('a1')?.capture_pass, 'folio-1 espera la suya').toBeNull();
    expect(doble.tabla.get('c1')).toMatchObject({ estado: 'descartado' });
    expect(doble.tabla.get('d1')?.motivo_descarte).toContain('ya no está entre tus folios abiertos');
    expect(svc.esperandoFasePorFolio()).toEqual({ 'folio-1': 1 });
    expect(doble.borradas).toEqual([]);
  });
});

// ─────────────── [ICR.Z1.14] la cola con SUMA: el orden deja de importar ───────────────

describe('[ICR.Z1.14] una captura que SUMA (o un deshacer) no puede pisar a nadie: sale siempre, en cualquier orden', () => {
  beforeEach(() => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); vi.useRealTimers(); });

  /** Como el escenario 3) de T0: la vieja rechazada, la nueva ya subió, se arregla la causa y se reintenta solo. */
  async function escenario(tipo: 'add' | undefined) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    const doble = dobleDeDexie([]);
    let rack404 = true;
    const post = respondeCon((uuid) => (uuid === 'vieja' && rack404 ? errApi(404, { message: 'Ese rack no existe en este almacén.' }) : {}));
    const svc = montarCon(doble, post);
    await svc.queueScan({ scan_uuid: 'vieja', count_id: 'folio-1', barcode: '7501', quantity: 8, aisle_id: 'rack-3', capture_pass: 1, capture_kind: tipo });
    await svc.flush();
    vi.setSystemTime(new Date('2026-12-01T10:01:00Z'));
    await svc.queueScan({ scan_uuid: 'nueva', count_id: 'folio-1', barcode: '7501', quantity: 5, aisle_id: 'rack-3', capture_pass: 1, capture_kind: tipo });
    await svc.flush();
    rack404 = false;
    vi.setSystemTime(new Date('2026-12-01T10:10:00Z'));
    post.mockClear();
    await svc.flush();
    return { automatico: enviados(post).map((m) => m['scan_uuid']), doble };
  }

  it('con `add` la vieja SALE sola al reintentar (suma: el orden no importa) y no queda «reemplazada»', async () => {
    const e = await escenario('add');
    expect(e.automatico).toEqual(['vieja']);
    expect(e.doble.tabla.get('vieja')).toMatchObject({ sincronizado: true });
    expect(e.doble.tabla.get('vieja')?.solo_manual).toBeUndefined();
  });

  it('CONTROL — sin `capture_kind` (captura guardada por la versión anterior) se sigue protegiendo como antes', async () => {
    const e = await escenario(undefined);
    expect(e.automatico).toEqual([]);
    expect(e.doble.tabla.get('vieja')).toMatchObject({ estado: 'rechazado', solo_manual: 'reemplazada' });
  });

  it('el POST dice qué ES la captura; la de la versión anterior viaja SIN la llave (el servidor reemplaza)', async () => {
    const doble = dobleDeDexie([]);
    const post = respondeCon(() => ({}));
    const svc = montarCon(doble, post);
    await svc.queueScan({ scan_uuid: 's1', count_id: 'f', product_id: 'p', quantity: 12, capture_pass: 1, capture_kind: 'add' });
    await svc.queueScan({ scan_uuid: 's2', count_id: 'f', product_id: 'p', quantity: 9, capture_pass: 1, capture_kind: 'replace' });
    await svc.queueScan({ scan_uuid: 's3', count_id: 'f', product_id: 'p', quantity: 9, capture_pass: 1, undo_of: 's2' });
    await svc.queueScan({ scan_uuid: 's4', count_id: 'f', product_id: 'p', quantity: 4, capture_pass: 1 });
    await svc.flush();
    const por = Object.fromEntries(enviados(post).map((b) => [String(b['scan_uuid']), b]));
    expect(por['s1']).toMatchObject({ capture_kind: 'add' });
    expect(por['s2']).toMatchObject({ capture_kind: 'replace' });
    expect(por['s3']).toMatchObject({ undo_of: 's2' });
    expect(Object.keys(por['s4'])).not.toContain('capture_kind');
    expect(Object.keys(por['s4'])).not.toContain('undo_of');
  });

  it('«Deshacer» de lo que no subió lo QUITA de la cola; lo que ya subió no (ahí se manda un undo_of)', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const doble = dobleDeDexie([]);
    const svc = montarCon(doble, respondeCon(() => ({})));
    await svc.queueScan({ scan_uuid: 'local', count_id: 'f', product_id: 'p', quantity: 9, capture_pass: 1, capture_kind: 'add' });
    expect(svc.pending()).toBe(1);
    expect(await svc.quitarSiNoSubio('local')).toBe(true);
    expect(doble.tabla.has('local')).toBe(false);
    expect(svc.pending()).toBe(0);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    await svc.queueScan({ scan_uuid: 'subida', count_id: 'f', product_id: 'p', quantity: 9, capture_pass: 1, capture_kind: 'add' });
    await svc.flush();
    expect(await svc.quitarSiNoSubio('subida')).toBe(false);
    expect(doble.tabla.get('subida')).toMatchObject({ sincronizado: true });
    expect(await svc.quitarSiNoSubio('no-existe')).toBe(false);
  });

  it('no se avisa lo que la persona PIDIÓ («Corregir», deshacer, sumar a lo suyo); sí el reemplazo de una pantalla vieja', async () => {
    const doble = dobleDeDexie([]);
    const post = respondeCon((uuid) => ({
      corr: { capture_mode: 'correction', previous_own_qty: 18 },
      vieja: { capture_mode: 'correction', previous_own_qty: 4 },
      suma: { capture_mode: 'summed', previous_own_qty: 12 },
      otro: { capture_mode: 'added', other_captures: [{ aisle_code: 'BA05', counted_by_name: 'Beto' }] },
      des: { capture_mode: 'correction' },
    } as Record<string, unknown>)[uuid]);
    const svc = montarCon(doble, post);
    await svc.queueScan({ scan_uuid: 'corr', count_id: 'f', product_id: 'p', quantity: 9, capture_pass: 1, capture_kind: 'replace' });
    await svc.queueScan({ scan_uuid: 'vieja', count_id: 'f', product_id: 'q', quantity: 6, capture_pass: 1 });
    await svc.queueScan({ scan_uuid: 'suma', count_id: 'f', product_id: 'r', quantity: 6, capture_pass: 1, capture_kind: 'add' });
    await svc.queueScan({ scan_uuid: 'otro', count_id: 'f', product_id: 's', quantity: 6, capture_pass: 1, capture_kind: 'add' });
    await svc.queueScan({ scan_uuid: 'des', count_id: 'f', product_id: 't', quantity: 6, capture_pass: 1, undo_of: 'x' });
    await svc.flush();
    expect(svc.avisosDeCaptura().map((a) => a.scan_uuid).sort()).toEqual(['otro', 'vieja']);
  });
});

// ───────────── `[ICR.13+13.O5]` Subir lo pendiente: esperar al envío en curso (D5) y tiempo límite (D6) ─────────────

describe('[ICR.13+13.O5] la cola del teléfono: esperar al envío en curso (D5) y tiempo límite del envío (D6)', () => {
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  function montar(filas: InventoryScanPending[], post: (url: string, body: { scan_uuid: string }) => unknown) {
    const doble = dobleDeDexie(filas);
    const espia = vi.fn(post);
    TestBed.configureTestingModule({
      providers: [
        { provide: OfflineDatabaseService, useValue: doble.db },
        { provide: HttpClient, useValue: { post: espia } },
      ],
    });
    return { svc: TestBed.inject(InventoryOfflineService), doble, post: espia };
  }
  /** Deja correr lo que ya está en fila (las lecturas de la base de mentira son promesas). */
  const respirar = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  const enviadas = (post: ReturnType<typeof vi.fn>) => post.mock.calls.map((c) => (c[1] as { scan_uuid: string }).scan_uuid);

  it('⛔ D5 · subir pidiendo ESPERAR, mientras otro envío va en camino, espera a que termine y entonces manda lo suyo', async () => {
    const enCamino = new Subject<unknown>();
    const { svc, doble, post } = montar([captura('a')], (_u, body) => (body.scan_uuid === 'a' ? enCamino.asObservable() : of({})));
    const primero = svc.flush();
    await respirar();
    expect(enviadas(post)).toEqual(['a']); // el primer envío ya salió y no ha contestado
    // Mientras tanto la persona anota otra y toca «Terminé».
    await doble.db.inventoryScans.put(captura('b', { client_ts: '2026-12-01T10:05:00Z' }));
    let delSegundo: unknown = 'esperando';
    const segundo = svc.flush({ esperar: true }).then((r) => (delSegundo = r));
    await respirar();
    expect(delSegundo, 'no regresa mientras el primero sigue en camino').toBe('esperando');
    expect(enviadas(post)).toEqual(['a']);
    enCamino.next({});
    enCamino.complete();
    await primero;
    await segundo;
    expect(delSegundo).toMatchObject({ synced: 1, failed: 0 }); // «b» subió en la tanda de quien esperó
    expect(enviadas(post)).toEqual(['a', 'b']);
    expect([doble.tabla.get('a')?.sincronizado, doble.tabla.get('b')?.sincronizado]).toEqual([true, true]);
    expect(svc.pending()).toBe(0);
  });

  it('CONTROL · sin pedir esperar, la petición regresa de inmediato y no manda nada (el disparador de cada 15 s no se encola)', async () => {
    const enCamino = new Subject<unknown>();
    const { svc, post } = montar([captura('a')], () => enCamino.asObservable());
    const primero = svc.flush();
    await respirar();
    const r = await svc.flush();
    expect(r).toEqual({ synced: 0, failed: 0, discarded: 0, ambiguous: 0, rejected: 0 });
    expect(enviadas(post)).toEqual(['a']);
    enCamino.next({});
    enCamino.complete();
    expect(await primero).toMatchObject({ synced: 1 });
  });

  it('⛔ D5 · dos que esperan salen uno tras otro, nunca a la vez (cada captura se manda una sola vez)', async () => {
    /*
      (revisión a ciegas, P1) Antes esta prueba pasaba CON el defecto: sin nada nuevo que mandar, dos tandas a la
      vez tampoco mandaban nada dos veces. Ahora, mientras «a» va en camino, llega «b»: los dos que esperan tienen
      algo que mandar, y «b» tarda en contestar — si las dos tandas corrieran a la vez, «b» saldría dos veces.
    */
    const enCamino = new Subject<unknown>();
    const deB = new Subject<unknown>();
    const { svc, doble, post } = montar([captura('a')], (_u, body) => (body.scan_uuid === 'a' ? enCamino.asObservable() : deB.asObservable()));
    const primero = svc.flush();
    await respirar();
    await doble.db.inventoryScans.put(captura('b', { client_ts: '2026-12-01T10:05:00Z' }));
    const [x, y] = [svc.flush({ esperar: true }), svc.flush({ esperar: true })];
    await respirar();
    expect(enviadas(post)).toEqual(['a']);
    enCamino.next({});
    enCamino.complete();
    await primero;
    await respirar();
    expect(enviadas(post), 'los dos que esperaban mandaron «b» a la vez').toEqual(['a', 'b']);
    deB.next({});
    deB.complete();
    await Promise.all([x, y]);
    expect(enviadas(post)).toEqual(['a', 'b']);
    expect(doble.tabla.get('b')?.sincronizado).toBe(true);
  });

  it('⛔ D6 · un envío que nunca contesta se corta al minuto: la captura queda para reintento, la tanda se corta y la siguiente petición sí envía', async () => {
    vi.useFakeTimers();
    let colgado = true;
    const { svc, doble, post } = montar(
      [captura('a'), captura('b', { client_ts: '2026-12-01T10:05:00Z' })],
      () => (colgado ? NEVER : of({})),
    );
    let fin: unknown = 'colgado';
    void svc.flush().then((r) => (fin = r));
    await vi.advanceTimersByTimeAsync(ENVIO_DE_CAPTURA_TIMEOUT_MS - 1_000);
    expect(fin, 'antes del límite sigue esperando').toBe('colgado');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fin).toMatchObject({ synced: 0, failed: 1, rejected: 0 });
    expect(enviadas(post), 'la tanda se cortó: la segunda no se intentó').toEqual(['a']);
    // No se perdió ni se marcó como rechazada: sigue pendiente y la red la vuelve a intentar.
    expect(doble.tabla.get('a')).toMatchObject({ sincronizado: false, estado: 'pendiente', intentos_fallidos: 1 });
    expect(doble.tabla.get('b')).toMatchObject({ sincronizado: false, estado: 'pendiente', intentos_fallidos: 0 });
    expect(svc.pending()).toBe(2);
    expect(svc.ultimoEnvioFallo()).toBe(true);
    colgado = false;
    let otra: unknown = 'colgado';
    void svc.flush().then((r) => (otra = r));
    await vi.advanceTimersByTimeAsync(10);
    expect(otra).toMatchObject({ synced: 2, failed: 0 });
    expect(svc.pending()).toBe(0);
  });

  it('D6 · el límite es de un minuto, como el de las visitas', () => {
    expect(ENVIO_DE_CAPTURA_TIMEOUT_MS).toBe(60_000);
  });
});

// ───── `[ICR.13+13.O5]` (revisión a ciegas) Lo que quizá sí entró, el deshacer que espera y el guardado sin aviso falso ─────

/**
 * ⛔ `[ICR.13+13.O5]` (revisión a ciegas, H2) **«Tecleé 60, deshice, anoté 6» no puede terminar en 66.**
 *
 * Cortar la espera en el teléfono no cancela lo que el servidor ya estaba guardando. Una captura cuyo envío terminó
 * SIN respuesta (se agotó el minuto, se cayó la red, 5xx) quizá sí entró al folio. «Deshacer» la borraba de este
 * teléfono como si nunca hubiera salido: quedaba viva en el folio y nada lo delataba. Ahora:
 *  · esa captura queda marcada `sin_respuesta` y «Deshacer» no la borra: manda el deshacer;
 *  · el deshacer no sale antes que su captura (el servidor contestaría «esa captura no está en el folio»);
 *  · si el servidor contesta CON motivo que la captura no entró, ya no hay nada que deshacer: se van las dos.
 */
describe('[ICR.13+13.O5] (revisión a ciegas) lo que quizá sí entró no se borra del teléfono, y un deshacer no sale antes que lo que deshace', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  /** Una fila de la cola con los campos que `InventoryScanPending` no declara (`undo_of`, `bin_id`, `capture_kind`). */
  const enCola = (scan_uuid: string, extra: Partial<CapturaEnCola> = {}) => captura(scan_uuid, extra as Partial<InventoryScanPending>);
  const NO_ASIGNADO = errApi(403, { message: 'No estás asignado a este conteo. Pídele a quien arma el equipo que te agregue como contador.' });
  // Un rechazo que da el SERVICIO, después de mirar si la captura ya estaba en el folio: ése sí demuestra que no entró.
  const DEL_SERVICIO = errApi(409, { code: 'RACK_AJENO', message: 'Ese anaquel no lo tienes tú.' });
  const mandadas = (post: ReturnType<typeof vi.fn>) => enviados(post).map((b) => String(b['scan_uuid']));

  it('⛔ (H2) el envío que se queda sin respuesta al minuto marca la captura «quizá entró», y «Deshacer» ya NO la borra de aquí', async () => {
    vi.useFakeTimers();
    const doble = dobleDeDexie([enCola('a', { capture_kind: 'add' })]);
    const svc = montarCon(doble, vi.fn(() => NEVER));
    let fin: unknown = 'colgado';
    void svc.flush().then((r) => (fin = r));
    await vi.advanceTimersByTimeAsync(ENVIO_DE_CAPTURA_TIMEOUT_MS + 1_000);
    expect(fin).toMatchObject({ synced: 0, failed: 1 });
    expect(doble.tabla.get('a')).toMatchObject({ sincronizado: false, estado: 'pendiente', sin_respuesta: true });
    expect(await svc.quitarSiNoSubio('a'), 'se borró del teléfono una captura que quizá sí entró al folio').toBe(false);
    expect(doble.tabla.has('a')).toBe(true);
  });

  it('⛔ (H2) red caída (estado 0) y 503: tampoco hay respuesta que diga que NO entró → «quizá entró»', async () => {
    for (const [nombre, fallo] of [['red caída', errCrudo(0, null)], ['503', errApi(503)]] as const) {
      const doble = dobleDeDexie([enCola('a')]);
      const svc = montarCon(doble, respondeCon(() => fallo));
      await svc.flush();
      expect(doble.tabla.get('a'), nombre).toMatchObject({ sincronizado: false, estado: 'pendiente', sin_respuesta: true });
      expect(await svc.quitarSiNoSubio('a'), nombre).toBe(false);
      expect(doble.tabla.has('a'), nombre).toBe(true);
    }
  });

  it('CONTROL: la que nunca se intentó y la que el servidor rechazó CON motivo no entraron: «Deshacer» sí las quita de aquí', async () => {
    const nueva = dobleDeDexie([enCola('nueva')]);
    expect(await montarCon(nueva, respondeCon(() => ({}))).quitarSiNoSubio('nueva')).toBe(true);
    expect(nueva.tabla.has('nueva')).toBe(false);
    const rech = dobleDeDexie([enCola('rech')]);
    const svc = montarCon(rech, respondeCon(() => NO_ASIGNADO));
    await svc.flush();
    expect(rech.tabla.get('rech')).toMatchObject({ sincronizado: false, estado: 'rechazado' });
    expect(rech.tabla.get('rech')?.sin_respuesta ?? false).toBe(false);
    expect(await svc.quitarSiNoSubio('rech')).toBe(true);
    expect(rech.tabla.has('rech')).toBe(false);
  });

  it('⛔ (H2) sin respuesta y DESPUÉS un rechazo con motivo: el servidor ya dijo que no entró, deja de ser «quizá entró»', async () => {
    let n = 0;
    const doble = dobleDeDexie([enCola('a')]);
    const svc = montarCon(doble, respondeCon(() => (++n === 1 ? errApi(503) : DEL_SERVICIO)));
    await svc.flush();
    expect(doble.tabla.get('a')).toMatchObject({ estado: 'pendiente', sin_respuesta: true });
    await svc.flush();
    expect(doble.tabla.get('a')).toMatchObject({ estado: 'rechazado', sin_respuesta: false });
    expect(await svc.quitarSiNoSubio('a')).toBe(true);
  });

  it('⛔ (H2) rechazada y, en el reintento, SIN respuesta: vuelve a ser «quizá entró» — ni «Deshacer» la borra ni su deshacer se tira', async () => {
    const doble = dobleDeDexie([
      enCola('a', { estado: 'rechazado', rechazos: 1, proximo_intento: '2026-01-01T00:00:00Z', capture_kind: 'add', client_ts: '2026-12-01T10:00:00Z' }),
    ]);
    const post = respondeCon(() => errApi(503));
    const svc = montarCon(doble, post);
    await svc.flush(); // el reintento automático (ya le tocaba) se queda sin respuesta
    expect(mandadas(post)).toEqual(['a']);
    expect(doble.tabla.get('a')).toMatchObject({ estado: 'rechazado', sin_respuesta: true });
    expect(await svc.quitarSiNoSubio('a')).toBe(false);
    await doble.db.inventoryScans.put(enCola('u', { undo_of: 'a', client_ts: '2026-12-01T10:01:00Z' }));
    await svc.flush();
    expect(doble.tabla.has('a'), 'se tiró una captura que quizá sí entró').toBe(true);
    expect(doble.tabla.has('u'), 'se tiró el deshacer de una captura que quizá sí entró').toBe(true);
    expect(mandadas(post), 'el deshacer salió antes que su captura').not.toContain('u');
  });

  it('⛔ (H2) el deshacer ESPERA a su captura y sale en cuanto entra: «60, deshacer, 6» termina en 6, no en 66', async () => {
    // «a» (60) se quedó sin respuesta: quizá entró. La persona la deshizo («u») y anotó 6 («b»).
    let servidorContesta = false;
    const doble = dobleDeDexie([
      enCola('a', { quantity: 60, capture_kind: 'add', sin_respuesta: true, intentos_fallidos: 1, client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', { quantity: 60, undo_of: 'a', client_ts: '2026-12-01T10:01:00Z' }),
      enCola('b', { quantity: 6, capture_kind: 'add', client_ts: '2026-12-01T10:02:00Z' }),
    ]);
    const post = respondeCon((uuid) => (uuid === 'a' && !servidorContesta ? errApi(503) : {}));
    const svc = montarCon(doble, post);
    await svc.flush();
    // «a» sigue sin respuesta: su deshacer NO salió (el servidor habría contestado «esa captura no está en el folio»
    // y el deshacer quedaría rechazado para siempre, con el 60 vivo si «a» entra después).
    expect(mandadas(post)).toEqual(['a', 'b']);
    expect(doble.tabla.get('u')).toMatchObject({ sincronizado: false, estado: 'pendiente' });
    expect(svc.pending(), 'el deshacer que espera cuenta como «por subir»: el anaquel de un 13+13 no cierra sin él').toBe(2);
    servidorContesta = true;
    await svc.flush();
    expect(mandadas(post)).toEqual(['a', 'b', 'a', 'u']);
    expect(enviados(post)[3]).toMatchObject({ scan_uuid: 'u', undo_of: 'a' });
    expect(['a', 'u', 'b'].map((k) => doble.tabla.get(k)?.sincronizado)).toEqual([true, true, true]);
    expect(svc.pending()).toBe(0);
  });

  it('(H2) si el servidor contesta con motivo que la captura NO entró, no hay nada que deshacer: se van las dos', async () => {
    const doble = dobleDeDexie([
      enCola('a', { quantity: 60, capture_kind: 'add', sin_respuesta: true, intentos_fallidos: 1, client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', { quantity: 60, undo_of: 'a', client_ts: '2026-12-01T10:01:00Z' }),
    ]);
    const post = respondeCon((uuid) => (uuid === 'a' ? DEL_SERVICIO : {}));
    const svc = montarCon(doble, post);
    await svc.flush();
    expect(mandadas(post), 'se mandó el deshacer de algo que nunca entró').toEqual(['a']);
    expect(doble.tabla.has('a')).toBe(false);
    expect(doble.tabla.has('u')).toBe(false);
    expect(svc.pending()).toBe(0);
    expect(svc.rechazadas()).toBe(0);
  });

  it('CONTROL: el deshacer de una captura que YA subió, o que este teléfono ya no tiene, sale como siempre', async () => {
    const doble = dobleDeDexie([
      enCola('a', { sincronizado: true, capture_kind: 'add', client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', { undo_of: 'a', client_ts: '2026-12-01T10:01:00Z' }),
      enCola('v', { undo_of: 'de-otro-dia', client_ts: '2026-12-01T10:02:00Z' }),
    ]);
    const post = respondeCon(() => ({}));
    const svc = montarCon(doble, post);
    await svc.flush();
    expect(mandadas(post)).toEqual(['u', 'v']);
    expect([doble.tabla.get('u')?.sincronizado, doble.tabla.get('v')?.sincronizado]).toEqual([true, true]);
  });

  it('⛔ (H4) si la captura SE GUARDÓ y sólo falla refrescar los contadores, no se avisa «no se guardó» (la persona la anotaría dos veces)', async () => {
    const doble = dobleDeDexie([]);
    const svc = montarCon(doble, respondeCon(() => ({})));
    for (let i = 0; i < 20; i++) await Promise.resolve(); // la lectura inicial del servicio
    doble.db.inventoryScans.toArray = async () => { throw new Error('la base no contestó'); };
    await expect(svc.queueScan({ scan_uuid: 'x', count_id: 'f', product_id: 'p', quantity: 9, capture_pass: 1, capture_kind: 'add' })).resolves.toBeUndefined();
    expect(doble.tabla.has('x'), 'la captura sí quedó guardada').toBe(true);
  });

  it('CONTROL (T2): si lo que falla es GUARDAR, sí se avisa: la captura no quedó', async () => {
    const doble = dobleDeDexie([]);
    const svc = montarCon(doble, respondeCon(() => ({})));
    for (let i = 0; i < 20; i++) await Promise.resolve();
    doble.db.inventoryScans.put = async () => { throw new Error('sin espacio'); };
    await expect(svc.queueScan({ scan_uuid: 'x', count_id: 'f', product_id: 'p', quantity: 9, capture_pass: 1, capture_kind: 'add' })).rejects.toThrow('sin espacio');
    expect(doble.tabla.has('x')).toBe(false);
  });

  it('(H1) `sinEntrarFor`: lo que este teléfono tiene y el folio no — sin lo subido, lo descartado, los deshacer ni lo ya deshecho', async () => {
    const doble = dobleDeDexie([
      enCola('pend', { bin_id: 'n1' }),
      enCola('ambi', { estado: 'ambiguo', bin_id: 'n2' }),
      enCola('unid', { estado: 'falta_unidad', bin_id: 'n3' }),
      enCola('rech', { estado: 'rechazado', bin_id: 'n4' }),
      enCola('subida', { sincronizado: true, bin_id: 'n5' }),
      enCola('desc', { estado: 'descartado', bin_id: 'n6' }),
      enCola('deshecha', { bin_id: 'n7', sin_respuesta: true }),
      enCola('undo', { undo_of: 'deshecha' }),
      enCola('otro-folio', { count_id: 'folio-2', bin_id: 'n8' }),
    ]);
    const svc = montarCon(doble, respondeCon(() => ({})));
    const lista = await svc.sinEntrarFor('folio-1');
    expect(lista.map((s) => s.scan_uuid).sort()).toEqual(['ambi', 'pend', 'rech', 'unid']);
    expect(lista.find((s) => s.scan_uuid === 'ambi')).toMatchObject({ bin_id: 'n2' });
  });
});

describe('[ICR.13+13.O5] (segunda revisión a ciegas) la marca «quizá entró» va ANTES de mandar, un 403 no la quita, y un «sin nombre» no se borra de aquí', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  const enCola = (scan_uuid: string, extra: Partial<CapturaEnCola> = {}) => captura(scan_uuid, extra as Partial<InventoryScanPending>);
  const mandadas = (post: ReturnType<typeof vi.fn>) => enviados(post).map((b) => String(b['scan_uuid']));
  const NO_ASIGNADO = errApi(403, { message: 'No estás asignado a este conteo. Pídele a quien arma el equipo que te agregue como contador.' });
  const DEL_SERVICIO = errApi(409, { code: 'RACK_AJENO', message: 'Ese anaquel no lo tienes tú.' });
  const SIN_PRODUCTO = errApi(404, { code: 'CODIGO_DESCONOCIDO', message: 'Sin producto para el código 999' });
  const NO_ESTA_EN_EL_FOLIO = errApi(404, { code: 'CAPTURA_NO_ENCONTRADA', message: 'Esa captura no está en el folio.' });
  const DOS_CANDIDATOS = [
    { product_id: 'p1', sku: 'A', product_name: 'Cuchara', barcode: '7501' },
    { product_id: 'p2', sku: 'B', product_name: 'Tenedor', barcode: '7501' },
  ];

  it('⛔ (H-B) con el envío EN CAMINO la captura ya está marcada: si la aplicación muere ahí, al volver «Deshacer» no la borra', async () => {
    const doble = dobleDeDexie([enCola('a', { capture_kind: 'add' })]);
    let marcaAlMandar: unknown = 'no se mandó';
    const svc = montarCon(doble, vi.fn(() => { marcaAlMandar = doble.tabla.get('a')?.sin_respuesta; return NEVER; }));
    vi.useFakeTimers();
    void svc.flush();
    await vi.advanceTimersByTimeAsync(50);
    expect(marcaAlMandar, 'la petición salió con la captura todavía sin marcar').toBe(true);
    // La aplicación «muere» con la petición en camino: lo único que queda es la base del teléfono. Reabre sin señal.
    const alVolver = dobleDeDexie([...doble.tabla.values()]);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const otra = montarCon(alVolver, respondeCon(() => ({})));
    expect(await otra.quitarSiNoSubio('a'), 'se borró del teléfono una captura cuyo envío quedó en camino: quizá entró').toBe(false);
    expect(alVolver.tabla.has('a')).toBe(true);
  });

  it('⛔ (H-E) una captura que salió de la cola después de armada la tanda NO se manda', async () => {
    const doble = dobleDeDexie([
      enCola('a', { client_ts: '2026-12-01T10:00:00Z' }),
      enCola('b', { client_ts: '2026-12-01T10:01:00Z' }),
    ]);
    // «Deshacer» quita «b» mientras «a» va en camino: la tanda ya tenía su foto de la cola, con las dos.
    const post = respondeCon((uuid) => { if (uuid === 'a') doble.tabla.delete('b'); return {}; });
    const svc = montarCon(doble, post);
    await svc.flush();
    expect(mandadas(post), 'se mandó una captura que la persona ya había quitado de este teléfono').toEqual(['a']);
  });

  it('CONTROL (H-E): si nadie la quita, salen las dos', async () => {
    const doble = dobleDeDexie([
      enCola('a', { client_ts: '2026-12-01T10:00:00Z' }),
      enCola('b', { client_ts: '2026-12-01T10:01:00Z' }),
    ]);
    const post = respondeCon(() => ({}));
    await montarCon(doble, post).flush();
    expect(mandadas(post)).toEqual(['a', 'b']);
  });

  it('⛔ (H-D) sin respuesta y DESPUÉS un 403 de la guarda: sigue siendo «quizá entró» (la guarda contesta sin mirar si ya estaba en el folio)', async () => {
    let n = 0;
    const doble = dobleDeDexie([enCola('a')]);
    const svc = montarCon(doble, respondeCon(() => (++n === 1 ? errApi(503) : NO_ASIGNADO)));
    await svc.flush();
    await svc.flush();
    expect(doble.tabla.get('a')).toMatchObject({ estado: 'rechazado', sin_respuesta: true });
    expect(await svc.quitarSiNoSubio('a'), 'un 403 se tomó como prueba de que la captura no entró').toBe(false);
    expect(doble.tabla.has('a')).toBe(true);
  });

  it('CONTROL (H-D): un 403 a la primera, sin ningún envío anterior en duda, sí es «no entró»', async () => {
    const doble = dobleDeDexie([enCola('a')]);
    const svc = montarCon(doble, respondeCon(() => NO_ASIGNADO));
    await svc.flush();
    expect(doble.tabla.get('a')).toMatchObject({ estado: 'rechazado', sin_respuesta: false });
    expect(await svc.quitarSiNoSubio('a')).toBe(true);
  });

  it('⛔ (H-A) un escaneo «sin nombre» no se borra de aquí: el servidor lo guardó y entra cuando lo nombren', async () => {
    const doble = dobleDeDexie([enCola('sn', { barcode: '999', product_id: null, quantity: 12 })]);
    const svc = montarCon(doble, respondeCon(() => SIN_PRODUCTO));
    await svc.flush();
    expect(doble.tabla.get('sn')).toMatchObject({ estado: 'ambiguo', candidatos: [] });
    expect(await svc.quitarSiNoSubio('sn'), 'se borró del teléfono un escaneo que el servidor tiene guardado como «sin nombre»').toBe(false);
    expect(doble.tabla.has('sn')).toBe(true);
  });

  it('CONTROL (H-A): el ambiguo CON candidatos sí se quita (el servidor contestó «elige cuál» y no guardó nada)', async () => {
    const doble = dobleDeDexie([enCola('amb')]);
    const svc = montarCon(doble, respondeCon(() => errApi(409, { code: 'CODIGO_AMBIGUO', message: 'El código coincide con más de un producto', candidates: DOS_CANDIDATOS })));
    await svc.flush();
    expect(doble.tabla.get('amb')).toMatchObject({ estado: 'ambiguo' });
    expect(doble.tabla.get('amb')?.candidatos).toHaveLength(2);
    expect(await svc.quitarSiNoSubio('amb')).toBe(true);
  });

  it('⛔ (H-A) el deshacer de un «sin nombre» SALE (ni espera ni se tira): el servidor lo rechaza y queda para reintento, sin contar como «por subir»', async () => {
    const doble = dobleDeDexie([
      enCola('sn', { estado: 'ambiguo', candidatos: [], barcode: '999', quantity: 12, client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', { undo_of: 'sn', quantity: 12, client_ts: '2026-12-01T10:01:00Z' }),
    ]);
    const post = respondeCon((uuid) => (uuid === 'u' ? NO_ESTA_EN_EL_FOLIO : {}));
    const svc = montarCon(doble, post);
    await svc.flush();
    expect(mandadas(post), 'el deshacer de un «sin nombre» se quedó esperando (o se tiró)').toEqual(['u']);
    expect(doble.tabla.has('sn'), 'se tiró un escaneo que el servidor tiene guardado').toBe(true);
    expect(doble.tabla.get('u')).toMatchObject({ estado: 'rechazado', sincronizado: false });
    expect(svc.pending(), 'un deshacer que no sube solo dejó al anaquel de un 13+13 sin poder cerrar').toBe(0);
  });

  const BLANCOS: [string, Partial<CapturaEnCola>][] = [
    ['rechazado', { estado: 'rechazado', rechazos: 1, proximo_intento: '2099-01-01T00:00:00Z' }],
    ['ambiguo con candidatos', { estado: 'ambiguo', candidatos: DOS_CANDIDATOS }],
    ['falta de unidad', { estado: 'falta_unidad' }],
    ['descartado', { estado: 'descartado' }],
  ];

  it.each(BLANCOS)('(H2) blanco %s, sin ningún envío en duda: no entró → se van las dos, nada se manda y la pantalla se entera', async (_nombre, extra) => {
    const doble = dobleDeDexie([
      enCola('a', { ...extra, client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', { undo_of: 'a', client_ts: '2026-12-01T10:01:00Z' }),
    ]);
    const post = respondeCon(() => ({}));
    const r = await montarCon(doble, post).flush();
    expect(mandadas(post)).toEqual([]);
    expect([doble.tabla.has('a'), doble.tabla.has('u')]).toEqual([false, false]);
    expect(r.discarded, 'salieron de la cola y quien llamó no se entera (sus listas siguen mostrando la fila)').toBeGreaterThan(0);
  });

  // (tercera revisión a ciegas, 3) Antes el deshacer se quedaba esperando: ninguno de estos blancos sale solo, así
  // que esperaba para siempre y contaba como «por subir». Ahora sale a preguntar; con un 403 no se tira nada.
  it.each(BLANCOS)('⛔ (H2) blanco %s, pero con un envío en duda: NO se tiran (el deshacer sale a preguntar y un 403 no prueba nada)', async (_nombre, extra) => {
    const doble = dobleDeDexie([
      enCola('a', { ...extra, sin_respuesta: true, client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', { undo_of: 'a', client_ts: '2026-12-01T10:01:00Z' }),
    ]);
    const post = respondeCon(() => NO_ASIGNADO);
    await montarCon(doble, post).flush();
    expect(mandadas(post)).toEqual(['u']);
    expect([doble.tabla.has('a'), doble.tabla.has('u')]).toEqual([true, true]);
  });

  it('(H-J) si la captura SE QUITÓ y sólo falla refrescar los contadores, «Deshacer» no falla (el segundo intento encolaba el deshacer de algo que ya no existe)', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const doble = dobleDeDexie([enCola('a')]);
    const svc = montarCon(doble, respondeCon(() => ({})));
    doble.db.inventoryScans.toArray = async () => { throw new Error('la base no contestó'); };
    await expect(svc.quitarSiNoSubio('a')).resolves.toBe(true);
    expect(doble.tabla.has('a')).toBe(false);
  });
});

describe('[ICR.13+13.O5] (tercera revisión a ciegas) un deshacer nunca espera a algo que no va a salir solo, y «sin nombre» es un dato guardado, no una deducción', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  const enCola = (scan_uuid: string, extra: Partial<CapturaEnCola> = {}) => captura(scan_uuid, extra as Partial<InventoryScanPending>);
  const mandadas = (post: ReturnType<typeof vi.fn>) => enviados(post).map((b) => String(b['scan_uuid']));
  const NO_ASIGNADO = errApi(403, { message: 'No estás asignado a este conteo. Pídele a quien arma el equipo que te agregue como contador.' });
  const DEL_SERVICIO = errApi(409, { code: 'RACK_AJENO', message: 'Ese anaquel no lo tienes tú.' });
  const SIN_PRODUCTO = errApi(404, { code: 'CODIGO_DESCONOCIDO', message: 'Sin producto para el código 999' });
  const NO_ESTA_EN_EL_FOLIO = errApi(404, { code: 'CAPTURA_NO_ENCONTRADA', message: 'Esa captura no está en el folio.' });
  /** Rechazada por un 403 DESPUÉS de un envío sin respuesta: «quizá entró», y no vuelve a salir sola en esta tanda. */
  const EN_DUDA_Y_RECHAZADA: Partial<CapturaEnCola> = { product_id: 'p1', barcode: null, estado: 'rechazado', sin_respuesta: true, rechazos: 1, proximo_intento: '2099-01-01T00:00:00Z', client_ts: '2026-12-01T10:00:00Z' };
  const SU_DESHACER: Partial<CapturaEnCola> = { undo_of: 'a', client_ts: '2026-12-01T10:01:00Z' };

  it('⛔ (2) un «sin nombre» que la persona resuelve AQUÍ y el servidor rechaza sigue guardado allá: «Deshacer» no lo borra de este teléfono', async () => {
    let n = 0;
    const doble = dobleDeDexie([enCola('sn', { barcode: '999', product_id: null, quantity: 12 })]);
    const svc = montarCon(doble, respondeCon(() => (++n === 1 ? SIN_PRODUCTO : DEL_SERVICIO)));
    await svc.flush();
    expect(doble.tabla.get('sn')).toMatchObject({ estado: 'ambiguo', guardada_sin_nombre: true, sin_respuesta: false });
    await svc.resolveAmbiguous('sn', 'p1');
    await svc.flush();
    expect(doble.tabla.get('sn')).toMatchObject({ estado: 'rechazado', sin_respuesta: false, guardada_sin_nombre: true });
    expect(await svc.quitarSiNoSubio('sn'), 'se borró de aquí un escaneo que el servidor conserva como «sin nombre»: entra cuando lo nombren y nadie puede anularlo').toBe(false);
    expect(doble.tabla.has('sn')).toBe(true);
  });

  it('CONTROL (2): una captura CON producto que el servidor rechaza a la primera sí se quita (allá no quedó nada)', async () => {
    const doble = dobleDeDexie([enCola('a', { product_id: 'p1', barcode: null })]);
    const svc = montarCon(doble, respondeCon(() => DEL_SERVICIO));
    await svc.flush();
    expect(doble.tabla.get('a')?.guardada_sin_nombre).toBeFalsy();
    expect(await svc.quitarSiNoSubio('a')).toBe(true);
  });

  it('⛔ (3) el deshacer de una captura «quizá entró» que el servidor ya no deja pasar SALE: no se queda «por subir» para siempre', async () => {
    const doble = dobleDeDexie([enCola('a', EN_DUDA_Y_RECHAZADA), enCola('u', SU_DESHACER)]);
    const post = respondeCon(() => NO_ASIGNADO);
    const svc = montarCon(doble, post);
    await svc.flush();
    expect(mandadas(post), 'el deshacer se quedó esperando a una captura que no va a salir').toEqual(['u']);
    expect([doble.tabla.has('a'), doble.tabla.has('u')], 'un 403 no prueba nada: ninguna se tira').toEqual([true, true]);
    expect(doble.tabla.get('u')).toMatchObject({ estado: 'rechazado', sincronizado: false });
    expect(svc.pending(), 'un deshacer que no sube solo dejó a este teléfono sin poder cerrar ningún anaquel de un 13+13').toBe(0);
  });

  it('⛔ (3) …y si el servidor contesta «esa captura no está en el folio», es la prueba de que NO entró: se van las dos', async () => {
    const doble = dobleDeDexie([enCola('a', EN_DUDA_Y_RECHAZADA), enCola('u', SU_DESHACER)]);
    const post = respondeCon(() => NO_ESTA_EN_EL_FOLIO);
    const r = await montarCon(doble, post).flush();
    expect(mandadas(post)).toEqual(['u']);
    expect([doble.tabla.has('a'), doble.tabla.has('u')], 'el servidor dijo que no entró y la captura sigue aquí, lista para entrar después sin su deshacer').toEqual([false, false]);
    expect(r.discarded).toBeGreaterThan(0);
  });

  it('CONTROL (3): un 404 que NO es «esa captura no está en el folio» no prueba nada: no se tira ninguna', async () => {
    const doble = dobleDeDexie([enCola('a', EN_DUDA_Y_RECHAZADA), enCola('u', SU_DESHACER)]);
    const post = respondeCon(() => errApi(404, { message: 'Folio no encontrado' }));
    await montarCon(doble, post).flush();
    expect(mandadas(post)).toEqual(['u']);
    expect([doble.tabla.has('a'), doble.tabla.has('u')], 'cualquier 404 se tomó como prueba de que la captura no entró').toEqual([true, true]);
  });

  it('⛔ (3) …y si el servidor ACEPTA el deshacer, la captura sí había entrado: queda como subida (y deshecha), no como rechazada', async () => {
    const doble = dobleDeDexie([enCola('a', EN_DUDA_Y_RECHAZADA), enCola('u', SU_DESHACER)]);
    const post = respondeCon(() => ({ ok: true, undone: true }));
    const svc = montarCon(doble, post);
    await svc.flush();
    expect(mandadas(post)).toEqual(['u']);
    expect(doble.tabla.get('u')).toMatchObject({ sincronizado: true });
    expect(doble.tabla.get('a'), 'el servidor la encontró en el folio y este teléfono la sigue reintentando como rechazada').toMatchObject({ sincronizado: true, estado: 'pendiente', sin_respuesta: false });
  });

  it('CONTROL (3): si la captura todavía SALE sola (pendiente, sin respuesta), el deshacer la espera: primero ella', async () => {
    const doble = dobleDeDexie([
      enCola('a', { sin_respuesta: true, client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', SU_DESHACER),
    ]);
    const post = respondeCon(() => errApi(503));
    await montarCon(doble, post).flush();
    expect(mandadas(post), 'el deshacer salió antes que su captura').toEqual(['a']);
    expect([doble.tabla.has('a'), doble.tabla.has('u')]).toEqual([true, true]);
  });

  it('⛔ (mutación T-C3g) si el reloj del teléfono se ATRASÓ, el deshacer queda antes que su captura en la tanda: igual la espera', async () => {
    // El orden de la tanda sale del reloj del teléfono. Si el reloj se atrasó entre la captura y su «Deshacer»
    // (cambio de hora, ajuste automático), el deshacer va PRIMERO: lo único que lo detiene es que su captura
    // todavía sale sola. Sin esa espera saldría antes que lo que deshace.
    const doble = dobleDeDexie([
      enCola('a', { sin_respuesta: true, client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', { undo_of: 'a', client_ts: '2026-12-01T09:59:00Z' }),
    ]);
    const post = respondeCon(() => errApi(503));
    const svc = montarCon(doble, post);
    await svc.flush();
    expect(mandadas(post), 'el deshacer salió antes que su captura').toEqual(['a']);
    expect(doble.tabla.get('u')).toMatchObject({ sincronizado: false, estado: 'pendiente' });
    expect([doble.tabla.has('a'), doble.tabla.has('u')]).toEqual([true, true]);
  });

  it('⛔ (3) el deshacer de un «sin nombre» que el servidor no encuentra NO tira nada: el escaneo sigue guardado allá', async () => {
    const doble = dobleDeDexie([
      enCola('sn', { estado: 'rechazado', guardada_sin_nombre: true, product_id: 'p1', barcode: null, rechazos: 1, proximo_intento: '2099-01-01T00:00:00Z', client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', { undo_of: 'sn', client_ts: '2026-12-01T10:01:00Z' }),
    ]);
    const post = respondeCon(() => NO_ESTA_EN_EL_FOLIO);
    await montarCon(doble, post).flush();
    expect(mandadas(post)).toEqual(['u']);
    expect([doble.tabla.has('sn'), doble.tabla.has('u')], '«no está en el folio» se tomó como «no existe»: un «sin nombre» no está en el folio y sí está guardado').toEqual([true, true]);
    // (quinta revisión, 1) La fila se ve, y dice qué espera: no «el servidor la rechazó (404)».
    expect(doble.tabla.get('u')?.motivo_descarte, 'el deshacer que espera a que nombren el código se pinta como un rechazo cualquiera').toMatch(/supervisor le ponga nombre/);
  });

  it('CONTROL (quinta revisión, 1): si a ese deshacer lo rechazan por OTRA causa, la fila dice esa causa, no «espera nombre»', async () => {
    const doble = dobleDeDexie([
      enCola('sn', { estado: 'rechazado', guardada_sin_nombre: true, product_id: 'p1', barcode: null, rechazos: 1, proximo_intento: '2099-01-01T00:00:00Z', client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', { undo_of: 'sn', client_ts: '2026-12-01T10:01:00Z' }),
    ]);
    await montarCon(doble, respondeCon(() => NO_ASIGNADO)).flush();
    expect(doble.tabla.get('u')).toMatchObject({ estado: 'rechazado' });
    expect(doble.tabla.get('u')?.motivo_descarte).not.toMatch(/supervisor le ponga nombre/);
    expect(doble.tabla.get('u')?.motivo_descarte).toMatch(/asignado/);
  });

  it('CONTROL (quinta revisión, 1): el deshacer de una captura que NO es «sin nombre» y que el servidor no encuentra tampoco dice «espera nombre»', async () => {
    // Salió sólo con su código y quedó en duda; después un 403 (que no prueba nada) la dejó rechazada y en duda.
    const doble = dobleDeDexie([
      enCola('a', { barcode: '999', product_id: null, sin_respuesta: true, estado: 'rechazado', rechazos: 1, proximo_intento: '2099-01-01T00:00:00Z' }),
      enCola('u', { barcode: '999', product_id: null, undo_of: 'a', client_ts: '2026-12-01T10:01:00Z' }),
    ]);
    const post = respondeCon(() => NO_ESTA_EN_EL_FOLIO);
    await montarCon(doble, post).flush();
    expect(mandadas(post)).toEqual(['u']);
    expect([doble.tabla.has('a'), doble.tabla.has('u')]).toEqual([true, true]);
    expect(doble.tabla.get('u')?.motivo_descarte).not.toMatch(/supervisor le ponga nombre/);
  });

  it('⛔ (sexta revisión, 2) una captura «sólo código» en duda SÍ deja de estarlo con un rechazo con motivo: guardar la duda la dejaba rechazada para siempre', async () => {
    // El servidor reconoce la repetida ANTES de cualquier rechazo del servicio, y el código lo busca antes de
    // revisar el anaquel: un rechazo con motivo dice que no está en el folio. Lo único que no prueba nada es el 403.
    let n = 0;
    const AMBIGUO = errApi(409, { code: 'CODIGO_AMBIGUO', message: 'El código coincide con más de un producto', candidates: [{ id: 'p1', nombre: 'A' }, { id: 'p2', nombre: 'B' }] });
    for (const respuesta of [DEL_SERVICIO, AMBIGUO]) {
      n = 0;
      const doble = dobleDeDexie([enCola('a', { barcode: '999', product_id: null })]);
      const svc = montarCon(doble, respondeCon(() => (++n === 1 ? errApi(503) : respuesta)));
      await svc.flush();
      expect(doble.tabla.get('a')?.sin_respuesta).toBe(true);
      await svc.flush();
      expect(doble.tabla.get('a')?.sin_respuesta, 'la duda sobrevivió a un rechazo con motivo').toBe(false);
      expect(await svc.quitarSiNoSubio('a')).toBe(true);
    }
  });

  it('⛔ (1) cuando el supervisor NOMBRA un «sin nombre» deshecho, su deshacer deja de esperar el reintento y sale en la siguiente tanda', async () => {
    const doble = dobleDeDexie([
      enCola('sn', { estado: 'ambiguo', candidatos: [], guardada_sin_nombre: true, barcode: '999', quantity: 12, client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', { undo_of: 'sn', barcode: '999', quantity: 12, estado: 'rechazado', rechazos: 3, proximo_intento: '2099-01-01T00:00:00Z', client_ts: '2026-12-01T10:01:00Z' }),
    ]);
    const post = respondeCon((uuid) => (uuid === 'sn' ? { duplicate: true, product_id: 'p9', product_name: 'Paleta' } : { ok: true, undone: true }));
    const svc = montarCon(doble, post);
    expect(await svc.consultarNombradasPorElSupervisor('folio-1')).toBe(1);
    expect(mandadas(post), 'se preguntó también por el deshacer, como si fuera una captura').toEqual(['sn']);
    expect(doble.tabla.get('u'), 'el 12 ya está en el folio y su deshacer sigue esperando hasta 30 minutos').toMatchObject({ estado: 'pendiente' });
    expect(doble.tabla.get('u')?.proximo_intento).toBeUndefined();
    await svc.flush();
    expect(mandadas(post)).toEqual(['sn', 'u']);
    expect(doble.tabla.get('u')).toMatchObject({ sincronizado: true });
  });

  it('⛔ (4) un deshacer nunca se consulta como «¿ya tiene nombre?»: reenviarlo sin `undo_of` lo metería como una captura', async () => {
    const doble = dobleDeDexie([enCola('u', { undo_of: 'sn', barcode: '999', quantity: 12, estado: 'ambiguo', candidatos: [] })]);
    const post = respondeCon(() => ({}));
    await montarCon(doble, post).consultarNombradasPorElSupervisor('folio-1');
    expect(mandadas(post)).toEqual([]);
  });

  it('⛔ (cuarta revisión, 2) …pero si la captura salió SÓLO con su código, «no está en el folio» no prueba nada: el servidor pudo guardarla como «sin nombre» y esa respuesta perderse', async () => {
    const doble = dobleDeDexie([
      enCola('a', { ...EN_DUDA_Y_RECHAZADA, product_id: null, barcode: '999' }),
      enCola('u', { ...SU_DESHACER, barcode: '999' }),
    ]);
    const post = respondeCon(() => NO_ESTA_EN_EL_FOLIO);
    await montarCon(doble, post).flush();
    expect(mandadas(post)).toEqual(['u']);
    expect([doble.tabla.has('a'), doble.tabla.has('u')], 'se borró de aquí un escaneo que el servidor quizá guardó como «sin nombre»').toEqual([true, true]);
    expect(doble.tabla.get('u')).toMatchObject({ estado: 'rechazado' });
  });

  it('⛔ (cuarta revisión, 3) cuando la captura deshecha ENTRA por la tanda, su deshacer deja de esperar: cuenta como «por subir» y sale en la siguiente', async () => {
    const doble = dobleDeDexie([
      enCola('a', { product_id: 'p1', barcode: null, estado: 'rechazado', sin_respuesta: true, rechazos: 1, proximo_intento: '2026-01-01T00:00:00Z', capture_kind: 'add', client_ts: '2026-12-01T10:00:00Z' }),
      enCola('u', { undo_of: 'a', product_id: 'p1', barcode: null, estado: 'rechazado', rechazos: 2, proximo_intento: '2099-01-01T00:00:00Z', client_ts: '2026-12-01T10:01:00Z' }),
    ]);
    const post = respondeCon(() => ({}));
    const svc = montarCon(doble, post);
    await svc.flush();
    expect(mandadas(post)).toEqual(['a']);
    expect(doble.tabla.get('a')).toMatchObject({ sincronizado: true });
    expect(doble.tabla.get('u'), 'la captura ya está en el folio y su deshacer sigue esperando hasta 30 minutos').toMatchObject({ estado: 'pendiente' });
    expect(doble.tabla.get('u')?.proximo_intento).toBeUndefined();
    expect(doble.tabla.get('u')?.rechazos ?? 0, 'si lo vuelven a rechazar, salta directo a la espera larga').toBe(0);
    expect(svc.pending(), 'con el número deshecho vivo en el folio, «por subir» dice 0: un 13+13 cerraría el anaquel con ese total').toBe(1);
    await svc.flush();
    expect(mandadas(post)).toEqual(['a', 'u']);
  });

  it('⛔ (cuarta revisión, 4) lo deshecho que no sube solo no se cuenta como «esperan que digas qué producto», ni como rechazada, ni como reemplazada; su deshacer sí', async () => {
    // (quinta revisión, 4) Con una deshecha en CADA estado que no sube solo: con sólo la ambigua, la prueba pasaba
    // con el filtro de las rechazadas quitado.
    const ESPERA: Partial<CapturaEnCola> = { estado: 'rechazado', rechazos: 1, proximo_intento: '2099-01-01T00:00:00Z' };
    const doble = dobleDeDexie([
      enCola('sn', { estado: 'ambiguo', candidatos: [], guardada_sin_nombre: true, barcode: '999', quantity: 12 }),
      enCola('u', { undo_of: 'sn', barcode: '999', quantity: 12, ...ESPERA }),
      enCola('a', { product_id: 'p1', barcode: null, sin_respuesta: true, ...ESPERA }),
      enCola('ua', { undo_of: 'a', product_id: 'p1', barcode: null, ...ESPERA }),
      enCola('r', { product_id: 'p2', barcode: null, sin_respuesta: true, estado: 'rechazado', solo_manual: 'reemplazada' }),
      enCola('ur', { undo_of: 'r', product_id: 'p2', barcode: null, ...ESPERA }),
    ]);
    const svc = montarCon(doble, respondeCon(() => ({})));
    const r = await svc.resumenDelFolio('folio-1');
    expect([r.esperando, r.rechazadas, r.reemplazadas, r.pendientes], 'el resumen cuenta algo que las listas ya no muestran').toEqual([0, 3, 0, 0]);
    await svc.flush();
    expect([svc.esperandoEleccion(), svc.rechazadas(), svc.reemplazadas(), svc.pending()]).toEqual([0, 3, 0, 0]);
  });

  it('CONTROL (cuarta revisión, 4): sin deshacer, el «sin nombre» se cuenta — aparte, como «sin nombre» (EA.1.5)', async () => {
    const doble = dobleDeDexie([enCola('sn', { estado: 'ambiguo', candidatos: [], guardada_sin_nombre: true, barcode: '999', quantity: 12 })]);
    const r = await montarCon(doble, respondeCon(() => ({}))).resumenDelFolio('folio-1');
    // ⛔ `[EA.1.5]` Ya lo guardó el servidor y lo nombra el supervisor: no «espera a que digas qué producto», y
    //    tampoco es «por subir» (no sube sola: contarla ahí frenaría el cierre del anaquel en un 13+13).
    expect([r.esperando, r.sinNombre, r.rechazadas, r.pendientes]).toEqual([0, 1, 0, 0]);
  });

  it('CONTROL (EA.1.5): el ambiguo CON candidatos sí espera a la persona, no es «sin nombre»', async () => {
    const doble = dobleDeDexie([enCola('amb', { estado: 'ambiguo', candidatos: [{ product_id: 'p1', sku: 'A', product_name: 'Cuchara', barcode: '1' }], barcode: '1', quantity: 3 })]);
    const r = await montarCon(doble, respondeCon(() => ({}))).resumenDelFolio('folio-1');
    expect([r.esperando, r.sinNombre, r.rechazadas, r.pendientes]).toEqual([1, 0, 0, 0]);
  });

  it('⛔ (1) lo que la persona ya deshizo no se le vuelve a preguntar; su deshacer SIEMPRE se ve mientras no suba (cuarta revisión, 1)', async () => {
    const doble = dobleDeDexie([
      enCola('sn', { estado: 'ambiguo', candidatos: [], guardada_sin_nombre: true, barcode: '999', quantity: 12 }),
      enCola('u', { undo_of: 'sn', barcode: '999', quantity: 12, estado: 'rechazado', rechazos: 1, proximo_intento: '2099-01-01T00:00:00Z' }),
      enCola('otra', { estado: 'ambiguo', candidatos: [], guardada_sin_nombre: true, barcode: '998' }),
      enCola('fu', { estado: 'falta_unidad', sin_respuesta: true }),
      enCola('ufu', { undo_of: 'fu' }),
    ]);
    const svc = montarCon(doble, respondeCon(() => ({})));
    expect((await svc.ambiguousFor('folio-1')).map((s) => s.scan_uuid), 'la bandeja ofrece «Buscar el producto» por algo deshecho: elegirlo lo mete al folio').toEqual(['otra']);
    // (cuarta revisión, 1) El deshacer rechazado NO se esconde: escondido, la pantalla decía «todo lo que contaste
    // ya se subió» con un número deshecho vivo en el folio. La fila dice «Deshacer de…» (prueba de pantalla).
    expect((await svc.rechazadasFor('folio-1')).map((s) => s.scan_uuid), 'un deshacer que no se ha aplicado quedó invisible').toEqual(['u']);
    expect((await svc.faltaUnidadFor('folio-1')).map((s) => s.scan_uuid)).toEqual([]);
  });

  it('CONTROL (1): un deshacer que el servidor rechazó de una captura que SÍ está en el folio se sigue viendo (no se aplicó)', async () => {
    const doble = dobleDeDexie([
      enCola('a', { sincronizado: true, product_id: 'p1', barcode: null }),
      enCola('u', { undo_of: 'a', product_id: 'p1', barcode: null, estado: 'rechazado', rechazos: 1, proximo_intento: '2099-01-01T00:00:00Z' }),
    ]);
    const svc = montarCon(doble, respondeCon(() => ({})));
    expect((await svc.rechazadasFor('folio-1')).map((s) => s.scan_uuid)).toEqual(['u']);
  });
});
