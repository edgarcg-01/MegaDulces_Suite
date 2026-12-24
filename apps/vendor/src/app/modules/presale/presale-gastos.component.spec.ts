import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import type { LoadGuide } from '@megadulces/contracts';
import { PresaleGastosComponent } from './presale-gastos.component';
import { PresaleLoadService } from './presale-load.service';

/** `[MCP.83]` El gasto de ruta: no sale sin concepto, monto y foto; el reintento lleva el mismo id. */
describe('[MCP.83] gasto de ruta', () => {
  const foto = new File(['x'], 'ticket.jpg', { type: 'image/jpeg' });
  function montar(status = 'impresa') {
    const api = { gasto: vi.fn((..._a: unknown[]) => of({ mine: [] } as never)), anularGasto: vi.fn((..._a: unknown[]) => of({ mine: [] } as never)) };
    TestBed.configureTestingModule({ imports: [PresaleGastosComponent], providers: [{ provide: PresaleLoadService, useValue: api }] });
    const fix = TestBed.createComponent(PresaleGastosComponent);
    fix.componentRef.setInput('guia', { id: 'g1', status, expenses: [{ id: 'e1', amount: 50, concept: 'Caseta', photo_url: 'https://x/1.jpg', created_at: '' }] } as unknown as LoadGuide);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const boton = (s: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(s)) as HTMLButtonElement;
    return { fix, api, c: fix.componentInstance, el, boton };
  }

  it('pide lo que falta, una cosa a la vez, y no guarda sin foto', () => {
    const t = montar();
    t.boton('Gasto de ruta').click();
    expect(t.c.falta()).toBe('Elige en qué gastaste');
    t.c.elegido.set('Gasolina');
    for (const malo of [null, '', 0, -5, '12.345']) { t.c.monto.set(malo); expect(t.c.falta()).toBe('Escribe cuánto gastaste'); }
    t.c.monto.set(350.5);
    expect(t.c.falta()).toBe('Falta la foto');
    t.c.guardar();
    expect(t.api.gasto).not.toHaveBeenCalled();
  });

  it('si falla, conserva lo escrito y reintenta con el mismo id; al guardar avisa y cierra', () => {
    const t = montar();
    const avisos = vi.fn();
    t.c.guardado.subscribe(avisos);
    t.boton('Gasto de ruta').click();
    t.c.elegido.set('otro');
    t.c.otro.set('Refacción');
    t.c.monto.set('120');
    t.c.foto.set(foto);
    t.api.gasto.mockReturnValueOnce(throwError(() => ({ status: 500, error: null })) as never);
    t.c.guardar();
    expect(t.c.abierto()).toBe(true);
    expect(t.c.err()).toContain('No se guardó');
    t.c.guardar();
    const [a, b] = t.api.gasto.mock.calls.map((x) => x[0] as { id: string; amount: number; concept: string });
    expect(b).toEqual(a);
    expect(a).toMatchObject({ guide_id: 'g1', amount: 120, concept: 'Refacción' });
    expect(avisos).toHaveBeenCalledTimes(1);
    expect(t.c.abierto()).toBe(false);
  });

  it('quitar pide confirmación; ya liquidada sólo se ve', () => {
    const t = montar();
    t.boton('Quitar').click();
    t.fix.detectChanges();
    expect(t.api.anularGasto).not.toHaveBeenCalled();
    t.boton('Sí, quitar').click();
    expect(t.api.anularGasto).toHaveBeenCalledWith('e1', null);
    TestBed.resetTestingModule();
    const l = montar('liquidada');
    expect(l.el.textContent).toContain('Caseta');
    expect(l.el.querySelector('button')).toBeNull();
  });
});
