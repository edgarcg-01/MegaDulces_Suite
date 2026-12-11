import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { FinanzasCalendarioPagosComponent } from './finanzas-calendario-pagos.component';
import type { CorteEvidenciaHttp, CorteLiberacionRow } from '@megadulces/contracts';

/**
 * `[PGP.257]` Desbloquear a mano una factura «por confirmar» sin que la misma deuda se pague dos veces (Francisco, 2026-12-08).
 * Monta la pantalla entera. Vectores sintéticos (el repo es público): la forma del caso medido —una factura de sucursal
 * cuya copia en Oficinas sigue sin pagar—, sin nombres ni montos reales.
 */
function montar(conLlave = true) {
  const llaves = [Permission.FINANCE_PAYMENTS_VER, Permission.FINANCE_PAYMENTS_GESTIONAR, ...(conLlave ? [Permission.FINANCE_CORTE_LIBERAR] : [])];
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
  const d = c.dlgLiberar();   // el diálogo «Desbloquear factura por confirmar», en su componente
  const pintar = () => { fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck(); fixture.detectChanges(); };
  return { fixture, c, d, http, pintar };
}

const SUC = 'oblig:01|20|1|0000123';
const COPIA = 'oblig:00|20|1|0009999';
const obl = (entity_ref: string, branch: string, folio: string) => ({
  obligation_source: 'kepler_payable', obligation_id: `id-${folio}`, entity_ref, branch_code: branch, original_due_date: '2026-09-15',
  beneficiary: 'PROVEEDOR DE PRUEBA', concept: folio, doc_ref: branch === '00' ? '10-123' : '10-9123', classification: 'proveedor_mercancia',
  available_amount: 1000, original_amount: 1000,
});
const evidencia = (x: Partial<CorteEvidenciaHttp> = {}): CorteEvidenciaHttp => ({
  entity_ref: SUC, sucursal: '01', proveedor: 'CZZ001', folio: '0000123', referencia: '10-9123', importe: 1000, pendiente: 1000,
  vencimiento: '2026-09-15', pagos_en_oficinas: [], notas: [], liberada: null,
  copias: [{ entity_ref: COPIA, folio: '0009999', referencia: '10-123', importe: 1000, saldo: 1000, de_otra_factura: false, en_calendario: null }],
  ...x,
});
const liberacion: CorteLiberacionRow = { entity_ref: SUC, bloquea: [COPIA], motivo: 'revisado con contabilidad', por: 'ana', cuando: '2026-12-08T16:00:00.000Z' };
const texto = (el: HTMLElement) => (el.textContent ?? '').replace(/\s+/g, ' ');

describe('[PGP.257] desbloquear a mano una factura «por confirmar»', () => {
  // El botón en la lista (dentro del panel «Agregar» de un día) lo mide la prueba visual; aquí, quién lo ve.
  it('sólo con FINANCE_CORTE_LIBERAR se puede desbloquear; la factura bloqueada sigue en «por confirmar»', () => {
    for (const conLlave of [true, false]) {
      TestBed.resetTestingModule();
      const { c } = montar(conLlave);
      c.obligations.set([obl(SUC, '01', '0000123')] as never);
      c.corteSueltas.set(new Set());
      c.corteLiberaciones.set([]);
      expect(c.puedeLiberar()).toBe(conLlave);
      expect(c.obligacionesEnRevision().length).toBe(1);
      expect(c.obligacionesProgramables().length).toBe(0);
    }
  });

  it('la desbloqueada se puede agregar y dice quién y cuándo; su copia de Oficinas sale de «por confirmar» a su propio bloque', () => {
    const { c } = montar();
    c.obligations.set([obl(SUC, '01', '0000123'), obl(COPIA, '00', '0009999')] as never);
    c.corteSueltas.set(new Set());
    c.corteLiberaciones.set([liberacion]);
    expect(c.obligacionesProgramables().map((o) => o.entity_ref)).toEqual([SUC]);
    // ⛔ La copia ya está decidida: no infla el «por confirmar» (auditoría: 2 por confirmar cuando esperaba 1).
    expect(c.obligacionesEnRevision().length).toBe(0);
    expect(c.copiasNoAgendables().map((o) => o.entity_ref)).toEqual([COPIA]);
    expect(c.copiasNoAgendablesTotal()).toBe(1000);
    expect(c.textoCopiaBloqueada(c.copiasNoAgendables()[0] as never)).toMatch(/^Copia de Oficinas de .*0000123, que ana desbloqueó el 8 dic: se paga por ésa\.$/);
    // El renglón dice quién y cuándo; el motivo va plegado aparte, completo.
    expect(c.porQueSeSolto(c.obligacionesProgramables()[0] as never)).toBe('antes del corte: la desbloqueó ana el 8 dic');
  });

  it('⛔ si los desbloqueos no se pudieron leer, la desbloqueada sigue bloqueada (falla cerrado)', () => {
    const { c } = montar();
    c.obligations.set([obl(SUC, '01', '0000123')] as never);
    c.corteSueltas.set(new Set());
    c.corteLiberaciones.set(null);
    expect(c.obligacionesProgramables().length).toBe(0);
    expect(c.obligacionesEnRevision().length).toBe(1);
  });

  it('el diálogo pide la evidencia, dice qué copia bloquea y manda el motivo sin confirmar cuando no hay señal de pago', () => {
    const { c, d, http, pintar } = montar();
    d.abrir(obl(SUC, '01', '0000123') as never);
    const pedida = http.expectOne((r) => r.url.endsWith('/corte-evidencia'));
    expect(pedida.request.params.get('entity_ref')).toBe(SUC);
    pedida.flush(evidencia());
    pintar();
    const v = d.veredicto();
    expect(v?.no).toBeNull();
    expect(v?.bloquea.map((x) => x.folio)).toEqual(['0009999']);
    expect(v?.confirmar).toBe(false);
    const dlg = texto(document.body);
    expect(dlg).toContain('Desbloquear factura por confirmar');
    expect(dlg).toContain('sin pagar');
    expect(dlg).toContain('Se bloquea su copia de Oficinas sin pagar (0009999): sólo se paga una.');
    expect(d.puedeConfirmar()).toBe(false);   // ⛔ sin motivo
    d.motivo.set('corta');
    expect(d.puedeConfirmar()).toBe(false);   // ⛔ motivo de menos de 10
    d.motivo.set('revisado con contabilidad');
    expect(d.puedeConfirmar()).toBe(true);
    d.confirmar();
    d.confirmar();   // ⛔ el doble clic no manda dos
    const post = http.match((r) => r.method === 'POST' && r.url.endsWith('/corte-liberaciones'));
    expect(post.length).toBe(1);
    expect(post[0].request.body).toEqual({ entity_ref: SUC, reason: 'revisado con contabilidad' });
    post[0].flush(liberacion);
    http.match(() => true);
    expect(d.visible()).toBe(false);
    expect(c.corteLiberaciones()?.[0]?.entity_ref).toBe(SUC);
    // Lo escrito se limpia al desbloquear: la siguiente factura no hereda el motivo.
    expect(d.motivo()).toBe('');
  });

  it('cerrar con Esc y reabrir la MISMA factura conserva el motivo; otra factura empieza en blanco', () => {
    const { c, d, http } = montar();
    d.abrir(obl(SUC, '01', '0000123') as never);
    http.expectOne((r) => r.url.endsWith('/corte-evidencia')).flush(evidencia());
    d.motivo.set('revisado con contabilidad');
    d.confirmo.set(true);
    d.visible.set(false);   // Esc
    d.abrir(obl(SUC, '01', '0000123') as never);
    http.expectOne((r) => r.url.endsWith('/corte-evidencia')).flush(evidencia());
    expect(d.motivo()).toBe('revisado con contabilidad');
    expect(d.confirmo()).toBe(true);
    d.visible.set(false);
    d.abrir(obl('oblig:02|20|1|0000777', '02', '0000777') as never);
    http.expectOne((r) => r.url.endsWith('/corte-evidencia')).flush(evidencia({ entity_ref: 'oblig:02|20|1|0000777' }));
    expect(d.motivo()).toBe('');
    expect(d.confirmo()).toBe(false);
  });

  it('con un pago de Oficinas por su importe exige confirmar nombrando el pago, y lo manda', () => {
    const { c, d, http, pintar } = montar();
    d.abrir(obl(SUC, '01', '0000123') as never);
    http.expectOne((r) => r.url.endsWith('/corte-evidencia')).flush(evidencia({ copias: [], pagos_en_oficinas: [{ folio: '0000555', tipo: 26, importe: 1000, fecha: '2026-09-20' }] }));
    pintar();
    expect(d.veredicto()?.confirmar).toBe(true);
    expect(texto(document.body)).toContain('Revisé lo de arriba: esta factura sigue sin pagarse (el pago de Oficinas 0000555 es de otra).');
    d.motivo.set('el pago de Oficinas es de otra factura');
    expect(d.puedeConfirmar()).toBe(false);   // ⛔ sin confirmar
    d.confirmo.set(true);
    expect(d.puedeConfirmar()).toBe(true);
    d.confirmar();
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/corte-liberaciones'));
    expect(post.request.body).toEqual({ entity_ref: SUC, reason: 'el pago de Oficinas es de otra factura', confirmo_sin_pagar: true });
  });

  it('⛔ si su copia ya está en un pago, lo dice, no ofrece «Desbloquear» y lleva a ese pago', () => {
    const { c, d, http, pintar } = montar();
    d.abrir(obl(SUC, '01', '0000123') as never);
    http.expectOne((r) => r.url.endsWith('/corte-evidencia')).flush(evidencia({
      copias: [{ entity_ref: COPIA, folio: '0009999', referencia: '10-123', importe: 1000, saldo: 1000, de_otra_factura: false, en_calendario: '2026-12-08' }],
    }));
    pintar();
    expect(d.veredicto()?.no).toMatch(/0009999 ya está en el pago del 8 dic/);
    const botones = [...document.body.querySelectorAll('p-dialog button')].map((b) => (b.textContent ?? '').trim());
    expect(botones).not.toContain('Desbloquear factura');
    expect(botones).toContain('Ir al pago del 8 dic');
    d.motivo.set('revisado con contabilidad');
    expect(d.puedeConfirmar()).toBe(false);
  });

  it('el rechazo del servidor se queda en el diálogo con su mensaje', () => {
    const { c, d, http } = montar();
    d.abrir(obl(SUC, '01', '0000123') as never);
    http.expectOne((r) => r.url.endsWith('/corte-evidencia')).flush(evidencia());
    d.motivo.set('revisado con contabilidad');
    d.confirmar();
    http.expectOne((r) => r.method === 'POST').flush({ message: 'Su copia de Oficinas 0009999 ya está en el pago del 9 dic.' }, { status: 409, statusText: 'Conflict' });
    expect(d.visible()).toBe(true);
    expect(d.error()).toMatch(/ya está en el pago del 9 dic/);
  });

  it('sin permiso y sin red, el error lo dice con palabras de Finanzas; si la evidencia no llegó, se puede reintentar', () => {
    const { c, d, http, pintar } = montar();
    d.abrir(obl(SUC, '01', '0000123') as never);
    http.expectOne((r) => r.url.endsWith('/corte-evidencia')).error(new ProgressEvent('error'), { status: 0, statusText: '' });
    pintar();
    expect(d.error()).toBe('No se pudo leer por qué está bloqueada: no hay conexión. Revisa la red y reintenta.');
    const botones = [...document.body.querySelectorAll('p-dialog button')].map((b) => (b.textContent ?? '').trim());
    expect(botones).toContain('Reintentar');
    expect(botones).not.toContain('Desbloquear factura');   // ⛔ sin evidencia no hay botón principal
    d.cargarEvidencia(obl(SUC, '01', '0000123') as never);
    http.expectOne((r) => r.url.endsWith('/corte-evidencia')).flush(evidencia());
    expect(d.error()).toBeNull();
    d.motivo.set('revisado con contabilidad');
    d.confirmar();
    http.expectOne((r) => r.method === 'POST').flush({ message: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });
    expect(d.error()).toBe('No tienes permiso para desbloquear la factura. Lo tiene Tesorería o Finanzas.');
  });
});
