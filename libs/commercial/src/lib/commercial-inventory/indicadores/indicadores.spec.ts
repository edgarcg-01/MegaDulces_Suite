/**
 * `[ICR.Z.A3]` La aritmética de los indicadores, con casos de respuesta conocida (hechos a mano).
 *
 * ⭐ El control de la cascada: lo contado a costo se calcula por OTRO camino (Σ contado × costo,
 * renglón por renglón) y tiene que dar lo mismo que «libro + pasos». Si la cascada pierde o repite
 * un peso, este control se pone rojo.
 */
import {
  calcularCambioEntreVueltas,
  calcularCascada,
  calcularCobertura,
  calcularConCausa,
  calcularCuadrilla,
  calcularDiferencia,
  calcularDiferenciasPorProducto,
  queSeHace,
  calcularExactitud,
  calcularIndicadores,
  calcularLineaBase,
  calcularMayoresDiferencias,
  calcularNegativos,
  calcularPasanACero,
  calcularRitmo,
  calcularTiempoPorUbicacion,
  dentroDeTolerancia,
  percentil,
  redondear,
  type EntradaIndicadores,
  type RenglonLeido,
} from './indicadores';

const R = (p: Partial<RenglonLeido> & { foto: number }): RenglonLeido => ({
  contado: null,
  count_1: null,
  count_2: null,
  costo: null,
  no_comparable: false,
  fijado_a_mano: false,
  ...p,
});

// A: falta 2 a $5 (causa MD) · B: sobra 3 a $2 (causa RS) · C: teórico 4 a $10 sin contar (sin causa).
const BASE: RenglonLeido[] = [
  R({ foto: 10, contado: 8, costo: 5, sku: 'A', nombre: 'Uno', causa_code: 'merma', causa: 'Merma desconocida' }),
  R({ foto: 0, contado: 3, costo: 2, sku: 'B', nombre: 'Dos', causa_code: 'encontrado', causa: 'Recepción sin capturar' }),
  R({ foto: 4, contado: null, costo: 10, sku: 'C', nombre: 'Tres' }),
];

describe('[ICR.Z.A3] utilidades', () => {
  it('percentil = percentile_cont de Postgres (interpolación lineal)', () => {
    expect(percentil([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentil([50, 10, 40, 20, 30], 0.25)).toBe(20);
    expect(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBeCloseTo(9.1, 10);
    expect(percentil([], 0.5)).toBeNull();
  });
  it('redondear como numeric de Postgres, sin el error binario', () => {
    expect(redondear(83.75, 1)).toBe(83.8);
    expect(redondear(1.005, 2)).toBe(1.01);
    expect(redondear(-2.25, 1)).toBe(-2.3);
  });
  it('tolerancia: la regla del servicio (fuera si |d| > |teórico| × tol / 100)', () => {
    expect(dentroDeTolerancia(98, 100, 2)).toBe(true);
    expect(dentroDeTolerancia(97, 100, 2)).toBe(false);
    expect(dentroDeTolerancia(1, 0, 50)).toBe(false);
    expect(dentroDeTolerancia(5, 5, 0)).toBe(true);
  });
});

describe('[ICR.Z.A3] exactitud y línea base', () => {
  const rs = [
    R({ foto: 10, contado: 10 }),
    R({ foto: 10, contado: 11 }),
    R({ foto: 100, contado: 98 }),
    R({ foto: 5 }),
    R({ foto: 5, contado: 3, no_comparable: true }),
  ];
  it('con tolerancia 2 %: 2 de 3 dentro; sin diferencia: 1 de 3; lo no comparable y lo sin contar, fuera y declarados', () => {
    const e = calcularExactitud(rs, 2);
    if (!e.medido) throw new Error(e.motivo);
    expect(e.valor).toEqual({ pct: 66.7, dentro: 2, contados: 3, tolerancia_pct: 2, exacta_pct: 33.3, exactos: 1 });
    expect(e.universo).toContain('1 sin contar');
    expect(e.universo).toContain('1 contado en caja o paquete sin equivalencia');
  });
  it('sin nada contado: NO MEDIDO, nunca 0 %', () => {
    const e = calcularExactitud([R({ foto: 3 })], 0);
    expect(e.medido).toBe(false);
  });
  it('línea base: el último CONTEO (no la carga inicial) de la sucursal', () => {
    const l = calcularLineaBase(
      [
        { suc: '04', fecha: '2026-10-01', contados: 900, tipo: 'carga_inicial', exactitud_pct: 0 },
        { suc: '04', fecha: '2026-06-15', contados: 700, tipo: 'conteo', exactitud_pct: 61.1 },
        { suc: '04', fecha: '2026-09-10', contados: 800, tipo: 'conteo', exactitud_pct: 45 },
        // Un acta de 9 productos más reciente NO es la línea base (no es un inventario total).
        { suc: '04', fecha: '2026-11-20', contados: 9, tipo: 'conteo', exactitud_pct: 55.6 },
      ],
      '04',
    );
    if (!l.medido) throw new Error(l.motivo);
    expect(l.valor).toEqual({ pct: 45, fecha: '2026-09-10', contados: 800, sucursal: '04' });
    expect(calcularLineaBase([], '04').medido).toBe(false);
    expect(calcularLineaBase([], null).medido).toBe(false);
  });
});

describe('[ICR.Z.A3] dinero: pasan a cero y diferencia (a costo, sin IVA)', () => {
  it('folio total: lo no contado pasa a cero; neta −44, bruta 56, 62.22 % del inventario', () => {
    const d = calcularDiferencia(BASE, true);
    if (!d.medido) throw new Error(d.motivo);
    expect(d.valor).toEqual({
      neta_sin_iva: -44,
      bruta_sin_iva: 56,
      inventario_teorico_sin_iva: 90,
      bruta_pct_del_inventario: 62.22,
      renglones_con_diferencia: 3,
      renglones_sin_costo: 0,
      base: 'estimado',
    });
    expect(d.universo).toContain('ESTIMADO');
  });
  it('⭐ (integración) total RECONCILIADO: neta y bruta salen del ajuste del cierre; «capturar documento» va APARTE', () => {
    // La simulación: P4 traspaso +8 a $40 → ajuste 0 (capturar documento). Antes entraba +$320 al neto.
    const rs = [
      R({ foto: 20, contado: 12, costo: 100, ajuste: -8 }),
      R({ foto: 2, contado: 10, costo: 40, ajuste: 0, causa_code: 'transferencia' }),
      R({ foto: -5, contado: 0, costo: 50, ajuste: 5 }),
      R({ foto: 7, contado: 7, costo: 1, ajuste: 0 }),
    ];
    const d = calcularDiferencia(rs, true, true);
    if (!d.medido) throw new Error(d.motivo);
    expect(d.valor).toMatchObject({
      neta_sin_iva: -550, bruta_sin_iva: 1050, base: 'ajuste_del_cierre', aparte_sin_iva: 320, renglones_aparte: 1, renglones_con_diferencia: 3,
    });
    expect(d.universo).toContain('adjustment_qty');
    // ⛔ NEGATIVA: el mismo folio SIN cerrar es «estimado» y sí suma el traspaso (no hay causas aún).
    const e = calcularDiferencia(rs, true, false);
    if (!e.medido) throw new Error(e.motivo);
    expect(e.valor).toMatchObject({ neta_sin_iva: -230, bruta_sin_iva: 1370, base: 'estimado' });
    expect(e.valor).not.toHaveProperty('aparte_sin_iva');
    // ⛔ NEGATIVA: un cíclico reconciliado no usa el ajuste del cuadre a cero.
    const c = calcularDiferencia(rs, false, true);
    if (!c.medido) throw new Error(c.motivo);
    expect(c.valor.base).toBe('estimado');
  });
  it('folio cíclico: lo no contado queda fuera', () => {
    const d = calcularDiferencia(BASE, false);
    if (!d.medido) throw new Error(d.motivo);
    expect(d.valor.neta_sin_iva).toBe(-4);
    expect(d.valor.bruta_sin_iva).toBe(16);
  });
  it('⛔ un costo que falta NO vale $0: NO MEDIDO con la parte medida y sin % del inventario', () => {
    const d = calcularDiferencia([...BASE, R({ foto: 2, contado: 1 })], true);
    expect(d.medido).toBe(false);
    if (d.medido) return;
    expect(d.motivo).toContain('1 renglón con diferencia no tiene costo');
    expect(d.parcial).toMatchObject({ neta_sin_iva: -44, bruta_sin_iva: 56, renglones_sin_costo: 1, bruta_pct_del_inventario: null });
  });
  it('pasan a cero: lo sin contar y lo contado en cero con teórico > 0', () => {
    const p = calcularPasanACero([...BASE, R({ foto: 3, contado: 0, costo: 1 })], true);
    if (!p.medido) throw new Error(p.motivo);
    expect(p.valor).toEqual({ renglones: 2, valor_sin_iva: 43, sin_costo: 0 });
    const sin = calcularPasanACero([R({ foto: 3 })], true);
    expect(sin.medido).toBe(false);
    if (!sin.medido) expect(sin.parcial).toEqual({ renglones: 1, valor_sin_iva: 0, sin_costo: 1 });
  });
});

describe('[ICR.Z.A3] vueltas, ritmo, tiempo, cobertura y cuadrilla', () => {
  it('cambio entre vueltas: 1 de 2 renglones con dos vueltas cambió', () => {
    const c = calcularCambioEntreVueltas([
      R({ foto: 5, count_1: 5, count_2: 5 }),
      R({ foto: 5, count_1: 5, count_2: 6 }),
      R({ foto: 5, count_2: 3 }),
    ]);
    if (!c.medido) throw new Error(c.motivo);
    expect(c.valor).toEqual({ pct: 50, cambiaron: 1, con_dos_vueltas: 2 });
    expect(calcularCambioEntreVueltas([R({ foto: 1, count_1: 1 })]).medido).toBe(false);
  });

  const personas = [
    { capturas: 20, min_activos: 10, min_presente: 20 }, // 120/h
    { capturas: 30, min_activos: 30, min_presente: 30 }, // 60/h
    { capturas: 5, min_activos: 1, min_presente: 1 }, // fuera: menos de 10 capturas
  ];
  it('ritmo: mediana 90, p25 75, p75 105, utilización 80 %', () => {
    const r = calcularRitmo(personas, { capturas_en_rafaga: 3, capturas_total: 55 });
    if (!r.medido) throw new Error(r.motivo);
    expect(r.valor).toEqual({ mediana: 90, p25: 75, p75: 105, personas: 2, utilizacion_pct: 80, capturas: 55, capturas_en_rafaga: 3 });
    expect(calcularRitmo([personas[2]], null).medido).toBe(false);
  });

  it('cobertura: 2 de 4 cerradas; sin mapa, NO MEDIDO', () => {
    const c = calcularCobertura({ estados: ['cerrada', 'cerrada', 'libre', 'nunca_entregada'], vuelta1_cerradas: 2 });
    if (!c.medido) throw new Error(c.motivo);
    expect(c.valor).toEqual({ pct: 50, cerradas: 2, total: 4, tomadas: 0, libres: 1, nunca_entregadas: 1 });
    expect(calcularCobertura({ estados: [], vuelta1_cerradas: 0 }).medido).toBe(false);
  });

  it('cuadrilla: 900 capturas / 90 por hora / 80 % = 12.5 horas-persona → 4 personas en 4 h; testigo por ubicaciones: 2', () => {
    const ritmo = calcularRitmo(personas, null);
    const tiempo = calcularTiempoPorUbicacion(Array.from({ length: 3 }, () => ({ zona: 'T', vuelta: 1, minutos: 30, liberada: false })));
    const mapa = { estados: Array.from({ length: 10 }, () => 'cerrada' as const), vuelta1_cerradas: 10 };
    const c = calcularCuadrilla(ritmo, tiempo, 900, mapa, 4);
    if (!c.medido) throw new Error(c.motivo);
    expect(c.valor).toEqual({ horas: 4, personas: 4, horas_persona: 12.5, personas_por_ubicaciones: 2 });
    // La vuelta 1 sin terminar: es un MÍNIMO, no una recomendación.
    const a = calcularCuadrilla(ritmo, tiempo, 900, { ...mapa, vuelta1_cerradas: 7 }, 4);
    expect(a.medido).toBe(false);
    if (!a.medido) {
      expect(a.motivo).toContain('7 de 10');
      expect(a.parcial?.personas).toBe(4);
    }
  });
});

describe('[ICR.Z.A3] reporte final', () => {
  it('⭐ CONTROL de la cascada: libro + pasos = Σ contado × costo calculado renglón por renglón', () => {
    const c = calcularCascada(BASE, true);
    if (!c.medido) throw new Error(c.motivo);
    const contadoPorOtroCamino = BASE.reduce((s, r) => s + (r.contado ?? 0) * (r.costo as number), 0); // 8×5 + 3×2 + 0×10 = 46
    expect(c.valor.libro_sin_iva).toBe(90);
    expect(c.valor.contado_sin_iva).toBe(contadoPorOtroCamino);
    expect(c.valor.pasos).toEqual([
      { tipo: 'faltante', causa_code: null, causa: null, renglones: 1, valor_sin_iva: -40 },
      { tipo: 'faltante', causa_code: 'merma', causa: 'Merma desconocida', renglones: 1, valor_sin_iva: -10 },
      { tipo: 'sobrante', causa_code: 'encontrado', causa: 'Recepción sin capturar', renglones: 1, valor_sin_iva: 6 },
    ]);
  });
  it('cascada con un renglón sin costo: NO MEDIDA, y su cantidad no se inventa en pesos', () => {
    const c = calcularCascada([...BASE, R({ foto: 2, contado: 1 })], true);
    expect(c.medido).toBe(false);
    if (!c.medido) expect(c.parcial?.contado_sin_iva).toBe(46);
  });
  it('mayores diferencias, % con causa y negativos', () => {
    const m = calcularMayoresDiferencias(BASE, true, 2);
    if (!m.medido) throw new Error(m.motivo);
    expect(m.valor.map((x) => [x.sku, x.valor_sin_iva])).toEqual([['C', -40], ['A', -10]]);
    const cc = calcularConCausa(BASE, true);
    if (!cc.medido) throw new Error(cc.motivo);
    expect(cc.valor).toEqual({ pct: 66.7, con_causa: 2, con_diferencia: 3 });
    const n = calcularNegativos([R({ foto: -3 }), R({ foto: -1, contado: 0 }), R({ foto: 2 })], true);
    if (!n.medido) throw new Error(n.motivo);
    expect(n.valor.renglones).toBe(2);
  });

  it('todo junto: una pieza que no se pudo leer sale NO MEDIDA con su motivo, las demás siguen', () => {
    const fallo = { ok: false as const, error: 'la tabla commercial.inventory_count_recounts todavía no existe en esta base' };
    const e: EntradaIndicadores = {
      lectura: { ok: true, leido_en: '2026-12-02T12:00:00.000Z' },
      folio: { id: 'f', folio: 'INV-X', tipo: 'full', ritmo: 'trimestral', status: 'counting', sucursal: '04', tolerancia_pct: 0, vuelta_actual: 1, abierto_en: '2026-12-02T13:00:00.000Z' },
      renglones: { ok: true, datos: BASE },
      personas: { ok: true, datos: [{ capturas: 20, min_activos: 10, min_presente: 20 }] },
      ubicaciones_terminadas: { ok: true, datos: [] },
      rafagas: { ok: true, datos: { capturas_en_rafaga: 0, capturas_total: 55 } },
      resumen: { ok: true, datos: { capturas_vuelta_1: 55, capturas: 55, personas: 3, horas: 1.5 } },
      mapa: { ok: true, datos: { estados: ['cerrada', 'libre'], vuelta1_cerradas: 1 } },
      liberaciones: { ok: true, datos: 2 },
      linea_base: { ok: false, error: 'canceling statement due to statement timeout' },
      recuentos: fallo,
    };
    const i = calcularIndicadores(e, { horas_objetivo: 8 });
    expect(i.linea_base.medido).toBe(false);
    if (!i.linea_base.medido) expect(i.linea_base.motivo).toContain('statement timeout');
    expect(i.diferencia.medido).toBe(true);
    expect(i.tiempo_por_ubicacion.medido).toBe(false);
    expect(i.intervenciones).toMatchObject({ medido: true, valor: { liberaciones: 2, cantidades_fijadas_a_mano: 0 } });
    expect(i.reporte?.pasados_a_cero_tras_recuento.medido).toBe(false);
    expect(i.reporte?.encabezado).toEqual({ almacen: null, sucursal: '04', corte_en: '2026-12-02T13:00:00.000Z', corte_origen: 'apertura', cerrado_en: null });
    expect(i.reporte?.controles.muestras.medido).toBe(false);
    expect(i.reporte?.conteo).toMatchObject({ medido: true, valor: { personas: 3, horas: 1.5, capturas: 55 } });
    // Sin folio: todo NO MEDIDO, nada en cero.
    const sin = calcularIndicadores({ ...e, folio: null, lectura: { ok: false, error: 'boom' } }, { horas_objetivo: 8 });
    expect(sin.exactitud.medido).toBe(false);
    expect(sin.reporte).toBeNull();
  });
});

describe('[ICR.Z.A3] qué se hace con cada diferencia (decisión del PM) y la lista por producto', () => {
  const r = (foto: number, contado: number | null, causa_code: string | null) => ({ foto, contado, causa_code, unidad: 'cj' });
  it('merma desconocida → salida N-D-30 + investigación', () => {
    expect(queSeHace(r(206, 116, 'merma'), -90, 0)).toEqual({
      codigo: 'salida_e_investigacion',
      texto: 'Salida N-D-30 por 90 cj. Investigación abierta.',
      documento: 'N-D-30',
      investigar: true,
    });
  });
  it('negativo de Kepler → entrada N-A-30 a lo contado', () => {
    expect(queSeHace(r(-285, 0, null), 285, 0)).toMatchObject({ codigo: 'entrada_negativo', documento: 'N-A-30' });
  });
  it('traspaso o recepción sin capturar → NO se ajusta (aunque sea negativo: ajustar lo contaría dos veces)', () => {
    expect(queSeHace(r(4, 16, 'transferencia'), 12, 0)).toMatchObject({ codigo: 'capturar_documento', documento: null });
    expect(queSeHace(r(-4, 0, 'recepcion'), 4, 0)).toMatchObject({ codigo: 'capturar_documento', documento: null });
  });
  it('error de unidad → ajuste + corregir el factor; dentro de tolerancia → sin investigación; sin causa → investigar', () => {
    expect(queSeHace(r(30, 18, 'unidad_costo'), -12, 0)).toMatchObject({ codigo: 'ajuste_y_factor', documento: 'N-D-30' });
    expect(queSeHace(r(100, 99, null), -1, 2)).toMatchObject({ codigo: 'ajuste_sin_investigacion', investigar: false });
    expect(queSeHace(r(100, 90, null), -10, 2)).toMatchObject({ codigo: 'sin_causa', investigar: true });
    expect(queSeHace(r(5, 7, 'otro'), 2, 0)).toMatchObject({ codigo: 'asignar_causa' });
    expect(queSeHace(r(5, 7, 'MD'), 2, 0)).toMatchObject({ codigo: 'asignar_causa' });
    expect(queSeHace(r(5, 7, 'error_conteo'), 2, 0)).toMatchObject({ codigo: 'sin_ajuste_recuento', documento: null });
  });
  it('lista por producto: de mayor a menor valor, los sin costo al final, con su qué se hace', () => {
    const l = calcularDiferenciasPorProducto([...BASE, R({ foto: 2, contado: 1, sku: 'D' }), R({ foto: 1, contado: 1, costo: 9 })], true, 0, 'codigo');
    if (!l.medido) throw new Error(l.motivo);
    expect(l.valor.renglones.map((x) => [x.sku, x.diferencia, x.valor_sin_iva, x.que_se_hace.codigo])).toEqual([
      ['C', -4, -40, 'sin_causa'],
      ['A', -2, -10, 'salida_e_investigacion'],
      ['B', 3, 6, 'ajuste'],
      ['D', -1, null, 'sin_causa'],
    ]);
    expect(l.universo).toContain('espejo en código');
  });
  // `[ICR.Z1.1]` Decisión del PM (2-dic): TODO folio `full` lleva cuadre a cero, sea cual sea su ritmo
  // (el diálogo de abrir folio ni manda `ritmo`). Lo que NO lo lleva es el cíclico.
  it('⛔ un total abierto a mano (adhoc) SÍ lleva cuadre a cero; un cíclico NO: lo no contado no se vuelve faltante', () => {
    const base: EntradaIndicadores = {
      lectura: { ok: true, leido_en: 'x' },
      folio: { id: 'f', folio: 'F', tipo: 'full', ritmo: 'adhoc', status: 'counting', sucursal: null, tolerancia_pct: 0, vuelta_actual: 1 },
      renglones: { ok: true, datos: BASE },
      personas: { ok: true, datos: [] },
      ubicaciones_terminadas: { ok: true, datos: [] },
      rafagas: { ok: true, datos: { capturas_en_rafaga: 0, capturas_total: 0 } },
      resumen: { ok: true, datos: { capturas_vuelta_1: 0 } },
      mapa: { ok: true, datos: { estados: [], vuelta1_cerradas: 0 } },
      liberaciones: { ok: true, datos: 0 },
      linea_base: { ok: true, datos: [] },
    };
    const adhoc = calcularIndicadores(base, { horas_objetivo: 8 });
    expect(adhoc.diferencia).toMatchObject({ medido: true, valor: { neta_sin_iva: -44 } });
    const trimestral = calcularIndicadores({ ...base, folio: { ...(base.folio as NonNullable<EntradaIndicadores['folio']>), ritmo: 'trimestral' } }, { horas_objetivo: 8 });
    expect(trimestral.diferencia).toMatchObject({ medido: true, valor: { neta_sin_iva: -44 } });
    const ciclico = calcularIndicadores({ ...base, folio: { ...(base.folio as NonNullable<EntradaIndicadores['folio']>), tipo: 'cycle' } }, { horas_objetivo: 8 });
    expect(ciclico.diferencia).toMatchObject({ medido: true, valor: { neta_sin_iva: -4 } });
  });
});
