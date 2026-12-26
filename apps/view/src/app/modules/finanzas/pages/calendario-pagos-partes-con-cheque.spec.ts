import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { FinanzasCalendarioPagosComponent } from './finanzas-calendario-pagos.component';
import type { PaymentCalendarAllocation } from '@megadulces/contracts';

/**
 * `[PGP.234]` La nómina sale en transferencia y cheques (Francisco, 2026-11-30): «Preparar pago» parte el pago en partes,
 * cada una con su método; un cheque lleva su número y a nombre de quién va (DVT2–DVT4). Monta la pantalla entera.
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
    { id: 'BTE-7744', label: 'BANORTE 7744', bank: 'BANORTE', kind: 'bank' },
    { id: 'SANT-2169', label: 'SANTANDER 2169', bank: 'SANTANDER', kind: 'bank' },
    { id: 'BBVA-5712', label: 'BBVA 5712', bank: 'BBVA', kind: 'bank' },
  ]);
  const pintar = () => { fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck(); fixture.detectChanges(); };
  return { fixture, c, http, pintar };
}

const pago = (importe: number, beneficiario: string) =>
  ({ id: 'P-1', status: 'pending', amount_assigned: importe, items: [{ es_anticipo: false, beneficiary: beneficiario, applied_amount: importe }],
    payment_method: null, bank_account_id: null, reference_text: null, payee_name_text: null }) as unknown as PaymentCalendarAllocation;

function abrir(c: FinanzasCalendarioPagosComponent, a: PaymentCalendarAllocation, metodo: string, origen: string) {
  c.openPrepare(a);
  c.prepMethod = metodo;
  c.prepOriginId = origen;
  c.prepAccountId = null;
  c.prepDestination = 'BANORTE · CLABE 072180001234567894';
  c.prepareVisible = true;
}
const envios = (http: HttpTestingController, ruta: RegExp) => http.match(() => true).filter((r) => ruta.test(r.request.url));

describe('[PGP.234] la nómina en transferencia y cheques', () => {
  it('con cheque elegido se puede partir; cada parte elige su método y un cheque pide número y nombre', () => {
    const { c, pintar } = montar();
    abrir(c, pago(104546.4, 'NOMINA'), 'cheque', 'SANT-2169');
    pintar();
    expect(c.puedePartir()).toBe(true);
    expect(document.body.textContent ?? '').toContain('Sale en varias partes');
    c.activarVarias(true);
    pintar();
    expect(c.prepPartes.map((p) => p.metodo)).toEqual(['cheque', 'cheque']);
    // En la nómina el nombre NO se precarga: la factura dice «NOMINA», no la persona que cobra.
    expect(c.prepPartes.map((p) => p.nombre)).toEqual(['', '']);
    expect(document.querySelectorAll('input[aria-label^="Número del cheque de la parte"]').length).toBe(2);
    expect(document.querySelectorAll('input[aria-label^="A nombre de quién va el cheque de la parte"]').length).toBe(2);
  });

  it('la de PH: 1 transferencia + 2 cheques viaja a «preparar-en-partes» con el método, número y nombre de cada parte', () => {
    const { c, http } = montar();
    abrir(c, pago(104546.4, 'NOMINA'), 'transferencia', 'BTE-7744');
    c.activarVarias(true);
    c.agregarTransferencia();
    c.prepPartes = [
      { amount: '90,000.00', origin: 'BTE-7744', metodo: 'transferencia', numero: '', nombre: '' },
      { amount: '2187.60', origin: 'SANT-2169', metodo: 'cheque', numero: '17219', nombre: ' María del  Carmen Pérez ' },
      { amount: '', origin: 'SANT-2169', metodo: 'cheque', numero: '17220', nombre: 'Gerardo Castro Ramírez' },
    ];
    c.confirmPrepare();
    const e = envios(http, /preparar-en-partes/);
    expect(e).toHaveLength(1);
    expect(envios(http, /preparar-en-transferencias/)).toHaveLength(0);
    expect(e[0].request.body).toEqual({
      supplier_payment_account_id: null, destination_account_text: 'BANORTE · CLABE 072180001234567894',
      partes: [
        { payment_method: 'transferencia', amount: 90000, bank_account_id: 'BTE-7744' },
        { payment_method: 'cheque', amount: 2187.6, bank_account_id: 'SANT-2169', reference_text: '17219', payee_name_text: 'María del Carmen Pérez' },
        { payment_method: 'cheque', amount: 12358.8, bank_account_id: 'SANT-2169', reference_text: '17220', payee_name_text: 'Gerardo Castro Ramírez' },
      ],
    });
  });

  it('[PGP.234.1] la nómina llega a 20 partes y viajan las 20; en 30 el botón se quita y se dice el máximo', () => {
    const { c, http, pintar } = montar();
    abrir(c, pago(174405.4, 'NOMINA'), 'transferencia', 'BTE-7744');
    c.activarVarias(true);
    for (let i = 0; i < 18; i++) c.agregarTransferencia();
    pintar();
    expect(c.prepPartes).toHaveLength(20);
    expect(document.body.textContent ?? '').toContain('Otra parte');
    c.prepPartes.slice(0, -1).forEach((p) => { p.amount = '2295.80'; });
    c.confirmPrepare();
    const e = envios(http, /preparar-en-transferencias/);
    expect(e).toHaveLength(1);
    const filas = e[0].request.body.transferencias as { amount: number }[];
    expect(filas).toHaveLength(20);
    expect(filas[19].amount).toBe(130785.2);
    for (let i = 0; i < 15; i++) c.agregarTransferencia();
    pintar();
    expect(c.prepPartes).toHaveLength(30);
    expect(document.body.textContent ?? '').not.toContain('Otra parte');
    expect(document.body.textContent ?? '').toContain('en 30 partes como máximo');
  });

  it('⛔ un cheque sin número o sin nombre se dice y no se manda', () => {
    const { c, http } = montar();
    abrir(c, pago(1000, 'NOMINA'), 'transferencia', 'BTE-7744');
    c.activarVarias(true);
    c.prepPartes = [
      { amount: '600', origin: 'BTE-7744', metodo: 'transferencia', numero: '', nombre: '' },
      { amount: '', origin: 'SANT-2169', metodo: 'cheque', numero: '', nombre: 'Alguien Pérez' },
    ];
    c.confirmPrepare();
    expect(c.prepPartesError()).toBe('La parte 2 es un cheque: escribe su número.');
    c.prepPartes[1].numero = '17301'; c.prepPartes[1].nombre = ' ';
    c.confirmPrepare();
    expect(c.prepPartesError()).toBe('La parte 2 es un cheque: escribe a nombre de quién va.');
    expect(envios(http, /preparar-en/)).toHaveLength(0);
  });

  it('el tope de BBVA es por transferencia: un cheque de BBVA de $1,500,000.00 se manda; la transferencia, no', () => {
    const { c, http } = montar();
    abrir(c, pago(2000000, 'PROVEEDOR GRANDE'), 'transferencia', 'BTE-7744');
    c.activarVarias(true);
    c.prepPartes = [
      { amount: '1500000', origin: 'BBVA-5712', metodo: 'cheque', numero: '9001', nombre: 'PROVEEDOR GRANDE' },
      { amount: '', origin: 'BTE-7744', metodo: 'transferencia', numero: '', nombre: '' },
    ];
    c.confirmPrepare();
    expect(envios(http, /preparar-en-partes/)).toHaveLength(1);
    c.prepPartes = [
      { amount: '1500000', origin: 'BBVA-5712', metodo: 'transferencia', numero: '', nombre: '' },
      { amount: '', origin: 'SANT-2169', metodo: 'cheque', numero: '17400', nombre: 'PROVEEDOR GRANDE' },
    ];
    c.confirmPrepare();
    // La parte que topa ES una transferencia: el aviso lo dice así.
    expect(c.prepPartesError()).toMatch(/La transferencia 1 es de \$1,500,000\.00 y sale de BBVA/);
  });

  it('CONTROL: todo en transferencias sigue yendo a «preparar-en-transferencias» (PGP.190 no cambia)', () => {
    const { c, http } = montar();
    abrir(c, pago(900, 'PROVEEDOR SA'), 'transferencia', 'BTE-7744');
    c.activarVarias(true);
    c.prepPartes[0].amount = '600';
    c.confirmPrepare();
    const e = envios(http, /preparar-en-transferencias/);
    expect(e).toHaveLength(1);
    expect(e[0].request.body.transferencias).toEqual([{ amount: 600, bank_account_id: 'BTE-7744' }, { amount: 300, bank_account_id: 'BTE-7744' }]);
  });

  it('un cheque de proveedor nace a nombre de su factura; el cheque entero manda «a nombre de»', () => {
    const { c, http, pintar } = montar();
    abrir(c, pago(2500, 'Dulces del Bajío'), 'cheque', 'SANT-2169');
    pintar();
    expect(c.prepNombre).toBe('Dulces del Bajío');
    c.prepReference = '17500';
    c.prepNombre = 'Juana Pérez';
    c.confirmPrepare();
    const e = envios(http, /\/preparar$/);
    expect(e).toHaveLength(1);
    expect(e[0].request.body).toMatchObject({ payment_method: 'cheque', reference_text: '17500', payee_name_text: 'Juana Pérez' });
  });
});
