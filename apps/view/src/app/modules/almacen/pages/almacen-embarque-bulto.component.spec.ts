import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { codigoDeBulto, type BultoContenidoResponse } from '@megadulces/contracts';
import { Permission } from '../../../core/constants/permissions';
import { AlmacenEmbarqueComponent } from './almacen-embarque.component';
import { EmbarqueService } from '../embarque.service';
import { dondeEstaBulto, textoDelCampo } from './almacen-embarque.util';
import { ALMACEN_AREAS } from '../almacen-tabs';

/**
 * `[GP.ST.11]` (2026-12-14) «Ver un bulto» en /almacen/embarque: escanear la etiqueta dice de qué pedido es, dónde está
 * y qué lleva, sin subir ni acomodar nada. Y la pantalla de embarque tiene su pestaña en Almacén › Pedidos.
 */

const P = 'UD4001-0002781';

describe('[GP.ST.11] lo que la vista decide sola', () => {
  it('el campo pide lo que toca en cada modo', () => {
    expect(textoDelCampo('ver', null)).toBe('Escanea un bulto para ver qué lleva');
    expect(textoDelCampo('cargar', 'E01')).toBe('Escanea la etiqueta del bulto');
    expect(textoDelCampo('acomodar', null)).toBe('Escanea la posición (E01…)');
    expect(textoDelCampo('acomodar', 'E01')).toBe('Escanea el bulto, u otra posición');
  });

  it('dónde está: arriba de una unidad gana a la posición', () => {
    expect(dondeEstaBulto({ posicion: 'E03', subido_a: '12 · ABC1234', estiba: 2 })).toBe('Arriba de 12 · ABC1234, estiba 2');
    expect(dondeEstaBulto({ posicion: 'E03', subido_a: null, estiba: null })).toBe('En E03');
    expect(dondeEstaBulto({ posicion: null, subido_a: null, estiba: null })).toBe('Sin acomodar ni subir');
  });
});

describe('[GP.15] la pestaña de Embarque', () => {
  it('está en Almacén › Pedidos con su clave propia, y la ruta enciende el área', () => {
    const area = ALMACEN_AREAS.find((a) => a.key === 'salida')!;
    const tab = area.tabs.find((t) => t.route === '/almacen/embarque');
    expect(tab?.permission).toBe(Permission.ALMACEN_EMBARQUE_GESTIONAR);
    expect(area.match).toContain('/almacen/embarque');
  });
});

describe('[GP.ST.11] «Ver un bulto» en piso', () => {
  let fix: ComponentFixture<AlmacenEmbarqueComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const render = (): void => fix.detectChanges();

  async function montar(contenido: ReturnType<typeof vi.fn>): Promise<void> {
    api = {
      almacenes: vi.fn(() => of([{ id: 'w-01', code: '01', nombre: 'Padre Hidalgo' }])),
      unidades: vi.fn(() => of({ warehouse: { id: 'w-01', code: '01', nombre: 'Padre Hidalgo' }, unidades: [] })),
      contenidoDeBulto: contenido,
      acomodar: vi.fn(),
      escanear: vi.fn(),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenEmbarqueComponent],
      providers: [{ provide: EmbarqueService, useValue: api }],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenEmbarqueComponent);
    render();
    await fix.whenStable();
    render();
    fix.componentInstance.cambiarModo('ver');
    render();
  }

  function escanear(code: string): void {
    const input = el().querySelector('#em-codigo') as HTMLInputElement;
    input.value = code;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    render();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('⭐ escanear una caja P dice el pedido, dónde está y qué lleva, sin subir ni acomodar', async () => {
    const r: BultoContenidoResponse = {
      encontrado: true, codigo: codigoDeBulto(P, 'P', 1), tipo: 'P', numero: 1,
      pedidos: [{ order_code: P, destino: 'Tienda Centro', etiqueta: '3/3 · P1', posicion: 'E03', subido_a: null, estiba: null,
        renglones: [{ sku: 'S9', producto: 'Gomita enchilada', unidad: 'PZA', cantidad: 12 }] }],
    };
    await montar(vi.fn(() => of(r)));
    expect(texto()).toContain('Escanea un bulto para ver qué lleva');
    escanear(codigoDeBulto(P, 'P', 1));
    expect(api['contenidoDeBulto']).toHaveBeenCalledWith('w-01', codigoDeBulto(P, 'P', 1));
    expect(texto()).toContain(`${P} · bulto 3/3 · P1`);
    expect(texto()).toContain('Tienda Centro · En E03');
    expect(texto()).toContain('Gomita enchilada');
    expect(texto()).toContain('12 PZA');
    expect(api['acomodar']).not.toHaveBeenCalled();
    expect(api['escanear']).not.toHaveBeenCalled();
  });

  it('lo que no se encontró dice su motivo, sin «No se contó» (aquí nada se cuenta)', async () => {
    await montar(vi.fn(() => of({ encontrado: false, codigo: '1', motivo: 'Ningún pedido checado en esta sucursal tiene el folio 0002781.' })));
    escanear(codigoDeBulto(P, 'C', 9));
    expect(texto()).toContain('Ningún pedido checado en esta sucursal tiene el folio 0002781.');
    expect(texto()).not.toContain('No se contó');
  });

  it('una posición o un error del servidor también se dicen en el panel', async () => {
    await montar(vi.fn(() => throwError(() => ({ status: 500, error: { message: 'falló la base' } }))));
    escanear('E03');
    expect(texto()).toContain('Eso es una posición');
    expect(api['contenidoDeBulto']).not.toHaveBeenCalled();
    escanear(codigoDeBulto(P, 'C', 1));
    expect(texto()).not.toContain('No se contó');
    expect(el().querySelector('[aria-label="Qué lleva el bulto"]')?.textContent?.trim().length).toBeGreaterThan(0);
  });
});
