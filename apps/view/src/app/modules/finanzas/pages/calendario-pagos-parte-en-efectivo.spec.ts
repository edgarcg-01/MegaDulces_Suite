import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { FinanzasCalendarioPagosComponent } from './finanzas-calendario-pagos.component';
import type { PaymentCalendarAllocation, VencidosConMotivo } from '@megadulces/contracts';

/**
 * `[PGP.263]` R2 (D5): «Preparar pago» parte un pago también en efectivo. Antes sólo admitía transferencia y cheque, y lo que
 * se entregó en efectivo quedaba como «transferencia» desde Caja General, esperando una salida que el banco nunca iba a
 * traer. Monta la pantalla entera, con datos ficticios, y mira lo que viaja al servidor.
 */
function montar() {
  const llaves = [Permission.FINANCE_PAYMENTS_VER, Permission.FINANCE_PAYMENTS_GESTIONAR];
  TestBed.configureTestingModule({
    imports: [FinanzasCalendarioPagosComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: PermissionsService, useValue: {
        isAdmin: () => false, isSuperadmin: () => false,
        has: (k: string) => llaves.includes(k), hasExplicit: (k: string) => llaves.includes(k),
        hasAny: (...ks: string[]) => ks.some((k) => llaves.includes(k)),
      } },
      { provide: AuthService, useValue: { user: () => ({ permissions: Object.fromEntries(llaves.map((k) => [k, true])) }) } }],
  });
  const fixture = TestBed.createComponent(FinanzasCalendarioPagosComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.match(() => true);   // lo que la pantalla lee al entrar: no es de esta prueba
  const c = fixture.componentInstance;
  c.originOpts.set([
    { id: 'BTE', label: 'BANORTE 0001', bank: 'BANORTE', kind: 'bank' },
    { id: 'SANT', label: 'SANTANDER 0002', bank: 'SANTANDER', kind: 'bank' },
    { id: 'CAJA', label: 'CAJA GENERAL (CAJA)', bank: 'CAJA', kind: 'cash' },
  ]);
  const pintar = () => { fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck(); fixture.detectChanges(); };
  return { fixture, c, http, pintar };
}

const pago = (importe: number, extra: Record<string, unknown> = {}) =>
  ({ id: 'P-1', status: 'pending', amount_assigned: importe, items: [{ es_anticipo: false, beneficiary: 'NOMINA', applied_amount: importe }],
    payment_method: null, bank_account_id: null, reference_text: null, payee_name_text: null, ...extra }) as unknown as PaymentCalendarAllocation;

function abrir(c: FinanzasCalendarioPagosComponent, a: PaymentCalendarAllocation, metodo: string, origen: string | null) {
  c.openPrepare(a);
  c.prepMethod = metodo;
  c.prepOriginId = origen;
  c.prepAccountId = null;
  c.prepDestination = 'BANORTE · CLABE 072180001234567894';
  c.prepareVisible = true;
}
const envios = (http: HttpTestingController, ruta: RegExp) => http.match(() => true).filter((r) => ruta.test(r.request.url));
const texto = () => document.body.textContent ?? '';

describe('[PGP.263] una parte en efectivo', () => {
  it('transferencia + efectivo viaja a «preparar-en-partes»: el efectivo con su caja y SIN cuenta de origen', () => {
    const { c, http } = montar();
    abrir(c, pago(10000), 'transferencia', 'BTE');
    c.activarVarias(true);
    c.prepPartes[0].amount = '6,500.50';
    c.prepPartes[1].metodo = 'efectivo';
    c.cambiarMetodoDeParte(c.prepPartes[1]);
    expect(c.prepPartes[1].caja).toBe('Caja General');
    c.confirmPrepare();
    const e = envios(http, /preparar-en/);
    expect(e).toHaveLength(1);
    expect(e[0].request.url).toMatch(/preparar-en-partes$/);
    expect(e[0].request.body).toEqual({
      supplier_payment_account_id: null, destination_account_text: 'BANORTE · CLABE 072180001234567894',
      partes: [
        { payment_method: 'transferencia', amount: 6500.5, bank_account_id: 'BTE' },
        { payment_method: 'efectivo', amount: 3499.5, cash_register_text: 'Caja General' },
      ],
    });
  });

  it('la parte en efectivo pide su caja en vez de la cuenta, y el diálogo dice qué sigue', () => {
    const { c, pintar } = montar();
    abrir(c, pago(10000), 'efectivo', null);
    pintar();
    expect(c.puedePartir()).toBe(true);
    c.activarVarias(true);
    pintar();
    expect(c.prepPartes.map((p) => p.metodo)).toEqual(['efectivo', 'efectivo']);
    expect(document.querySelectorAll('input[aria-label^="Caja de salida de la parte"]').length).toBe(2);
    expect(document.querySelectorAll('[aria-label^="Cuenta de origen de la parte"]').length).toBe(0);
    expect(texto()).toContain('Lo que sale en efectivo no se busca en el banco');
  });

  it('⛔ sin caja se dice y no se manda', () => {
    const { c, http } = montar();
    abrir(c, pago(1000), 'transferencia', 'BTE');
    c.activarVarias(true);
    c.prepPartes = [
      { amount: '600', origin: 'BTE', metodo: 'transferencia', numero: '', nombre: '' },
      { amount: '', origin: null, metodo: 'efectivo', numero: '', nombre: '', caja: '  ' },
    ];
    c.confirmPrepare();
    expect(c.prepPartesError()).toBe('La parte 2 sale en efectivo: escribe de qué caja sale.');
    expect(envios(http, /preparar-en/)).toHaveLength(0);
  });

  it('⛔ CONTROL: la transferencia sin cuenta de origen sigue sin mandarse aunque la otra parte sea en efectivo', () => {
    const { c, http } = montar();
    abrir(c, pago(1000), 'transferencia', null);
    c.activarVarias(true);
    c.prepPartes = [
      { amount: '600', origin: null, metodo: 'transferencia', numero: '', nombre: '' },
      { amount: '', origin: null, metodo: 'efectivo', numero: '', nombre: '', caja: 'Caja General' },
    ];
    c.confirmPrepare();
    expect(c.prepPartesError()).toBe('Elige de qué cuenta sale cada parte.');
    expect(envios(http, /preparar-en/)).toHaveLength(0);
  });

  it('una parte que sale «en transferencia» de una caja avisa, y un clic la pasa a efectivo con esa caja', () => {
    const { c, pintar } = montar();
    abrir(c, pago(1000), 'transferencia', 'CAJA');
    c.activarVarias(true);
    c.prepPartes[1].origin = 'BTE';
    pintar();
    const avisos = [...document.querySelectorAll('.cal-prep-tr .cal-prep-aviso')];
    expect(avisos).toHaveLength(1);
    expect(avisos[0].textContent).toContain('Una caja no transfiere');
    (avisos[0].querySelector('button') as HTMLButtonElement).click();
    pintar();
    expect(c.prepPartes[0]).toMatchObject({ metodo: 'efectivo', caja: 'Caja General', origin: null });
    expect(c.prepPartes[1]).toMatchObject({ metodo: 'transferencia', origin: 'BTE' });
    expect(document.querySelectorAll('.cal-prep-tr .cal-prep-aviso')).toHaveLength(0);
  });

  it('el pago entero «en transferencia» desde la caja avisa igual y se manda en efectivo; desde un banco no avisa', () => {
    const { c, http, pintar } = montar();
    abrir(c, pago(1000), 'transferencia', 'BTE');
    pintar();
    expect(texto()).not.toContain('Una caja no transfiere');
    c.prepOriginId = 'CAJA';
    pintar();
    expect(texto()).toContain('Una caja no transfiere');
    c.pagoAEfectivo();
    pintar();
    expect(texto()).not.toContain('Una caja no transfiere');
    c.confirmPrepare();
    const e = envios(http, /\/preparar$/);
    expect(e).toHaveLength(1);
    expect(e[0].request.body).toMatchObject({ payment_method: 'efectivo', cash_register_text: 'Caja General' });
    expect(e[0].request.body.bank_account_id ?? null).toBeNull();
  });

  it('el renglón del día nombra la parte por cómo sale', () => {
    const { c } = montar();
    expect((['transferencia', 'cheque', 'efectivo'] as const).map((m) => c.palabraDeParte(pago(1, { payment_method: m }))))
      .toEqual(['transferencia', 'cheque, parte', 'efectivo, parte']);
  });

  it('los vencidos en efectivo dicen por qué siguen ahí, sin el nombre del código', () => {
    const { c, pintar } = montar();
    c.vencidos.set({ hoy: '2026-12-17', dias_para_liberar: 7, revisados: 3,
      retenidos: [{ motivo: 'efectivo', pagos: 3, monto: 900 }], cuentas_que_frenan: [], liberables: { pagos: 0, monto: 0 } } as VencidosConMotivo);
    pintar();
    expect(c.porQueSiguen()).toContain('3 salen en efectivo y nadie los ha marcado pagados');
  });
});
