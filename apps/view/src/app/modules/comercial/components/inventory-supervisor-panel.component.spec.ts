import { TestBed } from '@angular/core/testing';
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

describe('[ICR.Z1.6] InventorySupervisorPanelComponent', () => {
  let http: HttpTestingController;

  const montar = async (c: CompuertaDelFolio, sinEq: { id: string; sku: string; product_name: string; count_1_unit: string; sin_equivalencia_pendiente: boolean }[] = []) => {
    await TestBed.configureTestingModule({
      imports: [InventorySupervisorPanelComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(InventorySupervisorPanelComponent);
    f.componentRef.setInput('countId', ID);
    f.detectChanges();
    const responder = (pedazo: string, cuerpo: unknown): void => {
      for (const r of http.match((req) => req.url.includes(pedazo)) as TestRequest[]) r.flush(cuerpo);
    };
    responder(`/counts/${ID}/gate`, c);
    responder('/rack/board', tablero);
    responder('/items', sinEq);
    responder('/variance-reasons', [{ code: 'error_conteo', label: 'Error de conteo' }]);
    responder('/assignments', [{ user_id: 'u9', assignment_role: 'counter', username: 'eli', nombre: 'Eli' }]);
    f.detectChanges();
    return f;
  };
  afterEach(() => http?.verify({ ignoreCancelled: true }));

  const texto = (f: { nativeElement: HTMLElement }): string => f.nativeElement.textContent ?? '';
  const botonFirmar = (f: { nativeElement: HTMLElement }): HTMLButtonElement | undefined =>
    [...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Firmar acta de cobertura'));

  it('⭐ el veredicto, la zona del supervisor, el avance en UBICACIONES y las cinco condiciones', async () => {
    const f = await montar(compuerta());
    const t = texto(f);
    expect(t).toContain('3 de 5');
    expect(t).toContain('Tu zona: Tienda');
    // Su zona tiene 2 anaqueles; uno cerrado (vacío confirmado).
    expect(t).toContain('1 de 2');
    expect(t).toContain('Ubicaciones cerradas · vuelta 1');
    expect(f.nativeElement.querySelectorAll('.sp-cond')).toHaveLength(5);
    // La bodega no es de su zona: ni en el mapa.
    expect(t).not.toContain('BA01');
    // Estados con texto, nunca sólo color.
    expect(t).toContain('Vacío confirmado');
    expect(t).toContain('Detenido');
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
    expect(t).toContain('Buscar en: TA01');
    expect(t).toContain('No lo recuenta: Ana');
    expect(t).toContain('Kepler lo tiene y nadie lo contó');
    expect(t).toContain('Negativo en Kepler y nadie lo contó');
    expect(t).not.toContain('Paleta de bodega');
  });

  it('«Atiende ahora»: el detenido > 15 min y las cajas sin piezas por caja, una acción cada uno', async () => {
    const f = await montar(compuerta(), [{ id: 'x1', sku: 'S1', product_name: 'Galleta', count_1_unit: 'CJA', sin_equivalencia_pendiente: true }]);
    const avisos = [...f.nativeElement.querySelectorAll('.sp-aviso-fila')].map((li) => (li.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(avisos).toHaveLength(2);
    expect(avisos[0]).toContain('TA01');
    expect(avisos[0]).toContain('22 min sin capturar');
    expect(avisos[0]).toContain('Ver');
    expect(avisos[1]).toContain('1 producto en caja sin piezas por caja');
    expect(avisos[1]).toContain('Fijar');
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
    expect(t).toContain('Zonas de los supervisores');
    expect(t).toContain('Rocío');
    // Ve también la bodega.
    expect(t).toContain('BA01');
  });
});
