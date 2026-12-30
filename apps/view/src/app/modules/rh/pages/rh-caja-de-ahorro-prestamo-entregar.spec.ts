import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import type { BandejaDeEntregaHttp, PrestamoEntregadoHttp, PrestamoHttp, ResultadoDeEntregaHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroPrestamoEntregarComponent } from './rh-caja-de-ahorro-prestamo-entregar.component';
import { filaDePrestamo } from '../caja-de-ahorro-entregar-formato';

/**
 * `[CAH.1.4b]` **Entregar préstamos.**
 *
 * Lo que puede estar mal sin verse: leer sin la llave, «Entregar» encendido en lo que autorizó quien
 * mira, marcar sin cuenta o sin referencia, el doble clic que manda dos, la cuenta que hay que escoger
 * cada vez, la alarma de «no aparece» escondida al final, y el error que se pierde.
 */
const VIGENTE = '2099-01-10T18:00:00Z';
const prestamo = (x: Partial<PrestamoHttp> = {}): PrestamoHttp => ({
  folio: 'PCA-2027-0007', estado: 'autorizado', employeeCode: 'D1', nombre: 'Daniela Pérez', condicion: 'socio',
  avalCode: 'A1', avalNombre: 'Alberto Ruiz', semanas: 10, tasaDelPlazoPct: '4.0000', importeMinor: '100000',
  interesMinor: '4000', cargoMinor: '0', totalMinor: '104000', abonoMinor: '10400', abonosConCentavo: 0,
  primerAbono: '2099-01-17', ultimoAbono: '2099-03-21', pedidoEl: '2099-01-02T18:00:00Z', pedidoPorMi: false, autorizadoPorMi: false,
  motivoDeCancelacion: null, pedidoPor: 'tesoreria', autorizadoEl: '2099-01-03T18:00:00Z', autorizacionVence: VIGENTE,
  autorizadoPor: 'finanzas', ...x,
});
const entregado = (x: Partial<PrestamoEntregadoHttp> = {}): PrestamoEntregadoHttp => ({
  ...prestamo({ estado: 'entregado' }), entregadoEl: '2099-01-04T18:00:00Z', entregadoPor: 'tesoreria2', medio: 'transferencia',
  cuentaId: 'c1', cuentaNombre: 'BBVA 4885', referencia: 'SPEI 123', liga: 'esperando_estado_de_cuenta',
  ventana: { desde: '2099-01-03', hasta: '2099-01-09' }, estadoDeCuentaHasta: '2099-01-02', movimiento: null,
  ligadoPor: null, ligadoEl: null, candidatos: [], ...x,
});
const CUENTAS = [{ id: 'c1', nombre: 'BBVA 4885', estadoDeCuentaHasta: '2099-01-02' }, { id: 'c2', nombre: 'STDR 2169', estadoDeCuentaHasta: null }];
const bandeja = (x: Partial<BandejaDeEntregaHttp> = {}): BandejaDeEntregaHttp => ({
  hoy: '2099-01-05',
  porEntregar: [
    prestamo(),
    prestamo({ folio: 'PCA-2027-0008', nombre: 'Nora Díaz', employeeCode: 'N1', importeMinor: '50000', autorizadoPorMi: true }),
  ],
  vencidos: [prestamo({ folio: 'PCA-2027-0001', nombre: 'Vera Ruiz', autorizacionVence: '2026-01-01T00:00:00Z' })],
  sinConfirmar: [
    entregado({ folio: 'PCA-2027-0003', nombre: 'Espera Uno' }),
    entregado({ folio: 'PCA-2027-0004', nombre: 'No Aparece', liga: 'no_aparece', estadoDeCuentaHasta: '2099-01-12' }),
    entregado({ folio: 'PCA-2027-0005', nombre: 'Por Ligar', liga: 'por_ligar',
                candidatos: [{ movimientoId: 'm1', fecha: '2099-01-04', concepto: 'SPEI ENVIADO 123', centavos: '100000' }] }),
  ],
  confirmados: [],
  liquidacionesSinConfirmar: [],
  liquidacionesConfirmadas: [],
  diasDeRecientes: 30,
  cuentas: CUENTAS,
  diasParaHallar: 5,
  ...x,
});

async function montar(o: { b?: BandejaDeEntregaHttp; puede?: boolean; entregar?: () => ReturnType<CajaDeAhorroService['entregarPrestamo']>; ultima?: string } = {}) {
  const b = o.b ?? bandeja();
  const despues = bandeja({ porEntregar: b.porEntregar.slice(1), sinConfirmar: [...b.sinConfirmar, entregado()] });
  const ok = (hecho: string, bb = despues) => of<ResultadoDeEntregaHttp>({ bandeja: bb, hecho });
  const doble = {
    bandejaDeEntrega: vi.fn(() => of(b)),
    entregarPrestamo: vi.fn(o.entregar ?? (() => ok('Préstamo PCA-2027-0007 entregado a Daniela Pérez por transferencia desde BBVA 4885, referencia SPEI 999.'))),
    ligarPrestamo: vi.fn(() => ok('La transferencia del préstamo PCA-2027-0005 quedó confirmada.', bandeja({ sinConfirmar: b.sinConfirmar.slice(0, 2) }))),
    vencerPrestamo: vi.fn(() => ok('Préstamo PCA-2027-0001 marcado vencido.', bandeja({ vencidos: [] }))),
  };
  localStorage.removeItem('cah.entrega.cuenta');
  if (o.ultima) localStorage.setItem('cah.entrega.cuenta', o.ultima);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroPrestamoEntregarComponent],
    providers: [
      provideRouter([]),
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => (o.puede ?? true) && p === Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR } },
    ],
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroPrestamoEntregarComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  const texto = () => el.textContent ?? '';
  const boton = (id: string) => el.querySelector(`#${id}`) as HTMLButtonElement | null;
  return { fix, cmp: fix.componentInstance, doble, texto, boton, el };
}

describe('[CAH.1.4b] la pantalla de entregar préstamos', () => {
  it('⛔ sin la llave no lee nada y dice quién entrega', async () => {
    const { doble, texto, el } = await montar({ puede: false });
    expect(doble.bandejaDeEntrega).not.toHaveBeenCalled();
    expect(texto()).toContain('No tienes la llave para entregar préstamos. Los entrega Tesorería.');
    expect(el.querySelector('p-table')).toBeNull();
  });

  it('arriba: cuántos por entregar, sin confirmar (en rojo si algo no aparece) y vencidos', async () => {
    const { cmp } = await montar();
    expect(cmp.cifras().map((c) => [c.label, c.value, c.tone ?? 'default'])).toEqual([
      ['Por entregar', 2, 'default'], ['Sin confirmar en el banco', 3, 'bad'], ['Vencidos sin entregar', 1, 'warn'],
    ]);
  });

  it('⛔ «Entregar» se apaga, con su razón, en lo que autorizó quien mira', async () => {
    const { boton, texto } = await montar();
    expect(boton('pe-ent-PCA-2027-0007')?.disabled).toBe(false);
    expect(boton('pe-ent-PCA-2027-0008')?.disabled).toBe(true);
    expect(texto()).toContain('Lo autorizaste tú: lo entrega otra persona.');
    expect(boton('pe-ent-PCA-2027-0008')?.getAttribute('aria-describedby')).toBe('pe-razon-PCA-2027-0008');
  });

  it('⭐ lo que no aparece en el banco va primero, luego lo que se puede confirmar, y sólo eso tiene «Confirmar»', async () => {
    const { cmp, boton, texto } = await montar();
    expect(cmp.sinConfirmar().map((f) => f.e.folio)).toEqual(['PCA-2027-0004', 'PCA-2027-0005', 'PCA-2027-0003']);
    expect(texto()).toContain('No aparece: el estado de cuenta ya llega al 12 de enero de 2099');
    expect(boton('pe-lig-PCA-2027-0005')).not.toBeNull();
    expect(boton('pe-lig-PCA-2027-0004')).toBeNull();
    expect(boton('pe-lig-PCA-2027-0003')).toBeNull();
  });

  it('las tablas suman su importe', async () => {
    const { cmp } = await montar();
    expect([cmp.totalPor().minor, cmp.totalSin().minor, cmp.totalVen().minor]).toEqual(['150000', '300000', '100000']);
  });

  it('⛔ marcar pide cuenta y referencia; sin ellas no manda nada', async () => {
    const m = await montar();
    m.cmp.abrirEntregar(m.cmp.porEntregar()[0].p);
    expect(m.cmp.cuenta()).toBeNull();
    expect(m.cmp.faltaParaEntregar()).toBe('Escoge la cuenta de la empresa.');
    m.cmp.entregar();
    m.cmp.cuenta.set('c1');
    m.cmp.referencia.set(' ab ');
    expect(m.cmp.faltaParaEntregar()).toBe('Escribe la referencia que dio el banco al transferir.');
    m.cmp.entregar();
    expect(m.doble.entregarPrestamo).not.toHaveBeenCalled();
  });

  it('⭐ marca UNA vez aunque se pique dos, con la referencia normalizada, y recuerda la cuenta para la próxima', async () => {
    const respuesta = new Subject<ResultadoDeEntregaHttp>();
    const m = await montar({ entregar: () => respuesta });
    m.cmp.abrirEntregar(m.cmp.porEntregar()[0].p);
    m.cmp.cuenta.set('c2');
    m.cmp.referencia.set('  spei   999 ');
    m.cmp.entregar();
    m.cmp.entregar();
    expect(m.doble.entregarPrestamo).toHaveBeenCalledTimes(1);
    expect(m.doble.entregarPrestamo).toHaveBeenCalledWith('PCA-2027-0007', 'c2', 'SPEI 999');
    m.cmp.cerrarDialogo();   // mientras guarda, el diálogo no se cierra
    expect(m.cmp.dlg()).toBe('entregar');
    respuesta.next({ bandeja: bandeja({ porEntregar: [] }), hecho: 'Préstamo PCA-2027-0007 entregado.' });
    expect(m.cmp.dlg()).toBeNull();
    expect(localStorage.getItem('cah.entrega.cuenta')).toBe('c2');
    m.cmp.abrirEntregar(prestamo());
    expect(m.cmp.cuenta()).toBe('c2');
  });

  it('⭐ marcada: la bandeja se actualiza con lo que devolvió el servidor y se dice qué pasó', async () => {
    const m = await montar({ ultima: 'c1' });
    m.cmp.abrirEntregar(m.cmp.porEntregar()[0].p);
    expect(m.cmp.cuenta()).toBe('c1');
    m.cmp.referencia.set('SPEI 999');
    m.cmp.entregar();
    m.fix.detectChanges();
    expect(m.cmp.porEntregar().map((f) => f.p.folio)).toEqual(['PCA-2027-0008']);
    expect(m.cmp.sinConfirmar()).toHaveLength(4);
    expect(m.texto()).toContain('entregado a Daniela Pérez por transferencia desde BBVA 4885');
    expect(m.doble.bandejaDeEntrega).toHaveBeenCalledTimes(1);
  });

  it('⛔ si el servidor no deja marcar, el error se queda en el diálogo y la bandeja se vuelve a leer', async () => {
    const m = await montar({
      entregar: () => throwError(() => new HttpErrorResponse({ status: 422, error: { codigo: 'autorizacion_vencida', mensaje: 'La autorización del préstamo PCA-2027-0007 ya venció.' } })),
    });
    m.cmp.abrirEntregar(m.cmp.porEntregar()[0].p);
    m.cmp.cuenta.set('c1');
    m.cmp.referencia.set('SPEI 999');
    m.cmp.entregar();
    await m.fix.whenStable();
    expect(m.cmp.dlg()).toBe('entregar');
    expect(m.cmp.errorDlg()).toContain('ya venció');
    expect(m.cmp.guardando()).toBe(false);
    expect(m.doble.bandejaDeEntrega).toHaveBeenCalledTimes(2);
  });

  it('confirmar con un solo movimiento lo deja escogido; con el escogido, lo manda', async () => {
    const m = await montar();
    m.cmp.abrirLigar(m.cmp.sinConfirmar()[1]);
    expect(m.cmp.movimiento()).toBe('m1');
    m.cmp.ligar();
    expect(m.doble.ligarPrestamo).toHaveBeenCalledWith('PCA-2027-0005', 'm1');
  });

  it('confirmar con varios movimientos no escoge por la persona', async () => {
    const m = await montar();
    const e = entregado({ liga: 'por_ligar', candidatos: [
      { movimientoId: 'm1', fecha: '2099-01-04', concepto: 'A', centavos: '100000' },
      { movimientoId: 'm2', fecha: '2099-01-05', concepto: 'B', centavos: '100000' },
    ] });
    m.cmp.abrirLigar(filaDePrestamo(e));
    expect(m.cmp.movimiento()).toBeNull();
    m.cmp.ligar();
    expect(m.doble.ligarPrestamo).not.toHaveBeenCalled();
  });

  it('marcar vencido pide confirmación y manda el folio', async () => {
    const m = await montar();
    m.cmp.abrirVencer(m.cmp.vencidos()[0].p);
    expect(m.cmp.dlg()).toBe('vencer');
    m.cmp.vencer();
    expect(m.doble.vencerPrestamo).toHaveBeenCalledWith('PCA-2027-0001');
    expect(m.cmp.vencidos()).toEqual([]);
  });

  it('vacía lo dice en cada sección y no pinta tablas', async () => {
    const { texto, el } = await montar({ b: bandeja({ porEntregar: [], vencidos: [], sinConfirmar: [] }) });
    expect(texto()).toContain('Nada por entregar.');
    expect(texto()).toContain('Ninguna. Una transferencia marcada espera aquí');
    expect(el.querySelectorAll('p-table').length).toBe(0);
  });
});
