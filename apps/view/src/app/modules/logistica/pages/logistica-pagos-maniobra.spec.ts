import { TestBed } from '@angular/core/testing';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type { OperacionDelReporte } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { LogisticaPagosPersonasComponent } from './logistica-pagos-personas.component';

/** `[CML.C]` — «Por persona» dice la maniobra que falta registrar, aparte del total a pedir. Datos inventados. */
const CORTE = { desde: '2026-09-24', hasta: '2026-10-07', pago: '2026-10-10' };
const op = (x: Partial<OperacionDelReporte>): OperacionDelReporte => ({
  sucursal: '00', guia: '0000001', fecha: '2026-09-30', paradas: 1, destinos: 'DESTINO PRUEBA', tipo: 'traspaso', chofer_kepler: null,
  importe: 0, shipment_id: null, shipment_folio: null, guide_id: null, driver_id: null, helper1_id: null, helper2_id: null,
  departure_time: null, arrival_time: null, overnight: false, cargadores: 0, faltan: ['horario', 'cargadores'], cajas: 50, tarifa_por_caja: 0.2,
  carga_total: 10, cargador_ids: [], repartido: 0, sueltos: 0, chofer_kepler_id: 'd1', centro: null, sin_centro: null,
  comision_ruta: { chofer: 80, ayudante: 0, ruta: 'RUTA PRUEBA', sin_tarifa: [] },
  renglones: [{ persona_id: 'd1', persona: 'CHOFER PRUEBA', rol: 'chofer', concepto: 'comision', codigo: '054', nombre_concepto: 'COMISION', importe: 80, fuente: 'kepler', calculo: 'TARIFA PRUEBA' }],
  ...x,
});
const MANIOBRA: OperacionDelReporte['maniobra_por_registrar'] = {
  persona_id: 'd1', persona: 'CHOFER PRUEBA', rol: 'chofer', concepto: 'carga', codigo: '054', nombre_concepto: 'COMISION', importe: 5, fuente: 'kepler', calculo: 'CALCULO MANIOBRA',
};

async function pantalla(o: OperacionDelReporte) {
  TestBed.configureTestingModule({
    imports: [LogisticaPagosPersonasComponent],
    providers: [
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { data: {}, queryParamMap: convertToParamMap({}) } } },
      { provide: PermissionsService, useValue: { has: () => false } },
    ],
  });
  const f = TestBed.createComponent(LogisticaPagosPersonasComponent);
  const http = TestBed.inject(HttpTestingController);
  f.detectChanges();
  http.expectOne((r) => r.url.endsWith('/logistics/trip-closure/reporte'))
    .flush({ corte: CORTE, operaciones: [o], fuera_de_alcance: 0, solo_tiempo_aire: 0, personas: [], leido_at: '2026-10-08T12:00:00.000Z' });
  http.match((r) => r.url.endsWith('/logistics/trip-closure/pagos'))
    .forEach((r) => r.flush({ corte: CORTE, personas: [], pagados_sin_calculo: [], kepler_medido: true, leido_at: '2026-10-08T12:00:00.000Z' }));
  f.detectChanges();
  await f.whenStable();
  return { c: f.componentInstance, texto: (f.nativeElement as HTMLElement).textContent ?? '' };
}

describe('[CML.C] maniobra por registrar en «Por persona»', () => {
  beforeAll(() => registerLocaleData(localeEsMx));

  it('se ve junto a lo «por cerrar» y no entra en el total a pedir', async () => {
    const { c, texto } = await pantalla(op({ maniobra_por_registrar: MANIOBRA }));
    // [CML.UN-TOTAL] (ley 16, con permiso del desarrollador): un solo total, $80 por cerrar + $5 de maniobra, y un aviso.
    expect(texto).toContain('$85.00');
    expect(texto).toContain('Tiene viajes por cerrar: se le pagan al cerrarlos.');
    expect(c.total()).toBe(0);
    expect(c.maniobraPorRegistrar()).toBe(5);
    expect(c.porCerrar()).toBe(80);
  });

  it('PRUEBA NEGATIVA: un reporte que no la trae no la inventa', async () => {
    const { c, texto } = await pantalla(op({}));
    expect(texto).not.toContain('maniobra por registrar');
    expect(c.maniobraPorRegistrar()).toBe(0);
  });
});
