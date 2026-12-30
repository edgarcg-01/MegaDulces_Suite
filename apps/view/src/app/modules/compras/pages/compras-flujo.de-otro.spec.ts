import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import type { FlujoRequisicionDto } from '@megadulces/contracts';
import { ComprasFlujoComponent } from './compras-flujo.component';
import { ComprasService } from '../compras.service';

/** `[PQ.203]` §23.6, escenario 14: se pidió a uno y entregó otro. */
class ResizeObserverStub { observe(): void { /* no-op */ } unobserve(): void { /* no-op */ } disconnect(): void { /* no-op */ } }
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

const rq = (id: string, p: Partial<FlujoRequisicionDto> = {}): FlujoRequisicionDto => ({
  id, folio: `RQ-${id}`, fecha: '2026-12-10', almacen: '01', almacen_nombre: 'Padre Hidalgo', proveedor: 'UNO', renglones: 1, costo: 100,
  etapa: 'en_oc', motivo: null, oc: null, entrada: null, negados: 0, lineas: [], ...p,
});
const DE_OTRO = { proveedores: ['PROVEEDOR DOS'], n: 1, primera_fecha: '2026-12-12', monto: 100 };
function montar(requisiciones: FlujoRequisicionDto[]) {
  const resumen = { requisiciones: requisiciones.length, por_etapa: { con_entrada: 0, en_oc: 0, esperando: 0, sin_oc: 0, sin_fuente: 0 }, con_oc: 0, ambiguas: 0,
    renglones_ligados: 0, negados: 0, renglones_en_oc_pct: null, surtido_mediana_pct: null, surtido_dinero_pct: null, ocs_con_entrada: 0, ocs_distintas: 0 };
  TestBed.configureTestingModule({ imports: [ComprasFlujoComponent], providers: [provideZonelessChangeDetection(), { provide: ComprasService, useValue: {
    filters: () => of({ warehouses: [] }),
    purchaseFlow: () => of({ desde: '2026-11-01', hasta: '2026-12-24', dias: 60, ventana_dias: 14, resumen, requisiciones, negados_recurrentes: [], traspasos_fuera: 0 }),
  } }] });
  const f = TestBed.createComponent(ComprasFlujoComponent); f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  const chip = () => [...el.querySelectorAll<HTMLButtonElement>('.fl-chip')].find((b) => b.textContent?.includes('Llegó de otro proveedor'));
  return { f, el, chip };
}

describe('[PQ.203] aviso en el seguimiento', () => {
  it('dice de quién llegó, y el filtro deja sólo ésas', () => {
    const { f, el, chip } = montar([rq('1', { entrada_de_otro: DE_OTRO }), rq('2')]);
    expect(el.textContent?.replace(/\s+/g, ' ')).toContain('Llegó de PROVEEDOR DOS 12/12');
    expect(chip()?.querySelector('b')?.textContent).toBe('1');
    chip()?.click(); f.detectChanges();
    expect(f.componentInstance.filas().map((r) => r.id)).toEqual(['1']);
    expect(chip()?.getAttribute('aria-pressed')).toBe('true');
  });
  it('si una parte sí llegó del pedido, se ven las dos', () => {
    const { el } = montar([rq('1', { entrada: { n: 1, primera_fecha: '2026-12-11', monto: 50, surtido_pct: 50 }, entrada_de_otro: DE_OTRO })]);
    expect(el.textContent).toContain('50%');
    expect(el.textContent).toContain('Llegó de PROVEEDOR DOS');
  });
  it('control: sin ninguna, ni aviso ni filtro', () => {
    const { el, chip } = montar([rq('1')]);
    expect(chip()).toBeUndefined();
    expect(el.textContent).not.toContain('Llegó de');
  });
});
