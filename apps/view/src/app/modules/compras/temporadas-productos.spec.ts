import type { CandidatosTemporada } from '@megadulces/contracts';
import {
  avisosAlConfirmar, avisosAlDescartar, baseDeDecision, cuentasDeProductos, decididosEn, filasDeProductos, filtrarFilas, seleccionQueSeVe, seMideEl, textoCayo, textoLlego,
  textoPorque, totalVenta,
} from './temporadas-productos';

/**
 * `[PQ.99.1]` Una temporada-año armada a mano. Los valores esperados se cuentan a mano sobre ESTE ejemplo, no se
 * sacan del código: 4 propuestos (2 por decidir, 1 confirmado, 1 descartado) y 4 decididos fuera de la propuesta
 * (3 confirmados, 1 descartado; uno sin dato de venta, como llega de una API anterior).
 */
const C: CandidatosTemporada = {
  season_date_id: 'sd', season_id: 's', temporada: 'Navidad y posadas', year: 2026, sale_from: '2026-10-20', sale_to: '2026-12-24',
  fechas_status: 'confirmada', meses: { desde: '2026-11', hasta: '2026-12' }, ventana_cerrada: false,
  base: { meses: 12, completa: true }, calculado_at: '2026-12-17T12:00:00.000Z', venta_al: '2026-12-17T12:24:00.000Z',
  candidatos: [
    { sku: 'P1', nombre: 'P UNO', venta_temporada: 300, venta_12m: 400, concentracion: 0.75, venta_mes_siguiente: 0, cayo_despues: null, por_nombre: true, decision: null, decidido_at: null },
    { sku: 'P2', nombre: 'P DOS', venta_temporada: 900, venta_12m: 900, concentracion: 1, venta_mes_siguiente: 0, cayo_despues: true, por_nombre: true, decision: 'confirmada', decidido_at: '2026-11-23T00:00:00.000Z' },
    { sku: 'P3', nombre: 'P TRES', venta_temporada: 100, venta_12m: 100, concentracion: 1, venta_mes_siguiente: 0, cayo_despues: true, por_nombre: false, decision: 'descartada', decidido_at: '2026-11-23T00:00:00.000Z' },
    { sku: 'P4', nombre: 'P CUATRO', venta_temporada: 500, venta_12m: 600, concentracion: 0.83, venta_mes_siguiente: 0, cayo_despues: null, por_nombre: true, decision: null, decidido_at: null },
  ],
  fuera_de_propuesta: [
    { sku: 'F1', nombre: 'F UNO', decision: 'confirmada', origin: 'propuesta_del_sistema', venta_temporada: 0, venta_12m: null, concentracion: null, venta_mes_siguiente: null, cayo_despues: null, por_nombre: null, motivo: 'sin_venta' },
    { sku: 'F2', nombre: 'F DOS', decision: 'confirmada', origin: 'manual', venta_temporada: 4000, venta_12m: 4000, concentracion: 1, venta_mes_siguiente: 0, cayo_despues: null, por_nombre: true, motivo: 'venta_baja' },
    { sku: 'F3', nombre: 'F TRES', decision: 'descartada', origin: 'propuesta_del_sistema', venta_temporada: 2000, venta_12m: 9000, concentracion: 0.22, venta_mes_siguiente: 500, cayo_despues: null, por_nombre: false, motivo: 'todo_el_anio' },
    { sku: 'F4', nombre: null, decision: 'confirmada', origin: 'propuesta_del_sistema' },
  ],
  resumen: { propuestos: 4, confirmados: 1, descartados: 1, por_decidir: 2 },
};

describe('filasDeProductos (D2: una sola tabla)', () => {
  it('junta la propuesta y lo decidido fuera de ella: por decidir primero, después de más a menos venta, sin dato al final', () => {
    expect(filasDeProductos(C).map((f) => f.sku)).toEqual(['P4', 'P1', 'F2', 'P2', 'F1', 'F4', 'F3', 'P3']);
  });
  it('cómo llegó: la propuesta, lo decidido antes y lo agregado a mano', () => {
    const f = filasDeProductos(C);
    expect(f.filter((x) => x.llego === 'propuesta').map((x) => x.sku).sort()).toEqual(['P1', 'P2', 'P3', 'P4']);
    expect(f.find((x) => x.sku === 'F2')?.llego).toBe('manual');
    expect(f.find((x) => x.sku === 'F1')?.llego).toBe('antes');
  });
  it('lo que llega sin dato de venta queda en null, nunca en cero', () => {
    const f4 = filasDeProductos(C).find((x) => x.sku === 'F4');
    expect(f4?.venta_temporada).toBeNull();
    expect(f4?.concentracion).toBeNull();
    expect(f4?.motivo).toBeNull();
  });
  it('sin datos, nada', () => {
    expect(filasDeProductos(null)).toEqual([]);
  });
});

describe('cuentasDeProductos (D1: la tira cuenta todo lo que aplica a este año)', () => {
  it('confirmados = los de la propuesta más los decididos fuera de ella', () => {
    expect(cuentasDeProductos(filasDeProductos(C))).toEqual({
      propuestos: 4, porDecidir: 2,
      confirmados: 4, confirmadosPropuesta: 1, confirmadosFuera: 3,
      descartados: 2, descartadosPropuesta: 1, descartadosFuera: 1,
    });
  });
  it('no es el resumen de la propuesta que manda el servidor (ése cuenta 1 confirmado)', () => {
    expect(cuentasDeProductos(filasDeProductos(C)).confirmados).not.toBe(C.resumen.confirmados);
  });
});

describe('cuándo se mide «cayó después»', () => {
  it('el día 1 del segundo mes después del último de la ventana, también al cruzar el año', () => {
    expect(seMideEl('2026-12')).toBe('1 feb');
    expect(seMideEl('2026-11')).toBe('1 ene');
    expect(seMideEl('2026-10')).toBe('1 dic');
    expect(seMideEl(null)).toBe('—');
  });
  it('la celda dice Sí, No o cuándo se mide; nunca «sin medir»', () => {
    expect(textoCayo(true, '2026-12')).toBe('Sí');
    expect(textoCayo(false, '2026-12')).toBe('No');
    expect(textoCayo(null, '2026-12')).toBe('Se mide el 1 feb');
  });
});

describe('textoPorque (D3: el motivo en la fila)', () => {
  const f = (sku: string) => filasDeProductos(C).find((x) => x.sku === sku)!;
  it('lo propuesto dice por qué lo propone la venta', () => {
    expect(textoPorque(f('P1'))).toBe('por su nombre');
    expect(textoPorque(f('P2'))).toBe('por su nombre y cayó después');
    expect(textoPorque(f('P3'))).toBe('cayó después');
  });
  it('lo de fuera dice por qué no entra', () => {
    expect(textoPorque(f('F1'))).toBe('no propuesto: sin venta en los meses de la temporada');
    expect(textoPorque(f('F2'))).toBe('no propuesto: vendió menos de $5,000');
    expect(textoPorque(f('F3'))).toBe('no propuesto: se vende todo el año');
    expect(textoPorque(f('F4'))).toBe('—');
  });
  it('sin señal: cuándo se mide si el mes siguiente no ha cerrado, o que no cayó', () => {
    const base = f('F3');
    expect(textoPorque({ ...base, motivo: 'sin_senal', cayo_despues: null })).toBe('no propuesto: sin palabra de la temporada');
    expect(textoPorque({ ...base, motivo: 'sin_senal', cayo_despues: false })).toBe('no propuesto: sin palabra de la temporada y no cayó después');
  });
  it('cómo llegó, en palabras', () => {
    expect([textoLlego('propuesta'), textoLlego('antes'), textoLlego('manual')]).toEqual(['Lo propone la venta', 'Decidido antes', 'Agregado a mano']);
  });
});

describe('filtro y total al pie (contrato T.2)', () => {
  const todas = filasDeProductos(C);
  const siempre = () => true;
  it('«Los propone la venta» y «Decididos antes» parten las filas sin perder ninguna', () => {
    const p = filtrarFilas(todas, 'propuesta', siempre);
    const a = filtrarFilas(todas, 'antes', siempre);
    expect(p.length).toBe(4);
    expect(a.map((x) => x.sku).sort()).toEqual(['F1', 'F2', 'F3', 'F4']);
    expect(p.length + a.length).toBe(filtrarFilas(todas, 'todos', siempre).length);
  });
  it('la búsqueda se aplica junto con el filtro', () => {
    expect(filtrarFilas(todas, 'antes', (x) => x.sku === 'F2').map((x) => x.sku)).toEqual(['F2']);
    expect(filtrarFilas(todas, 'propuesta', (x) => x.sku === 'F2')).toEqual([]);
  });
  it('el total suma lo que se ve y cuenta aparte lo que no tiene dato', () => {
    expect(totalVenta(todas)).toEqual({ total: 7800, sinDato: 1 });
    expect(totalVenta(filtrarFilas(todas, 'propuesta', siempre))).toEqual({ total: 1800, sinDato: 0 });
  });
  it('si ninguna fila que se ve tiene dato, el total es «—» (null), no $0', () => {
    const f4 = todas.find((x) => x.sku === 'F4')!;
    expect(totalVenta([f4, { ...f4, sku: 'F5' }])).toEqual({ total: null, sinDato: 2 });
    expect(totalVenta(filtrarFilas(todas, 'antes', (x) => x.sku === 'F4'))).toEqual({ total: null, sinDato: 1 });
  });
  it('una fila que vendió $0 sí es dato: el total es 0, no «—»', () => {
    expect(totalVenta(filtrarFilas(todas, 'antes', (x) => x.sku === 'F1'))).toEqual({ total: 0, sinDato: 0 });
  });
  it('suma en centavos: 0.1 + 0.2 da 0.3', () => {
    const f = todas[0];
    expect(totalVenta([{ ...f, venta_temporada: 0.1 }, { ...f, venta_temporada: 0.2 }]).total).toBe(0.3);
  });
});

describe('el lote (ley 13: no pisa a ciegas)', () => {
  const todas = filasDeProductos(C);
  const sku = (x: string) => todas.find((f) => f.sku === x)!;
  const sel = [sku('P1'), sku('P2'), sku('F3'), sku('F1')];
  it('viaja sólo lo seleccionado que se ve: lo que el filtro esconde no se manda', () => {
    const visibles = filtrarFilas(todas, 'propuesta', () => true);
    expect(seleccionQueSeVe(sel, visibles).map((f) => f.sku)).toEqual(['P1', 'P2']);
    expect(seleccionQueSeVe(sel, todas).map((f) => f.sku)).toEqual(['P1', 'P2', 'F3', 'F1']);
  });
  it('cuenta lo seleccionado que ya tenía decisión, para decirlo antes de pisarlo', () => {
    expect(decididosEn(sel)).toEqual({ confirmados: 2, descartados: 1 });
    expect(decididosEn([sku('P1'), sku('P4')])).toEqual({ confirmados: 0, descartados: 0 });
  });
  it('el aviso dice qué se pisa, en singular o plural, y nada si no hay qué pisar', () => {
    expect(avisosAlConfirmar({ confirmados: 2, descartados: 1 })).toEqual([
      '2 ya estaban confirmados: toman la recurrencia y la reposición que elijas aquí.',
      '1 estaba descartado: pasa a confirmado y se borra su motivo.',
    ]);
    expect(avisosAlDescartar({ confirmados: 1, descartados: 3 })).toEqual([
      '1 estaba confirmado: Pedido deja de marcarlo en todos los años.',
      '3 ya estaban descartados: su motivo cambia por el de aquí.',
    ]);
    expect(avisosAlConfirmar({ confirmados: 0, descartados: 0 })).toEqual([]);
    expect(avisosAlDescartar({ confirmados: 0, descartados: 0 })).toEqual([]);
  });
});

describe('textoPorque, el caso sin base', () => {
  it('un año que suma cero dice que no vendió en sus 12 meses', () => {
    expect(textoPorque({ ...filasDeProductos(C).find((f) => f.sku === 'F3')!, motivo: 'sin_base' })).toBe('no propuesto: sin venta en sus 12 meses');
  });
});

describe('baseDeDecision (decidir otra vez no cambia el origen)', () => {
  const f = (sku: string) => filasDeProductos(C).find((x) => x.sku === sku)!;
  it('lo agregado a mano sigue «a mano»; lo demás, «propuesta del sistema»', () => {
    expect(baseDeDecision(f('F2'), 2026).origin).toBe('manual');
    expect(baseDeDecision(f('F1'), 2026).origin).toBe('propuesta_del_sistema');
    expect(baseDeDecision(f('P1'), 2026).origin).toBe('propuesta_del_sistema');
  });
  it('la evidencia guarda null donde no hubo dato, no un cero', () => {
    const e = baseDeDecision(f('F4'), 2026).evidence;
    expect(e['venta_temporada']).toBeNull();
    expect(e['concentracion']).toBeNull();
    expect(e['year']).toBe(2026);
  });
});
