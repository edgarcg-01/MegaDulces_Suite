import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import type { BajaHttp, BandejaDeBajasHttp, ResultadoDeBajaHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroBajasComponent } from './rh-caja-de-ahorro-bajas.component';

/**
 * `[CAH.1.1c]` **Bajas por entregar.**
 *
 * Lo que puede estar mal sin verse: leer sin la llave, «Entregar» encendido en una baja bloqueada o
 * registrada por quien mira, pedir cuenta y referencia cuando no sale dinero (o no pedirlas cuando sí),
 * el doble clic que manda dos, cancelar sin motivo, y el error que se pierde.
 */
const baja = (x: Partial<BajaHttp> = {}): BajaHttp => ({
  folio: 'BCA-2026-0001', employeeCode: 'S1', nombre: 'Sara Uno', leftOn: '2022-11-26', motivoDeLaBaja: 'Renuncia',
  estado: 'por_entregar', semanaDeLaBaja: '2022-11-19',
  prestamo: { folio: 'PCA-2026-0003', avalCodigo: 'AV', avalNombre: 'Ana Aval' },
  liquidacion: { ahorroMinor: '100000', pendienteMinor: '41280', compensadoMinor: '41280', aEntregarMinor: '58720', faltaMinor: '0' },
  bloqueo: null, ahorroRegistradoHasta: '2022-11-19', abiertaPor: 'servicios', abiertaEl: '2022-11-26T18:00:00Z',
  entregadaPor: null, entregadaEl: null, medio: null, cuentaNombre: null, referencia: null,
  canceladaPor: null, canceladaEl: null, motivoDeCancelacion: null, puedoEntregar: true, confirmadaEnElBanco: null, ...x,
});
const CON_DEUDA = baja({
  folio: 'BCA-2026-0002', nombre: 'Saúl Dos', employeeCode: 'S2',
  liquidacion: { ahorroMinor: '10000', pendienteMinor: '41280', compensadoMinor: '10000', aEntregarMinor: '0', faltaMinor: '31280' },
});
const BLOQUEADA = baja({
  folio: 'BCA-2026-0003', nombre: 'Tere Tres', employeeCode: 'S3', liquidacion: null,
  bloqueo: { motivo: 'semanas_sin_registrar', razon: 'Falta registrar su semana del 19 de noviembre.' },
});
const MIA = baja({ folio: 'BCA-2026-0004', nombre: 'Mía Cuatro', employeeCode: 'S4', puedoEntregar: false });
const CUENTAS = [{ id: 'c1', nombre: 'BBVA 4885', estadoDeCuentaHasta: '2022-11-25' }, { id: 'c2', nombre: 'STDR 2169', estadoDeCuentaHasta: null }];
const bandeja = (x: Partial<BandejaDeBajasHttp> = {}): BandejaDeBajasHttp => ({
  hoy: '2022-11-28', ultimaSemanaConDato: '2022-11-19',
  porEntregar: [baja(), CON_DEUDA, BLOQUEADA, MIA],
  recientes: [
    baja({ folio: 'BCA-2026-0000', nombre: 'Otra Persona', estado: 'entregado', medio: 'transferencia', cuentaNombre: 'BBVA 4885',
           referencia: 'SPEI 1', entregadaPor: 'tesoreria', entregadaEl: '2022-11-20T18:00:00Z' }),
    baja({ folio: 'BCA-2025-0009', nombre: 'Cancelada', estado: 'cancelado', canceladaPor: 'tesoreria',
           canceladaEl: '2022-11-21T18:00:00Z', motivoDeCancelacion: 'Se reincorporó' }),
  ],
  cuentas: CUENTAS, diasDeRecientes: 30, ...x,
});

async function montar(o: {
  b?: BandejaDeBajasHttp; puede?: boolean; ultima?: string;
  entregar?: () => ReturnType<CajaDeAhorroService['entregarBaja']>;
} = {}) {
  const b = o.b ?? bandeja();
  const ok = (hecho: string, bb: BandejaDeBajasHttp) => of<ResultadoDeBajaHttp>({ bandeja: bb, hecho });
  const doble = {
    bandejaDeBajas: vi.fn(() => of(b)),
    entregarBaja: vi.fn(o.entregar ?? (() => ok('Se le transfirieron $587.20 a Sara Uno.', bandeja({ porEntregar: b.porEntregar.slice(1) })))),
    cancelarBaja: vi.fn(() => ok('La liquidación BCA-2026-0001 quedó cancelada.', bandeja({ porEntregar: b.porEntregar.slice(1) }))),
  };
  localStorage.removeItem('cah.entrega.cuenta');
  if (o.ultima) localStorage.setItem('cah.entrega.cuenta', o.ultima);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroBajasComponent],
    providers: [
      provideRouter([]),
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => (o.puede ?? true) && p === Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR } },
    ],
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroBajasComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  const texto = () => el.textContent ?? '';
  const boton = (id: string) => el.querySelector(`#${id}`) as HTMLButtonElement | null;
  return { fix, cmp: fix.componentInstance, doble, texto, boton, el };
}

describe('[CAH.1.1c] la pantalla de bajas por entregar', () => {
  it('⛔ sin la llave no lee nada y dice quién entrega y dónde se registra la baja', async () => {
    const { doble, texto, el } = await montar({ puede: false });
    expect(doble.bandejaDeBajas).not.toHaveBeenCalled();
    expect(texto()).toContain('No tienes la llave para entregar dinero de la caja de ahorro. Lo entrega Tesorería.');
    expect(el.querySelector('p-table')).toBeNull();
  });

  it('arriba: cuántas, cuánto se transfiere y cuántas dejan deuda', async () => {
    const { cmp } = await montar();
    expect(cmp.cifras().map((c) => [c.label, c.value])).toEqual([
      ['Por entregar', 4], ['Se les transfiere', '$1,174.40'], ['Con deuda que su ahorro no cubre', 1],
    ]);
  });

  it('⛔ el botón se apaga con su razón en la bloqueada y en la que registró quien mira; dice lo que hace', async () => {
    const { boton, texto } = await montar();
    expect(boton('bj-ent-BCA-2026-0001')?.disabled).toBe(false);
    expect(boton('bj-ent-BCA-2026-0001')?.textContent?.trim()).toBe('Entregar');
    expect(boton('bj-ent-BCA-2026-0002')?.textContent?.trim()).toBe('Registrar liquidación');
    expect(boton('bj-ent-BCA-2026-0003')?.disabled).toBe(true);
    expect(boton('bj-ent-BCA-2026-0004')?.disabled).toBe(true);
    expect(texto()).toContain('Falta registrar su semana del 19 de noviembre.');
    expect(texto()).toContain('Tú registraste esta baja: la entrega otra persona de Tesorería.');
    expect(boton('bj-ent-BCA-2026-0003')?.getAttribute('aria-describedby')).toBe('bj-razon-BCA-2026-0003');
  });

  it('cada fila dice su liquidación en una frase, con el aval cuando falta', async () => {
    const { texto } = await montar();
    expect(texto()).toContain('De ahí se cobran $412.80 de su préstamo PCA-2026-0003, que queda saldado.');
    expect(texto()).toContain('al aval, Ana Aval (AV).');
  });

  it('las tablas suman: lo que se transfiere y lo que falta; lo cancelado no suma', async () => {
    const { cmp } = await montar();
    expect([cmp.totalAhorro(), cmp.totalTransfiere(), cmp.totalFalta()]).toEqual(['210000', '117440', '31280']);
    expect(cmp.totalRecientes()).toBe('58720');
  });

  it('⛔ si sale dinero pide cuenta y referencia; sin ellas no manda nada', async () => {
    const m = await montar();
    m.cmp.abrirEntregar(baja());
    expect(m.cmp.faltaParaEntregar()).toBe('Escoge la cuenta de la empresa.');
    m.cmp.entregar();
    m.cmp.cuenta.set('c1');
    m.cmp.referencia.set(' ab ');
    expect(m.cmp.faltaParaEntregar()).not.toBeNull();
    m.cmp.entregar();
    expect(m.doble.entregarBaja).not.toHaveBeenCalled();
  });

  it('⭐ si no sale dinero no pide cuenta ni referencia, y manda sin ellas', async () => {
    const m = await montar({ ultima: 'c1' });
    m.cmp.abrirEntregar(CON_DEUDA);
    expect(m.cmp.faltaParaEntregar()).toBeNull();
    m.cmp.entregar();
    expect(m.doble.entregarBaja).toHaveBeenCalledWith('BCA-2026-0002', null, '');
    expect(localStorage.getItem('cah.entrega.cuenta')).toBe('c1');
  });

  it('⭐ entrega UNA vez aunque se pique dos, con la referencia normalizada, y recuerda la cuenta', async () => {
    const respuesta = new Subject<ResultadoDeBajaHttp>();
    const m = await montar({ entregar: () => respuesta });
    m.cmp.abrirEntregar(baja());
    m.cmp.cuenta.set('c2');
    m.cmp.referencia.set('  spei   999 ');
    m.cmp.entregar();
    m.cmp.entregar();
    expect(m.doble.entregarBaja).toHaveBeenCalledTimes(1);
    expect(m.doble.entregarBaja).toHaveBeenCalledWith('BCA-2026-0001', 'c2', 'SPEI 999');
    m.cmp.cerrarDialogo();
    expect(m.cmp.dlg()).toBe('entregar');
    respuesta.next({ bandeja: bandeja({ porEntregar: [] }), hecho: 'Se le transfirieron $587.20 a Sara Uno.' });
    expect(m.cmp.dlg()).toBeNull();
    expect(localStorage.getItem('cah.entrega.cuenta')).toBe('c2');
    m.cmp.abrirEntregar(baja());
    expect(m.cmp.cuenta()).toBe('c2');
  });

  it('⭐ entregada: la bandeja se actualiza con lo del servidor y se dice qué pasó, sin volver a leer', async () => {
    const m = await montar({ ultima: 'c1' });
    m.cmp.abrirEntregar(baja());
    m.cmp.referencia.set('SPEI 999');
    m.cmp.entregar();
    m.fix.detectChanges();
    expect(m.cmp.porEntregar().map((f) => f.b.folio)).toEqual(['BCA-2026-0002', 'BCA-2026-0003', 'BCA-2026-0004']);
    expect(m.texto()).toContain('Se le transfirieron $587.20 a Sara Uno.');
    expect(m.doble.bandejaDeBajas).toHaveBeenCalledTimes(1);
  });

  it('⛔ si el servidor no deja entregar, el error se queda en el diálogo y la bandeja se vuelve a leer', async () => {
    const m = await montar({
      entregar: () => throwError(() => new HttpErrorResponse({ status: 422, error: { codigo: 'misma_persona', mensaje: 'Tú registraste esta baja.' } })),
    });
    m.cmp.abrirEntregar(baja());
    m.cmp.cuenta.set('c1');
    m.cmp.referencia.set('SPEI 999');
    m.cmp.entregar();
    await m.fix.whenStable();
    expect(m.cmp.dlg()).toBe('entregar');
    expect(m.cmp.errorDlg()).toContain('Tú registraste esta baja.');
    expect(m.cmp.guardando()).toBe(false);
    expect(m.doble.bandejaDeBajas).toHaveBeenCalledTimes(2);
  });

  it('⛔ cancelar pide motivo; con motivo manda el folio y el motivo sin espacios', async () => {
    const m = await montar();
    m.cmp.abrirCancelar(baja());
    expect(m.cmp.dlg()).toBe('cancelar');
    m.cmp.motivo.set('   ');
    m.cmp.cancelar();
    expect(m.doble.cancelarBaja).not.toHaveBeenCalled();
    m.cmp.motivo.set('  Se reincorporó ');
    m.cmp.cancelar();
    expect(m.doble.cancelarBaja).toHaveBeenCalledWith('BCA-2026-0001', 'Se reincorporó');
    expect(m.cmp.dlg()).toBeNull();
  });

  it('lo reciente dice cómo quedó', async () => {
    const { texto } = await montar();
    expect(texto()).toContain('Transferida desde BBVA 4885, referencia SPEI 1.');
    expect(texto()).toContain('Cancelada por tesoreria: Se reincorporó. No salió dinero.');
  });

  it('vacía lo dice en cada sección y no pinta tablas', async () => {
    const { texto, el } = await montar({ b: bandeja({ porEntregar: [], recientes: [] }) });
    expect(texto()).toContain('Nada por entregar.');
    expect(texto()).toContain('Ninguna baja entregada ni cancelada en los últimos 30 días.');
    expect(el.querySelectorAll('p-table').length).toBe(0);
  });
});
