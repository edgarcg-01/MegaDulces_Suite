import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import type { BandejaDeEntregaHttp, CajaDeEfectivoHttp, PrestamoHttp, ResultadoDeEntregaHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroCajaEfectivoComponent } from './rh-caja-de-ahorro-caja-efectivo.component';
import { RhCajaDeAhorroPrestamoEntregarComponent } from '../pages/rh-caja-de-ahorro-prestamo-entregar.component';

/**
 * `[CAH.1.4e]` **La caja de efectivo de la caja de ahorro**, dentro de «Entregar préstamos».
 *
 * Lo que puede estar mal sin verse: que el efectivo se vuelva el camino de siempre (el cheque propone
 * préstamos solo), que la caja enseñe cuánto hay y el arqueo deje de ser a ciegas, mandar un conteo que
 * no cuadra, entregar sin firma o sin testigo, el doble clic que cobra dos cheques, la llave del acto que
 * cambia al reintentar, cerrar un diálogo con lo capturado sin preguntar, y la fila que ofrece transferir
 * un préstamo cuyo efectivo ya está en la caja.
 */
const VIGENTE = '2099-01-10T18:00:00Z';
const FIRMA = 'data:image/png;base64,' + 'A'.repeat(200);
const prestamo = (x: Partial<PrestamoHttp> = {}): PrestamoHttp => ({
  folio: 'PCA-2027-0007', estado: 'autorizado', employeeCode: 'D1', nombre: 'Daniela Pérez', condicion: 'socio',
  avalCode: 'A1', avalNombre: 'Alberto Ruiz', semanas: 10, tasaDelPlazoPct: '4.0000', importeMinor: '100000',
  interesMinor: '4000', cargoMinor: '0', totalMinor: '104000', abonoMinor: '10400', abonosConCentavo: 0,
  primerAbono: '2099-01-17', ultimoAbono: '2099-03-21', pedidoEl: '2099-01-02T18:00:00Z', pedidoPorMi: false, autorizadoPorMi: false,
  motivoDeCancelacion: null, pedidoPor: 'tesoreria', autorizadoEl: '2099-01-03T18:00:00Z', autorizacionVence: VIGENTE,
  autorizadoPor: 'finanzas', ...x,
});
const V = { '1000': 100000, '500': 50000, '200': 20000, '100': 10000, '50': 5000, '20': 2000 };
const CAJA = (x: Partial<CajaDeEfectivoHttp> = {}): CajaDeEfectivoHttp => ({
  saldo: '0', valores: V, ultimoMovimientoEl: null,
  ultimoArqueo: { el: '2099-01-04T23:00:00.000Z', contado: '0', diferencia: '0', por: 'Tesorería Dos', testigo: 'Tania Servicios' },
  loQueFalta: null, conEfectivo: [], hoy: [], testigos: [{ id: 'u-sp', nombre: 'Tania Servicios' }], ...x,
});
const bandeja = (x: Partial<BandejaDeEntregaHttp> = {}): BandejaDeEntregaHttp => ({
  hoy: '2099-01-05',
  porEntregar: [
    prestamo(),
    prestamo({ folio: 'PCA-2027-0008', nombre: 'Nora Díaz', employeeCode: 'N1', importeMinor: '50000', autorizadoPorMi: true }),
  ],
  vencidos: [], sinConfirmar: [], confirmados: [], liquidacionesSinConfirmar: [], liquidacionesConfirmadas: [], diasDeRecientes: 30, diasParaHallar: 5,
  cuentas: [{ id: 'c1', nombre: 'BBVA 4885', estadoDeCuentaHasta: '2099-01-02' }, { id: 'c2', nombre: 'STDR 2169', estadoDeCuentaHasta: null }],
  caja: CAJA(), enEfectivo: [],
  ...x,
});
const CON_EFECTIVO = bandeja({ caja: CAJA({
  saldo: '100000', ultimoMovimientoEl: '2099-01-05T16:00:00Z', conEfectivo: [{ folio: 'PCA-2027-0007', importeMinor: '100000' }],
  hoy: [{ el: '2099-01-05T16:00:00Z', que: 'cheque', referencia: '0001234', por: 'Tesorería Dos' }],
}) });

function doble(o: { falla?: boolean; tarda?: Subject<ResultadoDeEntregaHttp> } = {}) {
  const r = (hecho: string) => (o.tarda ? o.tarda.asObservable()
    : o.falla ? throwError(() => new HttpErrorResponse({ status: 422, error: { codigo: 'conteo_no_cuadra', mensaje: 'Contaste de menos.' } }))
      : of<ResultadoDeEntregaHttp>({ bandeja: bandeja(), hecho }));
  return {
    cobrarCheque: vi.fn(() => r('Entraron $1,000.00 a la caja.')),
    entregarEnEfectivo: vi.fn(() => r('Préstamo entregado en efectivo.')),
    devolverAlBanco: vi.fn(() => r('Regresaron $1,000.00.')),
    arquearCaja: vi.fn(() => r('Arqueo con testigo: cuadra.')),
  };
}

async function montar(b: BandejaDeEntregaHttp | null, o: { falla?: boolean; tarda?: Subject<ResultadoDeEntregaHttp>; ultima?: string } = {}) {
  const d = doble(o);
  localStorage.removeItem('cah.entrega.cuenta');
  if (o.ultima) localStorage.setItem('cah.entrega.cuenta', o.ultima);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ imports: [RhCajaDeAhorroCajaEfectivoComponent], providers: [{ provide: CajaDeAhorroService, useValue: d }] });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroCajaEfectivoComponent);
  fix.componentRef.setInput('bandeja', b);
  const resueltos: ResultadoDeEntregaHttp[] = [];
  let fallos = 0;
  fix.componentInstance.resuelto.subscribe((r) => resueltos.push(r));
  fix.componentInstance.fallo.subscribe(() => { fallos++; });
  fix.detectChanges();
  await fix.whenStable();
  const el = fix.nativeElement as HTMLElement;
  return { fix, cmp: fix.componentInstance, d, el, texto: () => el.textContent ?? '', resueltos, fallos: () => fallos };
}

describe('[CAH.1.4e] la caja de efectivo de la caja de ahorro', () => {
  it('sin la bandeja no pinta nada; sin la caja dice que no se pudo leer', async () => {
    const { texto } = await montar(null);
    expect(texto().trim()).toBe('');
    const sinCaja = await montar({ ...bandeja(), caja: null as unknown as CajaDeEfectivoHttp });
    expect(sinCaja.texto()).toContain('No se pudo leer la caja de efectivo: vuelve a cargar la pantalla.');
  });

  it('dice cómo está la caja en una frase; cobrar un cheque nunca es lo que sigue', async () => {
    const { cmp, texto } = await montar(bandeja());
    expect(texto()).toContain('La caja está en cero.');
    expect(cmp.siguiente()).toBeNull();
    const conEf = await montar(CON_EFECTIVO);
    expect(conEf.texto()).toContain('Hay efectivo de un préstamo por entregar');
    expect(conEf.cmp.siguiente()).toBeNull();   // lo que sigue es entregar, desde la fila
    const deAyer = await montar(bandeja({ caja: CAJA({ saldo: '50000', conEfectivo: [{ folio: 'PCA-2027-0007', importeMinor: '50000' }],
      loQueFalta: 'La caja tiene efectivo desde el lunes 4 de enero: regrésalo al banco y arquéala antes de cobrar otro cheque.' }) }));
    expect(deAyer.texto()).toContain('La caja tiene efectivo desde el lunes 4 de enero');
    expect(deAyer.cmp.siguiente()).toBe('devolver');
    const sinArqueo = await montar(bandeja({ caja: CAJA({ ultimoMovimientoEl: '2099-01-05T16:00:00Z' }) }));
    expect(sinArqueo.cmp.siguiente()).toBe('arquear');
  });

  it('⛔ a ciegas: la sección no enseña cuánto hay en la caja, ni lo que esperaba el arqueo, ni importes en los movimientos', async () => {
    const { texto } = await montar(CON_EFECTIVO);
    expect(texto()).not.toMatch(/\$/);
    expect(texto()).toContain('Entró con el cheque 0001234');
    expect(texto()).toContain('lo contó Tesorería Dos');
  });

  it('⛔ un arqueo con faltante no se pinta como bien', async () => {
    const { texto } = await montar(bandeja({ caja: CAJA({ ultimoArqueo: { el: '2099-01-04T23:00:00.000Z', contado: '9000', diferencia: '-1000', por: 'x', testigo: 'y' } }) }));
    expect(texto()).toContain('El último arqueo dio faltante de $10.00');
  });

  it('⛔ sin nadie con la llave de testigo lo dice y no deja arquear ni empezar un efectivo', async () => {
    const { el, texto } = await montar(bandeja({ caja: CAJA({ testigos: [] }) }));
    expect(texto()).toContain('Nadie tiene todavía la llave de testigo');
    expect((el.querySelector('#ce-arquear') as HTMLButtonElement).disabled).toBe(true);
    expect((el.querySelector('#ce-cheque') as HTMLButtonElement).disabled).toBe(true);
  });

  it('⭐ el cheque no propone préstamos solo; desde la fila trae sólo el suyo; manda sólo cuando cuadra, una vez', async () => {
    const tarda = new Subject<ResultadoDeEntregaHttp>();
    const { cmp, d, resueltos } = await montar(bandeja(), { ultima: 'c2', tarda });
    cmp.abrirCheque();
    expect([...cmp.elegidos()]).toEqual([]);
    expect(cmp.faltaCheque()).toBe('Escoge los préstamos que cubre el cheque.');
    cmp.cerrar();
    cmp.abrirCheque('PCA-2027-0007');
    expect([...cmp.elegidos()]).toEqual(['PCA-2027-0007']);
    expect(cmp.cuenta()).toBe('c2');
    expect(cmp.sumaElegidos()).toBe(100000);
    cmp.referencia.set('0001234');
    expect(cmp.faltaCheque()).toBe('Cuenta el efectivo que te dieron por el cheque.');
    cmp.piezas.set({ '500': 1 });
    expect(cmp.faltaCheque()).toContain('faltan $500.00');
    expect(cmp.veredicto()).toEqual({ texto: expect.stringContaining('faltan $500.00'), ok: false });
    expect(cmp.faltaAlPie()).toBe('Falta que cuadre el conteo.');
    cmp.piezas.set({ '500': 2 });
    expect(cmp.faltaCheque()).toBeNull();
    expect(cmp.veredicto().ok).toBe(true);
    cmp.registrar();
    cmp.registrar();   // el doble clic
    expect(d.cobrarCheque).toHaveBeenCalledTimes(1);
    const enviado = (d.cobrarCheque.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(enviado).toMatchObject({ folios: ['PCA-2027-0007'], cuentaId: 'c2', referencia: '0001234', piezas: { '500': 2 } });
    expect(String(enviado['clave'])).toMatch(/^[0-9a-f-]{36}$/);
    tarda.next({ bandeja: bandeja(), hecho: 'Entraron $1,000.00 a la caja.' });
    expect(resueltos.map((r) => r.hecho)).toEqual(['Entraron $1,000.00 a la caja.']);
    expect(cmp.dlg()).toBeNull();
    expect(localStorage.getItem('cah.entrega.cuenta')).toBe('c2');
  });

  it('⛔ si falla, el error se queda en el diálogo, la pantalla vuelve a leer y reintentar usa la misma llave', async () => {
    const { cmp, d, fallos } = await montar(bandeja(), { falla: true, ultima: 'c1' });
    cmp.abrirCheque('PCA-2027-0007');
    cmp.referencia.set('0001234');
    cmp.piezas.set({ '500': 2 });
    cmp.cobrar();
    expect(cmp.errorDlg()).toContain('Contaste de menos.');
    expect(cmp.dlg()).toBe('cheque');
    expect(fallos()).toBe(1);
    cmp.cobrar();
    const claves = (d.cobrarCheque.mock.calls as unknown as [Record<string, unknown>][]).map((c) => c[0]['clave']);
    expect(claves[0]).toBe(claves[1]);
  });

  it('⭐ en efectivo: motivo, conteo exacto, firma de quien recibe, testigo y su firma; luego manda', async () => {
    const { cmp, d } = await montar(CON_EFECTIVO);
    cmp.abrirEfectivo(prestamo());
    expect(cmp.faltaEfectivo()).toBe('Escribe por qué se entrega en efectivo y no por transferencia.');
    cmp.motivo.set('No tiene cuenta de nómina todavía');
    expect(cmp.faltaEfectivo()).toBe('Cuenta el efectivo que entregas.');
    cmp.piezas.set({ '500': 2 });
    expect(cmp.faltaEfectivo()).toBe('Falta la firma de quien recibe.');
    cmp.firmaQuien.set(FIRMA);
    expect(cmp.faltaEfectivo()).toBe('Escoge al testigo.');
    cmp.testigo.set('u-sp');
    expect(cmp.faltaEfectivo()).toBe('Falta la firma del testigo.');
    cmp.firmaTestigo.set(FIRMA);
    expect(cmp.faltaEfectivo()).toBeNull();
    cmp.entregar();
    expect(d.entregarEnEfectivo).toHaveBeenCalledWith('PCA-2027-0007', {
      motivo: 'No tiene cuenta de nómina todavía', piezas: { '500': 2 }, firmaDeQuienRecibe: FIRMA, testigoId: 'u-sp', firmaDelTestigo: FIRMA,
    });
  });

  it('⛔ con algo capturado, Volver avisa y sólo el segundo clic descarta; al abrir otro no queda nada', async () => {
    const { cmp } = await montar(CON_EFECTIVO);
    cmp.abrirEfectivo(prestamo());
    expect(cmp.sucio()).toBe(false);
    cmp.cerrar();
    expect(cmp.dlg()).toBeNull();   // sin nada capturado, cierra
    cmp.abrirEfectivo(prestamo());
    cmp.firmar('quien');
    cmp.firmaQuien.set(FIRMA);
    cmp.testigo.set('u-sp');
    cmp.piezas.set({ '500': 2 });
    expect(cmp.sucio()).toBe(true);
    cmp.cerrar();
    expect(cmp.dlg()).toBe('efectivo');
    expect(cmp.aSalir()).toBe(true);
    cmp.cerrar();
    expect(cmp.dlg()).toBeNull();
    cmp.abrirEfectivo(prestamo());
    expect([cmp.firmaQuien(), cmp.testigo(), cmp.piezas(), cmp.firmando().quien, cmp.aSalir()]).toEqual([null, null, {}, false, false]);
  });

  it('los botones dicen lo que registran', async () => {
    const { cmp } = await montar(CON_EFECTIVO);
    cmp.abrirCheque('PCA-2027-0008');
    expect(cmp.accion()).toBe('Registrar cheque');
    cmp.cerrar();
    cmp.abrirEfectivo(prestamo());
    expect(cmp.accion()).toBe('Registrar entrega');
    cmp.cerrar();
    cmp.abrirDevolver();
    expect(cmp.accion()).toBe('Registrar depósito');
  });

  it('regresar al banco propone lo que tiene efectivo adentro y manda de qué préstamos es', async () => {
    const { cmp, d } = await montar(CON_EFECTIVO, { ultima: 'c1' });
    cmp.abrirDevolver();
    expect([...cmp.elegidos()]).toEqual(['PCA-2027-0007']);
    expect(cmp.opcionesDevolver()[0].nombre).toBe('Daniela Pérez');
    cmp.piezas.set({ '500': 2 });
    expect(cmp.faltaDevolver()).toBe('Escribe el número de la ficha del depósito.');
    cmp.referencia.set('F 77');
    cmp.devolver();
    expect(d.devolverAlBanco).toHaveBeenCalledWith(expect.objectContaining({ folios: ['PCA-2027-0007'], cuentaId: 'c1', referencia: 'F 77', piezas: { '500': 2 } }));
  });

  it('el arqueo pide testigo; la caja vacía se arquea sin piezas', async () => {
    const { cmp, d } = await montar(bandeja());
    cmp.abrirArqueo();
    cmp.arquear();
    expect(d.arquearCaja).not.toHaveBeenCalled();
    cmp.testigo.set('u-sp');
    cmp.arquear();
    expect(d.arquearCaja).toHaveBeenCalledWith(expect.objectContaining({ piezas: {}, testigoId: 'u-sp' }));
  });
});

describe('[CAH.1.4e] la fila del préstamo en «Entregar préstamos»', () => {
  it('⛔ con su efectivo en la caja ofrece «En efectivo», no transferir; sin él, «En efectivo…» abre el cheque de ese préstamo', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [RhCajaDeAhorroPrestamoEntregarComponent],
      providers: [
        provideRouter([]),
        { provide: CajaDeAhorroService, useValue: { ...doble(), bandejaDeEntrega: vi.fn(() => of({ ...CON_EFECTIVO,
          porEntregar: [...CON_EFECTIVO.porEntregar, prestamo({ folio: 'PCA-2027-0009', nombre: 'Olga Ríos', employeeCode: 'O1' })] })) } },
        { provide: PermissionsService, useValue: { has: (p: string) => p === Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR } },
      ],
    });
    await TestBed.compileComponents();
    const fix = TestBed.createComponent(RhCajaDeAhorroPrestamoEntregarComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    expect((el.querySelector('#pe-ent-PCA-2027-0007') as HTMLButtonElement).textContent?.trim()).toBe('En efectivo');
    expect((el.querySelector('#pe-ent-PCA-2027-0008') as HTMLButtonElement).textContent?.trim()).toBe('Entregar');
    expect(el.querySelector('#pe-efe-PCA-2027-0007')).toBeNull();
    (el.querySelector('#pe-ent-PCA-2027-0007') as HTMLButtonElement).click();
    fix.detectChanges();
    const caja = fix.componentInstance.cajaEfectivo();
    expect(caja?.dlg()).toBe('efectivo');
    expect(el.textContent).toContain('Caja de efectivo');
    caja?.cerrar();
    expect((el.querySelector('#pe-efe-PCA-2027-0008') as HTMLButtonElement).disabled).toBe(true);   // lo autorizó quien mira
    (el.querySelector('#pe-efe-PCA-2027-0009') as HTMLButtonElement).click();
    fix.detectChanges();
    expect(caja?.dlg()).toBe('cheque');
    expect([...(caja?.elegidos() ?? [])]).toEqual(['PCA-2027-0009']);
    expect(fix.componentInstance.cifras().map((c) => c.label)).toContain('Caja de efectivo');
  });

  it('⛔ sin testigo, la fila no deja empezar un efectivo', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [RhCajaDeAhorroPrestamoEntregarComponent],
      providers: [
        provideRouter([]),
        { provide: CajaDeAhorroService, useValue: { ...doble(), bandejaDeEntrega: vi.fn(() => of(bandeja({ caja: CAJA({ testigos: [] }) }))) } },
        { provide: PermissionsService, useValue: { has: (p: string) => p === Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR } },
      ],
    });
    await TestBed.compileComponents();
    const fix = TestBed.createComponent(RhCajaDeAhorroPrestamoEntregarComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    expect((el.querySelector('#pe-efe-PCA-2027-0007') as HTMLButtonElement).disabled).toBe(true);
    expect((el.querySelector('#pe-ent-PCA-2027-0007') as HTMLButtonElement).disabled).toBe(false);
  });
});
