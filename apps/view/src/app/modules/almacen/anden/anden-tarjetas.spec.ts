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
 * Compras y traspasos, separados en la portada del Andén (Edgar, 2026-12-18): «Recibir compra» se cuadra con su vale y
 * «Recibir traspaso» con su salida. Desde «Recibir traspaso» la sucursal enseña sólo lo que viene de otra sucursal.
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

const compra: ErpOrderMatch = {
  sucursal: '07', folio: '0009911', serie: null, receipt_date: '2026-12-14', proveedor_code: 'P1', proveedor_nombre: 'DULCES DEL NORTE',
  monto: 500, warehouse_id: WH, warehouse_code: '07', warehouse_name: 'Morelia Madero', line_count: 3, service_count: 0,
  origin: null, tipo: 'compra', recibido_kepler: null, dias_en_camino: null,
} as unknown as ErpOrderMatch;

describe('Andén — una tarjeta por acto: Recibir compra y Recibir traspaso', () => {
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


  const boton = (t: string): HTMLButtonElement | undefined =>
    [...el().querySelectorAll<HTMLButtonElement>('button.an-card')].find((b) => (b.textContent ?? '').includes(t));
  const entrarPor = async (tarjeta: string): Promise<void> => {
    await montar();
    boton(tarjeta)!.click();
    await respira();
    await responder(`${R}/sessions/en-curso`, []);
    http.expectOne((r) => r.url === `${R}/sessions/erp-pending-branches`).flush(menu);
    await respira();
    for (const r of http.match((x) => /paquete|offline/.test(x.url))) r.flush({ sucursal: '07', generado_en: '2026-12-16T00:00:00Z', vales: [] });
    await respira();
    await tocar('button.su-row');
    http.match((x) => x.url.startsWith(`${R}/sessions`)).forEach((r) => r.flush(/offline/.test(r.request.url) ? { sucursal: '07', generado_en: 'x', vales: [] } : [embarque, compra]));
    await respira();
    for (const r of http.match((x) => x.url === `${R}/loads`)) r.flush({ warehouse_code: '07', warehouse_name: 'Morelia Madero', by_load: true, loads: [{ origin: '08', origin_name: 'Morelia Abastos', since: '2026-12-14', counting: false }] });
    await respira();
  };

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('la portada dice cada acto y contra qué se cuadra', async () => {
    await montar();
    expect(texto()).toContain('Recibir compra');
    expect(texto()).toContain('se cuadra con su vale');
    expect(texto()).toContain('Recibir traspaso');
    expect(texto()).toContain('se cuadra con su salida');
    expect(texto()).not.toContain('Recibir camión');
  });

  it('⭐ «Recibir traspaso» enseña la carga de quien manda y no los vales de compra', async () => {
    await entrarPor('Recibir traspaso');
    expect(texto()).toContain('De Morelia Abastos');
    expect(texto()).not.toContain('0009911');
    expect(texto()).not.toContain('DULCES DEL NORTE');
    expect(texto()).not.toContain('Compras de hoy');
  });

  it('⭐ «Dar de alta caducidades» enseña las compras y ya no los traspasos', async () => {
    await entrarPor('Dar de alta caducidades');
    expect(texto()).toContain('0009911');
    expect(texto()).not.toContain('De Morelia Abastos');
  });
});
