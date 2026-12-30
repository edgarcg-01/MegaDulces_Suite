import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import type { BandejaDeAbonosHttp, PrestamoEnCobroHttp, ResultadoDeAbonosHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroPrestamoAbonosComponent } from './rh-caja-de-ahorro-prestamo-abonos.component';

/**
 * `[CAH.1.4d]` **Cobro de préstamos.**
 *
 * Lo que puede estar mal sin verse: leer sin la llave, «Dar por saldado» en lo que el recibo no ha
 * cubierto, el doble clic que manda dos, el cobro semana por semana que no se puede abrir, lo
 * descontado antes del primer abono que se le cuenta al préstamo, la semana que no queda en la
 * dirección, y el error que se pierde.
 */
const enCobro = (x: Partial<PrestamoEnCobroHttp> = {}): PrestamoEnCobroHttp => ({
  folio: 'PCA-2027-0001', estado: 'entregado', employeeCode: 'E1', nombre: 'Ana Pérez', condicion: 'socio',
  avalCode: 'A1', avalNombre: 'Beto Ruiz', semanas: 4, tasaDelPlazoPct: '3.2', importeMinor: '40000', interesMinor: '1280',
  cargoMinor: '0', totalMinor: '41280', abonoMinor: '10320', abonosConCentavo: 0,
  primerAbono: '2099-01-03', ultimoAbono: '2099-01-24', pedidoEl: '2098-12-28T18:00:00Z', pedidoPorMi: false, autorizadoPorMi: false,
  motivoDeCancelacion: null, pedidoPor: 'tesoreria', autorizadoEl: '2098-12-28T19:00:00Z', autorizacionVence: null, autorizadoPor: 'finanzas',
  entregadoEl: '2098-12-29T17:00:00Z', abonadoMinor: '41280', pendienteMinor: '0', sobrepagoMinor: '0', esperadoMinor: '41280',
  atrasoMinor: '0', abonosRestantes: 0, saldadoEnLaSemana: '2099-01-24', proximoAbono: null,
  cobroPorSemana: [
    { sabado: '2099-01-03', n: 1, esperadoMinor: '10320', cobradoMinor: '10320', senal: 'completo', conflicto: null },
    { sabado: '2099-01-10', n: 2, esperadoMinor: '10320', cobradoMinor: '5000', senal: 'de_menos', conflicto: null },
  ],
  antesDelPrimerAbono: [], semanasConConflicto: 0, saldadoEl: null, saldadoPor: null, semanaSaldada: null, ...x,
});
const atrasado = enCobro({
  folio: 'PCA-2027-0002', employeeCode: 'E2', nombre: 'Beto Díaz', abonadoMinor: '15320', pendienteMinor: '25960', atrasoMinor: '25960',
  saldadoEnLaSemana: null, abonosRestantes: 0, antesDelPrimerAbono: [{ sabado: '2098-12-27', cobradoMinor: '8000' }],
});
const bandeja = (x: Partial<BandejaDeAbonosHttp> = {}): BandejaDeAbonosHttp => ({
  hoy: '2099-01-26', semana: '2099-01-31', ultimaSemanaConDato: '2099-01-24', datoRecibidoEl: '2099-01-26 10:00:00+00',
  descuentos: [{ folio: 'PCA-2027-0002', employeeCode: 'E2', nombre: 'Beto Díaz', n: 4, de: 4, importeMinor: '10320' }],
  enCobro: [enCobro(), atrasado], saldados: [], diasDeRecientes: 30, ...x,
});
const saldado = enCobro({
  estado: 'saldado', saldadoEl: '2099-01-26T18:00:00Z', saldadoPor: 'cobranza', semanaSaldada: '2099-01-24',
});

async function montar(o: { b?: BandejaDeAbonosHttp; puede?: boolean; saldar?: () => ReturnType<CajaDeAhorroService['saldarPrestamo']> } = {}) {
  const b = o.b ?? bandeja();
  const despues = bandeja({ enCobro: [atrasado], saldados: [saldado] });
  const doble = {
    bandejaDeAbonos: vi.fn((s?: string) => of(s ? bandeja({ semana: s, descuentos: [] }) : b)),
    saldarPrestamo: vi.fn(o.saldar ?? (() => of<ResultadoDeAbonosHttp>({
      bandeja: despues, hecho: 'Préstamo PCA-2027-0001 de Ana Pérez saldado: el recibo de la semana del 2099-01-24 completó el total.',
    }))),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroPrestamoAbonosComponent],
    providers: [
      provideRouter([]),
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => (o.puede ?? true) && p === Permission.HR_CAJA_AHORRO_PRESTAMO_COBRAR } },
    ],
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroPrestamoAbonosComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  const texto = () => el.textContent ?? '';
  const boton = (id: string) => el.querySelector(`#${id}`) as HTMLButtonElement | null;
  return { fix, cmp: fix.componentInstance, doble, texto, boton, el, location: TestBed.inject(Location) };
}

describe('[CAH.1.4d] la pantalla de cobro de préstamos', () => {
  it('⛔ sin la llave no lee nada y lo dice', async () => {
    const { doble, texto, el } = await montar({ puede: false });
    expect(doble.bandejaDeAbonos).not.toHaveBeenCalled();
    expect(texto()).toContain('No tienes la llave para cobrar préstamos.');
    expect(el.querySelector('p-table')).toBeNull();
  });

  it('arriba: lo que se puede saldar, lo atrasado, lo que hay que aclarar y lo cobrado de más; y hasta dónde llega el recibo', async () => {
    const { cmp, texto } = await montar();
    expect(cmp.cifras().map((c) => [c.label, c.value, c.tone ?? 'default'])).toEqual([
      ['Se pueden dar por saldados', 1, 'default'], ['Atrasados', 1, 'bad'], ['Por aclarar con Nóminas', 0, 'default'], ['Cobrado de más', 0, 'default'],
    ]);
    expect(texto()).toContain('El recibo de nómina llega hasta la semana del 24 de enero de 2099.');
  });

  it('⛔ «Dar por saldado» sólo está en lo que el recibo ya cubrió; lo atrasado dice cuánto falta cobrar', async () => {
    const { boton, texto } = await montar();
    expect(boton('pa-sal-PCA-2027-0001')).not.toBeNull();
    expect(boton('pa-sal-PCA-2027-0002')).toBeNull();
    expect(texto()).toContain('El recibo de la semana del 24 de enero de 2099 completó el total.');
    expect(texto()).toContain('El recibo dejó de cobrar $259.60 de lo que el calendario esperaba.');
  });

  it('las tablas suman sus importes', async () => {
    const { cmp, texto } = await montar();
    expect(cmp.totalCobro()).toEqual({ total: '82560', cobrado: '56600', falta: '25960' });
    expect(cmp.totalDescuentos()).toBe('10320');
    expect(texto()).toContain('Para capturar en la nómina de la semana del 31 de enero de 2099');
  });

  it('⭐ cada préstamo abre su cobro semana por semana, y lo de antes del primer abono no se le cuenta', async () => {
    const m = await montar();
    expect(m.texto()).not.toContain('Cobró $50.00 de $103.20');
    m.cmp.alternar('PCA-2027-0002');
    m.fix.detectChanges();
    expect(m.texto()).toContain('Cobró $50.00 de $103.20');
    expect(m.texto()).toContain('Antes del primer abono el recibo descontó');
    expect(m.texto()).toContain('$80.00 la semana del 27 de diciembre de 2098');
    expect(m.texto()).toContain('no es de este préstamo. Pregunta a Nóminas de qué es.');
    m.cmp.alternar('PCA-2027-0002');
    m.fix.detectChanges();
    expect(m.texto()).not.toContain('Cobró $50.00 de $103.20');
  });

  it('⭐ salda UNA vez aunque se pique dos; el diálogo no se cierra mientras guarda', async () => {
    const respuesta = new Subject<ResultadoDeAbonosHttp>();
    const m = await montar({ saldar: () => respuesta });
    m.cmp.abrirSaldar(m.cmp.enCobro()[0].p);
    m.cmp.saldar();
    m.cmp.saldar();
    expect(m.doble.saldarPrestamo).toHaveBeenCalledTimes(1);
    expect(m.doble.saldarPrestamo).toHaveBeenCalledWith('PCA-2027-0001');
    m.cmp.cerrarDialogo();
    expect(m.cmp.elegido()).not.toBeNull();
    respuesta.next({ bandeja: bandeja({ enCobro: [atrasado], saldados: [saldado] }), hecho: 'Préstamo PCA-2027-0001 saldado.' });
    expect(m.cmp.elegido()).toBeNull();
  });

  it('⭐ saldado: la bandeja se actualiza con lo que devolvió el servidor, sin volver a leer, y se dice qué pasó', async () => {
    const m = await montar();
    m.cmp.abrirSaldar(m.cmp.enCobro()[0].p);
    m.cmp.saldar();
    m.fix.detectChanges();
    expect(m.cmp.enCobro().map((f) => f.folio)).toEqual(['PCA-2027-0002']);
    expect(m.cmp.saldados().map((f) => f.folio)).toEqual(['PCA-2027-0001']);
    expect(m.texto()).toContain('Préstamo PCA-2027-0001 de Ana Pérez saldado');
    expect(m.texto()).toContain('con el recibo de la semana del 24 de enero de 2099');
    expect(m.doble.bandejaDeAbonos).toHaveBeenCalledTimes(1);
  });

  it('⛔ si el servidor no deja saldar, el error se queda en el diálogo y la bandeja se vuelve a leer', async () => {
    const m = await montar({
      saldar: () => throwError(() => new HttpErrorResponse({ status: 422, error: { codigo: 'tiene_pendiente', mensaje: 'Al préstamo PCA-2027-0001 le faltan $50.00 según el recibo.' } })),
    });
    m.cmp.abrirSaldar(m.cmp.enCobro()[0].p);
    m.cmp.saldar();
    await m.fix.whenStable();
    expect(m.cmp.elegido()).not.toBeNull();
    expect(m.cmp.errorDlg()).toContain('le faltan $50.00');
    expect(m.cmp.guardando()).toBe(false);
    expect(m.doble.bandejaDeAbonos).toHaveBeenCalledTimes(2);
  });

  it('⛔ si otra persona ya lo saldó, al volver a leer «Dar por saldado» se apaga', async () => {
    const m = await montar();
    m.cmp.abrirSaldar(m.cmp.enCobro()[0].p);
    expect(m.cmp.elegidoSigueSaldable()).toBe(true);
    (m.cmp as unknown as { despues: { set: (b: BandejaDeAbonosHttp) => void } }).despues.set(bandeja({ enCobro: [atrasado], saldados: [saldado] }));
    expect(m.cmp.elegidoSigueSaldable()).toBe(false);
    m.cmp.saldar();
    expect(m.doble.saldarPrestamo).not.toHaveBeenCalled();
  });

  it('⛔ al cambiar de semana la pantalla no se vacía mientras carga: el botón sigue ahí', async () => {
    const lenta = new Subject<BandejaDeAbonosHttp>();
    const m = await montar();
    m.doble.bandejaDeAbonos.mockImplementation(() => lenta);
    m.cmp.irASemana(1);
    m.fix.detectChanges();
    expect(m.cmp.bandeja()?.semana).toBe('2099-01-31');
    expect(m.el.querySelector('[aria-label="Semana siguiente"]')).not.toBeNull();
    expect(m.texto()).toContain('Cargando…');
    lenta.next(bandeja({ semana: '2099-02-07', descuentos: [] }));
    m.fix.detectChanges();
    expect(m.cmp.bandeja()?.semana).toBe('2099-02-07');
  });

  it('⭐ cambiar de semana pide esa semana y la deja en la dirección', async () => {
    const m = await montar();
    m.cmp.irASemana(-1);
    m.fix.detectChanges();
    await m.fix.whenStable();
    expect(m.doble.bandejaDeAbonos).toHaveBeenLastCalledWith('2099-01-24');
    expect(m.location.path()).toContain('semana=2099-01-24');
    expect(m.cmp.bandeja()?.semana).toBe('2099-01-24');
  });

  it('vacía lo dice en cada sección y no pinta tablas', async () => {
    const { texto, el } = await montar({ b: bandeja({ enCobro: [], descuentos: [], saldados: [] }) });
    expect(texto()).toContain('Ninguno.');
    expect(texto()).toContain('Esa semana no hay abonos que capturar.');
    expect(el.querySelectorAll('p-table').length).toBe(0);
  });
});
