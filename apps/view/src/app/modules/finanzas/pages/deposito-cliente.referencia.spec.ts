/**
 * `[CAU.3.7]` La página personal del cliente le da su referencia de pago (`MD` + sucursal + código), la que lee el
 * banco: con ella su pago se aplica solo. Sin referencia (código que no cabe, o una API que todavía no la manda), no
 * se pinta nada; mientras revisa una ficha, tampoco, para no distraer del envío.
 */
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { DepositoClienteComponent } from './deposito-cliente.component';
import { DepositoClienteService, ContextoDeposito } from '../deposito-cliente.service';

const CTX = (referencia?: string | null): ContextoDeposito => ({ cliente: 'CLIENTE DE PRUEBA', sucursal: 'Canindo', fichas: [], referencia });

describe('DepositoClienteComponent — [CAU.3.7] referencia de pago', () => {
  afterEach(() => TestBed.resetTestingModule());

  function crear(ctx: ContextoDeposito) {
    TestBed.configureTestingModule({
      imports: [DepositoClienteComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ token: 'TOKEN' }) } } },
        { provide: DepositoClienteService, useValue: { contexto: vi.fn(() => of(ctx)), estadoCuentaUrl: vi.fn(() => '/x.pdf') } },
      ],
    });
    const f = TestBed.createComponent(DepositoClienteComponent);
    f.detectChanges();
    return f;
  }
  const bloque = (f: { nativeElement: HTMLElement }) => f.nativeElement.querySelector('[data-testid="referencia-de-pago"]');

  it('con referencia, la muestra y la copia', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const f = crear(CTX('MD06C3040'));
    const b = bloque(f);
    expect(b?.textContent).toContain('MD06C3040');
    (b!.querySelector('button') as HTMLButtonElement).click();
    await Promise.resolve(); await Promise.resolve();
    f.detectChanges();
    expect(writeText).toHaveBeenCalledWith('MD06C3040');
    expect(bloque(f)?.textContent).toContain('Copiada');
  });

  it('sin referencia (null o API vieja que no la manda), no pinta nada', () => {
    expect(bloque(crear(CTX(null)))).toBeNull();
    TestBed.resetTestingModule();
    expect(bloque(crear(CTX(undefined)))).toBeNull();
  });

  it('mientras revisa una ficha, se esconde', () => {
    const f = crear(CTX('MD06C3040'));
    f.componentInstance.paso.set('revisar');
    f.detectChanges();
    expect(bloque(f)).toBeNull();
  });
});
