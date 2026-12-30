import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import type { EstadoDeCuentaHttp } from '@megadulces/contracts';
import { MiCajaDeAhorroComponent } from './mi-caja-de-ahorro.component';

/**
 * `[CAH.1.6]` «Mi caja de ahorro», la página pública del socio. Lo que puede estar mal sin verse: pedir otra cosa
 * que su token, no decir que la liga es personal, y tragarse por qué una liga ya no sirve.
 */
const E: EstadoDeCuentaHttp = {
  hoy: '2026-12-29', employeeCode: 'A1', nombre: 'Ana Uno', socio: { numero: 7, desde: '2026-01-03', bajaEl: null, cuotaMinor: '25000' },
  ahorradoMinor: '50000', registradoHasta: '2026-12-19', reciboHasta: '2026-12-19', movimientos: [], prestamos: [], avalDe: [],
};

async function montar() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [MiCajaDeAhorroComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ token: 'abc_DEF-123' }) } } }],
  });
  const fix = TestBed.createComponent(MiCajaDeAhorroComponent);
  fix.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  return { fix, http, texto: () => (fix.nativeElement as HTMLElement).textContent ?? '' };
}

describe('[CAH.1.6] Mi caja de ahorro', () => {
  it('pide SU estado de cuenta por el token, y dice que la liga es personal', async () => {
    const m = await montar();
    const req = m.http.expectOne((r) => r.url.endsWith('/caja-de-ahorro/estado-de-cuenta/abc_DEF-123'));
    expect(req.request.method).toBe('GET');
    req.flush(E);
    m.fix.detectChanges();
    expect(m.texto()).toContain('Esta liga es sólo para Ana Uno');
    expect(m.texto()).toContain('$500.00');
    m.http.verify();
  });

  it('⛔ una liga vencida o revocada dice la frase del servidor', async () => {
    const m = await montar();
    m.http.expectOne(() => true).flush({ message: 'Esta liga ya venció. Pide otra a Servicios al Personal.' }, { status: 403, statusText: 'Forbidden' });
    m.fix.detectChanges();
    expect(m.texto()).toContain('Esta liga ya venció. Pide otra a Servicios al Personal.');
    expect(m.texto()).not.toContain('Llevas ahorrado');
  });
});
