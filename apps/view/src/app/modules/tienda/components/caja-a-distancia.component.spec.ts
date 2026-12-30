import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AutorizacionADistancia, InterruptorADistancia, ReporteADistancia } from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { textoDeQuienAutorizo } from '../caja-libro/excepciones-caja.service';
import { ADistanciaSucursalesComponent } from './a-distancia-sucursales.component';
import { CajaADistanciaComponent, resumenADistancia, tardanza } from './caja-a-distancia.component';

/** `[PDV.DIS]` Lo que ve Prevención y el interruptor por sucursal, en pantalla. */
const fila = (id: string, o: Partial<AutorizacionADistancia> = {}): AutorizacionADistancia => ({
  id, warehouse_code: '08', pedida_at: '2027-01-05T18:00:00.000Z', acto: 'cancelar', cajera: 'ANA', cajera_nombre: 'Ana Ruiz', caja: 'Caja 1', monto: 184.5, motivo: 'Se fue', folio: 'C1-1',
  renglones: ['2 CJA PALETA · $150.00'], renglones_de_mas: 0, de_espera: true, estado: 'autorizada', contesto: { username: 'IVETTE', nombre: 'Ivette' }, tardo_s: 75, en_el_libro: { que: 'igual', importe: 184.5 }, ...o,
});
const reporte = (o: Partial<ReporteADistancia> = {}): ReporteADistancia => ({ desde: 'a', hasta: 'b', solicitudes: [], completas: true, sin_solicitud: [], telefonos: [], generated_at: '', data_as_of: null, ...o });
let get: () => unknown, mandado: unknown[];
const conHttp = () => ({ provide: HttpClient, useValue: { get: () => get(), post: (_u: string, b: InterruptorADistancia) => { mandado.push(b); return of({ ...INT[1], ...b }); } } });
const texto = (fx: ComponentFixture<unknown>) => (fx.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
const boton = (fx: ComponentFixture<unknown>, t: string) => [...fx.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(t)) as HTMLButtonElement;
async function pinta(fx: ComponentFixture<unknown>) { for (let i = 0; i < 4; i++) { fx.detectChanges(); await new Promise((r) => setTimeout(r)); } }
const INT: InterruptorADistancia[] = [
  { warehouse_code: '04', enabled: false, desde: null, por: null, motivo: null, zona: [], direccion: [] },
  { warehouse_code: '08', enabled: false, desde: null, por: null, motivo: null, zona: ['Ivette'], direccion: ['Guillermo'] },
];
beforeEach(() => { mandado = []; });
afterEach(() => TestBed.resetTestingModule());

describe('[PDV.DIS] lo autorizado a distancia, para Prevención', () => {
  async function abrir(r: ReporteADistancia) {
    get = () => of(r);
    TestBed.configureTestingModule({ imports: [CajaADistanciaComponent], providers: [conHttp()] });
    const fx = TestBed.createComponent(CajaADistanciaComponent);
    fx.componentRef.setInput('desde', '2027-01-05'); fx.componentRef.setInput('hasta', '2027-01-05'); await pinta(fx);
    return fx;
  }

  it('lo que no coincide con el libro va primero; cada renglón llega hasta sus productos', async () => {
    const fx = await abrir(reporte({ solicitudes: [fila('bien'), fila('mal', { cajera_nombre: 'Luisa', en_el_libro: { que: 'otro_importe', importe: 500 } }), fila('no', { estado: 'vencida', contesto: null, tardo_s: null, en_el_libro: null })] }));
    expect(fx.componentInstance.filas().map((f) => f.id)[0]).toBe('mal');
    for (const t of ['Ivette', 'Ana Ruiz', '1 min 15 s', 'Otro importe: $500.00', 'Coincide', 'Nadie a tiempo', '3 solicitudes: 2 autorizadas, 1 sin respuesta.']) expect(texto(fx)).toContain(t);
    expect(texto(fx)).not.toContain('PALETA'); boton(fx, 'Cancelar el ticket').click(); await pinta(fx); expect(texto(fx)).toContain('PALETA');
  });

  it('el orden: repetida, otro acto, otro importe, sin registro, coincide', async () => {
    const l = (['sin_acto', 'igual', 'otro_acto', 'repetida', 'otro_importe'] as const).map((que) => fila(que, { en_el_libro: { que, importe: null } }));
    expect((await abrir(reporte({ solicitudes: l }))).componentInstance.filas().map((f) => f.id)).toEqual(['repetida', 'otro_acto', 'otro_importe', 'sin_acto', 'igual']);
  });

  it('grita el acto que dice «a distancia» y nadie autorizó; dice quién registró teléfono', async () => {
    const fx = await abrir(reporte({
      sin_solicitud: [{ warehouse_code: '08', occurred_at: '2027-01-05T18:00:00.000Z', acto: 'cancelar', cajera: 'ANA', importe: 77, folio: 'F-6' }],
      telefonos: [{ username: 'IVETTE', nombre: 'Ivette', telefono: 'iPhone', registrado_at: '2027-01-05T18:00:00.000Z', reemplazo: true }],
    }));
    for (const t of ['nadie lo autorizó', 'ticket F-6', '$77.00', 'iPhone, en lugar del que tenía', 'Ninguna caja pidió']) expect(texto(fx)).toContain(t);
  });

  it('las palabras', () => {
    expect(resumenADistancia([fila('1')])).toBe('1 solicitud: 1 autorizada.');
    expect([tardanza(null), tardanza(40), tardanza(75)]).toEqual(['', '40 s', '1 min 15 s']);
    expect(textoDeQuienAutorizo({ autorizo: 'Ivette', autorizacion_comprobada: 'central', a_distancia: true })).toBe(' · autorizó a distancia Ivette');
    expect(textoDeQuienAutorizo({ autorizo: null, autorizacion_comprobada: 'nadie', a_distancia: true })).toBe(' · dice «a distancia» y nadie la autorizó');
  });
});

describe('[PDV.DIS] prender y apagar por sucursal', () => {
  async function abrir() {
    TestBed.configureTestingModule({ imports: [ADistanciaSucursalesComponent], providers: [conHttp()] });
    const fx = TestBed.createComponent(ADistanciaSucursalesComponent); await pinta(fx); return fx;
  }

  it('dice a quién le llega; no se prende donde nadie contestaría, ni sin decir por qué', async () => {
    get = () => of(INT); const fx = await abrir();
    expect(texto(fx)).toContain('Le llega a Ivette; al minuto, también a Guillermo.'); expect(texto(fx)).toContain('Nadie puede contestar todavía');
    const prender = [...fx.nativeElement.querySelectorAll('button')] as HTMLButtonElement[];
    expect(prender.map((b) => b.disabled).sort()).toEqual([false, true]);
    prender.find((b) => !b.disabled)!.click(); await pinta(fx);
    await fx.componentInstance.guardar(INT[1]); expect(mandado).toEqual([]); // NEGATIVA: sin motivo
    fx.componentInstance.motivo.set(' Prueba en la sucursal '); await fx.componentInstance.guardar(INT[1]); await pinta(fx);
    expect(mandado).toEqual([{ warehouse_code: '08', enabled: true, motivo: 'Prueba en la sucursal' }]);
    expect(texto(fx)).toContain('Prendido');
  });

  it('si no carga, lo dice', async () => {
    get = () => throwError(() => new HttpErrorResponse({ status: 0 })); const fx = await abrir();
    expect(fx.componentInstance.error()).toBeTruthy(); expect(boton(fx, 'Prender')).toBeUndefined();
  });
});
