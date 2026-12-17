import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { PresaleReviewDetail, PresaleReviewInboxResponse, PresaleReviewInboxRow } from '@megadulces/contracts';
import { AlmacenRevisionPreventaComponent } from './almacen-revision-preventa.component';
import { PresaleReviewService } from '../presale-review.service';
import { UsoService } from '../../../core/services/uso.service';
import { MessageService } from 'primeng/api';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';

/**
 * `[MCP.10]` La revisión en caja, montada de verdad (plantilla + signals) con el servidor simulado.
 * Se recorre como lo hace la cajera: ver lo que llegó, abrir un pedido, «Está bien», pedir el
 * faltante y confirmarlo, y terminar con lo que se va a cobrar.
 */
const fila = (p: Partial<PresaleReviewInboxRow> = {}): PresaleReviewInboxRow => ({
  order_id: 'o-carm', code: 'PD-2026-00138', customer_name: 'ABARROTES CARMELITA', seller_name: 'Vendedor PH',
  warehouse_name: 'Padre Hidalgo', requested_delivery_date: '2026-10-29', lines: 3, total: 380,
  finished: { user_id: 's1', name: 'Juan Surtidor', at: '2026-10-29T16:00:00.000Z' },
  pick_outcome: 'con_faltantes', state: 'por_revisar', reviewed: null, group_code: null, instructions: null, ...p,
});

const BANDEJA = (): PresaleReviewInboxResponse => ({
  today: '2026-10-29', pending: 2, truncated: false, scope: 'propios',
  data: [
    fila(),
    fila({ order_id: 'o-lupi', code: 'PD-2026-00140', customer_name: 'MISCELANEA LUPITA', pick_outcome: 'completo', finished: { user_id: 's1', name: 'Juan Surtidor', at: '2026-10-27T16:00:00.000Z' } }),
    fila({ order_id: 'o-rev', code: 'PD-2026-00131', customer_name: 'TIENDA YA REVISADA', state: 'revisado', reviewed: { user_id: 'c1', name: 'María Cajera', at: '2026-10-29T15:00:00.000Z' } }),
  ],
});

const DETALLE = (): PresaleReviewDetail => ({
  order: fila(),
  lines: [
    { key: 'l1', product_id: 'p1', product_name: 'PALETA PAYASO GRANDE', sku: '44340', unit: 'CJA', factor: 24, ordered: 1, picked: 1, restorable: true, stock: { state: 'con_existencia', qty: 14, checked_at: null } },
    { key: 'l2', product_id: 'p2', product_name: 'MAZAPAN GIGANTE 50 G', unit: 'PAQ', factor: 20, ordered: 3, picked: 2, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null } },
    { key: 'borrado:0', product_id: null, product_name: 'SALSA MAGA', unit: 'CJA', factor: 1, ordered: 1, picked: 0, restorable: false, stock: null },
  ],
});

describe('AlmacenRevisionPreventaComponent · revisión en caja (MCP.10)', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let api: Record<'inbox' | 'detail' | 'finish' | 'search', ReturnType<typeof vi.fn>>;
  let uso: { reportarIncidente: ReturnType<typeof vi.fn> };
  /** `[MCP.36]` La impresión pasa por el servicio que pone la liga en el QR. */
  let etq: { imprimir: ReturnType<typeof vi.fn> };

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const boton = (t: string): HTMLButtonElement | undefined =>
    Array.from(el().querySelectorAll('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').includes(t)) as HTMLButtonElement | undefined;
  const clic = (t: string): void => {
    const b = boton(t);
    if (!b) throw new Error(`no hay botón «${t}»`);
    b.click();
    fix.detectChanges();
  };

  async function montar(detalle: () => PresaleReviewDetail = DETALLE): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    api = {
      inbox: vi.fn(() => of(BANDEJA())),
      detail: vi.fn(() => of(detalle())),
      finish: vi.fn(() => of({ order_id: 'o-carm', review: { lines: [], total_before: 380, total_after: 420 } })),
      search: vi.fn((q: string) => of({ q, data: [], truncated: false })),
    };
    uso = { reportarIncidente: vi.fn() };
    etq = { imprimir: vi.fn(() => Promise.resolve('con_liga')) };
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [provideRouter([]), { provide: PresaleReviewService, useValue: api }, { provide: UsoService, useValue: uso }, { provide: EtiquetaPedidoService, useValue: etq }],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }

  async function abrir(): Promise<void> {
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-carm' } });
    fix.detectChanges();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('[MCP.36] la etiqueta se imprime con la liga; si la liga no llega, sale igual y se DICE', async () => {
    await montar();
    await abrir();
    const add = vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
    etq.imprimir.mockResolvedValueOnce('sin_liga');
    clic('Etiqueta');
    expect(etq.imprimir).toHaveBeenCalledWith(
      expect.objectContaining({ folio: 'PD-2026-00138', cliente: 'ABARROTES CARMELITA' }), expect.any(Function));
    await Promise.resolve();
    await Promise.resolve();
    const avisos = (add.mock.calls as unknown as [{ summary?: string }][]).map((x) => x[0].summary ?? '');
    expect(avisos.some((t) => t.includes('salió sin la liga'))).toBe(true);
  });

  it('la lista muestra lo que falta por revisar y, aparte, lo ya revisado', async () => {
    await montar();
    // El veredicto primero: cuántos faltan por revisar, cuántos con faltantes, cuántos ya se revisaron.
    expect(texto()).toContain('Por revisar');
    expect(fix.componentInstance.metricas().map((m) => [m.label, m.value])).toEqual([['Por revisar', 2], ['Con faltantes', 1], ['Revisados', 1]]);
    expect(texto()).toContain('ABARROTES CARMELITA');
    expect(texto()).toContain('Faltó algo');
    expect(texto()).toContain('Revisados');
    expect(texto()).toContain('TIENDA YA REVISADA');
  });

  it('[MCP.14] los pedidos a revisar van separados por vendedor y, dentro, en orden de folio', async () => {
    await montar();
    fix.componentInstance.bandeja.set({
      ...BANDEJA(),
      data: [
        fila({ order_id: 'b2', code: 'PD-2026-00399', customer_name: 'TIENDA B2', seller_name: 'Vendedor B', finished: { user_id: 's1', name: 'Surtidor', at: '2026-10-29T17:00:00.000Z' } }),
        fila({ order_id: 'a1', code: 'PD-2026-00376', customer_name: 'TIENDA A1', seller_name: 'Vendedor A', finished: { user_id: 's1', name: 'Surtidor', at: '2026-10-29T15:00:00.000Z' } }),
        fila({ order_id: 'b1', code: 'PD-2026-00377', customer_name: 'TIENDA B1', seller_name: 'Vendedor B', finished: { user_id: 's1', name: 'Surtidor', at: '2026-10-29T16:00:00.000Z' } }),
      ],
    });
    fix.detectChanges();
    const grupos = Array.from(el().querySelectorAll('.rv-grupo')).map((h) => (h.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(grupos).toEqual(['Vendedor A · 1 pedido', 'Vendedor B · 2 pedidos']);
    const orden = Array.from(el().querySelectorAll('.rv-card .rv-cliente')).map((c) => c.textContent?.trim());
    expect(orden).toEqual(['TIENDA A1', 'TIENDA B1', 'TIENDA B2']);
  });

  it('[MCP.24] lo que no se revisó no desaparece ni se mezcla: va en un aviso por día y, abierto, dice desde cuándo', async () => {
    await montar();
    const tarjetas = (): string[] => Array.from(el().querySelectorAll('.rv-card')).map((b) => (b.textContent ?? '').replace(/\s+/g, ' '));
    expect(tarjetas().find((t) => t.includes('ABARROTES CARMELITA'))).not.toContain('Sin revisar');
    expect(tarjetas().some((t) => t.includes('MISCELANEA LUPITA'))).toBe(false);
    const aviso = (el().querySelector('.rv-atras')?.textContent ?? '').replace(/\s+/g, ' ');
    expect(aviso).toContain('1 pedido sin revisar de días anteriores');
    expect(aviso).toContain('mar 27 oct · 1');
    api.inbox.mockReturnValueOnce(of({ ...BANDEJA(), date: '2026-10-27', data: [BANDEJA().data[1]] }));
    (el().querySelector('.rv-atras-d') as HTMLButtonElement).click();
    fix.detectChanges();
    expect(api.inbox).toHaveBeenLastCalledWith('2026-10-27');
    expect(tarjetas().find((t) => t.includes('MISCELANEA LUPITA'))).toContain('Sin revisar · hace 2 días');
    expect(tarjetas().some((t) => t.includes('ABARROTES CARMELITA'))).toBe(false);
  });

  describe('[MCP.24] un día a la vez y por vendedor', () => {
    it('⭐ «Ayer» pide lo surtido ayer, revisado o no; «Hoy» regresa sin pedir nada', async () => {
      await montar();
      api.inbox.mockReturnValueOnce(of({ ...BANDEJA(), date: '2026-10-28', data: [
        fila({ order_id: 'y1', code: 'PD-2026-00120', customer_name: 'TIENDA DE AYER', state: 'revisado',
               finished: { user_id: 's1', name: 'Juan Surtidor', at: '2026-10-28T16:00:00.000Z' },
               reviewed: { user_id: 'c1', name: 'María Cajera', at: '2026-10-28T17:00:00.000Z' } }),
      ] }));
      fix.componentInstance.elegirPestana('ayer');
      fix.detectChanges();
      expect(api.inbox).toHaveBeenLastCalledWith('2026-10-28');
      expect(texto()).toContain('TIENDA DE AYER');
      expect(texto()).not.toContain('ABARROTES CARMELITA');
      const n = api.inbox.mock.calls.length;
      fix.componentInstance.elegirPestana('hoy');
      fix.detectChanges();
      expect(api.inbox.mock.calls.length).toBe(n);
      expect(texto()).toContain('ABARROTES CARMELITA');
    });

    it('⭐ la búsqueda en otros pedidos sigue viendo TODO lo pendiente, aunque la vista sea de un día', async () => {
      await montar();
      await abrir();
      expect(fix.componentInstance.otros().map((p) => p.order_id)).toEqual(['o-lupi']);
      // Y la métrica cuenta todo lo que falta, de cualquier día.
      expect(fix.componentInstance.metricas()[0].value).toBe(2);
    });

    it('elegir un vendedor deja sólo sus pedidos (pendientes y revisados)', async () => {
      await montar();
      const comp = fix.componentInstance;
      comp.bandeja.set({ ...BANDEJA(), data: [
        fila({ order_id: 'a1', code: 'PD-1', customer_name: 'TIENDA A1', seller_name: 'Vendedor A' }),
        fila({ order_id: 'b1', code: 'PD-2', customer_name: 'TIENDA B1', seller_name: 'Vendedor B' }),
        fila({ order_id: 'b2', code: 'PD-3', customer_name: 'TIENDA B2 REVISADA', seller_name: 'Vendedor B', state: 'revisado',
               reviewed: { user_id: 'c1', name: 'María Cajera', at: '2026-10-29T17:00:00.000Z' } }),
      ] });
      fix.detectChanges();
      expect(comp.opcionesVendedor().map((o) => o.label)).toEqual(['Todos · 3', 'Vendedor A · 1', 'Vendedor B · 2']);
      comp.vendedor.set('Vendedor A');
      fix.detectChanges();
      expect(texto()).toContain('TIENDA A1');
      expect(texto()).not.toContain('TIENDA B1');
      expect(texto()).not.toContain('TIENDA B2 REVISADA');
    });

    it('prueba negativa: si el día no carga, lo dice (no lo pinta vacío)', async () => {
      await montar();
      api.inbox.mockReturnValueOnce(throwError(() => ({ status: 0 })));
      fix.componentInstance.irADia('2026-10-20');
      fix.detectChanges();
      expect(texto()).not.toContain('Nada surtido');
      expect(texto()).toContain('No se pudieron cargar los pedidos de ese día');
    });
  });

  it('si la lista se cortó en el tope, lo dice con el total real', async () => {
    await montar();
    fix.componentInstance.bandeja.set({ ...BANDEJA(), pending: 340, truncated: true });
    fix.detectChanges();
    expect(texto()).toContain('Hay 340 pedidos sin revisar y aquí se ven los primeros 2');
    expect(fix.componentInstance.metricas()[0].value).toBe(340);
  });

  // ── [MCP.42] Como lo hace la cajera: identifica (escanea, escribe SKU o nombre, o toca en la lista) y TECLEA. ──
  const campoLector = (): HTMLInputElement => el().querySelector('#rv-scan-in') as HTMLInputElement;
  const casilla = (): HTMLInputElement | null => el().querySelector('#rv-conteo') as HTMLInputElement | null;
  /** Lo que llega al lector (pistola o tecleado) + Enter. */
  const buscar = (t: string): void => {
    const c = campoLector();
    c.value = t;
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fix.detectChanges();
  };
  /** Escribe en «¿Cuántos vienen?» y presiona Enter. */
  const teclear = (t: string): void => {
    const c = casilla();
    if (!c) throw new Error('no está abierta la casilla de la cantidad');
    c.value = t;
    c.dispatchEvent(new Event('input'));
    fix.detectChanges();
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fix.detectChanges();
  };
  const enGrande = (): string => (el().querySelector('.rv-actual')?.textContent ?? '').replace(/\s+/g, ' ');
  /** El pedido de prueba completo: paleta bien (por SKU), mazapán completo (por nombre), salsa no vino. */
  const revisarTodo = (): void => {
    buscar('44340'); teclear('1');
    buscar('mazapan'); teclear('3');
    buscar('maga'); teclear('0');
  };
  const CIERRE = [
    { key: 'l1', final: 1, counted: 1, identified_by: 'sku' },
    { key: 'l2', final: 3, counted: 3, identified_by: 'busqueda' },
    { key: 'borrado:0', final: 0, counted: 0, identified_by: 'no_vino' },
  ];

  it('⭐ [MCP.42] un producto a la vez: se identifica, se TECLEA cuántos vienen y pasa al siguiente; no hay botón que lo dé por bueno', async () => {
    await montar();
    await abrir();
    expect(api.detail).toHaveBeenCalledWith('o-carm');
    expect(texto()).toContain('Producto 1 de 3');
    expect(texto()).toContain('PALETA PAYASO GRANDE');
    expect(texto()).toContain('Deben ser 1 caja');
    expect(texto()).toContain('SKU 44340');
    // Ni «Está bien», ni «Marcar bien a mano», ni «No coincide»: sin identificar no hay qué tocar.
    expect(boton('Marcar bien a mano')).toBeUndefined();
    expect(boton('Está bien')).toBeUndefined();
    expect(boton('No coincide')).toBeUndefined();
    expect(casilla()).toBeNull();
    buscar('44340');
    // La casilla nace VACÍA (no con lo pedido) y sin botón de guardar: se guarda con Enter.
    expect(casilla()?.value).toBe('');
    expect(texto()).toContain('Deben ser 1 caja');
    expect(boton('Guardar')).toBeUndefined();
    teclear('1');
    expect(texto()).toContain('Producto 2 de 3');
    expect(texto()).toContain('faltan 1 paquete');
    expect(texto()).toContain('El sistema dice que sí hay (65 paquetes)');
  });

  it('NEGATIVO [MCP.42]: Enter con la casilla vacía no guarda nada; un número inválido lo dice y tampoco', async () => {
    await montar();
    await abrir();
    buscar('44340');
    teclear('');
    expect(texto()).toContain('Producto 1 de 3');
    expect(casilla()).not.toBeNull();
    teclear('1.5');
    expect(texto()).toContain('En CJA va entero.');
    expect(texto()).toContain('Producto 1 de 3');
    expect(fix.componentInstance.progreso().marcas['l1'].contado ?? null).toBeNull();
  });

  it('⭐ [MCP.42] un código que el lector escribe en la casilla de la cantidad NO se guarda como cantidad', async () => {
    await montar(() => {
      const d = DETALLE();
      d.lines[1].codes = [{ code: '7502000000050', factor: 20 }];
      return d;
    });
    await abrir();
    buscar('44340');
    // La cajera no presionó Enter y escaneó el siguiente producto: el código cayó en la casilla.
    teclear('7502000000050');
    expect(fix.componentInstance.progreso().marcas['l1'].contado ?? null).toBeNull();
    // Se trató como escaneo: ahora se cuenta el mazapán.
    expect(enGrande()).toContain('MAZAPAN GIGANTE 50 G');
    expect(casilla()?.value).toBe('');
  });

  it('⭐ [MCP.42] un código CORTO de Kepler escaneado en la casilla tampoco se guarda como cantidad', async () => {
    await montar(() => {
      const d = DETALLE();
      d.lines[1].codes = [{ code: '06001', factor: 20 }];
      return d;
    });
    await abrir();
    buscar('44340');
    teclear('06001'); // antes: 6001 cajas de paleta, que «Ya los devolví» cobraba como lo pedido
    expect(fix.componentInstance.progreso().marcas['l1'].contado ?? null).toBeNull();
    expect(enGrande()).toContain('MAZAPAN GIGANTE 50 G');
    // Mientras se cuenta, el foco en la casilla no es «el lector no está listo».
    expect(el().querySelector('.rv-scan')?.classList.contains('rv-contando')).toBe(true);
  });

  it('⭐ [MCP.42] un pedido a media revisión de ANTES del cambio (marcas sin conteo) se vuelve a contar, no queda en blanco', async () => {
    await montar();
    // Lo que dejó guardado la versión anterior: la paleta «bien» con un escaneo, sin conteo.
    localStorage.setItem('mcp10:revision:o-carm', JSON.stringify({ hist: [], marcas: {
      l1: { estado: 'bien', vienen: 1, despues: false },
      l2: { estado: 'falta', vienen: 2, despues: false },
      'borrado:0': { estado: 'falta', vienen: 0, despues: false },
    } }));
    await abrir();
    expect(texto()).toContain('Producto 1 de 3');
    expect(enGrande()).toContain('PALETA PAYASO GRANDE');
    expect(enGrande()).toContain('Deben ser 1 caja');
  });

  it('[MCP.13] el producto que puso el surtidor en lugar de otro lo dice mientras se revisa', async () => {
    await montar(() => ({
      order: fila(),
      lines: [{ key: 'n1', product_id: 'p9', product_name: 'BANDERILLA CHICA', sku: '05190', unit: 'PZA', factor: 1, ordered: 1, picked: 1,
        restorable: true, stock: null, substitutes_for: 'VIT BANDERILLA GRANDE' }],
    }));
    await abrir();
    expect(texto()).toContain('En lugar de VIT BANDERILLA GRANDE · lo cambió el surtidor');
    buscar('05190');
    // También mientras cuenta: sigue diciendo de dónde salió.
    expect(casilla()).not.toBeNull();
    expect(texto()).toContain('En lugar de VIT BANDERILLA GRANDE');
  });

  it('el faltante se completa contando lo que trajo el surtidor; el borrado sin copia se cuenta y no se cobra', async () => {
    await montar();
    await abrir();
    buscar('44340'); teclear('1');
    buscar('mazapan'); teclear('3');
    expect(texto()).toContain('SALSA MAGA');
    expect(texto()).toContain('ya no se puede agregar desde aquí');
    expect(boton('Ya se completó')).toBeUndefined();
    // Sin contar todavía, «No hay» no aparece: primero se cuenta (aunque sea 0).
    expect(boton('No hay')).toBeUndefined();
    // Sin existencia leída se DECLARA, no se dibuja «no hay».
    expect(texto()).toContain('No se pudo saber si hay en el sistema');
    buscar('maga'); teclear('0');
    expect(texto()).toContain('Pedido revisado');
    expect(texto()).toContain('No se cobra lo que no hubo: 1 caja de SALSA MAGA');
    clic('Terminar y seguir con el siguiente');
    expect(api.finish).toHaveBeenCalledWith('o-carm', { lines: CIERRE });
  });

  it('⭐ [MCP.42] el bug: escanear una de las piezas del faltante NO cobra lo pedido; se cobra lo contado', async () => {
    await montar(() => {
      const d = DETALLE();
      d.lines[0].codes = [{ code: '7501000044340', factor: 1 }];
      d.lines[1].codes = [{ code: '7502000000050', factor: 20 }];
      d.lines[2].codes = [];
      return d;
    });
    await abrir();
    buscar('7501000044340'); teclear('1');
    // El mazapán: se pidieron 3 y el surtidor dejó 2. La cajera escanea una de las 2 que SÍ vinieron.
    buscar('7502000000050');
    expect(texto()).not.toContain('completo (3 paquetes)');
    teclear('2');
    expect(enGrande()).toContain('Se pidieron 3 y contaste 2');
    clic('Sí, cobrar 2 paquetes'); // [MCP.73] antes «No hay»: cobra lo mismo, lo contado
    buscar('maga'); teclear('0');
    clic('Terminar y seguir con el siguiente');
    expect(api.finish.mock.calls[0][1].lines[1]).toMatchObject({ key: 'l2', final: 2, counted: 2, identified_by: 'codigo' });
  });

  it('⭐ [MCP.42] escanear después de contar no pisa el conteo: abre la casilla para contar otra vez', async () => {
    await montar(() => {
      const d = DETALLE();
      d.lines[1].codes = [{ code: '7502000000050', factor: 20 }];
      return d;
    });
    await abrir();
    buscar('7502000000050'); teclear('1');
    expect(enGrande()).toContain('contaste 1');
    // El surtidor trae lo que faltó: se vuelve a escanear y se cuenta TODO lo que hay.
    buscar('7502000000050');
    expect(fix.componentInstance.progreso().marcas['l2']).toMatchObject({ estado: 'falta', contado: 1 });
    teclear('3');
    expect(fix.componentInstance.progreso().marcas['l2']).toMatchObject({ estado: 'completo', contado: 3 });
  });

  describe('[MCP.46] para que la venta no se pierda', () => {
    it('⭐ «Se queda con lo de más»: vino de más y se cobra todo lo contado', async () => {
      await montar();
      await abrir();
      buscar('44340'); teclear('3'); // se pidió 1 caja, vinieron 3
      expect(enGrande()).toContain('Se pidieron 1 y contaste 3: sobran 2 cajas');
      clic('Se queda con lo de más');
      buscar('mazapan'); teclear('3');
      buscar('maga'); teclear('0');
      clic('Terminar y seguir con el siguiente');
      expect(api.finish.mock.calls[0][1].lines[0]).toEqual({ key: 'l1', final: 3, counted: 3, identified_by: 'sku', keep_extra: true });
    });

    it('⭐ un faltante se cambia por otro producto: se busca, se elige, se TECLEA cuántos y viaja aparte', async () => {
      await montar();
      const sugerido = {
        product_id: 'p-otro', sku: '77777', product_name: 'MAZAPAN DE CACAHUATE', stock_qty: 30, stock_state: 'con_existencia', match: 'nombre',
        units: [{ unit: 'PAQ', factor: 20, price: 52 }],
      };
      (api as unknown as Record<string, unknown>)['substitutes'] = vi.fn(() => of({ for_line_id: 'l2', for_product_name: 'MAZAPAN GIGANTE 50 G', missing: 1, unit: 'PAQ', data: [sugerido] }));
      await abrir();
      buscar('44340'); teclear('1');
      buscar('mazapan'); teclear('2'); // de 3 llegaron 2
      // Sin contar no aparece; ya contado, sí.
      clic('Cambiar por otro producto');
      expect((api as unknown as Record<string, ReturnType<typeof vi.fn>>)['substitutes']).toHaveBeenCalledWith('o-carm', 'l2', '');
      expect(texto()).toContain('MAZAPAN DE CACAHUATE');
      expect(texto()).toContain('(precio de Kepler)');
      clic('MAZAPAN DE CACAHUATE');
      const c = el().querySelector('#rv-sus-conteo') as HTMLInputElement;
      expect(c.value).toBe(''); // nace vacía, como cualquier conteo
      c.value = '1'; c.dispatchEvent(new Event('input')); fix.detectChanges();
      c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); fix.detectChanges();
      buscar('maga'); teclear('0');
      clic('Terminar y seguir con el siguiente');
      const cuerpo = api.finish.mock.calls[0][1];
      expect(cuerpo.lines[1]).toMatchObject({ key: 'l2', final: 2, counted: 2 });
      expect(cuerpo.substitutes).toEqual([{ for_key: 'l2', product_id: 'p-otro', quantity: 1, qty_unit: 'PAQ', qty_factor: 20, identified_by: 'busqueda' }]);
    });

    it('NEGATIVO: el borrado sin copia no ofrece cambiarlo ni quedarse con lo de más', async () => {
      await montar();
      await abrir();
      buscar('maga'); teclear('1'); // no puede volver al pedido: lo que llegue se devuelve
      expect(boton('Cambiar por otro producto')).toBeUndefined();
      expect(boton('Se queda con lo de más')).toBeUndefined();
    });
  });

  describe('[MCP.18] el porqué de lo que la caja no cobra', () => {
    const radio = (t: string): HTMLButtonElement =>
      Array.from(el().querySelectorAll('[role="radio"]')).find((b) => (b.textContent ?? '').includes(t)) as HTMLButtonElement;
    /** La PALETA venía completa según el surtidor (1 de 1) y la caja no la encuentra: eso lo decide la caja. */
    async function sinPaleta(): Promise<void> {
      await montar();
      await abrir();
      buscar('44340'); teclear('0');
      clic('No hay');                    // PALETA: la caja deja 0 de 1 surtido
      buscar('mazapan'); teclear('3');   // MAZAPÁN: el surtidor trajo lo que faltó
      buscar('maga'); teclear('0');      // SALSA: ya venía quitada del surtido
    }

    it('sólo lo que la CAJA deja por debajo de lo surtido pide motivo, con «No venía en el carrito» ya marcado', async () => {
      await sinPaleta();
      expect(texto()).toContain('Pedido revisado');
      const grupos = Array.from(el().querySelectorAll('.rv-motivo')).map((g) => g.querySelector('b')?.textContent);
      // Negativa: la SALSA ya faltaba al surtir (tiene el motivo del surtidor), no se le pregunta a la caja.
      expect(grupos).toEqual(['PALETA PAYASO GRANDE']);
      expect(radio('No venía en el carrito').getAttribute('aria-checked')).toBe('true');
      clic('Terminar y seguir con el siguiente');
      expect(api.finish).toHaveBeenCalledWith('o-carm', { lines: [
        { key: 'l1', final: 0, counted: 0, identified_by: 'no_vino', reason: 'no_venia' }, CIERRE[1], CIERRE[2],
      ] });
    });

    it('elegir otro motivo viaja al terminar', async () => {
      await sinPaleta();
      radio('Lo pidió quitar el vendedor o el cliente').click();
      fix.detectChanges();
      clic('Terminar y seguir con el siguiente');
      expect(api.finish.mock.calls[0][1].lines[0]).toEqual({ key: 'l1', final: 0, counted: 0, identified_by: 'no_vino', reason: 'lo_pidio_quitar' });
    });

    it('negativa: «Otro motivo» sin escribir no deja terminar', async () => {
      await sinPaleta();
      radio('Otro motivo').click();
      fix.detectChanges();
      expect(texto()).toContain('Con «Otro motivo» escribe cuál fue.');
      expect(boton('Terminar y seguir con el siguiente')?.disabled).toBe(true);
      boton('Terminar y seguir con el siguiente')?.click();
      expect(api.finish).not.toHaveBeenCalled();
    });

    it('la caja ve por qué cambió el pedido antes de llegarle (vendedora y surtidor)', async () => {
      await montar(() => ({ ...DETALLE(), justifications: [
        { actor: 'seller', action: 'reopened', by_name: 'Vendedor Prueba', at: '2026-10-29T15:00:00.000Z', product_name: null, detail: null, reason: null },
        { actor: 'picker', action: 'removed', by_name: 'Surtidor Prueba', at: '2026-10-29T16:00:00.000Z', product_name: 'SALSA MAGA', detail: '1 CJA', reason: 'Dañado o caducado' },
      ] }));
      await abrir();
      expect(texto()).toContain('Corrigió el pedido. Motivo: Sin motivo registrado');
      expect(texto()).toContain('Surtidor · Surtidor Prueba');
      expect(texto()).toContain('Quitó SALSA MAGA (1 CJA). Motivo: Dañado o caducado');
    });
  });

  it('contar menos de lo pedido lo vuelve faltante, y ya contado aparece «No hay»', async () => {
    await montar();
    await abrir();
    buscar('44340');
    expect(texto()).toContain('¿Cuántos vienen?');
    teclear('0');
    expect(texto()).toContain('Se pidieron 1 y contaste 0');
    expect(boton('No hay')).toBeDefined();
  });

  it('«← Anterior» deshace el último conteo', async () => {
    await montar();
    await abrir();
    expect(boton('Anterior')).toBeUndefined();
    buscar('44340'); teclear('1');
    clic('Anterior');
    expect(texto()).toContain('Producto 1 de 3');
    expect(texto()).toContain('Deben ser 1 caja');
  });

  it('[MCP.10.2] tocar en la lista el producto que se tiene en la mano lo identifica y pide la cantidad', async () => {
    await montar();
    await abrir();
    expect(enGrande()).toContain('PALETA PAYASO GRANDE');
    expect(texto()).toContain('Por revisar · 2');
    expect(texto()).toContain('o tócalo aquí');
    // El mazapán viene arriba en el carrito: la cajera lo toca aunque sea el 2º del pedido.
    clic('MAZAPAN GIGANTE 50 G');
    expect(enGrande()).toContain('MAZAPAN GIGANTE 50 G');
    expect(casilla()?.value).toBe('');
    teclear('3');
    // Resuelto lo tocado, vuelve al primero pendiente.
    expect(enGrande()).toContain('PALETA PAYASO GRANDE');
    expect(texto()).toContain('Producto 2 de 3');
    // «Anterior» regresa a ESE producto, no al primero de la lista.
    clic('Anterior');
    expect(enGrande()).toContain('MAZAPAN GIGANTE 50 G');
    buscar('mazapan'); teclear('3');
    buscar('44340'); teclear('1');
    // NEGATIVO: lo ya contado no se puede tocar (se corrige con «Anterior»).
    expect(boton('PALETA PAYASO GRANDE')).toBeUndefined();
    expect(boton('MAZAPAN GIGANTE 50 G')).toBeUndefined();
    expect(enGrande()).toContain('SALSA MAGA');
    expect(texto()).not.toContain('Por revisar ·');
    expect(texto()).toContain('Ya revisados · 2');
    // Sin códigos de Kepler se DECLARA: se busca por SKU o nombre.
    expect(texto()).toContain('No se pudieron leer los códigos de Kepler');
    expect(campoLector()).not.toBeNull();
  });

  it('[MCP.38] la nota del vendedor se lee al abrir el pedido, en una línea arriba de los productos', async () => {
    await montar(() => ({ ...DETALLE(), order: fila({ instructions: 'Paga con transferencia' }) }));
    await abrir();
    const nota = el().querySelector('.rv-nota');
    expect(nota?.textContent?.replace(/\s+/g, ' ')).toContain('Nota del vendedor: Paga con transferencia');
    expect(nota?.getAttribute('role')).toBe('note');
    expect(texto()).toContain('PALETA PAYASO GRANDE');
  });

  it('[MCP.38] NEGATIVA: un pedido sin nota no pinta la línea ni la etiqueta', async () => {
    await montar();
    expect(texto()).not.toContain('Con nota del vendedor');
    await abrir();
    expect(el().querySelector('.rv-nota')).toBeNull();
    expect(texto()).not.toContain('Nota del vendedor');
  });

  it('[MCP.38] en la lista, sólo el pedido que trae nota dice «Con nota del vendedor» (el texto, al abrirlo)', async () => {
    await montar();
    fix.componentInstance.bandeja.set({
      ...BANDEJA(),
      data: [fila(), fila({ order_id: 'o-nota', code: 'PD-2026-00141', customer_name: 'TIENDA CON NOTA', instructions: 'Dejar en la bodega de atrás' })],
    });
    fix.detectChanges();
    expect(boton('TIENDA CON NOTA')?.textContent).toContain('Con nota del vendedor');
    expect(boton('ABARROTES CARMELITA')?.textContent).not.toContain('Con nota del vendedor');
    expect(texto()).not.toContain('Dejar en la bodega de atrás');
  });

  it('[MCP.10.3] sin límites: por SKU, por nombre (filtra la lista y lo dice) y lo de otro pedido lo encuentra y lo abre', async () => {
    await montar();
    api.search.mockImplementation((q: string) => of({ q, truncated: false, data: [
      { order_id: 'o-lupi', code: 'PD-2026-00140', customer_name: 'MISCELANEA LUPITA', seller_name: 'Vendedor PH', product_name: 'CHICLE MOTITA', sku: '55555', match: 'nombre' },
    ] }));
    await abrir();
    const escribir = (t: string): void => { const c = campoLector(); c.value = t; c.dispatchEvent(new Event('input')); fix.detectChanges(); };

    // [MCP.42] El SKU identifica y pide la cantidad (ya no lo da por bueno). «Cancelar» regresa sin contar nada.
    buscar('44340');
    expect(texto()).toContain('PALETA PAYASO GRANDE: escribe cuántos vienen');
    expect(casilla()).not.toBeNull();
    clic('Cancelar');
    expect(casilla()).toBeNull();
    expect(texto()).toContain('Producto 1 de 3');

    // Parte del nombre filtra «Por revisar» mientras se escribe, y lo DICE («1 de 2»).
    escribir('maga');
    expect(texto()).toContain('Por revisar · 1 de 2');
    expect(texto()).toContain('Coinciden con «maga»');
    expect(boton('MAZAPAN GIGANTE 50 G')).toBeUndefined();
    clic('Ver todos');
    expect(texto()).toContain('Por revisar · 2');
    expect(boton('MAZAPAN GIGANTE 50 G')).toBeDefined();
    buscar('maga');
    expect(enGrande()).toContain('SALSA MAGA');
    expect(casilla()).not.toBeNull();

    // Lo que no es de este pedido se busca en los otros por revisar y se puede abrir desde ahí.
    buscar('chicle');
    expect(api.search).toHaveBeenCalledWith('chicle');
    expect(texto()).toContain('«chicle» no es de este pedido');
    (el().querySelector('.rv-hit') as HTMLButtonElement).click();
    await fix.whenStable();
    fix.detectChanges();
    expect(api.detail).toHaveBeenLastCalledWith('o-lupi');
  });

  it('[MCP.42] con lector: escanear identifica y pide la cantidad; lo ya contado y lo ajeno se avisan', async () => {
    await montar(() => {
      const d = DETALLE();
      d.lines[0].codes = [{ code: '7501000044340', factor: 1 }, { code: 'C44340', factor: 24 }];
      d.lines[1].codes = [{ code: '7502000000050', factor: 20 }];
      d.lines[2].codes = [];
      return d;
    });
    await abrir();
    expect(texto()).toContain('Escanéalo o escríbelo arriba');
    expect(texto()).toContain('Escanéalo o escribe su SKU, y luego cuántos vienen');
    expect(boton('Marcar bien a mano')).toBeUndefined();

    // La PIEZA de la paleta (pedido de 1 caja de 24) la identifica; NO da la caja por buena sin contarla.
    buscar('7501000044340');
    expect(texto()).toContain('Producto 1 de 3');
    expect(texto()).not.toContain('Ya revisados');
    expect(campoLector().value).toBe('');
    teclear('1');
    expect(texto()).toContain('Producto 2 de 3');
    expect(texto()).toContain('Ya revisados · 1');

    buscar('C44340');
    expect(texto()).toContain('ya lo revisaste');

    buscar('999');
    expect(api.search).toHaveBeenCalledWith('999');
    expect(texto()).toContain('«999» no está en este pedido ni en los otros por revisar');
    expect(texto()).toContain('Producto 2 de 3');
  });

  it('[MCP.33] la etiqueta de un pedido (QR o barras) lo abre desde la lista; lo que no está se dice', async () => {
    await montar();
    const campo = el().querySelector('#rv-etq-in') as HTMLInputElement;
    expect(campo).not.toBeNull();
    const leer = (t: string): void => { campo.value = t; campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); fix.detectChanges(); };
    leer('992026000999');
    expect(texto()).toContain('PD-2026-00999 no está en los pedidos por revisar de tu sucursal');
    leer('gomitas');
    expect(texto()).toContain('«gomitas» no es la etiqueta de un pedido');
    expect(campo.value).toBe('');
    leer('992026000140');
    await fix.whenStable();
    fix.detectChanges();
    expect(api.detail).toHaveBeenLastCalledWith('o-lupi');
  });

  it('[MCP.33] dentro de un pedido, la etiqueta de OTRO pedido lo abre; la del mismo, lo dice', async () => {
    await montar();
    await abrir();
    buscar('PD-2026-00138');
    expect(texto()).toContain('Ya estás en el pedido PD-2026-00138');
    expect(api.search).not.toHaveBeenCalled();
    buscar("PD'2026'00140");
    await fix.whenStable();
    fix.detectChanges();
    expect(api.detail).toHaveBeenLastCalledWith('o-lupi');
  });

  it('[MCP.32] «Etiqueta» del pedido de la Suite; sin códigos se busca por SKU o nombre (ya no hay «Marcar bien a mano»)', async () => {
    await montar();
    await abrir();
    expect(boton('Etiqueta')).toBeDefined();
    expect(texto()).toContain('No se pudieron leer los códigos de Kepler. Escribe su SKU o búscalo, y luego cuántos vienen.');
    expect(boton('Marcar bien a mano')).toBeUndefined();
  });

  it('se puede cambiar a otro pedido por revisar', async () => {
    await montar();
    await abrir();
    expect(boton('MISCELANEA LUPITA')).toBeDefined();
    expect(boton('TIENDA YA REVISADA')).toBeUndefined();
  });

  it('si el servidor rechaza el cierre se dice y la revisión NO se pierde', async () => {
    await montar();
    await abrir();
    api.finish.mockReturnValueOnce(throwError(() => ({ error: { message: 'Este pedido ya lo revisó María Cajera a las 10:00.' } })));
    revisarTodo();
    clic('Terminar y seguir con el siguiente');
    expect(texto()).toContain('Pedido revisado');
    expect(boton('Terminar y seguir con el siguiente')?.disabled).toBe(false);
  });

  it('[GP.RF.42] un cierre aceptado no reporta nada', async () => {
    await montar();
    await abrir();
    revisarTodo();
    clic('Terminar y seguir con el siguiente');
    expect(api.finish).toHaveBeenCalledTimes(1);
    expect(uso.reportarIncidente).not.toHaveBeenCalled();
  });

  it('[GP.RF.42] un cierre rechazado deja su motivo en el canal de incidentes', async () => {
    await montar();
    await abrir();
    api.finish.mockReturnValueOnce(throwError(() => ({ status: 409, error: { message: 'Este pedido ya lo revisó María Cajera a las 10:00.' } })));
    revisarTodo();
    clic('Terminar y seguir con el siguiente');
    expect(uso.reportarIncidente).toHaveBeenCalledTimes(1);
    const [nombre, props] = uso.reportarIncidente.mock.calls[0];
    expect(nombre).toBe('revision_cierre_rechazado');
    expect(props).toMatchObject({
      accion: 'revisar_terminar',
      status: 409,
      motivo: 'Este pedido ya lo revisó María Cajera a las 10:00.',
      order_id: 'o-carm',
      renglones: DETALLE().lines.length,
      retomado: false,
    });
    expect(typeof props.bajados).toBe('number');
    expect(props.minutos_abierto).toBe(0);
  });

  it('⭐ [GP.RF.46] el 409 de un pedido que SÍ quedó revisado: relee, lo dice y sigue (no deja a la caja tocando otra vez)', async () => {
    await montar();
    await abrir();
    api.finish.mockReturnValueOnce(throwError(() => ({ status: 409, error: { message: 'Este pedido ya lo revisó María Cajera a las 10:00.' } })));
    const d = DETALLE();
    api.detail.mockReturnValueOnce(of({ ...d, order: { ...d.order, state: 'revisado', reviewed: { user_id: 'c1', name: 'María Cajera', at: '2026-11-20T16:30:00.000Z' } } }));
    const antes = api.detail.mock.calls.length;
    revisarTodo();
    clic('Terminar y seguir con el siguiente');
    expect(api.detail.mock.calls.length).toBeGreaterThan(antes);
    expect(uso.reportarIncidente.mock.calls[0][1]).toMatchObject({ status: 409, ya_guardado: true });
    expect(el().textContent?.replace(/\s+/g, ' ')).toContain('ya está revisado: lo revisó María Cajera a las 10:30.');
  });

  it('NEGATIVA [GP.RF.46]: un 422 no relee (es un error de lo capturado, no un cierre que quizá se guardó)', async () => {
    await montar();
    await abrir();
    api.finish.mockReturnValueOnce(throwError(() => ({ status: 422, error: { message: 'Falta el motivo' } })));
    const antes = api.detail.mock.calls.length;
    revisarTodo();
    clic('Terminar y seguir con el siguiente');
    expect(api.detail.mock.calls.length).toBe(antes);
    expect(uso.reportarIncidente.mock.calls[0][1]).not.toHaveProperty('ya_guardado');
  });

  it('un error al cargar la lista se muestra como error, no como «no hay pedidos»', async () => {
    await montar();
    api.inbox.mockReturnValueOnce(throwError(() => ({ error: { message: 'boom' } })));
    fix.componentInstance.bandeja.set(null);
    fix.componentInstance.cargar();
    fix.detectChanges();
    expect(texto()).not.toContain('No hay pedidos por revisar');
    expect(texto()).toContain('boom');
  });
});

/**
 * `[MCP.40.3.1]` «Cobrar en Kepler» sólo se ofrece en un pedido YA revisado y a quien tiene la clave explícita: el servidor
 * va sin god-mode, así que un administrador sin la clave no ve un panel que le contestaría 403.
 */
describe('AlmacenRevisionPreventaComponent · cobrar en Kepler (MCP.40.3.1)', () => {
  let fix: ComponentFixture<AlmacenRevisionPreventaComponent>;
  let previas: string[];

  async function montar(claves: Record<string, boolean>, admin: boolean, estado: 'revisado' | 'por_revisar'): Promise<void> {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    previas = [];
    const { PermissionsService } = await import('../../../core/services/permissions.service');
    const { AlmacenPreventaService } = await import('../almacen-preventa.service');
    const pedido = estado === 'revisado'
      ? fila({ state: 'revisado', reviewed: { user_id: 'c1', name: 'María Cajera', at: '2026-10-29T15:00:00.000Z' } })
      : fila();
    await TestBed.configureTestingModule({
      imports: [AlmacenRevisionPreventaComponent],
      providers: [
        provideRouter([]),
        { provide: PresaleReviewService, useValue: {
          inbox: () => of(BANDEJA()), detail: () => of({ ...DETALLE(), order: pedido }), finish: vi.fn(), search: vi.fn(),
        } },
        { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn() } },
        // `has` deja pasar al administrador (god-mode); `hasExplicit` no: la pantalla tiene que usar el segundo.
        { provide: PermissionsService, useValue: { has: (k: string) => admin || claves[k] === true, hasExplicit: (k: string) => claves[k] === true } },
        { provide: AlmacenPreventaService, useValue: {
          keplerTicketPreview: (id: string) => {
            previas.push(id);
            return of({ order_id: id, order_code: 'PD-2026-00138', can_write: false, reasons: ['La caja 4 no está abierta en Kepler'], branch: '01', register: 4, opening: null, linked_document: null, lines: [], total_with_taxes: 0 });
          },
          keplerTicketCharge: vi.fn(),
        } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenRevisionPreventaComponent);
    fix.detectChanges();
    await fix.whenStable();
    await TestBed.inject(Router).navigate([], { queryParams: { pedido: 'o-carm' } });
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }
  const hayPanel = (): boolean => !!(fix.nativeElement as HTMLElement).querySelector('app-cobrar-kepler');

  afterEach(() => TestBed.resetTestingModule());

  it('con la clave, el pedido revisado trae el panel y pregunta por ESE pedido', async () => {
    await montar({ PREVENTA_COBRAR_EN_KEPLER: true }, false, 'revisado');
    expect(hayPanel()).toBe(true);
    expect(previas).toEqual(['o-carm']);
    expect((fix.nativeElement as HTMLElement).textContent).toContain('La caja 4 no está abierta en Kepler');
  });

  it('NEGATIVA: un administrador sin la clave no ve el panel ni pregunta al servidor', async () => {
    await montar({}, true, 'revisado');
    expect(hayPanel()).toBe(false);
    expect(previas).toEqual([]);
  });

  it('un pedido sin revisar no ofrece cobrar, aunque se tenga la clave', async () => {
    await montar({ PREVENTA_COBRAR_EN_KEPLER: true }, false, 'por_revisar');
    expect(hayPanel()).toBe(false);
    expect(previas).toEqual([]);
  });
});
