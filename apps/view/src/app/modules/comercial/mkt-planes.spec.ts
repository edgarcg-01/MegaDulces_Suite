import { describe, it, expect } from 'vitest';
import type { PlanEnBandeja } from '@megadulces/contracts';

import {
  agruparBandeja,
  anioDeParam,
  anioQueAbre,
  aDto,
  compararCaptura,
  conDinero,
  fechaCorta,
  firmaDelBorrador,
  leerPesos,
  motivoDelPlan,
  mesesDelPlan,
  pesos,
  pesosParaCampo,
  valorParejo,
  porcentaje,
  renglonNuevo,
  revisarRenglon,
  sumarCentavos,
  totalDelBorrador,
  type RenglonEditable,
} from './mkt-planes';

/**
 * `[PAM.1.7]` R1.3 · C3 — Lo que la pantalla del plan calcula por su cuenta. Los testigos:
 *  - el año del plan va de febrero a enero (D45, ficha R1.3);
 *  - el monto se lee como lo lee el servidor: la tabla de `supplier-plans.reglas.spec.ts` (mismos casos);
 *  - el orden de la bandeja es el de la ficha de pantalla (lo que espera a la jefatura arriba, el más viejo primero).
 */

function fila(p: Partial<RenglonEditable> = {}): RenglonEditable {
  return { key: 'k1', id: null, month: '2027-03-01', enQue: '', activity_id: 'act', channel: 'todos', support_type: 'dinero', description: '', valor: '100', ...p };
}

function plan(id: string, p: Partial<PlanEnBandeja> & { pct?: number | null } = {}): PlanEnBandeja {
  return {
    id,
    supplier: { id: `s-${id}`, code: id.toUpperCase(), name: `Proveedor ${id}` },
    plan_year: 2027,
    status: 'comprometido',
    version: 1,
    committed_at: null,
    committed_by_username: null,
    updated_at: null,
    progress: {
      agreements_signed: 0, agreements_signed_without_amount: 0, agreements_fulfilled: 0, agreements_not_fulfilled: 0,
      signed_pct: p.pct === undefined ? 0 : p.pct, fulfilled_pct: null, lines_active: 1,
    },
    ...p,
  };
}

describe('[PAM.1.7] el año del plan (D45: de febrero a enero)', () => {
  it('diciembre abre el plan que viene; enero y el resto, el del calendario', () => {
    expect(anioQueAbre('2026-12-28')).toBe(2027);
    expect(anioQueAbre('2027-01-05')).toBe(2027);
    expect(anioQueAbre('2027-06-30')).toBe(2027);
    expect(anioQueAbre('2027-11-30')).toBe(2027);
  });

  it('la dirección sólo cambia el año si es uno que el servidor acepta', () => {
    expect(anioDeParam('2028', 2027)).toBe(2028);
    expect(anioDeParam('abc', 2027)).toBe(2027);
    expect(anioDeParam('2027.5', 2027)).toBe(2027);
    expect(anioDeParam('1999', 2027)).toBe(2027);
    expect(anioDeParam(null, 2027)).toBe(2027);
  });

  it('los doce meses van de febrero de ese año a enero del siguiente, como los guarda la base', () => {
    const m = mesesDelPlan(2027);
    expect(m).toHaveLength(12);
    expect(m[0]).toEqual({ value: '2027-02-01', label: 'Febrero 2027' });
    expect(m[10]).toEqual({ value: '2027-12-01', label: 'Diciembre 2027' });
    expect(m[11]).toEqual({ value: '2028-01-01', label: 'Enero 2028' });
  });

  it('la fecha corta no inventa: sin fecha, una raya', () => {
    expect(fechaCorta('2027-03-10')).toBe('10 mar 2027');
    expect(fechaCorta(null)).toBe('—');
  });
});

describe('[PAM.1.7] el monto: la misma lectura que el servidor', () => {
  it('lee lo que lee el servidor (casos de supplier-plans.reglas.spec.ts)', () => {
    expect(leerPesos('12500.00')).toBe(1_250_000n);
    expect(leerPesos('$12,500.5')).toBe(1_250_050n);
    expect(leerPesos(' 1,250,000 ')).toBe(125_000_000n);
  });

  it('no adivina lo que el servidor rechaza', () => {
    expect(leerPesos('1,25')).toBeNull();
    expect(leerPesos('12.345')).toBeNull();
    expect(leerPesos('1e3')).toBeNull();
    expect(leerPesos('')).toBeNull();
    expect(leerPesos(null)).toBeNull();
  });

  it('pinta el dinero con signo de pesos y comas; sin dato, una raya y nunca un cero', () => {
    expect(pesos('1250050')).toBe('$12,500.50');
    expect(pesos(null)).toBe('—');
    expect(pesos(undefined)).toBe('—');
    expect(pesos('0')).toBe('$0.00');
  });

  it('un valor guardado vuelve al campo tal como se teclearía, y se vuelve a leer igual', () => {
    expect(pesosParaCampo('1250050')).toBe('12,500.50');
    expect(pesosParaCampo('125005000')).toBe('1,250,050.00');
    expect(pesosParaCampo('5')).toBe('0.05');
    expect(leerPesos(pesosParaCampo('1250050'))).toBe(1_250_050n);
  });

  it('el porcentaje sin comprometido es una raya', () => {
    expect(porcentaje(null)).toBe('—');
    expect(porcentaje(42.5)).toBe('42.5 %');
  });

  it('la suma de centavos no cuenta lo vacío como cero ni se rompe con lo ilegible', () => {
    expect(sumarCentavos(['100', null, '', '250', 'x'], (c) => c)).toBe(350n);
  });

  it('sólo trae dinero lo que trae el firmado en centavos (quien sólo ve recibe conteos)', () => {
    expect(conDinero({ agreements_signed: 1, agreements_signed_without_amount: 0, agreements_fulfilled: 0, agreements_not_fulfilled: 0, signed_pct: 10, fulfilled_pct: 0 })).toBe(false);
    expect(conDinero({
      agreements_signed: 1, agreements_signed_without_amount: 0, agreements_fulfilled: 0, agreements_not_fulfilled: 0, signed_pct: 10, fulfilled_pct: 0,
      committed_cents: '1000', signed_cents: '100', fulfilled_cents: '0', not_fulfilled_cents: '0',
      agreements_fulfilled_without_amount: 0, agreements_not_fulfilled_without_amount: 0,
    })).toBe(true);
  });
});

describe('[PAM.1.7] la bandeja: primero lo que espera una decisión', () => {
  it('por comprometer, el que lleva más tiempo sin cambios arriba', () => {
    const g = agruparBandeja([
      plan('b', { status: 'borrador', updated_at: '2027-01-20T10:00:00Z' }),
      plan('a', { status: 'borrador', updated_at: '2027-01-05T10:00:00Z' }),
    ]);
    expect(g.porComprometer.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('comprometidos del menor al mayor avance (sin porcentaje, arriba) y al final los cerrados; los cancelados aparte', () => {
    const g = agruparBandeja([
      plan('alto', { pct: 80 }),
      plan('cerrado', { status: 'cerrado', pct: 100 }),
      plan('bajo', { pct: 10 }),
      plan('sinpct', { pct: null }),
      plan('cancelado', { status: 'cancelado', pct: null }),
    ]);
    expect(g.comprometidos.map((p) => p.id)).toEqual(['sinpct', 'bajo', 'alto', 'cerrado']);
    expect(g.cancelados.map((p) => p.id)).toEqual(['cancelado']);
    expect(g.porComprometer).toEqual([]);
  });
});

describe('[PAM.1.7] la captura del borrador', () => {
  it('un renglón nuevo propone lo del renglón de arriba; el primero arranca en febrero, todos los canales, en dinero', () => {
    const primero = renglonNuevo(2027, null);
    expect([primero.month, primero.channel, primero.support_type, primero.valor, primero.id]).toEqual(['2027-02-01', 'todos', 'dinero', '', null]);
    const arriba = fila({ month: '2027-05-01', enQue: 'temporada:t1', activity_id: 'a9', channel: 'mayoreo', support_type: 'producto', description: 'Cajas', valor: '900' });
    const nuevo = renglonNuevo(2027, arriba);
    expect([nuevo.month, nuevo.enQue, nuevo.activity_id, nuevo.channel, nuevo.support_type]).toEqual(['2027-05-01', 'temporada:t1', 'a9', 'mayoreo', 'producto']);
    // La descripción y el valor los pone la persona.
    expect([nuevo.description, nuevo.valor]).toEqual(['', '']);
    expect(nuevo.key).not.toBe(arriba.key);
  });

  it('lo que se manda separa temporada de campaña y no inventa vacíos', () => {
    expect(aDto(fila({ enQue: 'temporada:t1', description: '  ', valor: ' 12,500 ' }))).toEqual({
      id: null, month: '2027-03-01', season_id: 't1', campaign_id: null, activity_id: 'act', channel: 'todos',
      support_type: 'dinero', description: null, amount_mxn_before_vat: '12,500',
    });
    expect(aDto(fila({ enQue: 'campana:c1' }))).toMatchObject({ season_id: null, campaign_id: 'c1' });
    expect(aDto(fila({ enQue: '' }))).toMatchObject({ season_id: null, campaign_id: null });
  });

  it('avisa lo que falta, en palabras, antes de mandar', () => {
    expect(revisarRenglon(fila())).toBeNull();
    expect(revisarRenglon(fila({ activity_id: '' }))).toBe('Elige la activación.');
    expect(revisarRenglon(fila({ support_type: 'producto', description: '' }))).toBe('Describe el producto que da el proveedor.');
    expect(revisarRenglon(fila({ valor: '' }))).toBe('Pon el valor en pesos, sin IVA.');
    expect(revisarRenglon(fila({ valor: '1,25' }))).toBe('El valor es un monto en pesos, por ejemplo 12500.00.');
    expect(revisarRenglon(fila({ valor: '0' }))).toBe('El valor tiene que ser mayor que cero.');
  });

  it('el total suma lo que se entiende y cuenta aparte lo que todavía no tiene valor', () => {
    expect(totalDelBorrador([fila({ valor: '100' }), fila({ valor: '$1,000.50' }), fila({ valor: '' }), fila({ valor: '1,25' })]))
      .toEqual({ centavos: 110_050n, sinValor: 2 });
  });

  it('cambios sin guardar: ni la llave de la fila ni el orden cuentan; un valor distinto sí', () => {
    const a = fila({ key: 'x', id: 'l1', valor: '100' });
    const b = fila({ key: 'y', id: 'l2', month: '2027-04-01', valor: '200' });
    expect(firmaDelBorrador([a, b])).toBe(firmaDelBorrador([{ ...b, key: 'otra' }, a]));
    expect(firmaDelBorrador([a, b])).not.toBe(firmaDelBorrador([a, { ...b, valor: '201' }]));
    expect(firmaDelBorrador([a, b])).not.toBe(firmaDelBorrador([a]));
    // Escrito de otra forma, el mismo monto no es un cambio.
    expect(firmaDelBorrador([a, b])).toBe(firmaDelBorrador([{ ...a, valor: '$100.00' }, { ...b, valor: '200.00' }]));
  });

  it('al salir del campo, el monto queda escrito como lo guardado; lo que no se entiende se queda como está', () => {
    expect(valorParejo('1250')).toBe('1,250.00');
    expect(valorParejo('$ 12500.5')).toBe('12,500.50');
    expect(valorParejo('1,25')).toBe('1,25');
    expect(valorParejo('')).toBe('');
  });

  it('ordenar por valor compara montos, no texto (9,000 va antes que 12,500)', () => {
    const chico = fila({ valor: '9000' });
    const grande = fila({ valor: '12,500.00' });
    expect(compararCaptura(chico, grande, 'valor')).toBeLessThan(0);
    expect(compararCaptura(grande, chico, 'valor')).toBeGreaterThan(0);
    // Lo que no se entiende queda antes que cualquier monto.
    expect(compararCaptura(fila({ valor: '' }), chico, 'valor')).toBeLessThan(0);
    expect(compararCaptura(fila({ month: '2027-02-01' }), fila({ month: '2028-01-01' }), 'month')).toBeLessThan(0);
  });
});

describe('[PAM.1.7] el motivo de un error dice algo cierto para Mercadotecnia', () => {
  it('en el 403 nombra el permiso de este módulo, no el de inventario', () => {
    expect(motivoDelPlan({ status: 403 }, 'marcar el plan comprometido'))
      .toBe('Tu usuario no tiene permiso para marcar el plan comprometido. Pídele a un administrador el permiso de Planes de proveedor.');
  });

  it('sin respuesta no habla de la bodega', () => {
    const m = motivoDelPlan({ status: 0 }, 'cargar los planes');
    expect(m).toBe('No hubo respuesta del servidor al cargar los planes. Revisa la conexión y vuelve a intentar.');
    expect(m).not.toMatch(/bodega|WiFi/);
  });

  it('el resto es la frase del servidor (la del choque de versión, tal cual)', () => {
    const frase = 'Otra persona cambió este plan mientras lo capturabas: recarga para ver lo último.';
    expect(motivoDelPlan({ status: 409, error: { message: frase } }, 'guardar el borrador')).toBe(frase);
  });
});
