import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { AndenValeEnCurso, ErpOrderMatch, ErpPendingMenu } from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { environment } from '../../../../environments/environment';
import { AndenComponent } from './anden.component';
import { AndenDraftService } from './anden-draft.service';
import { ANDEN_STORE, MemoriaAndenStore } from './anden-offline.store';

/**
 * `[PQ.190]` El Andén entero donde los traspasos se reciben por carga: se entra a la carga por los tres caminos (la
 * sucursal, el folio a mano e «Incompletos») y por ninguno se abre, ni se baja al equipo, un vale de los suyos: su detalle
 * dice lo que se embarcó, y la carga se cuenta a ciegas (DT11).
 */
const R = `${environment.apiUrl}/commercial/receiving`;
const WH = '22222222-2222-2222-2222-222222222222';
const menu: ErpPendingMenu = {
  alcance: 'listed',
  sucursales: [{
    sucursal: '07', warehouse_id: WH, warehouse_code: '07', warehouse_name: 'Morelia Madero', by_load: true,
    pendientes: 1, compras: 0, anteriores: 0, traspasos: 1, ultimo: '2026-12-14', sin_almacen: false,
  }],
};
const embarque: ErpOrderMatch = {
  sucursal: '08', folio: '0001597', serie: 2, receipt_date: '2026-12-14', proveedor_code: null, proveedor_nombre: 'MORELIA ABASTOS',
  monto: 10670.88, warehouse_id: WH, warehouse_code: '07', warehouse_name: 'Morelia Madero', line_count: 31, service_count: 0,
  origin: { kind: 'transfer', isCedis: false, label: 'Traspaso', name: 'Morelia Abastos' },
  tipo: 'traspaso', fuente: 'embarque', recibido_kepler: null, dias_en_camino: 1, by_load: true,
};
const aMedias: AndenValeEnCurso = {
  id: '11111111-1111-1111-1111-111111111111', folio: 'VE-2026-00900', source_kind: 'erp_transfer', documento: 'Embarque 0001597',
  warehouse_id: WH, warehouse_code: '07', warehouse_name: 'Morelia Madero',
  origin: { kind: 'transfer', isCedis: false, label: 'Traspaso', name: 'Morelia Abastos' },
  renglones: 31, por_fechar: 31, abierto_por: 'PRUEBA UNO', created_at: '2026-12-15T18:00:00.000Z', load: { warehouse: '07', origin: '08' },
};

describe('[PQ.190] el Andén donde se recibe por carga', () => {
  let fx: ComponentFixture<AndenComponent>;
  let http: HttpTestingController;
  const el = (): HTMLElement => fx.nativeElement;
  const texto = (): string => (el().textContent ?? '').replace(/\s+/g, ' ');
  const respira = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r));
    fx.detectChanges();
    await fx.whenStable();
    fx.detectChanges();
  };
  const tocar = async (sel: string): Promise<void> => { el().querySelector<HTMLButtonElement>(sel)!.click(); await respira(); };
  const responder = async (url: string, cuerpo: unknown, params: Record<string, string> = {}): Promise<void> => {
    const r = http.expectOne((x) => x.url === url && Object.entries(params).every(([k, v]) => x.params.get(k) === v));
    r.flush(cuerpo as never);
    await respira();
  };
  const montar = async (): Promise<void> => {
    TestBed.configureTestingModule({
      imports: [AndenComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { user: signal({ sub: 'ana', permissions: {} }) } },
        { provide: PermissionsService, useValue: { isAdmin: () => false } },
        { provide: ANDEN_STORE, useValue: new MemoriaAndenStore() },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fx = TestBed.createComponent(AndenComponent);
    await respira();
  };
  const alMenu = async (enCurso: AndenValeEnCurso[] = []): Promise<void> => {
    await montar();
    // Edgar, 2026-12-18: el traspaso se recibe desde «Recibir traspaso»; «Dar de alta caducidades» ya sólo trae compras.
    [...el().querySelectorAll<HTMLButtonElement>('button.an-card')].find((b) => b.textContent?.includes('Recibir traspaso'))!.click();
    await respira();
    await responder(`${R}/sessions/en-curso`, enCurso);
    http.expectOne((r) => r.url === `${R}/sessions/erp-pending-branches`).flush(menu);
    await respira();
    for (const r of http.match((x) => /paquete|offline/.test(x.url))) r.flush({ sucursal: '07', generado_en: '2026-12-16T00:00:00Z', vales: [] });
    await respira();
  };

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('la sucursal enseña la carga, no sus embarques ni cuánto traen, y al tocarla pregunta cuáles vienen', async () => {
    await alMenu();
    await tocar('button.su-row');
    http.match((x) => x.url.startsWith(`${R}/sessions`)).forEach((r) => r.flush(/offline/.test(r.request.url) ? { sucursal: '07', generado_en: 'x', vales: [] } : [embarque]));
    await responder(`${R}/loads`, { warehouse_code: '07', warehouse_name: 'Morelia Madero', by_load: true, loads: [{ origin: '08', origin_name: 'Morelia Abastos', since: '2026-12-14', counting: false }] }, { sucursal: '07' });
    expect(texto()).toContain('De Morelia Abastos');
    expect(texto()).not.toContain('0001597');
    expect(texto()).not.toMatch(/10,670|31 renglones/);
    expect(texto()).toContain('1 embarque por recibir');
    await tocar('button.va-row');
    await responder(`${R}/loads/shipments`, { shipments: [{ ref: 'r1', shipment: '0001597', day: '2026-12-14', counting: false }] }, { sucursal: '07', origin: '08' });
    expect(texto()).toContain('¿Cuáles vienen en el camión?');
    expect(texto()).toContain('← Morelia Madero');
    http.expectNone((x) => x.method === 'POST');
  });

  it('⭐ al regresar de recibir, arriba se dice lo que queda y no el número con que se entró', async () => {
    await alMenu();
    const entrar = async (vales: ErpOrderMatch[], loads: unknown[]): Promise<void> => {
      http.match((x) => x.url.startsWith(`${R}/sessions`)).forEach((r) => r.flush(/offline/.test(r.request.url) ? { sucursal: '07', generado_en: 'x', vales: [] } : vales));
      await responder(`${R}/loads`, { warehouse_code: '07', warehouse_name: 'Morelia Madero', by_load: true, loads }, { sucursal: '07' });
    };
    fx.componentInstance.sucursales.update(([b]) => [{ ...b, pendientes: 3 }]);
    await respira();
    await tocar('button.su-row');
    // El que no llegó ya tiene su vale abierto: no viene en la lista de los que faltan por abrir.
    await entrar([], [{ origin: '08', origin_name: 'Morelia Abastos', since: '2026-12-14', counting: false }]);
    expect(texto()).toContain('1 traspaso por recibir');
    fx.componentInstance.volverDeCarga();
    await respira();
    await entrar([], []);
    expect(texto()).toContain('Nada por recibir');
    expect(texto()).not.toContain('3 por recibir');
  });

  it('desde «Incompletos» se entra a la carga, y el detalle de sus vales nunca se baja al equipo', async () => {
    await alMenu([aMedias]);
    expect(texto()).toContain('De Morelia Abastos');
    expect(texto()).not.toContain('faltan');
    http.expectNone((x) => x.url.includes(aMedias.id));
    await tocar('button.ec-row');
    http.expectNone((x) => x.url.includes(aMedias.id));
    http.expectOne((x) => x.url === `${R}/loads/shipments`);
  });

  it('«Incompletos» dice lo que se leyó de esa carga y sigue en este equipo', async () => {
    const op = { tipo: 'leer', uuid: 'u1', ids: [aMedias.id], de: 'Morelia Abastos', intentos: 0, barcode: '1', qty: 1 };
    localStorage.setItem('md.carga-traspaso.ana', JSON.stringify({
      carga: null, cola: [op], porResolver: [{ op: { ...op, uuid: 'u2' }, razon: 'desconocido', texto: 'x', name: null, unit: null },
        { op: { ...op, uuid: 'u3', ids: ['de-otra'] }, razon: 'desconocido', texto: 'x', name: null, unit: null }],
    }));
    await alMenu([aMedias]);
    expect(texto()).toContain('1 por mandar, 1 por resolver');
  });

  it('por el folio a mano también se va a la carga y no se abre el vale', async () => {
    await montar();
    fx.componentInstance.abrirVale(embarque);
    await respira();
    http.expectNone((x) => x.method === 'POST');
    const r = http.expectOne((x) => x.url === `${R}/loads/shipments`);
    expect([r.request.params.get('sucursal'), r.request.params.get('origin')]).toEqual(['07', '08']);
  });

  it('al recargar a media carga se sigue contando, aunque hubiera un vale a medias guardado', async () => {
    localStorage.setItem('md.carga-traspaso.ana', JSON.stringify({
      carga: { session_ids: ['s1', 's2'], warehouse: '07', origin: '08', origin_name: 'Morelia Abastos' }, cola: [], porResolver: [],
    }));
    const borrador = vi.spyOn(AndenDraftService.prototype, 'ultimoAbierto');
    await montar();
    expect(borrador).not.toHaveBeenCalled();
    expect(texto()).toContain('Cargando lo contado…');
    await responder(`${R}/loads/counted`, {
      products: [{ sku: 'A1', name: 'Paleta', by_unit: [{ unit: 'CJA', qty: 3 }], line_qty: 66, line_unit: 'PAQ', last_at: 't' }], last: null,
    });
    expect(texto()).toContain('3 cajas');
    expect(texto()).toContain('= 66 paquetes');
    expect(el().querySelector('.an-hd')).toBeNull();
    borrador.mockRestore();
  });
});
