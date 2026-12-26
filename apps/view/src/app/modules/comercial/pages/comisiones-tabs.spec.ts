import { TestBed } from '@angular/core/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { of, throwError } from 'rxjs';
import { routes } from '../../../app.routes';
import { ComercialService } from '../comercial.service';
import { ComercialComisionesComponent } from './comercial-comisiones.component';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { PageTabsComponent, type PageTab } from '../../../shared/components/page-tabs/page-tabs.component';
import { COMISIONES_REGLAS, tabsDeComisiones } from './comisiones-tabs';

/**
 * `[RD.C3.19]` De seis pestañas a tres. Lo que se puede romper al juntar es la PUERTA: una pantalla que ya no
 * es pestaña y a la que nadie llega, o una en la que ninguna pestaña dice dónde estás.
 */
type R = { path?: string; children?: R[] };
const rutasDeComisiones = (rs: R[], base = ''): string[] => rs.flatMap((r) => {
  const url = r.path ? `${base}/${r.path}` : base;
  return [...(/^\/comercial\/comisiones(\/|$)/.test(url) && r.path ? [url] : []), ...rutasDeComisiones(r.children ?? [], url)];
});

@Component({ standalone: true, imports: [PageTabsComponent], template: `<app-page-tabs [tabs]="tabs" variant="underline" />` })
class BarraComponent { tabs: PageTab[] = []; }

describe('[RD.C3.19] las tres pestañas de Comisiones', () => {
  const urls = rutasDeComisiones(routes as R[]);
  afterEach(() => TestBed.resetTestingModule());

  async function prendidas(url: string): Promise<string[]> {
    TestBed.configureTestingModule({ imports: [BarraComponent], providers: [
      provideZonelessChangeDetection(), provideRouter([{ path: '**', children: [] }]),
      { provide: PermissionsService, useValue: { isAdmin: () => true } },
      { provide: AuthService, useValue: { user: () => ({ permissions: {} }) } },
    ] });
    await TestBed.inject(Router).navigateByUrl(url + '?catorcena=x');
    const f = TestBed.createComponent(BarraComponent);
    f.componentInstance.tabs = tabsDeComisiones(url);
    await f.whenStable();
    return [...(f.nativeElement as HTMLElement).querySelectorAll('.ptab.is-active')].map((e) => e.textContent?.trim() ?? '');
  }

  it('son tres y dicen el acto', () => {
    expect(tabsDeComisiones('/comercial/comisiones').map((x) => x.label)).toEqual(['Pagar la catorcena', 'Bono del mes', 'Reglas']);
  });

  it('siguen siendo seis pantallas', () => {
    expect(urls.map((u) => u.replace('/comercial/comisiones', '')).sort()).toEqual(['', '/bonos', '/objetivo', '/quien-cobra', '/solicitudes', '/tabulador']);
  });

  it.each([
    ['/comercial/comisiones', 'Pagar la catorcena'], ['/comercial/comisiones/solicitudes', 'Pagar la catorcena'],
    ['/comercial/comisiones/objetivo', 'Bono del mes'], ['/comercial/comisiones/quien-cobra', 'Reglas'],
    ['/comercial/comisiones/bonos', 'Reglas'], ['/comercial/comisiones/tabulador', 'Reglas'],
  ])('en %s se pinta prendida sólo «%s»', async (url, esperada) => {
    expect(await prendidas(url)).toEqual([esperada]);
  });

  it('desde Solicitudes, la pestaña lleva de regreso a la catorcena', () => {
    expect(tabsDeComisiones('/comercial/comisiones/solicitudes')[0].route).toBe('/comercial/comisiones');
  });

  it('el selector de Reglas llega a las tres', () => {
    expect(COMISIONES_REGLAS.map((x) => x.label)).toEqual(['Quién cobra', 'Bonos', 'Tabulador']);
    for (const x of COMISIONES_REGLAS) expect(urls).toContain(x.route);
  });
});

describe('[RD.C3.19] qué catorcena abre «Pagar la catorcena»', () => {
  const fila = (period_id: string, status: string | null) => ({ period_id, period_no: 1, date_from: '', date_to: '', pay_date: null, run_id: null, status, estado_calculo: 'futura' });
  const montar = (tableros: Record<number, unknown[] | 'falla'>, query: Record<string, string> = {}) => {
    const pedidos: number[] = [];
    const api = new Proxy({}, { get: (_t, m) => (m === 'commissionBoard'
      ? (a: number) => { pedidos.push(a); const b = tableros[a]; return b === 'falla' ? throwError(() => ({ status: 500 })) : of({ periodos: b ?? [], sin_calcular: [] }); }
      : () => of(null)) });
    TestBed.configureTestingModule({ providers: [
      provideZonelessChangeDetection(), MessageService, ConfirmationService,
      { provide: ComercialService, useValue: api },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
    ] });
    TestBed.overrideComponent(ComercialComisionesComponent, { set: { template: '', imports: [] } });
    const c = TestBed.createComponent(ComercialComisionesComponent).componentInstance;
    return { c, pedidos };
  };
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-01-02T16:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  it('el 2 de enero abre la 26, que es del año anterior y es la que se paga', () => {
    const { c } = montar({ 2027: [fila('q1', 'en_curso')], 2026: [fila('q25', 'pagado'), fila('q26', 'borrador')] });
    expect([c.anio(), c.sel()?.period_id]).toEqual([2026, 'q26']);
  });

  it('si el año anterior ya está pagado, se queda en el año en curso', () => {
    const { c } = montar({ 2027: [fila('q1', 'en_curso')], 2026: [fila('q26', 'pagado')] });
    expect([c.anio(), c.sel()?.period_id]).toEqual([2027, 'q1']);
  });

  it('si este año ya hay una por pagar, no mira el anterior', () => {
    const { c, pedidos } = montar({ 2027: [fila('q1', 'borrador')], 2026: [fila('q26', 'borrador')] });
    expect([c.anio(), c.sel()?.period_id, pedidos]).toEqual([2027, 'q1', [2027]]);
  });

  it('si el año anterior no se puede leer, no se pierde el año en curso ni sale un error falso', () => {
    const { c } = montar({ 2027: [fila('q1', 'en_curso')], 2026: 'falla' });
    expect([c.anio(), c.sel()?.period_id, c.err()]).toEqual([2027, 'q1', null]);
  });

  it('escoger 2027 a mano se respeta', () => {
    const { c } = montar({ 2027: [fila('q1', 'en_curso')], 2026: [fila('q26', 'borrador')] });
    c.anio.set(2027); c.cargar();
    expect([c.anio(), c.sel()?.period_id]).toEqual([2027, 'q1']);
  });

  it('al volver de Solicitudes abre la catorcena que se estaba viendo', () => {
    const { c } = montar({ 2026: [fila('q24', 'pagado'), fila('q26', 'borrador')] }, { catorcena: 'q24', anio: '2026' });
    expect([c.anio(), c.sel()?.period_id]).toEqual([2026, 'q24']);
  });
});
