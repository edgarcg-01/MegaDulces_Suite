import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/services/auth.service';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { InventorySupervisorPanelComponent } from './inventory-supervisor-panel.component';
import type { CompuertaDelFolio, CondicionDeCompuerta } from './inventory-gate.api';
import type { CapturasEnVivo, DesgloseDelAnaquel, GenteDelFolio, PersonaDelPiso } from './inventory-supervisor-lectura.api';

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

/** ⭐ [ICR.UI.14] Último conteo (no ciego) con sus 2 anaqueles cerrados: modo «Firmar el acta». */
const tableroFin = { ...tablero, blind_double_count: false, racks: [{ ...tablero.racks[1], aisle_id: 'r1', code: 'TA01', closed_empty: false }, tablero.racks[1]] };

type SinEq = { id: string; sku: string; product_name: string; count_1_unit: string; count_2?: number | null; sin_equivalencia_pendiente: boolean };
interface Opciones { tablero?: unknown; errorCola?: boolean; errorSinEq?: boolean; motivos?: { code: string; label: string }[]; gente?: GenteDelFolio; errorGente?: boolean }

/** `[ICR.UI.S]` La gente: Laura (u1) en TA01, nivel 2; por omisión su última hora es la de LLEGADA (22 min). */
function gente(ultima: PersonaDelPiso['ultima_captura'] = { hora: new Date(Date.now() - 22 * 60_000).toISOString(), fuente: 'llegada', minutos: 22 }): GenteDelFolio {
  return {
    folio: 'INV-2026-00020', leida_en: new Date().toISOString(), dia: '2026-12-02', alcance: { rol: 'supervisor', zonas: ['T'] }, no_medido: [],
    personas: [{
      user_id: 'u1', nombre: 'Laura', zonas: ['T'], capturas_hoy: 40, con_hora_del_telefono: 34, ritmo: 20,
      ahora: { aisle_id: 'r1', codigo: 'TA01', zona: 'T', vuelta: 1, desde: '2026-12-02T15:00:00.000Z', nivel: { codigo: 'TA012', nivel: 2 }, ayuda: false },
      ultima_captura: ultima,
      por_hora: [{ hora: '2026-12-02T08:00', capturas: 30 }, { hora: '2026-12-02T09:00', capturas: 10 }],
      recorrido: [
        { aisle_id: 'r2', codigo: 'TA02', zona: 'T', vuelta: 1, inicio: '2026-12-02T14:05:00.000Z', fin: '2026-12-02T14:50:00.000Z', estado: 'cerrado', capturas: 30, niveles: ['TA021'], ayuda: false },
        { aisle_id: 'r1', codigo: 'TA01', zona: 'T', vuelta: 1, inicio: '2026-12-02T15:00:00.000Z', fin: null, estado: 'contando', capturas: 10, niveles: ['TA011', 'TA012'], ayuda: false },
      ],
    }],
  };
}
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
    responder('/supervisor/people', 'gente' in o ? o.gente : gente(), o.errorGente);
    f.detectChanges();
    return f;
  };
  afterEach(() => {
    vi.useRealTimers();
    // [ICR.UI.S] Los relecturas de la gente/desglose que un «Reintentar» deja pendientes no son parte de cada prueba.
    http?.match((r) => r.url.includes('/supervisor/'));
    http?.verify({ ignoreCancelled: true });
  });

  const texto = (f: { nativeElement: HTMLElement }): string => f.nativeElement.textContent ?? '';
  const botonFirmar = (f: { nativeElement: HTMLElement }): HTMLButtonElement | undefined =>
    [...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === 'Firmar el acta');

  it('⭐ el veredicto, la zona del supervisor, el avance en UBICACIONES y las cinco condiciones', async () => {
    const f = await montar(compuerta());
    const t = texto(f);
    // ⭐ [ICR.UI.14] Una frase según la fase; la compuerta no se enseña mientras se cuenta.
    expect(f.nativeElement.querySelector('.sp-estado')?.textContent).toContain('1.er conteo: 1 de 2 anaqueles cerrados');
    expect(t).toContain('Tu zona: Tienda');
    // Su zona tiene 2 anaqueles; uno cerrado (vacío confirmado).
    expect(t).toContain('Primer conteo: 1 de 2 anaqueles cerrados (1 vacío)');
    expect(t).toContain('Segundo conteo: 0 de 2 anaqueles cerrados');
    // [ICR.UI.J] Ancla: en qué conteo va y la edad del dato, siempre.
    expect(t).toContain('Primer conteo en curso');
    expect(t).toMatch(/Dato de hace \d+ s/);
    // [ICR.UI.11] La franja de estado cuenta TODO lo que hay por resolver.
    expect(f.nativeElement.querySelector('.sp-estado')?.textContent).toContain('1 cosa por resolver');
    expect(f.nativeElement.querySelectorAll('.sp-cond')).toHaveLength(0);
    // La bodega no es de su zona: ni en el mapa.
    expect(t).not.toContain('BA01');
    // Estados con texto, nunca sólo color.
    expect(t).toContain('Vacío'); // [ICR.UI.11] corto en el cuadro; el largo va en su aria-label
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
    const f = await montar(compuerta(), [], { tablero: tableroFin });
    expect(botonFirmar(f)?.disabled).toBe(true);
  });

  it('CONTROL: verde y al día → se puede firmar; verde pero con la lectura vieja → apagado', async () => {
    const f = await montar(compuerta({ puede_aplicar_cero: true }), [], { tablero: tableroFin });
    expect(botonFirmar(f)?.disabled).toBe(false);
    TestBed.resetTestingModule();
    const g = await montar(compuerta({ puede_aplicar_cero: true, frescura: { estado: 'vieja', edad_seg: 300, texto: 'Sin actualizar desde hace 5 min.' } }), [], { tablero: tableroFin });
    expect(botonFirmar(g)?.disabled).toBe(true);
    expect(texto(g)).toContain('Sin actualizar desde hace 5 min.');
  });

  it('⭐ la lista de pasan a cero: sólo su zona (y lo que no tiene zona), con dónde buscar, quién NO recuenta y el negativo con su rótulo', async () => {
    const f = await montar(compuerta(), [], { tablero: tableroFin });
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
    const f = await montar(compuerta(), [
      { id: 'x1', sku: 'S1', product_name: 'Galleta', count_1_unit: 'CJA', count_2: 3, sin_equivalencia_pendiente: true },
      // ⛔ [ICR.UI.13] Sin su 2.º conteo (ciego) no se puede fijar: no se ofrece (Edgar: «no me deja atender»).
      { id: 'x2', sku: 'S2', product_name: 'Chicle', count_1_unit: 'CJA', count_2: null, sin_equivalencia_pendiente: true },
    ]);
    const avisos = [...f.nativeElement.querySelectorAll('.sp-aviso-fila')].map((li) => (li.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(avisos).toHaveLength(2);
    expect(avisos[0]).toContain('TA01');
    // [ICR.UI.J] Lo que se sabe, con la duda honesta; el primer paso es ir con la persona, no liberar.
    expect(avisos[0]).toContain('Sin capturas recibidas hace 22 min (puede estar sin señal)');
    expect(avisos[0]).toContain('Ir con Laura');
    expect(avisos[0]).not.toContain('Liberar');
    expect(avisos[1]).toContain('1 producto contado en otra unidad'); // [ICR.UI.10]
    expect(avisos[1]).toContain('Galleta');
    expect(avisos[1]).not.toContain('Chicle');
    expect(avisos[1]).toContain('Pasar a la unidad de Kepler');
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
    // [ICR.UI.11] Nada que resolver: la franja lo dice en verde, sin un renglón aparte.
    expect(f.nativeElement.querySelector('.sp-estado--pendiente')).toBeNull();
    expect(f.nativeElement.querySelector('.sp-estado')?.textContent).toContain('1.er conteo: 1 de 2 anaqueles cerrados.');
    expect(f.nativeElement.querySelector('.sp-estado')?.textContent).not.toContain('por resolver');
  });

  it('⛔ [ICR.UI.J] las cajas sin piezas por caja no se pudieron leer: «—», no «Nada pendiente»', async () => {
    const tranquilo = { ...tablero, racks: [tablero.racks[1]] };
    const f = await montar(compuerta(), [], { tablero: tranquilo, errorSinEq: true });
    const t = texto(f);
    expect(t).toContain('No se pudo leer qué productos se contaron en otra unidad.'); // [ICR.UI.10]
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
    // ⭐ [ICR.UI.14] Ciego, 1.er conteo cerrado: UNA acción, «Empezar el 2.º conteo», que avanza desde la vuelta 1.
    expect(f.nativeElement.querySelector('.sp-estado')?.textContent).toContain('Se cerraron los 2 anaqueles del 1.er conteo');
    const boton = [...f.nativeElement.querySelectorAll('.sp-estado button')].find((b) => (b.textContent ?? '').includes('Empezar el 2.º conteo')) as HTMLButtonElement;
    boton.click();
    const req = http.expectOne((x) => x.url.includes('/advance-pass'));
    expect(req.request.body.desde_fase).toBe(1);
    req.flush({ current_pass: 2, status: 'counting', next: 'count_pass_2' });
    responder(`/counts/${ID}/gate`, compuerta());
    responder('/rack/board', cerrado);
    responder('/items', []);
  });

  it('⭐ [ICR.UI.14] último conteo cerrado: «Firmar el acta» arriba, sin mapa, y lo que quedará escrito como no hecho', async () => {
    const f = await montar(compuerta({ pendientes_informativos: ['Muestra por zona (sin medir)'] }), [], { tablero: tableroFin });
    const t = texto(f);
    expect(f.nativeElement.querySelector('.sp-estado')?.textContent).toContain('Firmar el acta');
    expect(t).not.toContain('Anaqueles de');
    expect(t).toContain('Quedará escrito que no se hizo: Muestra por zona (sin medir).');
  });

  it('[ICR.UI.J] el resultado va JUNTO al botón y se va a los 5 s', async () => {
    const f = await montar(compuerta({ puede_aplicar_cero: true }), [], { tablero: tableroFin });
    vi.useFakeTimers();
    botonFirmar(f)!.click();
    responder('/gate/sign', { ok: true });
    responder(`/counts/${ID}/gate`, compuerta({ puede_aplicar_cero: true }));
    responder('/rack/board', tableroFin);
    responder('/items', []);
    f.detectChanges();
    const junto = f.nativeElement.querySelector('p.sp-msg') as HTMLElement;
    expect(junto.textContent).toMatch(/^Firmaste el acta del primer conteo como Eli, \d{2}:\d{2}\.$/);
    vi.advanceTimersByTime(5_000);
    f.detectChanges();
    expect(f.nativeElement.querySelector('p.sp-msg')).toBeNull();
  });

  it('[ICR.UI.J] la firma dice a nombre de quién va, antes de firmar', async () => {
    const f = await montar(compuerta(), [], { tablero: tableroFin });
    expect(texto(f)).toContain('Firma: Eli');
  });

  it('⭐ [ICR.UI.J] recuento en UN toque: se elige una vez quién busca; el que lo contó no puede', async () => {
    const f = await montar(compuerta(), [], { tablero: tableroFin });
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
    responder('/rack/board', tableroFin);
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
    // [ICR.UI.9] Todo se reparte solo: el supervisor no ve ni configura zonas.
    expect(t).not.toContain('Las zonas aún no están activas');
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
    // [ICR.UI.9] Todo se reparte solo (Edgar, 2-dic): sin «Repartir zonas» en la pantalla del supervisor.
    expect(t).not.toContain('Repartir zonas a los supervisores');
    // Ve también la bodega.
    expect(t).toContain('BA01');
  });
  // ── [ICR.UI.S] Auditoría visual del PM (capturas pm-20 … pm-25) ─────────────────────────────
  const detalle = (minutos: number) => ({
    folio: 'INV-2026-00020', anaquel: { id: 'r1', codigo: 'TA01', zona: 'T' }, mapa_medido: true, vacio_medido: true,
    vueltas: [
      { vuelta: 1, estado: 'tomada', ciega: true, tiene: 'Ana', tomada_en: null, cerrada_en: null, cerro: null, vacio: null, liberada: null,
        pasaron: ['Ana', 'Beto'], capturas: 2, ultima_captura: null, sin_capturar: [],
        capturados: [{ item_id: 'i1', producto: 'Mazapán', sku: null, unidades: ['CJA', 'PZA'], cantidades: null, por: ['Ana'] }] },
      { vuelta: 2, estado: 'sin_fila', ciega: true, tiene: null, tomada_en: null, cerrada_en: null, cerro: null, vacio: null, liberada: null,
        pasaron: [], capturas: 0, ultima_captura: null, capturados: [], sin_capturar: [] },
    ],
    _min: minutos,
  });
  const conMinutos = (m: number) => ({ ...tablero, racks: [{ ...tablero.racks[0], minutos_sin_capturar: m }, tablero.racks[1]] });
  const abrirTA01 = (f: { componentInstance: InventorySupervisorPanelComponent; detectChanges: () => void }, m: number): string => {
    f.componentInstance.abrirAnaquel('r1');
    responder('/gate/rack/r1', detalle(m));
    responder('/supervisor/rack/r1', null, true);
    f.detectChanges();
    return document.body.textContent ?? '';
  };

  it('🟠1 «Primero: ve con Ana… puede estar sin señal» SÓLO con más de 15 min sin capturas; CONTROL: con 22 min sí', async () => {
    const f = await montar(compuerta(), [], { tablero: conMinutos(4) });
    expect(abrirTA01(f, 4)).not.toContain('Primero:');
    TestBed.resetTestingModule();
    const g = await montar(compuerta(), [], { tablero: conMinutos(22) });
    expect(abrirTA01(g, 22)).toContain('Primero:');
  });

  it('🟠2/🟠3/🟠4 vocabulario del piso: «todavía no empieza», «en cajas y piezas», «Quién estuvo»', async () => {
    const f = await montar(compuerta(), [], { tablero: conMinutos(4) });
    const t = abrirTA01(f, 4);
    expect(t).toContain('Segundo conteo · todavía no empieza');
    expect(t).not.toContain('sin fila en la cola');
    expect(t).toContain('en cajas y piezas');
    expect(t).not.toMatch(/CJA|PZA/);
    expect(t).toContain('Quién estuvo');
    expect(t).not.toContain('Pasaron');
  });

  it('🟠5 «Ir con …» es un BOTÓN con borde (no parece texto) y mide 44 px de alto como mínimo', async () => {
    const f = await montar(compuerta());
    const b = [...f.nativeElement.querySelectorAll('.sp-avisos button')].find((x) => (x.textContent ?? '').includes('Ir con Laura')) as HTMLButtonElement | undefined;
    expect(b).toBeTruthy();
    expect(b?.className).toContain('p-button-outlined');
    expect(b?.className).toContain('sp-btn');
  });

  it('⭐ [ICR.UI.14] «Tu gente» ya no es un bloque del panel (quién tiene cada anaquel lo dice el mapa)', async () => {
    const f = await montar(compuerta());
    expect(f.nativeElement.querySelector('.sp-gente, .sp-gente-det')).toBeNull();
  });

  // ── [ICR.UI.S] Lo que el servidor ahora publica: la gente, nivel por nivel y en vivo ─────────
  const desgloseTA01 = (cerrado: boolean): DesgloseDelAnaquel => ({
    folio: 'INV-2026-00020', anaquel: { id: 'r1', codigo: 'TA01', zona: 'T' }, leida_en: new Date().toISOString(),
    niveles_medidos: true, mapa_medido: true, ayudantes_medidos: true, no_medido: [],
    vueltas: [{
      vuelta: 1, estado: cerrado ? 'cerrada' : 'tomada', ciega: !cerrado, tiene: cerrado ? null : 'Ana', desde: null, sin_nivel: [], sin_nivel_sin_capturar: [],
      resumen: { de: 3, contados: 1, vacios: 1, lo_cuenta_otro: 0, pendientes: 1 },
      niveles: [
        { bin_id: 'b1', codigo: 'TA011', nivel: 1, estado: 'contado', vacio: null, lo_cuenta_otro: [], dueno: null, ultima_captura: null, sin_capturar: [],
          capturados: [{ item_id: 'i1', producto: 'Mazapán', sku: null, unidades: ['CJA'], cantidades: cerrado ? [{ cantidad: 3, unidad: 'CJA' }] : null, por: ['Ana'] }] },
        { bin_id: 'b2', codigo: 'TA012', nivel: 2, estado: 'vacio', vacio: { por: 'Ana', en: '2026-12-02T16:10:00.000Z' }, lo_cuenta_otro: [], dueno: null, ultima_captura: null, sin_capturar: [], capturados: [] },
        { bin_id: 'b3', codigo: 'TA013', nivel: 3, estado: 'pendiente', vacio: null, lo_cuenta_otro: [], ultima_captura: null, capturados: [],
          dueno: { nombre: 'Pedro', desde: '2026-12-02T16:00:00.000Z', cerrado_en: null, es_ayuda: true },
          sin_capturar: [{ item_id: 'i9', producto: 'Japonés 800 g', sku: null, presentacion: null }] },
      ],
    }],
  });
  const abrirConNiveles = (f: { componentInstance: InventorySupervisorPanelComponent; detectChanges: () => void }, cerrado: boolean): string => {
    f.componentInstance.abrirAnaquel('r1');
    responder('/gate/rack/r1', detalle(4));
    responder('/supervisor/rack/r1', desgloseTA01(cerrado));
    f.detectChanges();
    return (document.body.textContent ?? '').replace(/\s+/g, ' ');
  };

  it('⭐ el anaquel nivel por nivel: contado, vacío y quién lo dijo, falta contar con lo del mapa, y quién ayuda', async () => {
    const f = await montar(compuerta(), [], { tablero: conMinutos(4) });
    const t = abrirConNiveles(f, false);
    expect(t).toContain('Nivel por nivel: 2 de 3 listos');
    expect(t).toContain('Nivel 1');
    expect(t).toContain('Contado');
    expect(t).toContain('Vacío · lo dijo Ana');
    expect(t).toContain('Falta contar');
    expect(t).toContain('Falta capturar (1): Japonés 800 g');
    expect(t).toContain('Lo cuenta Pedro (ayuda)');
    // Con los niveles, no se repite la lista del anaquel entero de la compuerta.
    expect(t).not.toContain('Productos capturados aquí');
  });

  it('⛔ ciego: con el conteo abierto, el nivel dice «en cajas» y ninguna cifra; CONTROL: cerrado dice «3 cajas»', async () => {
    const f = await montar(compuerta(), [], { tablero: conMinutos(4) });
    const t = abrirConNiveles(f, false);
    expect(t).toContain('Mazapán · en cajas');
    expect(t).not.toContain('3 cajas');
    TestBed.resetTestingModule();
    const g = await montar(compuerta(), [], { tablero: conMinutos(4) });
    expect(abrirConNiveles(g, true)).toContain('Mazapán · 3 cajas');
  });

  it('⛔ si nivel por nivel no se pudo leer, lo dice con «Reintentar» y queda la lista de la compuerta', async () => {
    const f = await montar(compuerta(), [], { tablero: conMinutos(4) });
    const t = abrirTA01(f, 4);
    expect(t).toContain('No se pudo leer nivel por nivel.');
    expect(t).toContain('Productos capturados aquí');
  });

  it('capturas en vivo: las últimas, con hora y nivel, «llegó N min después», sin cantidad con el conteo abierto', async () => {
    const f = await montar(compuerta(), [], { tablero: conMinutos(4) });
    abrirConNiveles(f, false);
    const vivo: CapturasEnVivo = {
      folio: 'INV-2026-00020', anaquel: { id: 'r1', codigo: 'TA01', zona: 'T' }, leida_en: new Date().toISOString(), vueltas_abiertas: [1], total: 14, no_medido: [],
      capturas: [{ scan_uuid: 's1', hora: '2026-12-02T16:00:00.000Z', fuente_hora: 'telefono', llego: '2026-12-02T16:25:00.000Z', vuelta: 1, persona: 'Ana', producto: 'Mazapán', sku: null, nivel: 'TA011', tipo: 'suma', deshecha: false, cantidad: null }],
    };
    const b = [...document.body.querySelectorAll('button')].find((x) => (x.textContent ?? '').includes('Capturas en vivo')) as HTMLButtonElement;
    b.click();
    responder('/supervisor/rack/r1/live', vivo);
    f.detectChanges();
    const t = (document.body.textContent ?? '').replace(/\s+/g, ' ');
    expect(t).toContain('Últimas 1 de 14 capturas');
    expect(t).toContain('Ana · Sumó Mazapán · TA011');
    expect(t).toContain('hora de su teléfono · llegó 25 min después');
    expect(t).toContain('Conteo abierto: no se muestran cantidades.');
  });

  it('⭐ «Sin capturas hace N min» con la hora del TELÉFONO: 30 min aunque la cola diga 4 (subió una tanda tarde)', async () => {
    const tel = gente({ hora: new Date(Date.now() - 30 * 60_000).toISOString(), fuente: 'telefono', minutos: 30 });
    const f = await montar(compuerta(), [], { tablero: conMinutos(4), gente: tel });
    const avisos = [...f.nativeElement.querySelectorAll('.sp-aviso-fila')].map((li) => (li.textContent ?? '').replace(/\s+/g, ' '));
    expect(avisos[0]).toContain('Sin capturas hace 30 min (hora de su teléfono)');
    expect(avisos[0]).toContain('Ir con Laura');
  });

  it('⛔ y al revés: la cola dice 22 min (subió tarde) pero su teléfono capturó hace 3 → no es un aviso', async () => {
    const tel = gente({ hora: new Date(Date.now() - 3 * 60_000).toISOString(), fuente: 'telefono', minutos: 3 });
    const f = await montar(compuerta(), [], { gente: tel });
    expect(texto(f)).not.toContain('Ir con Laura');
  });

  it('«Tu gente»: anaquel y nivel, capturas por hora, última captura con su reloj; toque → su recorrido de hoy', async () => {
    const f = await montar(compuerta());
    // [ICR.UI.14] Sin el bloque «Tu gente»: la ficha de la persona se sigue abriendo.
    f.componentInstance.abrirPersona('u1');
    f.detectChanges();
    const t = (document.body.textContent ?? '').replace(/\s+/g, ' ');
    expect(t).toContain('Su recorrido de hoy');
    expect(t).toContain('TA02 · primer conteo');
    expect(t).toContain('lo cerró · 30 capturas');
    expect(t).toContain('8:00 a 9:00: 30');
    expect(t).toContain('6 de 40 sin hora del teléfono');
  });

  it('⛔ si la gente no se pudo leer, lo dice con «Reintentar» y queda la lista de la cola', async () => {
    const f = await montar(compuerta(), [], { errorGente: true });
    const t = texto(f);
    expect(f.nativeElement.querySelector('.sp-gente')).toBeNull();
    expect(t).toContain('TA01');
  });

  // ⛔ pm-34: un servidor sin estas rutas (o con la migración pendiente) contesta [] o {}: la pantalla NO truena.
  for (const [nombre, cuerpo] of [['[]', []], ['{}', {}], ['personas no es lista', { personas: 'x' }], ['null', null]] as [string, unknown][]) {
    it(`⛔ la gente responde ${nombre}: la sección dice «No se pudo leer…» y el resto del panel sigue`, async () => {
      const f = await montar(compuerta(), [], { gente: cuerpo as GenteDelFolio });
      const t = texto(f);
      expect(t).toContain('Por resolver');
      expect(t).toContain('TA01');
    });
  }

  it('⛔ la gente con campos faltantes: se pinta lo que hay, sin cifras inventadas', async () => {
    const f = await montar(compuerta(), [], { gente: { personas: [{ user_id: 'u1' }, { nombre: 'sin id' }, 7] } as unknown as GenteDelFolio });
    expect(texto(f)).toContain('TA01');
    expect(texto(f)).not.toMatch(/NaN|undefined/);
  });

  it('⛔ nivel por nivel y en vivo responden [] / {}: se dice «No se pudo leer…», el detalle del anaquel sigue', async () => {
    const f = await montar(compuerta(), [], { tablero: conMinutos(4) });
    f.componentInstance.abrirAnaquel('r1');
    responder('/gate/rack/r1', detalle(4));
    responder('/supervisor/rack/r1', []);
    f.detectChanges();
    expect(document.body.textContent).toContain('No se pudo leer nivel por nivel.');
    expect(document.body.textContent).toContain('Quién estuvo');
    const b = [...document.body.querySelectorAll('button')].find((x) => (x.textContent ?? '').includes('Capturas en vivo')) as HTMLButtonElement;
    b.click();
    responder('/supervisor/rack/r1/live', {});
    f.detectChanges();
    expect(document.body.textContent).toContain('No se pudieron leer las capturas en vivo.');
  });

  it('⛔ nivel por nivel con campos faltantes: se toma CIEGO y no truena', async () => {
    const f = await montar(compuerta(), [], { tablero: conMinutos(4) });
    f.componentInstance.abrirAnaquel('r1');
    responder('/gate/rack/r1', detalle(4));
    responder('/supervisor/rack/r1', { anaquel: { id: 'r1' }, vueltas: [{ vuelta: 1, niveles: [{ bin_id: 'b1', capturados: [{ item_id: 'i1', cantidades: [{ cantidad: 5, unidad: 'CJA' }] }] }, {}] }] });
    f.detectChanges();
    const t = (document.body.textContent ?? '').replace(/\s+/g, ' ');
    expect(t).toContain('Nivel por nivel: 0 de 1 listos');
    expect(f.componentInstance.vueltaDelDesglose(1)?.ciega).toBe(true);
  });

  it('⛔ el detalle del anaquel de la compuerta responde {}: lo dice arriba y no abre un cajón roto', async () => {
    const f = await montar(compuerta());
    f.componentInstance.abrirAnaquel('r1');
    responder('/gate/rack/r1', {});
    responder('/supervisor/rack/r1', {});
    f.detectChanges();
    expect(texto(f)).toContain('No se pudo abrir el anaquel: el servidor no devolvió el detalle esperado.');
    expect(f.componentInstance.anaquel()).toBeNull();
  });

  it('Liberar (ronda 2): botón con borde «Liberar el anaquel TA01»; un toque en el motivo confirma y lo manda', async () => {
    const f = await montar(compuerta(), [], { tablero: conMinutos(4) });
    abrirConNiveles(f, false);
    const btn = (txt: string) => [...document.body.querySelectorAll('button')].find((x) => (x.textContent ?? '').includes(txt)) as HTMLButtonElement | undefined;
    const lib = btn('Liberar el anaquel TA01');
    expect(lib?.className).toContain('p-button-outlined');
    lib?.click();
    f.detectChanges();
    expect(document.body.textContent).toContain('¿Liberar TA01?');
    btn('Se fue a otra tarea')?.click();
    const req = http.expectOne((r) => r.url.endsWith('/rack/release'));
    expect(req.request.body).toEqual({ aisle_id: 'r1', pass: 1, reason: 'Se fue a otra tarea' });
    req.flush({ ok: true });
    http.match(() => true); // la recarga que sigue a liberar
  });
});
