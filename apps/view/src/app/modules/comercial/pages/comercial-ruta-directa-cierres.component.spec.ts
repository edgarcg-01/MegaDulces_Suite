import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { diaDeRuta, type EventoDeRuta } from '@megadulces/contracts/pos/ruta-directa';
import { ComercialRutaDirectaCierresComponent, textoDeQuien, textoDelCorteDeRuta } from './comercial-ruta-directa-cierres.component';

/** `[RD.CAJA.8]` La pantalla de la oficina con días armados por el contrato, no a mano. */
let seq = 0;
const ev = (device_id: string, kind: EventoDeRuta['kind'], payload: Record<string, unknown>, quien: string | null = null): EventoDeRuta =>
  ({ device_id, seq: ++seq, kind, occurred_at: '2026-12-20T18:00:00Z', received_at: '2026-12-20T18:05:00Z', warehouse_code: '01', actor: 'VENDE', authorized_by: quien, payload });
const carga = (dev: string, subio: number, quien: string | null) => ev(dev, 'carga_recibida', { folio: '9', serie: '', renglones: [{ sku: 'A', producto: 'Paleta', unidad: 'CJA', embarque: 7, subio }] }, quien);
const bien = diaDeRuta([ev('d1', 'turno_abierto', {}), carga('d1', 7, 'SUPER1'), ev('d1', 'ticket_cerrado', { ticket_id: 't', total_con_impuestos: 100.1, renglones: [] }), ev('d1', 'corte', { contado: 100.1, diferencia: 0 }, 'SUPER1')], 'Ruta 21');
const mal = diaDeRuta([ev('d2', 'turno_abierto', { practica: true }), carga('d2', 5, null), ev('d2', 'ticket_cerrado', { ticket_id: 't', total_con_impuestos: 50.2, renglones: [] }), ev('d2', 'corte', { contado: 1, diferencia: -20 }, 'SUPER1')], 'Ruta 22');

describe('[RD.CAJA.8] Cierre de ruta', () => {
  let pedidos: { fecha: string; r: Subject<unknown> }[];
  const montar = (date: string | null = '2026-12-20') => {
    pedidos = [];
    TestBed.configureTestingModule({ imports: [ComercialRutaDirectaCierresComponent], providers: [provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(date ? { date } : {}) } } },
      { provide: HttpClient, useValue: { get: (_u: string, o: { params: { date: string } }) => { const r = new Subject(); pedidos.push({ fecha: o.params.date, r }); return r; } } }] });
    const f = TestBed.createComponent(ComercialRutaDirectaCierresComponent); f.detectChanges();
    return f;
  };
  const responder = (f: ReturnType<typeof montar>, i: number, dias: unknown[]) => { pedidos[i].r.next({ fecha: pedidos[i].fecha, dias, generated_at: new Date().toISOString() }); f.detectChanges(); };
  const texto = (f: ReturnType<typeof montar>) => (f.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');

  it('abre en el día de la dirección, con la ruta que pide revisión arriba y qué revisar', () => {
    const f = montar(); expect(pedidos[0].fecha).toBe('2026-12-20'); responder(f, 0, [bien, mal]);
    const filas = [...f.nativeElement.querySelectorAll('.ci-ruta')].map((b: any) => b.textContent.trim()); expect(filas).toEqual(['Ruta 22', 'Ruta 21']);
    expect(texto(f)).toContain('Faltan $20.00 en el corte'); expect(texto(f)).toContain('Nadie firmó la carga 9'); expect(texto(f)).toContain('Padre Hidalgo');
    expect(f.nativeElement.querySelector('app-metric-strip').textContent.replace(/\s+/g, '')).toContain('Rutasporrevisar1');
  });
  it('⛔ la práctica no se suma con lo real', () => {
    const f = montar(); responder(f, 0, [bien, mal]); expect(f.componentInstance.totales()).toEqual([{ que: 'Venta', vendido: 100.1 }, { que: 'Venta de práctica', vendido: 50.2 }]); expect(texto(f)).not.toContain('150.3');
  });
  it('la ruta se abre a sus movimientos y productos', () => {
    const f = montar(); responder(f, 0, [mal]); (f.nativeElement.querySelector('.ci-ruta') as HTMLElement).click(); f.detectChanges();
    expect(texto(f)).toContain('Firmó nadie'); expect(texto(f)).toContain('Paleta'); expect(texto(f)).toContain('+5');
  });
  it('al cambiar de día, la respuesta tardía del anterior no se pinta', () => {
    const f = montar(); f.componentInstance.mover(-1); expect(pedidos[1].fecha).toBe('2026-12-19');
    responder(f, 0, [bien]); expect(f.componentInstance.filas()).toEqual([]); responder(f, 1, [mal]); expect(f.componentInstance.filas()).toHaveLength(1);
  });
  it('mientras carga otro día no se queda a la vista el anterior', () => {
    const f = montar(); responder(f, 0, [bien]); f.componentInstance.mover(-1); f.detectChanges(); expect(f.componentInstance.filas()).toEqual([]); expect(texto(f)).not.toContain('Ruta 21');
  });
  it('un día futuro o mal escrito abre hoy; no se pasa de hoy', () => {
    for (const d of ['2999-01-01', 'x']) { TestBed.resetTestingModule(); const f = montar(d); expect(f.componentInstance.dia()).toBe(f.componentInstance.hoy); f.componentInstance.mover(1); expect(pedidos).toHaveLength(1); }
  });
  it('sin rutas y con error dicen cosas distintas', () => {
    const f = montar(); responder(f, 0, []); expect(texto(f)).toContain('Ninguna ruta subió');
    f.componentInstance.cargar(); pedidos[1].r.error({ status: 500 }); f.detectChanges(); expect(texto(f)).toContain('No se pudo cargar'); expect(texto(f)).not.toContain('Ninguna ruta subió');
  });
  it('un corte sin lo esperado nunca dice «Cuadra»', () => {
    const c = { at: '', contado: 1, quien: null, sin_comprobar: false };
    expect([[], [{ ...c, diferencia: null }], [{ ...c, diferencia: 0 }], [{ ...c, diferencia: 3 }]].map(textoDelCorteDeRuta)).toEqual(['Sin corte', 'No dice cuánto debía traer', 'Cuadra', 'Sobran $3.00']);
    expect(textoDeQuien({ quien: null, sin_comprobar: true })).toContain('sin comprobar');
  });
});
