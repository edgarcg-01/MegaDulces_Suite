import { repartirDiferencias, cantidadDelRenglon, type DiferenciaInventario } from '../kepler-inventario-doctipo';
import {
  calcularAjusteContraFoto,
  csvDelLote,
  entradaDelEscritor,
  huellaDeLote,
  type NegativoFueraEntrada,
  type RenglonFolioEntrada,
} from './ajuste-contra-la-foto';

/**
 * `[ICR.Z1.9]` `[ICR.Z7]` La regla del ajuste contra la FOTO, sin base (la integración contra
 * Postgres real está en `ajuste-kepler.it.spec.ts`).
 */
const r = (o: Partial<RenglonFolioEntrada> & { sku: string }): RenglonFolioEntrada => ({
  product_id: null, nombre: o.sku, unidad: 'PZA', foto: 0, contado: null, no_comparable: false, libro_al_generar: null,
  costo_folio: null, costo_resuelto: 10, costo_fuente_resuelto: 'kdik.c16', costo_veredicto: 'ok', ...o,
});
const neg = (sku: string, libro: number, costo: number | null = 2): NegativoFueraEntrada => ({
  product_id: null, sku, nombre: sku, libro_al_generar: libro, costo_resuelto: costo, costo_fuente_resuelto: 'kdik.c16', costo_veredicto: 'ok',
});
const OP = { siembra_con_negativos: false, libro_medido: true, fecha_documento: '2026-12-02' };
const lote = (c: ReturnType<typeof calcularAjusteContraFoto>, seccion: string, doc: string) =>
  c.lotes.find((l) => l.seccion === seccion && l.documento === doc);

describe('[ICR.Z7] ajuste contra la foto del corte', () => {
  it('faltante, sobrante y «pasa a cero»: contado − foto, nunca contra el libro vivo', () => {
    const c = calcularAjusteContraFoto([
      r({ sku: 'F', foto: 10, contado: 7, libro_al_generar: -99 }), // el libro de hoy NO cuenta: la foto manda
      r({ sku: 'S', foto: 4, contado: 6 }),
      r({ sku: 'Z', foto: 5, contado: null }),
      r({ sku: 'I', foto: 3, contado: 3 }),
    ], [], OP);
    const ent = lote(c, 'folio', 'N-A-30')!;
    const sal = lote(c, 'folio', 'N-D-30')!;
    expect(ent.renglones.map((x) => [x.sku, x.cantidad, x.caso])).toEqual([['S', 2, 'sobrante']]);
    expect(sal.renglones.map((x) => [x.sku, x.cantidad, x.caso])).toEqual([['F', 3, 'faltante'], ['Z', 5, 'no_contado_pasa_a_cero']]);
    expect(sal.importe_sin_iva).toBe(80);
    expect(c.bloqueos).toEqual([]);
  });

  it('negativos: a2 (foto negativa), a3/a5 (aplastados) y a1 fuera del folio, separado', () => {
    const c = calcularAjusteContraFoto([
      r({ sku: 'A2', foto: -4, contado: null }),
      r({ sku: 'A3', foto: 0, contado: null, libro_al_generar: -6 }),
      r({ sku: 'A5', foto: 0, contado: 2, libro_al_generar: -3 }),
    ], [neg('A1', -5), neg('A5', -3)], OP);
    const ent = lote(c, 'folio', 'N-A-30')!;
    expect(ent.renglones.map((x) => [x.sku, x.cantidad, x.caso, x.fuente_cantidad])).toEqual([
      ['A2', 4, 'negativo_no_contado', 'foto'],
      ['A3', 6, 'negativo_aplastado_no_contado', 'libro_al_generar'],
      ['A5', 5, 'negativo_aplastado_contado', 'foto_y_libro_al_generar'], // −3 + 5 = 2 = lo contado
    ]);
    const a1 = lote(c, 'negativos_fuera_del_folio', 'N-A-30')!;
    expect(a1.renglones.map((x) => [x.sku, x.cantidad, x.caso])).toEqual([['A1', 5, 'negativo_fuera_del_folio']]);
    expect(a1.importe_sin_iva).toBe(10);
  });

  it('si la foto YA trae negativos, manda la foto: ni a1 ni a3/a5', () => {
    const c = calcularAjusteContraFoto([r({ sku: 'X', foto: 0, contado: 1, libro_al_generar: -3 })], [neg('A1', -5)],
      { ...OP, siembra_con_negativos: true });
    expect(lote(c, 'negativos_fuera_del_folio', 'N-A-30')).toBeUndefined();
    expect(lote(c, 'folio', 'N-A-30')!.renglones[0].cantidad).toBe(1);
  });

  it('foto CON negativos (siembra sin piso): −5 contado en 0 → entrada 5; contado en 4 → entrada 9; sin contar → entrada 5', () => {
    const c = calcularAjusteContraFoto([
      r({ sku: 'N0', foto: -5, contado: 0 }), r({ sku: 'N4', foto: -5, contado: 4 }), r({ sku: 'NX', foto: -5, contado: null }),
    ], [], { ...OP, siembra_con_negativos: true });
    expect(lote(c, 'folio', 'N-A-30')!.renglones.map((x) => [x.sku, x.cantidad, x.caso])).toEqual([
      ['N0', 5, 'sobrante'], ['N4', 9, 'sobrante'], ['NX', 5, 'negativo_no_contado'],
    ]);
    expect(lote(c, 'folio', 'N-D-30')).toBeUndefined();
  });

  it('⭐ folio de cuadre a cero: la cantidad es adjustment_qty; «no_ajusta_recuento» NO se exporta', () => {
    const c = calcularAjusteContraFoto([
      r({ sku: 'F', foto: 10, contado: 7, ajuste_del_cierre: -3, accion_del_cierre: 'ajusta' }),
      r({ sku: 'R', foto: 10, contado: 8, ajuste_del_cierre: 0, accion_del_cierre: 'no_ajusta_recuento' }),
      r({ sku: 'T', foto: 5, contado: 1, ajuste_del_cierre: 0, accion_del_cierre: 'capturar_documento' }),
    ], [], { ...OP, siembra_con_negativos: true, fuente: 'adjustment_qty' });
    expect(c.control_difiere).toEqual([]);
    expect(c.lotes.map((l) => [l.documento, l.renglones.map((x) => [x.sku, x.cantidad])])).toEqual([['N-D-30', [['F', 3]]]]);
    expect(c.por_capturar.map((x) => x.sku)).toEqual(['T']);
    expect(c.declarado.join(' ')).toMatch(/NO se ajustan por la acción/);
  });

  it('⭐ [ICR.13+13.O15] 13+13: lo no confirmado (no encontrado, sin equivalencia) queda en 0 y no se exporta ni bloquea', () => {
    const c = calcularAjusteContraFoto([
      r({ sku: 'A', foto: 10, contado: 14, ajuste_del_cierre: 4, accion_del_cierre: 'ajusta' }),
      r({ sku: 'D', foto: 9, contado: null, ajuste_del_cierre: 0, accion_del_cierre: 'no_ajusta_recuento' }),
      r({ sku: 'N', foto: 5, contado: 2, no_comparable: true, ajuste_del_cierre: 0, accion_del_cierre: 'no_ajusta_recuento' }),
      r({ sku: 'E', foto: -3, contado: null, ajuste_del_cierre: 0, accion_del_cierre: 'no_ajusta_recuento' }),
    ], [], { ...OP, siembra_con_negativos: true, fuente: 'adjustment_qty' });
    expect(c.bloqueos).toEqual([]);
    expect(c.control_difiere).toEqual([]);
    expect(c.lotes.filter((l) => l.seccion === 'folio').map((l) => [l.documento, l.renglones.map((x) => [x.sku, x.cantidad])])).toEqual([['N-A-30', [['A', 4]]]]);
  });

  it('⭐ [O15.1] un renglón sin clave que el cierre dejó en 0 se declara: no bloquea, no va al acta ni a los lotes', () => {
    const c = calcularAjusteContraFoto([
      r({ sku: 'A', foto: 10, contado: 14, ajuste_del_cierre: 4, accion_del_cierre: 'ajusta' }),
      r({ sku: '', foto: 0, contado: 1, ajuste_del_cierre: 0, accion_del_cierre: 'no_ajusta_recuento' }),
    ], [], { ...OP, siembra_con_negativos: true, fuente: 'adjustment_qty' });
    expect(c.bloqueos).toEqual([]);
    expect(c.acta.map((a) => a.sku)).toEqual(['A']);
    expect(c.lotes.flatMap((l) => l.renglones.map((x) => x.sku))).toEqual(['A']);
    expect(c.declarado.some((d) => d.startsWith('1 renglón(es) sin clave de Kepler'))).toBe(true);
  });

  it('⛔ PRUEBA NEGATIVA: un renglón sin clave que SÍ ajusta (o sin cierre) sigue bloqueando', () => {
    const conAjuste = calcularAjusteContraFoto([r({ sku: '', foto: 0, contado: 1, ajuste_del_cierre: 1, accion_del_cierre: 'ajusta' })], [],
      { ...OP, siembra_con_negativos: true, fuente: 'adjustment_qty' });
    expect(conAjuste.bloqueos.map((b) => b.sku)).toEqual(['(sin SKU)']);
    const sinCierre = calcularAjusteContraFoto([r({ sku: '', foto: 0, contado: 1 })], [], { ...OP, siembra_con_negativos: true });
    expect(sinCierre.bloqueos.map((b) => b.sku)).toEqual(['(sin SKU)']);
  });

  it('⛔ PRUEBA NEGATIVA: un renglón sin equivalencia que SÍ ajusta sigue bloqueando', () => {
    const c = calcularAjusteContraFoto([r({ sku: 'N', foto: 5, contado: 2, no_comparable: true, ajuste_del_cierre: -3, accion_del_cierre: 'ajusta' })], [],
      { ...OP, siembra_con_negativos: true, fuente: 'adjustment_qty' });
    expect(c.bloqueos.map((b) => b.sku)).toEqual(['N']);
  });

  it('⛔ PRUEBA NEGATIVA: si adjustment_qty difiere del control (o falta), se reporta', () => {
    const c = calcularAjusteContraFoto([
      r({ sku: 'F', foto: 10, contado: 7, ajuste_del_cierre: -5, accion_del_cierre: 'ajusta' }),
      r({ sku: 'N', foto: 10, contado: 7, ajuste_del_cierre: null }),
      r({ sku: 'R', foto: 10, contado: 8, ajuste_del_cierre: -2, accion_del_cierre: 'no_ajusta_recuento' }),
    ], [], { ...OP, siembra_con_negativos: true, fuente: 'adjustment_qty' });
    expect(c.control_difiere).toEqual([
      { sku: 'F', ajuste_del_cierre: -5, control: -3 },
      { sku: 'N', ajuste_del_cierre: null, control: -3 },
      { sku: 'R', ajuste_del_cierre: -2, control: 0 },
    ]);
  });

  it('libro NO medido: a1 no se inventa y se DECLARA', () => {
    const c = calcularAjusteContraFoto([r({ sku: 'X', foto: 0, contado: 1, libro_al_generar: -3 })], [neg('A1', -5)],
      { ...OP, libro_medido: false });
    expect(lote(c, 'negativos_fuera_del_folio', 'N-A-30')).toBeUndefined();
    expect(c.declarado.join(' ')).toMatch(/NO MEDIDO/);
  });

  it('⛔ sin costo = null y NO se suma (nunca $0)', () => {
    const c = calcularAjusteContraFoto([r({ sku: 'N', foto: 5, contado: 1, costo_resuelto: null }), r({ sku: 'K', foto: 5, contado: 4, costo_resuelto: 0 })], [], OP);
    const sal = lote(c, 'folio', 'N-D-30')!;
    expect(sal.renglones.every((x) => x.costo_unitario === null && x.importe_sin_iva === null)).toBe(true);
    expect(sal.renglones_sin_costo).toBe(2);
    expect(sal.importe_sin_iva).toBe(0);
    expect(c.declarado.join(' ')).toMatch(/sin costo/);
  });

  it('el costo congelado del folio manda sobre el resolvedor y dice su fuente', () => {
    const c = calcularAjusteContraFoto([r({ sku: 'C', foto: 2, contado: 0, costo_folio: 3.5 })], [], OP);
    const x = lote(c, 'folio', 'N-D-30')!.renglones[0];
    expect([x.costo_unitario, x.importe_sin_iva, x.costo_fuente]).toEqual([3.5, 7, 'renglón del folio (congelado al abrir)']);
  });

  it('⛔ PRUEBA NEGATIVA: contado sin equivalencia o SKU repetido bloquea, no se ajusta', () => {
    const c = calcularAjusteContraFoto([r({ sku: 'B', foto: 2, contado: 1, no_comparable: true }), r({ sku: 'D', foto: 1, contado: 0 }), r({ sku: 'D', foto: 1, contado: 0 })], [], OP);
    expect(c.bloqueos.map((b) => b.sku)).toEqual(['B', 'D']);
  });

  it('idempotencia: mismo cálculo = misma huella; otra cantidad u otra fecha = otra huella; el costo no la mueve', () => {
    const a = calcularAjusteContraFoto([r({ sku: 'F', foto: 10, contado: 7 })], [], OP);
    const b = calcularAjusteContraFoto([r({ sku: 'F', foto: 10, contado: 7 })], [], OP);
    const otraCant = calcularAjusteContraFoto([r({ sku: 'F', foto: 10, contado: 6 })], [], OP);
    const otraFecha = calcularAjusteContraFoto([r({ sku: 'F', foto: 10, contado: 7 })], [], { ...OP, fecha_documento: '2026-12-03' });
    const otroCosto = calcularAjusteContraFoto([r({ sku: 'F', foto: 10, contado: 7, costo_resuelto: 99 })], [], OP);
    expect(a.lotes[0].huella).toBe(b.lotes[0].huella);
    expect(otraCant.lotes[0].huella).not.toBe(a.lotes[0].huella);
    expect(otraFecha.lotes[0].huella).not.toBe(a.lotes[0].huella);
    expect(otroCosto.lotes[0].huella).toBe(a.lotes[0].huella);
    expect(huellaDeLote('folio', 'N-D-30', '2026-12-02', a.lotes[0].renglones)).toBe(a.lotes[0].huella);
  });

  it('el escritor recibe la FECHA DEL CORTE y la diferencia contra la foto; su reparto = los lotes', () => {
    const c = calcularAjusteContraFoto([
      r({ sku: 'F', foto: 10, contado: 7 }), r({ sku: 'S', foto: 4, contado: 6 }), r({ sku: 'I', foto: 3, contado: 3 }),
      r({ sku: 'A5', foto: 0, contado: 2, libro_al_generar: -3 }),
    ], [neg('A1', -5)], OP);
    const e = entradaDelEscritor(c, { count_id: 'x', folio: 'INV-2026-00099', kepler_code: '04', fecha_documento: '2026-12-02' });
    expect(e.fecha).toBe('2026-12-02');
    expect(e.lineas).toHaveLength(5); // el acta lleva TODO lo contado, también lo que no difiere (I) y a1 con 0
    // Lo que haría el adapter con `diferencia_contra_foto` (existencia = contado − diferencia):
    const filas: DiferenciaInventario[] = e.lineas.map((l) => ({ sku: l.sku, nombre: l.nombre, contado: l.contado,
      diferencia: l.diferencia_contra_foto!, existencia: l.contado - l.diferencia_contra_foto! }));
    const rep = repartirDiferencias(filas);
    const entradas = Object.fromEntries(rep.entrada.map((f) => [f.sku, cantidadDelRenglon('entrada', f)]));
    const salidas = Object.fromEntries(rep.salida.map((f) => [f.sku, cantidadDelRenglon('salida', f)]));
    const lotesEnt = Object.fromEntries(c.lotes.filter((l) => l.documento === 'N-A-30').flatMap((l) => l.renglones).map((x) => [x.sku, x.cantidad]));
    const lotesSal = Object.fromEntries(c.lotes.filter((l) => l.documento === 'N-D-30').flatMap((l) => l.renglones).map((x) => [x.sku, x.cantidad]));
    expect(entradas).toEqual(lotesEnt);
    expect(salidas).toEqual(lotesSal);
  });

  it('el CSV dice unidad, SIN IVA, fecha del corte y deja vacío el costo que no hay', () => {
    const c = calcularAjusteContraFoto([r({ sku: 'N', foto: 5, contado: 1, costo_resuelto: null })], [], OP);
    const csv = csvDelLote({ folio: 'INV-1', kepler_code: '04', documento: 'N-D-30', seccion: 'folio', fecha_documento: '2026-12-02', fecha_corte_fuente: 'created_at' }, c.lotes[0].renglones);
    expect(csv).toMatch(/SIN IVA/);
    expect(csv).toMatch(/unidad base de Kepler/);
    expect(csv).toMatch(/apertura del folio/);
    expect(csv).toMatch(/\r\n1,N,N,PZA,4\.0000,,,faltante,/);
  });
});
