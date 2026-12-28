/**
 * `[ICR.8E.34]` Salida de todo, entrada de lo contado y entrada de Prevención. El valor esperado se saca a mano del caso,
 * y el control es independiente del reparto: por producto, lo que entra menos lo que sale es la diferencia del cierre.
 */
import { calcularAjusteContraFoto, type RenglonFolioEntrada } from './ajuste-contra-la-foto';
import { cuadraConKepler, enSalidaYEntrada, type ProductoDePrevencion } from './salida-y-entrada';

const FECHA = '2026-12-02';
/** `foto` = Kepler al corte; `aq` = lo que movió el cierre. */
const p = (sku: string, foto: number, contado: number | null, aq: number, x: Partial<RenglonFolioEntrada> = {}): RenglonFolioEntrada => ({
  product_id: null, sku, nombre: `Producto ${sku}`, unidad: 'PZA', foto, contado, no_comparable: false, libro_al_generar: null,
  costo_folio: 10, costo_resuelto: null, costo_fuente_resuelto: null, costo_veredicto: null,
  ajuste_del_cierre: aq, accion_del_cierre: aq === 0 && contado !== foto ? 'no_ajusta' : 'ajusta', ...x,
});
const FOLIO = [
  p('A', 100, 90, -10), // confirmado con faltante
  p('B', 40, 40, 0), // confirmado, cuadra
  p('C', 0, 7, 7), // Kepler no lo tenía
  p('D', -5, 3, 8), // negativo
  p('E', 12, 0, -12), // nadie lo encontró y se dejó en cero
  p('F', 0, 0, 0), // no hay y no hubo
  p('P1', 100, 60, 0), // de Prevención
  p('P2', 50, 80, 0), // de Prevención
];
const neto = (folio = FOLIO) => calcularAjusteContraFoto(folio, [], { siembra_con_negativos: true, libro_medido: true, fecha_documento: FECHA, fuente: 'adjustment_qty' });
const prev = (...xs: Partial<ProductoDePrevencion>[]) => new Map(xs.map((x) => [x.sku as string, {
  recount_id: null, contado: false, recuento: null, kepler_al_recontar: null, movido: 0, sku: '', ...x } as ProductoDePrevencion]));
const op = (prevencion_termino: boolean) => ({ fecha_documento: FECHA, prevencion_termino });
const lote = (c: ReturnType<typeof enSalidaYEntrada>, seccion: string, documento: string) =>
  Object.fromEntries((c.lotes.find((l) => l.seccion === seccion && l.documento === documento)?.renglones ?? []).map((r) => [r.sku, r.cantidad]));

describe('[ICR.8E.34] el ajuste sale completo y entra con lo contado', () => {
  const pendiente = prev({ sku: 'P1' }, { sku: 'P2' });

  it('saca todo lo que Kepler tenía y da entrada a lo que dejó el cierre', () => {
    const c = enSalidaYEntrada(FOLIO, neto(), pendiente, op(false));
    expect(c.bloqueos).toEqual([]);
    expect(lote(c, 'folio', 'N-D-30')).toEqual({ A: 100, B: 40, E: 12, P1: 100, P2: 50 });
    expect(lote(c, 'folio', 'N-A-30')).toEqual({ A: 90, B: 40, C: 7, D: 8 });
    expect(c.lotes.map((l) => `${l.seccion} ${l.documento}`)).toEqual(['folio N-D-30', 'folio N-A-30']);
  });

  it('control: por producto, entrada menos salida es la diferencia del cierre (salvo lo de Prevención, que espera)', () => {
    const n = neto();
    const c = enSalidaYEntrada(FOLIO, n, pendiente, op(false));
    const s = lote(c, 'folio', 'N-D-30');
    const e = lote(c, 'folio', 'N-A-30');
    for (const a of n.acta.filter((x) => !x.sku.startsWith('P'))) expect([a.sku, (e[a.sku] ?? 0) - (s[a.sku] ?? 0)]).toEqual([a.sku, a.diferencia]);
    expect({ productos: c.sin_entrada, sin_iva: c.sin_entrada_sin_iva }).toEqual({ productos: 2, sin_iva: 1500 });
  });

  it('mientras Prevención no termina no hay entrada suya, aunque ya haya contado uno', () => {
    const c = enSalidaYEntrada(FOLIO, neto(), prev({ sku: 'P1', contado: true, recuento: 61 }, { sku: 'P2' }), op(false));
    expect(c.lotes.some((l) => l.seccion === 'prevencion')).toBe(false);
    expect(c.sin_entrada).toBe(2);
  });

  it('al terminar entra lo que contaron, haya o no estado la salida en Kepler cuando contaron', () => {
    // P1: 100 al corte, se vendieron 5, contaron 90. Antes de capturar la salida Kepler decía 95; después, −5.
    const con = (k1: number, k2: number) => enSalidaYEntrada(FOLIO, neto(), prev({ sku: 'P1', contado: true, recuento: 90, movido: -5, kepler_al_recontar: k1 }, { sku: 'P2', contado: true, recuento: 0, kepler_al_recontar: k2 }), op(true));
    const antes = con(95, 50);
    const despues = con(-5, 0);
    for (const c of [antes, despues]) {
      expect(lote(c, 'prevencion', 'N-A-30')).toEqual({ P1: 95 }); // 100 − 100 − 5 + 95 = 90, lo contado
      expect(c.sin_entrada).toBe(0);
      expect(c.bloqueos).toEqual([]);
      expect(c.declarado.join(' ')).not.toContain('Revisa su existencia');
    }
    expect(antes.lotes.find((l) => l.seccion === 'prevencion')?.huella).toBe(despues.lotes.find((l) => l.seccion === 'prevencion')?.huella);
  });

  it('si se vendió más de lo que hay contado, la entrada lo repone; un negativo de Prevención sube desde su negativo', () => {
    const folio = [p('P1', 10, 0, 0), p('P2', -4, 0, 0)];
    const c = enSalidaYEntrada(folio, neto(folio), prev({ sku: 'P1', contado: true, recuento: 2, movido: 12 }, { sku: 'P2', contado: true, recuento: 3 }), op(true));
    expect(lote(c, 'prevencion', 'N-A-30')).toEqual({ P2: 7 }); // −4 + 7 = 3
    expect(lote(c, 'prevencion', 'N-D-30')).toEqual({ P1: 10 }); // 10 − 10 + 12 recibidas − 10 = 2
  });

  it('sin el kárdex, bloquea y dice cuál; y si Kepler decía otra cosa, lo declara', () => {
    const c = enSalidaYEntrada(FOLIO, neto(), prev({ sku: 'P1', contado: true, recuento: 90, movido: null }, { sku: 'P2', contado: true, recuento: 1, kepler_al_recontar: 25 }), op(true));
    expect(c.bloqueos.map((b) => b.sku)).toEqual(['P1']);
    expect(c.declarado.join(' ')).toMatch(/1 producto\(s\) tenían en Kepler.*P2/);
  });

  it('las cantidades de la salida no cambian la huella cuando cambia el costo', () => {
    const caro = FOLIO.map((x) => ({ ...x, costo_folio: 99 }));
    const h = (f: RenglonFolioEntrada[]) => enSalidaYEntrada(f, neto(f), pendiente, op(false)).lotes.map((l) => l.huella);
    expect(h(caro)).toEqual(h(FOLIO));
  });
});

describe('[ICR.8E.34] el testigo: ¿lo que Kepler decía al contarlo cuadra con sus movimientos?', () => {
  it.each([
    ['la salida no estaba', 100, -5, 95, true],
    ['la salida ya estaba', 100, -5, -5, true],
    ['falta una venta que apenas llega', 100, -5, 96, true],
    ['ni una ni otra', 100, -5, 50, false],
    ['no se leyó Kepler: no acusa', 100, -5, null, true],
  ])('%s', (_n, foto, movido, kepler, espera) => {
    expect(cuadraConKepler(foto, movido, kepler)).toBe(espera);
  });
});
