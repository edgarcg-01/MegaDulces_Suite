import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { CartOccupation, CartRow, CartsResponse, WaveCartsResponse } from '@megadulces/contracts';
import { SurtirCarretaComponent } from './surtir-carreta.component';
import { AlmacenCarretasService } from '../almacen-carretas.service';
import { UsoService } from '../../../core/services/uso.service';

/**
 * `[GP.ST.7]` Al pedir la carreta, el surtidor ve cuáles están libres (pedido de Telemarketing, 2026-12-12):
 * «si hay 15 carritos y 10 carretas, que cuando un surtidor vaya a surtir le diga cuáles están disponibles».
 * Se toma con UN toque; las ocupadas quedan plegadas con su pedido.
 */

const fila = (tipo: CartRow['tipo'], numero: number, p: Partial<CartRow> = {}): CartRow => ({
  id: `b-${tipo}-${numero}`, code: `C${String(numero).padStart(2, '0')}`, numero, tipo, estado: 'activa', motivo_estado: null, ocupacion: null, ...p,
});
const ocup = (pedido: string): CartOccupation => ({ id: 'o', source: 'suite', order_id: 'w-9', pedido, occupied_at: '2026-12-12T16:05:00Z', occupied_by: 'u', occupied_by_name: 'Surtidor 2' });
const W = (p: Partial<WaveCartsResponse> = {}): WaveCartsResponse => ({ wave_id: 'w-1', pedidos: 1, tanda: false, catalogo: 6, carretas: [], ...p });

const CATALOGO: CartsResponse = {
  warehouse: { id: 'wh-ph', code: 'PH', name: 'Almacén' },
  carretas: [
    fila('carrito', 2),
    fila('carrito', 3, { ocupacion: ocup('UD4001-0002799') }),
    fila('carrito', 9),
    fila('carreta', 17),
    fila('carreta', 21, { estado: 'bloqueada', motivo_estado: 'llanta' }),
    fila('carreta', 24),
  ],
  libres: 4,
  ocupadas: 1,
};

function montar(opts: { lista?: CartsResponse | 'falla'; carretas?: CartRow[]; occupyFalla?: boolean } = {}) {
  const api = {
    forWave: vi.fn(() => of(W({ carretas: opts.carretas ?? [] }))),
    list: vi.fn(() => (opts.lista === 'falla' ? throwError(() => new Error('red')) : of(opts.lista ?? CATALOGO))),
    occupy: vi.fn(() => (opts.occupyFalla
      ? throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'Ese carrito ya va con otro pedido.' } }))
      : of({ carreta: CATALOGO.carretas[0], ya_estaba: false }))),
    undo: vi.fn(() => of(CATALOGO.carretas[0])),
  };
  TestBed.configureTestingModule({
    imports: [SurtirCarretaComponent],
    providers: [{ provide: AlmacenCarretasService, useValue: api }, { provide: UsoService, useValue: { reportarIncidente: vi.fn() } }],
  });
  const fix = TestBed.createComponent(SurtirCarretaComponent);
  fix.componentRef.setInput('warehouseId', 'wh-ph');
  fix.componentRef.setInput('waveId', 'w-1');
  fix.componentRef.setInput('pedido', 'UD4001-0002840');
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  // Dos vueltas: la primera pinta la ola (y el efecto pide las libres); la segunda pinta las libres.
  const vuelta = async () => { await fix.whenStable(); for (let i = 0; i < 6; i++) await Promise.resolve(); fix.detectChanges(); };
  const pausa = async () => { await vuelta(); await vuelta(); };
  const texto = () => el.textContent?.replace(/\s+/g, ' ') ?? '';
  const botonesLibres = () => [...el.querySelectorAll<HTMLButtonElement>('.sc-libre')].map((b) => b.textContent?.trim());
  return { fix, el, api, pausa, texto, botonesLibres };
}

describe('[GP.ST.7] Surtir · las carretas y carritos libres, a un toque', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('⭐ lista SÓLO las libres (ni la ocupada ni la bloqueada), separadas en carritos y carretas, con su cuenta', async () => {
    const { api, pausa, texto, botonesLibres } = montar();
    await pausa();
    expect(api.list).toHaveBeenCalledWith('wh-ph');
    expect(botonesLibres()).toEqual(['2', '9', '17', '24']);
    expect(texto()).toContain('Carritos libres 2');
    expect(texto()).toContain('Carretas libres 2');
  });

  it('un toque en el número toma ESE carrito por la ola (el mismo camino que escanearlo)', async () => {
    const { el, api, pausa } = montar();
    await pausa();
    el.querySelector<HTMLButtonElement>('.sc-libre')!.click();
    await pausa();
    expect(api.occupy).toHaveBeenCalledWith({ warehouse_id: 'wh-ph', carreta: 'C02', pedido: { source: 'ola', wave_id: 'w-1' } });
  });

  it('las ocupadas quedan plegadas con el pedido que las tiene', async () => {
    const { el, pausa } = montar();
    await pausa();
    const det = el.querySelector('details.sc-ocup');
    expect(det?.hasAttribute('open')).toBe(false);
    expect(det?.textContent).toContain('Ocupadas (1)');
    expect(det?.textContent).toContain('Carrito 3');
    expect(det?.textContent).toContain('UD4001-0002799');
  });

  it('NEGATIVA: si la lista no se puede leer, el paso sigue sirviendo con el campo (no se bloquea el surtido)', async () => {
    const { el, pausa, botonesLibres, texto } = montar({ lista: 'falla' });
    await pausa();
    expect(botonesLibres()).toEqual([]);
    expect(el.querySelector('#sc-in')).not.toBeNull();
    expect(texto()).toContain('No se pudo leer cuáles están libres');
  });

  it('ninguna libre: lo dice en vez de pintar una lista vacía', async () => {
    const todas = { ...CATALOGO, carretas: CATALOGO.carretas.map((c) => ({ ...c, ocupacion: ocup('X') })), libres: 0 };
    const { pausa, texto, botonesLibres } = montar({ lista: todas });
    await pausa();
    expect(botonesLibres()).toEqual([]);
    expect(texto()).toContain('No hay carretas ni carritos libres');
  });

  it('con la carreta ya tomada y sin «Agregar otra», no se piden ni se pintan las libres', async () => {
    const { api, pausa, botonesLibres } = montar({ carretas: [fila('carreta', 17)] });
    await pausa();
    expect(botonesLibres()).toEqual([]);
    expect(api.list).not.toHaveBeenCalled();
  });
});

describe('[GP.ST.7] Surtir · la lista dice de cuándo es', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('dice la hora en que se leyó y «Actualizar» la vuelve a pedir', async () => {
    const { el, api, pausa, texto } = montar();
    await pausa();
    expect(texto()).toMatch(/Libres a las \d{2}:\d{2}/);
    el.querySelector<HTMLButtonElement>('.sc-act')?.click();
    await pausa();
    expect(api.list).toHaveBeenCalledTimes(2);
  });
});

describe('[GP.ST.7] Surtir · otro se llevó la libre un segundo antes', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('⭐ dice por qué, vuelve a leer la lista y el campo NO se queda con el número rechazado', async () => {
    const { el, api, fix, pausa, texto } = montar({ occupyFalla: true });
    await pausa();
    el.querySelector<HTMLButtonElement>('.sc-libre')?.click();
    await pausa();
    expect(texto()).toContain('Ese carrito ya va con otro pedido.');
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(fix.componentInstance.entrada()).toBe('');
  });

  it('«Ocupadas» se ve desplegable: lleva su flecha', async () => {
    const { el, pausa } = montar();
    await pausa();
    expect(el.querySelector('details.sc-ocup summary .sc-flecha')).not.toBeNull();
  });
});
