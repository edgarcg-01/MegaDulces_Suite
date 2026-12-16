import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import type { IncomeForecastDay, IncomeForecastResponse, IncomeForecastVersionRow } from '@megadulces/contracts';
import { Permission } from '@megadulces/contracts/authz/permissions';
import { AuthService } from '../../../core/services/auth.service';
import { PresupuestoIngresosComponent } from './presupuesto-ingresos.component';

/**
 * `[PU.22]` La pantalla cuando la versión vigente ya junta dos estimados (oct–dic y ene–abr): arranca en el mes en curso, lo
 * anterior queda a un clic, y las versiones se listan con su regreso. Montos inventados.
 */
const DIA = 86_400_000;
const masDias = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);
/** Semana y día ISO, como los manda el servidor. */
function dia(fecha: string): IncomeForecastDay {
  const d = new Date(`${fecha}T00:00:00Z`);
  const dow = d.getUTCDay() || 7;
  const jueves = new Date(d.getTime() + (4 - dow) * DIA);
  const anio = jueves.getUTCFullYear();
  const semana = Math.ceil(((jueves.getTime() - Date.UTC(anio, 0, 1)) / DIA + 1) / 7);
  return { fecha, dia_semana: dow, semana, semana_anio: anio, inhabil: false, bancos: { estimado: 100, real: null }, caja_general: { estimado: 10, real: null } } as IncomeForecastDay;
}
const version = (o: Partial<IncomeForecastVersionRow>): IncomeForecastVersionRow => ({
  id: 'a', nombre: 'A', status: 'active', desde: '2026-10-01', hasta: '2027-04-30', archivo: null, total: 1, total_tope: 1,
  created_by: 'x', created_at: '2026-12-16T18:00:00.000Z', ultimo_cambio: { by: 'direccion_1', at: '2026-12-17T18:00:00.000Z', note: null }, ...o,
});

describe('[PU.22] PresupuestoIngresosComponent', () => {
  function monta(permisos: Permission[], versiones: IncomeForecastVersionRow[]) {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T18:00:00Z') });
    const permissions = Object.fromEntries(permisos.map((p) => [p, true]));
    TestBed.configureTestingModule({
      imports: [PresupuestoIngresosComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: AuthService, useValue: { user: signal({ permissions }) } }],
    });
    const fixture = TestBed.createComponent(PresupuestoIngresosComponent);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const dias: IncomeForecastDay[] = [];
    for (let f = '2026-10-01'; f <= '2027-04-30'; f = masDias(f, 1)) dias.push(dia(f));
    http.expectOne('/api/finance/budget/income-forecast').flush({
      version: { nombre: 'Estimado', metodo: 'x', desde: '2026-10-01', hasta: '2027-04-30' }, dias, definicion_real: 'x',
      real_hasta: { bancos: null, caja_general: null }, vacia_porque: null,
    } as unknown as IncomeForecastResponse);
    http.expectOne('/api/finance/budget/income-forecast/versions').flush({ borrador: null, versiones, ultimo_descarte: null, sin_tope: null });
    fixture.detectChanges();
    const texto = () => (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
    return { fixture, c: fixture.componentInstance, texto };
  }
  afterEach(() => { vi.useRealTimers(); });

  it('⭐ la tira y las semanas arrancan en el mes en curso; las anteriores, a un clic', () => {
    const { fixture, c, texto } = monta([Permission.PRESUPUESTOS_VER], [version({})]);
    expect(c.kpis().map((k) => k.label)).toEqual(['Por entrar al 30-abr', 'Diciembre 2026', 'Enero 2027', 'Febrero 2027']);
    const semanas = c.semanas().length;
    expect(c.semanasALaVista()[0].desde).toBe('2026-11-30'); // la semana que trae el 1 de diciembre entra completa
    expect(c.semanasALaVista().length).toBe(semanas - c.anteriores());
    expect(texto()).toContain(`Ver semanas anteriores (${c.anteriores()})`);
    c.verTodas.set(true);
    fixture.detectChanges();
    expect(c.semanasALaVista().length).toBe(semanas);
    expect(c.meses().length).toBe(7); // la tabla por mes no esconde ninguno
  });

  it('con una sola versión no hay historial ni botón de subir para quien sólo ve', () => {
    const { texto } = monta([Permission.PRESUPUESTOS_VER], [version({})]);
    expect(texto()).not.toContain('Versiones');
    expect(texto()).not.toContain('Subir estimado');
  });

  it('Finanzas sube; Dirección puede regresar a la anterior', () => {
    const dos = [version({}), version({ id: 'b', nombre: 'B', status: 'replaced', total: 1500, total_tope: 1250, archivo: { nombre: 'b.xlsx', desde: '2026-11-01', hasta: '2026-12-31' } })];
    const f = monta([Permission.PRESUPUESTOS_VER, Permission.PRESUPUESTOS_INGRESOS_SUBIR], dos);
    expect(f.texto()).toContain('Subir estimado');
    expect(f.texto()).toContain('1-nov-2026 al 31-dic-2026: 1,500 con impuestos, parte baja 1,250, «b.xlsx»');
    expect(f.texto()).toContain('semana 49 · 30-nov');
    expect(f.texto()).not.toContain('Regresar a ésta');
    TestBed.resetTestingModule();
    expect(monta([Permission.PRESUPUESTOS_VER, Permission.PRESUPUESTOS_APROBAR], dos).texto()).toContain('Regresar a ésta');
  });
});
