// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga: compuerta spec-vivo).
import {
  avisoPasaSolo, compararConOc, confirmarAviso, elegirEscala, ESTADOS_RENGLON_AVISO, ESTADOS_RENGLON_LIGADO, evaluarElecciones,
  factorManualValido, TIPOS_ERROR_ELECCION,
  ESTADOS_RENGLON_SIN_LIGA, llevarALaOc, normalizarCodigoProveedor, pasaSola, pendienteDeLaOc, precioOcEquivalente,
  PROBLEMAS_ESCALA, proponerAviso,
  type ConceptoXml, type EquivalenciaAprendida, type RenglonAviso, type RenglonConfirmado, type RenglonOcAbierto,
  type RenglonOcParaAviso,
} from './supplier-delivery-notice.contract';

/**
 * `[PQ.149]` Las reglas puras del aviso de entrega. Los casos de escala repiten los de la vista de PQ.157; la prueba de
 * que el port es fiel renglón por renglón contra la vista va en la medición C0 (anexo P §3.13).
 */
const eq = (o: Partial<EquivalenciaAprendida> = {}): EquivalenciaAprendida =>
  ({ sku: '70137', estable: true, factorKepler: 1, factoresDistintos: 1, primeraVez: '2026-10-01', ...o });
const oc = (o: Partial<RenglonOcParaAviso> = {}): RenglonOcParaAviso =>
  ({ sku: '70137', precio: 100, pendiente: null, ficha: { c81: null, c84: null }, ...o });

describe('[PQ.149] el código del proveedor, como lo compara PQ.148', () => {
  it('recorta, colapsa espacios y pasa a mayúsculas; menos de 3 caracteres = sin código', () => {
    expect(normalizarCodigoProveedor('  pe-1101  ')).toBe('PE-1101');
    expect(normalizarCodigoProveedor('ab  12')).toBe('AB 12');
    expect(normalizarCodigoProveedor(' 12 ')).toBeNull();
    expect(normalizarCodigoProveedor(null)).toBeNull();
  });
});

describe('[PQ.149] la escala contra la OC (port de la vista de PQ.157)', () => {
  it('a menos de 2× es la misma escala, de cualquier lado', () => {
    expect(elegirEscala(100, 150, { c81: 24, c84: null })).toEqual({ lado: 'misma', factor: 1 });
    expect(elegirEscala(150, 100, { c81: 24, c84: null })).toEqual({ lado: 'misma', factor: 1 });
  });
  it('el borde: a exactamente 2× ya NO es la misma escala (paquete de 2), como en la vista', () => {
    expect(elegirEscala(20, 10, { c81: 2, c84: null })).toEqual({ lado: 'oc_en_unidad_mayor', factor: 2 });
    expect(elegirEscala(19.9, 10, { c81: 2, c84: null })).toEqual({ lado: 'misma', factor: 1 });
  });
  it('OC en caja de 24 y el otro precio por pieza: la ficha da el 24', () => {
    expect(elegirEscala(240, 10, { c81: 24, c84: null })).toEqual({ lado: 'oc_en_unidad_mayor', factor: 24 });
  });
  it('al revés, el otro en caja: la unidad mayor es la de la aplicación', () => {
    expect(elegirEscala(10, 240, { c81: 24, c84: null })).toEqual({ lado: 'aplicacion_en_unidad_mayor', factor: 24 });
  });
  it('usa también c84 y c84/c81 (paquete dentro de caja)', () => {
    // caja = 12 paquetes de 10 piezas: c81 = 10 (pieza→paquete), c84 = 120 (pieza→caja); la OC en caja contra el paquete = 12
    expect(elegirEscala(1200, 100, { c81: 10, c84: 120 })).toEqual({ lado: 'oc_en_unidad_mayor', factor: 12 });
  });
  it('sin un factor de la ficha que caiga en la banda, no decide', () => {
    expect(elegirEscala(240, 10, { c81: 6, c84: null })).toEqual({ problema: 'otra_escala_sin_factor' });
  });
  it('dos factores que casan casi igual: ambigua, salvo que el primero sea prácticamente exacto', () => {
    expect(elegirEscala(125, 10, { c81: 12, c84: 13 })).toEqual({ problema: 'otra_escala_ambigua' });
    expect(elegirEscala(120, 10, { c81: 12, c84: 13 })).toEqual({ lado: 'oc_en_unidad_mayor', factor: 12 });
  });
  it('sin precio de un lado: sin_precio', () => {
    expect(elegirEscala(0, 10, { c81: 24, c84: null })).toEqual({ problema: 'sin_precio' });
    expect(elegirEscala(240, null, { c81: 24, c84: null })).toEqual({ problema: 'sin_precio' });
  });
  it('el precio de la OC llevado a la otra unidad, y el corte de «igual»', () => {
    expect(precioOcEquivalente(240, { lado: 'oc_en_unidad_mayor', factor: 24 })).toBe(10);
    expect(precioOcEquivalente(10, { lado: 'aplicacion_en_unidad_mayor', factor: 24 })).toBe(240);
    expect(compararConOc(10.04, 10)).toBe('igual');   // 0.4 %
    expect(compararConOc(10.06, 10)).toBe('sube');    // 0.6 %
    expect(compararConOc(9.9, 10)).toBe('baja');
  });
});

describe('[PQ.149] lo pendiente de un renglón de OC, en la unidad de la OC', () => {
  const CAJA24 = { c81: 24, c84: null };

  it('sin vales, todo lo pedido está pendiente', () => {
    expect(pendienteDeLaOc(10, 240, CAJA24, [])).toEqual({ pendiente: 10, recibido: 0, cambioDeEscala: false });
  });
  it('vale en la misma escala: resta tal cual (lo que hace el c24 de Kepler)', () => {
    expect(pendienteDeLaOc(10, 240, CAJA24, [{ cantidad: 4, precio: 240 }])).toEqual({ pendiente: 6, recibido: 4, cambioDeEscala: false });
  });
  it('⭐ OC en cajas y vale por pieza: 48 piezas son 2 cajas (el c24 de Kepler diría 10 − 48 = −38)', () => {
    expect(pendienteDeLaOc(10, 240, CAJA24, [{ cantidad: 48, precio: 10 }])).toEqual({ pendiente: 8, recibido: 2, cambioDeEscala: true });
  });
  it('vales mezclados: uno por caja y otro por pieza', () => {
    expect(pendienteDeLaOc(10, 240, CAJA24, [{ cantidad: 3, precio: 240 }, { cantidad: 24, precio: 10 }]))
      .toEqual({ pendiente: 6, recibido: 4, cambioDeEscala: true });
  });
  it('la OC en piezas y el vale por caja: la caja vale 24 piezas', () => {
    expect(pendienteDeLaOc(100, 10, CAJA24, [{ cantidad: 2, precio: 240 }])).toEqual({ pendiente: 52, recibido: 48, cambioDeEscala: true });
  });
  it('recibido de más: el pendiente sale negativo y se dice, no se recorta', () => {
    const r = pendienteDeLaOc(5, 1138.89, { c81: 1, c84: 20 }, [{ cantidad: 900, precio: 56.944425 }]);
    if ('problema' in r) throw new Error(`no debía faltar la escala: ${r.problema}`);
    expect(r.pendiente).toBeCloseTo(-40, 6);
  });
  it('un vale sin escala que decidir: el pendiente NO se sabe', () => {
    expect(pendienteDeLaOc(10, 240, { c81: 6, c84: null }, [{ cantidad: 48, precio: 10 }])).toEqual({ problema: 'otra_escala_sin_factor' });
  });
});

describe('[PQ.149] un renglón de la factura, llevado a la unidad de su OC', () => {
  const FECHA = '2026-11-20';

  it('⭐ OC en cajas, factura en cajas, Kepler aplica en piezas: vuelve a dar las mismas cajas y el mismo precio', () => {
    // 2 cajas facturadas a $240 c/u; Kepler aplica 24 piezas por caja (factor aprendido 24); la OC pactó $240 por caja
    const r = llevarALaOc({ codigo: 'pe-1101', descripcion: null, cantidad: 2, importe: 480 }, eq({ factorKepler: 24 }),
      oc({ precio: 240, ficha: { c81: 24, c84: null } }), FECHA);
    expect(r).toMatchObject({ estado: 'cuadra', codigo: 'PE-1101', sku: '70137', cantidadKepler: 48, cantidadOc: 2, comparacion: 'igual' });
    expect(r.precioKepler).toBeCloseTo(10, 10);
    expect(r.escala).toEqual({ lado: 'oc_en_unidad_mayor', factor: 24 });
  });

  it('el descuento del concepto baja el precio neto', () => {
    const r = llevarALaOc({ codigo: 'PE-1', descripcion: null, cantidad: 10, importe: 1000, descuento: 100 }, eq(), oc({ precio: 90 }), FECHA);
    expect(r).toMatchObject({ estado: 'cuadra', precioKepler: 90 });
  });

  it('precio distinto: sube 5 % contra la OC', () => {
    const r = llevarALaOc({ codigo: 'PE-3050', descripcion: null, cantidad: 8, importe: 8 * 958 }, eq(), oc({ precio: 912 }), FECHA);
    expect(r).toMatchObject({ estado: 'precio_distinto', comparacion: 'sube' });
  });

  it('excede lo pendiente de la OC; igual al pendiente, cuadra', () => {
    expect(llevarALaOc({ codigo: 'PE-1', descripcion: null, cantidad: 6, importe: 600 }, eq(), oc({ pendiente: 5 }), FECHA).estado).toBe('excede_pendiente');
    expect(llevarALaOc({ codigo: 'PE-1', descripcion: null, cantidad: 5, importe: 500 }, eq(), oc({ pendiente: 5 }), FECHA).estado).toBe('cuadra');
  });

  it('cada falta tiene su estado, en el orden de la regla del 100 %', () => {
    const c = { codigo: 'PE-1', descripcion: null, cantidad: 1, importe: 100 };
    expect(llevarALaOc({ ...c, codigo: ' 1 ' }, eq(), oc(), FECHA).estado).toBe('sin_codigo');
    expect(llevarALaOc(c, null, oc(), FECHA).estado).toBe('sin_equivalencia');
    expect(llevarALaOc(c, eq({ estable: false }), oc(), FECHA).estado).toBe('equivalencia_inestable');
    expect(llevarALaOc(c, eq({ primeraVez: '2026-11-20' }), oc(), FECHA).estado).toBe('equivalencia_posterior');
    expect(llevarALaOc(c, eq({ factoresDistintos: 2 }), oc(), FECHA).estado).toBe('factor_inestable');
    expect(llevarALaOc(c, eq({ factorKepler: null }), oc(), FECHA).estado).toBe('factor_inestable');
    expect(llevarALaOc(c, eq(), null, FECHA).estado).toBe('sin_oc');
    expect(llevarALaOc(c, eq(), oc({ sku: 'OTRO' }), FECHA).estado).toBe('sin_oc');
    expect(llevarALaOc(c, eq(), oc({ precio: 2400, ficha: { c81: 6, c84: null } }), FECHA).estado).toBe('otra_escala_sin_factor');
  });

  it('la factura pasa sola sólo si todos sus renglones cuadran; vacía no pasa', () => {
    expect(pasaSola([{ estado: 'cuadra' }, { estado: 'cuadra' }])).toBe(true);
    expect(pasaSola([{ estado: 'cuadra' }, { estado: 'precio_distinto' }])).toBe(false);
    expect(pasaSola([])).toBe(false);
  });
});

describe('[PQ.149] los grupos de estado que la tabla hace cumplir', () => {
  it('ligado · sin cantidad · sin liga parten la lista completa, sin repetir', () => {
    const grupos = [...ESTADOS_RENGLON_LIGADO, ...PROBLEMAS_ESCALA, ...ESTADOS_RENGLON_SIN_LIGA];
    expect(new Set(grupos).size).toBe(grupos.length);
    expect([...ESTADOS_RENGLON_AVISO].sort()).toEqual([...grupos].sort());
  });

  it('lo que devuelve llevarALaOc cumple lo que su grupo exige en la tabla (la API lo guarda tal cual)', () => {
    const F = '2026-11-20';
    const c = (o: object = {}) => ({ codigo: 'PE-1', descripcion: null, cantidad: 2, importe: 480, ...o });
    const caja = oc({ precio: 240, ficha: { c81: 24, c84: null } });
    const salidas: RenglonAviso[] = [
      llevarALaOc(c(), eq({ factorKepler: 24 }), caja, F),                                   // cuadra, con cambio de escala
      llevarALaOc(c({ importe: 600 }), eq({ factorKepler: 24 }), caja, F),                   // precio_distinto
      llevarALaOc(c(), eq({ factorKepler: 24 }), oc({ ...caja, pendiente: 1 }), F),          // excede_pendiente
      llevarALaOc(c({ importe: 200 }), eq(), oc({ precio: 2400, ficha: { c81: 6, c84: null } }), F), // otra_escala_sin_factor (24× contra 6)
      llevarALaOc(c({ importe: 0 }), eq(), caja, F),                                         // sin_precio
      llevarALaOc(c({ codigo: null }), eq(), caja, F),                                       // sin_codigo
      llevarALaOc(c(), null, caja, F),                                                       // sin_equivalencia
      llevarALaOc(c(), eq({ estable: false }), caja, F),                                     // equivalencia_inestable
      llevarALaOc(c(), eq({ factoresDistintos: 2 }), caja, F),                               // factor_inestable
      llevarALaOc(c(), eq(), null, F),                                                       // sin_oc
    ];
    expect(salidas.map((s) => s.estado)).toEqual(['cuadra', 'precio_distinto', 'excede_pendiente', 'otra_escala_sin_factor', 'sin_precio',
      'sin_codigo', 'sin_equivalencia', 'equivalencia_inestable', 'factor_inestable', 'sin_oc']);
    const es = (lista: readonly string[], e: string) => lista.includes(e);
    for (const s of salidas) {
      if (es(ESTADOS_RENGLON_LIGADO, s.estado)) {
        expect(s.sku && s.cantidadOc != null && s.cantidadOc > 0 && s.escala && s.comparacion, s.estado).toBeTruthy();
        expect(s.estado === 'precio_distinto', s.estado).toBe(s.comparacion !== 'igual');
      } else {
        // Sin cantidad o sin liga: nada que comprometer, ni escala ni comparación.
        expect([s.cantidadOc, s.escala, s.comparacion], s.estado).toEqual([null, null, null]);
        if (es(PROBLEMAS_ESCALA, s.estado)) expect(s.sku, s.estado).toBeTruthy();
      }
    }
  });
});

describe('[PQ.149] la propuesta de un aviso: qué renglón de OC le toca a cada concepto', () => {
  const F = '2026-11-20';
  const EQ = new Map<string, EquivalenciaAprendida>([
    ['PE-1101', eq({ sku: 'A', factorKepler: 24 })],   // la factura va en cajas; Kepler aplica 24 piezas por caja
    ['PE-2', eq({ sku: 'B', factorKepler: 1 })],
    ['PE-INEST', eq({ sku: 'C', estable: false })],
    ['PE-Z', eq({ sku: 'Z' })],
  ]);
  const CAJA = { c81: 24, c84: null };
  const ren = (o: Partial<RenglonOcAbierto>): RenglonOcAbierto =>
    ({ subtipo: '1', folio: 'OC1', renglon: 1, sku: 'A', fechaOc: '2026-11-01', precio: 240, ficha: CAJA, pendiente: 10, ...o });
  const OC1A = ren({ pendiente: 3 });                                                                   // vieja, le quedan 3 cajas
  const OC2A = ren({ folio: 'OC2', fechaOc: '2026-11-10', pendiente: 10 });                             // nueva, 10 cajas
  const OC1B = ren({ renglon: 2, sku: 'B', precio: 50, ficha: { c81: null, c84: null }, pendiente: 8 });
  const OC3B = ren({ folio: 'OC3', sku: 'B', precio: 55, fechaOc: '2026-11-15', ficha: { c81: null, c84: null }, pendiente: 20 });
  const c = (concepto: number, codigo: string | null, cantidad: number, precio: number): ConceptoXml =>
    ({ concepto, codigo, descripcion: null, cantidad, importe: cantidad * precio });

  it('gana el renglón que cuadra aunque haya una OC más vieja: a la vieja le quedan 3 cajas y vienen 5', () => {
    const [p] = proponerAviso([c(1, 'PE-1101', 5, 240)], EQ, [OC1A, OC2A], F);
    expect(p).toMatchObject({ estado: 'cuadra', liga: { folio: 'OC2', renglon: 1 }, cantidadOc: 5, pendienteOc: 10 });
  });

  it('entre dos que cuadran, la OC más vieja', () => {
    const [p] = proponerAviso([c(1, 'PE-1101', 2, 240)], EQ, [OC2A, OC1A], F);
    expect(p.liga).toEqual({ subtipo: '1', folio: 'OC1', renglon: 1 });
  });

  it('lo que toma un concepto ya no está para el siguiente de la misma factura', () => {
    const [a, b] = proponerAviso([c(1, 'PE-1101', 2, 240), c(2, 'PE-1101', 2, 240)], EQ, [OC1A], F);
    expect(a).toMatchObject({ estado: 'cuadra', pendienteOc: 3 });
    expect(b).toMatchObject({ estado: 'excede_pendiente', pendienteOc: 1, liga: { folio: 'OC1' } });
  });

  it('el precio igual gana a la cantidad que cabe: excede lo pendiente va antes que precio distinto', () => {
    // 10 a $55: la OC1 (a $50) cabe pero sube de precio; la OC3 (a $55) cuadra.
    expect(proponerAviso([c(1, 'PE-2', 10, 55)], EQ, [OC1B, OC3B], F)[0]).toMatchObject({ estado: 'cuadra', liga: { folio: 'OC3' } });
    // 25 a $50: la OC1 (a $50) se excede (le quedan 8); la OC3 (a $55) cabe pero baja de precio → la de su precio.
    expect(proponerAviso([c(1, 'PE-2', 25, 50)], EQ, [OC1B, OC3B], F)[0]).toMatchObject({ estado: 'excede_pendiente', liga: { folio: 'OC1', renglon: 2 } });
  });

  it('sin equivalencia, con una que no deja ligar, o sin renglón de su producto: sin liga y con su motivo', () => {
    const ps = proponerAviso([c(1, 'NUEVO-9', 1, 10), c(2, 'PE-INEST', 1, 10), c(3, 'PE-Z', 1, 10), c(4, null, 1, 10)], EQ, [OC1A, OC1B], F);
    expect(ps.map((p) => [p.estado, p.liga])).toEqual([
      ['sin_equivalencia', null], ['equivalencia_inestable', null], ['sin_oc', null], ['sin_codigo', null],
    ]);
  });

  it('pasa sola: todo cuadra Y lo pendiente se midió; un «cuadra» sin pendiente medido va a revisión', () => {
    const conMedida = proponerAviso([c(1, 'PE-1101', 2, 240)], EQ, [OC1A], F);
    const sinMedida = proponerAviso([c(1, 'PE-1101', 2, 240)], EQ, [ren({ pendiente: null })], F);
    expect(sinMedida[0].estado).toBe('cuadra');
    expect(avisoPasaSolo(conMedida)).toBe(true);
    expect(avisoPasaSolo(sinMedida)).toBe(false);
    expect(avisoPasaSolo([])).toBe(false);
  });
});

describe('[PQ.149] confirmar un aviso: la decisión de la persona, evaluada otra vez', () => {
  const F = '2026-11-20';
  const EQ = new Map<string, EquivalenciaAprendida>([['PE-1101', eq({ sku: 'A', factorKepler: 24 })], ['PE-2', eq({ sku: 'B', factorKepler: 1 })]]);
  const ren = (o: Partial<RenglonOcAbierto>): RenglonOcAbierto =>
    ({ subtipo: '1', folio: 'OC1', renglon: 1, sku: 'A', fechaOc: '2026-11-01', precio: 240, ficha: { c81: 24, c84: null }, pendiente: 3, ...o });
  const OC1A = ren({});
  const OC2A = ren({ folio: 'OC2', fechaOc: '2026-11-10', pendiente: 10 });
  const OC1B = ren({ renglon: 2, sku: 'B', precio: 50, ficha: { c81: null, c84: null }, pendiente: 8 });
  const RENS = [OC1A, OC2A, OC1B];
  const CONCEPTOS: ConceptoXml[] = [
    { concepto: 1, codigo: 'PE-1101', descripcion: null, cantidad: 5, importe: 1200 },
    { concepto: 2, codigo: 'NUEVO-9', descripcion: null, cantidad: 4, importe: 200 },
  ];
  const ok = (r: ReturnType<typeof confirmarAviso>): RenglonConfirmado[] => {
    if ('errores' in r) throw new Error(r.errores.join(' | '));
    return r.renglones;
  };
  const err = (r: ReturnType<typeof confirmarAviso>): string => ('errores' in r ? r.errores.join(' | ') : 'SIN ERRORES');

  it('aceptar la propuesta tal cual: «propuesta», con el mismo estado, el factor y el precio de la OC', () => {
    const [a, b] = ok(confirmarAviso(CONCEPTOS, EQ, RENS, F, [
      { concepto: 1, liga: { subtipo: '1', folio: 'OC2', renglon: 1 } }, { concepto: 2, liga: null },
    ]));
    expect(a).toMatchObject({ estado: 'cuadra', ligadoPor: 'propuesta', factor: 24, precioOc: 240, cantidadOc: 5, pendienteOc: 10 });
    expect(b).toMatchObject({ estado: 'sin_equivalencia', ligadoPor: 'propuesta', liga: null, factor: null, precioOc: null });
  });

  it('cambiar a otro renglón del mismo producto es «persona», y se evalúa contra ESE renglón', () => {
    const [a] = ok(confirmarAviso(CONCEPTOS, EQ, RENS, F, [
      { concepto: 1, liga: { subtipo: '1', folio: 'OC1', renglon: 1 } }, { concepto: 2, liga: null },
    ]));
    expect(a).toMatchObject({ estado: 'excede_pendiente', ligadoPor: 'persona', liga: { folio: 'OC1' }, pendienteOc: 3 });
  });

  it('quitar la liga que la Suite propuso es «persona»: queda sin OC', () => {
    const [a] = ok(confirmarAviso(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: null }, { concepto: 2, liga: null }]));
    expect(a).toMatchObject({ estado: 'sin_oc', ligadoPor: 'persona', liga: null, sku: 'A' });
  });

  it('ligar a mano, con su factor, un concepto que la historia no conoce', () => {
    const [, b] = ok(confirmarAviso(CONCEPTOS, EQ, RENS, F, [
      { concepto: 1, liga: { subtipo: '1', folio: 'OC2', renglon: 1 } },
      { concepto: 2, liga: { subtipo: '1', folio: 'OC1', renglon: 2 }, factor: 1 },
    ]));
    expect(b).toMatchObject({ estado: 'cuadra', ligadoPor: 'persona', sku: 'B', factor: 1, cantidadOc: 4, precioOc: 50 });
  });

  it('ligar a mano un concepto SIN código del proveedor (opcional en el CFDI 4.0): con su factor liga, sin factor no', () => {
    const sinCodigo: ConceptoXml[] = [CONCEPTOS[0], { concepto: 2, codigo: null, descripcion: 'PALETA', cantidad: 4, importe: 200 }];
    const L = { subtipo: '1', folio: 'OC1', renglon: 2 };
    const L1 = { subtipo: '1', folio: 'OC2', renglon: 1 };
    const [, b] = ok(confirmarAviso(sinCodigo, EQ, RENS, F, [{ concepto: 1, liga: L1 }, { concepto: 2, liga: L, factor: 1 }]));
    expect(b).toMatchObject({ estado: 'cuadra', ligadoPor: 'persona', codigo: null, sku: 'B', factor: 1, cantidadOc: 4, precioOc: 50 });
    expect(err(confirmarAviso(sinCodigo, EQ, RENS, F, [{ concepto: 1, liga: L1 }, { concepto: 2, liga: L }]))).toMatch(/Concepto 2: .*di cuántas unidades/);
    // La propuesta no cambia: sin código y sin la persona, sigue sin liga y con su motivo.
    expect(proponerAviso(sinCodigo, EQ, RENS, F)[1]).toMatchObject({ estado: 'sin_codigo', liga: null });
  });

  it('el factor escrito a mano va de 0.0001 a 100,000: 1e13 no cabe en la columna y era un 500', () => {
    const con = (factor: number) =>
      confirmarAviso(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: null }, { concepto: 2, liga: { subtipo: '1', folio: 'OC1', renglon: 2 }, factor }]);
    for (const f of [1e13, 100000.01, 0.00009, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(err(con(f))).toMatch(/de 0.0001 a 100,000/);
    expect([0.0001, 1, 24, 100000].map(factorManualValido)).toEqual([true, true, true, true]);
    expect(ok(con(1))[1]).toMatchObject({ estado: 'cuadra', factor: 1 });
  });

  it('dos conceptos al mismo renglón: el segundo se mide con lo que dejó el primero', () => {
    const dos: ConceptoXml[] = [CONCEPTOS[0], { ...CONCEPTOS[0], concepto: 2, cantidad: 2, importe: 480 }];
    const [a, b] = ok(confirmarAviso(dos, EQ, RENS, F, [
      { concepto: 1, liga: { subtipo: '1', folio: 'OC2', renglon: 1 } }, { concepto: 2, liga: { subtipo: '1', folio: 'OC2', renglon: 1 } },
    ]));
    expect([a.estado, b.estado, b.pendienteOc]).toEqual(['cuadra', 'cuadra', 5]);
    const [, b2] = ok(confirmarAviso([dos[0], { ...dos[1], cantidad: 6, importe: 1440 }], EQ, RENS, F, [
      { concepto: 1, liga: { subtipo: '1', folio: 'OC2', renglon: 1 } }, { concepto: 2, liga: { subtipo: '1', folio: 'OC2', renglon: 1 } },
    ]));
    expect(b2.estado).toBe('excede_pendiente');
  });

  it('cada error, con lo que falta decir', () => {
    const L1 = { subtipo: '1', folio: 'OC2', renglon: 1 };
    expect(err(confirmarAviso(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: L1 }]))).toMatch(/Falta decir qué pasa con el concepto 2/);
    expect(err(confirmarAviso(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: L1 }, { concepto: 1, liga: null }, { concepto: 2, liga: null }])))
      .toMatch(/concepto 1 viene dos veces/);
    expect(err(confirmarAviso(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: L1 }, { concepto: 2, liga: null }, { concepto: 7, liga: null }])))
      .toMatch(/concepto 7 no está en la factura/);
    expect(err(confirmarAviso(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: { subtipo: '1', folio: 'OC9', renglon: 1 } }, { concepto: 2, liga: null }])))
      .toMatch(/OC9 no es de las OC abiertas/);
    // ligar sin factor un concepto que la historia no lleva a ese producto (desconocido, o a otro producto)
    expect(err(confirmarAviso(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: L1 }, { concepto: 2, liga: { subtipo: '1', folio: 'OC1', renglon: 2 } }])))
      .toMatch(/Concepto 2: .*di cuántas unidades/);
    expect(err(confirmarAviso(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: { subtipo: '1', folio: 'OC1', renglon: 2 } }, { concepto: 2, liga: null }])))
      .toMatch(/Concepto 1: .*producto B/);
    expect(err(confirmarAviso(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: L1, factor: 0 }, { concepto: 2, liga: null }])))
      .toMatch(/mayor que cero/);
    expect(err(confirmarAviso(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: L1 }, { concepto: 2, liga: null, factor: 3 }])))
      .toMatch(/sólo sirve para ligarlo/);
  });
});

describe('[PQ.151] evaluar sin guardar: cada error con su concepto, y los demás conceptos evaluados', () => {
  const F = '2026-11-20';
  const EQ = new Map<string, EquivalenciaAprendida>([['PE-1101', eq({ sku: 'A', factorKepler: 24 })]]);
  const ren = (o: Partial<RenglonOcAbierto>): RenglonOcAbierto =>
    ({ subtipo: '1', folio: 'OC1', renglon: 1, sku: 'A', fechaOc: '2026-11-01', precio: 240, ficha: { c81: 24, c84: null }, pendiente: 10, ...o });
  const RENS = [ren({}), ren({ renglon: 2, sku: 'B', precio: 50, ficha: { c81: null, c84: null }, pendiente: 8 })];
  const CONCEPTOS: ConceptoXml[] = [
    { concepto: 1, codigo: 'PE-1101', descripcion: null, cantidad: 5, importe: 1200 },
    { concepto: 2, codigo: 'NUEVO-9', descripcion: null, cantidad: 4, importe: 200 },
  ];
  const L1 = { subtipo: '1', folio: 'OC1', renglon: 1 };
  const LB = { subtipo: '1', folio: 'OC1', renglon: 2 };
  const tipos = (r: ReturnType<typeof evaluarElecciones>) => r.errores.map((e) => [e.concepto, e.tipo]);

  it('un concepto que pide factor no impide ver el resultado de los demás', () => {
    const r = evaluarElecciones(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: L1 }, { concepto: 2, liga: LB }]);
    expect(tipos(r)).toEqual([[2, 'pide_factor']]);
    expect(r.renglones.map((x) => [x.concepto, x.estado, x.cantidadOc])).toEqual([[1, 'cuadra', 5]]);
  });

  it('cada error dice su concepto y su tipo', () => {
    const casos: Array<[Parameters<typeof evaluarElecciones>[4], Array<[number, string]>]> = [
      [[{ concepto: 1, liga: L1 }], [[2, 'concepto_faltante']]],
      [[{ concepto: 1, liga: L1 }, { concepto: 1, liga: null }, { concepto: 2, liga: null }], [[1, 'concepto_repetido']]],
      [[{ concepto: 1, liga: L1 }, { concepto: 2, liga: null }, { concepto: 7, liga: null }], [[7, 'concepto_ajeno']]],
      [[{ concepto: 1, liga: { ...L1, folio: 'OC9' } }, { concepto: 2, liga: null }], [[1, 'renglon_ajeno']]],
      [[{ concepto: 1, liga: L1, factor: 0 }, { concepto: 2, liga: null }], [[1, 'factor_invalido']]],
      [[{ concepto: 1, liga: L1 }, { concepto: 2, liga: null, factor: 3 }], [[2, 'factor_sin_liga']]],
    ];
    for (const [elecciones, esperado] of casos) expect(tipos(evaluarElecciones(CONCEPTOS, EQ, RENS, F, elecciones))).toEqual(esperado);
    expect(new Set(casos.flatMap(([, e]) => e.map(([, t]) => t))).size + 1).toBe(TIPOS_ERROR_ELECCION.length);   // + pide_factor, arriba
  });

  it('con un error de forma (falta, sobra o se repite un concepto) no se evalúa nada', () => {
    expect(evaluarElecciones(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: L1 }]).renglones).toEqual([]);
  });

  it('confirmar es evaluar con los errores en palabras: los mismos mensajes, el mismo resultado', () => {
    const malas = [{ concepto: 1, liga: L1 }, { concepto: 2, liga: LB }];
    const r = evaluarElecciones(CONCEPTOS, EQ, RENS, F, malas);
    expect(confirmarAviso(CONCEPTOS, EQ, RENS, F, malas)).toEqual({ errores: r.errores.map((e) => e.mensaje) });
    const buenas = [{ concepto: 1, liga: L1 }, { concepto: 2, liga: LB, factor: 1 }];
    expect(confirmarAviso(CONCEPTOS, EQ, RENS, F, buenas)).toEqual({ renglones: evaluarElecciones(CONCEPTOS, EQ, RENS, F, buenas).renglones });
  });

  it('⭐ un factor mal escrito se ve ANTES de confirmar: el precio deja de ser el de la OC', () => {
    const con = (factor: number) => evaluarElecciones(CONCEPTOS, EQ, RENS, F, [{ concepto: 1, liga: L1 }, { concepto: 2, liga: LB, factor }]).renglones[1];
    expect(con(1)).toMatchObject({ estado: 'cuadra', cantidadOc: 4, comparacion: 'igual' });          // 4 piezas a $50 = la OC
    expect(con(1.1)).toMatchObject({ estado: 'precio_distinto', comparacion: 'baja' });               // un dedazo chico: $45.45
    expect(con(12).estado).toBe('otra_escala_sin_factor');                                            // uno grande: ni la escala casa
  });
});
