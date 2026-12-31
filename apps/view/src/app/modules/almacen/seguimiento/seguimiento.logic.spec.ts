import type { FollowUpListSummary, FollowUpRow, MyFollowUpTask } from './seguimiento.api';
import {
  cantidad, cantidadConSigno, conteos, dinero, filtrar, grupoDe, leerNumero, leerUbicacion, lineaDePersona, personas, resultado,
  resumen, textoDeSiembra, totalEnBase, unidadInicial, unidadesParaContar, uxc,
  aplicaExtras, hayExtras, keplerParaFiltro, motivosParaFiltro, ordenar, personaDe, personasParaFiltro, SIN_EXTRAS,
} from './seguimiento.logic';

/** `[ICR.SEG.4]` Lo que dicen las pantallas del seguimiento. Los valores esperados están contados a mano. */

const ANA = { user_id: 'u-ana', name: 'Ana' };
const LUIS = { user_id: 'u-luis', name: 'Luis' };

const fila = (o: Partial<FollowUpRow>): FollowUpRow => ({
  task_id: 't', item_id: 'i', product_id: 'p', sku: '10001', name: 'Paleta', abc_class: 'A', kind: 'recontar', close_class: null,
  follow_up_group: 'A', unit_base: 'PZA', units: [{ unit: 'PZA', factor: 1, native: true }, { unit: 'CJA', factor: 24, native: false }],
  expected_qty: 48, counted_qty: 40, counted_source: null, variance_qty: -8, unit_cost: 10, variance_value: -80, final_qty: 40, status: 'pendiente',
  owner: ANA, map_bins: ['TE04'], counted_bins: [], recount: null, verdict: null, rectification: null, rectification_value: null,
  finding: null, cancel_reason: null, ...o,
});
const recuento = (por = ANA, at = '2026-12-10T16:40:00Z', kepler: number | null = 48) => ({
  quantity: 40, typed_quantity: 40, unit: 'PZA', unit_factor: 1, unit_factor_source: 'ficha', found_bin: 'TE04', counted_by: por,
  counted_at: at, kepler_at_recount: kepler, kepler_read_at: at,
});

const ROWS: FollowUpRow[] = [
  fila({ task_id: '1', recount: recuento(), verdict: 'no_cuadra', finding: 'diferencia', status: 'hecha', rectification: -8 }),
  fila({ task_id: '2', recount: recuento(ANA, '2026-12-10T17:05:00Z'), verdict: 'no_cuadra', finding: 'mal_conteo', status: 'hecha' }),
  fila({ task_id: '3', recount: recuento(LUIS), verdict: 'cuadra', finding: 'mal_conteo', status: 'hecha' }),
  fila({ task_id: '4', recount: recuento(LUIS, '2026-12-10T15:00:00Z', null), verdict: null, finding: null, status: 'hecha' }),
  fila({ task_id: '5' }),
  fila({ task_id: '6', owner: LUIS, status: 'tomada' }),
  fila({ task_id: '7', status: 'cancelada', cancel_reason: 'vencio_el_plazo' }),
];
const LISTA: FollowUpListSummary = {
  followup_id: 'f', count_id: 'c', folio: 'INV-1', warehouse_id: 'w', warehouse: 'La Piedad Abastos', status: 'abierta', close_reason: null,
  due_at: '2026-12-16T12:00:00Z', expired: false, assignees: [ANA, LUIS], products: { search: 2, recount: 5 },
  tasks: { pending: 1, taken: 1, done: 4, cancelled: 1 }, done: { matches: 1, mismatches: 2, not_measured: 1 },
};

describe('[ICR.SEG.4] cantidades y dinero', () => {
  it('la cantidad lleva la abreviatura del vocabulario y lo que no hay es «—», nunca cero', () => {
    expect(cantidad(12, 'PZA')).toBe('12 pz');
    expect(cantidad(1.5, 'KG')).toBe('1.5 kg');
    expect(cantidad(3, 'CJA')).toBe('3 cj');
    expect(cantidad(null, 'PZA')).toBe('—');
    expect(cantidad(0, 'PZA')).toBe('0 pz');
    expect(cantidadConSigno(-8, 'PZA')).toBe('−8 pz');
    expect(cantidadConSigno(3, 'PZA')).toBe('+3 pz');
  });
  it('el dinero sin centavos en la tabla, con signo de menos tipográfico, y «—» sin costo', () => {
    expect(dinero(-1234.4)).toBe('−$1,234');
    expect(dinero(80.5, true)).toBe('$80.50');
    expect(dinero(null)).toBe('—');
  });
  it('la UxC es la unidad mayor de la ficha; sin caja, «—»', () => {
    expect(uxc(fila({}))).toBe('24 pz');
    expect(uxc(fila({ units: [{ unit: 'PZA', factor: 1, native: true }] }))).toBe('—');
  });
});

describe('[ICR.SEG.4] la tabla de Prevención', () => {
  /**
   * ⭐ Actualizada el 2026-12-28. Antes afirmaba que un renglón cancelado sin contar «no cuenta»: desaparecía
   * de la tabla y del total. Medido en prod ese día: La Piedad publicaba «22 a buscar y 113 a recontar» en el
   * encabezado y la tabla decía **«Contados 0 de 0 · Ningún producto»** — 135 productos de trabajo invisibles.
   * Es el Cruce 1 de la auditoría: toda cifra publicada se tiene que poder recorrer. Ahora lo cancelado se ve,
   * en su propio grupo, y **no se cuenta como contado**.
   */
  it('cada renglón cae en un solo grupo; contado sin Kepler no es «por contar»; lo cancelado se VE, aparte', () => {
    expect(ROWS.map(grupoDe)).toEqual(['diferencia', 'mal_conteo', 'mal_conteo', null, 'por_contar', 'por_contar', 'cancelado']);
    expect(conteos(ROWS)).toEqual({ todos: 7, mal_conteo: 2, diferencia: 1, por_contar: 2, cancelado: 1 });
    expect(filtrar(ROWS, 'mal_conteo').map((r) => r.task_id)).toEqual(['2', '3']);
    expect(filtrar(ROWS, 'cancelado').map((r) => r.task_id)).toEqual(['7']);
    expect(filtrar(ROWS, 'todos').map((r) => r.task_id)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });
  it('el resumen cuenta lo hecho, dice qué fue cada cosa y cuándo vence', () => {
    expect(resumen(LISTA, ROWS)).toBe('Contados 4 de 7: 2 fueron mal conteo, 1 es diferencia y 1 sin dato de Kepler. 1 quedó cancelado sin contar. Faltan 2 · vence el 16 dic');
    expect(resumen({ ...LISTA, expired: true }, ROWS)).toMatch(/· venció el 16 dic$/);
    expect(resumen({ ...LISTA, status: 'terminada', close_reason: 'vencio_el_plazo' }, ROWS)).toMatch(/Venció el 16 dic$/);
    expect(resumen(LISTA, [fila({})])).toBe('Contados 0 de 1. Faltan 1 · vence el 16 dic');
  });

  /**
   * ⛔⛔ EL CASO DE LA PIEDAD, con sus cifras de prod (2026-12-28): 135 tareas, todas canceladas al vencer
   * y ninguna contada. La pantalla decía «Contados 0 de 0». Nunca puede volver a decir ni «0 de 0» ni
   * «135 de 135»: no se contó ninguno, y los 135 tienen que poder verse.
   */
  it('⛔ 135 canceladas sin contar: se ven las 135 y NINGUNA cuenta como contada', () => {
    const piedad = Array.from({ length: 135 }, (_, i) => fila({ task_id: `p${i}`, status: 'cancelada', cancel_reason: 'venció el plazo: no se contó', recount: null }));
    const c = conteos(piedad);
    expect(c.todos).toBe(135);
    expect(c.cancelado).toBe(135);
    expect(c.por_contar).toBe(0);
    expect(filtrar(piedad, 'todos').length).toBe(135);
    const texto = resumen({ ...LISTA, status: 'terminada', close_reason: 'vencio_el_plazo' }, piedad);
    expect(texto).toContain('Contados 0 de 135');
    expect(texto).toContain('135 quedaron cancelados sin contar');
    expect(texto).not.toContain('135 de 135');
  });
  it('el resultado en palabras: cuadra o no cuadra, y si fue mal conteo o diferencia', () => {
    expect(resultado(ROWS[0])).toMatchObject({ texto: 'No cuadra', detalle: 'Diferencia' });
    expect(resultado(ROWS[2])).toMatchObject({ texto: 'Cuadra', detalle: 'Mal conteo' });
    expect(resultado(ROWS[3])).toMatchObject({ texto: 'Sin dato de Kepler' });
    expect(resultado(ROWS[4])).toMatchObject({ texto: 'Por contar', detalle: 'Ana' });
    expect(resultado(ROWS[6])).toMatchObject({ texto: 'Cancelado' });
  });
  it('cada persona: lo que contó, lo que tiene y cuándo contó por última vez', () => {
    const ps = personas(LISTA, ROWS);
    expect(ps).toEqual([
      { user_id: 'u-ana', name: 'Ana', hechas: 2, pendientes: 1, ultima: '2026-12-10T17:05:00Z' },
      { user_id: 'u-luis', name: 'Luis', hechas: 2, pendientes: 1, ultima: '2026-12-10T16:40:00Z' },
    ]);
    expect(lineaDePersona(ps[0])).toMatch(/^Ana · 2 de 3 · contó por última vez el 10 dic/);
    expect(lineaDePersona({ ...ps[0], hechas: 0, ultima: null })).toBe('Ana · 0 de 1 · sin contar todavía');
  });
  it('la siembra se dice sin nombres internos; sin reglas de Dirección, lleva a las reglas', () => {
    expect(textoDeSiembra({ estado: 'sin_sembrar', motivo: 'Dirección no ha contestado: inventario.seguimiento.diferencia_minima' }))
      .toEqual({ listo: false, texto: 'Dirección no ha fijado las reglas del seguimiento.', reglas: true });
    expect(textoDeSiembra({ estado: 'sin_sembrar', motivo: 'no existe la vista del seguimiento (esta base no tiene la clase ABC)' }).texto)
      .not.toMatch(/vista|ABC|base/);
    expect(textoDeSiembra({ estado: 'sembrada', seguimiento_id: 's', buscar: 3, recontar: 135, vence: '2026-12-16T12:00:00Z' }).texto)
      .toBe('Lista creada: 138 productos, vence el 16 dic.');
  });
});

describe('[ICR.SEG.4] el teléfono de la sucursal', () => {
  const T: Pick<MyFollowUpTask, 'units' | 'unit_base'> = {
    unit_base: 'PZA', units: [{ unit: 'CJA', factor: 24, native: false }, { unit: 'PZA', factor: 1, native: true }],
  };
  it('las unidades de menor a mayor, con su factor, y se propone la base', () => {
    expect(unidadesParaContar(T)).toEqual([
      { unit: 'PZA', factor: 1, texto: 'Piezas' },
      { unit: 'CJA', factor: 24, texto: 'Cajas de 24 pz' },
    ]);
    expect(unidadInicial(T)).toBe('PZA');
    expect(unidadInicial({ unit_base: 'KG', units: [] })).toBeNull();
  });
  it('lo tecleado: sólo números de cero en adelante, con coma o punto', () => {
    expect(leerNumero('3')).toEqual({ valor: 3, error: null });
    expect(leerNumero('2,5')).toEqual({ valor: 2.5, error: null });
    expect(leerNumero('0')).toEqual({ valor: 0, error: null });
    expect(leerNumero('')).toEqual({ valor: null, error: null });
    expect(leerNumero('-2').error).not.toBeNull();
    expect(leerNumero('3 cajas').error).not.toBeNull();
  });
  it('en caja se dice cuántas piezas son; en la base no se repite', () => {
    expect(totalEnBase(2, 'CJA', T)).toBe('Son 48 piezas');
    expect(totalEnBase(2, 'PZA', T)).toBeNull();
    expect(totalEnBase(null, 'CJA', T)).toBeNull();
  });
  it('la ubicación como la escribe la etiqueta', () => {
    expect(leerUbicacion(' te04 ')).toBe('TE04');
    expect(leerUbicacion('  ')).toBeNull();
  });
});

// ── `[ICR.SEG.19]` El orden y los filtros nuevos ────────────────────────────────────────────────

describe('ordenar', () => {
  const v = (id: string, valor: number | null, nombre = 'Paleta') =>
    fila({ task_id: id, item_id: id, name: nombre, variance_value: valor });

  it('ordena por valor de la diferencia, de menor a mayor', () => {
    const r = ordenar([v('a', -80), v('b', 10), v('c', -5)], 'diferencia', 'asc');
    expect(r.map((x) => x.item_id)).toEqual(['a', 'c', 'b']);
  });

  it('y al revés, de mayor a menor', () => {
    const r = ordenar([v('a', -80), v('b', 10), v('c', -5)], 'diferencia', 'desc');
    expect(r.map((x) => x.item_id)).toEqual(['b', 'c', 'a']);
  });

  // ⛔ La prueba que sostiene la ley 12: lo NO MEDIDO no se esconde al fondo en ningún sentido.
  it('deja lo no medido PRIMERO en las dos direcciones, nunca al final', () => {
    const filas = [v('a', -80), v('sin', null), v('b', 10)];
    expect(ordenar(filas, 'diferencia', 'asc')[0].item_id).toBe('sin');
    expect(ordenar(filas, 'diferencia', 'desc')[0].item_id).toBe('sin');
  });

  it('ordena por nombre de producto, sin importar mayúsculas', () => {
    const r = ordenar([v('a', 1, 'zanahoria'), v('b', 1, 'Ábaco'), v('c', 1, 'mango')], 'producto', 'asc');
    expect(r.map((x) => x.item_id)).toEqual(['b', 'c', 'a']);
  });

  it('no toca el arreglo que recibe, y sin campo devuelve el orden del servidor', () => {
    const filas = [v('a', -80), v('b', 10)];
    ordenar(filas, 'diferencia', 'asc');
    expect(filas.map((x) => x.item_id)).toEqual(['a', 'b']);
    expect(ordenar(filas, null, 'asc')).toBe(filas);
  });

  it('desempata por item_id: dos corridas dan el mismo orden', () => {
    const filas = [v('z', 5), v('a', 5), v('m', 5)];
    expect(ordenar(filas, 'diferencia', 'desc').map((x) => x.item_id)).toEqual(['a', 'm', 'z']);
  });
});

describe('aplicaExtras', () => {
  it('sin filtros deja pasar todo', () => {
    expect(ROWS.every((r) => aplicaExtras(r, SIN_EXTRAS))).toBe(true);
    expect(hayExtras(SIN_EXTRAS)).toBe(false);
  });

  it('por persona: toma a quien recontó, y si nadie contó, a quien la tiene', () => {
    const conRecuento = fila({ recount: recuento(LUIS), owner: ANA });
    const sinContar = fila({ recount: null, owner: ANA });
    expect(personaDe(conRecuento)?.user_id).toBe('u-luis');
    expect(personaDe(sinContar)?.user_id).toBe('u-ana');
    expect(aplicaExtras(conRecuento, { ...SIN_EXTRAS, persona: 'u-luis' })).toBe(true);
    expect(aplicaExtras(conRecuento, { ...SIN_EXTRAS, persona: 'u-ana' })).toBe(false);
  });

  it('por motivo de cierre', () => {
    const r = fila({ close_class: 'caducado' });
    expect(aplicaExtras(r, { ...SIN_EXTRAS, motivo: 'caducado' })).toBe(true);
    expect(aplicaExtras(r, { ...SIN_EXTRAS, motivo: 'mal_acomodado' })).toBe(false);
    expect(aplicaExtras(fila({ close_class: null }), { ...SIN_EXTRAS, motivo: 'caducado' })).toBe(false);
  });

  it('por si ya se mandó a Kepler, en los dos sentidos', () => {
    const enviado = fila({ rectified: { at: 'x', by: ANA, batch_id: 'b', document: 'N-A-30', batch_status: 'generado', kepler_folio: null } });
    const pendiente = fila({ rectified: null });
    expect(aplicaExtras(enviado, { ...SIN_EXTRAS, kepler: 'enviado' })).toBe(true);
    expect(aplicaExtras(enviado, { ...SIN_EXTRAS, kepler: 'pendiente' })).toBe(false);
    expect(aplicaExtras(pendiente, { ...SIN_EXTRAS, kepler: 'pendiente' })).toBe(true);
    expect(aplicaExtras(pendiente, { ...SIN_EXTRAS, kepler: 'enviado' })).toBe(false);
  });

  it('por monto mínimo mira el valor absoluto: un faltante de -500 pasa un piso de 100', () => {
    expect(aplicaExtras(fila({ variance_value: -500 }), { ...SIN_EXTRAS, montoMinimo: 100 })).toBe(true);
    expect(aplicaExtras(fila({ variance_value: 500 }), { ...SIN_EXTRAS, montoMinimo: 100 })).toBe(true);
    expect(aplicaExtras(fila({ variance_value: -50 }), { ...SIN_EXTRAS, montoMinimo: 100 })).toBe(false);
  });

  // ⛔ Un valor sin medir NO es un cero: el piso de dinero no puede ser la puerta por la que desaparece.
  it('el piso de dinero NO descarta lo que no se pudo medir', () => {
    expect(aplicaExtras(fila({ variance_value: null }), { ...SIN_EXTRAS, montoMinimo: 10_000 })).toBe(true);
  });
});

describe('las opciones de cada filtro salen de las filas, no de un catálogo', () => {
  it('sólo ofrece personas que aparecen, con su cuenta', () => {
    const op = personasParaFiltro([fila({ recount: recuento(ANA) }), fila({ recount: recuento(ANA) }), fila({ recount: recuento(LUIS) })]);
    expect(op.map((o) => [o.label, o.count])).toEqual([['Ana', 2], ['Luis', 1]]);
  });

  it('no ofrece un motivo que ninguna fila tiene', () => {
    expect(motivosParaFiltro([fila({ close_class: null })])).toEqual([]);
    expect(motivosParaFiltro([fila({ close_class: 'caducado' })]).map((o) => o.value)).toEqual(['caducado']);
  });

  it('no ofrece el lado de Kepler que está vacío', () => {
    expect(keplerParaFiltro([fila({ rectified: null })]).map((o) => o.value)).toEqual(['pendiente']);
    expect(keplerParaFiltro([])).toEqual([]);
  });
});
