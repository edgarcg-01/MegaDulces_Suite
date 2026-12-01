import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { LocationCaptureBatch } from '@megadulces/contracts';
import { UbicacionesCapturaComponent } from './ubicaciones-captura.component';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';

/**
 * `[UB.RF.4]` «Últimas capturas» distingue leyendo, falló y vacío.
 *
 * El caso (medido en prod el 2026-11-17): CEDIS tiene una captura de 374 ubicaciones y la lista decía
 * «Todavía no hay capturas masivas en este almacén» mientras la respuesta venía en camino. Si la
 * lectura fallaba, decía lo mismo. Una lista que dice «no hay» cuando no sabe empuja a capturar de nuevo.
 */

const LOTE = { id: 'l1', kind: 'rango', descripcion: 'Tienda · pasillos A–C · racks 01–25 · niveles 1–5', created_count: 374, skipped_count: 1, created_at: '2026-10-08T19:45:13.607Z', created_by_name: 'Alguien', undone_at: null, undone_count: null, en_uso: 0 } as unknown as LocationCaptureBatch;
const PH = { id: 'w-ph', code: '01', name: 'Padre Hidalgo' };
const CEDIS = { id: 'w-cedis', code: '00', name: 'CEDIS' };

function montar(batches: (id: string) => unknown) {
  TestBed.configureTestingModule({
    imports: [UbicacionesCapturaComponent],
    providers: [{ provide: AlmacenUbicacionesCatalogoService, useValue: { batches: vi.fn(batches) } }],
  });
  const fix = TestBed.createComponent(UbicacionesCapturaComponent);
  fix.componentRef.setInput('warehouse', CEDIS);
  fix.detectChanges();
  const texto = (): string => (fix.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
  return { fix, texto };
}

describe('[UB.RF.4] Últimas capturas', () => {
  it('⭐ mientras lee, dice que está leyendo, NO que no hay', () => {
    const { texto } = montar(() => new Subject());
    expect(texto()).toContain('Leyendo las capturas de CEDIS');
    expect(texto()).not.toContain('Todavía no hay capturas');
  });

  it('si la lectura falla, lo dice y ofrece reintentar (no «no hay»)', () => {
    const { fix, texto } = montar(() => throwError(() => new HttpErrorResponse({ status: 500 })));
    fix.detectChanges();
    expect(texto()).toContain('No se pudieron leer las capturas');
    expect(texto()).toContain('Reintentar');
    expect(texto()).not.toContain('Todavía no hay capturas');
  });

  it('con su captura, la lista la muestra', () => {
    const { fix, texto } = montar(() => of([LOTE]));
    fix.detectChanges();
    expect(texto()).toContain('374 creadas');
  });

  it('NEGATIVA: vacía de verdad, entonces sí dice que no hay', () => {
    const { fix, texto } = montar(() => of([]));
    fix.detectChanges();
    expect(texto()).toContain('Todavía no hay capturas masivas en este almacén');
  });

  it('la respuesta del almacén ANTERIOR no tapa la del nuevo', () => {
    const viejo = new Subject<LocationCaptureBatch[]>();
    const { fix, texto } = montar((id) => (id === CEDIS.id ? viejo : of([])));
    fix.componentRef.setInput('warehouse', PH);
    fix.detectChanges();
    viejo.next([LOTE]); // llega tarde la de CEDIS
    fix.detectChanges();
    expect(texto()).toContain('Últimas capturas en Padre Hidalgo');
    expect(texto()).not.toContain('374 creadas');
  });
});

describe('[UB.RF.9] El resumen concuerda con su cuenta', () => {
  it('«Se crean 180», no «Se crea 180»; en singular con 1', () => {
    const { fix } = montar(() => of([]));
    const c = fix.componentInstance;
    expect(c.accionLabel('nueva', 180)).toBe('Se crean');
    expect(c.accionLabel('existe', 3)).toBe('Ya existen');
    expect(c.accionLabel('baja', 2)).toBe('Dadas de baja');
    expect(c.accionLabel('nueva', 1)).toBe('Se crea');
    // NEGATIVA: el renglón (sin cuenta) sigue en singular.
    expect(c.accionLabel('nueva')).toBe('Se crea');
  });
});

describe('[UB.RF.15] La captura se reinicia por el ALMACÉN, no por el objeto', () => {
  it('⭐ el mapa recarga tras «Crear» (objeto nuevo, mismo almacén): el resultado y los carteles se quedan', () => {
    const { fix } = montar(() => of([]));
    const c = fix.componentInstance;
    c.resultado.set({ batch_id: 'b1', creadas: 3, omitidas: 0, codigos: ['TA011', 'TA012', 'TA013'] } as never);
    c.carteles.set([{ code: 'TA011', label: null, almacen: '00' }]);
    fix.componentRef.setInput('warehouse', { ...CEDIS });
    fix.detectChanges();
    expect(c.resultado()).not.toBeNull();
    expect(c.carteles().length).toBe(1);
  });

  it('NEGATIVA: con OTRO almacén sí se limpia (lo visto era del anterior)', () => {
    const { fix } = montar(() => of([]));
    const c = fix.componentInstance;
    c.resultado.set({ batch_id: 'b1', creadas: 3, omitidas: 0, codigos: [] } as never);
    fix.componentRef.setInput('warehouse', PH);
    fix.detectChanges();
    expect(c.resultado()).toBeNull();
  });

  it('sin ubicaciones abre en «Crear por rango»; con ubicaciones, en «Productos por rack»', () => {
    const a = montar(() => of([]));
    expect(a.fix.componentInstance.modo()).toBe('rango');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [UbicacionesCapturaComponent], providers: [{ provide: AlmacenUbicacionesCatalogoService, useValue: { batches: vi.fn(() => of([])), products: vi.fn(() => of({ filas: [], total: 0 })) } }] });
    const fix = TestBed.createComponent(UbicacionesCapturaComponent);
    fix.componentRef.setInput('warehouse', PH);
    fix.componentRef.setInput('ubicaciones', [{ code: 'TA011', familia: 'ubicacion', zona: 'T', pasillo: 'A', rack: 1, nivel: 1, estado: 'activa' }]);
    fix.detectChanges();
    expect(fix.componentInstance.modo()).toBe('rack');
    expect((fix.nativeElement as HTMLElement).textContent).not.toContain('Últimas capturas');
  });
});

/**
 * `[UB.RF.18]` La zona ya dice el tipo, y cuando no coinciden se avisa.
 * `[UB.RF.40]` Y desde el 2026-11-30 el rango **arranca en TIENDA** (Edgar: «se arranca en tienda»).
 *
 * El caso (medido en prod el 2026-11-30, `commercial.location_capture_batches`): de 18 capturas por
 * rango, **7 se deshicieron** y **6 de esas 7** tenían la zona peleada con el tipo (`B` + tienda_piso
 * ×2, `B` + tienda_cabecera, `T` + surtido ×2) o el tipo en blanco. De las 11 que se quedaron,
 * **ninguna**. Tres se volvieron a capturar idénticas el mismo día cambiando sólo la zona: 258
 * ubicaciones tecleadas dos veces. Una ubicación de bodega con tipo de tienda no puede recibir
 * ningún producto (`papelParaUbicacion`), así que la captura «funciona» y el catálogo nace muerto.
 *
 * ⭐ Y ahí está el porqué del default nuevo: **tres de esas siete son «la zona se quedó en B»** con
 * un tipo de tienda. El default viejo no era neutral — era el lado equivocado del error más caro
 * que esta pantalla sabe cometer. El acumulado apunta igual: 758 ubicaciones de tienda creadas por
 * rango contra 38 de bodega.
 */
describe('[UB.RF.18] El tipo sale de la zona', () => {
  it('⭐ `[UB.RF.40]` al entrar, TIENDA ya trae «Tienda · piso»: no se pregunta lo que la zona contesta', () => {
    const { fix } = montar(() => of([]));
    expect(fix.componentInstance.rango().zona).toBe('T');
    expect(fix.componentInstance.tipoRango()).toBe('tienda_piso');
  });

  it('⭐ tocar «B · Bodega» pone «Surtido» sin un toque más, y volver a «T» lo devuelve', () => {
    const { fix } = montar(() => of([]));
    const c = fix.componentInstance;
    c.setRango('zona', 'B');
    expect(c.tipoRango()).toBe('surtido');
    expect(c.avisoZonaTipo()).toBeNull();
    c.setRango('zona', 'T');
    expect(c.tipoRango()).toBe('tienda_piso');
    expect(c.avisoZonaTipo()).toBeNull();
  });

  it('⭐ el tipo que nombra la otra zona se AVISA antes de crear (el caso de las 258 recapturadas)', () => {
    const { fix } = montar(() => of([]));
    const c = fix.componentInstance;
    c.setRango('zona', 'B');
    c.tipoRango.set('tienda_piso'); // la mezcla exacta que se deshizo 3 veces
    const a = c.avisoZonaTipo();
    expect(a).toContain('es de tienda y estás creando en bodega');
    fix.detectChanges();
    expect((fix.nativeElement as HTMLElement).textContent).toContain('es de tienda y estás creando en bodega');
  });

  it('NEGATIVA: recepción, cuarentena y merma no nombran zona — no avisan en ninguna', () => {
    const { fix } = montar(() => of([]));
    const c = fix.componentInstance;
    for (const t of ['recepcion', 'cuarentena', 'merma'] as const) {
      c.tipoRango.set(t);
      c.setRango('zona', 'B');
      c.tipoRango.set(t);
      expect(c.avisoZonaTipo()).toBeNull();
    }
    // Y el par que SÍ coincide tampoco avisa.
    c.setRango('zona', 'T');
    expect(c.avisoZonaTipo()).toBeNull();
  });

  it('el Excel NO hereda el tipo del rango: ahí la zona la trae cada código', () => {
    const { fix } = montar(() => of([]));
    const c = fix.componentInstance;
    expect(c.tipoRango()).toBe('tienda_piso');
    expect(c.tipo()).toBeNull();
  });
});

/**
 * La cuenta de renglones vacíos es del archivo que se leyó. Si el siguiente no se puede leer, el
 * nombre nuevo quedaba con la cuenta vieja colgando («archivo-B.xlsx · 0 renglones · 3 vacíos»).
 */
describe('[UB.RF.18] La cuenta de vacíos no sobrevive al archivo', () => {
  it('⭐ un archivo que no se puede leer deja la cuenta en cero, no la del anterior', async () => {
    const { fix } = montar(() => of([]));
    const c = fix.componentInstance;
    c.vacias.set(3);
    const ev = { target: { files: [{ name: 'otro.xlsx', arrayBuffer: () => Promise.reject(new Error('roto')) }], value: 'x' } } as unknown as Event;
    await c.onArchivo(ev);
    expect(c.archivo()).toBe('otro.xlsx');
    expect(c.vacias()).toBe(0);
    expect(c.errArchivo()).toContain('No se pudo leer el archivo');
  });
});
