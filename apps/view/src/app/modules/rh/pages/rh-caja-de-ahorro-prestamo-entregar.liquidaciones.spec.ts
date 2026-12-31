import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type {
  BandejaDeEntregaHttp, PrestamoEntregadoHttp, ResultadoDeEntregaHttp, TransferenciaDeLiquidacionHttp,
} from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroPrestamoEntregarComponent } from './rh-caja-de-ahorro-prestamo-entregar.component';

/**
 * `[CAH.1.8]` **Entregar préstamos** confirma también las transferencias de las bajas y de cada socio en el
 * cierre, con la misma regla y el mismo diálogo.
 *
 * Lo que puede estar mal sin verse: que la baja o el cierre no aparezcan (la tira dice «0» y el dinero no se
 * confirma nunca), que «Es éste» mande la clave de un cierre a la ruta del préstamo (404 en el servidor), que
 * la fila no diga qué es, que el total sume sólo los préstamos, o que un id del DOM con «:» y «|» rompa el foco.
 */
const mov = { movimientoId: 'm9', fecha: '2099-01-05', concepto: 'SPEI ENVIADO 77', centavos: '60000' };
const liq = (x: Partial<TransferenciaDeLiquidacionHttp> = {}): TransferenciaDeLiquidacionHttp => ({
  clave: 'baja:BCA-2099-0001', tipo: 'baja', folio: 'BCA-2099-0001', employeeCode: 'B1', nombre: 'Berta Baja', importeMinor: '60000',
  entregadoEl: '2099-01-04T18:00:00Z', entregadoPor: 'tesoreria', cuentaId: 'c1', cuentaNombre: 'BBVA 4885', referencia: 'SPEI 77',
  liga: 'por_ligar', ventana: { desde: '2099-01-03', hasta: '2099-01-09' }, estadoDeCuentaHasta: '2099-01-06', movimiento: null,
  ligadoPor: null, ligadoEl: null, candidatos: [mov], ...x,
});
const CIERRE = liq({
  clave: 'cierre:CCA-2099-01|C7', tipo: 'cierre', folio: 'CCA-2099-01', employeeCode: 'C7', nombre: 'Ciro Cierre', importeMinor: '25000',
  liga: 'no_aparece', estadoDeCuentaHasta: '2099-01-12', candidatos: [], entregadoEl: '2099-01-02T18:00:00Z',
});
const prestamoEntregado = (x: Partial<PrestamoEntregadoHttp> = {}): PrestamoEntregadoHttp => ({
  folio: 'PCA-2099-0003', estado: 'entregado', employeeCode: 'P1', nombre: 'Paco Préstamo', condicion: 'socio',
  avalCode: 'A1', avalNombre: 'Ana Aval', semanas: 10, tasaDelPlazoPct: '4.0000', importeMinor: '100000',
  interesMinor: '4000', cargoMinor: '0', totalMinor: '104000', abonoMinor: '10400', abonosConCentavo: 0,
  primerAbono: '2099-01-17', ultimoAbono: '2099-03-21', pedidoEl: '2099-01-01T18:00:00Z', pedidoPorMi: false, autorizadoPorMi: false,
  motivoDeCancelacion: null, pedidoPor: 'tesoreria', autorizadoEl: '2099-01-02T18:00:00Z', autorizacionVence: null,
  autorizadoPor: 'finanzas', entregadoEl: '2099-01-03T18:00:00Z', entregadoPor: 'tesoreria', medio: 'transferencia',
  cuentaId: 'c1', cuentaNombre: 'BBVA 4885', referencia: 'SPEI 1', liga: 'esperando_estado_de_cuenta',
  ventana: { desde: '2099-01-02', hasta: '2099-01-08' }, estadoDeCuentaHasta: '2099-01-01', movimiento: null,
  ligadoPor: null, ligadoEl: null, candidatos: [], ...x,
});
const bandeja = (x: Partial<BandejaDeEntregaHttp> = {}): BandejaDeEntregaHttp => ({
  hoy: '2099-01-05', porEntregar: [], vencidos: [], sinConfirmar: [prestamoEntregado()], confirmados: [],
  liquidacionesSinConfirmar: [liq(), CIERRE],
  liquidacionesConfirmadas: [liq({
    clave: 'cierre:CCA-2099-01|C8', tipo: 'cierre', folio: 'CCA-2099-01', employeeCode: 'C8', nombre: 'Clara Confirmada',
    importeMinor: '30000', liga: 'ligada', candidatos: [], movimiento: { ...mov, movimientoId: 'm8', concepto: 'SPEI 88' },
    ligadoPor: 'tesoreria2', ligadoEl: '2099-01-06T18:00:00Z',
  })],
  diasDeRecientes: 30, cuentas: [{ id: 'c1', nombre: 'BBVA 4885', estadoDeCuentaHasta: '2099-01-06' }], diasParaHallar: 5,
  ...x,
});

async function montar(b: BandejaDeEntregaHttp = bandeja()) {
  const ok = (hecho: string, bb: BandejaDeEntregaHttp) => of<ResultadoDeEntregaHttp>({ bandeja: bb, hecho });
  const doble = {
    bandejaDeEntrega: vi.fn(() => of(b)),
    ligarPrestamo: vi.fn(() => ok('no debía llamarse', b)),
    confirmarTransferencia: vi.fn(() => ok('La transferencia de la baja BCA-2099-0001 quedó confirmada con el movimiento del 5 de enero de 2099.',
      bandeja({ liquidacionesSinConfirmar: [CIERRE] }))),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroPrestamoEntregarComponent],
    providers: [
      provideRouter([]),
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => p === Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR } },
    ],
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroPrestamoEntregarComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  return { fix, cmp: fix.componentInstance, doble, el, texto: () => el.textContent ?? '' };
}

describe('[CAH.1.8] confirmar las transferencias de bajas y cierres', () => {
  it('⭐ «Sin confirmar» trae préstamos, bajas y cierres juntos, lo que no aparece primero, y la tira los cuenta a todos', async () => {
    const { cmp } = await montar();
    expect(cmp.sinConfirmar().map((f) => [f.que, f.e.folio, f.e.nombre])).toEqual([
      ['cierre', 'CCA-2099-01', 'Ciro Cierre'], ['baja', 'BCA-2099-0001', 'Berta Baja'], ['préstamo', 'PCA-2099-0003', 'Paco Préstamo'],
    ]);
    const sin = cmp.cifras().find((c) => c.label === 'Sin confirmar en el banco');
    expect(sin).toMatchObject({ value: 3, tone: 'bad', sub: '1 no aparece en el estado de cuenta' });
  });

  it('la fila dice qué es, y el total suma préstamos y liquidaciones', async () => {
    const { cmp, texto } = await montar();
    expect(texto()).toContain('B1 · baja BCA-2099-0001');
    expect(texto()).toContain('C7 · cierre CCA-2099-01');
    expect(texto()).toContain('P1 · préstamo PCA-2099-0003');
    expect(cmp.totalSin().minor).toBe('185000');
  });

  it('⛔ el botón de un cierre lleva un id sin «:» ni «|», y sólo lo que tiene movimiento ofrece «Confirmar»', async () => {
    const { el } = await montar(bandeja({ liquidacionesSinConfirmar: [liq(), { ...CIERRE, liga: 'por_ligar', candidatos: [mov] }] }));
    const ids = [...el.querySelectorAll('button[id^="pe-lig-"]')].map((b) => b.id);
    expect(ids.sort()).toEqual(['pe-lig-baja-BCA-2099-0001', 'pe-lig-cierre-CCA-2099-01-C7']);
    expect(ids.every((i) => /^[A-Za-z0-9_-]+$/.test(i))).toBe(true);
  });

  it('⭐ «Es éste» en una baja va a la ruta de liquidaciones con su clave, no a la del préstamo', async () => {
    const m = await montar();
    m.cmp.abrirLigar(m.cmp.sinConfirmar()[1]);
    expect(m.cmp.movimiento()).toBe('m9');
    m.cmp.ligar();
    expect(m.doble.confirmarTransferencia).toHaveBeenCalledWith('baja:BCA-2099-0001', 'm9');
    expect(m.doble.ligarPrestamo).not.toHaveBeenCalled();
    m.fix.detectChanges();
    expect(m.texto()).toContain('La transferencia de la baja BCA-2099-0001 quedó confirmada');
    // La bandeja que devolvió el servidor ya no trae la baja: queda el cierre que no aparece y el préstamo.
    expect(m.cmp.sinConfirmar().map((f) => f.id)).toEqual(['cierre:CCA-2099-01|C7', 'PCA-2099-0003']);
  });

  it('«Confirmadas» trae también el cierre ya ligado, con su movimiento y quién lo confirmó', async () => {
    const { cmp, texto } = await montar();
    expect(cmp.confirmados().map((f) => [f.que, f.e.nombre])).toEqual([['cierre', 'Clara Confirmada']]);
    expect(texto()).toContain('SPEI 88');
    expect(texto()).toContain('confirmó tesoreria2');
    expect(cmp.totalCon().minor).toBe('30000');
  });
});
