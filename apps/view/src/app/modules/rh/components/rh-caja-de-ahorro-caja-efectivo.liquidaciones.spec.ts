import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type {
  BajaHttp, BandejaDeEntregaHttp, CajaDeEfectivoHttp, LiquidacionParaLaCajaHttp, RenglonDelCierreHttp, ResultadoDeEntregaHttp,
} from '@megadulces/contracts';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroCajaEfectivoComponent } from './rh-caja-de-ahorro-caja-efectivo.component';
import { cifraDeLaCaja, estadoDeLaCaja, movimientoEnPalabras } from '../caja-de-ahorro-efectivo-formato';
import { desenlaceDeLaBaja, porQueNoSeEntregaLaBaja } from '../caja-de-ahorro-bajas-formato';
import { entregaEnPalabras } from '../caja-de-ahorro-cierre-formato';

/**
 * `[CAH.1.7]` **La baja y el cierre en efectivo, en la caja de efectivo de la caja de ahorro** (Edgar,
 * 2026-12-29: a quien no cobra por banco, desde esta caja, aparte de Caja General).
 *
 * Lo que puede estar mal sin verse: que el cheque no ofrezca las bajas y los cierres, o los ofrezca con su
 * clave cruda («baja:BCA-…») en vez de cómo se leen; que lo que ya tiene su efectivo adentro no tenga desde
 * dónde entregarse; que la entrega mande al endpoint del préstamo; que la caja siga diciendo «préstamos»
 * cuando adentro hay una baja; y que Bajas y Cierre dejen transferir o cancelar con el efectivo en la caja.
 */
const FIRMA = 'data:image/png;base64,' + 'A'.repeat(200);
const V = { '1000': 100000, '500': 50000, '200': 20000, '100': 10000, '50': 5000, '20': 2000 };
const liq = (x: Partial<LiquidacionParaLaCajaHttp> = {}): LiquidacionParaLaCajaHttp => ({
  clave: 'baja:BCA-2027-0003', tipo: 'baja', folio: 'BCA-2027-0003', employeeCode: 'B1', nombre: 'Beatriz Luna',
  importeMinor: '60000', razon: null, conEfectivo: false, ...x,
});
const CIERRE = liq({ clave: 'cierre:CCA-2027-0001|C1', tipo: 'cierre', folio: 'CCA-2027-0001', employeeCode: 'C1', nombre: 'Carlos Mora', importeMinor: '100000' });
const CAJA = (x: Partial<CajaDeEfectivoHttp> = {}): CajaDeEfectivoHttp => ({
  saldo: '0', valores: V, ultimoMovimientoEl: null,
  ultimoArqueo: { el: '2099-01-04T23:00:00.000Z', contado: '0', diferencia: '0', por: 'Tesorería Dos', testigo: 'Tania Servicios' },
  loQueFalta: null, conEfectivo: [], liquidaciones: [], hoy: [], testigos: [{ id: 'u-sp', nombre: 'Tania Servicios' }], ...x,
});
const bandeja = (caja: CajaDeEfectivoHttp): BandejaDeEntregaHttp => ({
  hoy: '2099-01-05', porEntregar: [], vencidos: [], sinConfirmar: [], confirmados: [], liquidacionesSinConfirmar: [], liquidacionesConfirmadas: [],
  diasDeRecientes: 30, diasParaHallar: 5,
  cuentas: [{ id: 'c1', nombre: 'BBVA 4885', estadoDeCuentaHasta: '2099-01-02' }], caja, enEfectivo: [],
});
const ADENTRO = CAJA({
  saldo: '60000', ultimoMovimientoEl: '2099-01-05T16:00:00Z',
  conEfectivo: [{ folio: 'baja:BCA-2027-0003', importeMinor: '60000', tipo: 'baja', nombre: 'Beatriz Luna' }],
  liquidaciones: [liq({ conEfectivo: true }), CIERRE],
});

async function montar(b: BandejaDeEntregaHttp) {
  const ok = of<ResultadoDeEntregaHttp>({ bandeja: b, hecho: 'Listo.' });
  const d = {
    cobrarCheque: vi.fn(() => ok), entregarEnEfectivo: vi.fn(() => ok), entregarLiquidacionEnEfectivo: vi.fn(() => ok),
    devolverAlBanco: vi.fn(() => ok), arquearCaja: vi.fn(() => ok),
  };
  localStorage.removeItem('cah.entrega.cuenta');
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ imports: [RhCajaDeAhorroCajaEfectivoComponent], providers: [{ provide: CajaDeAhorroService, useValue: d }] });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroCajaEfectivoComponent);
  fix.componentRef.setInput('bandeja', b);
  fix.detectChanges();
  await fix.whenStable();
  const el = fix.nativeElement as HTMLElement;
  return { fix, cmp: fix.componentInstance, d, el, texto: () => el.textContent ?? '' };
}

describe('[CAH.1.7] la baja y el cierre en efectivo, en la caja', () => {
  it('el cheque ofrece las bajas y los cierres después de los préstamos, como se leen y con su razón si no se puede', async () => {
    const { cmp } = await montar(bandeja(CAJA({ liquidaciones: [liq(), liq({ ...CIERRE, razon: 'Primero se registra el regreso del fondo.' })] })));
    expect(cmp.opcionesCheque().map((o) => [o.folio, o.detalle, o.razon])).toEqual([
      ['baja:BCA-2027-0003', 'Baja BCA-2027-0003', null],
      ['cierre:CCA-2027-0001|C1', 'Cierre CCA-2027-0001', 'Primero se registra el regreso del fondo.'],
    ]);
    cmp.abrirCheque('baja:BCA-2027-0003');
    expect(cmp.sumaElegidos()).toBe(60000);
  });

  it('lo que ya tiene su efectivo adentro se lista con «Entregar en efectivo…» y no vuelve a ofrecerse en un cheque', async () => {
    const { cmp, texto, el } = await montar(bandeja(ADENTRO));
    expect(texto()).toContain('Beatriz Luna');
    expect(texto()).toContain('Baja BCA-2027-0003 · su efectivo está en la caja');
    expect(el.querySelector('#ce-entregar-0')?.textContent).toContain('Entregar en efectivo…');
    expect(cmp.opcionesCheque().map((o) => o.folio)).toEqual(['cierre:CCA-2027-0001|C1']);
    expect(cmp.estado().texto).toBe('Hay efectivo de una entrega por entregar: lo que no se entregue hoy regresa al banco.');
  });

  it('⛔ la entrega de una baja va al endpoint de la liquidación con su clave, contada y firmada con testigo', async () => {
    const { cmp, d } = await montar(bandeja(ADENTRO));
    cmp.abrirEfectivoDe(liq({ conEfectivo: true }));
    expect(cmp.titulo()).toBe('Entregar en efectivo de la baja BCA-2027-0003');
    expect(cmp.aRecibir()?.nota).toContain('se descuenta del siguiente envío');
    cmp.motivo.set('Cobra su nómina en efectivo');
    cmp.piezas.set({ '500': 1 });
    expect(cmp.faltaEfectivo()).toContain('faltan $100.00');
    cmp.piezas.set({ '500': 1, '100': 1 });
    cmp.firmaQuien.set(FIRMA);
    cmp.testigo.set('u-sp');
    cmp.firmaTestigo.set(FIRMA);
    expect(cmp.falta()).toBeNull();
    cmp.registrar();
    cmp.registrar();   // el doble clic no manda dos
    expect(d.entregarLiquidacionEnEfectivo).toHaveBeenCalledTimes(1);
    expect(d.entregarLiquidacionEnEfectivo).toHaveBeenCalledWith({
      clave: 'baja:BCA-2027-0003', motivo: 'Cobra su nómina en efectivo', piezas: { '500': 1, '100': 1 },
      firmaDeQuienRecibe: FIRMA, testigoId: 'u-sp', firmaDelTestigo: FIRMA,
    });
    expect(d.entregarEnEfectivo).not.toHaveBeenCalled();
  });

  it('el cierre dice de dónde sale el dinero; devolver nombra la baja, no su clave', async () => {
    const { cmp } = await montar(bandeja(ADENTRO));
    cmp.abrirEfectivoDe({ ...CIERRE, conEfectivo: true });
    expect(cmp.titulo()).toBe('Entregar en efectivo del cierre CCA-2027-0001');
    expect(cmp.aRecibir()?.nota).toBe('Sale de lo que el fondo regresó a la empresa al cierre del ciclo.');
    cmp.cerrar();
    cmp.abrirDevolver();
    expect(cmp.opcionesDevolver().map((o) => [o.folio, o.nombre, o.detalle])).toEqual([['baja:BCA-2027-0003', 'Beatriz Luna', 'Baja BCA-2027-0003']]);
  });

  it('los movimientos y la cifra de la caja nombran la baja y el cierre', () => {
    expect(movimientoEnPalabras({ el: 'x', que: 'baja', referencia: 'BCA-2027-0003', por: null })).toBe('Se entregó la liquidación de la baja BCA-2027-0003');
    expect(movimientoEnPalabras({ el: 'x', que: 'cierre', referencia: 'CCA-2027-0001', empleado: 'C1', por: null }))
      .toBe('Se entregó lo del cierre CCA-2027-0001 al empleado C1');
    expect(cifraDeLaCaja(ADENTRO)[0]?.sub).toBe('entrega con su efectivo adentro');
    // Sólo préstamos: lo de antes, igual.
    const prestamos = CAJA({ saldo: '100000', ultimoMovimientoEl: 'x', conEfectivo: [{ folio: 'P1', importeMinor: '1', tipo: 'prestamo', nombre: 'A' }] });
    expect(estadoDeLaCaja(prestamos).texto).toContain('Hay efectivo de un préstamo por entregar');
  });
});

describe('[CAH.1.7] Bajas y Cierre remiten a la caja', () => {
  const baja = { efectivoEnLaCaja: true, bloqueo: null, liquidacion: {}, puedoEntregar: true } as unknown as BajaHttp;
  it('con su efectivo en la caja, la baja no se entrega desde Bajas y dice dónde', () => {
    expect(porQueNoSeEntregaLaBaja(baja)).toBe('Su efectivo está en la caja: entrégalo desde la caja de efectivo de Entregar préstamos.');
  });
  it('entregada en efectivo, lo dice con su testigo y su motivo', () => {
    expect(desenlaceDeLaBaja({ estado: 'entregado', medio: 'efectivo', testigo: 'Tania Servicios', motivoDelEfectivo: 'No tiene cuenta' } as unknown as BajaHttp))
      .toBe('En efectivo desde la caja de la caja de ahorro, con testigo Tania Servicios: No tiene cuenta.');
    expect(entregaEnPalabras({ estado: 'entregado', medio: 'efectivo', testigo: 'Tania Servicios' } as unknown as RenglonDelCierreHttp))
      .toBe('En efectivo desde la caja de la caja de ahorro, con testigo Tania Servicios');
  });
});
