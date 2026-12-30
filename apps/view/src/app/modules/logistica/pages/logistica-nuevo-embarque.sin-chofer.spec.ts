import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { LogisticaNuevoEmbarqueComponent } from './logistica-nuevo-embarque.component';
import { KeplerTripRow } from '../logistica.service';

/**
 * [EMB.SIN-TRIPULACION] «Nuevo embarque», paso 1: la lista de viajes ya no trae columna de chofer.
 * El embarque nace sin chofer y Logística lo elige en Guías, así que mostrar el que escribió Kepler
 * invitaba a creer que ése es el que queda. Nombres y montos de prueba, inventados.
 */

const fila = (over: Partial<KeplerTripRow> = {}): KeplerTripRow => ({
  sucursal: '06', guia_embarque: '0009001', guia_digital: '06-G0009001', fecha: '2026-12-20',
  paradas: 4, destinos: 2, series: 1, transporte_code: '00099', transporte_descripcion: 'UNIDAD INVENTADA',
  transporte_placas: 'XX-0000-X', chofer_code: '00777', chofer_nombre: 'CHOFER INVENTADO DE KEPLER', chofer_falta: false,
  tipo_etiqueta: 'Entrega a cliente', total: '100.00', vehicle_id: null, vehicle_plate: null,
  destinos_texto: 'DESTINO INVENTADO', tomado_shipment_id: null, tomado_folio: null,
  ...over,
});

function montarCon(rows: KeplerTripRow[]) {
  TestBed.configureTestingModule({
    imports: [LogisticaNuevoEmbarqueComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const f = TestBed.createComponent(LogisticaNuevoEmbarqueComponent);
  const http = TestBed.inject(HttpTestingController);
  f.detectChanges();
  http.expectOne(() => true).flush({ rows, page: 1, limit: 200, total: rows.length });
  f.detectChanges();
  return f.nativeElement as HTMLElement;
}

describe('[EMB.SIN-TRIPULACION] Nuevo embarque: la lista no muestra al chofer de Kepler', () => {
  it('no hay columna «Chofer» en el encabezado ni en las filas', () => {
    const el = montarCon([fila()]);
    const encabezados = [...el.querySelectorAll('thead th')].map((th) => th.textContent!.trim());
    expect(encabezados).not.toContain('Chofer');
    expect(el.querySelector('td[data-label="Chofer"]')).toBeNull();
  });

  it('ni el nombre ni la clave del chofer que escribió Kepler aparecen', () => {
    const el = montarCon([fila()]);
    expect(el.textContent).not.toContain('CHOFER INVENTADO DE KEPLER');
    expect(el.textContent).not.toContain('00777');
  });

  it('control: el resto del viaje sí se pinta (unidad, destino y la acción de tomarlo)', () => {
    const el = montarCon([fila()]);
    const tr = el.querySelector('tbody tr')!;
    expect(tr.textContent).toContain('UNIDAD INVENTADA');
    expect(tr.textContent).toContain('DESTINO INVENTADO');
    expect(tr.querySelector('a[aria-label="Tomar el viaje 06-G0009001"]')).not.toBeNull();
  });
});
