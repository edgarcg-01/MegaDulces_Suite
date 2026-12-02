import {
  armarDesglose,
  armarGente,
  capturaEnVivo,
  diaDelNegocio,
  horaDeLaCaptura,
  sqlHoraDeLaCaptura,
  type CapturaLeida,
  type EntradaDesglose,
  type EntradaGente,
} from './supervisor-lectura';

const N = { a: 'b0000000-0000-4000-8000-000000000001', b: 'b0000000-0000-4000-8000-000000000002', c: 'b0000000-0000-4000-8000-000000000003' };
const niveles = [
  { bin_id: N.a, code: 'TC061', nivel: 1 },
  { bin_id: N.b, code: 'TC062', nivel: 2 },
  { bin_id: N.c, code: 'TC063', nivel: 3 },
];
let k = 0;
function cap(p: Partial<CapturaLeida> & { item_id: string }): CapturaLeida {
  k += 1;
  return {
    scan_uuid: `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`,
    slot: 'count_1',
    aisle_id: 'R',
    applied_by: 'laura',
    applied_at: new Date(Date.UTC(2026, 11, 2, 16, 0, k)),
    quantity_native: 1,
    quantity: 1,
    unit: 'PZA',
    capture_kind: 'add',
    undoes_scan_uuid: null,
    bin_id: N.a,
    client_captured_at: null,
    producto: `Producto ${p.item_id}`,
    sku: null,
    persona: 'Laura',
    ...p,
  };
}
const base = (x: Partial<EntradaDesglose>): EntradaDesglose => ({
  folio: 'F-1',
  anaquel: { id: 'R', codigo: 'TC06', zona: 'T' },
  leidaEn: new Date('2026-12-02T17:00:00Z'),
  vueltas: [{ pass: 1, status: 'taken', tiene: 'Laura', taken_at: '2026-12-02T15:00:00Z', closed_empty: null }],
  niveles,
  capturas: [],
  vacios: [],
  otros: [],
  mapa: [],
  duenos: [],
  noMedido: [],
  ...x,
});

describe('[ICR.UI.S] la hora de una captura', () => {
  it('usa la del teléfono si existe y no va adelantada; si no, la de llegada, y lo dice', () => {
    expect(horaDeLaCaptura('2026-12-02T16:00:00Z', '2026-12-02T16:20:00Z')).toEqual({ hora: '2026-12-02T16:00:00.000Z', fuente: 'telefono' });
    expect(horaDeLaCaptura(null, '2026-12-02T16:20:00Z')).toEqual({ hora: '2026-12-02T16:20:00.000Z', fuente: 'llegada' });
    // 1 min adelante: tolerado. 5 min adelante: reloj adelantado, no se le cree.
    expect(horaDeLaCaptura('2026-12-02T16:21:00Z', '2026-12-02T16:20:00Z').fuente).toBe('telefono');
    expect(horaDeLaCaptura('2026-12-02T16:25:00Z', '2026-12-02T16:20:00Z')).toEqual({ hora: '2026-12-02T16:20:00.000Z', fuente: 'llegada' });
  });
  it('el fragmento SQL dice la misma regla (tolerancia de 120 s) y sin la columna cae a la llegada', () => {
    expect(sqlHoraDeLaCaptura('l').hora).toContain(`interval '120 seconds'`);
    expect(sqlHoraDeLaCaptura('l', false)).toEqual({ hora: 'l.applied_at', delTelefono: 'false' });
  });
  it('el día del negocio es el de México, no el UTC', () => {
    expect(diaDelNegocio(new Date('2026-12-03T03:00:00Z'))).toBe('2026-12-02');
  });
});

describe('[ICR.UI.S] el anaquel nivel por nivel', () => {
  it('⛔ con el conteo ABIERTO ninguna cantidad viaja (ni por nivel, ni sin nivel); cerrado, sí, por unidad', () => {
    const capturas = [cap({ item_id: 'x', quantity: 3, unit: 'CJA' }), cap({ item_id: 'x', quantity: 2, unit: 'PZA' }), cap({ item_id: 'y', bin_id: null, quantity: 7 })];
    const abierta = armarDesglose(base({ capturas }));
    const json = JSON.stringify(abierta);
    expect(abierta.vueltas[0].ciega).toBe(true);
    expect(abierta.vueltas[0].niveles[0].capturados[0]).toMatchObject({ producto: 'Producto x', unidades: ['CJA', 'PZA'], cantidades: null });
    expect(abierta.vueltas[0].sin_nivel[0].cantidades).toBeNull();
    expect(json).not.toMatch(/"cantidad"/);

    const cerrada = armarDesglose(base({ capturas, vueltas: [{ pass: 1, status: 'done', tiene: null, taken_at: null, closed_empty: false }] }));
    expect(cerrada.vueltas[0].ciega).toBe(false);
    expect(cerrada.vueltas[0].niveles[0].capturados[0].cantidades).toEqual([{ cantidad: 3, unidad: 'CJA' }, { cantidad: 2, unidad: 'PZA' }]);
  });

  it('cada nivel dice contado / vacío y quién / lo cuenta otro / pendiente; la captura viva gana sobre el vacío', () => {
    const d = armarDesglose(
      base({
        capturas: [cap({ item_id: 'x', bin_id: N.a })],
        vacios: [{ pass: 1, bin_id: N.b, por: 'Laura', en: '2026-12-02T16:10:00Z' }, { pass: 1, bin_id: N.a, por: 'Laura', en: '2026-12-02T16:10:00Z' }],
      }),
    );
    const [n1, n2, n3] = d.vueltas[0].niveles;
    expect([n1.estado, n2.estado, n3.estado]).toEqual(['contado', 'vacio', 'pendiente']);
    expect(n2.vacio).toEqual({ por: 'Laura', en: '2026-12-02T16:10:00.000Z' });
    expect(d.vueltas[0].resumen).toEqual({ de: 3, contados: 1, vacios: 1, lo_cuenta_otro: 0, pendientes: 1 });
  });

  it('una captura deshecha no cuenta (el pliegue): el nivel vuelve a pendiente', () => {
    const c = cap({ item_id: 'x', bin_id: N.c });
    const d = armarDesglose(base({ capturas: [c, cap({ item_id: 'x', bin_id: N.c, capture_kind: 'undo', undoes_scan_uuid: c.scan_uuid, quantity_native: null })] }));
    expect(d.vueltas[0].niveles[2].estado).toBe('pendiente');
    expect(d.vueltas[0].niveles[2].capturados).toEqual([]);
  });

  it('lo del mapa sin capturar sale por SU nivel, y desaparece si se capturó en cualquier nivel del anaquel', () => {
    const d = armarDesglose(
      base({
        capturas: [cap({ item_id: 'x', bin_id: N.a })],
        mapa: [
          { bin_id: N.b, item_id: 'x', producto: 'X', sku: null, presentacion: null },
          { bin_id: N.b, item_id: 'z', producto: 'Z', sku: null, presentacion: 'CJA' },
          { bin_id: 'otra', item_id: 'w', producto: 'W', sku: null, presentacion: null },
        ],
      }),
    );
    expect(d.vueltas[0].niveles[1].sin_capturar.map((m) => m.item_id)).toEqual(['z']);
    expect(d.vueltas[0].sin_nivel_sin_capturar.map((m) => m.item_id)).toEqual(['w']);
  });

  it('«lo cuenta otro» y el ayudante del nivel se dicen; sin la tabla de L, ayudantes NO MEDIDOS', () => {
    const d = armarDesglose(
      base({
        otros: [{ pass: 1, bin_id: N.c, item_id: 'q', producto: 'Japonés', por: 'Pedro', en: '2026-12-02T16:00:00Z' }],
        duenos: [{ pass: 1, bin_id: N.c, nombre: 'Pedro', since: '2026-12-02T16:05:00Z', closed_at: null, es_ayuda: true }],
      }),
    );
    expect(d.vueltas[0].niveles[2]).toMatchObject({ estado: 'lo_cuenta_otro', dueno: { nombre: 'Pedro', es_ayuda: true } });
    expect(d.vueltas[0].niveles[2].lo_cuenta_otro[0]).toMatchObject({ producto: 'Japonés', dejado_por: 'Pedro', ya_lo_conto_otra_persona: false });
    expect(armarDesglose(base({ duenos: null })).ayudantes_medidos).toBe(false);
  });

  it('un anaquel que nadie ha tocado sale con su primer conteo y todos los niveles pendientes (nunca «vacío»)', () => {
    const d = armarDesglose(base({ vueltas: [] }));
    expect(d.vueltas).toHaveLength(1);
    expect(d.vueltas[0]).toMatchObject({ vuelta: 1, estado: 'sin_fila', ciega: true });
    expect(d.vueltas[0].niveles.every((n) => n.estado === 'pendiente')).toBe(true);
  });
});

describe('[ICR.UI.S] capturas en vivo', () => {
  it('⛔ con el conteo abierto, sin cantidad; cerrado, con cantidad; un deshacer nunca trae cantidad', () => {
    const c = { ...cap({ item_id: 'x', quantity: 4, unit: 'CJA', client_captured_at: '2026-12-02T15:59:00Z' }), nivel_codigo: 'TC061', deshecha: false };
    const abierta = capturaEnVivo(c, new Set());
    expect(abierta).toMatchObject({ cantidad: null, tipo: 'suma', fuente_hora: 'telefono', nivel: 'TC061', vuelta: 1 });
    expect(capturaEnVivo(c, new Set([1])).cantidad).toEqual({ cantidad: 4, unidad: 'CJA' });
    expect(capturaEnVivo({ ...c, capture_kind: 'undo' }, new Set([1])).cantidad).toBeNull();
  });
});

describe('[ICR.UI.S] la gente', () => {
  const g = (x: Partial<EntradaGente>): EntradaGente => ({
    folio: 'F-1',
    leidaEn: new Date('2026-12-02T17:00:00Z'),
    dia: '2026-12-02',
    alcance: { rol: 'supervisor', zonas: null },
    nombres: new Map([['laura', 'Laura'], ['pedro', 'Pedro'], ['ana', 'Ana']]),
    asignados: ['laura', 'pedro', 'ana'],
    granos: [],
    ultimas: [],
    racks: [],
    ayudas: [],
    noMedido: [],
    ...x,
  });
  const rack = (o: Partial<EntradaGente['racks'][number]>) => ({
    aisle_id: 'R6', codigo: 'TC06', zona: 'T', pass: 1, status: 'taken', holder_id: 'laura', taken_at: '2026-12-02T15:00:00Z',
    finished_at: null, finished_by: null, released_at: null, held_by: ['laura'], ...o,
  });

  it('dónde está (anaquel y nivel de su última captura), capturas por hora, ritmo y minutos por la hora del TELÉFONO', () => {
    const r = armarGente(
      g({
        racks: [rack({}), rack({ aisle_id: 'R5', codigo: 'TC05', status: 'done', finished_by: 'laura', finished_at: '2026-12-02T14:50:00Z', held_by: ['laura'], holder_id: null })],
        granos: [
          { applied_by: 'laura', aisle_id: 'R5', slot: 'count_1', bin_id: 'b5', bin_codigo: 'TC051', bin_nivel: 1, hora_local: '2026-12-02T08:00', capturas: 30, del_telefono: 30, primera: '2026-12-02T14:05:00Z', ultima: '2026-12-02T14:48:00Z' },
          { applied_by: 'laura', aisle_id: 'R6', slot: 'count_1', bin_id: 'b6', bin_codigo: 'TC062', bin_nivel: 2, hora_local: '2026-12-02T09:00', capturas: 10, del_telefono: 4, primera: '2026-12-02T15:05:00Z', ultima: '2026-12-02T16:38:00Z' },
        ],
        ultimas: [{ applied_by: 'laura', hora: '2026-12-02T16:38:00Z', del_telefono: true, aisle_id: 'R6', slot: 'count_1', bin_codigo: 'TC062', bin_nivel: 2 }],
      }),
    );
    const laura = r.personas.find((p) => p.user_id === 'laura');
    expect(laura).toMatchObject({
      ahora: { codigo: 'TC06', vuelta: 1, nivel: { codigo: 'TC062', nivel: 2 }, desde: '2026-12-02T15:00:00.000Z' },
      ultima_captura: { fuente: 'telefono', minutos: 22 },
      capturas_hoy: 40,
      con_hora_del_telefono: 34,
      ritmo: 20,
      por_hora: [{ hora: '2026-12-02T08:00', capturas: 30 }, { hora: '2026-12-02T09:00', capturas: 10 }],
    });
    expect(laura?.recorrido.map((t) => [t.codigo, t.estado, t.fin])).toEqual([
      ['TC05', 'cerrado', '2026-12-02T14:50:00.000Z'],
      ['TC06', 'contando', null],
    ]);
    // Asignada sin empezar: aparece, sin anaquel ni capturas (no se inventa un cero de ritmo).
    expect(r.personas.find((p) => p.user_id === 'ana')).toMatchObject({ ahora: null, ultima_captura: null, capturas_hoy: 0, ritmo: null });
    // Primero quien tiene anaquel y más minutos sin capturar.
    expect(r.personas[0].user_id).toBe('laura');
  });

  it('⛔ el supervisor con zona sólo ve a la gente de su zona (y a quien aún no tiene zona)', () => {
    const r = armarGente(
      g({
        alcance: { rol: 'supervisor', zonas: ['B'] },
        racks: [rack({}), rack({ aisle_id: 'RB', codigo: 'BA01', zona: 'B', holder_id: 'pedro', held_by: ['pedro'] })],
      }),
    );
    expect(r.personas.map((p) => p.nombre).sort()).toEqual(['Ana', 'Pedro']);
  });

  it('quien ayuda por niveles sale «contando» en ese anaquel con la marca de ayuda', () => {
    const r = armarGente(
      g({
        racks: [rack({ held_by: ['laura', 'pedro'] })],
        ayudas: [{ aisle_id: 'R6', pass: 1, owner_user_id: 'pedro', since: '2026-12-02T16:00:00Z', closed_at: null, es_ayuda: true, bin_codigo: 'TC064', bin_nivel: 4 }],
      }),
    );
    expect(r.personas.find((p) => p.user_id === 'pedro')?.ahora).toMatchObject({ codigo: 'TC06', ayuda: true });
  });
});
