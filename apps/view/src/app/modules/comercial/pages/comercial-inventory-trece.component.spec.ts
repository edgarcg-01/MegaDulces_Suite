import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ComercialInventoryTreceComponent } from './comercial-inventory-trece.component';
import type { Estado13 } from '../components/trece-mas-trece.api';

/**
 * `[ICR.13+13.O6.C3]` El panel del supervisor del 13+13, montado con el HTTP falso. Lo que se prueba es lo que la
 * especificación exige de la pantalla viva: el veredicto del acta arriba, el tercer conteo sólo para el supervisor del
 * folio y con uno pendiente, «Soltar» sin doble envío, ⛔ ningún teórico sin pedirlo, y el teórico de un producto
 * sólo después del aviso y de un toque explícito.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const ID = '22222222-2222-2222-2222-222222222222';
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

function estado(extra: Partial<Estado13> = {}): Estado13 {
  return {
    folio: { id: ID, folio: 'INV-2026-00042', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: true },
    pausa: null,
    acta: {
      cumple: false,
      condiciones: [
        { numero: 1, nombre: 'Todos los anaqueles cerrados', medida: true, cumple: true, detalle: 'todos cerrados' },
        { numero: 2, nombre: 'Recuentos, búsquedas y terceros conteos resueltos', medida: true, cumple: false, detalle: '3 recuentos de producto por hacer, 0 productos en espera' },
        { numero: 3, nombre: 'Exactitud del inventario, límite inferior ≥ 95 %', medida: false, cumple: false, detalle: 'sin muestra revisada: no medida' },
        { numero: 4, nombre: 'Nadie escalado con recuento pendiente', medida: true, cumple: true, detalle: '0 recuentos de escalados pendientes' },
        { numero: 5, nombre: 'Barrido hecho', medida: true, cumple: false, detalle: '0 de 1 barridos hechos' },
      ],
      exactitud: { medida: false, inferior: null, verificados: 0, sin_verificar: 0, universo: 0, muestra: { aciertos: 0, revisados: 0 } },
    },
    veredictos: [{ user_id: 'c1', nombre: 'Ana', ronda: 1, errores: 0, veredicto: 'aprobado' }],
    tareas: [
      { tipo: 'tercer_conteo', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
      { tipo: 'dirigido', pendiente: 0, tomada: 2, hecha: 5, cancelada: 0 },
      { tipo: 'barrido', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
    ],
    tomadas: [
      { tarea_id: 't-vieja', tipo: 'dirigido', user_id: 'r1', nombre: 'Rosa', desde: hace(40) },
      { tarea_id: 't-nueva', tipo: 'dirigido', user_id: 'r2', nombre: 'Raúl', desde: hace(3) },
    ],
    contadores: [{ user_id: 'c1', nombre: 'Ana', termino: hace(60) }, { user_id: 'c2', nombre: 'Beto', termino: null }],
    recontadores: [{ user_id: 'r1', nombre: 'Rosa' }, { user_id: 'r2', nombre: 'Raúl' }],
    supervisores: [{ user_id: 'u-sup', nombre: 'Sara' }],
    motor: { al_dia: true, faltan: 0, sobran: 0 },
    inconsistencias: [],
    no_modelado: [],
    capturas_vs_count_1: { renglones: 10, no_cuadran: [] },
    ...extra,
  };
}

const tablero = {
  folio: 'INV-2026-00042', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false,
  racks: [
    { aisle_id: 'a1', code: 'BR01', name: null, pass: 1, status: 'taken', walk_sequence: 1, holder: { user_id: 'c2', name: 'Beto' }, taken_at: null, minutos_tomado: 30, finished_at: null, released_at: null, release_reason: null, personas: 1, productos_capturados: 7, ultima_captura: null, minutos_sin_capturar: 12, closed_empty: null },
    { aisle_id: 'a2', code: 'BR02', name: null, pass: 1, status: 'done', walk_sequence: 2, holder: null, taken_at: null, minutos_tomado: null, finished_at: null, released_at: null, release_reason: null, personas: 1, productos_capturados: 4, ultima_captura: null, minutos_sin_capturar: null, closed_empty: false },
  ],
  resumen: { libres: 0, tomados: 1, terminados: 1 },
};

describe('[ICR.13+13.O6.C3] ComercialInventoryTreceComponent', () => {
  let http: HttpTestingController;
  const responder = (pedazo: string, cuerpo: object | null, falla?: { status: number; statusText: string }): number => {
    const rs = http.match((req) => req.url.includes(pedazo)) as TestRequest[];
    for (const r of rs) {
      if (falla) r.flush({ message: 'x' }, falla);
      else r.flush(cuerpo);
    }
    return rs.length;
  };
  const montar = async (o: { yo?: string; e?: Estado13; errorEstado?: { status: number; statusText: string }; errorTablero?: boolean; b?: object; asig?: object[]; permisos?: Record<string, boolean> } = {}) => {
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryTreceComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: ID }), queryParamMap: convertToParamMap({}) } } },
        { provide: AuthService, useValue: { user: signal({ sub: o.yo ?? 'u-sup', username: 'sara', permissions: { COMMERCIAL_INVENTORY_SUPERVISAR: true, ...(o.permisos ?? {}) } }) } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ComercialInventoryTreceComponent);
    f.detectChanges();
    responder(`/counts/${ID}/trece/estado`, o.e ?? estado(), o.errorEstado);
    responder('/rack/board', o.b ?? tablero, o.errorTablero ? { status: 500, statusText: 'Server Error' } : undefined);
    // [ICR.PB.2] El panel también lee la reserva de bodega; sin contestarla, verify() tumba la suite entera.
    responder(`/counts/${ID}/assignments`, o.asig ?? []);
    f.detectChanges();
    return f;
  };
  const texto = (f: { nativeElement: HTMLElement }): string => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
  const boton = (f: { nativeElement: HTMLElement }, etiqueta: string): HTMLButtonElement | undefined =>
    [...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === etiqueta) as HTMLButtonElement | undefined;

  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('arriba, la PRIMERA condición que detiene el acta, en palabras; debajo, lo que espera y las cinco condiciones', async () => {
    const f = await montar();
    const t = texto(f);
    expect(t).toContain('Falta: Recuentos, búsquedas y terceros conteos resueltos');
    expect(t).toContain('3 recuentos de producto por hacer');
    expect(t).toContain('Lo que espera · 4');
    // ⛔ La tira dice sus cifras DESDE el primer pintado: se relee cada minuto y con ella se decide; un conteo desde 0
    // publicaría «0 terceros conteos» de un folio que tiene uno esperando.
    expect(t).toContain('Tareas que esperan4');
    expect(t).toContain('Terceros conteos sin tomar1');
    expect(t).toContain('Tomadas hace más de 15 min1');
    expect(t).toContain('NO MEDIDA');
    expect(t).toContain('INV-2026-00042');
    expect(t).toContain('PRUEBA');
    // El veredicto va antes que lo que espera (nivel 0 primero).
    expect(t.indexOf('Falta: Recuentos')).toBeLessThan(t.indexOf('Lo que espera'));
  });

  it('la ayuda del panel sale del diccionario y se alcanza con un botón con nombre (no de un title)', async () => {
    const f = await montar();
    // El diccionario se carga aparte (no pesa en el arranque): el botón aparece cuando llega. ⚠️ Se espera a ESA carga
    // y no a un reloj: en frío (este archivo corriendo solo) tarda más de un segundo, y con un plazo fijo la prueba
    // pasaba acompañada y fallaba sola.
    await import('../../../shared/context-help/context-help.dictionary');
    await vi.waitFor(() => {
      f.detectChanges();
      expect(f.nativeElement.querySelector('button[aria-label="Ayuda: Inventario 13+13 — cómo leer el panel"]')).not.toBeNull();
    }, { timeout: 5000 });
  });

  it('⛔ ciega: montar y releer NO piden el teórico, y nada en pantalla dice «esperado» ni el teórico', async () => {
    const f = await montar();
    expect(http.match((r) => r.url.includes('/teorico')).length).toBe(0);
    f.componentInstance.cargar();
    responder('/trece/estado', estado());
    responder('/rack/board', tablero);
    responder('/assignments', []);
    expect(http.match((r) => r.url.includes('/teorico')).length).toBe(0);
    f.detectChanges();
    const t = texto(f).toLowerCase();
    expect(t).not.toContain('esperado');
    expect(t).not.toMatch(/te[oó]rico: \d/);
  });

  it('el supervisor DEL folio: «Hacer un tercer conteo» lleva a Recontar con el folio, y «Soltar» sólo en la tomada vieja', async () => {
    const f = await montar({ yo: 'u-sup' });
    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    expect(texto(f)).toContain('Rosa · Recuentos dirigidos · hace 40 min');
    expect(texto(f)).not.toContain('Raúl · Recuentos dirigidos');
    expect(f.nativeElement.querySelectorAll('[aria-label^="Soltar la tarea de"]').length).toBe(1);
    // A quien supervisa este folio no se le ofrece el detalle: le contestaría 403.
    expect(texto(f)).not.toContain('Detalle del folio');
    boton(f, 'Hacer un tercer conteo')!.click();
    expect(nav).toHaveBeenCalledWith(['/almacen/inventory/recuento'], { queryParams: { folio: ID } });
  });

  it('⛔ «Soltar» con doble toque manda UNA petición, avisa y relee', async () => {
    const f = await montar({ yo: 'u-sup' });
    const b = f.nativeElement.querySelector('button[aria-label="Soltar la tarea de Rosa"]') as HTMLButtonElement;
    expect(b).toBeTruthy();
    b.click();
    b.click();
    const soltar = http.match((r) => r.url.endsWith('/trece/recuento/t-vieja/soltar'));
    expect(soltar.length).toBe(1);
    expect(soltar[0].request.method).toBe('POST');
    soltar[0].flush({ soltada: true, tarea_id: 't-vieja' });
    expect(responder('/trece/estado', estado({ tomadas: [] }))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
  });

  it('otro supervisor (no del folio): sin tercer conteo ni Soltar, y con la liga al detalle', async () => {
    const f = await montar({ yo: 'u-otro' });
    expect(boton(f, 'Hacer un tercer conteo')).toBeUndefined();
    expect(f.nativeElement.querySelectorAll('[aria-label^="Soltar la tarea de"]').length).toBe(0);
    expect(texto(f)).toContain('Detalle del folio');
  });

  it('CONTROL: sin tercer conteo PENDIENTE no hay botón, aunque sea el supervisor del folio; en pausa, tampoco', async () => {
    const sinPendiente = estado({ tareas: [{ tipo: 'tercer_conteo', pendiente: 0, tomada: 1, hecha: 0, cancelada: 0 }] });
    const f = await montar({ yo: 'u-sup', e: sinPendiente });
    expect(boton(f, 'Hacer un tercer conteo')).toBeUndefined();
    TestBed.resetTestingModule();
    const g = await montar({ yo: 'u-sup', e: estado({ pausa: { hasta: hace(-10), motivo: 'alto temprano' } }) });
    expect(boton(g, 'Hacer un tercer conteo')).toBeUndefined();
    expect(texto(g)).toContain('Conteo en pausa');
  });

  it('el teórico de un producto: el aviso va ANTES, y sólo se pide al tocar «Ver su teórico»', async () => {
    const f = await montar({ yo: 'u-otro' });
    const t = texto(f);
    expect(t).toContain('Queda registrado que lo viste, y ya no podrás recontar ese producto');
    f.componentInstance.q = 'choco';
    f.componentInstance.buscar();
    const busq = http.expectOne((r) => r.url.includes(`/counts/${ID}/products/search`));
    expect(busq.request.params.get('q')).toBe('choco');
    busq.flush({ q: 'choco', aisle_id: null, modo: 'busqueda', productos: [{ product_id: 'p1', nombre: 'Chocolate', marca: null, sku: '7501', barcode: null, presentaciones: [], en_este_anaquel: false, por: 'nombre' }], total: 1, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null });
    f.detectChanges();
    expect(http.match((r) => r.url.includes('/teorico')).length).toBe(0);
    boton(f, 'Ver su teórico')!.click();
    const teo = http.expectOne((r) => r.url.endsWith(`/counts/${ID}/trece/teorico`));
    expect(teo.request.body).toEqual({ product_id: 'p1', source: 'pantalla/supervisor-13+13' });
    teo.flush({ product_id: 'p1', renglones: [{ item_id: 'i1', sku: '7501', esperado: 24, unidad: 'PZA' }], aviso: 'Quedó registrado.', soltadas: 0 });
    responder('/trece/estado', estado());
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    expect(texto(f)).toContain('24 PZA');
  });

  it('⛔ [EA.1.5] el ÚNICO supervisor del folio: el aviso dice la verdad (nadie más hará el tercer conteo) y ver el teórico pide un segundo toque', async () => {
    const f = await montar({ yo: 'u-sup' }); // `estado()` trae un solo supervisor: u-sup
    const t = texto(f);
    expect(t).toContain('Eres el único supervisor de este folio');
    expect(t).not.toContain('su tercer conteo lo hará otro supervisor');
    f.componentInstance.q = 'choco';
    f.componentInstance.buscar();
    http.expectOne((r) => r.url.includes(`/counts/${ID}/products/search`)).flush({ q: 'choco', aisle_id: null, modo: 'busqueda', productos: [{ product_id: 'p1', nombre: 'Chocolate', marca: null, sku: '7501', barcode: null, presentaciones: [], en_este_anaquel: false, por: 'nombre' }], total: 1, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null });
    f.detectChanges();
    boton(f, 'Ver su teórico')!.click();
    f.detectChanges();
    expect(http.match((r) => r.url.includes('/teorico')).length).toBe(0);
    boton(f, 'Sí, verlo')!.click();
    http.expectOne((r) => r.url.endsWith(`/counts/${ID}/trece/teorico`));
    // CONTROL: con otro supervisor en el folio, el aviso de siempre y un solo toque.
    TestBed.resetTestingModule();
    const g = await montar({ yo: 'u-sup', e: estado({ supervisores: [{ user_id: 'u-sup', nombre: 'Sara' }, { user_id: 'u-sup2', nombre: 'Saúl' }] }) });
    expect(texto(g)).toContain('su tercer conteo lo hará otro supervisor');
    expect(texto(g)).not.toContain('Eres el único supervisor');
  });

  it('un 403 del estado se dice en palabras; el tablero caído es NO MEDIDO, no «0 anaqueles»', async () => {
    const f = await montar({ errorEstado: { status: 403, statusText: 'Forbidden' } });
    expect(texto(f)).toContain('No tienes permiso para supervisar este folio.');
    TestBed.resetTestingModule();
    const g = await montar({ errorTablero: true });
    expect(texto(g)).toContain('NO MEDIDO: no se pudo leer el tablero de anaqueles.');
    // La cifra de anaqueles se declara, no se dibuja como «0 de 0».
    expect(texto(g)).toContain('Anaqueles cerradosno medido');
    expect(texto(g)).not.toContain('0 de 0');
  });

  it('[ICR.R6a] un estado sin folio es un error de carga con «Reintentar», no una pantalla que truena', async () => {
    // Medido en la e2e T5 (2026-12-17): `[]` como estado tumbaba `estado()?.folio.status` y el aviso de error tapaba
    // la barra de abajo en el teléfono.
    const f = await montar({ e: [] as unknown as Estado13 });
    expect(f.componentInstance.estado()).toBeNull();
    expect(texto(f)).toContain('No se pudo leer el 13+13');
    expect(texto(f)).toContain('Vuelve a intentarlo.');
    expect(boton(f, 'Reintentar')).toBeDefined();
    // Sin estado no se sabe si supervisa ESTE folio: no pide el tablero.
    expect(http.match((r) => r.url.includes('/rack/board')).length).toBe(0);
    // NEGATIVA: el mismo estado con folio sí se pinta.
    TestBed.resetTestingModule();
    const g = await montar();
    expect(g.componentInstance.estado()?.folio.folio).toBe('INV-2026-00042');
    expect(texto(g)).not.toContain('No se pudo leer el 13+13');
  });

  it('el motor fuera de día se declara arriba de lo que espera', async () => {
    const f = await montar({ e: estado({ motor: { al_dia: false, faltan: 2, sobran: 0 } }) });
    expect(texto(f)).toContain('NO MEDIDO: el motor no está al día (faltan 2 tareas, sobran 0)');
  });

  // ── [ICR.13+13.SOLTAR] Soltar un anaquel desde el panel ─────────────────────────────────────────────────────────
  const soltarBR01 = (f: { nativeElement: HTMLElement }) =>
    f.nativeElement.querySelector('button[aria-label="Soltar el anaquel BR01 de Beto"]') as HTMLButtonElement | null;

  it('[SOLTAR] sólo el supervisor DEL folio, con el folio vivo, ve «Soltar» en el anaquel tomado', async () => {
    const f = await montar({ yo: 'u-sup' });
    expect(soltarBR01(f)).toBeTruthy();
    // El anaquel cerrado (BR02) no se ofrece.
    expect(f.nativeElement.querySelectorAll('[aria-label^="Soltar el anaquel"]').length).toBe(1);
    TestBed.resetTestingModule();
    const g = await montar({ yo: 'u-otro' });
    expect(soltarBR01(g)).toBeNull();
    TestBed.resetTestingModule();
    const h = await montar({ yo: 'u-sup', e: estado({ folio: { id: ID, folio: 'INV-2026-00042', status: 'closed', sucursal: 'La Piedad Abastos', es_prueba: true } }) });
    expect(soltarBR01(h)).toBeNull();
  });

  it('⛔ [SOLTAR] pide el motivo antes; «No, déjalo» no manda nada', async () => {
    const f = await montar({ yo: 'u-sup' });
    soltarBR01(f)!.click();
    f.detectChanges();
    expect(texto(f)).toContain('¿Por qué? Lo contado se conserva.');
    expect(boton(f, 'Ya no puede seguir')).toBeTruthy();
    expect(http.match((r) => r.url.includes('/rack/release')).length).toBe(0);
    boton(f, 'No, déjalo')!.click();
    f.detectChanges();
    expect(boton(f, 'Ya no puede seguir')).toBeUndefined();
    expect(soltarBR01(f)).toBeTruthy();
    expect(http.match((r) => r.url.includes('/rack/release')).length).toBe(0);
  });

  it('⛔ [SOLTAR] con doble toque manda UNA petición con anaquel, vuelta y motivo, avisa y relee', async () => {
    const f = await montar({ yo: 'u-sup' });
    soltarBR01(f)!.click();
    f.detectChanges();
    const b = boton(f, 'Se fue a otra tarea')!;
    b.click();
    b.click();
    const rs = http.match((r) => r.url.endsWith(`/${ID}/rack/release`));
    expect(rs.length).toBe(1);
    expect(rs[0].request.method).toBe('POST');
    expect(rs[0].request.body).toEqual({ aisle_id: 'a1', pass: 1, reason: 'Se fue a otra tarea' });
    rs[0].flush({ ok: true });
    expect(responder('/trece/estado', estado())).toBe(1);
    responder('/rack/board', { ...tablero, racks: tablero.racks.map((r) => (r.code === 'BR01' ? { ...r, status: 'free', holder: null } : r)), resumen: { libres: 1, tomados: 0, terminados: 1 } });
    responder('/assignments', []);
    f.detectChanges();
    // Beto ya no tiene anaquel: el panel no lo pinta «contando».
    expect(texto(f)).toContain('Beto · sin anaquel');
    expect(soltarBR01(f)).toBeNull();
  });

  it('[SOLTAR] si el servidor lo rechaza, se dice qué no se soltó y se relee', async () => {
    const f = await montar({ yo: 'u-sup' });
    soltarBR01(f)!.click();
    f.detectChanges();
    boton(f, 'Terminó su turno')!.click();
    http.expectOne((r) => r.url.endsWith('/rack/release')).flush({ message: 'Ese rack no lo tiene nadie tomado.' }, { status: 409, statusText: 'Conflict' });
    expect(responder('/trece/estado', estado())).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    // Vuelve al botón de siempre (no se queda en los motivos).
    expect(soltarBR01(f)).toBeTruthy();
  });

  it('[SOLTAR] lo que hace cada contador sale del tablero: «contando BR01», y sin tablero no se afirma', async () => {
    const f = await montar({ yo: 'u-sup' });
    expect(texto(f)).toContain('Beto · contando BR01');
    TestBed.resetTestingModule();
    const g = await montar({ errorTablero: true });
    expect(texto(g)).toContain('Beto · sin terminar');
    expect(texto(g)).not.toContain('Beto · contando');
  });

  // ─── [ICR.13+13.E8] Ayudando en otro anaquel · [ICR.13+13.COMIDA] Libre para ir a comer ─────────────────────────────
  /** Claudia ayuda en el nivel 3 de BR01 (de Beto); David no trae nada y acaba de cerrar; Rosa y Raúl traen un recuento. */
  const conLaMano = (cambios: { recuentos?: { user_id: string; tomados: number }[] } = {}) => ({
    ...tablero,
    en_la_mano: {
      niveles: [{ user_id: 'c3', aisle_id: 'a1', code: 'BR01', pass: 1, bin_id: 'b13', bin_code: 'BR013', nivel: 3, desde: hace(5) }],
      recuentos: cambios.recuentos ?? [{ user_id: 'r1', tomados: 1 }, { user_id: 'r2', tomados: 1 }],
      cierres: [{ user_id: 'c4', ultimo: hace(2) }, { user_id: 'c3', ultimo: hace(20) }],
    },
  });
  const conClaudiaYDavid = (status = 'counting') =>
    estado({
      folio: { id: ID, folio: 'INV-2026-00042', status, sucursal: 'La Piedad Abastos', es_prueba: true },
      contadores: [...estado().contadores, { user_id: 'c3', nombre: 'Claudia', termino: null }, { user_id: 'c4', nombre: 'David', termino: null }],
    });

  it('[E8] quien la cola mandó a ayudar dice anaquel y nivel, no «sin anaquel»', async () => {
    const f = await montar({ e: conClaudiaYDavid(), b: conLaMano() });
    const t = texto(f);
    expect(t).toContain('Claudia · ayudando en BR01 · nivel 3');
    expect(t).not.toContain('Claudia · sin anaquel');
    expect(t).toContain('Beto · contando BR01');
    expect(t).toContain('Rosa · recontando');
  });

  it('[E8] quien terminó y recuenta lo ajeno dice las dos cosas; quien terminó sin nada, sólo la hora', async () => {
    const f = await montar({ e: conClaudiaYDavid(), b: conLaMano({ recuentos: [{ user_id: 'c1', tomados: 1 }] }) });
    expect(texto(f)).toMatch(/Ana · terminó \d\d:\d\d · recontando/);
    TestBed.resetTestingModule();
    const g = await montar({ e: conClaudiaYDavid(), b: conLaMano() });
    expect(texto(g)).toMatch(/Ana · terminó \d\d:\d\d(?! ·)/);
  });

  it('[COMIDA] quien no trae nada y ya cerró algo: «libre · puede ir a comer», y arriba de las personas una línea', async () => {
    const f = await montar({ e: conClaudiaYDavid(), b: conLaMano() });
    const t = texto(f);
    expect(t).toContain('David · libre · puede ir a comer');
    // En el folio: Beto, Claudia, David, Rosa y Raúl (Ana ya terminó) → una de cada tres = 1.
    expect(t).toContain('Buen momento para mandar a comer a: David · no más de 1 a la vez');
    expect(t.indexOf('Buen momento')).toBeLessThan(t.indexOf('Contadores ·'));
    expect(t.indexOf('El acta')).toBeLessThan(t.indexOf('Buen momento'));
  });

  it('⛔ [COMIDA] CONTROL: con un recuento tomado nadie la manda a comer; sin tablero o con el folio cerrado, tampoco', async () => {
    const f = await montar({ e: conClaudiaYDavid(), b: conLaMano({ recuentos: [{ user_id: 'r1', tomados: 1 }, { user_id: 'r2', tomados: 1 }, { user_id: 'c4', tomados: 1 }] }) });
    expect(texto(f)).toContain('David · recontando');
    expect(texto(f)).not.toContain('puede ir a comer');
    expect(texto(f)).not.toContain('Buen momento');
    TestBed.resetTestingModule();
    const g = await montar({ e: conClaudiaYDavid(), errorTablero: true });
    expect(texto(g)).not.toContain('puede ir a comer');
    expect(texto(g)).toContain('David · sin terminar');
    TestBed.resetTestingModule();
    const h = await montar({ e: conClaudiaYDavid('ready_to_reconcile'), b: conLaMano() });
    expect(texto(h)).not.toContain('Buen momento');
  });

  // ─── [ICR.PB.4] El preconteo de bodega ─────────────────────────────────────────────────────────────────────────────
  const enPreconteo = () => estado({ folio: { id: ID, folio: 'INV-2026-00042', status: 'open', sucursal: 'La Piedad Abastos', es_prueba: false } });
  const tableroPreconteo = {
    ...tablero, status: 'open', preconteo: true, cut_at: null,
    racks: [
      { ...tablero.racks[1], aisle_id: 'b1', code: 'BD01', precontado: false, sello: null, de_la_reserva: true },
      { ...tablero.racks[0], aisle_id: 'b2', code: 'BD02', holder: { user_id: 'c2', name: 'Beto' }, precontado: false, sello: null, de_la_reserva: true },
      // Un anaquel de piso: entra en `resumen` (toda la tienda) pero NO en el avance del preconteo.
      { ...tablero.racks[1], aisle_id: 't1', code: 'TA01', status: 'free', precontado: false, sello: null, de_la_reserva: false },
    ],
    resumen: { libres: 1, tomados: 1, terminados: 1 },
    reserva: { medida: true, tipos: ['bodega'] },
  };
  const tableroCortado = {
    ...tablero, preconteo: false, cut_at: hace(5),
    racks: [
      { ...tablero.racks[1], aisle_id: 'b2', code: 'BD02', precontado: true, sello: null },
      { ...tablero.racks[1], aisle_id: 'b1', code: 'BD01', precontado: true, sello: null },
      { ...tablero.racks[1], aisle_id: 'b3', code: 'BD03', precontado: true, sello: 'intacto' },
      { ...tablero.racks[0], precontado: false, sello: null },
    ],
  };

  it('[PB.4] en preconteo: arriba lo que se cuenta y UN botón, cortar; el acta todavía no se dice', async () => {
    const f = await montar({ e: enPreconteo(), b: tableroPreconteo });
    const t = texto(f);
    expect(t).toContain('En preconteo de bodega');
    expect(t).toContain('en preconteo de bodega'); // el estado del folio, en palabras (no «open»)
    // ⛔ (segunda auditoría) De cuántos: la bodega que se precuenta, no toda la tienda (TA01 no cuenta).
    expect(t).toContain('1 de 2 anaqueles de bodega cerrados · 1 contándose');
    expect(t).not.toContain('Falta:');
    // ⛔ El acta, la tira y «Lo que espera» hablan del inventario del día: en preconteo no se ven.
    expect(t).not.toContain('El acta');
    expect(t).not.toContain('Lo que espera');
    expect(t).not.toContain('Tareas que esperan');
    // Un estado sano no lleva el borde de alerta.
    expect(f.nativeElement.querySelector('[aria-labelledby="t13-pc-tit"]')!.classList.contains('is-nomedida')).toBe(false);
    expect(boton(f, 'Hacer el corte')).toBeTruthy();
    expect(boton(f, 'Cortar ahora')).toBeUndefined();
    expect(http.match((r) => r.url.endsWith('/cut')).length).toBe(0);
  });

  it('⛔ [PB.4] cortar pide confirmar, y con doble toque manda UN corte; después relee', async () => {
    const f = await montar({ e: enPreconteo(), b: tableroPreconteo });
    boton(f, 'Hacer el corte')!.click();
    f.detectChanges();
    expect(http.match((r) => r.url.endsWith('/cut')).length).toBe(0); // el primer toque sólo pregunta
    expect(texto(f)).toContain('Se toma lo que dice Kepler y se congela la tienda');
    const si = boton(f, 'Cortar ahora')!;
    si.click();
    si.click();
    const rs = http.match((r) => r.url.endsWith(`/counts/${ID}/cut`));
    expect(rs.length).toBe(1);
    expect(rs[0].request.method).toBe('POST');
    expect(rs[0].request.body).toEqual({});
    rs[0].flush({ id: ID, folio: 'INV-2026-00042', status: 'counting', cut_at: hace(0), freeze_movements: true, expected_items: 3189, anaqueles_preconteados: 2, anaqueles_a_medias: 1 });
    expect(responder('/trece/estado', estado())).toBe(1);
    responder('/rack/board', tableroCortado);
    responder('/assignments', []);
    f.detectChanges();
    expect(texto(f)).not.toContain('En preconteo de bodega');
  });

  it('[PB.4] «No todavía» no corta', async () => {
    const f = await montar({ e: enPreconteo(), b: tableroPreconteo });
    boton(f, 'Hacer el corte')!.click();
    f.detectChanges();
    boton(f, 'Todavía no')!.click();
    f.detectChanges();
    expect(http.match((r) => r.url.endsWith('/cut')).length).toBe(0);
    expect(boton(f, 'Hacer el corte')).toBeTruthy();
  });

  it('[PB.4] después del corte: sólo los sellos SIN revisar, en orden de código, con Intacto y Roto', async () => {
    const f = await montar({ b: tableroCortado });
    const t = texto(f);
    expect(t).toContain('Sellos por revisar · 2');
    const sec = f.nativeElement.querySelector('[aria-labelledby="t13-sellos"]') as HTMLElement;
    const codigos = [...sec.querySelectorAll('li b')].map((b) => b.textContent);
    expect(codigos).toEqual(['BD01', 'BD02']); // BD03 ya está intacto; BR01 no se preconteó
  });

  it('⛔ [PB.4] lo que contó quien mira dice «Lo contaste tú» y no ofrece Intacto ni Roto; lo de otros, sí', async () => {
    const b = { ...tableroCortado, racks: tableroCortado.racks.map((r) => (r.code === 'BD01' ? { ...r, contado_por_mi: true } : r)) };
    const f = await montar({ b });
    const sec = f.nativeElement.querySelector('[aria-labelledby="t13-sellos"]') as HTMLElement;
    expect((sec.textContent ?? '').replace(/\s+/g, ' ')).toContain('BD01Lo contaste tú: lo revisa otra persona.');
    expect(sec.querySelector('button[aria-label="Sello intacto en BD01"]')).toBeNull();
    expect(sec.querySelector('button[aria-label="Sello roto en BD01"]')).toBeNull();
    // CONTROL: el de otra persona conserva sus dos botones.
    expect(sec.querySelector('button[aria-label="Sello intacto en BD02"]')).toBeTruthy();
    expect(sec.querySelector('button[aria-label="Sello roto en BD02"]')).toBeTruthy();
  });

  it('⛔ [PB.4] Intacto manda UN sello con su anaquel; Roto pide confirmar antes', async () => {
    const f = await montar({ b: tableroCortado });
    const sec = () => f.nativeElement.querySelector('[aria-labelledby="t13-sellos"]') as HTMLElement;
    const btn = (label: string) => sec().querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
    btn('Sello intacto en BD01').click();
    btn('Sello intacto en BD01')?.click();
    const rs = http.match((r) => r.url.endsWith(`/counts/${ID}/seal`));
    expect(rs.length).toBe(1);
    expect(rs[0].request.body).toEqual({ aisle_id: 'b1', sello: 'intacto' });
    rs[0].flush({ ok: true, sello: 'intacto', deshechas: 0 });
    responder('/trece/estado', estado());
    responder('/rack/board', tableroCortado);
    responder('/assignments', []);
    f.detectChanges();

    btn('Sello roto en BD02').click();
    f.detectChanges();
    expect(http.match((r) => r.url.endsWith('/seal')).length).toBe(0); // roto borra lo contado: se confirma
    // Sin bodega reservada a nadie, el anaquel vuelve a la cola: se dice a dónde va, no «se cuenta otra vez».
    expect(texto(f)).toContain('Se borra lo contado en BD02 y vuelve a la cola: lo toma quien pida anaquel.');
    boton(f, 'Sí, está roto')!.click();
    const r2 = http.expectOne((r) => r.url.endsWith(`/counts/${ID}/seal`));
    expect(r2.request.body).toEqual({ aisle_id: 'b2', sello: 'roto' });
    r2.flush({ ok: true, sello: 'roto', deshechas: 3 });
    responder('/trece/estado', estado());
    responder('/rack/board', tableroCortado);
    responder('/assignments', []);
  });

  it('[PB.4] quien contó el anaquel recibe 403 SELLO_PROPIO: se le dice en palabras y se relee', async () => {
    const f = await montar({ b: tableroCortado });
    (f.nativeElement.querySelector('button[aria-label="Sello intacto en BD01"]') as HTMLButtonElement).click();
    http.expectOne((r) => r.url.endsWith('/seal')).flush({ code: 'SELLO_PROPIO', message: 'x' }, { status: 403, statusText: 'Forbidden' });
    expect(responder('/trece/estado', estado())).toBe(1);
    responder('/rack/board', tableroCortado);
    responder('/assignments', []);
    f.detectChanges();
    expect(f.componentInstance.revisandoSello()).toBeNull();
  });

  it('[PB.4] NEGATIVA: un tablero sin los campos del preconteo (API vieja) no inventa sellos', async () => {
    const f = await montar();
    expect(texto(f)).not.toContain('Sellos por revisar');
    expect(boton(f, 'Hacer el corte')).toBeUndefined();
  });
  // ── [ICR.PB.4] Segunda auditoría: el sello roto dice a dónde va, y el preconteo de cuántos ────────────────────────
  const ana = { user_id: 'c1', assignment_role: 'counter', username: 'ana', nombre: 'Ana', reserved_classes: ['bodega'] };
  const beto = { user_id: 'c2', assignment_role: 'counter', username: 'beto', nombre: 'Beto', reserved_classes: ['bodega'] };
  const rotoBD02 = { ...tableroCortado, racks: tableroCortado.racks.map((r) => (r.code === 'BD02' ? { ...r, status: 'free', sello: 'roto' } : r)) };

  it('⛔ [PB.4] sello roto con la bodega reservada a quien YA terminó: se dice que nadie lo puede contar, y la salida', async () => {
    // Ana tiene la bodega y terminó (`termino` en el estado): la cola no le da más.
    const f = await montar({ b: rotoBD02, asig: [ana], permisos: { COMMERCIAL_INVENTORY_ASIGNAR: true } });
    const t = texto(f);
    expect(t).toContain('BD02: sello roto y nadie lo puede contar. Quita la reserva.');
    expect(boton(f, 'Quitar reserva')).toBeTruthy();
    // Y al confirmar otro roto, la frase dice lo mismo antes de mandar nada.
    (f.nativeElement.querySelector('button[aria-label="Sello roto en BD01"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(texto(f)).toContain('Se borra lo contado en BD01, y nadie lo puede contar: quien tiene la bodega ya terminó. Quita la reserva.');
    expect(http.match((r) => r.url.endsWith('/seal')).length).toBe(0);
  });

  it('[PB.4] CONTROL: si quien tiene la bodega sigue contando, el roto lo recuenta él y no hay aviso', async () => {
    const f = await montar({ b: rotoBD02, asig: [beto] });
    expect(texto(f)).not.toContain('nadie lo puede contar');
    (f.nativeElement.querySelector('button[aria-label="Sello roto en BD01"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(texto(f)).toContain('Se borra lo contado en BD01 y lo recuenta quien tiene la bodega reservada.');
  });

  it('⛔ [PB.4] sin la reserva leída no se afirma a dónde va el roto', async () => {
    const f = await montar({ b: rotoBD02, asig: [ana] });
    f.componentInstance.asignados.set(null);
    f.componentInstance.asignadosFalla.set(true);
    f.detectChanges();
    expect(texto(f)).not.toContain('nadie lo puede contar');
    (f.nativeElement.querySelector('button[aria-label="Sello roto en BD01"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(texto(f)).toContain('Se borra lo contado en BD01.');
  });

  it('⛔ [PB.4] preconteo sin nadie con la bodega reservada: se avisa que nadie puede contar; API vieja: no medido', async () => {
    const f = await montar({ e: enPreconteo(), b: { ...tableroPreconteo, reserva: { medida: true, tipos: [] }, racks: tableroPreconteo.racks.map((r) => ({ ...r, de_la_reserva: false })) } });
    expect(texto(f)).toContain('Nadie tiene la bodega reservada: nadie puede precontar.');
    expect(f.nativeElement.querySelector('[aria-labelledby="t13-pc-tit"]')!.classList.contains('is-nomedida')).toBe(true);
    TestBed.resetTestingModule();
    const { reserva: _r, ...viejo } = tableroPreconteo;
    const g = await montar({ e: enPreconteo(), b: viejo });
    expect(texto(g)).toContain('No se pudo leer cuántos anaqueles de bodega van.');
    expect(texto(g)).not.toContain('de 2 anaqueles');
  });

  it('[PB.4] en preconteo el supervisor puede soltar un anaquel de bodega trabado y quitar la reserva', async () => {
    const f = await montar({ e: enPreconteo(), b: tableroPreconteo, asig: [beto], permisos: { COMMERCIAL_INVENTORY_ASIGNAR: true } });
    expect(f.nativeElement.querySelector('button[aria-label="Soltar el anaquel BD02 de Beto"]')).toBeTruthy();
    expect(boton(f, 'Soltar anaquel')).toBeTruthy();
    expect(boton(f, 'Quitar reserva')).toBeTruthy();
  });

  it('[PB.4] recorrido en los tres estados: preconteo, contando y en revisión', async () => {
    const secciones = (f: { nativeElement: HTMLElement }) => ({
      preconteo: !!f.nativeElement.querySelector('[aria-labelledby="t13-pc-tit"]'),
      veredicto: !!f.nativeElement.querySelector('[aria-labelledby="t13-v-tit"]'),
      acta: !!f.nativeElement.querySelector('[aria-labelledby="t13-acta"]'),
      espera: !!f.nativeElement.querySelector('[aria-labelledby="t13-espera"]'),
      tira: !!f.nativeElement.querySelector('app-metric-strip'),
      gente: !!f.nativeElement.querySelector('[aria-labelledby="t13-gente"]'),
      anaqueles: !!f.nativeElement.querySelector('[aria-labelledby="t13-anaq"]'),
    });
    const p = await montar({ e: enPreconteo(), b: tableroPreconteo });
    expect(secciones(p)).toEqual({ preconteo: true, veredicto: false, acta: false, espera: false, tira: false, gente: true, anaqueles: true });
    TestBed.resetTestingModule();
    const c = await montar({ b: tableroCortado });
    expect(secciones(c)).toEqual({ preconteo: false, veredicto: true, acta: true, espera: true, tira: true, gente: true, anaqueles: true });
    TestBed.resetTestingModule();
    const r = await montar({ e: estado({ folio: { id: ID, folio: 'INV-2026-00042', status: 'review', sucursal: 'La Piedad Abastos', es_prueba: true } }), b: tableroCortado });
    expect(secciones(r)).toEqual({ preconteo: false, veredicto: true, acta: true, espera: true, tira: true, gente: true, anaqueles: true });
    expect(texto(r)).toContain('en revisión');
  });

  // ── [ICR.13+13.RC] El recuento completo de quien contó poco lo ordena el supervisor ───────────────────────────────
  const rc = { hasta: 26, automatico: false, elegibles: [{ user_id: 'c1', nombre: 'Ana', renglones: 9 }] };
  const recontarAna = (f: { nativeElement: HTMLElement }) =>
    f.nativeElement.querySelector('button[aria-label="Recontar todo lo que contó Ana"]') as HTMLButtonElement | null;

  it('[RC] el supervisor DEL folio ve «Recontar todo lo suyo» sólo en quien el servidor declara elegible, con sus renglones', async () => {
    const f = await montar({ yo: 'u-sup', e: estado({ recuento_completo: rc }) });
    expect(recontarAna(f)).toBeTruthy();
    // Regla 15: la cifra dice con qué se compara (el tope con el que decide el servidor).
    // (segunda auditoría, rojo 2) El tope sin sonar a regla automática: lo decide el supervisor con el botón.
    expect(texto(f)).toContain('contó 9 renglones (el tope es 26)');
    expect(f.nativeElement.querySelectorAll('[aria-label^="Recontar todo lo que contó"]').length).toBe(1);
    TestBed.resetTestingModule();
    const g = await montar({ yo: 'u-otro', e: estado({ recuento_completo: rc }) });
    expect(recontarAna(g)).toBeNull();
  });

  it('⛔ [RC] NEGATIVA: folio con la regla vieja (automático), en pausa o sin el campo (API vieja): no se ofrece', async () => {
    const f = await montar({ yo: 'u-sup', e: estado({ recuento_completo: { ...rc, automatico: true } }) });
    expect(recontarAna(f)).toBeNull();
    TestBed.resetTestingModule();
    const g = await montar({ yo: 'u-sup', e: estado({ recuento_completo: rc, pausa: { hasta: hace(-30), motivo: 'comida' } }) });
    expect(recontarAna(g)).toBeNull();
    TestBed.resetTestingModule();
    const h = await montar({ yo: 'u-sup' });
    expect(recontarAna(h)).toBeNull();
  });

  it('⛔ [RC] pide confirmar; «No» no manda nada; con doble toque manda UNA orden con la persona y relee', async () => {
    const f = await montar({ yo: 'u-sup', e: estado({ recuento_completo: rc }) });
    recontarAna(f)!.click();
    f.detectChanges();
    expect(texto(f)).toContain('Se recuentan sus 9 renglones, ya no sólo una parte.');
    expect(http.match((r) => r.url.includes('/recuento-completo')).length).toBe(0);
    boton(f, 'No')!.click();
    f.detectChanges();
    expect(boton(f, 'Sí, recontar todo')).toBeUndefined();
    recontarAna(f)!.click();
    f.detectChanges();
    const b = boton(f, 'Sí, recontar todo')!;
    b.click();
    b.click();
    const rs = http.match((r) => r.url.endsWith(`/${ID}/trece/recuento-completo`));
    expect(rs.length).toBe(1);
    expect(rs[0].request.method).toBe('POST');
    expect(rs[0].request.body).toEqual({ user_id: 'c1' });
    rs[0].flush({ ordenado: true, user_id: 'c1', motor: 'al_dia' });
    expect(responder('/trece/estado', estado({ recuento_completo: { ...rc, elegibles: [] } }))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    expect(recontarAna(f)).toBeNull();
  });

  it('[RC] si el servidor la rechaza, vuelve al botón y relee', async () => {
    const f = await montar({ yo: 'u-sup', e: estado({ recuento_completo: rc }) });
    recontarAna(f)!.click();
    f.detectChanges();
    boton(f, 'Sí, recontar todo')!.click();
    http.expectOne((r) => r.url.endsWith('/recuento-completo')).flush({ code: 'YA_SE_RECUENTA_TODO', message: 'A esa persona ya se le recuenta todo.' }, { status: 409, statusText: 'Conflict' });
    expect(responder('/trece/estado', estado({ recuento_completo: rc }))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    expect(recontarAna(f)).toBeTruthy();
    expect(boton(f, 'Sí, recontar todo')).toBeUndefined();
  });

  // ── [ICR.13+13.F] La firma del acta: el capitán del folio o Dirección, una sola vez ─────────────────────────────
  const actaQueCumple = (): Estado13['acta'] => ({
    cumple: true,
    condiciones: ([1, 2, 3, 4, 5] as const).map((numero) => ({ numero, nombre: `Condición ${numero}`, medida: true, cumple: true, detalle: 'bien' })),
    exactitud: { medida: true, inferior: 0.97, verificados: 13, sin_verificar: 0, universo: 13, muestra: { aciertos: 13, revisados: 13 } },
  });
  const sinFirmar = (o: Partial<NonNullable<Estado13['firma']>> = {}): NonNullable<Estado13['firma']> => ({
    firmada: false, firmado_por: null, firmado_en: null, como: null, puede_firmar: true, motivo: null, capitan: 'Carlos',
    puede_firmar_con_salvedades: false, con_salvedades: false, salvedades: null, ...o,
  });
  const firmada: NonNullable<Estado13['firma']> = {
    firmada: true, firmado_por: 'Edgar', firmado_en: '2026-12-08T18:30:00.000Z', como: 'direccion', puede_firmar: false, motivo: null, capitan: 'Carlos',
    puede_firmar_con_salvedades: false, con_salvedades: false, salvedades: null,
  };
  // [ICR.13+13.F.S] Dirección, con el acta que no cumple: puede cerrarla escribiendo por qué.
  const SALV = 'Se cierra sin los recuentos pendientes; lo no recontado se queda como Kepler.';
  const conSalvedades = (): NonNullable<Estado13['firma']> =>
    sinFirmar({ puede_firmar: false, motivo: 'El acta todavía no cumple sus 5 condiciones.', puede_firmar_con_salvedades: true });
  const firmadaConSalvedades: NonNullable<Estado13['firma']> = { ...firmada, con_salvedades: true, salvedades: SALV };
  // El campo recién abierto recibe de ngModel su valor inicial un microtask después del render: se espera antes de teclear.
  const escribir = async (f: { nativeElement: HTMLElement; detectChanges: () => void; whenStable: () => Promise<unknown> }, valor: string): Promise<void> => {
    await f.whenStable();
    const area = f.nativeElement.querySelector('#t13-salv-in') as HTMLTextAreaElement;
    area.value = valor;
    area.dispatchEvent(new Event('input'));
    f.detectChanges();
  };

  it('[F] con el acta que cumple y quien puede firmar: «Firmar el acta» pide confirmar, y con doble toque manda UNA firma y relee', async () => {
    const f = await montar({ e: estado({ acta: actaQueCumple(), firma: sinFirmar() }) });
    expect(texto(f)).toContain('El acta cumple sus 5 condiciones.');
    expect(texto(f)).not.toContain('todavía no está en la Suite');
    boton(f, 'Firmar el acta')!.click();
    f.detectChanges();
    expect(http.match((r) => r.url.endsWith('/acta/firmar')).length).toBe(0); // el primer toque sólo pregunta
    expect(texto(f)).toContain('Al firmar se cierra el conteo: ya no se aceptan capturas ni recuentos. No cambia la existencia.');
    const si = boton(f, 'Firmar ahora')!;
    si.click();
    si.click();
    const rs = http.match((r) => r.url.endsWith(`/counts/${ID}/trece/acta/firmar`));
    expect(rs.length).toBe(1);
    expect(rs[0].request.method).toBe('POST');
    expect(rs[0].request.body).toEqual({});
    rs[0].flush(firmada);
    expect(responder('/trece/estado', estado({ folio: { ...estado().folio, status: 'ready_to_reconcile' }, acta: actaQueCumple(), firma: firmada }))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Acta firmada por Edgar (Dirección)');
    expect(t).toContain('El conteo quedó cerrado.');
    expect(t).toContain('Falta el ajuste en Kepler.');
    expect(t).toContain('acta firmada'); // el estado del folio, en palabras (no «ready_to_reconcile»)
    expect(t).not.toContain('ready_to_reconcile');
    expect(boton(f, 'Firmar el acta')).toBeUndefined();
  });

  // [ICR.13+13.O15] Con el acta firmada sigue cerrar con el ajuste: sólo lo confirmado mueve Kepler.
  const firmado = (cierre: NonNullable<Estado13['cierre']>, status = 'ready_to_reconcile'): Estado13 =>
    estado({ folio: { ...estado().folio, status }, acta: actaQueCumple(), firma: firmada, cierre });
  const CERRADO = { folio: 'INV-2026-00042', status: 'reconciled' as const, ajustan: 482, confirmados: 797, salvedades: 1634, por_clase: {}, neto_sin_iva: 0, sin_costo: 0, terceros_releidos: { con_bodega: 0, tal_cual: 0, ambiguos: 0 } };

  // [O15.3] Al abrir la confirmación, el servidor simula las dos formas (sin escribir) y la persona escoge una.
  const SIM_CONFIRMADO = { ...CERRADO, status: 'ready_to_reconcile' as const, simulado: true, modo: 'solo_confirmado' as const, neto_sin_iva: 27167.4 };
  const SIM_TAL = {
    ...CERRADO, status: 'ready_to_reconcile' as const, simulado: true, modo: 'tal_cual' as const, ajustan: 1612, neto_sin_iva: -240512.3,
    por_clase: { DV: 8, CX: 180 }, mueven_por_clase: { D: { productos: 760, neto_sin_iva: -241482, sin_costo: 66 } },
  };
  /** Abre la confirmación y contesta las dos simulaciones; devuelve las peticiones para revisar su cuerpo. */
  const abrirYSimular = (f: { nativeElement: HTMLElement; detectChanges(): void }, tal: unknown = SIM_TAL, error?: { status: number; body: unknown }) => {
    boton(f, 'Cerrar con ajuste')!.click();
    f.detectChanges();
    const rs = http.match((r) => r.url.endsWith(`/counts/${ID}/trece/cerrar`));
    expect(rs.map((r) => r.request.body)).toEqual([{ modo: 'solo_confirmado', simular: true }, { modo: 'tal_cual', simular: true }]);
    rs[0].flush(SIM_CONFIRMADO);
    if (error) rs[1].flush(error.body, { status: error.status, statusText: 'Conflict' });
    else rs[1].flush(tal);
    f.detectChanges();
  };
  const radio = (f: { nativeElement: HTMLElement; detectChanges(): void }, modo: string) => f.nativeElement.querySelector(`input#t13-modo-${modo}`) as HTMLInputElement;

  it('[O15] con el acta firmada, «Cerrar con ajuste» pide escoger cómo y con doble toque manda UN cierre y relee', async () => {
    const f = await montar({ e: firmado({ cerrado: false, puede_cerrar: true, motivo: null }) });
    expect(texto(f)).not.toContain('Falta el ajuste en Kepler.');
    abrirYSimular(f);
    // Lo que mueve cada forma, en palabras, con su base.
    const t = texto(f);
    expect(t).toContain('Sólo lo confirmado');
    expect(t).toContain('Cambian en Kepler 482 productos: +$27,167 sin IVA.');
    expect(t).toContain('Tal cual salió el inventario');
    expect(t).toContain('Cambian en Kepler 1,612 productos: -$240,512 sin IVA.');
    expect(t).toContain('A cero, 760 productos que nadie encontró.');
    expect(t).toContain('Se quedan como Kepler 8 productos que se vendieron después del corte y 180 productos con diferencia de más de 50 %.');
    expect(t).toContain('El folio no se reabre.');
    // ⛔ Ninguna forma viene escogida: sin escoger no se cierra.
    const si = boton(f, 'Cerrar ahora')!;
    expect(si.disabled).toBe(true);
    radio(f, 'tal_cual').click();
    f.detectChanges();
    expect(si.disabled).toBe(false);
    si.click();
    si.click();
    const rs = http.match((r) => r.url.endsWith(`/counts/${ID}/trece/cerrar`));
    expect(rs.length).toBe(1);
    expect(rs[0].request.method).toBe('POST');
    expect(rs[0].request.body).toEqual({ modo: 'tal_cual' });
    rs[0].flush(CERRADO);
    expect(responder('/trece/estado', firmado({ cerrado: true, puede_cerrar: false, motivo: null }, 'reconciled'))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    expect(texto(f)).toContain('Folio cerrado. Lo que no pasó al ajuste se quedó como Kepler.');
    const liga = f.nativeElement.querySelector('a.t13-v-liga') as HTMLAnchorElement;
    expect(liga.getAttribute('href')).toBe(`/almacen/inventory/sessions/${ID}/ajuste`);
    expect(boton(f, 'Cerrar con ajuste')).toBeUndefined();
  });

  it('[O15] «Todavía no» no cierra; y si el servidor lo rechaza, se dice y se relee', async () => {
    const f = await montar({ e: firmado({ cerrado: false, puede_cerrar: true, motivo: null }) });
    abrirYSimular(f);
    boton(f, 'Todavía no')!.click();
    f.detectChanges();
    expect(http.match((r) => r.url.endsWith('/trece/cerrar')).length).toBe(0);
    abrirYSimular(f);
    // Al volver a abrir, la forma escogida antes no se queda puesta.
    expect(boton(f, 'Cerrar ahora')!.disabled).toBe(true);
    radio(f, 'solo_confirmado').click();
    f.detectChanges();
    boton(f, 'Cerrar ahora')!.click();
    http.expectOne((r) => r.url.endsWith('/trece/cerrar')).flush({ code: 'FOLIO_YA_CERRADO', message: 'El folio INV-2026-00042 ya está cerrado.' }, { status: 409, statusText: 'Conflict' });
    expect(responder('/trece/estado', firmado({ cerrado: true, puede_cerrar: false, motivo: null }, 'reconciled'))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    expect(texto(f)).toContain('Folio cerrado.');
  });

  it('⛔ [O15.3] si no se puede calcular «tal cual», se dice y esa forma no se puede escoger', async () => {
    const f = await montar({ e: firmado({ cerrado: false, puede_cerrar: true, motivo: null }) });
    abrirYSimular(f, undefined, {
      status: 409,
      body: { code: 'CIERRE_VENTA_NO_MEDIDA', message: 'No se sabe qué se vendió después del corte: no han llegado tickets de la tienda posteriores al corte. Puedes cerrar con «Sólo lo confirmado».' },
    });
    expect(texto(f)).toContain('No se sabe qué se vendió después del corte');
    expect(radio(f, 'tal_cual').disabled).toBe(true);
    radio(f, 'tal_cual').click();
    f.detectChanges();
    expect(boton(f, 'Cerrar ahora')!.disabled).toBe(true);
    // Control: la otra forma sí se escoge.
    radio(f, 'solo_confirmado').click();
    f.detectChanges();
    expect(boton(f, 'Cerrar ahora')!.disabled).toBe(false);
  });

  it('[O15] quien no puede cerrar lee quién sí, sin botón; y sin la clave de supervisar no se le ofrece una liga que lo rebotaría', async () => {
    const f = await montar({ e: firmado({ cerrado: false, puede_cerrar: false, motivo: 'El folio lo cierra Dirección o quien concilia inventarios.' }) });
    expect(texto(f)).toContain('El folio lo cierra Dirección o quien concilia inventarios.');
    expect(boton(f, 'Cerrar con ajuste')).toBeUndefined();
    TestBed.resetTestingModule();
    const g = await montar({ e: firmado({ cerrado: true, puede_cerrar: false, motivo: null }, 'reconciled'), permisos: { COMMERCIAL_INVENTORY_SUPERVISAR: false, COMMERCIAL_INVENTORY_FIRMAR_ACTA: true } });
    expect(texto(g)).toContain('El ajuste para Kepler lo genera quien concilia inventarios.');
    expect(g.nativeElement.querySelector('a.t13-v-liga')).toBeNull();
  });

  it('[F] «Todavía no» no firma', async () => {
    const f = await montar({ e: estado({ acta: actaQueCumple(), firma: sinFirmar() }) });
    boton(f, 'Firmar el acta')!.click();
    f.detectChanges();
    boton(f, 'Todavía no')!.click();
    f.detectChanges();
    expect(http.match((r) => r.url.endsWith('/acta/firmar')).length).toBe(0);
    expect(boton(f, 'Firmar el acta')).toBeTruthy();
  });

  it('[F] si el servidor la rechaza, se dice y se relee', async () => {
    const f = await montar({ e: estado({ acta: actaQueCumple(), firma: sinFirmar() }) });
    boton(f, 'Firmar el acta')!.click();
    f.detectChanges();
    boton(f, 'Firmar ahora')!.click();
    http.expectOne((r) => r.url.endsWith('/acta/firmar')).flush({ code: 'MOTOR_NO_AL_DIA', message: 'El sistema no ha terminado de repartir los recuentos; vuelve a intentarlo en un minuto.' }, { status: 409, statusText: 'Conflict' });
    expect(responder('/trece/estado', estado({ acta: actaQueCumple(), firma: sinFirmar() }))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    expect(boton(f, 'Firmar ahora')).toBeUndefined();
    expect(boton(f, 'Firmar el acta')).toBeTruthy();
  });

  it('⛔ [F] quien no puede firmar no ve el botón: ve por qué, en palabras del servidor', async () => {
    const f = await montar({ e: estado({ acta: actaQueCumple(), firma: sinFirmar({ puede_firmar: false, motivo: 'El acta la firma el capitán (Carlos) o Dirección.' }) }) });
    expect(texto(f)).toContain('El acta la firma el capitán (Carlos) o Dirección.');
    expect(boton(f, 'Firmar el acta')).toBeUndefined();
  });

  it('[F] NEGATIVA: con el acta que no cumple no hay botón aunque el servidor lo permitiera, ni se repite el motivo', async () => {
    const f = await montar({ e: estado({ firma: sinFirmar({ puede_firmar: false, motivo: 'El acta todavía no cumple sus 5 condiciones.' }) }) });
    expect(texto(f)).toContain('Falta: Recuentos, búsquedas y terceros conteos resueltos');
    expect(texto(f)).not.toContain('El acta todavía no cumple sus 5 condiciones.');
    expect(boton(f, 'Firmar el acta')).toBeUndefined();
    expect(boton(f, 'Firmar con salvedades')).toBeUndefined(); // el capitán, o quien no tiene la clave de Dirección
  });

  it('⭐ [F.S] Dirección cierra el acta que no cumple: escribe por qué, «Firmar ahora» espera 10 letras, y con doble toque manda UNA firma con su texto', async () => {
    const f = await montar({ e: estado({ firma: conSalvedades() }) });
    expect(texto(f)).toContain('Falta: Recuentos, búsquedas y terceros conteos resueltos'); // lo primero sigue siendo lo que falta
    expect(boton(f, 'Firmar el acta')).toBeUndefined();
    // Una sola acción principal: el tercer conteo va primero y la firma con salvedades después, en secundario.
    const botones = [...f.nativeElement.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim());
    expect(botones.indexOf('Hacer un tercer conteo')).toBeGreaterThanOrEqual(0);
    expect(botones.indexOf('Hacer un tercer conteo')).toBeLessThan(botones.indexOf('Firmar con salvedades'));
    boton(f, 'Firmar con salvedades')!.click();
    f.detectChanges();
    expect(http.match((r) => r.url.endsWith('/acta/firmar')).length).toBe(0); // abrir sólo pregunta
    expect(boton(f, 'Hacer un tercer conteo')).toBeUndefined(); // con el campo abierto, «Firmar ahora» es la única principal
    expect(texto(f)).toContain('Por qué se cierra sin cumplir');
    expect(texto(f)).toContain('Faltan 10 letras.');
    expect(texto(f)).toContain('Se cierra el conteo y lo que falta queda escrito en el acta. No cambia la existencia.');
    expect((f.nativeElement.querySelector('#t13-salv-in') as HTMLElement).getAttribute('aria-describedby')).toBe('t13-salv-ayuda');
    expect(boton(f, 'Firmar ahora')!.disabled).toBe(true); // sin texto
    await escribir(f, '   corto     '); // 5 letras con espacios a las orillas: el servidor las quita, aquí también
    expect(texto(f)).toContain('Faltan 5 letras.');
    expect(boton(f, 'Firmar ahora')!.disabled).toBe(true);
    await escribir(f, `  ${SALV}  `);
    const si = boton(f, 'Firmar ahora')!;
    expect(si.disabled).toBe(false);
    si.click();
    si.click();
    const rs = http.match((r) => r.url.endsWith(`/counts/${ID}/trece/acta/firmar`));
    expect(rs.length).toBe(1);
    expect(rs[0].request.body).toEqual({ salvedades: SALV });
    rs[0].flush(firmadaConSalvedades);
    expect(responder('/trece/estado', estado({ folio: { ...estado().folio, status: 'ready_to_reconcile' }, firma: firmadaConSalvedades }))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Acta firmada con salvedades por Edgar (Dirección)');
    expect(t).toContain(`Salvedades: ${SALV}`);
    expect(t).toContain('Falta el ajuste en Kepler.');
    expect(boton(f, 'Firmar con salvedades')).toBeUndefined();
    // ⛔ Con el conteo cerrado, la pantalla no ofrece lo que el servidor rechaza ni dice que algo «espera».
    expect(t).toContain('Acta cerrada con salvedades');
    expect(t).not.toContain('Falta: Recuentos');
    expect(t).toContain('acta firmada con salvedades'); // el encabezado
    expect(boton(f, 'Hacer un tercer conteo')).toBeUndefined(); // hay un tercer conteo pendiente y quien mira es supervisor
    expect(boton(f, 'Soltar tarea')).toBeUndefined(); // hay una tomada hace 40 minutos
    expect(t).toContain('Quedó sin hacer · 4');
    expect(t).toContain('1 sin hacer · 0 hechas');
    expect(t).not.toContain('Lo que espera');
    expect(t).not.toContain('Tareas que esperan');
    expect(t).not.toContain('Tomadas hace más de');
    expect(t).toContain('Queda registrado que lo viste.');
    expect(t).not.toContain('su tercer conteo lo hará otro supervisor');
  });

  it('⛔ [F.S] si el acta pasa a cumplir con el campo abierto, la firma de siempre no manda las salvedades ni se anuncia con ellas', async () => {
    const f = await montar({ e: estado({ firma: conSalvedades() }) });
    boton(f, 'Firmar con salvedades')!.click();
    f.detectChanges();
    await escribir(f, SALV);
    boton(f, 'Actualizar')!.click();
    expect(responder('/trece/estado', estado({ acta: actaQueCumple(), firma: sinFirmar() }))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    expect(f.nativeElement.querySelector('#t13-salv-in')).toBeNull(); // el campo se cerró: ya no hay a qué firmarle salvedades
    boton(f, 'Firmar el acta')!.click();
    f.detectChanges();
    boton(f, 'Firmar ahora')!.click();
    const rs = http.match((r) => r.url.endsWith('/acta/firmar'));
    expect(rs.length).toBe(1);
    expect(rs[0].request.body).toEqual({});
    rs[0].flush(firmada);
    responder('/trece/estado', estado({ folio: { ...estado().folio, status: 'ready_to_reconcile' }, acta: actaQueCumple(), firma: firmada }));
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    expect(texto(f)).not.toContain('con salvedades');
  });

  it('[F.S] si el servidor la rechaza, lo escrito se queda para volver a intentar', async () => {
    const f = await montar({ e: estado({ firma: conSalvedades() }) });
    boton(f, 'Firmar con salvedades')!.click();
    f.detectChanges();
    await escribir(f, SALV);
    boton(f, 'Firmar ahora')!.click();
    http.expectOne((r) => r.url.endsWith('/acta/firmar')).flush({ code: 'MOTOR_NO_AL_DIA', message: 'El sistema no ha terminado de repartir los recuentos; vuelve a intentarlo en un minuto.' }, { status: 409, statusText: 'Conflict' });
    expect(responder('/trece/estado', estado({ firma: conSalvedades() }))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    expect((f.nativeElement.querySelector('#t13-salv-in') as HTMLTextAreaElement).value).toBe(SALV);
    expect(boton(f, 'Firmar ahora')!.disabled).toBe(false);
  });

  it('[F.S] «Todavía no» no firma', async () => {
    const f = await montar({ e: estado({ firma: conSalvedades() }) });
    boton(f, 'Firmar con salvedades')!.click();
    f.detectChanges();
    await escribir(f, SALV);
    boton(f, 'Todavía no')!.click();
    f.detectChanges();
    expect(http.match((r) => r.url.endsWith('/acta/firmar')).length).toBe(0);
    expect(boton(f, 'Firmar con salvedades')).toBeTruthy();
  });

  it('[F] una API de antes de la firma (sin «firma»): no se ofrece firmar', async () => {
    const f = await montar({ e: estado({ acta: actaQueCumple() }) });
    expect(boton(f, 'Firmar el acta')).toBeUndefined();
    expect(texto(f)).not.toMatch(/servidor|todavía no/);
  });

  it('⛔ [SIM] quien terminó sin anotar productos no aparece como «terminó HH:mm»; quien sí contó, con su hora', async () => {
    const e = estado({ contadores: [{ user_id: 'c1', nombre: 'Ana', termino: hace(60), renglones: 12 }, { user_id: 'c3', nombre: 'Luis', termino: hace(5), renglones: 0 }] });
    const t = texto(await montar({ e }));
    expect(t).toContain('Luis · terminó sin anotar productos');
    expect(t).toMatch(/Ana · terminó \d{2}:\d{2}/);
  });

  it('[SIM] una API vieja sin «renglones»: la hora, como antes (no se afirma que no contó)', async () => {
    const t = texto(await montar({ e: estado({ contadores: [{ user_id: 'c3', nombre: 'Luis', termino: hace(5) }] }) }));
    expect(t).toMatch(/Luis · terminó \d{2}:\d{2}/);
    expect(t).not.toContain('sin anotar productos');
  });

  it('⛔ [F] quien sólo firma (Dirección, sin SUPERVISAR): ve el acta y la firma; no pide el tablero, la reserva ni el teórico', async () => {
    const f = await montar({
      yo: 'u-direccion',
      e: estado({ acta: actaQueCumple(), firma: sinFirmar() }),
      permisos: { COMMERCIAL_INVENTORY_SUPERVISAR: false, COMMERCIAL_INVENTORY_FIRMAR_ACTA: true },
    });
    const t = texto(f);
    expect(boton(f, 'Firmar el acta')).toBeTruthy();
    expect(t).not.toContain('Ver el teórico de un producto');
    expect(t).not.toContain('NO MEDIDO: no se pudo leer el tablero');
    expect(t).not.toContain('Detalle del folio');
    expect(f.nativeElement.querySelector('#t13-anaq')).toBeNull();
    // Montar no pidió ni el tablero ni la reserva (afterEach verifica que no quedó ninguna petición sin contestar).
    expect(http.match((r) => r.url.includes('/rack/board') || r.url.includes('/assignments')).length).toBe(0);
  });

  // ── [ICR.13+13.E14] La excepción a «quien contó algo no lo recuenta»: la autoriza el supervisor, una por una ──────────
  const atorada = (o: Partial<NonNullable<Estado13['atoradas']>[number]> = {}): NonNullable<Estado13['atoradas']>[number] => ({
    tarea_id: 't-ator', tipo: 'dirigido', que: 'Chocolate grande · TE048', candidatos: [{ user_id: 'c1', nombre: 'Ana' }], autorizados: [], ...o,
  });

  it('[E14] lo que nadie puede recontar dice qué es y dónde; con una sola persona que lo contó, se propone y se confirma: UNA petición, y relee', async () => {
    const f = await montar({ yo: 'u-sup', e: estado({ atoradas: [atorada()], excepciones: [], puede_autorizar_excepcion: true }) });
    expect(texto(f)).toContain('Sin quién lo recuente · 1');
    expect(texto(f)).toContain('Recuento dirigido · Chocolate grande · TE048');
    boton(f, 'Autorizar excepción')!.click();
    f.detectChanges();
    expect(texto(f)).toContain('Ana lo contó y podrá recontarlo. Queda en el acta.');
    expect(http.match((r) => r.url.includes('/excepcion')).length).toBe(0);
    const b = boton(f, 'Sí, autorizar')!;
    b.click();
    b.click();
    const rs = http.match((r) => r.url.endsWith(`/${ID}/trece/recuento/t-ator/excepcion`));
    expect(rs.length).toBe(1);
    expect(rs[0].request.method).toBe('POST');
    expect(rs[0].request.body).toEqual({ persona: 'c1' });
    rs[0].flush({ tarea_id: 't-ator', tipo: 'dirigido', que: null, estado: 'pendiente', user_id: 'c1', nombre: 'Ana', por: 'u-sup', por_nombre: 'Sara', motivo: 'Sin más gente disponible', en: hace(0) });
    expect(responder('/trece/estado', estado({ atoradas: [atorada({ candidatos: [], autorizados: [{ user_id: 'c1', nombre: 'Ana' }] })], puede_autorizar_excepcion: true }))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    expect(texto(f)).toContain('autorizado a Ana');
    expect(boton(f, 'Autorizar excepción')).toBeUndefined();
  });

  it('[E14] con dos personas que lo contaron, pregunta quién; «No» no manda nada', async () => {
    const dos = atorada({ candidatos: [{ user_id: 'c1', nombre: 'Ana' }, { user_id: 'c2', nombre: 'Beto' }] });
    const f = await montar({ yo: 'u-sup', e: estado({ atoradas: [dos], puede_autorizar_excepcion: true }) });
    boton(f, 'Autorizar excepción')!.click();
    f.detectChanges();
    expect(texto(f)).toContain('¿Quién lo recuenta?');
    boton(f, 'No')!.click();
    f.detectChanges();
    expect(http.match((r) => r.url.includes('/excepcion')).length).toBe(0);
    boton(f, 'Autorizar excepción')!.click();
    f.detectChanges();
    boton(f, 'Beto')!.click();
    f.detectChanges();
    expect(texto(f)).toContain('Beto lo contó y podrá recontarlo.');
    boton(f, 'Sí, autorizar')!.click();
    expect(http.expectOne((r) => r.url.endsWith('/t-ator/excepcion')).request.body).toEqual({ persona: 'c2' });
  });

  it('⛔ [E14] NEGATIVA: sin el permiso del servidor no hay botón; sin nadie que lo contó lo dice; una API vieja no muestra nada', async () => {
    let f = await montar({ yo: 'u-sup', e: estado({ atoradas: [atorada()], puede_autorizar_excepcion: false }) });
    expect(texto(f)).toContain('Sin quién lo recuente · 1');
    expect(boton(f, 'Autorizar excepción')).toBeUndefined();
    TestBed.resetTestingModule();
    f = await montar({ yo: 'u-sup', e: estado({ atoradas: [atorada({ candidatos: [] })], puede_autorizar_excepcion: true }) });
    expect(texto(f)).toContain('nadie del equipo puede hacerlo');
    expect(boton(f, 'Autorizar excepción')).toBeUndefined();
    TestBed.resetTestingModule();
    f = await montar({ yo: 'u-sup', e: estado() });
    expect(texto(f)).not.toContain('Sin quién lo recuente');
    expect(texto(f)).not.toContain('Excepciones autorizadas');
  });

  it('[E14] si el servidor la rechaza, se dice en palabras, vuelve al botón y relee', async () => {
    const f = await montar({ yo: 'u-sup', e: estado({ atoradas: [atorada()], puede_autorizar_excepcion: true }) });
    boton(f, 'Autorizar excepción')!.click();
    f.detectChanges();
    boton(f, 'Sí, autorizar')!.click();
    http.expectOne((r) => r.url.endsWith('/excepcion')).flush({ code: 'HAY_QUIEN_LA_HAGA', message: 'Todavía hay quien puede hacerlo sin excepción.' }, { status: 409, statusText: 'Conflict' });
    expect(responder('/trece/estado', estado({ atoradas: [atorada()], puede_autorizar_excepcion: true }))).toBe(1);
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    expect(boton(f, 'Autorizar excepción')).toBeTruthy();
    expect(boton(f, 'Sí, autorizar')).toBeUndefined();
  });

  it('[E14] las excepciones autorizadas se leen con el acta: quién recuenta qué, quién lo autorizó, por qué y a qué hora', async () => {
    const f = await montar({
      yo: 'u-sup',
      e: estado({
        excepciones: [{ tarea_id: 't-ator', tipo: 'muestra', que: 'Chocolate grande · TE048', estado: 'hecha', user_id: 'c1', nombre: 'Ana', por: 'u-sup', por_nombre: 'Sara', motivo: 'Sin más gente disponible', en: '2026-12-08T18:30:00.000Z' }],
      }),
    });
    const t = texto(f);
    expect(t).toContain('Excepciones autorizadas · 1');
    expect(t).toContain('Ana recuenta lo que contó (Muestra · Chocolate grande · TE048). Autorizó Sara: Sin más gente disponible · 12:30');
    // Va dentro de la sección del acta.
    expect(f.nativeElement.querySelector('.t13-acta')?.textContent).toContain('Excepciones autorizadas');
  });
});
