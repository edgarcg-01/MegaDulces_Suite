import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LabelPrintsResponse, WarehouseLocationRow } from '@megadulces/contracts';
import { UbicacionesEtiquetasNivelComponent } from './ubicaciones-etiquetas-nivel.component';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';

/** `[ICR.Z.P2]` Imprimir etiquetas de nivel: elegir anaqueles, «sólo las que faltan», papel y el botón con su cuenta. */

const WH = { id: 'w-yur', code: '08', name: 'Yurécuaro' };
const fila = (code: string, extra: Partial<WarehouseLocationRow> = {}): WarehouseLocationRow => ({
  id: `id-${code}`, warehouse_id: WH.id, warehouse_code: WH.code, code, label: null, familia: 'ubicacion',
  zona: code[0] as 'T' | 'B', pasillo: code[1], rack: Number(code.slice(2, 4)), nivel: Number(code.slice(4)),
  tipo: null, estado: 'activa', motivo_estado: null, pick_sequence: null, renglones_con_cantidad: 0, renglones_totales: 0,
  productos_asignados: 0, updated_at: '2026-12-02T00:00:00Z', ...extra,
});
const UBIC = ['TC061', 'TC062', 'TC063', 'TC071', 'TC072', 'TA011', 'BA011'].map((c) => fila(c));

function montar(impresas: LabelPrintsResponse | 'error') {
  const api = {
    labelPrints: vi.fn(() => (impresas === 'error' ? throwError(() => new HttpErrorResponse({ status: 0 })) : of(impresas))),
    registerLabelPrints: vi.fn(() => of({ print_batch_id: 'b', anotadas: 2, ignoradas: 0, printed_at: '2026-12-02T16:42:00Z' })),
  };
  TestBed.configureTestingModule({ imports: [UbicacionesEtiquetasNivelComponent], providers: [{ provide: AlmacenUbicacionesCatalogoService, useValue: api }] });
  const fix = TestBed.createComponent(UbicacionesEtiquetasNivelComponent);
  fix.componentRef.setInput('warehouse', WH);
  fix.componentRef.setInput('ubicaciones', UBIC);
  fix.componentRef.setInput('zonaInicial', 'T');
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  const texto = () => el.textContent?.replace(/\s+/g, ' ') ?? '';
  const boton = (t: RegExp) => Array.from(el.querySelectorAll('button')).find((b) => t.test((b.textContent ?? '').replace(/\s+/g, ' ')));
  return { fix, el, api, texto, boton, c: fix.componentInstance };
}

describe('[ICR.Z.P2] Etiquetas de nivel', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('⭐ dice la sucursal, lista los anaqueles de la zona con lo que les falta, y sin elegir no imprime', () => {
    const { el, texto, boton, api } = montar({ medido: true, warehouse_id: WH.id, impresas: [{ bin_id: 'id-TC061', veces: 1, ultima_at: 'x', ultima_por: 'Ana' }] });
    expect(api.labelPrints).toHaveBeenCalledWith(WH.id);
    expect(texto()).toContain('Etiquetas de nivel · Yurécuaro');
    const rotulos = Array.from(el.querySelectorAll('.en-rack')).map((b) => b.getAttribute('aria-label'));
    expect(rotulos).toEqual(['TA01, 1 nivel · sin imprimir', 'TC06, 3 niveles · faltan 2', 'TC07, 2 niveles · sin imprimir']);
    expect(texto()).toContain('Elige uno o más anaqueles.');
    expect(boton(/^Imprimir/)?.disabled).toBe(true);
  });

  it('⭐ «sólo las que faltan» cuenta sin lo ya impreso; quitarlo las cuenta todas', () => {
    const { fix, c, boton } = montar({ medido: true, warehouse_id: WH.id, impresas: [{ bin_id: 'id-TC061', veces: 1, ultima_at: 'x', ultima_por: 'Ana' }] });
    c.toggle('TC06');
    fix.detectChanges();
    expect(c.etiquetas().map((e) => e.code)).toEqual(['TC062', 'TC063']);
    expect(boton(/Imprimir 2 etiquetas/)?.disabled).toBe(false);
    c.soloFaltan.set(false);
    fix.detectChanges();
    expect(c.etiquetas().map((e) => e.code)).toEqual(['TC061', 'TC062', 'TC063']);
  });

  it('⭐ «Elegir los de tienda» toma todos los anaqueles de la zona, en orden de recorrido', () => {
    const { fix, c, boton } = montar({ medido: true, warehouse_id: WH.id, impresas: [] });
    boton(/Elegir los 3 de tienda/)!.click();
    fix.detectChanges();
    expect([...c.seleccion()].sort()).toEqual(['TA01', 'TC06', 'TC07']);
    expect(c.etiquetas().map((e) => e.code)).toEqual(['TA011', 'TC061', 'TC062', 'TC063', 'TC071', 'TC072']);
  });

  it('⛔ NEGATIVA: si no se pudo leer lo impreso, NO se pinta como «ninguna impresa»: se dice y se imprimen todas', () => {
    const { fix, c, texto } = montar('error');
    c.toggle('TC06');
    fix.detectChanges();
    expect(texto()).toContain('No se pudo revisar qué ya se imprimió.');
    expect(texto()).not.toContain('sin imprimir');
    expect(c.soloFaltan()).toBe(false);
    expect(c.etiquetas().length).toBe(3);
  });

  it('⛔ NEGATIVA: sin la migración (no medido) el filtro queda apagado y lo dice', () => {
    const { fix, c, texto } = montar({ medido: false, warehouse_id: WH.id, motivo: 'Todavía no se registra qué etiquetas se imprimieron (falta aplicar la migración).' });
    fix.detectChanges();
    expect(texto()).toContain('falta aplicar la migración');
    expect(c.soloFaltan()).toBe(false);
  });

  it('⛔ NEGATIVA: «otra medida» fuera de rango deshabilita imprimir y dice por qué', () => {
    const { fix, c, texto, boton } = montar({ medido: true, warehouse_id: WH.id, impresas: [] });
    c.toggle('TC06');
    c.pickPapel('rollo_medida');
    c.ancho.set(10);
    fix.detectChanges();
    expect(texto()).toContain('El ancho va de 40 a 110 mm.');
    expect(boton(/Imprimir 3 etiquetas/)?.disabled).toBe(true);
  });
});
