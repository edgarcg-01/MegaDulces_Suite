import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import type { EstadoDeCuentaRhHttp, LigaDelEstadoDeCuentaHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroEstadoDeCuentaComponent } from './rh-caja-de-ahorro-estado-de-cuenta.component';

/**
 * `[CAH.1.6]` **El estado de cuenta de un socio en Servicios al Personal.**
 *
 * Lo que puede estar mal sin verse: ofrecer «Darle su liga» a quien no lleva el padrón o a quien no es socio,
 * el doble clic que genera dos (y revoca la primera sin que nadie la vea), revocar sin motivo, perder el
 * error, y que lo impreso traiga la liga. Lo que dice cada cifra se prueba en su formato.
 */
const estado = (x: Partial<EstadoDeCuentaRhHttp> = {}): EstadoDeCuentaRhHttp => ({
  hoy: '2026-12-29', employeeCode: 'A1', nombre: 'Ana Uno', socio: { numero: 7, desde: '2026-01-03', bajaEl: null, cuotaMinor: '25000' },
  ahorradoMinor: '50000', registradoHasta: '2026-12-19', reciboHasta: '2026-12-19',
  movimientos: [{ tipo: 'ahorro', semana: '2026-12-19', folio: null, registradoEl: '2026-12-22', centavos: '25000', acumuladoMinor: '50000', corregido: false, motivo: null }],
  prestamos: [], avalDe: [], liga: null, ...x,
});
const LIGA: LigaDelEstadoDeCuentaHttp = { token: 'tok', url: 'https://suite.test/mi-caja-de-ahorro/tok', venceEl: '2027-01-28T18:00:00.000Z' };

async function montar(o: { e?: EstadoDeCuentaRhHttp; padron?: boolean; generar?: () => ReturnType<CajaDeAhorroService['generarLigaDelEstadoDeCuenta']>; revocar?: () => ReturnType<CajaDeAhorroService['revocarLigaDelEstadoDeCuenta']> } = {}) {
  const e = o.e ?? estado();
  const doble = {
    verEstadoDeCuenta: vi.fn(() => of(e)),
    generarLigaDelEstadoDeCuenta: vi.fn(o.generar ?? (() => of(LIGA))),
    revocarLigaDelEstadoDeCuenta: vi.fn(o.revocar ?? (() => of({ hecho: true as const }))),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroEstadoDeCuentaComponent],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({ empleado: 'A1' })), snapshot: { paramMap: convertToParamMap({ empleado: 'A1' }) } } },
      { provide: CajaDeAhorroService, useValue: doble },
      { provide: PermissionsService, useValue: { has: (p: string) => p === Permission.HR_CAJA_AHORRO_PADRON && (o.padron ?? true) } },
    ],
  });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroEstadoDeCuentaComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  const el = fix.nativeElement as HTMLElement;
  return { fix, cmp: fix.componentInstance, doble, el, texto: () => el.textContent ?? '', boton: (id: string) => el.querySelector(`#${id}`) };
}

describe('[CAH.1.6] el estado de cuenta en Servicios al Personal', () => {
  it('pide el estado de cuenta del empleado de la ruta y lo muestra como lo ve el socio', async () => {
    const m = await montar();
    expect(m.doble.verEstadoDeCuenta).toHaveBeenCalledWith('A1');
    expect(m.texto()).toContain('Estado de cuenta de Ana Uno');
    expect(m.texto()).toContain('Llevas ahorrado');
    expect(m.texto()).toContain('$500.00');
    expect(m.texto()).toContain('No tiene una liga viva');
    expect(m.boton('ecr-generar')?.textContent).toContain('Darle su liga');
    expect(m.boton('ecr-revocar')).toBeNull();
  });

  it('⛔ sin la llave del padrón no se ofrece la liga; a quien no es socio, tampoco', async () => {
    expect((await montar({ padron: false })).boton('ecr-generar')).toBeNull();
    const m = await montar({ e: estado({ socio: null }) });
    expect(m.boton('ecr-generar')).toBeNull();
    expect(m.texto()).toContain('No está inscrito: no hay liga que darle.');
  });

  it('⭐ generar muestra la liga UNA vez, con WhatsApp; el doble clic manda una', async () => {
    const r = new Subject<LigaDelEstadoDeCuentaHttp>();
    const m = await montar({ generar: () => r });
    m.cmp.generar();
    m.cmp.generar();
    expect(m.doble.generarLigaDelEstadoDeCuenta).toHaveBeenCalledTimes(1);
    r.next(LIGA); r.complete();
    m.fix.detectChanges();
    expect(m.texto()).toContain(LIGA.url);
    expect(m.texto()).toContain('Esta liga sólo se ve ahora');
    const wa = m.el.querySelector('a.ecr-wa') as HTMLAnchorElement;
    expect(decodeURIComponent(wa.href)).toContain(`Hola Ana Uno. Este es tu estado de cuenta de la caja de ahorro: ${LIGA.url}`);
    expect(m.doble.verEstadoDeCuenta).toHaveBeenCalledTimes(2);
  });

  it('con una liga viva dice cuándo vence y cuántas veces la abrió, y ofrece generar otra o revocarla', async () => {
    const m = await montar({ e: estado({ liga: { venceEl: '2027-01-20T18:00:00.000Z', creadaEl: '2026-12-21T18:00:00.000Z', vecesAbierta: 2, ultimaVez: '2026-12-28T18:00:00.000Z' } }) });
    expect(m.texto()).toContain('vence el 20 de enero de 2027');
    expect(m.texto()).toContain('La ha abierto 2 veces, la última el 28 de diciembre de 2026.');
    expect(m.boton('ecr-generar')?.textContent).toContain('Generar otra liga');
    expect(m.boton('ecr-revocar')).not.toBeNull();
  });

  it('⛔ revocar no sale sin motivo, y manda el motivo limpio una vez', async () => {
    const m = await montar({ e: estado({ liga: { venceEl: '2027-01-20T18:00:00.000Z', creadaEl: '2026-12-21T18:00:00.000Z', vecesAbierta: 0, ultimaVez: null } }) });
    m.cmp.abrirRevocar();
    m.cmp.motivo = 'no';
    m.cmp.revocar();
    expect(m.doble.revocarLigaDelEstadoDeCuenta).not.toHaveBeenCalled();
    m.cmp.motivo = '  perdió su teléfono ';
    m.cmp.revocar();
    m.cmp.revocar();
    expect(m.doble.revocarLigaDelEstadoDeCuenta).toHaveBeenCalledTimes(1);
    expect(m.doble.revocarLigaDelEstadoDeCuenta).toHaveBeenCalledWith('A1', 'perdió su teléfono');
    expect(m.cmp.revocando()).toBe(false);
  });

  it('el error del servidor se dice, y se puede volver a intentar', async () => {
    const m = await montar({ generar: () => throwError(() => new HttpErrorResponse({ status: 422, error: { mensaje: 'A1 no está inscrito en el fondo.' } })) });
    m.cmp.generar();
    m.fix.detectChanges();
    expect(m.texto()).toContain('no está inscrito');
    expect(m.cmp.generando()).toBe(false);
  });

  it('⛔ lo que no es el estado de cuenta (la liga, los botones) no se imprime', async () => {
    const m = await montar();
    expect(m.el.querySelector('.ecr-liga')?.getAttribute('data-print')).toBe('no');
    expect(m.el.querySelector('.surf-page-head')?.getAttribute('data-print')).toBe('no');
    expect(m.el.querySelector('app-caja-de-ahorro-estado-de-cuenta')?.getAttribute('data-print')).toBeNull();
  });
});
