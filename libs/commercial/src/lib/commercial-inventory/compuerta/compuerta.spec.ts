/**
 * `[ICR.Z1.C]` La compuerta del cuadre a cero, como función pura: cada condición con su CONTROL
 * (cumple) y su NEGATIVA (no cumple), «no capturar no es cero», `[ICR.Z1.12]`, el orden de las
 * listas (ICR.UI.5) y la regla de `ICR.UI.3`: una lectura fallida o vieja NUNCA da verde.
 */
import {
  evaluarCompuerta,
  type CondicionEvaluada,
  type EntradaCompuerta,
  type ProductoDeLaFoto,
  type Recuento,
  type ResultadoCompuerta,
  type UbicacionDelMapa,
} from './compuerta';

const AHORA = new Date('2027-02-28T15:00:00.000Z');
const HACE = (seg: number): string => new Date(AHORA.getTime() - seg * 1000).toISOString();

function ubic(id: string, extra: Partial<UbicacionDelMapa> = {}): UbicacionDelMapa {
  return {
    id,
    codigo: id.toUpperCase(),
    zona: 'T',
    orden: null,
    estado: 'cerrada',
    tomada_por: null,
    tomada_desde: null,
    productos_capturados: 3,
    vacia_a_proposito: null,
    ...extra,
  };
}

function prod(id: string, extra: Partial<ProductoDeLaFoto> = {}): ProductoDeLaFoto {
  return {
    product_id: id,
    item_id: `it-${id}`,
    sku: id.toUpperCase(),
    nombre: `Producto ${id}`,
    foto: 10,
    contado: 10,
    contaron: ['ana'],
    vendio_desde_ultimo_conteo: true,
    valor: 100,
    ubicaciones: [{ ubicacion_id: 't1', codigo: 'T1', capturado_aqui: true }],
    ...extra,
  };
}

/** El CONTROL: todo medido, todo cumplido. Cada prueba rompe UNA cosa sobre esto. */
function base(): EntradaCompuerta {
  return {
    lectura: { ok: true, leida_en: HACE(5) },
    folio: { id: 'f1', folio: 'INV-2027-00015', tipo: 'full', status: 'counting', warehouse_id: 'w1' },
    mapa: {
      medido: true,
      datos: {
        ubicaciones: [ubic('t1'), ubic('b1', { zona: 'B' })],
        sin_rack: { estado: 'cerrada', tomada_por: null },
        congelado_en: null,
        fuera_del_universo: 0,
      },
    },
    productos: { medido: true, datos: [prod('p1'), prod('p2')] },
    recuentos: { medido: true, datos: [] },
    revisiones_de_sobrante: { medido: true, datos: [] },
    fuera_de_recorrido: {
      medido: true,
      datos: (['transito', 'camionetas', 'terceros'] as const).map((tipo) => ({
        tipo,
        declarado_por: 'mesa',
        en: HACE(100),
        nota: 'no hay',
        evidencia: [],
      })),
    },
    muestra_por_zona: {
      medido: true,
      datos: [
        { zona: 'T', resultado: 'aprobada', revisadas: 20, de: 20 },
        { zona: 'B', resultado: 'aprobada', revisadas: 20, de: 20 },
      ],
    },
  };
}

const ev = (e: EntradaCompuerta): ResultadoCompuerta => evaluarCompuerta(e, { ahora: AHORA });
const cond = (r: ResultadoCompuerta, n: number): CondicionEvaluada => {
  const c = r.condiciones.find((x) => x.numero === n);
  if (!c) throw new Error(`sin condición ${n}`);
  return c;
};
function conMapa(e: EntradaCompuerta, ubicaciones: UbicacionDelMapa[]): EntradaCompuerta {
  if (!e.mapa.medido) throw new Error('mapa no medido');
  return { ...e, mapa: { medido: true, datos: { ...e.mapa.datos, ubicaciones } } };
}
const conProductos = (e: EntradaCompuerta, ps: ProductoDeLaFoto[]): EntradaCompuerta => ({ ...e, productos: { medido: true, datos: ps } });
const conRecuentos = (e: EntradaCompuerta, rs: Recuento[]): EntradaCompuerta => ({ ...e, recuentos: { medido: true, datos: rs } });

describe('[ICR.Z1.C] compuerta del cuadre a cero', () => {
  it('⭐ CONTROL: todo medido y cumplido → puede aplicar el cero, 5 de 5', () => {
    const r = ev(base());
    expect(r.puede_aplicar_cero).toBe(true);
    expect(r.veredicto.titular).toBe('5 de 5');
    expect(r.veredicto.texto).toBe('Ya puedes generar el acta de cobertura.');
    expect(r.condiciones.map((c) => c.estado)).toEqual(['cumplida', 'cumplida', 'cumplida', 'cumplida', 'cumplida']);
    expect(r.condiciones.map((c) => c.nombre)).toEqual([
      'Ubicaciones cerradas',
      'Pasan a cero recontados',
      'Sobrantes revisados',
      'Fuera de recorrido declarado',
      'Muestra por zona aprobada',
    ]);
    expect(cond(r, 1).cifra.texto).toBe('2 de 2');
    expect(r.frescura.estado).toBe('fresca');
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────
  describe('1 · ubicaciones cerradas', () => {
    it('una ubicación libre y otra nunca entregada → falta, la nunca entregada primero', () => {
      const r = ev(conMapa(base(), [ubic('t1', { estado: 'libre', orden: 1 }), ubic('t2', { estado: 'nunca_entregada', orden: 2 }), ubic('b1')]));
      const c = cond(r, 1);
      expect(c.estado).toBe('falta');
      expect(c.cifra).toMatchObject({ hechas: 1, de: 3 });
      expect(c.faltan.items.map((x) => x.clave)).toEqual(['t2', 't1']);
      expect(c.texto).toBe('Faltan 2 ubicaciones abiertas.');
      expect(r.puede_aplicar_cero).toBe(false);
      expect(r.veredicto.texto).toContain('Faltan 2 ubicaciones abiertas.');
    });

    it('tomada: dice quién la tiene', () => {
      const r = ev(conMapa(base(), [ubic('t1', { estado: 'tomada', tomada_por: 'Ana R.', tomada_desde: '07:40' }), ubic('b1')]));
      expect(cond(r, 1).faltan.items[0].detalle).toBe('Abierta · la tiene Ana R. desde 07:40.');
    });

    it('⛔ NO CAPTURAR NO ES CERO: cerrada sin capturas y sin «vacía a propósito» NO cuenta como cerrada', () => {
      const r = ev(conMapa(base(), [ubic('t1', { productos_capturados: 0, vacia_a_proposito: null }), ubic('b1')]));
      const c = cond(r, 1);
      expect(c.cumplida).toBe(false);
      expect(c.cifra).toMatchObject({ hechas: 1, de: 2 });
      expect(c.faltan.items[0]).toMatchObject({ clave: 't1', estado: 'cerrada_sin_capturas' });
      expect(c.faltan.items[0].detalle).toContain('No capturar no es cero');
      expect(r.puede_aplicar_cero).toBe(false);
    });

    it('CONTROL: la misma ubicación cerrada vacía A PROPÓSITO sí cuenta, y el universo lo dice', () => {
      const r = ev(conMapa(base(), [ubic('t1', { productos_capturados: 0, vacia_a_proposito: true }), ubic('b1')]));
      expect(cond(r, 1).cumplida).toBe(true);
      expect(cond(r, 1).universo).toContain('1 se cerró vacía a propósito');
      expect(r.puede_aplicar_cero).toBe(true);
    });

    it('declarada «no está vacía» pero sin capturas → falta', () => {
      const r = ev(conMapa(base(), [ubic('t1', { productos_capturados: 0, vacia_a_proposito: false }), ubic('b1')]));
      expect(cond(r, 1).faltan.items[0].estado).toBe('cerrada_sin_capturas');
    });

    it('el montón «sin rack» abierto también bloquea (no es del mapa: no cambia el «de N»)', () => {
      const e = base();
      if (!e.mapa.medido) throw new Error();
      e.mapa.datos.sin_rack = { estado: 'tomada', tomada_por: 'Beto' };
      const c = cond(ev(e), 1);
      expect(c.cumplida).toBe(false);
      expect(c.cifra).toMatchObject({ hechas: 2, de: 2 });
      expect(c.faltan.items[0]).toMatchObject({ clave: 'sin-rack' });
      // ⛔ (integración, 2-dic) El texto cuenta el MISMO universo que la cifra: el montón se nombra
      // aparte, no se suma a «N ubicaciones abiertas» (la simulación vio «8 abiertas» junto a «0 de 7»).
      expect(c.trabajo).toBe('el montón «sin rack» abierto');
      expect(c.trabajo).not.toMatch(/ubicaci(ón|ones) abiertas?/);
    });

    it('⛔ texto y cifra dicen lo mismo con ubicaciones abiertas Y el montón abierto', () => {
      const e = base();
      if (!e.mapa.medido) throw new Error();
      e.mapa.datos.sin_rack = { estado: 'libre', tomada_por: null };
      for (const u of e.mapa.datos.ubicaciones) u.estado = 'libre';
      const c = cond(ev(e), 1);
      const de = e.mapa.datos.ubicaciones.length;
      expect(c.cifra).toMatchObject({ hechas: 0, de });
      // Abiertas del texto = de − hechas de la cifra; el montón, aparte.
      expect(c.trabajo).toBe(`${de} ubicaciones abiertas y el montón «sin rack» abierto`);
    });

    it('⛔ mapa vacío no es «todo cerrado»: NO MEDIDA (cero redondo)', () => {
      const r = ev(conMapa(base(), []));
      expect(cond(r, 1).estado).toBe('no_medida');
      expect(cond(r, 1).cifra.texto).toBe('—');
      expect(r.puede_aplicar_cero).toBe(false);
    });

    it('mapa no medido → condición 1 y 5 sin medir', () => {
      const r = ev({ ...base(), mapa: { medido: false, motivo: 'x' } });
      expect(cond(r, 1).estado).toBe('no_medida');
      expect(cond(r, 5).estado).toBe('no_medida');
      expect(r.puede_aplicar_cero).toBe(false);
      expect(r.veredicto.texto).toContain('Sin medir: Ubicaciones cerradas');
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────
  describe('2 · pasan a cero recontados', () => {
    const p0 = (extra: Partial<ProductoDeLaFoto> = {}): ProductoDeLaFoto =>
      prod('p0', {
        contado: null,
        contaron: ['ana'],
        ubicaciones: [
          { ubicacion_id: 't1', codigo: 'T1', capturado_aqui: false },
          { ubicacion_id: 'b1', codigo: 'B1', capturado_aqui: false },
        ],
        ...extra,
      });

    it('con existencia en la foto y sin captura → pasa a cero, falta su recuento', () => {
      const r = ev(conProductos(base(), [prod('p1'), p0()]));
      const c = cond(r, 2);
      expect(c.estado).toBe('falta');
      expect(c.cifra).toMatchObject({ hechas: 0, de: 1 });
      expect(c.faltan.items[0]).toMatchObject({ clave: 'p0', lista: 'pasan_a_cero', estado: 'sin_recuento', ubicaciones_posibles: 2 });
      expect(c.texto).toBe('Falta 1 producto por recontar.');
      expect(r.puede_aplicar_cero).toBe(true); // [ICR.Z1.25] informativa: no bloquea, se declara
      expect(r.pendientes_informativos.length).toBeGreaterThan(0);
    });

    it('capturado en 0 también pasa a cero', () => {
      expect(cond(ev(conProductos(base(), [p0({ contado: 0 })])), 2).faltan.total).toBe(1);
    });

    it('⛔ recontado por LA MISMA persona que lo contó → no vale', () => {
      const e = conRecuentos(conProductos(base(), [p0()]), [{ product_id: 'p0', ubicacion_id: null, por: 'ana', resultado: 'no_esta', en: HACE(60) }]);
      expect(cond(ev(e), 2).cumplida).toBe(false);
    });

    it('CONTROL: recontado por otra persona en toda la tienda → cumple', () => {
      const e = conRecuentos(conProductos(base(), [p0()]), [{ product_id: 'p0', ubicacion_id: null, por: 'eli', resultado: 'no_esta', en: HACE(60) }]);
      const c = cond(ev(e), 2);
      expect(c.cumplida).toBe(true);
      expect(c.cifra.texto).toBe('1 de 1 recontados');
    });

    it('«no está» en UNA de sus dos ubicaciones no alcanza; en las dos sí', () => {
      const una: Recuento = { product_id: 'p0', ubicacion_id: 't1', por: 'eli', resultado: 'no_esta', en: HACE(60) };
      expect(cond(ev(conRecuentos(conProductos(base(), [p0()]), [una])), 2).cumplida).toBe(false);
      const dos: Recuento = { ...una, ubicacion_id: 'b1' };
      expect(cond(ev(conRecuentos(conProductos(base(), [p0()]), [una, dos])), 2).cumplida).toBe(true);
    });

    it('«encontrado» por otra persona en cualquier ubicación → recontado', () => {
      const r: Recuento = { product_id: 'p0', ubicacion_id: 'b1', por: 'eli', resultado: 'encontrado', en: HACE(60) };
      expect(cond(ev(conRecuentos(conProductos(base(), [p0()]), [r])), 2).cumplida).toBe(true);
    });

    it('sin ubicación conocida sólo vale buscar en toda la tienda', () => {
      const sinUbic = p0({ ubicaciones: [] });
      expect(cond(ev(conRecuentos(conProductos(base(), [sinUbic]), [])), 2).cumplida).toBe(false);
      const r: Recuento = { product_id: 'p0', ubicacion_id: null, por: 'eli', resultado: 'no_esta', en: HACE(60) };
      expect(cond(ev(conRecuentos(conProductos(base(), [sinUbic]), [r])), 2).cumplida).toBe(true);
    });

    it('⛔ recuentos NO MEDIDOS con lista no vacía → sin medir (nunca «hecho»), pero la lista sí se ve', () => {
      const e: EntradaCompuerta = { ...conProductos(base(), [p0()]), recuentos: { medido: false, motivo: 'la Suite todavía no registra el recuento' } };
      const r = ev(e);
      const c = cond(r, 2);
      expect(c.estado).toBe('no_medida');
      expect(c.cumplida).toBe(false);
      expect(c.faltan.total).toBe(1);
      expect(c.faltan.items[0].estado).toBe('recuento_no_medido');
      expect(r.puede_aplicar_cero).toBe(true); // [ICR.Z1.25] informativa: no bloquea, se declara
      expect(r.pendientes_informativos.length).toBeGreaterThan(0);
    });

    it('recuentos NO MEDIDOS pero nada pasa a cero → cumple (no hay nada que recontar)', () => {
      const e: EntradaCompuerta = { ...base(), recuentos: { medido: false, motivo: 'x' } };
      expect(cond(ev(e), 2).cumplida).toBe(true);
    });

    it('⛔ folio sin renglones → sin medir (no hay foto), no «nada que recontar»', () => {
      const r = ev(conProductos(base(), []));
      expect(cond(r, 2).estado).toBe('no_medida');
      expect(cond(r, 3).estado).toBe('no_medida');
      expect(r.puede_aplicar_cero).toBe(true); // [ICR.Z1.25] informativa: no bloquea, se declara
      expect(r.pendientes_informativos.length).toBeGreaterThan(0);
    });

    it('⛔ un renglón sin foto → sin medir', () => {
      expect(cond(ev(conProductos(base(), [prod('p1', { foto: null })])), 2).estado).toBe('no_medida');
    });

    it('⭐ ICR.UI.5: primero lo que SÍ se vendió, luego por valor (sin valor al final), no medido en medio', () => {
      const ps = [
        p0({ product_id: 'noVendioCaro', vendio_desde_ultimo_conteo: false, valor: 9999 }),
        p0({ product_id: 'vendioBarato', vendio_desde_ultimo_conteo: true, valor: 10 }),
        p0({ product_id: 'vendioSinValor', vendio_desde_ultimo_conteo: true, valor: null }),
        p0({ product_id: 'vendioCaro', vendio_desde_ultimo_conteo: true, valor: 500 }),
        p0({ product_id: 'noSe', vendio_desde_ultimo_conteo: null, valor: 1 }),
      ];
      const orden = cond(ev(conProductos(base(), ps)), 2).faltan.items.map((x) => x.clave);
      expect(orden).toEqual(['vendioCaro', 'vendioBarato', 'vendioSinValor', 'noSe', 'noVendioCaro']);
    });

    it('lista acotada: dice su total y cuántos muestra', () => {
      const ps = Array.from({ length: 30 }, (_, i) => p0({ product_id: `p${i}` }));
      const c = evaluarCompuerta(conProductos(base(), ps), { ahora: AHORA, limite: 25 }).condiciones[1];
      expect(c.faltan).toMatchObject({ total: 30, mostrados: 25 });
      expect(c.faltan.items).toHaveLength(25);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────
  describe('2 · ICR.Z1.12 — faltó en una de sus ubicaciones', () => {
    /** Contado en la tienda (4 de 10) y su bodega se cerró sin capturarlo. */
    const partido = (extra: Partial<ProductoDeLaFoto> = {}): ProductoDeLaFoto =>
      prod('px', {
        foto: 10,
        contado: 4,
        contaron: ['ana', 'beto'],
        ubicaciones: [
          { ubicacion_id: 't1', codigo: 'T1', capturado_aqui: true },
          { ubicacion_id: 'b1', codigo: 'B1', capturado_aqui: false },
        ],
        ...extra,
      });

    it('⭐ contado en la tienda, olvidado en la bodega cerrada, con diferencia negativa → recontar EN B1', () => {
      const c = cond(ev(conProductos(base(), [partido()])), 2);
      expect(c.cumplida).toBe(false);
      expect(c.faltan.items).toHaveLength(1);
      expect(c.faltan.items[0]).toMatchObject({ clave: 'px:b1', lista: 'falto_en_una_ubicacion', ubicacion_id: 'b1' });
      expect(c.faltan.items[0].detalle).toContain('recontar EN B1');
    });

    it('CONTROL: sin diferencia negativa (contado ≥ foto) → no entra', () => {
      expect(cond(ev(conProductos(base(), [partido({ contado: 10 })])), 2).faltan.total).toBe(0);
    });

    it('CONTROL: capturado en todas sus ubicaciones → no entra', () => {
      const p = partido({ ubicaciones: [{ ubicacion_id: 't1', codigo: 'T1', capturado_aqui: true }, { ubicacion_id: 'b1', codigo: 'B1', capturado_aqui: true }] });
      expect(cond(ev(conProductos(base(), [p])), 2).faltan.total).toBe(0);
    });

    it('la ubicación sin cerrar no entra aquí (la condición 1 ya la detiene)', () => {
      const e = conMapa(conProductos(base(), [partido()]), [ubic('t1'), ubic('b1', { zona: 'B', estado: 'tomada', tomada_por: 'x' })]);
      const r = ev(e);
      expect(cond(r, 2).faltan.total).toBe(0);
      expect(cond(r, 1).cumplida).toBe(false);
    });

    it('recontar en OTRA ubicación no vale; en B1 por persona distinta sí', () => {
      const enT1: Recuento = { product_id: 'px', ubicacion_id: 't1', por: 'eli', resultado: 'no_esta', en: HACE(60) };
      expect(cond(ev(conRecuentos(conProductos(base(), [partido()]), [enT1])), 2).cumplida).toBe(false);
      const enB1PorBeto: Recuento = { ...enT1, ubicacion_id: 'b1', por: 'beto' };
      expect(cond(ev(conRecuentos(conProductos(base(), [partido()]), [enB1PorBeto])), 2).cumplida).toBe(false);
      const enB1: Recuento = { ...enT1, ubicacion_id: 'b1' };
      expect(cond(ev(conRecuentos(conProductos(base(), [partido()]), [enB1])), 2).cumplida).toBe(true);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────
  describe('3 · sobrantes revisados', () => {
    const sob = prod('s1', { foto: 0, contado: 5 });
    it('foto 0 y captura > 0 → sobrante sin revisar', () => {
      const c = cond(ev(conProductos(base(), [sob])), 3);
      expect(c.estado).toBe('falta');
      expect(c.faltan.items[0]).toMatchObject({ clave: 's1', estado: 'sin_revisar' });
    });
    it('foto en NEGATIVO y captura > 0 también es sobrante', () => {
      expect(cond(ev(conProductos(base(), [prod('s2', { foto: -5, contado: 2 })])), 3).faltan.total).toBe(1);
    });
    it('CONTROL: revisado → cumple', () => {
      const e: EntradaCompuerta = { ...conProductos(base(), [sob]), revisiones_de_sobrante: { medido: true, datos: [{ product_id: 's1', por: 'eli', en: HACE(9) }] } };
      expect(cond(ev(e), 3).cumplida).toBe(true);
    });
    it('⛔ revisión NO MEDIDA con sobrantes → sin medir', () => {
      const e: EntradaCompuerta = { ...conProductos(base(), [sob]), revisiones_de_sobrante: { medido: false, motivo: 'x' } };
      expect(cond(ev(e), 3).estado).toBe('no_medida');
      expect(ev(e).puede_aplicar_cero).toBe(true); // [ICR.Z1.25] informativa
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────
  describe('4 · fuera de recorrido declarado', () => {
    it('sin terceros declarados → falta, con la pregunta del diálogo', () => {
      const e = base();
      if (!e.fuera_de_recorrido.medido) throw new Error();
      e.fuera_de_recorrido.datos = e.fuera_de_recorrido.datos.filter((d) => d.tipo !== 'terceros');
      const c = cond(ev(e), 4);
      expect(c.cifra.texto).toBe('2 de 3');
      expect(c.faltan.items[0]).toMatchObject({ clave: 'terceros', rotulo: 'Mercancía de terceros' });
      expect(c.texto).toBe('Falta declarar: Mercancía de terceros.');
    });
    it('⛔ no medido → sin medir', () => {
      expect(cond(ev({ ...base(), fuera_de_recorrido: { medido: false, motivo: 'x' } }), 4).estado).toBe('no_medida');
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────
  describe('5 · muestra por zona aprobada', () => {
    it('una zona que falló → falta, y dice que se recuenta entera', () => {
      const e: EntradaCompuerta = {
        ...base(),
        muestra_por_zona: {
          medido: true,
          datos: [
            { zona: 'T', resultado: 'aprobada', revisadas: 20, de: 20 },
            { zona: 'B', resultado: 'fallo', revisadas: 20, de: 20 },
          ],
        },
      };
      const c = cond(ev(e), 5);
      expect(c.estado).toBe('falta');
      expect(c.faltan.items[0]).toMatchObject({ clave: 'B', rotulo: 'Bodega', estado: 'fallo' });
      expect(c.faltan.items[0].detalle).toContain('se recuenta entera');
    });
    it('una zona del mapa sin muestra → falta', () => {
      const e: EntradaCompuerta = { ...base(), muestra_por_zona: { medido: true, datos: [{ zona: 'T', resultado: 'aprobada', revisadas: 1, de: 1 }] } };
      expect(cond(ev(e), 5).faltan.items[0]).toMatchObject({ clave: 'B', estado: 'sin_muestra' });
    });
    it('⛔ no medida → sin medir', () => {
      expect(cond(ev({ ...base(), muestra_por_zona: { medido: false, motivo: 'x' } }), 5).estado).toBe('no_medida');
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────
  describe('ICR.UI.3 — lectura fallida, vieja o sin hora: NUNCA verde', () => {
    it('⛔ lectura fallida → ninguna condición se pinta cumplida ni con cifra 0', () => {
      const r = ev({ ...base(), lectura: { ok: false, error: 'timeout', leida_en: HACE(240) } });
      expect(r.puede_aplicar_cero).toBe(false);
      expect(r.condiciones.every((c) => c.estado === 'no_medida' && !c.cumplida)).toBe(true);
      expect(r.condiciones.every((c) => c.cifra.hechas === null && c.cifra.texto === '—')).toBe(true);
      expect(r.frescura.estado).toBe('fallida');
      expect(r.veredicto.texto).toBe('No se pudo leer la compuerta. Lo que ves es de hace 4 min y no sirve para generar el acta.');
    });

    it('⛔ lectura vieja (61 s) con las cinco cumplidas → NO puede, y lo dice', () => {
      const r = ev({ ...base(), lectura: { ok: true, leida_en: HACE(61) } });
      expect(r.condiciones.every((c) => c.cumplida)).toBe(true);
      expect(r.puede_aplicar_cero).toBe(false);
      expect(r.frescura).toMatchObject({ estado: 'vieja', texto: 'Sin actualizar desde hace 1 min.' });
    });

    it('CONTROL: la misma lectura a los 59 s → sí puede', () => {
      expect(ev({ ...base(), lectura: { ok: true, leida_en: HACE(59) } }).puede_aplicar_cero).toBe(true);
    });

    it('⛔ hora ilegible o del futuro → NO puede', () => {
      expect(ev({ ...base(), lectura: { ok: true, leida_en: 'ayer' } }).puede_aplicar_cero).toBe(false);
      expect(ev({ ...base(), lectura: { ok: true, leida_en: HACE(-60) } }).puede_aplicar_cero).toBe(false);
    });
  });

  describe('el folio', () => {
    it('⛔ cíclico → el cuadre a cero no aplica', () => {
      const e = base();
      if (!e.folio) throw new Error();
      e.folio.tipo = 'cycle';
      const r = ev(e);
      expect(r.puede_aplicar_cero).toBe(false);
      expect(r.bloqueos[0]).toContain('cíclico');
    });
    it('⛔ cancelado, reconciliado o ausente → no', () => {
      for (const status of ['cancelled', 'reconciled']) {
        const e = base();
        if (!e.folio) throw new Error();
        e.folio.status = status;
        expect(ev(e).puede_aplicar_cero).toBe(false);
      }
      expect(ev({ ...base(), folio: null }).puede_aplicar_cero).toBe(false);
    });
  });

  it('el veredicto dice el trabajo de cada condición que falta', () => {
    const e = conMapa(conProductos(base(), [prod('p0', { contado: null })]), [ubic('t1', { estado: 'libre' }), ubic('b1', { zona: 'B' })]);
    const r = ev(e);
    expect(r.veredicto.titular).toBe('3 de 5');
    // [ICR.Z1.25] Sólo la ubicación abierta frena; el recuento es informativo.
    expect(r.veredicto.texto).toBe('Todavía no puedes aplicar el cero. Falta 1 ubicación abierta.');
    expect(r.puede_aplicar_cero).toBe(false);
    expect(r.pendientes_informativos).toContain('Pasan a cero recontados');
  });

  it('⛔ [ICR.Z1.25] NEGATIVA: con un anaquel abierto NO se firma aunque lo demás esté hecho; cerrado, sí (declarando lo pendiente)', () => {
    const abierto = ev(conMapa(base(), [ubic('t1', { estado: 'libre' })]));
    expect(abierto.puede_aplicar_cero).toBe(false);
    const cerrado = ev(conProductos(base(), [prod('p0', { contado: null })]));
    expect(cerrado.puede_aplicar_cero).toBe(true);
    expect(cerrado.veredicto.texto).toContain('Quedará escrito que no se hizo');
  });

  it('⛔ [ICR.Z1.6] un NEGATIVO que nadie contó se recuenta antes del cero (al final y con su rótulo); un 0 capturado no', () => {
    const e = conProductos(base(), [
      prod('neg', { foto: -4, contado: null, contaron: ['ana'], vendio_desde_ultimo_conteo: true }),
      prod('cero', { foto: 5, contado: null, contaron: ['ana'], vendio_desde_ultimo_conteo: false }),
      prod('neg0', { foto: -2, contado: 0 }),
    ]);
    const c2 = cond(ev(e), 2);
    // NEGATIVA: sin recuento del negativo, la condición NO es verde.
    expect(c2.estado).toBe('falta');
    expect(c2.faltan.items.map((x) => [x.lista, x.clave])).toEqual([
      ['pasan_a_cero', 'cero'],
      ['negativo_sin_contar', 'neg'],
    ]);
    expect(c2.cifra).toMatchObject({ hechas: 0, de: 2 });
    expect(c2.universo).toContain('1 negativo no se contó');
    // El recuento de quien lo contó no vale; el de otra persona sí.
    const mal = conRecuentos(e, [
      { product_id: 'cero', ubicacion_id: null, por: 'eli', resultado: 'no_esta', en: HACE(1) },
      { product_id: 'neg', ubicacion_id: null, por: 'ana', resultado: 'no_esta', en: HACE(1) },
    ]);
    expect(cond(ev(mal), 2).estado).toBe('falta');
    const bien = conRecuentos(e, [
      { product_id: 'cero', ubicacion_id: null, por: 'eli', resultado: 'no_esta', en: HACE(1) },
      { product_id: 'neg', ubicacion_id: null, por: 'eli', resultado: 'no_esta', en: HACE(1) },
    ]);
    expect(cond(ev(bien), 2)).toMatchObject({ estado: 'cumplida', cifra: { hechas: 2, de: 2 } });
  });
});
