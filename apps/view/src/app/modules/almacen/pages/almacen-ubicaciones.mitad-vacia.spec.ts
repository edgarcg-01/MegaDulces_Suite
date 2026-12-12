import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MessageService } from 'primeng/api';
import { AlmacenUbicacionesComponent, resumenDeContenido } from './almacen-ubicaciones.component';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { BinLocationService } from '../bin-location.service';
import { ComercialService } from '../../comercial/comercial.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[UB.CR.8]` **La mitad vacía se puede LISTAR, no sólo contar.**
 *
 * ⛔ El defecto que esto cierra: `[UB.CR.5]` puso arriba «Sin nada asignado: N» —la cifra que busca
 * quien llega con producto nuevo— y la lista seguía sabiendo sólo dos cosas, «Con producto» y
 * «Todas». Para ver esas N había que apagar un filtro y encontrarlas a ojo entre todas las demás.
 * Medido en prod el 2026-12-12, una fila por ubicación: La Piedad Abastos **16 vacías de 370**.
 * Dieciséis renglones entre 370 no se encuentran mirando.
 *
 * ⛔⛔ ESTAS PRUEBAS MONTAN EL COMPONENTE A PROPÓSITO. El defecto vive en `filasVisibles`, que es un
 * `computed` del componente, y en que la cifra de arriba lleve su `drill`. Una prueba de función
 * pura sobre `resumenDeContenido` absuelve a un componente que nunca conecta el `(drill)`: es el
 * mismo modo de fallar que `[UB.RF.46]` dejó escrito.
 */

const PH = { id: 'w-ph', code: '01', name: 'Padre Hidalgo' };

const BIN = (code: string, estado = 'activa') => ({
  id: 'b-' + code, warehouse_id: PH.id, warehouse_code: '01', code, label: null, tipo: 'surtido',
  estado, renglones: 0, unidades: 0, familia: 'ubicacion',
});

/** Cuatro ubicaciones: una con producto, dos vacías y una dada de baja (que NO es lugar libre). */
function montar() {
  const catalogo = {
    list: vi.fn(() => of({
      warehouse: PH,
      ubicaciones: [
        { code: 'BA011', productos_asignados: 3 },
        { code: 'BA012', productos_asignados: 0 },
        { code: 'BA013', productos_asignados: 0 },
        { code: 'BA014', productos_asignados: 0 },
      ],
    })),
    products: vi.fn(() => of({ warehouse: PH, total: 0, filas: [], limit: 50, offset: 0 } as never)),
    removeAssignment: vi.fn((id: string) => of({ id, quitada: true })),
  };
  const svc = {
    listBins: vi.fn(() => of([BIN('BA011'), BIN('BA012'), BIN('BA013'), BIN('BA014', 'baja')])),
    locations: vi.fn(() => of([])),
    unlocated: vi.fn(() => of([])),
    binContents: vi.fn(() => of([])),
  };
  TestBed.configureTestingModule({
    imports: [AlmacenUbicacionesComponent],
    providers: [
      MessageService,
      { provide: AlmacenUbicacionesCatalogoService, useValue: catalogo },
      { provide: BinLocationService, useValue: svc },
      { provide: ComercialService, useValue: { listWarehouses: () => of([PH]) } },
      { provide: AuthService, useValue: { user: () => ({ warehouse_code: '01', permissions: { [Permission.ALMACEN_UBICACIONES_GESTIONAR]: true } }) } },
      { provide: PermissionsService, useValue: { isAdmin: () => false, has: () => false } },
    ],
  });
  const fix = TestBed.createComponent(AlmacenUbicacionesComponent);
  fix.detectChanges();
  const c = fix.componentInstance;
  const el = fix.nativeElement as HTMLElement;
  const pausa = async () => {
    await fix.whenStable();
    for (let i = 0; i < 8; i++) await Promise.resolve();
    fix.detectChanges();
  };
  const codigos = () => c.filasVisibles().map((f) => f.code).sort();
  return { fix, c, el, pausa, codigos };
}

describe('[UB.CR.8] la mitad vacía se puede listar', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
  });

  it('abre en «Con producto», que es el trabajo de hoy', async () => {
    const { codigos, pausa } = montar();
    await pausa();
    expect(codigos()).toEqual(['BA011']);
  });

  it('«Sin nada» trae las vacías ACTIVAS, y la lista deja de estar vacía', async () => {
    const { c, codigos, pausa } = montar();
    await pausa();
    c.verDesdeResumen('sin');
    await pausa();
    expect(codigos()).toEqual(['BA012', 'BA013']);
  });

  it('⛔ una dada de baja NO es lugar libre: nunca entra en «Sin nada»', async () => {
    const { c, codigos, pausa } = montar();
    await pausa();
    c.verDesdeResumen('sin');
    await pausa();
    expect(codigos()).not.toContain('BA014');
    // control: la de baja existe y «Todas» sí la trae, así que la ausencia de arriba no es
    // que el montaje no la haya cargado.
    c.verDesdeResumen('todas');
    await pausa();
    expect(codigos()).toContain('BA014');
  });

  it('las tres mitades suman el universo activo y no se pisan', async () => {
    const { c, pausa } = montar();
    await pausa();
    expect(c.conProducto().length).toBe(1);
    expect(c.sinProducto().length).toBe(2);
    expect(c.ubicacionesActivas().length).toBe(3);
    expect(c.ubicacionesDeBaja().length).toBe(1);
  });

  it('la cifra de arriba lleva a su lista: un clic en «Sin nada asignado» cambia lo listado', async () => {
    const { c, codigos, pausa } = montar();
    await pausa();
    const sin = c.resumen().find((m) => m.label === 'Sin nada asignado');
    expect(sin?.drill).toBe('sin');          // la cifra es recorrible
    c.verDesdeResumen(sin!.drill!);          // y su llave es la que entiende la pantalla
    await pausa();
    expect(codigos()).toEqual(['BA012', 'BA013']);
  });

  it('el tercer chip existe en la pantalla, con su cuenta', async () => {
    const { el, pausa } = montar();
    await pausa();
    const texto = (el.textContent ?? '').replace(/\s+/g, ' ');
    expect(texto).toContain('Sin nada (2)');
    expect(texto).toContain('Con producto (1)');
  });

  it('sin conteos todavía no se inventa una mitad vacía', () => {
    // `resumenDeContenido` con `medido: false` no publica ningún cero, y `sinProducto()` tampoco
    // puede decir quién está vacía: es «todavía no sé», no «ninguna tiene» (ADR-056).
    expect(resumenDeContenido(471, 0, false).some((m) => m.value === 0)).toBe(false);
    expect(resumenDeContenido(471, 0, false).some((m) => m.drill === 'sin')).toBe(false);
  });

  it('las tres cifras medidas son recorribles, y ninguna otra finge serlo', () => {
    const r = resumenDeContenido(370, 354, true, 24);
    expect(r.map((m) => m.drill)).toEqual(['con', 'sin', 'baja']);
    expect(r.every((m) => !!m.drillLabel)).toBe(true);
  });
});
