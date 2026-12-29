/**
 * `[ICR.8E.44]` Sale todo, entra lo contado y la rectificación corrige lo de Prevención. El valor esperado se saca a mano
 * del caso, y el control es independiente del reparto: se captura todo en una cuenta aparte y tiene que dar lo contado.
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
  recount_id: null, contado: false, recuento: null, contado_al_cierre: null, lo_fijo_el_cierre: false, sin_ficha: false, kepler_al_recontar: null, movido: 0, sku: '', ...x } as ProductoDePrevencion]));
const P1 = { sku: 'P1', contado_al_cierre: 60 };
const P2 = { sku: 'P2', contado_al_cierre: 80 };
const op = (prevencion_termino: boolean) => ({ fecha_documento: FECHA, prevencion_termino });
type Calculo = ReturnType<typeof enSalidaYEntrada>;
const lote = (c: Calculo, seccion: string, documento: string) =>
  Object.fromEntries((c.lotes.find((l) => l.seccion === seccion && l.documento === documento)?.renglones ?? []).map((r) => [r.sku, r.cantidad]));
/** Lo que diría Kepler con los documentos capturados: arranca en la foto y suma lo que se movió aparte. */
const kepler = (c: Calculo, sku: string, foto: number, movido = 0) =>
  c.lotes.flatMap((l) => l.renglones.filter((r) => r.sku === sku).map((r) => (l.documento === 'N-A-30' ? 1 : -1) * r.cantidad)).reduce((a, b) => a + b, foto + movido);

describe('[ICR.8E.44] sale todo y entra lo contado, también lo de Prevención', () => {
  const pendiente = prev(P1, P2);

  it('saca todo lo que Kepler tenía y da entrada a todo lo contado', () => {
    const c = enSalidaYEntrada(FOLIO, neto(), pendiente, op(false));
    expect(c.bloqueos).toEqual([]);
    expect(lote(c, 'folio', 'N-D-30')).toEqual({ A: 100, B: 40, E: 12, P1: 100, P2: 50 });
    expect(lote(c, 'folio', 'N-A-30')).toEqual({ A: 90, B: 40, C: 7, D: 8, P1: 60, P2: 80 });
    expect(c.lotes.map((l) => `${l.seccion} ${l.documento}`)).toEqual(['folio N-D-30', 'folio N-A-30']);
    expect([kepler(c, 'P1', 100), kepler(c, 'P2', 50)]).toEqual([60, 80]);
  });

  it('control: por producto, entrada menos salida es la diferencia del cierre; lo de Prevención se cuenta aparte', () => {
    const n = neto();
    const c = enSalidaYEntrada(FOLIO, n, pendiente, op(false));
    const s = lote(c, 'folio', 'N-D-30');
    const e = lote(c, 'folio', 'N-A-30');
    for (const a of n.acta.filter((x) => !x.sku.startsWith('P'))) expect([a.sku, (e[a.sku] ?? 0) - (s[a.sku] ?? 0)]).toEqual([a.sku, a.diferencia]);
    // P1 pierde 40 y P2 gana 30, a 10 cada pieza.
    expect({ productos: c.sin_revisar, sin_iva: c.sin_revisar_sin_iva }).toEqual({ productos: 2, sin_iva: -100 });
  });

  it('lo que nadie encontró sale y no entra; un negativo sin conteo se queda como está', () => {
    const folio = [p('P1', 100, null, 0), p('P2', -4, null, 0)];
    const c = enSalidaYEntrada(folio, neto(folio), prev({ sku: 'P1' }, { sku: 'P2' }), op(false));
    expect(lote(c, 'folio', 'N-D-30')).toEqual({ P1: 100 });
    expect(lote(c, 'folio', 'N-A-30')).toEqual({});
    expect([kepler(c, 'P1', 100), kepler(c, 'P2', -4)]).toEqual([0, -4]);
  });

  it('un negativo contado sube a cero y suma lo contado', () => {
    const folio = [p('P1', -4, 3, 0)];
    const c = enSalidaYEntrada(folio, neto(folio), prev({ sku: 'P1', contado_al_cierre: 3 }), op(false));
    expect(lote(c, 'folio', 'N-A-30')).toEqual({ P1: 7 });
    expect(kepler(c, 'P1', -4)).toBe(3);
  });

  it('sin ficha en Kepler, o contado en una unidad que no se convierte, no entra y se dice cuál', () => {
    const folio = [p('P1', 0, 1, 0), p('P2', 50, 80, 0, { no_comparable: true })];
    const c = enSalidaYEntrada(folio, neto(folio), prev({ sku: 'P1', contado_al_cierre: 1, sin_ficha: true }, P2), op(false));
    expect(lote(c, 'folio', 'N-A-30')).toEqual({});
    expect(c.declarado.join(' ')).toMatch(/no tienen ficha con unidad en Kepler.*P1/);
    expect(c.declarado.join(' ')).toMatch(/unidad que no se puede convertir.*P2/);
  });
});

describe('[ICR.8E.44] la rectificación: sale lo viejo y entra lo rectificado', () => {
  it('mientras Prevención no termina no se arma, aunque ya haya contado uno', () => {
    const c = enSalidaYEntrada(FOLIO, neto(), prev({ ...P1, contado: true, recuento: 61 }, P2), op(false));
    expect(c.lotes.some((l) => l.seccion === 'prevencion')).toBe(false);
    expect(c.sin_revisar).toBe(2);
  });

  it('sale lo que había y entra lo recontado, digan lo que digan los tres momentos de Kepler', () => {
    // P1: 100 al corte, 60 contadas, 5 vendidas, 90 al recontar. Sin documentos Kepler decía 95; con la salida, −5; con las dos, 55.
    const con = (k: number) => enSalidaYEntrada(FOLIO, neto(), prev({ ...P1, contado: true, recuento: 90, movido: -5, kepler_al_recontar: k }, { ...P2, contado: true, recuento: 80 }), op(true));
    const casos = [con(95), con(-5), con(55)];
    for (const c of casos) {
      expect(lote(c, 'prevencion', 'N-D-30')).toEqual({ P1: 55 });
      expect(lote(c, 'prevencion', 'N-A-30')).toEqual({ P1: 90 }); // P2 se confirmó en 80: no se mueve
      expect([kepler(c, 'P1', 100, -5), kepler(c, 'P2', 50)]).toEqual([90, 80]);
      expect(c.lotes.map((l) => `${l.seccion} ${l.documento}`)).toEqual(['folio N-D-30', 'folio N-A-30', 'prevencion N-D-30', 'prevencion N-A-30']);
      expect([c.sin_revisar, c.bloqueos]).toEqual([0, []]);
      expect(c.declarado.join(' ')).not.toContain('Revisa su existencia');
    }
    expect(new Set(casos.map((c) => c.lotes.map((l) => l.huella).join())).size).toBe(1);
  });

  it('cada renglón dice qué había, qué se contó y de dónde sale su cantidad', () => {
    const c = enSalidaYEntrada(FOLIO, neto(), prev({ ...P1, contado: true, recuento: 90, movido: -5 }, { ...P2, contado: true, recuento: 80 }), op(true));
    expect(c.lotes.filter((l) => l.seccion === 'prevencion').flatMap((l) => l.renglones.map((r) => [r.caso, r.fuente_cantidad, r.foto, r.contado, r.cantidad]))).toEqual([
      ['salida_de_lo_viejo', 'cierre_y_movimientos', 55, 90, 55],
      ['entrada_de_prevencion', 'recuento', 55, 90, 90],
    ]);
  });

  it('si ya no está, sale lo viejo y no entra nada; si no se había encontrado, sólo entra', () => {
    const folio = [p('P1', 100, 60, 0), p('P2', 50, null, 0)];
    const c = enSalidaYEntrada(folio, neto(folio), prev({ ...P1, contado: true, recuento: 0 }, { sku: 'P2', contado: true, recuento: 12 }), op(true));
    expect(lote(c, 'prevencion', 'N-D-30')).toEqual({ P1: 60 });
    expect(lote(c, 'prevencion', 'N-A-30')).toEqual({ P2: 12 });
  });

  it('si se vendió más de lo contado no hay nada que sacar: la entrada sube a cero y suma', () => {
    const c = enSalidaYEntrada([p('P1', 10, 2, 0)], neto([p('P1', 10, 2, 0)]), prev({ sku: 'P1', contado_al_cierre: 2, contado: true, recuento: 6, movido: -5 }), op(true));
    expect(lote(c, 'prevencion', 'N-D-30')).toEqual({});
    expect(lote(c, 'prevencion', 'N-A-30')).toEqual({ P1: 9 }); // −3 + 9 = 6
    expect(kepler(c, 'P1', 10, -5)).toBe(6);
  });

  it('lo contado en una unidad que no se convertía entra completo con el recuento', () => {
    const folio = [p('P2', 50, 80, 0, { no_comparable: true })];
    const c = enSalidaYEntrada(folio, neto(folio), prev({ ...P2, contado: true, recuento: 33, movido: 0 }), op(true));
    expect(lote(c, 'prevencion', 'N-D-30')).toEqual({});
    expect(lote(c, 'prevencion', 'N-A-30')).toEqual({ P2: 33 });
    expect(kepler(c, 'P2', 50)).toBe(33);
  });

  it('⭐ si el cierre ya había fijado su cantidad, sale y entra como los demás, y «lo viejo» parte de ahí', () => {
    // Un vendido que nadie encontró: 69 en Kepler, contado 0, el cierre lo dejó como Kepler. Se venden 3 y al recontar hay 40.
    const folio = [p('V', 69, 0, 0)];
    const de = (x: Partial<ProductoDePrevencion>, fin: boolean) => enSalidaYEntrada(folio, neto(folio), prev({ sku: 'V', contado_al_cierre: 0, lo_fijo_el_cierre: true, ...x }), op(fin));
    const antes = de({}, false);
    expect([lote(antes, 'folio', 'N-D-30'), lote(antes, 'folio', 'N-A-30')]).toEqual([{ V: 69 }, { V: 69 }]);
    expect([antes.sin_revisar, antes.sin_revisar_sin_iva]).toEqual([1, 0]);
    const c = de({ contado: true, recuento: 40, movido: -3 }, true);
    expect([lote(c, 'prevencion', 'N-D-30'), lote(c, 'prevencion', 'N-A-30')]).toEqual([{ V: 66 }, { V: 40 }]);
    expect([kepler(c, 'V', 69, -3), c.bloqueos]).toEqual([40, []]);
  });

  it('sin el kárdex, bloquea y dice cuál; y si Kepler decía otra cosa, lo declara', () => {
    const c = enSalidaYEntrada(FOLIO, neto(), prev({ ...P1, contado: true, recuento: 90, movido: null }, { ...P2, contado: true, recuento: 1, kepler_al_recontar: 25 }), op(true));
    expect(c.bloqueos.map((b) => b.sku)).toEqual(['P1']);
    expect(c.declarado.join(' ')).toMatch(/1 producto\(s\) tenían en Kepler.*P2/);
  });

  it('las cantidades no cambian la huella cuando cambia el costo', () => {
    const caro = FOLIO.map((x) => ({ ...x, costo_folio: 99 }));
    const h = (f: RenglonFolioEntrada[]) => enSalidaYEntrada(f, neto(f), prev(P1, P2), op(false)).lotes.map((l) => l.huella);
    expect(h(caro)).toEqual(h(FOLIO));
  });
});

describe('[ICR.8E.44] el testigo: ¿lo que Kepler decía al contarlo cuadra con sus movimientos?', () => {
  it.each([
    ['la salida no estaba', 100, -5, 95, true],
    ['la salida ya estaba', 100, -5, -5, true],
    ['la salida y la entrada ya estaban', 100, -5, 55, true],
    ['falta una venta que apenas llega', 100, -5, 96, true],
    ['ninguno de los tres', 100, -5, 30, false],
    ['no se leyó Kepler: no acusa', 100, -5, null, true],
  ])('%s', (_n, foto, movido, kepler, espera) => {
    expect(cuadraConKepler(foto, movido, kepler, 55)).toBe(espera);
  });
});
