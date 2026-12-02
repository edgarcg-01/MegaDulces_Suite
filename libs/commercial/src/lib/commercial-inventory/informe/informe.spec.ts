/**
 * `[ICR.Z.K]` El armado del informe final, con casos hechos a mano.
 *
 * ⭐ El caso grande es la HOJA DE RESPUESTAS de la mini-simulación del PM
 * (`FASE_ICR_ANEXO_SIMULACION_2026-12-02.md`, la misma de `simulacion-inventario-total.it.spec.ts`):
 * diez productos, neta ajustada −$304, bruta $1,748, P4 aparte (+$320, se captura el traspaso).
 * Las cifras esperadas de abajo se sacaron a mano de esa hoja, no del código.
 */
import type { AjusteLote, AjusteResumen, InformeDelInventario } from '@megadulces/contracts';
import { calcularIndicadores, type EntradaIndicadores, type RenglonLeido } from '../indicadores/indicadores';
import { CAUSAS_DE_DIFERENCIA } from '../cuadre-a-cero';
import { CLASE_DE_MERMA_POR_CAUSA, ROTULO_DE_CLASE } from './clase-de-merma';
import { armarInforme, armarVersion, huellaDe, netoDeLosLotesDelFolio, pesos, type ExtrasDelInforme } from './informe';

const R = (p: Partial<RenglonLeido> & { foto: number }): RenglonLeido => ({
  contado: null, count_1: null, count_2: null, costo: null, no_comparable: false, fijado_a_mano: false, ...p,
});

// La hoja: [producto, libro, final, costo, causa, ajuste del cierre]
const HOJA: [string, number, number, number, string | null, number][] = [
  ['P1', 20, 12, 100, 'merma', -8],
  ['P2', -5, 0, 50, 'negativo_kepler', 5],
  ['P3', -3, 4, 50, 'negativo_kepler', 7],
  ['P4', 2, 10, 40, 'transferencia', 0],
  ['P5', 30, 18, 10, 'unidad_costo', -12],
  ['P6', 12, 0, 8, 'merma', -12],
  ['P7', 15, 15, 20, null, 0],
  ['P8', 100, 102, 1, 'dentro_tolerancia', 2],
  ['P9', 0, 4, 30, 'encontrado', 4],
  ['P11', 50, 48, 5, 'merma', -2],
];
const ROT = new Map(CAUSAS_DE_DIFERENCIA.map((c) => [c.code, c.label] as const));
const RENGLONES: RenglonLeido[] = HOJA.map(([p, libro, fin, costo, causa, aj]) =>
  R({ item_id: `i-${p}`, sku: `SKU${p}`, nombre: `SIM ${p}`, unidad: 'PZA', foto: libro, contado: fin, count_1: fin, count_2: fin, costo, causa_code: causa, causa: causa ? ROT.get(causa) ?? causa : null, ajuste: aj }),
);

const entrada = (over: Partial<EntradaIndicadores> = {}): EntradaIndicadores => ({
  lectura: { ok: true, leido_en: '2026-12-02T12:00:00.000Z' },
  folio: { id: 'f', folio: 'INV-SIM', tipo: 'full', ritmo: null, status: 'reconciled', sucursal: '99', tolerancia_pct: 5, vuelta_actual: 2, almacen: 'Almacén SIM', cut_at: '2026-12-02T06:00:00.000Z', abierto_en: '2026-12-02T05:00:00.000Z', cerrado_en: '2026-12-02T20:00:00.000Z' },
  renglones: { ok: true, datos: RENGLONES },
  personas: { ok: true, datos: [{ capturas: 20, min_activos: 30, min_presente: 60 }] },
  ubicaciones_terminadas: { ok: true, datos: [{ zona: 'T', vuelta: 1, minutos: 6, liberada: false }] },
  rafagas: { ok: true, datos: { capturas_en_rafaga: 0, capturas_total: 20 } },
  resumen: { ok: true, datos: { capturas_vuelta_1: 12, capturas: 20, personas: 6, horas: 3 } },
  mapa: { ok: true, datos: { estados: ['cerrada', 'cerrada', 'cerrada', 'cerrada', 'cerrada', 'cerrada', 'cerrada'], vuelta1_cerradas: 7 } },
  liberaciones: { ok: true, datos: 1 },
  linea_base: { ok: true, datos: [{ suc: '99', fecha: '2026-09-17', contados: 100, tipo: 'conteo', exactitud_pct: 61 }] },
  recuentos: { ok: true, datos: { no_esta: 1 } },
  muestras: { ok: true, datos: { revisadas: 20, fallas: 0, zonas: 2 } },
  firmas: { ok: true, datos: { firmas: 2, ultima_en: '2026-12-02T15:00:00.000Z' } },
  segregacion: { ok: true, datos: { reconcilio_quien_conto: false } },
  causas_desde: 'tabla',
  ...over,
});

const lote = (documento: 'N-A-30' | 'N-D-30', importe: number, extra: Partial<AjusteLote> = {}): AjusteLote => ({
  id: `l-${documento}`, seccion: 'folio', documento, documento_nombre: documento, estado: 'generado', fecha_documento: '2026-12-02', huella: 'h',
  renglones: 4, cantidad_total: 18, importe_sin_iva: importe, renglones_sin_costo: 0, via: null, exportado_at: null, exportado_por: null,
  kepler_folio: null, acusado_at: null, acusado_por: null, contraajuste_de: null, difiere_del_calculo: false, ...extra,
});
// E de la hoja: N-A-30 +$722, N-D-30 −$1,026 → neto −$304.
const AJUSTE = (lotes: AjusteLote[] = [lote('N-A-30', 722), lote('N-D-30', 1026)]): AjusteResumen => ({
  count_id: 'f', folio: 'INV-SIM', tipo: 'full', estado_folio: 'reconciled', kepler_code: '99', fecha_corte: '2026-12-02', fecha_corte_fuente: 'cut_at',
  fecha_documento: '2026-12-02', siembra_con_negativos: true, libro_medido: true, bruto: { entradas_sin_iva: 722, salidas_sin_iva: 1026 }, neto_sin_iva: -304,
  renglones_sin_costo: 0, lotes, bloqueos: [], fuente_del_ajuste: 'adjustment_qty', control_difiere: [],
  se_resuelve_capturando: [{ sku: 'SKUP4', nombre: 'SIM P4', unidad: 'PZA', diferencia: 8, causa: 'transferencia', causa_nombre: 'Traspaso' }],
  documentos_candidatos: [], filtro_por_accion_medido: true, declarado: [],
  escritor: { puede_escribir: false, interruptor_sucursal: null, variable_de_entorno: false, motivos: [] }, terminado: false, falta: ['acuse de N-A-30', 'acuse de N-D-30'],
});

const extras = (over: Partial<ExtrasDelInforme> = {}): ExtrasDelInforme => ({
  leido_en: '2026-12-02T21:00:00.000Z',
  renglones: { ok: true, datos: RENGLONES },
  clases: { ok: true, datos: { desde: 'tabla', mapa: CLASE_DE_MERMA_POR_CAUSA } },
  categorias: {
    ok: true,
    datos: Object.fromEntries(HOJA.map(([p], k) => [`i-${p}`, { departamento: k % 2 ? 'DULCES' : 'BOTANAS', categoria: k < 5 ? 'PALETA CARAMELO' : null, familia: k < 3 ? 'LA ROSA MAZAPAN' : null }])),
  },
  promociones: { ok: true, datos: [{ sku: '00106', nombre: '2 EXH CH CANELS = GRATIS 1', existencia: 284, unidad: 'unidad base de Kepler' }] },
  anterior: { ok: true, datos: { fuente: 'kepler', fecha: '2026-09-17', contado_sin_iva: 5000, entradas_sin_iva: 100, salidas_sin_iva: 400, neta_sin_iva: -300, bruta_sin_iva: 500, productos_contados: 100, productos_con_salida: 7 } },
  faltantes_previos: { ok: true, datos: ['SKUP1', 'SKUP3'] },
  venta: { ok: true, datos: { venta: { desde: '2026-09-18', hasta: '2026-12-02', desde_origen: 'inventario_anterior_kepler', documentos: 900, venta_sin_impuestos: 12000, costo_de_venta_sin_iva: 10000, costo_de_venta_motivo: null }, vendidos: ['SKUP1', 'SKUP5'] } },
  hallazgos: { ok: true, datos: [] },
  expedientes: { ok: true, datos: [] },
  versiones: { ok: true, datos: { versiones: [], firmas: [] } },
  aprobaciones: { ok: true, datos: [{ quien: 'AP2', en: '2026-12-02T19:00:00.000Z', valor_sin_iva: 1748, vigente: true }] },
  recuentos: { ok: true, datos: { enviados: 2, encontrados: 1, no_estaban: 1 } },
  exclusiones: { ok: true, datos: [{ tipo: 'Tránsito', nota: 'Traspaso SIMTR1 en camino' }] },
  actas: { ok: true, datos: [{ vuelta: 1, firmo: 'S1', en: '2026-12-02T10:00:00.000Z' }] },
  otras_sucursales: { ok: true, datos: 0 },
  codigos_cruzados: { ok: true, datos: { medido: true, codigos: [], sin_codigo_escaneado: false } },
  por_tipo: {
    ok: true,
    datos: {
      medido: true, count_id: 'f',
      partes: [
        { item_id: 'i-P6', product_id: null, slot: 'count_1', inventory_class: 'danado', efecto: 'merma_conocida', origen: 'nivel', cantidad: 3, capturas: 1 },
        { item_id: 'i-P6', product_id: null, slot: 'count_2', inventory_class: 'danado', efecto: 'merma_conocida', origen: 'nivel', cantidad: 2, capturas: 1 },
        { item_id: 'i-P8', product_id: null, slot: 'count_2', inventory_class: 'ajeno', efecto: 'ajeno', origen: 'nivel', cantidad: 10, capturas: 1 },
        { item_id: 'i-P1', product_id: null, slot: 'count_2', inventory_class: 'venta', efecto: 'vendible', origen: 'nivel', cantidad: 12, capturas: 1 },
      ],
      totales: [],
      cambiados_despues_del_corte: [{ bin_id: 'b', code: 'TA011', inventory_class: 'danado', set_at: '2026-12-02T15:00:00.000Z' }],
    },
  },
  ajuste: { ok: true, datos: AJUSTE() },
  folio_status: 'reconciled',
  ...over,
});

const armar = (e: EntradaIndicadores = entrada(), x: ExtrasDelInforme = extras()): InformeDelInventario =>
  armarInforme('f', calcularIndicadores(e, { horas_objetivo: 8 }), x);

describe('[ICR.Z.K] informe final · el control de la simulación', () => {
  it('⭐ neto del informe = neto de E = −$304 (hoja del PM), y la bruta $1,748', () => {
    const i = armar();
    expect(netoDeLosLotesDelFolio(AJUSTE())).toBe(-304);
    expect(i.resumen.neta).toMatchObject({ medido: true, valor: { sin_iva: -304, base: 'ajuste_del_cierre', aparte_sin_iva: 320 } });
    expect(i.resumen.bruta).toMatchObject({ medido: true, valor: { sin_iva: 1748 } });
    expect(i.registro.neto_sin_iva).toMatchObject({ medido: true, valor: -304 });
    expect(i.resumen.conclusion[0]).toContain(`${pesos(-304)} a costo sin IVA`);
  });
  it('⛔ negativa: si E dice otra cosa, la neta NO se publica (dos implementaciones que no cuadran)', () => {
    const i = armar(entrada(), extras({ ajuste: { ok: true, datos: AJUSTE([lote('N-A-30', 722), lote('N-D-30', 1000)]) } }));
    expect(i.resumen.neta.medido).toBe(false);
    if (!i.resumen.neta.medido) {
      expect(i.resumen.neta.motivo).toContain('no cuadran');
      expect(i.resumen.neta.parcial?.sin_iva).toBe(-304);
    }
  });
  it('con contraajustes el cruce se declara imposible (no se compara un neto que ya no es el del cierre)', () => {
    expect(netoDeLosLotesDelFolio(AJUSTE([lote('N-A-30', 722), lote('N-D-30', 1026, { estado: 'contraajustado' })]))).toBeNull();
  });
});

describe('[ICR.Z.K] informe final · merma por clase y % explicado (a mano)', () => {
  const i = armar();
  it('puente: libro $2,726 → contado $2,742 (diferencia física +$16 = −$304 ajustado + $320 por capturar)', () => {
    expect(i.libro_al_conteo.puente).toMatchObject({ medido: true, valor: { libro_sin_iva: 2726, contado_sin_iva: 2742 } });
  });
  it('desconocida −$784 (bruta $1,028), administrativa +$800 (bruta $1,040), conocida no aparece', () => {
    expect(i.merma.por_clase.medido).toBe(true);
    const f = i.merma.por_clase.medido ? i.merma.por_clase.valor : [];
    const de = (g: string) => f.find((x) => x.grupo === g);
    expect(de(ROTULO_DE_CLASE.desconocida)).toMatchObject({ neta_sin_iva: -784, bruta_sin_iva: 1028, renglones: 5 });
    expect(de(ROTULO_DE_CLASE.administrativa)).toMatchObject({ neta_sin_iva: 800, bruta_sin_iva: 1040, renglones: 4 });
    expect(de(ROTULO_DE_CLASE.conocida)).toBeUndefined();
    expect(i.merma.conclusion).toContain(`merma desconocida ${pesos(-784)}`);
  });
  it('% de la bruta explicada = 1,040 / 2,068 = 50.3 %', () => {
    expect(i.resumen.bruta_explicada).toMatchObject({ medido: true, valor: { pct: 50.3, explicada_sin_iva: 1040, bruta_sin_iva: 2068 } });
  });
  it('% de la venta = −304 / 10,000 (costo de lo vendido) = −3.04 %', () => {
    expect(i.resumen.pct_de_la_venta).toMatchObject({ medido: true, valor: { pct: -3.04, base: 'costo_de_lo_vendido' } });
  });
  it('errores administrativos por causa: traspaso +$320, negativos +$600, unidad −$120', () => {
    const a = i.merma.administrativos.medido ? i.merma.administrativos.valor : [];
    expect(a.find((x) => x.grupo === ROT.get('transferencia'))?.neta_sin_iva).toBe(320);
    expect(a.find((x) => x.grupo === ROT.get('negativo_kepler'))?.neta_sin_iva).toBe(600);
    expect(a.find((x) => x.grupo === ROT.get('unidad_costo'))?.neta_sin_iva).toBe(-120);
  });
  it('riesgo: P1 faltó también la vez anterior; P6 y P11 faltan sin haberse vendido', () => {
    const rep = i.merma.riesgo_faltante_repetido.medido ? i.merma.riesgo_faltante_repetido.valor.map((r) => r.sku) : [];
    expect(rep).toEqual(['SKUP1']);
    const sv = i.merma.riesgo_sin_venta.medido ? i.merma.riesgo_sin_venta.valor.map((r) => r.sku).sort() : [];
    expect(sv).toEqual(['SKUP11', 'SKUP6']);
    expect(i.merma.riesgo_tamano_chico.medido).toBe(false);
  });
  it('top 20: P1 primero (−$800)', () => {
    const t = i.merma.top_20.medido ? i.merma.top_20.valor : [];
    expect(t[0]).toMatchObject({ sku: 'SKUP1', valor_sin_iva: -800 });
    expect(t).toHaveLength(9); // P7 cuadra: no está.
  });
  it('departamento: cubre todo → medido; familia de la merma desconocida casi sin dato → PARCIAL, no cero; promociones listadas', () => {
    expect(i.libro_al_conteo.por_departamento.medido).toBe(true);
    expect(i.merma.promociones_con_existencia).toMatchObject({ medido: true, valor: [{ sku: '00106', existencia: 284 }] });
    const fam = i.merma.desconocida_por_familia;
    expect(fam.medido).toBe(false);
    if (!fam.medido) {
      expect(fam.motivo).toContain('Kepler sólo tiene familia');
      expect(fam.parcial?.some((x) => x.grupo === 'Sin familia en Kepler')).toBe(true);
    }
  });
});

describe('[ICR.Z.K] informe final · tipos de ubicación (agente M)', () => {
  const i = armar();
  it('merma conocida contada: P6 en «Dañado», su ÚLTIMA vuelta (2 × $8 = $16), no la suma de las dos', () => {
    expect(i.merma.merma_conocida_por_ubicacion).toMatchObject({ medido: true, valor: [{ tipo: 'danado', productos: 1, valor_sin_iva: 16 }] });
  });
  it('ajeno contado y fuera del ajuste: P8 10 × $1 = $10; lo vendible no aparece', () => {
    expect(i.alcance.contado_fuera_del_ajuste).toMatchObject({ medido: true, valor: [{ tipo: 'ajeno', productos: 1, valor_sin_iva: 10 }] });
  });
  it('tipo cambiado después del corte: sale como alerta en calidad', () => {
    expect(i.calidad.tipos_cambiados_despues_del_corte).toMatchObject({ medido: true, valor: [{ codigo: 'TA011' }] });
  });
  it('sin la migración del tipo: NO MEDIDO con el motivo del agente M, no una lista vacía', () => {
    const j = armar(entrada(), extras({ por_tipo: { ok: true, datos: { medido: false, count_id: 'f', motivo: 'falta la migración del tipo de ubicación' } } }));
    expect(j.merma.merma_conocida_por_ubicacion).toMatchObject({ medido: false, motivo: 'falta la migración del tipo de ubicación' });
  });
});

describe('[ICR.Z1.17] informe final · códigos de barras por corregir en Kepler', () => {
  it('un renglón por código, con lo que reconoce el catálogo, lo que era, veces y quién; responsable Compras', () => {
    const i = armar(entrada(), extras({ codigos_cruzados: { ok: true, datos: { medido: true, sin_codigo_escaneado: false, codigos: [
      { barcode: '750', tipo: 'cruzado', el_catalogo_dice: [{ product_id: 'p1', sku: '0010', nombre: 'Kinder chico' }], era: { product_id: 'p2', sku: '0020', nombre: 'Kinder grande' }, quienes: [{ user_id: 'u', nombre: 'Laura', veces: 3 }], veces: 3 },
    ] } } }));
    expect(i.merma.codigos_por_corregir).toMatchObject({ medido: true, valor: { responsable: expect.stringContaining('Compras'), codigos: [
      { barcode: '750', tipo: 'cruzado', reconoce_como: [{ sku: '0010', nombre: 'Kinder chico' }], era: { sku: '0020' }, veces: 3, quienes: [{ nombre: 'Laura', veces: 3 }] },
    ] } });
  });
  it('ninguno: lista vacía MEDIDA (la pantalla dice «Ningún código de barras marcó otro producto.»)', () => {
    expect(armar().merma.codigos_por_corregir).toMatchObject({ medido: true, valor: { codigos: [] } });
  });
  it('⛔ sin un solo código escaneado en el folio: NO MEDIDO, no «ninguno»', () => {
    const i = armar(entrada(), extras({ codigos_cruzados: { ok: true, datos: { medido: true, codigos: [], sin_codigo_escaneado: true } } }));
    expect(i.merma.codigos_por_corregir.medido).toBe(false);
    expect(i.no_medido.some((m) => m.cifra === 'Códigos de barras por corregir en Kepler')).toBe(true);
  });
  it('sin la migración del agente S: NO MEDIDO con su motivo', () => {
    const i = armar(entrada(), extras({ codigos_cruzados: { ok: true, datos: { medido: false, motivo: 'Falta la migración de productos sin nombre (ICR.Z1.17).' } } }));
    expect(i.merma.codigos_por_corregir).toMatchObject({ medido: false, motivo: 'Falta la migración de productos sin nombre (ICR.Z1.17).' });
  });
});

describe('[ICR.Z.K] informe final · lo no medido nunca es cero ni verde', () => {
  it('sin inventario anterior: % de la venta y faltante repetido NO MEDIDOS', () => {
    const i = armar(entrada(), extras({ venta: { ok: true, datos: null }, anterior: { ok: true, datos: null } }));
    expect(i.resumen.pct_de_la_venta.medido).toBe(false);
    expect(i.merma.riesgo_faltante_repetido.medido).toBe(false);
    expect(i.comparativo.anterior.medido).toBe(false);
    expect(i.no_medido.some((m) => m.cifra === 'Diferencia como % de la venta')).toBe(true);
  });
  it('costo de lo vendido que no llegó a tiempo: el % sale contra la venta sin impuestos y lo DICE (base mezclada)', () => {
    const v = { venta: { desde: '2026-09-18', hasta: '2026-12-02', desde_origen: 'inventario_anterior_kepler' as const, documentos: 9, venta_sin_impuestos: 500, costo_de_venta_sin_iva: null, costo_de_venta_motivo: 'pasó de 1500ms' }, vendidos: null };
    const i = armar(entrada(), extras({ venta: { ok: true, datos: v } }));
    expect(i.resumen.pct_de_la_venta).toMatchObject({ medido: true, valor: { pct: -60.8, base: 'venta_sin_impuestos' } });
    expect(i.resumen.pct_de_la_venta.universo).toContain('bases mezcladas');
    expect(i.merma.riesgo_sin_venta.medido).toBe(false);
  });
  it('si G y E no cuadran, el % de la venta tampoco se publica solo', () => {
    const i = armar(entrada(), extras({ ajuste: { ok: true, datos: AJUSTE([lote('N-A-30', 722), lote('N-D-30', 1000)]) } }));
    expect(i.resumen.pct_de_la_venta.medido).toBe(false);
  });
  it('sin mapa: la cobertura sale «no_medido» en el semáforo, nunca verde', () => {
    const i = armar(entrada({ mapa: { ok: true, datos: { estados: [], vuelta1_cerradas: 0 } } }));
    expect(i.resumen.semaforo.find((s) => s.control === 'Cobertura')?.estado).toBe('no_medido');
  });
  it('renglones que no se pudieron leer: la merma por clase es NO MEDIDA (no una tabla vacía)', () => {
    const fallo = { ok: false as const, error: 'timeout' };
    const i = armar(entrada({ renglones: fallo }), extras({ renglones: fallo }));
    expect(i.merma.por_clase.medido).toBe(false);
    expect(i.resumen.bruta_explicada.medido).toBe(false);
  });
  it('el área (tienda / bodega) siempre se declara: el libro es por producto', () => {
    const i = armar();
    expect(i.libro_al_conteo.por_area.medido).toBe(false);
    expect(i.no_medido.some((m) => m.cifra === 'Por área (tienda / bodega)')).toBe(true);
  });
  it('sin la columna de clase: el % explicado sale parcial y lo dice', () => {
    const i = armar(entrada(), extras({ clases: { ok: false, error: 'la columna clase_de_merma todavía no existe' } }));
    expect(i.resumen.bruta_explicada.medido).toBe(false);
    if (!i.resumen.bruta_explicada.medido) expect(i.resumen.bruta_explicada.motivo).toContain('espejo en código');
  });
  it('sin hallazgos: las acciones principales NO MEDIDAS y Dirección ve que falta el plan', () => {
    const i = armar();
    expect(i.resumen.acciones_principales.medido).toBe(false);
    expect(i.hallazgos.editable).toBe(true);
  });
});

describe('[ICR.Z.K] informe final · versión y firmas', () => {
  it('sin versiones: «sin guardar», versión 1, faltan los 5 papeles', () => {
    const v = armarVersion({ ok: true, datos: { versiones: [], firmas: [] } }, 'h1');
    expect(v).toMatchObject({ medido: true, valor: { version: 1, estado: 'sin_guardar', difiere_de_lo_firmado: false } });
    if (v.medido) expect(v.valor.faltan).toHaveLength(5);
  });
  it('firmada con otra huella: difiere de lo firmado', () => {
    const v = armarVersion(
      { ok: true, datos: { versiones: [{ version: 1, estado: 'firmado', cambios: null, huella: 'h-vieja', firmado_en: 'x' }], firmas: [{ papel: 'capitan', rotulo: 'Capitán', persona: 'CAP', user_id: 'u', firmado_en: 'x', nota: null }] } },
      'h-nueva',
    );
    expect(v).toMatchObject({ medido: true, valor: { estado: 'firmado', difiere_de_lo_firmado: true, huella_firmada: 'h-vieja' } });
    if (v.medido) expect(v.valor.faltan).not.toContain('capitan');
  });
  it('última versión firmada → los hallazgos no son editables', () => {
    const i = armar(entrada(), extras({ versiones: { ok: true, datos: { versiones: [{ version: 1, estado: 'firmado', cambios: null, huella: 'h', firmado_en: 'x' }], firmas: [] } } }));
    expect(i.hallazgos.editable).toBe(false);
  });
  it('la huella no depende de la hora de lectura (se firma el contenido, no el reloj)', () => {
    const a = armar(entrada(), extras({ leido_en: '2026-12-02T21:00:00.000Z' }));
    const b = armar(entrada(), extras({ leido_en: '2026-12-03T09:00:00.000Z' }));
    const { lectura: _a, version: _va, ...ca } = a;
    const { lectura: _b, version: _vb, ...cb } = b;
    void _a; void _b; void _va; void _vb;
    expect(huellaDe(ca)).toBe(huellaDe(cb));
  });
});

describe('[ICR.Z.K] espejo de la clase de merma', () => {
  it('las 19 causas del catálogo tienen clase en el espejo, y nada más', () => {
    expect(Object.keys(CLASE_DE_MERMA_POR_CAUSA).sort()).toEqual(CAUSAS_DE_DIFERENCIA.map((c) => c.code).sort());
  });
});
