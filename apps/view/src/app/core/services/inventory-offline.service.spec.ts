import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InventoryOfflineService } from './inventory-offline.service';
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
  return { db: { inventoryScans, inventoryCatalog }, tabla, borradas };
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
  expect(o.resumen).toEqual({ total: 5, pendientes: 2, sinFase: 0, esperando: 1, rechazadas: 1, reemplazadas: 0, subidas: 1 });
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
