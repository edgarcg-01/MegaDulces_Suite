import { TestBed } from '@angular/core/testing';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type { OperacionDelReporte, SolicitudDePersona } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { LogisticaPagosPersonasComponent, aPagarDe, avisoDelTotal, ordenarPersonas } from './logistica-pagos-personas.component';

/**
 * `[CML.UN-TOTAL]` — En «Por persona», cada quien tiene UN total (lo que se pide hoy más lo que espera el cierre, la
 * maniobra sin registrar y lo retenido) y un solo aviso sin cifra. La fila de Total suma esa columna. Lo que se pide
 * (`total()`, el encabezado y la solicitud) no cambia. Nombres y montos de prueba, inventados.
 */
const AVISO_POR_CERRAR = 'Tiene viajes por cerrar: se le pagan al cerrarlos.';
const AVISO_MANIOBRA = 'Falta registrar quién cargó: se le paga al registrarlo.';
const AVISO_RETENIDO = 'Tiene viajes que no cuadraron: se le pagan al liberarlos.';

const sol = (x: Partial<SolicitudDePersona>): SolicitudDePersona => ({
  persona_id: 'p', persona: 'PERSONA PRUEBA', roles: ['chofer'], operaciones: 1,
  por_concepto: { comision: 0, viatico: 0, carga: 0 }, total: 0, renglones: [], detalle: [], ...x,
});

describe('[CML.UN-TOTAL] aPagarDe — un solo total por persona', () => {
  it('suma lo que se pide, lo por cerrar, la maniobra por registrar y lo retenido', () => {
    expect(aPagarDe(sol({ total: 200, por_cerrar: 129, maniobra_por_registrar: 5, retenido: 40 }))).toBe(374);
  });

  it('suma en centavos: 0.10 + 0.20 da 0.30 exacto, no 0.30000000000000004', () => {
    expect(aPagarDe(sol({ total: 0.1, por_cerrar: 0.2 }))).toBe(0.3);
  });

  it('lo que no viene (forma de antes, sin los tres opcionales) cuenta como cero', () => {
    expect(aPagarDe(sol({ total: 87.5 }))).toBe(87.5);
  });

  it('PRUEBA NEGATIVA: sin nada que pagar da cero, no NaN', () => {
    expect(aPagarDe(sol({}))).toBe(0);
  });
});

describe('[CML.UN-TOTAL] avisoDelTotal — un solo aviso, sin cifra', () => {
  it('con viajes por cerrar, dice que se pagan al cerrarlos (aunque haya maniobra y retenido)', () => {
    expect(avisoDelTotal({ por_cerrar: 1, maniobra_por_registrar: 5, retenido: 9 })).toBe(AVISO_POR_CERRAR);
  });

  it('con sólo maniobra sin registrar, dice que falta registrar quién cargó', () => {
    expect(avisoDelTotal({ maniobra_por_registrar: 5 })).toBe(AVISO_MANIOBRA);
  });

  it('con sólo lo retenido, dice que no cuadraron y se pagan al liberarlos', () => {
    expect(avisoDelTotal({ retenido: 9 })).toBe(AVISO_RETENIDO);
  });

  it('PRUEBA NEGATIVA: todo pedido, o en cero, no avisa nada', () => {
    expect(avisoDelTotal({})).toBeNull();
    expect(avisoDelTotal({ por_cerrar: 0, maniobra_por_registrar: 0, retenido: 0 })).toBeNull();
  });

  it('el aviso no lleva cifra', () => {
    for (const a of [AVISO_POR_CERRAR, AVISO_MANIOBRA, AVISO_RETENIDO]) expect(a).not.toMatch(/\d|\$/);
  });
});

describe('[CML.UN-TOTAL] «mayor total» ordena por el total de la columna', () => {
  it('quien tiene más por cerrar va antes aunque pida menos hoy', () => {
    const a = sol({ persona_id: 'a', persona: 'A PRUEBA', total: 100 });
    const b = sol({ persona_id: 'b', persona: 'B PRUEBA', total: 50, por_cerrar: 80 });
    expect(ordenarPersonas([a, b], 'total').map((s) => s.persona_id)).toEqual(['b', 'a']);
  });

  it('a igualdad de total, por nombre', () => {
    const a = sol({ persona_id: 'a', persona: 'ZETA PRUEBA', total: 30 });
    const b = sol({ persona_id: 'b', persona: 'ALFA PRUEBA', retenido: 30 });
    expect(ordenarPersonas([a, b], 'total').map((s) => s.persona_id)).toEqual(['b', 'a']);
  });
});

// —— La pantalla montada ——
const CORTE = { desde: '2026-09-24', hasta: '2026-10-07', pago: '2026-10-09' };
const op = (x: Partial<OperacionDelReporte>): OperacionDelReporte => ({
  sucursal: '00', guia: '0000001', fecha: '2026-09-30', paradas: 1, destinos: 'DESTINO PRUEBA', tipo: 'traspaso', chofer_kepler: null,
  importe: 0, shipment_id: 's1', shipment_folio: null, guide_id: 'g1', driver_id: 'd1', helper1_id: null, helper2_id: null,
  departure_time: '06:00', arrival_time: '15:00', overnight: false, cargadores: 1, faltan: [], cajas: 100, tarifa_por_caja: 0.2,
  carga_total: 20, cargador_ids: ['c1'], renglones: [], repartido: 0, sueltos: 0, chofer_kepler_id: null, centro: null, sin_centro: null,
  comision_ruta: { chofer: 129, ayudante: 0, ruta: 'RUTA PRUEBA', sin_tarifa: [] }, ...x,
});
// Un viaje sin cerrar: la comisión de Kepler ($129) queda por cerrar; el viático ($200) y la carga ($20) se piden.
const OPERACIONES: OperacionDelReporte[] = [
  op({
    renglones: [
      { persona_id: 'd1', persona: 'CHOFER PRUEBA', rol: 'chofer', concepto: 'comision', codigo: '054', nombre_concepto: 'COMISION', importe: 129, fuente: 'kepler', calculo: 'TARIFA PRUEBA' },
      { persona_id: 'd1', persona: 'CHOFER PRUEBA', rol: 'chofer', concepto: 'viatico', codigo: '027', nombre_concepto: 'VIATICOS', importe: 200, fuente: 'captura', calculo: 'CALCULO PRUEBA' },
      { persona_id: 'c1', persona: 'CARGADOR PRUEBA', rol: 'cargador', concepto: 'carga', codigo: '054', nombre_concepto: 'COMISION', importe: 20, fuente: 'captura', calculo: 'CALCULO PRUEBA' },
    ],
  }),
];

async function pantalla() {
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
    .flush({ corte: CORTE, operaciones: OPERACIONES, fuera_de_alcance: 0, solo_tiempo_aire: 0, personas: [], leido_at: '2026-10-08T12:00:00.000Z' });
  http.match((r) => r.url.endsWith('/logistics/trip-closure/pagos'))
    .forEach((r) => r.flush({ corte: CORTE, personas: [], pagados_sin_calculo: [], kepler_medido: true, leido_at: '2026-10-08T12:00:00.000Z' }));
  f.detectChanges();
  await f.whenStable();
  const el = f.nativeElement as HTMLElement;
  return { c: f.componentInstance, el };
}

describe('[CML.UN-TOTAL] «Por persona» montada', () => {
  beforeAll(() => registerLocaleData(localeEsMx));

  it('la columna se llama «A pagar»', async () => {
    const { el } = await pantalla();
    const ths = [...el.querySelectorAll('thead th')].map((t) => t.textContent?.trim());
    expect(ths).toContain('A pagar');
    expect(ths).not.toContain('Total a pedir');
  });

  it('la fila del chofer: $329.00 (200 + 129 por cerrar) y un aviso sin cifra, sin renglones «+$»', async () => {
    const { el } = await pantalla();
    const celda = el.querySelector('tbody tr[aria-label="Abrir la solicitud de CHOFER PRUEBA"] td[data-label="A pagar"]');
    expect(celda?.textContent).toContain('$329.00');
    expect(celda?.querySelectorAll('.pp-sub').length).toBe(1);
    expect(celda?.textContent).toContain(AVISO_POR_CERRAR);
    expect(el.querySelector('tbody')?.textContent).not.toContain('+$');
  });

  it('quien ya tiene todo pedido no lleva aviso', async () => {
    const { el } = await pantalla();
    const celda = el.querySelector('tbody tr[aria-label="Abrir la solicitud de CARGADOR PRUEBA"] td[data-label="A pagar"]');
    expect(celda?.textContent).toContain('$20.00');
    expect(celda?.querySelector('.pp-sub')).toBeNull();
  });

  it('la fila de Total suma la columna ($349.00) y cae bajo «A pagar»', async () => {
    const { c, el } = await pantalla();
    expect(c.totalAPagar()).toBe(349);
    const ths = [...el.querySelectorAll('thead th')].map((t) => t.textContent?.trim());
    const tds = [...el.querySelectorAll('tfoot td')];
    expect(tds.length).toBe(ths.length);
    expect(tds[ths.indexOf('A pagar')].textContent).toContain('$349.00');
  });

  it('PRUEBA NEGATIVA: lo que se pide no cambia (total() y el encabezado siguen en $220.00)', async () => {
    const { c, el } = await pantalla();
    expect(c.total()).toBe(220);
    expect(c.porCerrar()).toBe(129);
    expect(el.textContent).toContain('2 personas piden $220.00 en total esta catorcena.');
  });
});
