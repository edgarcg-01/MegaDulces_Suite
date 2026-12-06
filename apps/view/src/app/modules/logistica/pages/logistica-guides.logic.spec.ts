import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  comisionDeLaGuia, etiquetaPersona, filasDeGuias, filtrarGuias, pieDeComisiones, resumenDeGuias,
} from './logistica-guides.logic';
import type { DeliveryGuide } from '../logistica.service';

/**
 * `[FCO.R.2]` **Guías de entrega suma las comisiones como número.**
 *
 * Medido el 2026-12-04 en prod: los montos de `logistics.delivery_guides` llegan como texto
 * (`"180.00"`), y la pantalla los pegaba: GUIA-2026-00011 = «180.00120.000.00», con el formato de
 * moneda tronando. 14 guías, 8 incompletas, $1,080.00 de comisiones en las completas.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales. Nombres inventados.
 */
const CHOFER = 'aaaaaaaa-0000-4000-8000-000000000001';
const AYUDANTE = 'aaaaaaaa-0000-4000-8000-000000000002';
const CHOFERES = [
  { id: CHOFER, full_name: 'Ramón Peña' },
  { id: AYUDANTE, full_name: 'Luis Ávila' },
];

/** La guía como la manda HOY el servidor sin el arreglo: montos en texto. */
const guia = (o: Record<string, unknown>): DeliveryGuide => ({
  id: 'g', number: 'GUIA-2026-00001', shipment_id: 's', type: 'entrega', status: 'pendiente',
  driver_id: CHOFER, helper1_id: null, helper2_id: null,
  departure_time: '08:46:00', arrival_time: '10:00:00', overnight: false,
  driver_commission: '0.00', helper1_commission: '0.00', helper2_commission: '0.00', per_diem_total: '0.00',
  ...o,
} as unknown as DeliveryGuide);

const G11 = guia({
  id: 'g11', number: 'GUIA-2026-00011', helper1_id: AYUDANTE,
  driver_commission: '180.00', helper1_commission: '120.00', helper2_commission: '0.00',
});
const INCOMPLETA = guia({ id: 'g12', number: 'GUIA-2026-00012', driver_id: null, departure_time: null });

describe('comisionDeLaGuia', () => {
  it('GUIA-2026-00011: 180.00 + 120.00 + 0.00 = 300, aunque lleguen como texto', () => {
    expect(comisionDeLaGuia(G11)).toBe(300);
  });
  it('suma en centavos: no arrastra el error de coma flotante', () => {
    expect(comisionDeLaGuia(guia({ driver_commission: 0.1, helper1_commission: 0.2 }))).toBe(0.3);
  });
});

describe('filasDeGuias', () => {
  it('la guía incompleta no tiene comisión ni viáticos: null, nunca 0', () => {
    const [f] = filasDeGuias([INCOMPLETA], CHOFERES);
    expect(f.incompleta).toBe(true);
    expect(f.comision).toBeNull();
    expect(f.viaticos).toBeNull();
  });
  it('los nombres salen de los choferes que ya llegaron, y se completan cuando llegan', () => {
    expect(filasDeGuias([G11], [])[0].driver_name).toBeNull();
    const [f] = filasDeGuias([G11], CHOFERES);
    expect(f.driver_name).toBe('Ramón Peña');
    expect(f.helper1_name).toBe('Luis Ávila');
    expect(f.comision).toBe(300);
    expect(f.viaticos).toBe(0);
  });
});

describe('etiquetaPersona — «—» es sólo «no hay nadie»', () => {
  it('con nombre, el nombre', () => {
    expect(etiquetaPersona(CHOFER, 'Ramón Peña', 'listos')).toBe('Ramón Peña');
  });
  it('sin persona asignada, «—»', () => {
    expect(etiquetaPersona(null, null, 'listos')).toBe('—');
    expect(etiquetaPersona(null, null, 'error')).toBe('—');
  });
  it('con persona y sin su nombre: lo dice, no parece vacía', () => {
    expect(etiquetaPersona(CHOFER, null, 'cargando')).toBe('…');
    expect(etiquetaPersona(CHOFER, null, 'error')).toBe('sin nombre');
    expect(etiquetaPersona(CHOFER, null, 'listos')).toBe('sin nombre');
  });
});

describe('resumenDeGuias y su pie', () => {
  it('suma sólo las guías completas y dice cuántas faltan', () => {
    const r = resumenDeGuias(filasDeGuias([G11, INCOMPLETA], CHOFERES));
    expect(r).toMatchObject({ total: 2, pendientes: 2, completas: 1, incompletas: 1, comisiones: 300 });
    expect(pieDeComisiones(r)).toBe('De 1 guía completa; 1 incompleta sin calcular.');
  });
  it('sin una sola guía completa, la cifra es null (la tarjeta dice «Sin calcular»)', () => {
    const r = resumenDeGuias(filasDeGuias([INCOMPLETA], CHOFERES));
    expect(r.comisiones).toBeNull();
    expect(pieDeComisiones(r)).toBe('Ninguna de las 1 guías está completa: falta el chofer o el horario.');
  });
  it('sin guías no hay suma', () => {
    expect(resumenDeGuias([]).comisiones).toBeNull();
    expect(pieDeComisiones(resumenDeGuias([]))).toBe('Sin guías registradas.');
  });
});

describe('filtrarGuias', () => {
  const filas = filasDeGuias([G11, INCOMPLETA], CHOFERES);
  const f = (q: string, extra = {}) => filtrarGuias(filas, { q, estado: null, persona: null, ...extra }).map((g) => g.number);
  it('busca por guía y por nombre, sin acentos y en cualquier orden', () => {
    expect(f('00011')).toEqual(['GUIA-2026-00011']);
    expect(f('avila')).toEqual(['GUIA-2026-00011']);
    expect(f('pena ramon')).toEqual(['GUIA-2026-00011']);
    expect(f('')).toEqual(['GUIA-2026-00011', 'GUIA-2026-00012']);
  });
  it('filtra por estado y por persona en cualquiera de los tres puestos', () => {
    expect(f('', { estado: 'entregada' })).toEqual([]);
    expect(f('', { persona: AYUDANTE })).toEqual(['GUIA-2026-00011']);
  });
});

describe('las plantillas', () => {
  const guias = readFileSync(join(__dirname, 'logistica-guides.component.ts'), 'utf8');
  const detalle = readFileSync(join(__dirname, 'logistica-shipment-detail.component.ts'), 'utf8');

  it('Guías: ya no suma con +, usa la fila calculada, y declara lo incompleto', () => {
    expect(guias).not.toMatch(/total_commissions/);
    expect(guias).not.toMatch(/driver_commission\s*\|\|\s*0\)\s*\+/);
    expect(guias).toMatch(/g\.comision \| currency/);
    expect(guias).toMatch(/sin calcular/);
  });
  it('Guías: el buscador y los filtros son señales (un campo suelto no recalcula la lista)', () => {
    expect(guias).toMatch(/\(ngModelChange\)="busqueda\.set\(\$event\)"/);
    expect(guias).not.toMatch(/\[\(ngModel\)\]="search"/);
    expect(guias).toMatch(/<app-load-state/);
  });
  it('Detalle del embarque: la comisión de la guía tampoco se suma con +', () => {
    expect(detalle).not.toMatch(/g\.driver_commission \+ g\.helper1_commission/);
    expect(detalle).toMatch(/comisionDe\(g\) \| currency/);
  });
});
