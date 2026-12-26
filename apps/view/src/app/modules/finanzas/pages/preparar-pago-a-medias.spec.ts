import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { limpiarRastroDeSesion } from '@megadulces/ui-web';
import type { PaymentCalendarAllocation } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { FinanzasCalendarioPagosComponent } from './finanzas-calendario-pagos.component';
import { claveAMedias, guardarAMedias, leerAMedias, VERSION_A_MEDIAS, VIGENCIA_A_MEDIAS_MS } from './preparar-pago-a-medias';

/** `[PGP.234.2]` Lo capturado en «Preparar pago» sobrevive a un refresco (Francisco, 2026-12-24). Monta la pantalla entera. */
function montar(sub = 'U-1') {
  TestBed.resetTestingModule();   // como un refresco: la pantalla nace de nuevo; el navegador conserva su almacenamiento
  const llaves = [Permission.FINANCE_PAYMENTS_VER, Permission.FINANCE_PAYMENTS_GESTIONAR];
  TestBed.configureTestingModule({
    imports: [FinanzasCalendarioPagosComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: PermissionsService, useValue: {
        isAdmin: () => false, isSuperadmin: () => false,
        has: (k: string) => llaves.includes(k as Permission), hasExplicit: (k: string) => llaves.includes(k as Permission),
        hasAny: (...ks: string[]) => ks.some((k) => llaves.includes(k as Permission)),
      } },
      { provide: AuthService, useValue: { user: () => ({ sub, permissions: Object.fromEntries(llaves.map((k) => [k, true])) }) } }],
  });
  const fixture = TestBed.createComponent(FinanzasCalendarioPagosComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.match(() => true);
  const c = fixture.componentInstance;
  c.originOpts.set([{ id: 'BTE-7744', label: 'BANORTE 7744', bank: 'BANORTE', kind: 'bank' }]);
  const pintar = () => { fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck(); fixture.detectChanges(); };
  return { c, http, pintar };
}
const pago = (importe: number, mas: object = {}) =>
  ({ id: 'P-1', status: 'pending', amount_assigned: importe, items: [{ es_anticipo: false, beneficiary: 'NOMINA', applied_amount: importe }],
    payment_method: 'transferencia', bank_account_id: 'BTE-7744', reference_text: null, payee_name_text: null, ...mas }) as unknown as PaymentCalendarAllocation;

function capturar20(m: ReturnType<typeof montar>) {
  m.c.openPrepare(pago(174405.4));
  m.c.activarVarias(true);
  for (let i = 0; i < 18; i++) m.c.agregarTransferencia();
  Object.assign(m.c.prepPartes[0], { amount: '2295.80', metodo: 'cheque', numero: '17314', nombre: 'PERSONA DE PRUEBA' });
  Object.assign(m.c.prepPartes[1], { amount: '28467.00' });
  m.pintar();
}
const texto = () => document.body.textContent ?? '';

describe('[PGP.234.2] lo capturado en «Preparar pago» no se pierde', () => {
  beforeEach(() => localStorage.clear());

  it('refrescar a media captura: al abrir el mismo pago vuelven las 20 partes, y se dice', () => {
    capturar20(montar());
    const m = montar();
    m.c.openPrepare(pago(174405.4));
    m.pintar();
    expect(m.c.prepPartes).toHaveLength(20);
    expect(m.c.prepPartes[0]).toMatchObject({ amount: '2295.80', metodo: 'cheque', numero: '17314', nombre: 'PERSONA DE PRUEBA' });
    expect(m.c.prepPartes[1].amount).toBe('28467.00');
    expect(texto()).toContain('Recuperamos lo que llevabas capturado');
  });

  it('teclear en el campo de verdad guarda, sin llamar nada a mano', () => {
    const m = montar();
    m.c.openPrepare(pago(1000));
    m.c.activarVarias(true);
    m.pintar();
    expect(localStorage.getItem(claveAMedias('U-1', 'P-1'))).toBeNull();   // abrir no es capturar
    const campo = document.querySelector<HTMLInputElement>('input[aria-label="Importe de la parte 1"]');
    if (!campo) throw new Error('no se pintó el importe de la parte 1');
    campo.value = '600'; campo.dispatchEvent(new Event('input'));
    m.pintar();
    expect(leerAMedias<{ amount: string }>(claveAMedias('U-1', 'P-1'))?.partes[0].amount).toBe('600');
    expect(texto()).toContain('Tu avance se guarda solo');
  });

  it('otra persona u otro pago no lo ven', () => {
    capturar20(montar());
    const otra = montar('U-2');
    otra.c.openPrepare(pago(174405.4));
    expect(otra.c.prepPartes).toHaveLength(0);
    const m = montar();
    m.c.openPrepare(pago(174405.4, { id: 'P-2' }));
    expect(m.c.prepPartes).toHaveLength(0);
  });

  it('al guardarse el pago se borra; si el servidor lo rechaza, se conserva', () => {
    const m = montar();
    capturar20(m);
    m.c.prepPartes.slice(2, -1).forEach((p) => { p.amount = '100'; });
    m.pintar();
    const enviar = () => { m.c.confirmPrepare(); return m.http.match((r) => /preparar-en-partes/.test(r.url))[0]; };
    enviar().flush({ message: 'no' }, { status: 400, statusText: 'Bad Request' });
    expect(leerAMedias(claveAMedias('U-1', 'P-1'))).not.toBeNull();
    enviar().flush({ original: 'P-1', partes: [] });
    m.pintar();
    expect(leerAMedias(claveAMedias('U-1', 'P-1'))).toBeNull();
  });

  it('si el pago ya se partió, lo guardado no se le pone a la parte que quedó; si sólo cambió el importe, se avisa', () => {
    capturar20(montar());
    const m = montar();
    m.c.openPrepare(pago(180000));
    m.pintar();
    expect(m.c.prepPartes).toHaveLength(20);
    expect(texto()).toContain('ahora es de otro importe');
    const n = montar();
    n.c.openPrepare(pago(2295.8, { transferencia: { parte: 1, de: 20 } }));
    expect(n.c.prepPartes).toHaveLength(0);
  });

  it('«Empezar de cero» lo quita y se puede deshacer', () => {
    capturar20(montar());
    const m = montar();
    m.c.openPrepare(pago(174405.4));
    m.c.vaciarAvance();
    m.pintar();
    expect(m.c.prepPartes).toHaveLength(0);
    expect(leerAMedias(claveAMedias('U-1', 'P-1'))).toBeNull();
    m.c.deshacerVaciado();
    m.pintar();
    expect(m.c.prepPartes).toHaveLength(20);
    expect(leerAMedias(claveAMedias('U-1', 'P-1'))).not.toBeNull();
  });

  it('la sesión vencida lo conserva; el cierre voluntario lo borra; vencido o ilegible se quita', async () => {
    const k = claveAMedias('U-1', 'P-1');
    const b = { v: VERSION_A_MEDIAS, guardado: Date.now(), importe: 1, metodo: null, varias: true, origen: null, cuenta: null, destino: '', caja: '', partes: [{}, {}] };
    guardarAMedias(k, b);
    await limpiarRastroDeSesion({ conservarTrabajoSinEnviar: true });
    expect(leerAMedias(k)).not.toBeNull();
    await limpiarRastroDeSesion();
    expect(leerAMedias(k)).toBeNull();
    guardarAMedias(k, { ...b, guardado: Date.now() - VIGENCIA_A_MEDIAS_MS - 1 });
    expect(leerAMedias(k)).toBeNull();
    localStorage.setItem(k, '{roto');
    expect(leerAMedias(k)).toBeNull();
    expect(localStorage.getItem(k)).toBeNull();
  });

  it('si el navegador no deja guardar, se dice y no se promete', () => {
    const m = montar();
    const espia = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('lleno'); });
    try { capturar20(m); } finally { espia.mockRestore(); }
    expect(m.c.prepAvance()).toBe('no');
    expect(texto()).toContain('no deja guardar tu avance');
  });
});
