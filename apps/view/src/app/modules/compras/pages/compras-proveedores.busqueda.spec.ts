import { TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { PermissionsService } from '../../../core/services/permissions.service';
import { ComprasService, SupplierParam } from '../compras.service';
import { ComprasProveedoresComponent } from './compras-proveedores.component';

/** Buscar antes de que termine de cargar la lista (visto en la copia del simulacro el 2026-12-29). */
describe('Parámetros de compra · buscar mientras la lista carga', () => {
  const fila = (name: string) => ({ id: name, name, fill_rate_override: null }) as unknown as SupplierParam;

  function montar() {
    const pedidos: Array<{ search?: string; r: Subject<SupplierParam[]> }> = [];
    const listSuppliers = vi.fn((search?: string) => { const r = new Subject<SupplierParam[]>(); pedidos.push({ search, r }); return r; });
    const falla = () => throwError(() => new Error('no se usa aquí'));
    TestBed.configureTestingModule({
      providers: [
        { provide: ComprasService, useValue: { listSuppliers, openSupplierLines: falla, getReplenishmentSettings: falla } },
        { provide: PermissionsService, useValue: { has: () => false } },
        { provide: MessageService, useValue: { add: vi.fn() } },
      ],
    });
    TestBed.overrideComponent(ComprasProveedoresComponent, { set: { template: '', imports: [], providers: [] } });
    const c = TestBed.createComponent(ComprasProveedoresComponent).componentInstance;
    c.ngOnInit();
    c.search = 'Polietilenos';
    c.load();
    return { c, pedidos };
  }

  it('la lista completa que llega tarde no tapa lo buscado', () => {
    const { c, pedidos } = montar();
    expect(pedidos.map((p) => p.search)).toEqual([undefined, 'Polietilenos']);
    pedidos[1].r.next([fila('Polietilenos')]);
    pedidos[0].r.next([fila('Abarrotes'), fila('Polietilenos')]);
    expect(c.rows().map((r) => r.name)).toEqual(['Polietilenos']);
    expect(c.loading()).toBe(false);
  });

  it('si la completa llega primero, sigue cargando hasta que llegue lo buscado', () => {
    const { c, pedidos } = montar();
    pedidos[0].r.next([fila('Abarrotes')]);
    expect(c.rows()).toEqual([]);
    expect(c.loading()).toBe(true);
    pedidos[1].r.next([fila('Polietilenos')]);
    expect(c.rows()).toHaveLength(1);
    expect(c.loading()).toBe(false);
  });
});
