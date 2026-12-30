import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { PagadaEnCajaRow } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { FinanzasCalendarioPagosComponent } from './finanzas-calendario-pagos.component';

/** `[PGP.266]` Lo que Caja General ya pagó en efectivo se dice en la pantalla y no se ofrece. Vectores sintéticos (repo público). */
function montar() {
  const llaves: string[] = [Permission.FINANCE_PAYMENTS_VER, Permission.FINANCE_PAYMENTS_GESTIONAR];
  TestBed.configureTestingModule({
    imports: [FinanzasCalendarioPagosComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: PermissionsService, useValue: {
        isAdmin: () => false, isSuperadmin: () => false, has: (k: string) => llaves.includes(k), hasExplicit: (k: string) => llaves.includes(k),
        hasAny: (...ks: string[]) => ks.some((k) => llaves.includes(k)),
      } },
      { provide: AuthService, useValue: { user: () => ({ permissions: Object.fromEntries(llaves.map((k) => [k, true])) }) } }],
  });
  const fixture = TestBed.createComponent(FinanzasCalendarioPagosComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const pintar = () => { fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck(); fixture.detectChanges(); };
  return { c: fixture.componentInstance, http, pintar };
}
const fila = (x: Partial<PagadaEnCajaRow> = {}): PagadaEnCajaRow => ({
  entity_ref: 'oblig:00|20|1|0000123', proveedor: 'PROVEEDOR DE PRUEBA', sucursal: '00', folio: '0000123',
  caja_folio: 'CG-2099-00001', caja_fecha: '2099-03-02', pagado: 1000, pendiente: 1000, ...x,
});
const PARTE = fila({ entity_ref: 'oblig:00|20|1|0000456', folio: '0000456', caja_folio: 'CG-2099-00002', pagado: 400 });

describe('[PGP.266] ya pagadas en caja', () => {
  it('la pantalla las pide al entrar; si no se pueden leer lo dice y no las da por cero', () => {
    const { c, http } = montar();
    const pide = http.match((r) => r.url.endsWith('/pagadas-en-caja'));
    expect(pide.length).toBe(1);
    pide[0].flush('x', { status: 500, statusText: 'error' });
    expect(c.pagadasEnCajaError()).toBe(true);
    expect(c.pagadasEnCaja()).toBeNull();
  });

  it('el bloque trae sólo las pagadas enteras, con su total; la pagada en parte avisa en su renglón de la lista', () => {
    const { c } = montar();
    c.pagadasEnCaja.set([fila(), PARTE]);
    c.obligations.set([{ obligation_source: 'kepler_payable', obligation_id: 'id-456', entity_ref: PARTE.entity_ref, branch_code: '00',
      beneficiary: 'PROVEEDOR DE PRUEBA', concept: '0000456', classification: 'proveedor_mercancia', original_due_date: '2099-03-09', available_amount: 600, original_amount: 1000 }] as never);
    expect(c.pagadasEnCajaVisibles().map((p) => p.folio)).toEqual(['0000123']);
    expect(c.pagadasEnCajaTotal()).toBe(1000);
    expect(c.textoEnCaja(fila())).toContain('CG-2099-00001');
    const [f] = c.filasDeuda();
    expect(f.enCaja).toContain('CG-2099-00002');
    expect(f.enCaja).toContain('$400.00');
    expect(f.importe).toBe('$600.00');
  });

  it('CONTROL: una factura sin egreso no lleva aviso', () => {
    const { c } = montar();
    c.pagadasEnCaja.set([fila()]);
    c.obligations.set([{ obligation_source: 'kepler_payable', obligation_id: 'id-9', entity_ref: 'oblig:08|20|1|0000123', branch_code: '08',
      beneficiary: 'OTRO', concept: '0000123', classification: 'proveedor_mercancia', original_due_date: '2099-03-09', available_amount: 50, original_amount: 50 }] as never);
    expect(c.filasDeuda()[0].enCaja).toBeNull();
  });

  it('buscar la factura (o su folio de caja) abre el bloque solo; lo que no casa no sale', () => {
    const { c } = montar();
    c.pagadasEnCaja.set([fila()]);
    expect(c.pagadasEnCajaAbiertas()).toBe(false);
    c.busqueda.set('00001');
    expect(c.pagadasEnCajaVisibles().length).toBe(1);
    expect(c.pagadasEnCajaAbiertas()).toBe(true);
    c.busqueda.set('nada que ver');
    expect(c.pagadasEnCajaVisibles().length).toBe(0);
  });
});
