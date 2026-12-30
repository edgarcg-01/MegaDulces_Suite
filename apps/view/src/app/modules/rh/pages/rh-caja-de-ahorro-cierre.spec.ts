import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import type { CierreHttp, RenglonDelCierreHttp, ResultadoDelCierreHttp, VistaDelCierreHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroCierreComponent } from './rh-caja-de-ahorro-cierre.component';

/**
 * `[CAH.1.5]` **Cierre del ciclo.**
 *
 * Lo que puede estar mal sin verse: ofrecer el botón de un paso a quien no le toca (sin llave, la misma
 * persona, un cierre que ya cambió), «Entregar» antes de que el fondo regrese el dinero, un regreso que no
 * es el exacto, pedir cuenta cuando no sale dinero, el doble clic que manda dos, un total que no suma lo
 * que se ve, y el error que se pierde. El testigo de las cifras está en `caja-de-ahorro-cierre-formato.spec.ts`.
 */
const renglon = (x: Partial<RenglonDelCierreHttp> = {}): RenglonDelCierreHttp => ({
  employeeCode: 'A1', nombre: 'Ana Uno', ahorroMinor: '100000', parteMinor: '4844', pendienteMinor: '0', prestamo: null,
  compensadoMinor: '0', aEntregarMinor: '104844', faltaMinor: '0', estado: 'por_entregar', noCobraPorBanco: false,
  medio: null, cuentaNombre: null, referencia: null, entregadoPor: null, entregadoEl: null, confirmadaEnElBanco: null, ...x,
});
const B = renglon({
  employeeCode: 'B2', nombre: 'Beto Dos', ahorroMinor: '40000', parteMinor: '1938', pendienteMinor: '41280',
  prestamo: { folio: 'PCA-2026-0001', avalCodigo: 'C3', avalNombre: 'Ceci Tres' }, compensadoMinor: '41280', aEntregarMinor: '658',
});
const C = renglon({ employeeCode: 'C3', nombre: 'Ceci Tres', ahorroMinor: '40000', parteMinor: '1938', aEntregarMinor: '41938', noCobraPorBanco: true });
const SIN_DINERO = renglon({
  employeeCode: 'D4', nombre: 'Dani Cuatro', ahorroMinor: '10000', parteMinor: '484', pendienteMinor: '41280',
  prestamo: { folio: 'PCA-2026-0002', avalCodigo: 'A1', avalNombre: 'Ana Uno' }, compensadoMinor: '10484', aEntregarMinor: '0', faltaMinor: '30796',
});
const CUENTAS = [{ id: 'c1', nombre: 'BBVA 4885', estadoDeCuentaHasta: '2026-12-25' }, { id: 'c2', nombre: 'STDR 2169', estadoDeCuentaHasta: null }];

const cierre = (x: Partial<CierreHttp> = {}): CierreHttp => ({
  folio: 'CCA-2026-0001', estado: 'por_autorizar', anio: 2026, fechaDelEstadoDeCuenta: '2026-12-05', referenciaDelEstadoDeCuenta: 'BANCO 1234 NOV',
  rendimiento: {
    saldoDelBancoMinor: '150000', retenidoMinor: '40000', deudaDelFondoMinor: '41280', cobrableMinor: '40000', tieneMinor: '188720',
    ahorradoMinor: '180000', noRepartibleMinor: '0', rendimientoMinor: '8720', explicadoMinor: '4128', diferenciaMinor: '4592',
  },
  socios: 3, aEntregarMinor: '147440', compensadoMinor: '41280', regresoMinor: '148720', cambioDesdeQueSeAbrio: false,
  renglones: [renglon({ estado: null }), { ...B, estado: null }, { ...C, estado: null }], porEntregar: 0,
  abiertoPor: 'tesoreria', abiertoEl: '2026-12-06T16:00:00Z', autorizadoPor: null, autorizadoEl: null,
  regresoCuentaNombre: null, regresoReferencia: null, regresoPor: null, regresoEl: null, terminadoEl: null,
  canceladoPor: null, canceladoEl: null, motivoDeCancelacion: null, puedoAutorizar: true, puedoEntregar: true, ...x,
});
const regresado = (x: Partial<CierreHttp> = {}) => cierre({
  estado: 'regresado', autorizadoPor: 'finanzas', autorizadoEl: '2026-12-07T16:00:00Z', regresoCuentaNombre: 'BBVA 4885',
  regresoReferencia: 'SPEI 7', regresoPor: 'tesoreria', regresoEl: '2026-12-08T16:00:00Z',
  renglones: [renglon(), B, C, SIN_DINERO], porEntregar: 4, ...x,
});
const vista = (x: Partial<VistaDelCierreHttp> = {}): VistaDelCierreHttp => ({
  hoy: '2026-12-29', ciclo: { anio: 2026, ultimaSemana: '2026-11-28', pagoDeLaUltima: '2026-12-04' }, bloqueo: null,
  antesDelBanco: { socios: 3, ahorradoMinor: '180000', retenidoMinor: '40000', deudaDelFondoMinor: '41280', cobrableMinor: '40000', noRepartibleMinor: '0', explicadoMinor: '4128' },
  cierre: null, cancelados: [], cuentas: CUENTAS, ...x,
});

type Llaves = { entregar?: boolean; autorizar?: boolean };
async function montar(o: {
  v?: VistaDelCierreHttp; llaves?: Llaves; ultima?: string;
  respuesta?: () => ReturnType<CajaDeAhorroService['entregarEnCierre']>;
} = {}) {
  const v = o.v ?? vista();
  const llaves = { entregar: true, autorizar: false, ...o.llaves };
  const ok = (hecho: string, vv: VistaDelCierreHttp = v) => of<ResultadoDelCierreHttp>({ vista: vv, hecho });
  const r = o.respuesta;
  const doble = {
    verCierre: vi.fn(() => of(v)),
    abrirCierre: vi.fn(r ?? (() => ok('Cierre CCA-2026-0001 abierto.', vista({ cierre: cierre() })))),
    autorizarCierre: vi.fn(r ?? (() => ok('Cierre CCA-2026-0001 autorizado.', vista({ cierre: cierre({ estado: 'autorizado' }) })))),
    regresoDelCierre: vi.fn(r ?? (() => ok('Regreso registrado.', vista({ cierre: regresado() })))),
    entregarEnCierre: vi.fn(r ?? (() => ok('Se le transfirieron $1,048.44 a Ana Uno.',
      vista({ cierre: regresado({ renglones: [renglon({ estado: 'entregado', medio: 'transferencia', cuentaNombre: 'BBVA 4885', referencia: 'X1' }), B, C, SIN_DINERO], porEntregar: 3 }) })))),
    cancelarCierre: vi.fn(r ?? (() => ok('Cierre CCA-2026-0001 cancelado.', vista()))),
  };
  localStorage.removeItem('cah.entrega.cuenta');
  if (o.ultima) localStorage.setItem('cah.entrega.cuenta', o.ultima);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroCierreComponent],
    providers: [
      provideRouter([]),
      { provide: CajaDeAhorroService, useValue: doble },
      {
        provide: PermissionsService, useValue: {
          has: (p: string) => (p === Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR && llaves.entregar)
            || (p === Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR && llaves.autorizar),
        },
      },
    ],
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroCierreComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  const texto = () => el.textContent ?? '';
  const boton = (id: string) => el.querySelector(`#${id}`) as HTMLButtonElement | null;
  return { fix, cmp: fix.componentInstance, doble, texto, boton, el };
}

describe('[CAH.1.5] la pantalla del cierre del ciclo', () => {
  it('sin cierre: Tesorería ve «Abrir el cierre» y lo que ya se sabe, sin inventar el rendimiento', async () => {
    const { boton, texto, el } = await montar();
    expect(boton('cc-accion')?.textContent?.trim()).toBe('Abrir el cierre…');
    expect(texto()).toContain('Lo que ya se sabe, antes del banco');
    expect(texto()).not.toContain('Rendimiento que se reparte');
    expect(el.querySelector('p-table')).toBeNull();
  });

  it('⛔ quien sólo autoriza no ve botón para abrir', async () => {
    const { boton, texto } = await montar({ llaves: { entregar: false, autorizar: true } });
    expect(boton('cc-accion')).toBeNull();
    expect(texto()).toContain('Lo abre Tesorería con el saldo del estado de cuenta del fondo.');
  });

  it('⛔ abrir pide saldo, fecha y referencia; manda centavos, y UNA vez aunque se pique dos', async () => {
    const respuesta = new Subject<ResultadoDelCierreHttp>();
    const m = await montar({ respuesta: () => respuesta });
    m.cmp.abrirDialogo('abrir');
    m.cmp.abrir();
    expect(m.doble.abrirCierre).not.toHaveBeenCalled();
    m.cmp.saldo.set('1,500.00');
    m.cmp.fecha.set('2026-12-05');
    m.cmp.refEstado.set('  BANCO 1234 NOV ');
    expect(m.cmp.faltaAbrir()).toBeNull();
    m.cmp.abrir();
    m.cmp.abrir();
    expect(m.doble.abrirCierre).toHaveBeenCalledTimes(1);
    expect(m.doble.abrirCierre).toHaveBeenCalledWith('150000', '2026-12-05', 'BANCO 1234 NOV');
    respuesta.next({ vista: vista({ cierre: cierre() }), hecho: 'Cierre CCA-2026-0001 abierto.' });
    expect(m.cmp.dlg()).toBeNull();
    expect(m.cmp.vista()?.cierre?.folio).toBe('CCA-2026-0001');
  });

  it('por autorizar: Finanzas autoriza; la tabla es vista previa y suma lo que se ve', async () => {
    const m = await montar({ v: vista({ cierre: cierre() }), llaves: { entregar: false, autorizar: true } });
    expect(m.boton('cc-accion')?.textContent?.trim()).toBe('Autorizar…');
    expect(m.texto()).toContain('Vista previa: así se reparte si se autoriza hoy.');
    expect(m.cmp.total()).toEqual({ ahorro: '180000', parte: '8720', compensado: '41280', entrega: '147440', falta: '0' });
    m.cmp.abrirDialogo('autorizar');
    m.cmp.autorizar();
    expect(m.doble.autorizarCierre).toHaveBeenCalledWith('CCA-2026-0001');
  });

  it('⛔ quien lo abrió no ve «Autorizar», y un cierre que cambió tampoco lo ofrece', async () => {
    expect((await montar({ v: vista({ cierre: cierre({ puedoAutorizar: false }) }), llaves: { entregar: true, autorizar: true } })).boton('cc-accion')).toBeNull();
    const m = await montar({ v: vista({ cierre: cierre({ cambioDesdeQueSeAbrio: true }) }), llaves: { autorizar: true } });
    expect(m.boton('cc-accion')).toBeNull();
    expect(m.texto()).toContain('Se cancela y se abre otro con los números de hoy.');
    expect(m.boton('cc-cancelar')).not.toBeNull();
  });

  it('⛔ cancelar pide motivo, y sólo existe mientras está por autorizar', async () => {
    const m = await montar({ v: vista({ cierre: cierre() }) });
    m.cmp.abrirDialogo('cancelar');
    m.cmp.motivo.set('   ');
    m.cmp.cancelar();
    expect(m.doble.cancelarCierre).not.toHaveBeenCalled();
    m.cmp.motivo.set(' Faltaba una semana ');
    m.cmp.cancelar();
    expect(m.doble.cancelarCierre).toHaveBeenCalledWith('CCA-2026-0001', 'Faltaba una semana');
    expect((await montar({ v: vista({ cierre: cierre({ estado: 'autorizado' }) }) })).boton('cc-cancelar')).toBeNull();
  });

  it('⛔ el regreso sólo con el importe exacto, con cuenta y referencia normalizada', async () => {
    const m = await montar({ v: vista({ cierre: cierre({ estado: 'autorizado' }) }), ultima: 'c2' });
    expect(m.boton('cc-accion')?.textContent?.trim()).toBe('Registrar el regreso del fondo…');
    m.cmp.abrirDialogo('regreso');
    expect(m.cmp.cuentaSel()).toBe('c2');
    m.cmp.importe.set('1,487.19');
    m.cmp.referencia.set(' spei  7 ');
    expect(m.cmp.faltaRegreso()).toContain('no se registra');
    m.cmp.registrarRegreso();
    expect(m.doble.regresoDelCierre).not.toHaveBeenCalled();
    m.cmp.importe.set('1487.20');
    m.cmp.registrarRegreso();
    expect(m.doble.regresoDelCierre).toHaveBeenCalledWith('CCA-2026-0001', 'c2', 'SPEI 7', '148720');
  });

  it('si el fondo no regresa dinero, se registra sin cuenta ni referencia', async () => {
    const m = await montar({ v: vista({ cierre: cierre({ estado: 'autorizado', regresoMinor: '0' }) }), ultima: 'c1' });
    m.cmp.abrirDialogo('regreso');
    expect(m.cmp.faltaRegreso()).toBeNull();
    m.cmp.registrarRegreso();
    expect(m.doble.regresoDelCierre).toHaveBeenCalledWith('CCA-2026-0001', null, '', '0');
  });

  it('⛔ antes del regreso NO hay «Entregar» en las filas', async () => {
    const m = await montar({ v: vista({ cierre: cierre({ estado: 'autorizado', renglones: [renglon(), B], porEntregar: 2 }) }) });
    expect(m.el.querySelector('[id^="cc-ent-"]')).toBeNull();
    expect(m.texto()).toContain('Espera el regreso del fondo');
  });

  it('regresado: «Entregar» con dinero, «Registrar» sin dinero; ⛔ quien autorizó no tiene botones', async () => {
    const m = await montar({ v: vista({ cierre: regresado() }) });
    expect(m.boton('cc-ent-A1')?.textContent?.trim()).toBe('Entregar');
    expect(m.boton('cc-ent-D4')?.textContent?.trim()).toBe('Registrar');
    const yo = await montar({ v: vista({ cierre: regresado({ puedoEntregar: false }) }) });
    expect(yo.el.querySelector('[id^="cc-ent-"]')).toBeNull();
  });

  it('[CAH.1.7] a quien no cobra por banco se le manda a la caja de efectivo de Entregar préstamos', async () => {
    const m = await montar({ v: vista({ cierre: regresado() }) });
    expect(m.texto()).toContain('No cobra su nómina por banco: entrégale en efectivo desde la caja de efectivo de Entregar préstamos.');
    expect(m.texto()).not.toContain('todavía no está');
  });

  it('⛔ entregar con dinero pide cuenta y referencia; sin dinero manda sin ellas', async () => {
    const m = await montar({ v: vista({ cierre: regresado() }) });
    m.cmp.abrirEntregar(renglon());
    expect(m.cmp.faltaEntregar()).toBe('Escoge la cuenta de la empresa.');
    m.cmp.entregar();
    expect(m.doble.entregarEnCierre).not.toHaveBeenCalled();
    m.cmp.abrirEntregar(SIN_DINERO);
    expect(m.cmp.faltaEntregar()).toBeNull();
    m.cmp.entregar();
    expect(m.doble.entregarEnCierre).toHaveBeenCalledWith('CCA-2026-0001', 'D4', null, '');
  });

  it('⭐ entrega UNA vez, recuerda la cuenta y el renglón queda entregado sin volver a leer', async () => {
    const m = await montar({ v: vista({ cierre: regresado() }), ultima: 'c1' });
    m.cmp.abrirEntregar(renglon());
    m.cmp.referencia.set(' spei  1 ');
    m.cmp.entregar();
    m.cmp.entregar();
    expect(m.doble.entregarEnCierre).toHaveBeenCalledTimes(1);
    expect(m.doble.entregarEnCierre).toHaveBeenCalledWith('CCA-2026-0001', 'A1', 'c1', 'SPEI 1');
    m.fix.detectChanges();
    expect(m.texto()).toContain('Se le transfirieron $1,048.44 a Ana Uno.');
    expect(m.texto()).toContain('Transferencia desde BBVA 4885, referencia X1');
    expect(m.doble.verCierre).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('cah.entrega.cuenta')).toBe('c1');
  });

  it('⛔ si el servidor no deja, el error se queda en el diálogo y se vuelve a leer', async () => {
    const m = await montar({
      v: vista({ cierre: regresado() }), ultima: 'c1',
      respuesta: () => throwError(() => new HttpErrorResponse({ status: 409, error: { codigo: 'misma_persona', mensaje: 'Tú autorizaste este cierre.' } })),
    });
    m.cmp.abrirEntregar(renglon());
    m.cmp.referencia.set('SPEI 1');
    m.cmp.entregar();
    await m.fix.whenStable();
    expect(m.cmp.dlg()).toBe('entregar');
    expect(m.cmp.errorDlg()).toContain('Tú autorizaste este cierre.');
    expect(m.cmp.guardando()).toBe(false);
    expect(m.doble.verCierre).toHaveBeenCalledTimes(2);
  });

  it('la búsqueda recorta la tabla y el total suma sólo lo que se ve', async () => {
    const m = await montar({ v: vista({ cierre: regresado() }) });
    m.cmp.buscar.set('beto');
    m.fix.detectChanges();
    expect(m.cmp.filas().map((f) => f.r.employeeCode)).toEqual(['B2']);
    expect(m.cmp.total().entrega).toBe('658');
    expect(m.texto()).toContain('1 de 4');
    expect(m.texto()).toContain('Total de lo que se ve');
  });

  it('la cuenta del rendimiento se ve renglón por renglón y dice de dónde sale', async () => {
    const { texto } = await montar({ v: vista({ cierre: cierre() }) });
    expect(texto()).toContain('Lo que el fondo tiene');
    expect(texto()).toContain('Rendimiento que se reparte');
    expect(texto()).toContain('$87.20');
    expect(texto()).toContain('El banco puso $45.92 más');
  });

  it('los cancelados del ciclo están a un clic', async () => {
    const { texto } = await montar({
      v: vista({ cancelados: [cierre({ folio: 'CCA-2026-0000', estado: 'cancelado', canceladoPor: 'tesoreria', motivoDeCancelacion: 'Faltaba una semana' })] }),
    });
    expect(texto()).toContain('1 cierre cancelado de este ciclo');
    expect(texto()).toContain('Faltaba una semana');
  });
});
