import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, throwError } from 'rxjs';
import type { ReferenciasDeDepositoDto } from '@megadulces/contracts';

import { TiendaDepositoComponent } from './tienda-deposito.component';
import { EfectivoTiendaApi } from '../../finanzas/efectivo-tienda.service';
import { AuthService } from '../../../core/services/auth.service';

/**
 * `[CB.132.3]` — **La pantalla del depósito.** Lo que cuidan estas pruebas es justo lo que ninguna compuerta mide:
 *   - que NO se proponga el día en curso, cuyo efectivo todavía no se contó (depositaría contra el corte equivocado);
 *   - que la tienda del usuario se resuelva sin un clic;
 *   - que un día sin efectivo contado no se pinte como $0.00 (regla 19 de la hoja).
 */

const dia = (sucursal: string, dia_venta: string, referencia: string, efectivo: number | null, cortes = 3, sinCerrar = 0) =>
  ({ sucursal, dia_venta, referencia, efectivo_con_impuestos: efectivo, cortes, cortes_sin_cerrar: sinCerrar });

const RESPUESTA: ReferenciasDeDepositoDto = {
  dias: [
    dia('06', '2026-12-26', '0612267', null, 4, 4),       // hoy: sin cerrar
    dia('06', '2026-12-24', '0612242', 174075.92),
    dia('06', '2026-12-23', '0612234', 345348.53, 4),
  ],
  sucursales: ['06'],
  ventana_dias: 7,
  arqueo_hasta: '2026-12-24',
};

function montar(opts: { respuesta?: ReferenciasDeDepositoDto; sucursalDelUsuario?: string; falla?: boolean } = {}) {
  const api = {
    pedidas: [] as (string | undefined)[],
    referencias(s?: string) {
      api.pedidas.push(s);
      return opts.falla ? throwError(() => ({ status: 500 })) : of(opts.respuesta ?? RESPUESTA);
    },
  };
  TestBed.configureTestingModule({
    imports: [TiendaDepositoComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: EfectivoTiendaApi, useValue: api },
      { provide: AuthService, useValue: { user: () => ({ warehouse_code: opts.sucursalDelUsuario ?? '06', role_name: 'encargado_tienda', permissions: {} }) } },
    ],
  });
  const fixture = TestBed.createComponent(TiendaDepositoComponent);
  fixture.detectChanges();
  return { fixture, cmp: fixture.componentInstance, api, html: () => (fixture.nativeElement as HTMLElement).textContent ?? '' };
}

describe('[CB.132.3] /tienda/deposito', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('⛔ propone el último día CON efectivo contado, no el día en curso', () => {
    const { cmp } = montar();
    // El 26 es el más nuevo, pero su arqueo no cerró: depositar con su número aplicaría al corte equivocado.
    expect(cmp.propuesto()?.dia_venta).toBe('2026-12-24');
    expect(cmp.propuesto()?.referencia).toBe('0612242');
    // Y el día en curso no desaparece: queda abajo, a un toque, DESPUÉS de lo que ya se puede depositar.
    expect(cmp.otros().map((d) => d.dia_venta)).toEqual(['2026-12-23', '2026-12-26']);
  });

  it('la tienda del usuario se resuelve sin un clic, y no se le ofrece elegirla', () => {
    const { cmp, api } = montar({ sucursalDelUsuario: '06' });
    expect(api.pedidas).toEqual(['06']);
    expect(cmp.variasSucursales()).toBe(false);
  });

  it('con alcance de varias tiendas sí se puede elegir, y se abre en la primera', () => {
    const { cmp } = montar({
      sucursalDelUsuario: '',
      respuesta: { ...RESPUESTA, dias: [dia('01', '2026-12-24', '0112243', 640106.54), dia('08', '2026-12-24', '0812248', 341998.47)], sucursales: ['01', '08'] },
    });
    expect(cmp.variasSucursales()).toBe(true);
    expect(cmp.sucursal()).toBe('01');
    expect(cmp.propuesto()?.referencia).toBe('0112243');
    // La tienda se NOMBRA, nunca se numera (hoja, regla 17).
    expect(cmp.opcionesSucursal().map((o) => o.label)).not.toContain('01');
    expect(cmp.opcionesSucursal()[0].label.length).toBeGreaterThan(2);
  });

  it('⛔ el día sin efectivo contado se declara, y en ninguna parte se pinta como cero', () => {
    const { cmp, html, fixture } = montar();
    cmp.elegirDia('2026-12-26');
    fixture.detectChanges();
    expect(cmp.propuesto()?.efectivo_con_impuestos).toBeNull();
    expect(html()).not.toContain('$0.00');
  });

  it('el monto dice su base: con impuestos', () => {
    const { html } = montar();
    expect(html()).toContain('con impuestos');
    expect(html()).toContain('174,075.92');
  });

  it('elegir otro día cambia el número que se ofrece', () => {
    const { cmp } = montar();
    cmp.elegirDia('2026-12-23');
    expect(cmp.propuesto()?.referencia).toBe('0612234');
    expect(cmp.otros().map((d) => d.dia_venta)).toEqual(['2026-12-24', '2026-12-26']);
  });

  it('el día se dice como lo diría una persona: «hoy», «ayer», y sin la coma de la fecha automática', () => {
    const { cmp } = montar();
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
    expect(cmp.fechaCorta(hoy)).toBe('hoy');
    expect(cmp.cuando(hoy)).toBe('Venta de hoy'); // nunca «Venta del hoy»
    expect(cmp.cuando('2026-12-24')).toBe('Venta del jueves 24 de diciembre');
    expect(cmp.cuando('2026-12-24')).not.toContain(',');
  });

  it('cuando no se pudo leer, lo dice sin pintar una lista vacía como «sin ventas»', () => {
    const { cmp } = montar({ falla: true });
    expect(cmp.error()).toBeTruthy();
    expect(cmp.dias()).toEqual([]);
  });

  it('el número se lee dígito a dígito para quien usa lector de pantalla', () => {
    const { cmp } = montar();
    expect(cmp.leerDigitos('0612242')).toBe('Referencia 0 6 1 2 2 4 2');
  });
});
