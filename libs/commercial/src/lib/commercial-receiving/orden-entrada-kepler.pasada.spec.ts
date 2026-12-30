import {
  caducidadMasProxima, camposDelResultado, candidatosDeLaPasada, cuadrarConElVale, recibidoPorProducto, retomable, valeParaEscribir,
  type FilaOrdenKepler,
} from './orden-entrada-kepler.pasada';
import type { RenglonDelVale } from './kepler-orden-entrada';

/** `[PQ.112.6]` Las reglas de la bandeja de la orden de entrada (E4b, anexo R §9b). */
const VALE: RenglonDelVale[] = [
  { renglon: 1, sku: '75086', cantidad: 1470, unidad: 'PAQ', almacen: '1' },
  { renglon: 2, sku: '83006', cantidad: 12.5, unidad: 'KG', almacen: '1' },
];
const AHORA = '2026-12-16T20:00:00.000Z';

describe('recibidoPorProducto (lo que se congela al cerrar, en unidad base)', () => {
  it('suma sueltas, kilos y piezas en cajas de varios renglones del mismo producto', () => {
    const r = recibidoPorProducto([
      { sku: ' 75086', sueltas: '0', kilos: null, piezasEnCajas: '1440' },
      { sku: '75086', sueltas: '30', kilos: null, piezasEnCajas: 0 },
      { sku: '83006', sueltas: 0, kilos: '12.500', piezasEnCajas: 0 },
    ]);
    expect(r).toEqual({ ok: true, valor: [{ sku: '75086', cantidad: 1470 }, { sku: '83006', cantidad: 12.5 }] });
  });

  it('suma en milésimas: 0.1 + 0.2 kilos da 0.3 exacto', () => {
    const r = recibidoPorProducto([
      { sku: '83006', sueltas: 0, kilos: '0.1', piezasEnCajas: 0 }, { sku: '83006', sueltas: 0, kilos: '0.2', piezasEnCajas: 0 },
    ]);
    expect(r.ok && r.valor[0].cantidad).toBe(0.3);
  });

  it('una cantidad ilegible o negativa frena; nada recibido también', () => {
    expect(recibidoPorProducto([{ sku: '1', sueltas: 'x', kilos: null, piezasEnCajas: 0 }]).ok).toBe(false);
    expect(recibidoPorProducto([{ sku: '1', sueltas: -1, kilos: null, piezasEnCajas: 0 }]).ok).toBe(false);
    expect(recibidoPorProducto([{ sku: '1', sueltas: 0, kilos: null, piezasEnCajas: 0 }]).ok).toBe(false);
    expect(recibidoPorProducto([]).ok).toBe(false);
  });
});

describe('caducidadMasProxima (DR15)', () => {
  it('la menor de las cajas; sin fechas, null', () => {
    expect(caducidadMasProxima(['2027-06-30', null, '2027-03-31', '2027-09-30'])).toBe('2027-03-31');
    expect(caducidadMasProxima([null, undefined, 'JUN 27'])).toBeNull();
  });
});

describe('cuadrarConElVale (DR31)', () => {
  it('cuadra: cada producto va a su renglón del vale', () => {
    expect(cuadrarConElVale(VALE, [{ sku: '83006', cantidad: 12.5 }, { sku: '75086', cantidad: 1470 }]))
      .toEqual({ ok: true, valor: [{ renglon: 1, cantidad: 1470 }, { renglon: 2, cantidad: 12.5 }] });
  });

  it('de menos, fuera del vale y sin recibir: cada una dice qué producto', () => {
    const r = cuadrarConElVale(VALE, [{ sku: '75086', cantidad: 1400 }, { sku: '99999', cantidad: 3 }]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.diferencias).toContain('99999: se recibieron 3 y el vale no lo trae');
      expect(r.diferencias).toContain('75086: el vale trae 1470 PAQ y se recibieron 1400');
      expect(r.diferencias).toContain('83006: el vale trae 12.5 KG y no se recibió');
    }
  });

  it('un producto en dos renglones del vale no se reparte', () => {
    const r = cuadrarConElVale([...VALE, { renglon: 3, sku: '75086', cantidad: 10, unidad: 'PAQ', almacen: '1' }], [{ sku: '75086', cantidad: 1480 }, { sku: '83006', cantidad: 12.5 }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diferencias).toContain('75086: el vale lo trae en dos renglones');
  });
});

describe('cuadrarConElVale con renglones en cero (41 de 493 vales de la 01, octubre a diciembre de 2026)', () => {
  const CERO = { cantidad: 0, unidad: 'PZA', almacen: '1' };
  it('dos renglones vacíos y el mismo producto en cero y con cantidad: cuadra', () => {
    const vale = [...VALE, { ...CERO, renglon: 3, sku: '' }, { ...CERO, renglon: 4, sku: '' }, { ...CERO, renglon: 5, sku: '75086' }];
    expect(cuadrarConElVale(vale, [{ sku: '83006', cantidad: 12.5 }, { sku: '75086', cantidad: 1470 }]))
      .toEqual({ ok: true, valor: [{ renglon: 1, cantidad: 1470 }, { renglon: 2, cantidad: 12.5 }] });
  });

  it('llegó algo de un producto que el vale dejó en cero: es diferencia', () => {
    const r = cuadrarConElVale([...VALE, { ...CERO, renglon: 3, sku: '59082' }], [{ sku: '83006', cantidad: 12.5 }, { sku: '75086', cantidad: 1470 }, { sku: '59082', cantidad: 4 }]);
    expect(r).toEqual({ ok: false, diferencias: ['59082: se recibieron 4 y el vale no lo trae'] });
  });
});

describe('valeParaEscribir', () => {
  it('uno abierto: ése; ninguno: esperar; dos abiertos: a mano', () => {
    expect(valeParaEscribir([{ serie: 1, folio: '0001208', estado: 'F' }, { serie: 1, folio: '0001210', estado: 'N' }]))
      .toEqual({ estado: 'vale', vale: { serie: 1, folio: '0001210', estado: 'N' } });
    expect(valeParaEscribir([]).estado).toBe('esperar');
    expect(valeParaEscribir([{ serie: 1, folio: '1', estado: 'N' }, { serie: 1, folio: '2', estado: 'N' }]).estado).toBe('a_mano');
  });

  it('un vale cancelado no cuenta: solo, se espera otro; junto a uno vivo, va el vivo', () => {
    const cancelado = { serie: 1, folio: '0001300', estado: 'C' };
    expect(valeParaEscribir([cancelado]).estado).toBe('esperar');
    expect(valeParaEscribir([cancelado, { serie: 1, folio: '0001301', estado: 'N' }])).toMatchObject({ vale: { folio: '0001301' } });
    expect(valeParaEscribir([cancelado, { serie: 1, folio: '0001301', estado: 'F' }])).toMatchObject({ vale: { folio: '0001301' } });
  });

  it('un solo vale ya cerrado se entrega al escritor (reconoce su orden); varios cerrados, a mano', () => {
    expect(valeParaEscribir([{ serie: 1, folio: '0001208', estado: 'F' }]).estado).toBe('vale');
    expect(valeParaEscribir([{ serie: 1, folio: '1', estado: 'F' }, { serie: 1, folio: '2', estado: 'R' }]).estado).toBe('a_mano');
  });
});

describe('qué toma la pasada', () => {
  const fila = (status: FilaOrdenKepler['status'], extra: Partial<FilaOrdenKepler> = {}): FilaOrdenKepler =>
    ({ id: status, status, attempts: 0, updated_at: AHORA, closed_at: '2026-12-16T18:00:00.000Z', ...extra });

  it('pendiente, apagado y en_duda con intentos sí; rechazado, a_mano y escrito no', () => {
    expect(['pendiente', 'apagado', 'en_duda'].every((s) => retomable(fila(s as FilaOrdenKepler['status']), AHORA))).toBe(true);
    expect(['rechazado', 'a_mano', 'escrito'].some((s) => retomable(fila(s as FilaOrdenKepler['status']), AHORA))).toBe(false);
    expect(retomable(fila('en_duda', { attempts: 10 }), AHORA)).toBe(false);
  });

  it('escribiendo sólo si se quedó colgado más de 10 minutos', () => {
    expect(retomable(fila('escribiendo', { updated_at: '2026-12-16T19:55:00.000Z' }), AHORA)).toBe(false);
    expect(retomable(fila('escribiendo', { updated_at: '2026-12-16T19:45:00.000Z' }), AHORA)).toBe(true);
  });

  it('de la más vieja a la más nueva', () => {
    const a = fila('pendiente', { id: 'a', closed_at: '2026-12-16T19:00:00.000Z' });
    const b = fila('pendiente', { id: 'b', closed_at: '2026-12-16T17:00:00.000Z' });
    expect(candidatosDeLaPasada([a, b, fila('escrito')], AHORA).map((f) => f.id)).toEqual(['b', 'a']);
  });
});

describe('camposDelResultado', () => {
  const VALE_OC = { serie: 1, folio: '0001210', estado: 'N' };

  it('escrita por la Suite, o ya capturada por una persona: escrito, con quién', () => {
    const s = camposDelResultado(VALE_OC, { ok: true, folio: '0001071', yaExistia: false, capturo: 'SUITE', existencia: [] }, 1, AHORA);
    expect(s).toMatchObject({ status: 'escrito', entry_folio: '0001071', entry_captured_by: 'SUITE', voucher_folio: '0001210' });
    const p = camposDelResultado(VALE_OC, { ok: true, folio: '0001071', yaExistia: true, capturo: 'MARIA', existencia: [] }, 1, AHORA);
    expect(p.note).toContain('capturada por MARIA en Kepler');
  });

  it('no cuadra o reinicio: a mano, sin reintentar', () => {
    expect(camposDelResultado(VALE_OC, { ok: false, motivo: 'no cuadra', reintentable: false }, 1, AHORA).status).toBe('a_mano');
  });

  it('pasajero: pendiente hasta 5 intentos, luego rechazado', () => {
    expect(camposDelResultado(VALE_OC, { ok: false, motivo: 'x', reintentable: true }, 4, AHORA).status).toBe('pendiente');
    expect(camposDelResultado(VALE_OC, { ok: false, motivo: 'x', reintentable: true }, 5, AHORA).status).toBe('rechazado');
  });

  it('el escritor lanzó: en duda', () => {
    expect(camposDelResultado(VALE_OC, { lanzo: 'lock timeout' }, 1, AHORA).status).toBe('en_duda');
  });
});
