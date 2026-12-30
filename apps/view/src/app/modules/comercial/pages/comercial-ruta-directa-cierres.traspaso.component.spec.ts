import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { diaDeRuta, type CargaPrevia, type EventoDeRuta } from '@megadulces/contracts/pos/ruta-directa';
import { ComercialRutaDirectaCierresComponent } from './comercial-ruta-directa-cierres.component';

/** `[RD.CAJA.12]` En Padre Hidalgo el camión se carga la tarde anterior: la oficina tiene que ver con qué salió, no «Sin recibir». */
let seq = 0;
const ev = (kind: EventoDeRuta['kind'], payload: Record<string, unknown>): EventoDeRuta =>
  ({ device_id: 'd1', seq: ++seq, kind, occurred_at: '2026-12-29T18:00:00Z', received_at: '2026-12-29T18:05:00Z', warehouse_code: '01', actor: 'VENDE', authorized_by: null, payload });
const dia = (previa: CargaPrevia | null) => diaDeRuta([ev('turno_abierto', {}), ev('ticket_cerrado', { ticket_id: 't', total_con_impuestos: 50, renglones: [] })], 'Ruta 21', previa);
const pintar = (previa: CargaPrevia | null): string => {
  TestBed.configureTestingModule({ imports: [ComercialRutaDirectaCierresComponent], providers: [provideRouter([]),
    { provide: HttpClient, useValue: { get: () => of({ fecha: '2026-12-29', dias: [dia(previa)], generated_at: new Date().toISOString() }) } }] });
  const f = TestBed.createComponent(ComercialRutaDirectaCierresComponent); f.detectChanges();
  return (f.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');
};

describe('[RD.CAJA.12] la carga que se contó antes de salir', () => {
  // La pantalla abre en el día de hoy y sólo pinta la respuesta de ese día: sin fijar el reloj, el 30-dic ya no pintaba el 29.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-29T19:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });

  it('se ve con su traspaso y cuándo se contó, en hora de México, y no se señala', () => {
    const t = pintar({ at: '2026-12-28T23:40:00Z', folio: '0002923', renglones: 70 });
    expect(t).toMatch(/Traspaso 0002923\s?Contado antes de salir, el lun 28, (17:40|05:40)/);
    expect(t).not.toContain('Sin recibir'); expect(t).not.toContain('Vendió sin recibir carga');
  });
  it('sin ella dice que no recibió, y lo señala', () => {
    const t = pintar(null); expect(t).toContain('Sin recibir'); expect(t).toContain('Vendió sin recibir carga');
  });
});
