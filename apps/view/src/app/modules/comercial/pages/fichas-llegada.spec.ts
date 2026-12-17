import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { BandejaDivergencia, ClienteDivergente } from '@megadulces/contracts';
import { AltaClientesService } from '../alta-clientes.service';
import { ComercialFichasQueNoCoincidenComponent } from './comercial-fichas-que-no-coinciden.component';

/** `[ALC.10.4.1]` «Avance de clientes» manda aquí con la clave puesta: se abre esa ficha, en la lista donde está. */
const cliente = (clave: string, viva: boolean, identidad: boolean): ClienteDivergente => ({
  clave, nombre: `Cliente ${clave}`, viva, identidad,
  casillas: [{ casilla: 'c10', rotulo: 'RFC', bases_con_dato: 9, bases_vacias: 0, valores: [{ valor: 'A', bases: 8, sucursales: ['00'], mayoria: true }, { valor: 'B', bases: 1, sucursales: ['02'], mayoria: false }] }],
});
const BANDEJA: BandejaDivergencia = {
  clientes: [cliente('10065', true, true), cliente('10066', true, false), cliente('C1003', false, true)],
  conteo: { identidad: 1, contacto: 1, legado: 1 }, truncada: false, kepler_as_of: '2026-12-16T12:00:00Z',
};

async function montar(q: string | null, respuesta = of(BANDEJA) as ReturnType<AltaClientesService['divergenciaDeKepler']>) {
  TestBed.resetTestingModule();
  await TestBed.configureTestingModule({
    imports: [ComercialFichasQueNoCoincidenComponent],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(q ? { q } : {}) } } },
      { provide: AltaClientesService, useValue: { divergenciaDeKepler: () => respuesta } },
    ],
  }).compileComponents();
  const fix = TestBed.createComponent(ComercialFichasQueNoCoincidenComponent);
  fix.detectChanges(); await fix.whenStable(); fix.detectChanges();
  return { cmp: fix.componentInstance, el: fix.nativeElement as HTMLElement };
}

describe('[ALC.10.4.1] llegar a una ficha desde el avance', () => {
  it.each([['10065', 'identidad'], ['10066', 'contacto'], ['C1003', 'legado']])('%s se abre en «%s», donde está', async (clave, vista) => {
    const { cmp } = await montar(clave);
    expect(cmp.vista()).toBe(vista);
    expect(cmp.filtrados().map((c) => c.clave)).toEqual([clave]);
    expect(cmp.abierto()?.clave).toBe(clave);
  });

  it('sin clave abre como siempre', async () => {
    const { cmp } = await montar(null);
    expect(cmp.vista()).toBe('identidad');
    expect(cmp.abierto()).toBeNull();
  });

  it('⛔ NEGATIVA: si el servidor falla se dice y se puede reintentar; la pantalla no truena', async () => {
    const { el } = await montar(null, throwError(() => new HttpErrorResponse({ status: 500, error: {} })));
    expect(el.textContent).toContain('Reintentar');
  });
});
