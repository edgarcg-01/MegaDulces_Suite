import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InventorySinNombreAvisoComponent } from './inventory-sin-nombre-aviso.component';

/** `[ICR.8E.1]` El supervisor resuelve lo que el servidor no aceptó: que entre, ponerle nombre o descartar. */
const BASE = { cantidad: 12, unit: 'PZA', anaquel: 'TC06', nivel: 2, contado_por_nombre: 'Persona Uno', cuando: '2026-12-27T20:00:00Z' };
const CON_PRODUCTO = { ...BASE, id: 'r1', barcode: null, motivo: 'Ese anaquel no lo tienes tú.', producto: { product_id: 'p1', sku: '111', product_name: 'Paleta' } };
const SIN_NOMBRE = { ...BASE, id: 'r2', barcode: '999', motivo: null, producto: null };

describe('[ICR.8E.1] aviso del supervisor', () => {
  afterEach(() => TestBed.resetTestingModule());
  function montar(pendientes: unknown[]) {
    const post = vi.fn(() => of({ mensaje: 'Listo.' }));
    TestBed.configureTestingModule({
      imports: [InventorySinNombreAvisoComponent],
      providers: [{ provide: HttpClient, useValue: { get: () => of({ medido: true, total_folio: pendientes.length, pendientes }), post } }],
    });
    const f = TestBed.createComponent(InventorySinNombreAvisoComponent);
    f.componentRef.setInput('countId', 'f1');
    f.detectChanges();
    f.componentInstance.cargar();
    f.detectChanges();
    const boton = (t: string) => [...f.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) => b.textContent!.trim() === t) as HTMLButtonElement | undefined;
    return { f, c: f.componentInstance, post, boton, texto: () => f.nativeElement.textContent.replace(/\s+/g, ' ') as string };
  }

  it('dice qué es, dónde, quién y por qué no entró; «Que entre» usa el producto que eligió quien contó', () => {
    const m = montar([CON_PRODUCTO]);
    expect(m.texto()).toContain('1 captura que todavía no entra');
    expect(m.texto()).toContain('TC06 · nivel 2 · Paleta · 12 piezas · anotó Persona Uno');
    expect(m.texto()).toContain('No entró: Ese anaquel no lo tienes tú.');
    m.boton('Que entre')!.click();
    expect(m.post).toHaveBeenCalledWith(expect.stringMatching(/\/f1\/sin-nombre\/r1\/nombre$/), { product_id: 'p1' });
  });

  it('un código desconocido se ve como siempre: sin «Que entre» y con su título', () => {
    const m = montar([SIN_NOMBRE]);
    expect(m.texto()).toContain('1 producto sin identificar');
    expect(m.texto()).toContain('código 999');
    expect(m.boton('Que entre')).toBeUndefined();
    expect(m.boton('Ponerle nombre')).toBeTruthy();
  });

  it('descartar pide un motivo antes de mandar', () => {
    const m = montar([CON_PRODUCTO]);
    m.boton('Descartar')!.click();
    expect(m.c.aDescartar()?.id).toBe('r1');
    m.c.descartar(m.c.aDescartar()!);
    expect(m.post).not.toHaveBeenCalled();
    m.c.motivo.set('ya está anotada');
    m.c.descartar(m.c.aDescartar()!);
    expect(m.post).toHaveBeenCalledWith(expect.stringMatching(/\/f1\/sin-nombre\/r1\/descartar$/), { motivo: 'ya está anotada' });
    expect(m.c.aDescartar()).toBeNull();
  });
});
