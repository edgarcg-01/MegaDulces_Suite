import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { CancelacionDecidida, CancelacionDelVale, CancelacionPedida } from '@megadulces/contracts';
import { CancelarSolicitudDialogComponent } from './cancelar-solicitud-dialog.component';
import type { ValeGasto } from '../comprobaciones.service';

/**
 * `[PGP.122.23]` El diálogo de quien pidió el gasto. Lo que se prueba es lo que viaja (el payload que el servidor ejerce
 * en `database/tests/test-newdb-cancelacion-solicitud.js`) y que un motivo corto no mande nada.
 */
const CAN = (over: Partial<CancelacionDelVale> = {}): CancelacionDelVale => ({
  camino: 'automatica', porque_no: null, aviso: null, pedida: null, cancelada: null, negada: null, ...over,
});
const V = (cancelacion: CancelacionDelVale = CAN()): ValeGasto => ({
  id: 'p1', folio_solicitud: null, sucursal: '05', fecha_gasto: '2026-12-08', created_at: '2026-12-08', importe: 1160,
  departamento: null, proveedor: 'GASOLINERA', comentarios: null, created_by: 'ana_perez', status: 'recibida',
  motivo_rechazo: null, files: [], cancelacion,
} as unknown as ValeGasto);

describe('[PGP.122.23] CancelarSolicitudDialogComponent', () => {
  let fix: ComponentFixture<CancelarSolicitudDialogComponent>;
  let c: CancelarSolicitudDialogComponent;
  let http: HttpTestingController;

  const montar = (v: ValeGasto) => {
    fix = TestBed.createComponent(CancelarSolicitudDialogComponent);
    c = fix.componentInstance;
    fix.componentRef.setInput('vale', v);
    fix.componentRef.setInput('open', true);
    fix.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CancelarSolicitudDialogComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('sin firmar: «Cancelar solicitud», y dice que se cancela al confirmar', () => {
    montar(V());
    expect(c.titulo()).toBe('Cancelar solicitud');
    expect(c.queva()).toMatch(/se cancela al confirmar/);
  });

  it('firmada: «Pedir cancelación», y avisa si ya tiene su comprobación', () => {
    montar(V(CAN({ camino: 'autorizacion', aviso: 'Ya tiene su comprobación 0010009 en Kepler: quien autorice tendrá que cancelarla primero en Kepler.' })));
    expect(c.titulo()).toBe('Pedir cancelación');
    expect(document.body.textContent).toContain('Ya tiene su comprobación 0010009');
  });

  it('⛔ con el motivo corto no manda nada: dice cuántos caracteres faltan', () => {
    montar(V());
    c.motivo.set('corto');
    c.enviar();
    expect(c.corto()).toBe(true);
    expect(c.faltan()).toBe(5);
    http.expectNone((r) => r.url.endsWith('/finance/expenses/cancelaciones'));
  });

  it('manda el vale y el motivo (el payload que el servidor espera) y avisa a la página', () => {
    montar(V());
    const hechos: CancelacionPedida[] = [];
    c.hecho.subscribe((r) => hechos.push(r));
    c.motivo.set('  El viaje   se canceló  ');
    c.enviar();
    // Un segundo clic mientras espera no manda otra vez.
    c.enviar();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/cancelaciones'));
    expect(req.request.body).toEqual({ proof_id: 'p1', motivo: 'El viaje se canceló' });
    req.flush({ id: 'a1', proof_id: 'p1', camino: 'automatica', estado: 'cancelada' });
    expect(hechos).toEqual([{ id: 'a1', proof_id: 'p1', camino: 'automatica', estado: 'cancelada' }]);
    expect(c.open()).toBe(false);
  });

  it('si el servidor no deja, lo dice con su motivo y el diálogo se queda', () => {
    montar(V());
    c.motivo.set('El viaje se canceló');
    c.enviar();
    http.expectOne((r) => r.url.endsWith('/finance/expenses/cancelaciones'))
      .flush({ message: 'La solicitud cambió mientras tanto (quizá ya la firmaron): vuelve a abrirla.' }, { status: 409, statusText: 'Conflict' });
    expect(c.error()).toBe('La solicitud cambió mientras tanto (quizá ya la firmaron): vuelve a abrirla.');
    expect(c.open()).toBe(true);
    expect(c.enviando()).toBe(false);
  });

  it('salir con un motivo escrito pregunta antes de tirarlo', () => {
    montar(V());
    c.motivo.set('algo escrito');
    c.pedirSalir();
    expect(c.confirmarSalir()).toBe(true);
    expect(c.open()).toBe(true);
  });

  /**
   * `[PGP.122.23]` DS76: Aprobación abre el mismo diálogo para que quien autoriza la cancele en el acto. Va a OTRA ruta
   * (`desde-aprobacion`, la que ejerce `test-newdb-cancelacion-solicitud.js`) y avisa por `cancelada`, no por `hecho`.
   */
  describe('DS76: quien autoriza', () => {
    const montarAutoriza = (v: ValeGasto) => {
      fix = TestBed.createComponent(CancelarSolicitudDialogComponent);
      c = fix.componentInstance;
      fix.componentRef.setInput('vale', v);
      fix.componentRef.setInput('modo', 'quien_autoriza');
      fix.componentRef.setInput('open', true);
      fix.detectChanges();
    };

    it('sin firmar o firmada, se cancela al confirmar y dice que se le avisa a quien la pidió', () => {
      // El vale de Aprobación no trae `cancelacion`: la puerta la decide el servidor.
      montarAutoriza(V(undefined as unknown as CancelacionDelVale));
      expect(c.titulo()).toBe('Cancelar solicitud');
      expect(c.queva()).toBe('Nadie la ha firmado: se cancela al confirmar y le avisamos a quien la pidió.');
      fix.componentRef.setInput('vale', { ...V(), folio_solicitud: '0000091', status: 'validada' } as ValeGasto);
      fix.detectChanges();
      expect(c.titulo()).toBe('Cancelar solicitud');
      expect(c.queva()).toBe('Ya está firmada: se cancela al confirmar, también en Kepler (0000091), y le avisamos a quien la pidió.');
    });

    it('manda el vale y el motivo a desde-aprobacion y avisa por «cancelada» (no por «hecho»)', () => {
      montarAutoriza(V());
      const canceladas: CancelacionDecidida[] = [];
      const hechos: CancelacionPedida[] = [];
      c.cancelada.subscribe((r) => canceladas.push(r));
      c.hecho.subscribe((r) => hechos.push(r));
      c.motivo.set('  La solicitaron   cancelar ');
      c.enviar();
      c.enviar(); // el segundo clic mientras espera no manda otra vez
      http.expectNone((r) => r.url.endsWith('/finance/expenses/cancelaciones'));
      const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/cancelaciones/desde-aprobacion'));
      expect(req.request.body).toEqual({ proof_id: 'p1', motivo: 'La solicitaron cancelar' });
      req.flush({ id: 'c7', proof_id: 'p1', estado: 'executed', resultado: 'Cancelada antes de firmarse: Kepler no la tenía' });
      expect(canceladas).toEqual([{ id: 'c7', proof_id: 'p1', estado: 'executed', resultado: 'Cancelada antes de firmarse: Kepler no la tenía' }]);
      expect(hechos).toEqual([]);
      expect(c.open()).toBe(false);
    });

    it('⛔ si el servidor no deja (es tuya, gasto vivo), lo dice y el diálogo se queda', () => {
      montarAutoriza(V());
      c.motivo.set('La solicitaron cancelar');
      c.enviar();
      http.expectOne((r) => r.url.endsWith('/cancelaciones/desde-aprobacion'))
        .flush({ message: 'Tú pediste este gasto: cancélala desde «Mis gastos».' }, { status: 403, statusText: 'Forbidden' });
      expect(c.error()).toContain('Tú pediste este gasto');
      expect(c.open()).toBe(true);
      expect(c.enviando()).toBe(false);
    });
  });
});
