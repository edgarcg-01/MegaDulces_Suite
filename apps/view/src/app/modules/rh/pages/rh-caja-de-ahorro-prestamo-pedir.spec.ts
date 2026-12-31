import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Observable, Subject, of, throwError } from 'rxjs';
import type {
  CotizacionDePrestamoHttp, ParaPedirPrestamoHttp, PersonaParaPrestamoHttp, PrestamoHttp, ResultadoDePrestamoHttp,
} from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroPrestamoPedirComponent } from './rh-caja-de-ahorro-prestamo-pedir.component';

/**
 * `[CAH.1.4p]` **Pedir préstamo.**
 *
 * Lo que puede estar mal sin verse: el formulario a quien no tiene la llave, «Pedir» encendido cuando
 * falta una regla, la firma o la cotización, lo que viaja al servidor (centavos, la llave de la
 * solicitud, la firma y el total que firmó el aval), la firma que sobrevive a un cambio del préstamo,
 * el doble clic que pide dos veces y la llave que cambia al reintentar.
 */
const persona = (x: Partial<PersonaParaPrestamoHttp> = {}): PersonaParaPrestamoHttp => ({
  employeeCode: 'D1', nombre: 'Daniela Pérez', socio: true, suspendido: false, prestamoVivo: null, ...x,
});
const pp = (x: Partial<ParaPedirPrestamoHttp> = {}): ParaPedirPrestamoHttp => ({
  hoy: '2027-02-03', primerAbonoPropuesto: '2027-02-13', cierreDelCiclo: { year: 2027, ultimoSabado: '2027-12-11' },
  topeMinor: '1000000',
  plazos: [{ condicion: 'socio', semanas: 10, tasaDelPlazoPct: '4.0000' }, { condicion: 'socio', semanas: 15, tasaDelPlazoPct: '6.0000' }],
  cargo: { minor: '0', fijado: false },
  personas: [persona(), persona({ employeeCode: 'A1', nombre: 'Alberto Ruiz' }), persona({ employeeCode: 'V1', nombre: 'Víctor Gómez', prestamoVivo: 'PCA-2027-0003' })],
  faltaParaPedir: [], prestamos: [], ...x,
});
const COT: CotizacionDePrestamoHttp = {
  ok: true, condicion: 'socio', semanas: 10, tasaDelPlazoPct: '4.0000', importeMinor: '500000', interesMinor: '20000',
  cargoMinor: '0', totalMinor: '520000', abonoMinor: '52000', abonosConCentavo: 0, ultimoAbono: '2027-04-17',
};
const prestamo = (x: Partial<PrestamoHttp> = {}): PrestamoHttp => ({
  folio: 'PCA-2027-0007', estado: 'por_autorizar', employeeCode: 'D1', nombre: 'Daniela Pérez', condicion: 'socio',
  avalCode: 'A1', avalNombre: 'Alberto Ruiz', semanas: 10, tasaDelPlazoPct: '4.0000', importeMinor: '500000',
  interesMinor: '20000', cargoMinor: '0', totalMinor: '520000', abonoMinor: '52000', abonosConCentavo: 0,
  primerAbono: '2027-02-13', ultimoAbono: '2027-04-17', pedidoEl: '2027-02-03T18:00:00Z', pedidoPorMi: true, autorizadoPorMi: false,
  motivoDeCancelacion: null, pedidoPor: "tesoreria", autorizadoEl: null, autorizacionVence: null, autorizadoPor: null, ...x,
});
const FIRMA = 'data:image/png;base64,iVBORw0KGgo=';

async function montar(o: { d?: ParaPedirPrestamoHttp; puede?: boolean; respuesta?: Subject<ResultadoDePrestamoHttp>; cot?: () => Observable<CotizacionDePrestamoHttp> } = {}) {
  const d = o.d ?? pp();
  const doble = {
    paraPedir: vi.fn(() => of(d)),
    cotizar: vi.fn(o.cot ?? (() => of(COT))),
    pedir: vi.fn(() => o.respuesta ?? of({ prestamo: prestamo(), paraPedir: d, hecho: 'Préstamo PCA-2027-0007 pedido.' })),
    cancelarPrestamo: vi.fn(() => of({ prestamo: prestamo({ estado: 'cancelado' }), paraPedir: d, hecho: 'Cancelado.' })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroPrestamoPedirComponent],
    providers: [
      provideRouter([]),
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => (o.puede ?? true) && p === Permission.HR_CAJA_AHORRO_PRESTAMO_PEDIR } },
    ],
  });
  TestBed.overrideComponent(RhCajaDeAhorroPrestamoPedirComponent, { set: { providers: [MessageService] } });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroPrestamoPedirComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const texto = () => (fix.nativeElement as HTMLElement).textContent ?? '';
  const boton = () => [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.includes('Pedir préstamo')) as HTMLButtonElement | undefined;
  return { fix, cmp: fix.componentInstance, doble, texto, boton };
}

type Montada = Awaited<ReturnType<typeof montar>>;

/** Llena el formulario completo, como lo haría la persona: espera la cotización y el aval firma al final. */
async function llenar(m: Montada, x: { firma?: string | null } = {}) {
  m.cmp.escogerPersona('D1');
  m.cmp.importe.set('5,000');
  m.cmp.semanas.set(10);
  m.cmp.aval.set('A1');
  m.fix.detectChanges();
  await vi.advanceTimersByTimeAsync(350);
  m.fix.detectChanges();
  const firma = x.firma === undefined ? FIRMA : x.firma;
  if (firma) m.cmp.firmar(firma);
  m.fix.detectChanges();
}

describe('[CAH.1.4p] la pantalla de pedir préstamo', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('⛔ a quien no tiene la llave no se le muestra el formulario ni el botón: ve las condiciones', async () => {
    const { texto, boton, fix } = await montar({ puede: false });
    expect(texto()).toContain('No tienes permiso para pedir préstamos');
    expect(boton()).toBeUndefined();
    expect((fix.nativeElement as HTMLElement).querySelector('#pp-emp, p-select')).toBeNull();
    expect(texto()).toContain('10 semanas');
    expect(texto()).toContain('Tope: $10,000.00 por persona');
  });

  it('⛔ sin reglas dice qué falta, con la liga a las reglas, y no deja pedir', async () => {
    const { texto, boton, fix } = await montar({ d: pp({ faltaParaPedir: ['el tope por persona', 'el cierre del ciclo'] }) });
    expect(texto()).toContain('Todavía no se puede pedir: falta el tope por persona y el cierre del ciclo.');
    expect((fix.nativeElement as HTMLElement).querySelector('a[href="/rh/caja-de-ahorro/reglas"]')).toBeTruthy();
    expect(boton()?.disabled).toBe(true);
  });

  it('el primer abono ya viene propuesto, y el tope se dice', async () => {
    const { cmp, texto } = await montar();
    expect(cmp.primerAbono()).toBe('2027-02-13');
    expect(texto()).toContain('Hasta $10,000.00 por persona');
  });

  it('quien ya debe sale en la lista, pero no se puede escoger', async () => {
    const { cmp } = await montar();
    const v = cmp.quienPide().find((o) => o.employeeCode === 'V1');
    expect(v).toMatchObject({ bloqueada: true, noPuede: 'Ya tiene el préstamo PCA-2027-0003 sin saldar' });
  });

  it('⛔ sin la firma del aval «Pedir préstamo» está apagado y dice por qué', async () => {
    const m = await montar();
    await llenar(m, { firma: null });
    expect(m.boton()?.disabled).toBe(true);
    expect(m.texto()).toContain('Falta la firma del aval.');
  });

  it('cotiza solo, sin clic y ANTES de escoger aval, y muestra el total y los abonos', async () => {
    const m = await montar();
    m.cmp.escogerPersona('D1');
    m.cmp.importe.set('5,000');
    m.cmp.semanas.set(10);
    m.fix.detectChanges();
    await vi.advanceTimersByTimeAsync(350);
    m.fix.detectChanges();
    expect(m.doble.cotizar).toHaveBeenCalledWith({ empleado: 'D1', aval: null, importeMinor: '500000', semanas: 10, primerAbono: '2027-02-13' });
    expect(m.texto()).toContain('$5,200.00');
    expect(m.texto()).toContain('10 abonos de $520.00');
    expect(m.texto()).toContain('Sin cargo');
    expect(m.texto()).toContain('El aval firma cuando ya se ve lo que costaría');
  });

  it('⛔ firmar no vuelve a cotizar, y si el préstamo cambia después de firmar, la firma se borra y se avisa', async () => {
    const m = await montar();
    await llenar(m);
    const cotizaciones = m.doble.cotizar.mock.calls.length;
    expect(m.cmp.forma().firma).toBe(FIRMA);
    expect(m.doble.cotizar.mock.calls.length).toBe(cotizaciones);
    m.cmp.importe.set('6,000');
    m.fix.detectChanges();
    expect(m.cmp.forma().firma).toBeNull();
    expect(m.cmp.firmaVencio()).toBe(true);
    expect(m.texto()).toContain('el aval tiene que firmar otra vez');
    await vi.advanceTimersByTimeAsync(350);
    m.fix.detectChanges();
    expect(m.boton()?.disabled).toBe(true);
  });

  it('⛔ pedir en el mismo instante en que cambia el préstamo NO manda la firma vieja', async () => {
    const m = await montar();
    await llenar(m);
    m.cmp.importe.set('6,000');      // sin pasar por la detección: el aviso todavía no corre
    m.cmp.pedir();
    expect(m.doble.pedir).not.toHaveBeenCalled();
  });

  it('⛔ cambiar de aval después de firmar también borra la firma', async () => {
    const m = await montar({ d: pp({ personas: [persona(), persona({ employeeCode: 'A1', nombre: 'Alberto Ruiz' }), persona({ employeeCode: 'B1', nombre: 'Beatriz Soto' })] }) });
    await llenar(m);
    m.cmp.aval.set('B1');
    m.fix.detectChanges();
    expect(m.cmp.forma().firma).toBeNull();
  });

  it('⛔ si la cotización no sale, «Pedir» se apaga y lo dice, en vez de pedir que llene lo ya lleno', async () => {
    const m = await montar({ cot: () => throwError(() => ({ status: 500 })) as never });
    await llenar(m, { firma: null });
    expect(m.boton()?.disabled).toBe(true);
    expect(m.texto()).toContain('No se pudo calcular lo que costaría.');
    expect(m.texto()).toContain('Reintentar');
  });

  it('el plazo que ya no cabe antes del cierre se aparta y se dice', async () => {
    const m = await montar();
    m.cmp.escogerPersona('D1');
    m.cmp.primerAbonoEscogido.set('2027-10-02');
    m.fix.detectChanges();
    expect(m.cmp.opcionesDePlazo().map((o) => o.value)).toEqual(['10']);
    expect(m.texto()).toContain('ya no caben antes del cierre');
    expect(m.texto()).toContain('15 semanas');
  });

  it('el importe mal escrito se dice junto al campo, no sólo junto al botón', async () => {
    const m = await montar();
    m.cmp.importe.set('5 mil');
    m.cmp.importeTocado.set(true);
    m.fix.detectChanges();
    const campo = (m.fix.nativeElement as HTMLElement).querySelector('#pp-imp') as HTMLInputElement;
    expect(campo.getAttribute('aria-invalid')).toBe('true');
    expect(m.texto()).toContain('Escribe el importe con números');
  });

  it('⛔ con la solicitud a medias, salir pregunta; ya pedida, no', async () => {
    const m = await montar();
    expect(m.cmp.hasUnsavedChanges()).toBe(false);
    await llenar(m);
    expect(m.cmp.hasUnsavedChanges()).toBe(true);
    m.cmp.pedir();
    expect(m.cmp.hasUnsavedChanges()).toBe(false);
  });

  it('⭐ pedir manda centavos, la firma, el total que firmó el aval y la llave, y muestra el folio', async () => {
    const m = await montar();
    const { cmp, fix, doble, texto } = m;
    await llenar(m);
    cmp.pedir();
    fix.detectChanges();
    expect(doble.pedir).toHaveBeenCalledTimes(1);
    const enviado = (doble.pedir.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(enviado).toMatchObject({ empleado: 'D1', aval: 'A1', importeMinor: '500000', semanas: 10, primerAbono: '2027-02-13', firmaAval: FIRMA, totalAceptadoMinor: '520000' });
    expect(String(enviado['clientUuid'])).toMatch(/^[0-9a-f-]{36}$/);
    expect(texto()).toContain('PCA-2027-0007');
    expect(texto()).toContain('Queda por autorizar');
  });

  it('⛔ el doble clic no pide dos veces, y reintentar después de un error usa la MISMA llave', async () => {
    const r = new Subject<ResultadoDePrestamoHttp>();
    const m = await montar({ respuesta: r });
    const { cmp, fix, doble } = m;
    await llenar(m);
    cmp.pedir();
    cmp.pedir();
    expect(doble.pedir).toHaveBeenCalledTimes(1);
    r.error({ status: 0 });
    fix.detectChanges();
    cmp.pedir();
    expect(doble.pedir).toHaveBeenCalledTimes(2);
    const llave = (i: number) => ((doble.pedir.mock.calls[i] as unknown[])[0] as { clientUuid: string }).clientUuid;
    expect(llave(1)).toBe(llave(0));
  });

  it('«Pedir otro» deja el formulario en blanco y con llave nueva', async () => {
    const m = await montar();
    const { cmp, fix, doble } = m;
    await llenar(m);
    cmp.pedir();
    fix.detectChanges();
    const primera = ((doble.pedir.mock.calls[0] as unknown[])[0] as { clientUuid: string }).clientUuid;
    cmp.otro();
    fix.detectChanges();
    expect([cmp.empleado(), cmp.importe(), cmp.aval(), cmp.forma().firma, cmp.semanas()]).toEqual(['', '', '', null, null]);
    expect(cmp.primerAbono()).toBe('2027-02-13');
    await llenar(m);
    cmp.pedir();
    const segunda = ((doble.pedir.mock.calls[1] as unknown[])[0] as { clientUuid: string }).clientUuid;
    expect(segunda).not.toBe(primera);
  });

  it('cancelar pide motivo y manda el folio', async () => {
    const m = await montar();
    const { cmp, fix, doble, texto } = m;
    await llenar(m);
    cmp.pedir();
    fix.detectChanges();
    cmp.abrirCancelar();
    cmp.motivo.set('no');
    cmp.cancelar();
    expect(doble.cancelarPrestamo).not.toHaveBeenCalled();
    cmp.motivo.set('Se equivocó de plazo');
    cmp.cancelar();
    fix.detectChanges();
    expect(doble.cancelarPrestamo).toHaveBeenCalledWith('PCA-2027-0007', 'Se equivocó de plazo');
    expect(texto()).toContain('Se canceló: no se entregó dinero.');
  });

  it('al cambiar de persona, el aval que era ella se quita', async () => {
    const { cmp } = await montar();
    cmp.escogerPersona('D1');
    cmp.aval.set('A1');
    cmp.escogerPersona('A1');
    expect(cmp.aval()).toBe('');
  });
});
