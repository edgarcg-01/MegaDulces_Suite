import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { CancelacionEnLista, CancelacionesDeSolicitudes } from '@megadulces/contracts';
import { CancelacionesSolicitudComponent } from './cancelaciones-solicitud.component';

/**
 * `[PGP.122.23]` La lista de quien autoriza. Lo que se prueba: el orden (lo que pide decisión, primero), que autorizar
 * pide un segundo clic y manda `{ autoriza: true }`, que no autorizar lleva su nota, y que con el gasto vivo no se ofrece
 * autorizar (se dice qué hacer).
 */
const F = (over: Partial<CancelacionEnLista> = {}): CancelacionEnLista => ({
  id: 'c1', proof_id: 'p1', folio_solicitud: '0000635', sucursal: '05', proveedor: 'GASOLINERA', importe: 1160, pidio: 'Ana Pérez',
  motivo: 'El viaje se canceló', pedida_at: '2026-12-08T16:00:00Z', status_vale: 'validada',
  plan: { accion: 'cancelar_en_kepler', folio: '0000635' }, decidida_por: null, decidida_at: null, estado: 'pending_approval', nota: null, ...over,
});
const L = (over: Partial<CancelacionesDeSolicitudes> = {}): CancelacionesDeSolicitudes => ({
  por_autorizar: [], decididas: [], sin_aprobar: [], dias: 30, ...over,
});

describe('[PGP.122.23] CancelacionesSolicitudComponent', () => {
  let fix: ComponentFixture<CancelacionesSolicitudComponent>;
  let c: CancelacionesSolicitudComponent;
  let http: HttpTestingController;

  const montar = (d: CancelacionesDeSolicitudes | null, error: string | null = null) => {
    fix = TestBed.createComponent(CancelacionesSolicitudComponent);
    c = fix.componentInstance;
    fix.componentRef.setInput('datos', d);
    fix.componentRef.setInput('error', error);
    fix.detectChanges();
  };
  const texto = () => (fix.nativeElement.textContent as string).replace(/\s+/g, ' ');
  const boton = (t: string) => [...fix.nativeElement.querySelectorAll('button')]
    .find((b) => (b as HTMLButtonElement).textContent?.replace(/\s+/g, ' ').trim().startsWith(t)) as HTMLButtonElement | undefined;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [CancelacionesSolicitudComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('arriba, cuántas esperan decisión y cuánto; las ya aprobadas antes que las canceladas sin aprobar', () => {
    montar(L({ por_autorizar: [F()], sin_aprobar: [F({ id: 'c9', folio_solicitud: null, estado: 'executed', plan: { accion: 'ya_cerrada' } })] }));
    const t = texto();
    expect(t).toContain('1 cancelación por autorizar · $1,160.00 con IVA');
    expect(t.indexOf('Ya estaban aprobadas')).toBeLessThan(t.indexOf('Canceladas sin aprobar'));
    expect(t).toContain('Al autorizar se cancela en Kepler la solicitud 0000635.');
  });

  it('autorizar pide un segundo clic y manda { autoriza: true }', () => {
    montar(L({ por_autorizar: [F()] }));
    const decididas: unknown[] = [];
    c.decidida.subscribe(() => decididas.push(1));
    boton('Cancelar 0000635')!.click();
    fix.detectChanges();
    http.expectNone((r) => r.url.includes('/decidir'));
    expect(texto()).toContain('¿Cancelar en Kepler la solicitud 0000635?');
    boton('Sí, cancelar')!.click();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/cancelaciones/c1/decidir'));
    expect(req.request.body).toEqual({ autoriza: true, nota: undefined });
    req.flush({ id: 'c1', proof_id: 'p1', estado: 'executed', resultado: 'Cancelada en Kepler, folio 0000635' });
    fix.detectChanges();
    expect(decididas).toHaveLength(1);
    expect(texto()).toContain('Cancelada en Kepler, folio 0000635.');
  });

  it('no autorizar lleva su nota', () => {
    montar(L({ por_autorizar: [F()] }));
    boton('No autorizar')!.click();
    fix.detectChanges();
    c.nota.set('Ya se pagó en efectivo');
    boton('No autorizar')!.click();
    const req = http.expectOne((r) => r.url.endsWith('/c1/decidir'));
    expect(req.request.body).toEqual({ autoriza: false, nota: 'Ya se pagó en efectivo' });
    req.flush({ id: 'c1', proof_id: 'p1', estado: 'rejected', resultado: 'No se autorizó: Ya se pagó en efectivo' });
  });

  it('⛔ con el gasto vivo no se ofrece autorizar: se dice qué hacer (y no autorizar sigue ahí)', () => {
    montar(L({ por_autorizar: [F({ plan: { accion: 'gasto_vivo', folio: '0010009', explicacion: 'Ya tiene su gasto X-A-10 0010009 en Kepler, y Kepler no cancela la solicitud con el gasto vivo: cancela primero el gasto en Kepler y después autoriza aquí.' } })] }));
    expect(boton('Cancelar')).toBeUndefined();
    expect(boton('Autorizar')).toBeUndefined();
    expect(boton('No autorizar')).toBeDefined();
    expect(texto()).toContain('cancela primero el gasto en Kepler');
  });

  it('lo que no se pudo la última vez se ve en la fila', () => {
    montar(L({ por_autorizar: [F({ nota: 'Último intento: La escritura de solicitudes en Kepler de esta sucursal está apagada: cancélala en Kepler' })] }));
    expect(texto()).toContain('Último intento: La escritura');
  });

  it('si Kepler no deja, se dice y la página vuelve a pedir la lista', () => {
    montar(L({ por_autorizar: [F()] }));
    const decididas: unknown[] = [];
    c.decidida.subscribe(() => decididas.push(1));
    boton('Cancelar 0000635')!.click();
    fix.detectChanges();
    boton('Sí, cancelar')!.click();
    http.expectOne((r) => r.url.endsWith('/c1/decidir')).flush({ message: 'Kepler no deja: tiene el gasto vivo' }, { status: 409, statusText: 'Conflict' });
    fix.detectChanges();
    expect(c.aviso()).toEqual({ texto: 'Kepler no deja: tiene el gasto vivo', mal: true });
    expect(decididas).toHaveLength(1);
  });

  it('lo ya decidido va plegado, con su conteo', () => {
    montar(L({ decididas: [F({ estado: 'rejected', decidida_por: 'María G', decidida_at: '2026-12-08T17:00:00Z', nota: 'No' })] }));
    const pleg = fix.nativeElement.querySelector('details') as HTMLDetailsElement;
    expect(pleg.open).toBe(false);
    expect(pleg.querySelector('summary')?.textContent).toContain('1 en los últimos 30 días');
    expect(pleg.textContent).toContain('No autorizada por María G');
  });

  /** DS76: las que canceló quien autoriza sin que nadie las pidiera se dicen así, en la sección que les toca. */
  it('la cancelada por quien autoriza lo dice: sin que la pidieran (firmada) o «autoriza gastos» (sin firmar)', () => {
    montar(L({
      decididas: [F({ id: 'd1', estado: 'executed', pidio: 'Jesús Carrillo', decidida_por: 'Jesús Carrillo', decidida_at: '2026-12-08T17:00:00Z', motivo: 'Ya no se compra', por_quien_autoriza: true })],
      sin_aprobar: [F({ id: 's1', estado: 'executed', pidio: 'Jesús Carrillo', status_vale: 'rechazada', motivo: 'La solicitaron cancelar', por_quien_autoriza: true })],
    }));
    const pleg = fix.nativeElement.querySelector('details') as HTMLDetailsElement;
    // `<q>` pone las comillas por CSS: no están en el texto.
    expect(pleg.textContent?.replace(/\s+/g, ' ')).toContain('sin que la pidieran: Ya no se compra');
    expect(texto()).toContain('(autoriza gastos)');
  });

  it('⛔ sin la lista no se afirma «ninguna»: se dice que no se pudo cargar', () => {
    montar(null, 'Vuelve a actualizar.');
    expect(texto()).toContain('No se pudieron cargar las cancelaciones');
    expect(texto()).not.toContain('Ninguna cancelación');
  });
});
