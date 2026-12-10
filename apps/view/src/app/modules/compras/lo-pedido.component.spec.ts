import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { of } from 'rxjs';
import { LoPedidoComponent } from './lo-pedido.component';
import { ComprasService, type RequisitionRow } from './compras.service';
import { PermissionsService } from '../../core/services/permissions.service';

/** `[PQ.28]` «Lo pedido»: lo que salió de Pedido, sin salir de Pedido. */
const fila = (o: Partial<RequisitionRow>): RequisitionRow => ({
  id: 'id-' + (o.folio ?? 'x'), folio: 'RQ-1', estado: 'approved', source_type: 'supplier', total_cost: 1000,
  created_at: '2026-10-29T10:00:00Z', warehouse_code: '00', warehouse_name: 'CEDIS', supplier_name: 'PEPSICO',
  ...o,
} as RequisitionRow);

function montar(opts: { ver?: boolean; autorizar?: boolean; pend?: RequisitionRow[]; todo?: RequisitionRow[]; pendTotal?: number; resumenCompras?: unknown[] | null }) {
  const api = {
    listRequisitions: vi.fn((q: { estado?: string; source_type?: string }) => of({
      total: q.estado ? (opts.pendTotal ?? (opts.pend ?? []).length) : (opts.todo ?? []).length + (opts.pend ?? []).length,
      page: 1, pageSize: 100,
      // `[PQ.31]` La tercera llamada (source_type=supplier) trae el resumen de COMPRAS sobre todas.
      resumen: q.source_type === 'supplier' ? (opts.resumenCompras === undefined ? [] : opts.resumenCompras) : [],
      rows: q.estado ? (opts.pend ?? []) : [...(opts.pend ?? []), ...(opts.todo ?? [])],
    })),
    bulkRequisiciones: vi.fn(() => of({ pedidas: 1, hechas: 1, ok: ['a'], fallas: [] })),
    getRequisition: vi.fn((id: string) => of({ id, lines: [{ id: 'l1', sku: '123', nombre: 'PALETA', destination_warehouse_name: 'CEDIS', final_qty: 4, line_cost: 400 }] })),
    openPurchaseOrderDetail: vi.fn(() => of({ orden: { folio: '0007264', monto: 1000 }, recibido: 0, pct_surtido: 0 })),
  };
  const perms = {
    isAdmin: () => false,
    has: (p: string) => (p === 'COMPRAS_REQUISICIONES_VER' ? opts.ver !== false : p === 'COMPRAS_REQUISICIONES_AUTORIZAR' ? !!opts.autorizar : false),
  };
  TestBed.configureTestingModule({
    imports: [LoPedidoComponent],
    providers: [provideRouter([]), MessageService, { provide: ComprasService, useValue: api }, { provide: PermissionsService, useValue: perms }],
  });
  const f = TestBed.createComponent(LoPedidoComponent);
  f.detectChanges();
  return { f, c: f.componentInstance, api };
}

describe('[PQ.28] Lo pedido', () => {
  it('el botón dice cuántas esperan aprobación', () => {
    const { f } = montar({ pend: [fila({ folio: 'RQ-9', estado: 'pending_approval' })] });
    expect((f.nativeElement as HTMLElement).textContent).toContain('1 por aprobar');
  });

  it('lo de Kepler va ESCRITO: requisición y OC, o el motivo completo', () => {
    const { c } = montar({});
    expect(c.enKepler(fila({ kepler_folio: '0003115', oc_folio: '0007264' }))).toBe('Requisición 0003115 · OC 0007264');
    expect(c.enKepler(fila({ kepler_folio: '0003115' }))).toBe('Requisición 0003115 · sin OC todavía');
    expect(c.enKepler(fila({ kepler_error: 'Kepler (sucursal 08) no tiene al proveedor 168' }))).toContain('proveedor 168');
  });

  it('con permiso de autorizar, «Aprobar todas» manda TODAS las pendientes de un clic', () => {
    const p = [fila({ id: 'a', folio: 'RQ-1', estado: 'pending_approval' }), fila({ id: 'b', folio: 'RQ-2', estado: 'pending_approval' })];
    const { c, api } = montar({ autorizar: true, pend: p });
    c.aprobar(c.porAprobar());
    expect(api.bulkRequisiciones).toHaveBeenCalledWith(['a', 'b'], 'approve');
  });

  it('NEGATIVA: sin permiso de autorizar no hay botón de aprobar (control: con permiso, sí)', () => {
    const con = montar({ autorizar: true, pend: [fila({ estado: 'pending_approval' })] });
    con.c.abrir(); con.f.detectChanges();
    expect(document.body.textContent ?? '').toContain('y enviar a Kepler');
    con.f.destroy(); TestBed.resetTestingModule();
    const sin = montar({ autorizar: false, pend: [fila({ estado: 'pending_approval' })] });
    sin.c.abrir(); sin.f.detectChanges();
    expect(document.body.textContent ?? '').not.toContain('y enviar a Kepler');
    expect(document.body.textContent ?? '').toContain('Las aprueba quien tiene permiso');
  });

  it('NEGATIVA: un pedido de SUCURSAL no se rechaza sin motivo', () => {
    const r = fila({ id: 'z', estado: 'pending_approval', requested_by_branch: true });
    const { c, api } = montar({ autorizar: true, pend: [r] });
    c.motivo = '  ';
    c.rechazar(r);
    expect(api.bulkRequisiciones).not.toHaveBeenCalled();
  });

  // ── `[PQ.31]` Lo que encontró la auditoría del 2026-10-29 ──────────────────────────────────
  it('un traspaso con la escritura APAGADA no es una falla: gris y sin prometer (68 de 100 salían en rojo)', () => {
    const { c } = montar({});
    const apagado = fila({ source_type: 'branch', kepler_folio: null, kepler_error: 'La escritura a Kepler de CEDIS está apagada (falta KEPLER_PUSH_URL_00)' });
    expect(c.keplerApagado(apagado)).toBe(true);
    expect(c.malEnKepler(apagado)).toBe(false);
    expect(c.enKepler(apagado)).toBe('sale cuando se encienda su escritura a Kepler');
    // NEGATIVA: una falla de verdad sigue en rojo y con su motivo completo.
    const falla = fila({ kepler_folio: null, kepler_error: 'Kepler (sucursal 04) no conoce al proveedor CA027' });
    expect(c.malEnKepler(falla)).toBe(true);
    expect(c.enKepler(falla)).toContain('CA027');
  });

  it('⛔ [PQ.85] el freno de duplicados se lee en dos piezas, no en un párrafo de 12 renglones', () => {
    const { c } = montar({});
    const nuevo = fila({ kepler_folio: null, kepler_error: 'No se envió: Kepler ya tiene requisición 0003143 del 04-11 (la mandó la Suite con la RQ-2026-02055), del mismo proveedor en esta sucursal y con productos de esta requisición. Si es la misma compra que la RQ-2026-02055, cancela ésta desde la ficha. Si ésta la reemplaza, cancela aquélla en Kepler y reintenta desde la ficha.' });
    expect(c.enKepler(nuevo)).toBe('Detenida: Kepler ya tiene la requisición 0003143 del 04-11 (la mandó la Suite con la RQ-2026-02055).');
    expect(c.accionKepler(nuevo)).toMatch(/cancela aquélla en Kepler y reintenta/);
    // [PQ.174] la salida es la que escribió el servidor: esa requisición es de otra RQ, no se promete liga
    expect(c.accionKepler(nuevo)).toMatch(/^Si es la misma compra que la RQ-2026-02055, cancela ésta desde la ficha\./);
    expect(c.accionKepler(nuevo)).not.toMatch(/lígala/);
    const libre = fila({ kepler_folio: null, kepler_error: 'No se envió: Kepler ya tiene OC 0001197 del 07-12 (capturada en Kepler), del mismo proveedor en esta sucursal y con productos de esta requisición. Si es la misma compra, lígala a esa OC desde la ficha. Si ésta la reemplaza, cancela aquélla en Kepler y reintenta desde la ficha.' });
    expect(c.accionKepler(libre)).toMatch(/^Si es la misma compra, lígala a esa OC desde la ficha\./);
    // NEGATIVA: el aviso de antes («no hay que hacer nada más») no se repite: se manda a la ficha
    const sinSalida = fila({ kepler_folio: null, kepler_error: 'No se envió: Kepler ya tiene OC 0001197 del 07-12 (capturada en Kepler), del mismo proveedor en esta sucursal y con productos de esta requisición. Si es la misma compra, no hay que hacer nada más.' });
    expect(c.accionKepler(sinSalida)).toBe('Abre la requisición para ver qué la frena y qué hacer.');
    expect(c.malEnKepler(nuevo)).toBe(true);
    // el texto anterior (filas que nadie ha reintentado) también se acorta
    const viejo = fila({ kepler_folio: null, kepler_error: 'No se envió: Kepler ya tiene requisición 0000013 del 30-10 de este proveedor en esta sucursal, con productos de esta requisición, hecha fuera de la Suite. Si es ésta, no hay que hacer nada más; si no, reintenta desde la ficha.' });
    expect(c.enKepler(viejo)).toBe('Detenida: Kepler ya tiene la requisición 0000013 del 30-10.');
    // NEGATIVA: otra falla sigue completa y sin la línea de acción
    const otra = fila({ kepler_folio: null, kepler_error: 'Kepler (sucursal 04) no conoce al proveedor CA027' });
    expect(c.enKepler(otra)).toContain('CA027');
    expect(c.accionKepler(otra)).toBeNull();
    // [PQ.175] ya ligada a su OC (RQ-2026-03755 → 00/0007580): ni «Detenida» ni la línea de acción
    const ligada = fila({ kepler_folio: null, oc_folio: '0007580', kepler_error: 'No se envió: Kepler ya tiene OC 0007580 del 03-12 (capturada en Kepler), del mismo proveedor en esta sucursal y con productos de esta requisición.' });
    expect(c.enKepler(ligada)).toBe('OC 0007580');
    expect(c.accionKepler(ligada)).toBeNull();
    expect(c.malEnKepler(ligada)).toBe(false);
  });

  it('en Kepler el traspaso es un PEDIDO, no una requisición', () => {
    const { c } = montar({});
    expect(c.enKepler(fila({ source_type: 'branch', kepler_folio: '0000077' }))).toBe('Pedido 0000077');
  });

  it('las cifras cuentan COMPRAS y sobre TODAS, no sobre las 100 de la ventana', () => {
    const { c } = montar({
      todo: [fila({ source_type: 'branch', estado: 'approved' }), fila({ estado: 'approved' })],
      resumenCompras: [{ estado: 'approved', n: 3 }, { estado: 'ordered', n: 155 }, { estado: 'received', n: 34 }],
    });
    const v = Object.fromEntries(c.cifras().map((x) => [x.label, x.value]));
    expect(v['Compras aprobadas sin OC']).toBe(3);   // no 2: ni el traspaso ni sólo la ventana
    expect(v['Compras recibidas']).toBe(34);
  });

  it('NEGATIVA: sin resumen del servidor las cifras se DECLARAN no medidas, nunca 0', () => {
    const { c } = montar({ resumenCompras: null });
    const k = c.cifras().find((x) => x.label === 'Compras recibidas')!;
    expect(k.value).toBe('—');
    expect(k.state).toBe('no_medido');
  });

  it('el tope de «por aprobar» se dice: el conteo es del universo, no de las 200 traídas', () => {
    const { c } = montar({ pend: [fila({ estado: 'pending_approval' })], pendTotal: 250 });
    expect(c.totalPorAprobarN()).toBe(250);
  });

  it('el folio abre el detalle AQUÍ (y la OC trae su surtido), no en otra pantalla', () => {
    const r = fila({ id: 'rq1', oc_sucursal: '00', oc_folio: '0007264' });
    const { c, api } = montar({ todo: [r] });
    c.verDetalle(r);
    expect(api.getRequisition).toHaveBeenCalledWith('rq1');
    expect(api.openPurchaseOrderDetail).toHaveBeenCalledWith('00', '0007264');
    expect(c.detalle()?.lines.length).toBe(1);
    c.verDetalle(r);                                  // segundo clic: se cierra
    expect(c.detalleDe()).toBeNull();
  });

  it('NEGATIVA: un traspaso no pide surtido de OC (no tiene)', () => {
    const r = fila({ id: 'tr1', source_type: 'branch', oc_sucursal: '01', oc_folio: '0000077' });
    const { c, api } = montar({ todo: [r] });
    c.verDetalle(r);
    expect(api.openPurchaseOrderDetail).not.toHaveBeenCalled();
  });

  it('[PQ.108] cada fila dice quién la mandó, de qué sucursal es esa persona y a qué hora de México', () => {
    const { c, f } = montar({ todo: [fila({ folio: 'RQ-2026-02505', created_at: '2026-11-11T16:55:00Z', created_by_name: 'Ana Pérez', created_by_warehouse_name: 'Morelia Abastos' })] });
    // 16:55 UTC = 10:55 en México: la hora no es la del equipo que la mira
    expect(c.quien(c.recientes()[0])).toBe('la mandó Ana Pérez, de Morelia Abastos · 11 nov, 10:55');
    c.abrir(); f.detectChanges();
    expect(document.body.textContent ?? '').toContain('la mandó Ana Pérez, de Morelia Abastos');
    // cruce de medianoche: 05:30 UTC del 12 sigue siendo el 11 en México
    expect(c.quien(fila({ created_at: '2026-11-12T05:30:00Z', created_by_name: 'Juan López' }))).toBe('la mandó Juan López · 11 nov, 23:30');
    // NEGATIVA: sin autor se DICE, no se deja en blanco ni se inventa
    expect(c.quien(fila({ created_at: '2026-11-11T16:55:00Z', created_by_name: null }))).toBe('sin autor registrado · 11 nov, 10:55');
  });

  it('NEGATIVA: sin permiso de ver requisiciones, ni se pinta ni se pide nada', () => {
    const { f, api } = montar({ ver: false });
    expect((f.nativeElement as HTMLElement).textContent?.trim()).toBe('');
    expect(api.listRequisitions).not.toHaveBeenCalled();
  });
});

describe('[PQ.127] rechazar TODAS las por aprobar de un golpe', () => {
  afterEach(() => TestBed.resetTestingModule());
  const pend = () => [
    fila({ id: 'a', folio: 'RQ-1', estado: 'pending_approval', source_type: 'branch' }),
    fila({ id: 'b', folio: 'RQ-2', estado: 'pending_approval', source_type: 'branch', requested_by_branch: true }),
    fila({ id: 'c', folio: 'RQ-3', estado: 'pending_approval', source_type: 'supplier' }),
  ];
  const boton = (texto: RegExp) =>
    Array.from(document.body.querySelectorAll('button')).find((b) => texto.test(b.textContent || '')) as HTMLButtonElement | undefined;

  it('con permiso, «Rechazar las N» abre la franja SIN mandar nada, y la franja dice qué se va', () => {
    const { f, c, api } = montar({ autorizar: true, pend: pend() });
    c.abrir(); f.detectChanges();
    const b = boton(/Rechazar las 3/);
    expect(b).toBeDefined();
    b!.click(); f.detectChanges();
    expect(api.bulkRequisiciones).not.toHaveBeenCalled();
    expect(c.rechazandoTodas()).toBe(true);
    const txt = document.body.textContent ?? '';
    expect(txt).toContain('1 compra y 2 traspasos');
    expect(txt).toContain('No toca Kepler');
    expect(txt).toContain('Una la pidió una sucursal');
    expect(boton(/y enviar a Kepler/)).toBeUndefined();            // mientras se confirma, aprobar no compite
  });

  it('NEGATIVA: sin motivo no se manda (siempre lo pide, aunque ninguna sea de sucursal)', () => {
    const { c, api } = montar({ autorizar: true, pend: [fila({ id: 'a', estado: 'pending_approval', source_type: 'branch' })] });
    c.pedirRechazarTodas();
    c.motivoTodas = '   ';
    c.rechazarTodas();
    expect(api.bulkRequisiciones).not.toHaveBeenCalled();
  });

  it('con motivo manda reject con TODAS las que se ven y el motivo limpio, y cierra la franja', () => {
    const { c, api } = montar({ autorizar: true, pend: pend() });
    c.pedirRechazarTodas();
    c.motivoTodas = '  la escritura de traspasos sigue apagada  ';
    c.rechazarTodas();
    expect(api.bulkRequisiciones).toHaveBeenCalledWith(['a', 'b', 'c'], 'reject', 'la escritura de traspasos sigue apagada');
    expect(c.rechazandoTodas()).toBe(false);
  });

  it('si alguna ya tiene folio en Kepler, la franja lo dice (rechazar aquí no la cancela allá)', () => {
    const { c } = montar({ autorizar: true, pend: [fila({ id: 'a', estado: 'pending_approval', kepler_folio: '0000123' }), fila({ id: 'b', estado: 'pending_approval' })] });
    expect(c.notaKeplerPorAprobar()).toContain('1 ya tiene folio en Kepler');
    expect(c.notaKeplerPorAprobar()).not.toContain('No toca Kepler');
  });

  it('NEGATIVA: sin permiso de autorizar no hay «Rechazar las N» (control: con permiso, sí)', () => {
    const sin = montar({ autorizar: false, pend: pend() });
    sin.c.abrir(); sin.f.detectChanges();
    expect(boton(/Rechazar las 3/)).toBeUndefined();
    sin.f.destroy(); TestBed.resetTestingModule();
    const con = montar({ autorizar: true, pend: pend() });
    con.c.abrir(); con.f.detectChanges();
    expect(boton(/Rechazar las 3/)).toBeDefined();
  });

  it('Cancelar no manda nada y devuelve los dos botones', () => {
    const { f, c, api } = montar({ autorizar: true, pend: pend() });
    c.abrir(); f.detectChanges();
    c.pedirRechazarTodas(); f.detectChanges();
    boton(/^\s*Cancelar\s*$/)!.click(); f.detectChanges();
    expect(api.bulkRequisiciones).not.toHaveBeenCalled();
    expect(boton(/Rechazar las 3/)).toBeDefined();
    expect(boton(/y enviar a Kepler/)).toBeDefined();
  });
});
