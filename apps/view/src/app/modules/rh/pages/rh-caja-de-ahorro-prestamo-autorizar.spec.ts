import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import type { BandejaDePrestamosHttp, PrestamoHttp, ResultadoDeAutorizacionHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroPrestamoAutorizarComponent } from './rh-caja-de-ahorro-prestamo-autorizar.component';

/**
 * `[CAH.1.4a]` **Préstamos por autorizar.**
 *
 * Lo que puede estar mal sin verse: leer sin la llave, «Autorizar» encendido en un préstamo que no se
 * puede (lo pidió quien mira, no cabe en el fondo), el doble clic que autoriza dos veces, el error que
 * se pierde en un aviso que se va, no autorizar sin motivo, y la bandeja que no se actualiza.
 */
const prestamo = (x: Partial<PrestamoHttp> = {}): PrestamoHttp => ({
  folio: 'PCA-2027-0007', estado: 'por_autorizar', employeeCode: 'D1', nombre: 'Daniela Pérez', condicion: 'socio',
  avalCode: 'A1', avalNombre: 'Alberto Ruiz', semanas: 10, tasaDelPlazoPct: '4.0000', importeMinor: '100000',
  interesMinor: '4000', cargoMinor: '0', totalMinor: '104000', abonoMinor: '10400', abonosConCentavo: 0,
  primerAbono: '2027-02-13', ultimoAbono: '2027-04-17', pedidoEl: '2027-02-03T18:00:00Z', pedidoPorMi: false, autorizadoPorMi: false,
  motivoDeCancelacion: null, pedidoPor: 'tesoreria', autorizadoEl: null, autorizacionVence: null, autorizadoPor: null, ...x,
});
const bandeja = (x: Partial<BandejaDePrestamosHttp> = {}): BandejaDePrestamosHttp => ({
  hoy: '2027-02-05',
  fondo: { ahorradoMinor: '300000', abonadoMinor: '2000', prestadoMinor: '0', disponibleMinor: '302000', desde: null },
  porAutorizar: [
    prestamo(),
    prestamo({ folio: 'PCA-2027-0008', nombre: 'Nora Díaz', employeeCode: 'N1', importeMinor: '500000', pedidoEl: '2027-02-04T18:00:00Z' }),
    prestamo({ folio: 'PCA-2027-0009', nombre: 'Pablo Mío', employeeCode: 'P1', pedidoPorMi: true, pedidoEl: '2027-02-04T19:00:00Z' }),
  ],
  autorizados: [],
  vigenciaDias: 7,
  ...x,
});

async function montar(o: { b?: BandejaDePrestamosHttp; puede?: boolean; autorizar?: () => ReturnType<CajaDeAhorroService['autorizarPrestamo']> } = {}) {
  const b = o.b ?? bandeja();
  const despues = bandeja({
    porAutorizar: b.porAutorizar.slice(1),
    autorizados: [prestamo({ estado: 'autorizado', autorizadoPor: 'finanzas', autorizacionVence: '2027-02-12T18:00:00Z' })],
    fondo: { ...b.fondo, prestadoMinor: '100000', disponibleMinor: '202000' },
  });
  const doble = {
    bandejaDePrestamos: vi.fn(() => of(b)),
    autorizarPrestamo: vi.fn(o.autorizar ?? (() => of<ResultadoDeAutorizacionHttp>({ prestamo: despues.autorizados[0], bandeja: despues, hecho: 'Préstamo PCA-2027-0007 autorizado para Daniela Pérez. Todavía no sale dinero: falta entregarlo.' }))),
    rechazarPrestamo: vi.fn(() => of<ResultadoDeAutorizacionHttp>({ prestamo: prestamo({ estado: 'cancelado' }), bandeja: bandeja({ porAutorizar: b.porAutorizar.slice(1) }), hecho: 'Préstamo PCA-2027-0007 no autorizado. No sale dinero.' })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroPrestamoAutorizarComponent],
    providers: [
      provideRouter([]),
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => (o.puede ?? true) && p === Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR } },
    ],
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroPrestamoAutorizarComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  const texto = () => el.textContent ?? '';
  const autorizarDe = (folio: string) => el.querySelector(`#pa-aut-${folio}`) as HTMLButtonElement | null;
  return { fix, cmp: fix.componentInstance, doble, texto, autorizarDe, el };
}

describe('[CAH.1.4a] la pantalla de préstamos por autorizar', () => {
  it('⛔ sin la llave no lee nada y dice quién autoriza', async () => {
    const { doble, texto, el } = await montar({ puede: false });
    expect(doble.bandejaDePrestamos).not.toHaveBeenCalled();
    expect(texto()).toContain('No tienes la llave para autorizar préstamos. Los autoriza Finanzas.');
    expect(el.querySelector('p-table')).toBeNull();
  });

  it('arriba, cuántos esperan, desde cuándo el más viejo y cuánto hay; y de dónde sale el fondo', async () => {
    const { cmp, texto } = await montar();
    expect(cmp.cifras().map((c) => [c.label, c.value])).toEqual([
      ['Por autorizar', 3], ['Autorizados sin entregar', 0], ['Hay para prestar', '$3,020.00'],
    ]);
    expect(texto()).toContain('Sale del libro de la Suite, no del estado de cuenta del banco.');
  });

  it('⛔ «Autorizar» se apaga, con su razón, en lo que no cabe y en lo que pidió quien mira', async () => {
    const { autorizarDe, texto } = await montar();
    expect(autorizarDe('PCA-2027-0007')?.disabled).toBe(false);
    expect(autorizarDe('PCA-2027-0008')?.disabled).toBe(true);
    expect(autorizarDe('PCA-2027-0009')?.disabled).toBe(true);
    expect(texto()).toContain('No cabe en el fondo: hay $3,020.00.');
    expect(texto()).toContain('Lo pediste tú: lo autoriza otra persona.');
    expect(autorizarDe('PCA-2027-0008')?.getAttribute('aria-describedby')).toBe('pa-razon-PCA-2027-0008');
  });

  it('las tablas suman su importe y ordenan el importe como número, no como texto', async () => {
    const { cmp, texto } = await montar();
    expect(cmp.totalPor().minor).toBe('700000');
    expect(texto()).toContain('$7,000.00');
    expect(cmp.porAutorizar().map((f) => f.importe)).toEqual([100000, 500000, 100000]);
  });

  it('⭐ autorizar abre el resumen con lo que quedaría en el fondo, y autoriza UNA vez aunque se pique dos', async () => {
    const respuesta = new Subject<ResultadoDeAutorizacionHttp>();
    const m = await montar({ autorizar: () => respuesta });
    m.cmp.abrirAutorizar(m.cmp.porAutorizar()[0].p);
    m.fix.detectChanges();
    expect(m.cmp.quedaria()).toBe('$2,020.00');
    m.cmp.autorizar();
    m.cmp.autorizar();
    expect(m.doble.autorizarPrestamo).toHaveBeenCalledTimes(1);
    expect(m.doble.autorizarPrestamo).toHaveBeenCalledWith('PCA-2027-0007');
    expect(m.cmp.guardando()).toBe(true);
    m.cmp.cerrarDialogo();   // mientras guarda, el diálogo no se cierra
    expect(m.cmp.dlg()).toBe('autorizar');
  });

  it('⭐ autorizado: la bandeja se actualiza con lo que devolvió el servidor y se dice qué pasó', async () => {
    const m = await montar();
    m.cmp.abrirAutorizar(m.cmp.porAutorizar()[0].p);
    m.cmp.autorizar();
    m.fix.detectChanges();
    expect(m.cmp.dlg()).toBeNull();
    expect(m.cmp.porAutorizar().map((f) => f.p.folio)).toEqual(['PCA-2027-0008', 'PCA-2027-0009']);
    expect(m.cmp.autorizados().map((f) => f.p.folio)).toEqual(['PCA-2027-0007']);
    expect(m.texto()).toContain('Todavía no sale dinero: falta entregarlo.');
    expect(m.texto()).toContain('$2,020.00');
    expect(m.doble.bandejaDePrestamos).toHaveBeenCalledTimes(1);
  });

  it('⛔ si el servidor no autoriza, el error se queda en el diálogo y la bandeja se vuelve a leer', async () => {
    const m = await montar({
      autorizar: () => throwError(() => new HttpErrorResponse({ status: 422, error: { codigo: 'pasa_del_fondo', mensaje: 'En el fondo hay $500.00, y el préstamo es de $1,000.00.' } })),
    });
    m.cmp.abrirAutorizar(m.cmp.porAutorizar()[0].p);
    m.cmp.autorizar();
    await m.fix.whenStable();
    m.fix.detectChanges();
    expect(m.cmp.dlg()).toBe('autorizar');
    expect(m.cmp.errorDlg()).toContain('En el fondo hay $500.00');
    expect(m.cmp.guardando()).toBe(false);
    expect(m.doble.bandejaDePrestamos).toHaveBeenCalledTimes(2);
  });

  it('⛔ no autorizar pide motivo; con motivo, lo manda y quita el préstamo de la bandeja', async () => {
    const m = await montar();
    m.cmp.abrirRechazar(m.cmp.porAutorizar()[0].p);
    m.cmp.motivo.set(' no ');
    m.cmp.rechazar();
    expect(m.doble.rechazarPrestamo).not.toHaveBeenCalled();
    m.cmp.motivo.set('  No alcanza el fondo este mes  ');
    m.cmp.rechazar();
    expect(m.doble.rechazarPrestamo).toHaveBeenCalledWith('PCA-2027-0007', 'No alcanza el fondo este mes');
    expect(m.cmp.porAutorizar().map((f) => f.p.folio)).toEqual(['PCA-2027-0008', 'PCA-2027-0009']);
  });

  it('vacía dice «Nada pendiente»', async () => {
    const { texto, el } = await montar({ b: bandeja({ porAutorizar: [] }) });
    expect(texto()).toContain('Nada pendiente.');
    expect(el.querySelectorAll('p-table').length).toBe(0);
  });
});
