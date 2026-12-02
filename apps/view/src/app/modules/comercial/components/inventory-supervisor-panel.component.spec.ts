import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/services/auth.service';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { InventorySupervisorPanelComponent } from './inventory-supervisor-panel.component';
import type { CompuertaDelFolio, CondicionDeCompuerta } from './inventory-gate.api';

/**
 * `[ICR.Z1.6]` La pantalla del supervisor, montada con el HTTP falso: el veredicto y las cinco
 * condiciones, «Firmar acta» sólo en verde y al día, ciega (ni teórico ni contado), la zona del
 * supervisor filtra sus listas, y «Atiende ahora» con una acción por aviso.
 */
const ID = '11111111-1111-1111-1111-111111111111';

function cond(numero: 1 | 2 | 3 | 4 | 5, clave: CondicionDeCompuerta['clave'], estado: CondicionDeCompuerta['estado'], items: CondicionDeCompuerta['faltan']['items'] = []): CondicionDeCompuerta {
  return {
    numero, clave, nombre: `Condición ${numero}`, estado, cumplida: estado === 'cumplida',
    estado_texto: estado === 'cumplida' ? 'Hecho' : estado === 'falta' ? 'Falta' : 'Sin medir',
    cifra: { hechas: 0, de: items.length, texto: `0 de ${items.length}` }, universo: 'universo', faltan: { total: items.length, mostrados: items.length, items },
    texto: 'texto', trabajo: null, no_medido: estado === 'no_medida' ? ['motivo'] : [],
  };
}

function compuerta(extra: Partial<CompuertaDelFolio> = {}): CompuertaDelFolio {
  return {
    folio: { id: ID, folio: 'INV-2026-00020', tipo: 'full', status: 'counting' },
    leida_en: new Date().toISOString(),
    puede_aplicar_cero: false,
    veredicto: { cumplidas: 3, de: 5, titular: '3 de 5', texto: 'Todavía no puedes aplicar el cero.' },
    frescura: { estado: 'fresca', edad_seg: 1, texto: 'Actualizado hace 1 s.' },
    bloqueos: [],
    condiciones: [
      cond(1, 'ubicaciones_cerradas', 'cumplida'),
      cond(2, 'pasan_a_cero_recontados', 'falta', [
        { clave: 'p-t', rotulo: 'Mazapán de tienda', detalle: 'd', estado: 'sin_recuento', lista: 'pasan_a_cero', item_id: 'i1', donde_buscar: [{ ubicacion_id: 'r1', codigo: 'TA01' }], no_debe_recontar: ['Ana'], zonas: ['T'] },
        { clave: 'p-b', rotulo: 'Paleta de bodega', detalle: 'd', estado: 'sin_recuento', lista: 'pasan_a_cero', item_id: 'i2', donde_buscar: [{ ubicacion_id: 'r3', codigo: 'BA01' }], no_debe_recontar: [], zonas: ['B'] },
        { clave: 'p-n', rotulo: 'Chicle negativo', detalle: 'd', estado: 'sin_recuento', lista: 'negativo_sin_contar', item_id: 'i3', donde_buscar: [], no_debe_recontar: [], zonas: [] },
      ]),
      cond(3, 'sobrantes_revisados', 'cumplida'),
      cond(4, 'fuera_de_recorrido', 'cumplida'),
      cond(5, 'muestra_por_zona', 'no_medida'),
    ],
    no_medido: [],
    recuentos: [],
    fuera_de_recorrido: [],
    muestras: [],
    acta: { firmada: false, firmas: [] },
    alcance: { rol: 'supervisor', zonas: ['T'], aviso: null },
    mapa: [
      { id: 'r1', codigo: 'TA01', zona: 'T' },
      { id: 'r2', codigo: 'TA02', zona: 'T' },
      { id: 'r3', codigo: 'BA01', zona: 'B' },
    ],
    ...extra,
  };
}

const tablero = {
  folio: 'INV-2026-00020', status: 'counting', current_pass: 1, blind_double_count: true, sin_orden_de_recorrido: false,
  racks: [
    { aisle_id: 'r1', code: 'TA01', name: null, pass: 1, status: 'taken', walk_sequence: 1, holder: { user_id: 'u1', name: 'Laura' }, taken_at: null, minutos_tomado: 30, finished_at: null, released_at: null, release_reason: null, personas: 1, productos_capturados: 4, ultima_captura: null, minutos_sin_capturar: 22, closed_empty: null },
    { aisle_id: 'r2', code: 'TA02', name: null, pass: 1, status: 'done', walk_sequence: 2, holder: null, taken_at: null, minutos_tomado: null, finished_at: null, released_at: null, release_reason: null, personas: 1, productos_capturados: 0, ultima_captura: null, minutos_sin_capturar: null, closed_empty: true },
  ],
  resumen: { libres: 0, tomados: 1, terminados: 1, vacios: 1 },
};

type SinEq = { id: string; sku: string; product_name: string; count_1_unit: string; sin_equivalencia_pendiente: boolean };
interface Opciones { tablero?: unknown; errorCola?: boolean; errorSinEq?: boolean; motivos?: { code: string; label: string }[] }
const FALLA = { status: 500, statusText: 'Server Error' };

describe('[ICR.Z1.6] InventorySupervisorPanelComponent', () => {
  let http: HttpTestingController;

  const responder = (pedazo: string, cuerpo: unknown, falla = false): void => {
    for (const r of http.match((req) => req.url.includes(pedazo)) as TestRequest[]) {
      if (falla) r.flush({ message: 'x' }, FALLA);
      else r.flush(cuerpo);
    }
  };

  const montar = async (c: CompuertaDelFolio, sinEq: SinEq[] = [], o: Opciones = {}) => {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    await TestBed.configureTestingModule({
      imports: [InventorySupervisorPanelComponent],
      // [ICR.UI.J] La firma se dice a nombre de la sesión abierta.
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: { user: signal({ sub: 'u9', username: 'eli' }) } }],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(InventorySupervisorPanelComponent);
    f.componentRef.setInput('countId', ID);
    f.detectChanges();
    responder(`/counts/${ID}/gate`, c);
    responder('/rack/board', o.tablero ?? tablero, o.errorCola);
    responder('/items', sinEq, o.errorSinEq);
    responder('/variance-reasons', o.motivos ?? [{ code: 'error_conteo', label: 'Error de conteo' }]);
    responder('/assignments', [{ user_id: 'u9', assignment_role: 'counter', username: 'eli', nombre: 'Eli' }]);
    f.detectChanges();
    return f;
  };
  afterEach(() => {
    vi.useRealTimers();
    http?.verify({ ignoreCancelled: true });
  });

  const texto = (f: { nativeElement: HTMLElement }): string => f.nativeElement.textContent ?? '';
  const botonFirmar = (f: { nativeElement: HTMLElement }): HTMLButtonElement | undefined =>
    [...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Firmar el acta del primer conteo'));

  it('⭐ el veredicto, la zona del supervisor, el avance en UBICACIONES y las cinco condiciones', async () => {
    const f = await montar(compuerta());
    const t = texto(f);
    expect(t).toContain('3 de 5');
    expect(t).toContain('Tu zona: Tienda');
    // Su zona tiene 2 anaqueles; uno cerrado (vacío confirmado).
    expect(t).toContain('Primer conteo: 1 de 2 anaqueles cerrados (1 vacío)');
    expect(t).toContain('Segundo conteo: 0 de 2 anaqueles cerrados');
    // [ICR.UI.J] Ancla: en qué conteo va y la edad del dato, siempre.
    expect(t).toContain('Primer conteo en curso');
    expect(t).toMatch(/Dato de hace \d+ s/);
    // La UNA línea de qué hacer ahora.
    expect(f.nativeElement.querySelector('.sp-ahora')?.textContent).toContain('1 cosa te espera');
    expect(f.nativeElement.querySelectorAll('.sp-cond')).toHaveLength(5);
    // La bodega no es de su zona: ni en el mapa.
    expect(t).not.toContain('BA01');
    // Estados con texto, nunca sólo color.
    expect(t).toContain('Vacío confirmado');
    // [ICR.UI.J] No «Detenido»: se sabe que no LLEGAN capturas, no que la persona pare.
    expect(t).toContain('Sin capturas recibidas');
    expect(t).not.toContain('Detenido');
    // [ICR.UI.J] Sin «Al día · hh:mm:ss» (repetía la píldora) y sin barra apilada (1.01:1 en oscuro).
    expect(t).not.toContain('Al día');
    expect(f.nativeElement.querySelector('.sp-barra-estados')).toBeNull();
    // Cada anaquel: texto + ícono.
    expect(f.nativeElement.querySelectorAll('.sp-rack .pi').length).toBe(2);
  });

  it('⛔ NEGATIVA: con la compuerta roja, «Firmar acta» está apagado', async () => {
    const f = await montar(compuerta());
    expect(botonFirmar(f)?.disabled).toBe(true);
  });

  it('CONTROL: verde y al día → se puede firmar; verde pero con la lectura vieja → apagado', async () => {
    const f = await montar(compuerta({ puede_aplicar_cero: true }));
    expect(botonFirmar(f)?.disabled).toBe(false);
    TestBed.resetTestingModule();
    const g = await montar(compuerta({ puede_aplicar_cero: true, frescura: { estado: 'vieja', edad_seg: 300, texto: 'Sin actualizar desde hace 5 min.' } }));
    expect(botonFirmar(g)?.disabled).toBe(true);
    expect(texto(g)).toContain('Sin actualizar desde hace 5 min.');
  });

  it('⭐ la lista de pasan a cero: sólo su zona (y lo que no tiene zona), con dónde buscar, quién NO recuenta y el negativo con su rótulo', async () => {
    const f = await montar(compuerta());
    const c2 = f.nativeElement.querySelectorAll('.sp-cond')[1] as HTMLButtonElement;
    c2.click();
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Mazapán de tienda');
    expect(t).toContain('Buscar en el anaquel: TA01');
    expect(t).toContain('No lo recuenta: Ana');
    expect(t).toContain('Kepler lo tiene y nadie lo contó');
    expect(t).toContain('Negativo en Kepler y nadie lo contó');
    expect(t).not.toContain('Paleta de bodega');
  });

  it('«Atiende ahora»: sin capturas > 15 min y las cajas sin piezas por caja, una acción cada uno', async () => {
    const f = await montar(compuerta(), [{ id: 'x1', sku: 'S1', product_name: 'Galleta', count_1_unit: 'CJA', sin_equivalencia_pendiente: true }]);
    const avisos = [...f.nativeElement.querySelectorAll('.sp-aviso-fila')].map((li) => (li.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(avisos).toHaveLength(2);
    expect(avisos[0]).toContain('TA01');
    // [ICR.UI.J] Lo que se sabe, con la duda honesta; el primer paso es ir con la persona, no liberar.
    expect(avisos[0]).toContain('Sin capturas recibidas hace 22 min (puede estar sin señal)');
    expect(avisos[0]).toContain('Ir con Laura');
    expect(avisos[0]).not.toContain('Liberar');
    expect(avisos[1]).toContain('1 producto en caja sin piezas por caja');
    expect(avisos[1]).toContain('Fijar');
  });

  it('⛔ [ICR.UI.J] la cola no se pudo leer: lo dice, ofrece reintentar y pinta «—» (nunca ceros ni «nada pendiente»)', async () => {
    const f = await montar(compuerta(), [], { errorCola: true });
    const t = texto(f);
    expect(t).toContain('No se pudo leer la cola de anaqueles.');
    expect(t).not.toContain('Nada pendiente');
    expect(t).not.toContain('Nadie tiene un anaquel tomado');
    expect(t).not.toMatch(/\b0 de \d/);
    // El mapa no inventa «Sin empezar» para anaqueles cuyo estado no se leyó.
    expect(t).not.toContain('Sin empezar');
    expect(f.nativeElement.querySelectorAll('.sp-rack')).toHaveLength(0);
    // Reintentar vuelve a pedir la cola.
    const reintentar = [...f.nativeElement.querySelectorAll('.sp-falla button')][0] as HTMLButtonElement;
    expect(reintentar.textContent).toContain('Reintentar');
    reintentar.click();
    expect(http.match((r) => r.url.includes('/rack/board')).length).toBe(1);
    responder(`/counts/${ID}/gate`, compuerta());
    responder('/items', []);
  });

  it('CONTROL: con la cola leída y nada que atender, SÍ dice «Nada pendiente»', async () => {
    const tranquilo = { ...tablero, racks: [tablero.racks[1]] };
    const f = await montar(compuerta(), [], { tablero: tranquilo });
    expect(texto(f)).toContain('Nada pendiente en tu zona.');
  });

  it('⛔ [ICR.UI.J] las cajas sin piezas por caja no se pudieron leer: «—», no «Nada pendiente»', async () => {
    const tranquilo = { ...tablero, racks: [tablero.racks[1]] };
    const f = await montar(compuerta(), [], { tablero: tranquilo, errorSinEq: true });
    const t = texto(f);
    expect(t).toContain('No se pudo leer qué productos se contaron en caja sin piezas por caja.');
    expect(t).not.toContain('Nada pendiente');
  });

  it('[ICR.UI.J] dato viejo: «Dato de hace N min» en rojo con «Actualizar»; al día, la edad sin botón', async () => {
    const viejo = new Date(Date.now() - 5 * 60_000).toISOString();
    const f = await montar(compuerta({ leida_en: viejo }));
    const linea = f.nativeElement.querySelector('.sp-edad') as HTMLElement;
    expect(linea.classList).toContain('sp-edad--vieja');
    expect(linea.textContent).toContain('Dato de hace 5 min');
    expect(linea.textContent).toContain('Actualizar');
    TestBed.resetTestingModule();
    const g = await montar(compuerta());
    const al = g.nativeElement.querySelector('.sp-edad') as HTMLElement;
    expect(al.classList).not.toContain('sp-edad--vieja');
    expect(al.textContent).toMatch(/Dato de hace \d+ s/);
    expect(al.textContent).not.toContain('Actualizar');
  });

  it('⭐ [ICR.UI.J] «Atiende ahora» enseña máximo 5; el resto a un toque', async () => {
    const muchos = { ...tablero, racks: Array.from({ length: 7 }, (_, i) => ({ ...tablero.racks[0], aisle_id: `x${i}`, code: `TX0${i}`, holder: { user_id: `u${i}`, name: `P${i}` } })) };
    const mapa = muchos.racks.map((r) => ({ id: r.aisle_id, codigo: r.code, zona: 'T' }));
    const f = await montar(compuerta({ mapa }), [], { tablero: muchos });
    expect(f.nativeElement.querySelectorAll('.sp-aviso-fila')).toHaveLength(5);
    const mas = [...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Ver 2 avisos más')) as HTMLButtonElement;
    mas.click();
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('.sp-aviso-fila')).toHaveLength(7);
  });

  it('[ICR.UI.J] se acabó el conteo: la compuerta sube antes que el mapa y la línea pide el recuento', async () => {
    const cerrado = { ...tablero, racks: [{ ...tablero.racks[1], aisle_id: 'r1', code: 'TA01', closed_empty: false }, tablero.racks[1]] };
    const f = await montar(compuerta(), [], { tablero: cerrado });
    const html = f.nativeElement.innerHTML as string;
    expect(html.indexOf('sp-compuerta--principal')).toBeGreaterThan(-1);
    expect(html.indexOf('Antes de firmar el acta')).toBeLessThan(html.indexOf('Anaqueles de'));
    expect(f.nativeElement.querySelector('.sp-ahora')?.textContent).toContain('cosa');
  });

  it('[ICR.UI.J] el resultado va JUNTO al botón y se va a los 5 s', async () => {
    const f = await montar(compuerta({ puede_aplicar_cero: true }));
    vi.useFakeTimers();
    botonFirmar(f)!.click();
    responder('/gate/sign', { ok: true });
    responder(`/counts/${ID}/gate`, compuerta({ puede_aplicar_cero: true }));
    responder('/rack/board', tablero);
    responder('/items', []);
    f.detectChanges();
    const junto = f.nativeElement.querySelector('.sp-firma .sp-msg') as HTMLElement;
    expect(junto.textContent).toMatch(/^Firmaste el acta del primer conteo como Eli, \d{2}:\d{2}\.$/);
    vi.advanceTimersByTime(5_000);
    f.detectChanges();
    expect(f.nativeElement.querySelector('.sp-firma .sp-msg')).toBeNull();
  });

  it('[ICR.UI.J] la firma dice a nombre de quién va, antes de firmar', async () => {
    const f = await montar(compuerta());
    expect(texto(f)).toContain('Firma: Eli');
  });

  it('⭐ [ICR.UI.J] recuento en UN toque: se elige una vez quién busca; el que lo contó no puede', async () => {
    const f = await montar(compuerta());
    (f.nativeElement.querySelectorAll('.sp-cond')[1] as HTMLButtonElement).click();
    f.detectChanges();
    expect(texto(f)).toContain('Quién va a buscar');
    // Ana se recuerda como recontadora, pero ella contó el mazapán.
    f.componentInstance.ultimoRecontador.set({ user_id: 'u1', nombre: 'Ana' });
    f.detectChanges();
    expect(texto(f)).toContain('Ana lo contó: que lo busque otra persona.');
    const filas = [...f.nativeElement.querySelectorAll('.sp-item')] as HTMLElement[];
    const siEsta = (li: HTMLElement) => [...li.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Sí está')) as HTMLButtonElement;
    const mazapan = filas.find((li) => (li.textContent ?? '').includes('Mazapán'))!;
    const chicle = filas.find((li) => (li.textContent ?? '').includes('Chicle'))!;
    expect(siEsta(mazapan).disabled).toBe(true);
    expect(siEsta(chicle).disabled).toBe(false);
    // Un toque en el chicle: va con Ana como recontadora.
    siEsta(chicle).click();
    const req = http.expectOne((r) => r.url.includes('/gate/recounts'));
    expect(req.request.body.recontado_por).toBe('u1');
    expect(req.request.body.resultado).toBe('encontrado');
    req.flush({ ok: true });
    responder(`/counts/${ID}/gate`, compuerta());
    responder('/rack/board', tablero);
    responder('/items', []);
  });

  it('[ICR.UI.J] «Cuántas piezas trae la caja»: el motivo llega ya elegido', async () => {
    const f = await montar(compuerta(), [], { motivos: [{ code: 'error_conteo', label: 'Error de conteo' }, { code: 'unidad_costo', label: 'Error de unidad o costo' }] });
    expect(f.componentInstance.motivoFijar()).toBe('unidad_costo');
  });

  it('CONTROL: sin ese motivo en el catálogo no se inventa uno', async () => {
    const f = await montar(compuerta());
    expect(f.componentInstance.motivoFijar()).toBeNull();
  });

  it('[ICR.UI.J] el capitán con las zonas sin activar lo lee en palabras del piso', async () => {
    const f = await montar(compuerta({ alcance: { rol: 'capitan', zonas: null, aviso: null } }));
    responder('/supervisor-zones', { medido: false, zonas_del_mapa: [], supervisores: [] });
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Las zonas aún no están activas: cada supervisor ve toda la tienda.');
    expect(t).not.toMatch(/migraci/i);
  });

  it('⛔ ciega: en la pantalla no aparece ninguna cantidad teórica ni contada', async () => {
    const f = await montar(compuerta());
    const t = texto(f);
    expect(t).not.toMatch(/teórico|esperad|existencia en Kepler|\$/i);
  });

  it('el capitán ve todas las zonas y reparte la de cada supervisor', async () => {
    const f = await montar(compuerta({ alcance: { rol: 'capitan', zonas: null, aviso: null } }));
    for (const r of http.match((req) => req.url.includes('/supervisor-zones'))) {
      r.flush({ medido: true, zonas_del_mapa: ['B', 'T'], supervisores: [{ user_id: 's1', nombre: 'Rocío', zonas: ['T'] }] });
    }
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Capitán · todas las zonas');
    expect(t).toContain('Repartir zonas a los supervisores');
    expect(t).toContain('Rocío');
    // Ve también la bodega.
    expect(t).toContain('BA01');
  });
});
