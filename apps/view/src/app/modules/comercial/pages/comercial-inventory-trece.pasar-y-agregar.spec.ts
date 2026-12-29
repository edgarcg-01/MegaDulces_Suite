import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ComercialInventoryTreceComponent } from './comercial-inventory-trece.component';
import { By } from '@angular/platform-browser';
import { InventoryPasarAnaquelComponent } from '../components/inventory-pasar-anaquel.component';
import { InventoryAgregarFaltanteComponent } from '../components/inventory-agregar-faltante.component';
import type { Estado13 } from '../components/trece-mas-trece.api';


/** `[ICR.8E.8]` `[ICR.8E.9]` Lo que el supervisor hace desde el panel sin pedirle la cuenta a nadie. Mismo arnés que el spec del panel. */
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

describe('[ICR.8E.8][ICR.8E.9] pasar un anaquel y agregar lo que faltó, en el panel', () => {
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


  const dif = { corte: null, prevencion: { total: 0, por_motivo: [] }, calidad: [] } as unknown as Estado13['diferencias'];
  const conDif = (x: Partial<Estado13> = {}) =>
    estado({ diferencias: dif, agregados: [], contadores: [{ user_id: 'c1', nombre: 'Ana', termino: hace(60) }, { user_id: 'c2', nombre: 'Beto', termino: null }, { user_id: 'c3', nombre: 'Caro', termino: null }], ...x });

  describe('pasar un anaquel', () => {
    it('ofrece a quien está libre, no a quien lo tiene; pide a quién antes de mover nada', async () => {
      const f = await montar({ e: conDif() });
      const soltar = () => [...f.nativeElement.querySelectorAll('button')].filter((x: HTMLElement) => x.textContent?.trim() === 'Soltar anaquel').length;
      const antes = soltar();
      boton(f, 'Pasar a otra persona')!.click();
      f.detectChanges();
      const p = f.debugElement.query(By.directive(InventoryPasarAnaquelComponent)).componentInstance as InventoryPasarAnaquelComponent;
      expect(p.personas().map((x) => x.texto)).toEqual(['Caro · libre', 'Ana · ya terminó']);
      expect(texto(f)).toContain('¿A quién le pasas BR01? Lo contado se conserva.');
      expect(boton(f, 'Todo el anaquel')!.disabled).toBe(true);
      // Mientras se elige no se ofrece soltar ahí mismo; y si el anaquel sale en dos listas, se abre sólo donde se tocó.
      expect(soltar()).toBe(antes - 1);
      expect(f.debugElement.queryAll(By.directive(InventoryPasarAnaquelComponent))).toHaveLength(1);
    });

    it('⭐ manda a quién y cuánto; al pasar, dice qué tiene que hacer quien lo recibe y vuelve a leer', async () => {
      const f = await montar({ e: conDif() });
      boton(f, 'Pasar a otra persona')!.click();
      f.detectChanges();
      const p = f.debugElement.query(By.directive(InventoryPasarAnaquelComponent)).componentInstance as InventoryPasarAnaquelComponent;
      p.persona.set('c3');
      f.detectChanges();
      boton(f, 'La mitad de lo que falta')!.click();
      boton(f, 'La mitad de lo que falta')!.click();
      const r = http.expectOne((q) => q.url.endsWith('/rack/hand-over'));
      expect(r.request.body).toEqual({ aisle_id: 'a1', pass: 1, to_user_id: 'c3', part: 'mitad' });
      const dicho: { summary: string; detail: string }[] = [];
      p.pasado.subscribe((m) => dicho.push(m));
      r.flush({ ok: true, a: { user_id: 'c3', nombre: 'Caro' }, niveles: ['BR013', 'BR014'] });
      expect(dicho).toEqual([{ summary: 'Caro ayuda en BR01', detail: 'Le tocan BR013, BR014. Dile que toque «Dame el siguiente» en su teléfono.' }]);
      expect(responder('/trece/estado', conDif())).toBeGreaterThan(0);
      responder('/rack/board', tablero);
      responder('/assignments', []);
      f.detectChanges();
      expect(boton(f, 'Todo el anaquel')).toBeUndefined();
    });

    it('si el servidor lo rechaza, dice por qué y deja elegir a otra persona', async () => {
      const f = await montar({ e: conDif() });
      boton(f, 'Pasar a otra persona')!.click();
      f.detectChanges();
      const p = f.debugElement.query(By.directive(InventoryPasarAnaquelComponent)).componentInstance as InventoryPasarAnaquelComponent;
      p.persona.set('c3');
      f.detectChanges();
      boton(f, 'Todo el anaquel')!.click();
      http.expectOne((q) => q.url.endsWith('/rack/hand-over')).flush({ code: 'TRAE_OTRO_ANAQUEL', message: 'Esa persona tiene otro anaquel: que lo termine, o suéltalo primero.' }, { status: 409, statusText: 'Conflict' });
      f.detectChanges();
      expect(texto(f)).toContain('Esa persona tiene otro anaquel');
      expect(boton(f, 'Todo el anaquel')!.disabled).toBe(false);
    });

    it('con todos ocupados lo dice, en vez de una lista vacía; y quien no es supervisor del folio no lo ve', async () => {
      const f = await montar({ e: conDif({ contadores: [{ user_id: 'c2', nombre: 'Beto', termino: null }] }) });
      boton(f, 'Pasar a otra persona')!.click();
      f.detectChanges();
      expect(texto(f)).toContain('Nadie está libre');
      TestBed.resetTestingModule();
      const g = await montar({ yo: 'otro', e: conDif() });
      expect(boton(g, 'Pasar a otra persona')).toBeUndefined();
    });
  });

  describe('agregar lo que se saltaron', () => {
    const P = { product_id: 'p1', nombre: 'Paleta', marca: null, sku: '10245', barcode: null, en_este_anaquel: false, por: 'nombre', presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }, { unidad: 'CJA', factor: 12, es_nativa: false }] };
    const abrir = async () => {
      const f = await montar({ e: conDif() });
      const c = f.debugElement.query(By.directive(InventoryAgregarFaltanteComponent)).componentInstance as InventoryAgregarFaltanteComponent;
      c.elegir(P as never);
      f.detectChanges();
      return { f, c };
    };

    it('⭐ se confirma lo que se ve, con su unidad; reintentar tras una falla manda el mismo envío', async () => {
      const { f, c } = await abrir();
      c.cambiar(c.nivel, 'ta035');
      c.cambiar(c.cantidad, '3');
      c.cambiar(c.unidad, 'CJA');
      expect(c.listo()).toBe(false);
      c.cambiar(c.motivo, 'Se saltaron el fondo');
      f.detectChanges();
      c.revisar();
      f.detectChanges();
      expect(texto(f)).toContain('Vas a agregar 3 cajas en TA035.');
      http.expectNone((q) => q.url.endsWith('/trece/faltante'));
      boton(f, 'Sí, agregar')!.click();
      const uno = http.expectOne((q) => q.url.endsWith('/trece/faltante'));
      expect(uno.request.body).toMatchObject({ nivel: 'TA035', product_id: 'p1', cantidad: 3, unidad: 'CJA', motivo: 'Se saltaron el fondo' });
      uno.flush({ message: 'x' }, { status: 503, statusText: 'caído' });
      f.detectChanges();
      boton(f, 'Sí, agregar')!.click();
      const dos = http.expectOne((q) => q.url.endsWith('/trece/faltante'));
      expect(dos.request.body.envio).toBe(uno.request.body.envio);
      dos.flush({ agregados: [], motor: 'al_dia', repetido: false });
      responder('/trece/estado', conDif());
      responder('/rack/board', tablero);
      responder('/assignments', []);
      f.detectChanges();
      expect(texto(f)).toContain('Se agregaron 3 cajas de Paleta en TA035.');
      // Suelen saltarse varios en el mismo lugar: el nivel y el motivo se quedan.
      expect([c.nivel(), c.motivo(), c.elegido()]).toEqual(['ta035', 'Se saltaron el fondo', null]);
    });

    it('cambiar un dato quita la confirmación, y piezas no lleva decimales', async () => {
      const { c } = await abrir();
      c.cambiar(c.nivel, 'TA035');
      c.cambiar(c.cantidad, '3');
      c.cambiar(c.motivo, 'Se saltaron');
      c.revisar();
      expect(c.confirmar()).not.toBeNull();
      c.cambiar(c.cantidad, '2.5');
      expect([c.confirmar(), c.listo()]).toEqual([null, false]);
    });

    it('la lista dice dónde, qué, por qué y quién; nunca cuántas', async () => {
      const f = await montar({ e: conDif({ agregados: [{ envio: 'e1', lugar: 'TA035', producto: 'Paleta', sku: '10245', motivo: 'Se saltaron el fondo', por: 'Sara', en: hace(5) }] }) });
      const sec = f.nativeElement.querySelector('[aria-labelledby="t13-agr"]') as HTMLElement;
      const dice = (sec.textContent ?? '').replace(/\s+/g, ' ');
      for (const x of ['Agregado después de cerrar · 1', 'TA035', 'Paleta', 'Se saltaron el fondo', 'Sara']) expect(dice).toContain(x);
    });

    it('no aparece con el recuento cerrado, sin recuento de diferencias, ni con un servidor anterior', async () => {
      for (const e of [conDif({ diferencias: { ...(dif as object), corte: { en: hace(1), user_id: 'u', nombre: 'S' } } as never }), estado({ agregados: [] }), conDif({ agregados: undefined })]) {
        const f = await montar({ e });
        expect(f.debugElement.query(By.directive(InventoryAgregarFaltanteComponent))).toBeNull();
        TestBed.resetTestingModule();
      }
    });
  });
});
