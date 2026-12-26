import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import type { PresaleOrderRow } from '@megadulces/contracts';
import { VendorService } from '../vendor.service';
import { VendorRezagadosComponent } from './vendor-rezagados.component';

const p = (id: string) => ({ id, code: `PD-${id}`, customer_name: `T ${id}`, total: 10, link: null, requested_delivery_date: '2026-12-01' }) as unknown as PresaleOrderRow;

describe('[MCP.81] cancelar rezagados en lote', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('cancela sólo los marcados, y si uno falla los demás siguen y se dice cuál', () => {
    const cancelarConMotivo = vi.fn((id: string) => (id === 'b' ? throwError(() => new Error('409')) : of({})));
    TestBed.configureTestingModule({ imports: [VendorRezagadosComponent], providers: [{ provide: VendorService, useValue: { cancelarConMotivo } }] });
    const fix = TestBed.createComponent(VendorRezagadosComponent);
    fix.componentRef.setInput('vencidos', ['a', 'b', 'c', 'd'].map(p));
    fix.componentRef.setInput('cobrados', [p('z')]);
    const avisa = vi.fn(); const llevar = vi.fn();
    fix.componentInstance.cancelados.subscribe(avisa); fix.componentInstance.llevar.subscribe(llevar);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    (el.querySelectorAll('input')[3] as HTMLInputElement).click();
    fix.detectChanges();
    expect(el.querySelector('.rz-s')?.textContent).toContain('Cancelar 3 pedidos');
    expect(cancelarConMotivo).not.toHaveBeenCalled();
    fix.componentInstance.cancelar({ reason_code: 'ya_no_quiere' } as never);
    fix.detectChanges();
    expect(cancelarConMotivo.mock.calls.map((c) => c[0])).toEqual(['a', 'b', 'c']);
    expect(el.querySelector('.rz-msg')?.textContent).toBe('Se cancelaron 2 pedidos. No se pudo: PD-b. Intenta de nuevo.');
    expect(avisa).toHaveBeenCalledTimes(1);
    (el.querySelector('.rz-p') as HTMLButtonElement).click();
    expect(llevar).toHaveBeenCalledWith(['z']);
  });
});
