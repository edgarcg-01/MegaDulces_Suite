import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { comisionDeLaGuia, filasDeGuias, filtrarGuias, resumenDeGuias } from './logistica-guides.logic';
import { LogisticaGuidesComponent } from './logistica-guides.component';
import type { DeliveryGuide } from '../logistica.service';

/**
 * `[EMB.MAS-AYUDANTES]` Guías de entrega con más de dos ayudantes: la columna Ayudantes los lleva a todos, en
 * orden; la comisión de la guía (y la de la tarjeta) suma la de cada uno; el buscador y el filtro por persona
 * también encuentran a los del 3 en adelante.
 *
 * Personas y montos inventados. Esperado de la regla, calculado aparte: chofer $180 + cuatro ayudantes × $120 = $660.
 */
const CHOFERES = [
  { id: 'p1', full_name: 'CHOFER PRUEBA' },
  { id: 'p2', full_name: 'Persona Dos' },
  { id: 'p3', full_name: 'Persona Tres' },
  { id: 'p4', full_name: 'Persona Cuatro' },
  { id: 'p5', full_name: 'Persona Cinco' },
];

/** Como la manda el servidor: montos de columna en texto, `extra_helpers` como jsonb ya leído. */
const guia = (o: Record<string, unknown>): DeliveryGuide => ({
  id: 'g', number: 'GUIA-2026-00101', shipment_id: 's', type: 'entrega', status: 'pendiente',
  driver_id: 'p1', helper1_id: null, helper2_id: null,
  departure_time: '06:00:00', arrival_time: '16:00:00', overnight: false,
  driver_commission: '0.00', helper1_commission: '0.00', helper2_commission: '0.00', per_diem_total: '0.00',
  ...o,
} as unknown as DeliveryGuide);

const CON_EXTRAS = guia({
  id: 'g1', number: 'GUIA-2026-00101', helper1_id: 'p2', helper2_id: 'p3',
  driver_commission: '180.00', helper1_commission: '120.00', helper2_commission: '120.00',
  extra_helpers: [{ driver_id: 'p4', commission: 120 }, { driver_id: 'p5', commission: 120 }],
});
const SIN_EXTRAS = guia({
  id: 'g2', number: 'GUIA-2026-00102', helper1_id: 'p2',
  driver_commission: '180.00', helper1_commission: '120.00',
});

describe('[EMB.MAS-AYUDANTES] comisionDeLaGuia y las filas de la lista', () => {
  it('la comisión de la guía suma la de cada ayudante extra', () => {
    expect(comisionDeLaGuia(CON_EXTRAS)).toBe(660);
  });

  it('la fila trae a todos los ayudantes en orden, con su nombre; la comisión y la tarjeta los suman', () => {
    const [f] = filasDeGuias([CON_EXTRAS], CHOFERES);
    expect(f.ayudantes).toEqual([
      { driver_id: 'p2', name: 'Persona Dos' }, { driver_id: 'p3', name: 'Persona Tres' },
      { driver_id: 'p4', name: 'Persona Cuatro' }, { driver_id: 'p5', name: 'Persona Cinco' },
    ]);
    expect(f.comision).toBe(660);
    expect(resumenDeGuias(filasDeGuias([CON_EXTRAS, SIN_EXTRAS], CHOFERES)).comisiones).toBe(960);
  });

  it('el buscador y el filtro por persona encuentran a un ayudante extra', () => {
    const filas = filasDeGuias([CON_EXTRAS, SIN_EXTRAS], CHOFERES);
    const de = (q: string, persona: string | null = null) => filtrarGuias(filas, { q, estado: null, persona }).map((g) => g.number);
    expect(de('cinco')).toEqual(['GUIA-2026-00101']);
    expect(de('', 'p5')).toEqual(['GUIA-2026-00101']);
    expect(de('', 'p2')).toEqual(['GUIA-2026-00101', 'GUIA-2026-00102']);
  });

  it('NEGATIVA: la guía incompleta con extras no suma $0: sigue sin calcular', () => {
    const [f] = filasDeGuias([{ ...CON_EXTRAS, departure_time: null }], CHOFERES);
    expect(f.comision).toBeNull();
    expect(f.ayudantes).toHaveLength(4);
  });

  it('CONTROL: sin extras la fila es la de siempre', () => {
    const [f] = filasDeGuias([SIN_EXTRAS], CHOFERES);
    expect(f.ayudantes).toEqual([{ driver_id: 'p2', name: 'Persona Dos' }]);
    expect(f.comision).toBe(300);
  });
});

describe('[EMB.MAS-AYUDANTES] LogisticaGuidesComponent — la columna Ayudantes', () => {
  function montar(guias: DeliveryGuide[]) {
    TestBed.configureTestingModule({
      imports: [LogisticaGuidesComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const f = TestBed.createComponent(LogisticaGuidesComponent);
    const http = TestBed.inject(HttpTestingController);
    f.detectChanges();
    http.expectOne((r) => /\/fleet\/drivers/.test(r.url)).flush(CHOFERES.map((c) => ({ ...c, active: true, roles: ['ayudante'] })));
    http.expectOne((r) => /\/guides$/.test(r.url)).flush(guias);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const ayudantes = [...el.querySelectorAll('p-table tbody td.helpers')].map((td) => td.textContent!.replace(/\s+/g, ' ').trim());
    return { el, ayudantes };
  }

  it('pinta a todos los ayudantes de la guía, del 1 al 4, separados por «·», y la comisión con los extras', () => {
    const { el, ayudantes } = montar([CON_EXTRAS, SIN_EXTRAS]);
    expect(ayudantes).toEqual(['Persona Dos · Persona Tres · Persona Cuatro · Persona Cinco', 'Persona Dos']);
    expect(el.querySelector('p-table tbody tr')!.textContent).toContain('$660.00');
  });

  it('CONTROL: una guía sin ayudantes dice «—»', () => {
    const { ayudantes } = montar([guia({ id: 'g3', number: 'GUIA-2026-00103' })]);
    expect(ayudantes).toEqual(['—']);
  });
});
