import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { of } from 'rxjs';
import { MOTIVO_PEDIDO_REPETIDO, MOTIVO_TOPE_DIARIO, MOTIVO_TRASPASO_NO_EJECUTADO } from '@megadulces/contracts';
import { LoPedidoComponent, agruparSinSalir } from './lo-pedido.component';
import { ComprasService, type RequisitionRow } from './compras.service';
import { PermissionsService } from '../../core/services/permissions.service';

/**
 * `[PQ.198]` «Lo pedido» dice cuántos traspasos aprobados no salieron y por qué (anexo T §12.3, punto 7).
 * El servidor de mentira contesta cada consulta con lo que contestaría el de verdad: la de «sin salir» trae
 * sólo traspasos aprobados sin folio, con su propio total.
 */
const tr = (o: Partial<RequisitionRow>): RequisitionRow => ({
  id: 'id-' + (o.folio ?? 'x'), folio: 'RQ-1', estado: 'approved', source_type: 'branch', total_cost: 100,
  created_at: '2026-12-17T16:00:00Z', approved_at: '2026-12-17T16:00:00Z', warehouse_code: '07', warehouse_name: 'Morelia Madero',
  source_warehouse_code: '04', source_warehouse_name: 'Morelia Abastos', kepler_folio: null, kepler_error: null,
  ...o,
} as RequisitionRow);
const REPETIDO = `${MOTIVO_PEDIDO_REPETIDO}: después de aprobarse, Morelia Abastos tiene el pedido 0001234 (2026-12-17 10:05) para esta sucursal con 2 de sus 9 producto(s) (70056). No se manda para no pedirlo dos veces; si de verdad falta, «Mandar de todos modos».`;
const TOPE = `${MOTIVO_TOPE_DIARIO} 04 alcanzado: 5 de 5 pedidos de traspaso hoy`;
const CERRADO = `${MOTIVO_TRASPASO_NO_EJECUTADO}: Compras lo aprobó el 15/12/26 10:00 y no salió antes de terminar el día siguiente. Se cerró solo (DT39); si hace falta, se vuelve a pedir.`;

function montar(opts: { sinSalir?: RequisitionRow[]; sinSalirTotal?: number; todo?: RequisitionRow[] }) {
  const api = {
    listRequisitions: vi.fn((q: { estado?: string; source_type?: string; kepler?: string }) => {
      if (q.kepler === 'sin_documento') {
        const rows = opts.sinSalir ?? [];
        return of({ total: opts.sinSalirTotal ?? rows.length, page: 1, pageSize: 200, resumen: [], rows });
      }
      if (q.estado) return of({ total: 0, page: 1, pageSize: 200, resumen: [], rows: [] });
      const rows = q.source_type === 'supplier' ? [] : (opts.todo ?? []);
      return of({ total: rows.length, page: 1, pageSize: 100, resumen: [], rows });
    }),
    bulkRequisiciones: vi.fn(() => of({ pedidas: 3, hechas: 3, ok: ['a', 'b', 'c'], fallas: [] })),
    getRequisition: vi.fn(() => of({ id: 'x', lines: [] })),
    openPurchaseOrderDetail: vi.fn(() => of(null)),
  };
  const perms = { isAdmin: () => false, has: (p: string) => p === 'COMPRAS_REQUISICIONES_VER' || p === 'COMPRAS_REQUISICIONES_AUTORIZAR' };
  TestBed.configureTestingModule({
    imports: [LoPedidoComponent],
    providers: [provideRouter([]), MessageService, { provide: ComprasService, useValue: api }, { provide: PermissionsService, useValue: perms }],
  });
  const f = TestBed.createComponent(LoPedidoComponent);
  f.componentInstance.abierto.set(true);
  f.detectChanges();
  return { f, c: f.componentInstance, api, el: f.nativeElement as HTMLElement, toast: TestBed.inject(MessageService) };
}

describe('[PQ.198] agruparSinSalir', () => {
  it('por causa, primero lo que pide decisión; los folios sólo donde hay que abrir la ficha', () => {
    const rows = [
      tr({ folio: 'RQ-1', kepler_error: TOPE }),
      tr({ folio: 'RQ-2', kepler_error: REPETIDO }),
      tr({ folio: 'RQ-3', kepler_error: TOPE, source_warehouse_code: '00', source_warehouse_name: 'CEDIS' }),
      tr({ folio: 'RQ-4', kepler_error: TOPE }),
      tr({ folio: 'RQ-5' }),
    ];
    const g = agruparSinSalir(rows);
    expect(g.map((x) => [x.causa, x.n])).toEqual([['repetido', 1], ['tope', 3], ['por_enviar', 1]]);
    expect(g[0].folios.map((f) => f.folio)).toEqual(['RQ-2']);
    expect(g[0].pideDecision).toBe(true);
    // el tope, por quien surte y de más a menos; sin folios
    expect(g[1].porSurte).toBe('Morelia Abastos 2 · CEDIS 1');
    expect(g[1].folios).toEqual([]);
    expect(g[2].porSurte).toBe('');
  });

  it('a lo más 5 folios, y dice cuántos más', () => {
    const rows = Array.from({ length: 7 }, (_, i) => tr({ folio: `RQ-${i}`, kepler_error: 'Kepler no conoce el producto 70056' }));
    const [g] = agruparSinSalir(rows);
    expect(g.causa).toBe('error');
    expect(g.folios).toHaveLength(5);
    expect(g.masFolios).toBe(2);
  });

  it('NEGATIVA: sin traspasos detenidos no hay grupos (ni uno en cero)', () => {
    expect(agruparSinSalir([])).toEqual([]);
  });
});

describe('[PQ.198] «Lo pedido» — traspasos aprobados sin salir', () => {
  it('la sección dice cuántos y por qué, y lleva a la lista ya filtrada', () => {
    const { el, api } = montar({ sinSalir: [tr({ folio: 'RQ-2', kepler_error: REPETIDO }), tr({ folio: 'RQ-1', kepler_error: TOPE })] });
    expect(api.listRequisitions).toHaveBeenCalledWith({ source_type: 'branch', kepler: 'sin_documento', pageSize: 200 });
    // ⭐ Sin nada por aprobar ni reciente, la ventana no dice «Todavía no hay nada pedido»: la sección
    // quedaba escondida detrás del vacío (lo encontró esta prueba al escribirla).
    expect(el.textContent).not.toContain('Todavía no hay nada pedido');
    const sec = el.querySelector('section[aria-labelledby="lp-sin-salir-h"]') as HTMLElement;
    expect(sec.textContent).toContain('Traspasos aprobados sin salir · 2');
    expect(sec.textContent).toContain('quien surte ya tiene un pedido con estos productos');
    expect(sec.textContent).toContain('Morelia Abastos 1');
    expect(sec.textContent).toContain('se cierran solos al terminar el día siguiente');
    const ver = [...sec.querySelectorAll('a')].find((a) => a.textContent?.includes('Ver los 2'))!;
    expect(ver.getAttribute('href')).toContain('kepler=sin_documento');
    expect(ver.getAttribute('href')).toContain('tab=traspasos');
    // el folio que pide decisión abre su ficha
    const folio = [...sec.querySelectorAll('a')].find((a) => a.textContent?.trim() === 'RQ-2')!;
    expect(folio.getAttribute('href')).toBe('/compras/requisiciones/id-RQ-2');
  });

  it('NEGATIVA: sin traspasos detenidos la sección no aparece', () => {
    const { el } = montar({ todo: [tr({ folio: 'RQ-9', kepler_folio: '0000077' })] });
    expect(el.querySelector('section[aria-labelledby="lp-sin-salir-h"]')).toBeNull();
    expect(el.textContent).not.toContain('sin salir');
  });

  it('el tope de 200 se dice: las causas cuentan los que se trajeron, no todos', () => {
    const { el } = montar({ sinSalir: [tr({ folio: 'RQ-1', kepler_error: TOPE })], sinSalirTotal: 250 });
    expect(el.textContent).toContain('Traspasos aprobados sin salir · 250');
    expect(el.textContent).toContain('Se cuentan por causa 1 de 250');
  });

  it('al aprobar, el aviso no promete «en camino»: dice que se están mandando', () => {
    const { c, toast } = montar({});
    const add = vi.spyOn(toast, 'add');
    c.aprobar([tr({ id: 'a', estado: 'pending_approval' }), tr({ id: 'b', estado: 'pending_approval' }), tr({ id: 'c', source_type: 'supplier', estado: 'pending_approval' })]);
    const msg = add.mock.calls[0][0];
    expect(msg.summary).toBe('3 aprobada(s): se están mandando a Kepler. Lo que no salga aparece aquí, con su motivo');
    expect(msg.summary).not.toContain('en camino');
    expect(msg.summary).not.toContain('salen cuando');
  });
});

describe('[PQ.198] «Lo pedido» — la fila del traspaso', () => {
  it('lo que cerró el sistema dice «No salió», no «Cancelada», y no va en rojo', () => {
    const { c } = montar({});
    const cerrado = tr({ estado: 'cancelled', rejection_reason: CERRADO, kepler_error: TOPE });
    expect(c.estadoFila(cerrado)).toBe('No salió');
    expect(c.enKepler(cerrado)).toBe('Se cerró sin salir: si hace falta, se vuelve a pedir');
    expect(c.malEnKepler(cerrado)).toBe(false);
  });

  it('NEGATIVA: el rechazo de una persona sigue diciendo «Cancelada»', () => {
    const { c } = montar({});
    expect(c.estadoFila(tr({ estado: 'cancelled', rejection_reason: 'No hay existencia en Morelia Abastos' }))).toBe('Cancelada');
  });

  it('lo que espera solo (tope) no va en rojo; lo que pide decisión (repetido), sí', () => {
    const { c } = montar({});
    const tope = tr({ kepler_error: TOPE });
    expect(c.malEnKepler(tope)).toBe(false);
    expect(c.enKepler(tope)).toBe('Morelia Abastos ya recibió hoy los traspasos que permite su tope diario');
    const rep = tr({ kepler_error: REPETIDO });
    expect(c.malEnKepler(rep)).toBe(true);
    expect(c.enKepler(rep)).toBe('Morelia Abastos ya tiene un pedido con estos productos: decide en su ficha');
    // recién aprobado, sin motivo: se está mandando (antes decía «por enviar»)
    expect(c.enKepler(tr({}))).toBe('Se está mandando');
  });

  it('NEGATIVA: una compra con el mismo motivo no se lee como traspaso', () => {
    const { c } = montar({});
    const compra = tr({ source_type: 'supplier', kepler_error: TOPE });
    expect(c.malEnKepler(compra)).toBe(true);
    expect(c.enKepler(compra)).toBe(TOPE);
  });
});
