import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError, type Observable } from 'rxjs';
import type { PresaleRegisterStatus } from '@megadulces/contracts';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { AvisoCajaRutaComponent } from './aviso-caja-ruta.component';

/** `[MCP.71]` D-71.9: en Revisión sólo se avisa cuando la caja no deja cobrar, y se lleva a donde se abre. */
const base: PresaleRegisterStatus = {
  branch: '01', branches: ['01'], register: 4, state: 'cerrada', opening: null, can_open: true, reasons: [], proposal: null,
};
const abiertaAyer: PresaleRegisterStatus = {
  ...base, state: 'abierta_otro_dia', can_open: false,
  opening: { number: 152, opened_on: '2026-12-16', opened_at: '07:00:00', cashier_code: 'PRUEBA1', cashier_name: null },
};

function montar(respuesta: Observable<PresaleRegisterStatus>) {
  TestBed.configureTestingModule({
    imports: [AvisoCajaRutaComponent],
    providers: [provideRouter([]), { provide: AlmacenPreventaService, useValue: { registerStatus: () => respuesta } }],
  });
  const fx = TestBed.createComponent(AvisoCajaRutaComponent);
  fx.detectChanges();
  return fx.nativeElement as HTMLElement;
}
const texto = (el: HTMLElement) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('[MCP.71] aviso de la caja de la ruta en Revisión', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('cerrada: lo dice y «Abrirla» lleva a Tienda › Cajas abiertas', () => {
    const el = montar(of(base));
    expect(texto(el)).toContain('La caja de la ruta está cerrada');
    const a = el.querySelector('a') as HTMLAnchorElement;
    expect(a.textContent?.trim()).toBe('Abrirla');
    expect(a.getAttribute('href')).toBe('/tienda/cajas');
  });

  it('abierta desde otro día: falta el corte, y la liga es para verla', () => {
    const el = montar(of(abiertaAyer));
    expect(texto(el)).toContain('sigue abierta desde el 2026-12-16');
    expect(el.querySelector('a')?.textContent?.trim()).toBe('Ver la caja');
  });

  it.each([
    ['abierta hoy', { ...base, state: 'abierta_hoy' as const }],
    ['la caja no existe en la sucursal', { ...base, state: 'sin_caja' as const }],
    ['Kepler no contestó', { ...base, state: 'sin_respuesta' as const }],
    ['varias sucursales sin elegir', { ...base, branch: null, branches: ['01', '05'] }],
  ])('NEGATIVA · %s: no hay aviso', (_n, s) => {
    expect(montar(of(s)).querySelector('p')).toBeNull();
  });

  it('NEGATIVA · si la lectura falla, no se pinta como cerrada', () => {
    expect(montar(throwError(() => ({ status: 500 }))).querySelector('p')).toBeNull();
  });
});
