import {
  CAMPOS_EDITABLES, ESTADO_QUE_SE_EDITA, MOTIVO_EDICION_MINIMO,
  cambiosDelVale, camposQueNoSeEditan, faltaMotivoDeEdicion, firmaConVersionVieja, porQueNoSeEdita, sePuedeEditarElVale,
} from './editar-vale.contract';

/** `[GX.116]` Editar un vale mientras nadie lo aprueba: qué, cuándo, con su porqué, y no firmar una versión vieja. */
const RECIBIDA = { status: 'recibida', deleted_at: null, origen: null, kepler_expense_status: null, ligado_a_pago_de_viaje: false };

describe('[GX.116] porQueNoSeEdita', () => {
  it('se edita sólo en «Espera firma» (recibida)', () => {
    expect(ESTADO_QUE_SE_EDITA).toBe('recibida');
    expect(porQueNoSeEdita(RECIBIDA)).toBeNull();
    expect(sePuedeEditarElVale(RECIBIDA)).toBe(true);
  });
  it.each(['aprobada', 'revision', 'validada', 'rechazada'])('en %s no: ya lo revisaron', (status) => {
    expect(porQueNoSeEdita({ ...RECIBIDA, status })).toMatch(/Ya lo revisaron/);
    expect(sePuedeEditarElVale({ ...RECIBIDA, status })).toBe(false);
  });
  it('uno borrado no se edita: se restaura primero', () => {
    expect(porQueNoSeEdita({ ...RECIBIDA, deleted_at: '2026-12-11T10:00:00Z' })).toMatch(/borrado/);
  });
  it('la solicitud que nació en la Suite no se edita aquí', () => {
    expect(porQueNoSeEdita({ ...RECIBIDA, origen: 'solicitud' })).toMatch(/nació en la Suite/);
  });
  it.each(['writing', 'in_doubt', 'written', 'seen_in_ods'])('con su gasto %s en Kepler no', (k) => {
    expect(porQueNoSeEdita({ ...RECIBIDA, kepler_expense_status: k })).toMatch(/Kepler/);
  });
  it('con su gasto fallido o sin gasto sí (nada quedó escrito)', () => {
    expect(porQueNoSeEdita({ ...RECIBIDA, kepler_expense_status: 'failed' })).toBeNull();
  });
  it('si un pago de viaje lo usa, no', () => {
    expect(porQueNoSeEdita({ ...RECIBIDA, ligado_a_pago_de_viaje: true })).toMatch(/pago de viaje/);
  });
  it('sin vale, lo dice', () => {
    expect(porQueNoSeEdita(null)).toMatch(/No encuentro/);
    expect(sePuedeEditarElVale(undefined)).toBe(false);
  });
});

describe('[GX.116] el porqué (D5)', () => {
  it(`pide al menos ${MOTIVO_EDICION_MINIMO} letras, sin contar espacios de sobra`, () => {
    expect(faltaMotivoDeEdicion('')).toMatch(/por qué/);
    expect(faltaMotivoDeEdicion(null)).toMatch(/por qué/);
    expect(faltaMotivoDeEdicion('   corto   ')).toMatch(/por qué/);
    expect(faltaMotivoDeEdicion('me   equivoqué')).toBeNull();
  });
});

describe('[GX.116] camposQueNoSeEditan (D1)', () => {
  it('sólo concepto, forma de pago, detalle, archivos y el motivo', () => {
    expect([...CAMPOS_EDITABLES]).toEqual(['comentarios', 'forma_pago', 'forma_pago_detalle', 'files']);
    expect(camposQueNoSeEditan({ comentarios: 'x', forma_pago: 'efectivo', forma_pago_detalle: '', files: [], motivo: 'y' })).toEqual([]);
  });
  it('el importe, el proveedor o el estado se rechazan, no se ignoran callados', () => {
    expect(camposQueNoSeEditan({ importe: 10, comentarios: 'x' })).toEqual(['importe']);
    expect(camposQueNoSeEditan({ proveedor: 'X', status: 'validada', sucursal: '02' })).toEqual(['proveedor', 'status', 'sucursal']);
  });
  it('sin cuerpo no hay nada de sobra', () => {
    expect(camposQueNoSeEditan(null)).toEqual([]);
    expect(camposQueNoSeEditan(undefined)).toEqual([]);
  });
});

describe('[GX.116] cambiosDelVale', () => {
  const ANTES = {
    comentarios: 'Focos para bodega', forma_pago: 'tarjeta', forma_pago_detalle: '1234',
    files: [{ url: 'u1', role: 'comprobante_1' }, { url: 'u2', role: 'evidencia_1', live: true }],
  };
  it('sin cambios no hay nada que registrar (espacios no cuentan)', () => {
    expect(cambiosDelVale(ANTES, { ...ANTES, comentarios: '  Focos   para bodega ' })).toEqual([]);
  });
  it('dice cada campo en palabras: la forma de pago por su nombre, no por su clave', () => {
    const c = cambiosDelVale(ANTES, { ...ANTES, forma_pago: 'efectivo', forma_pago_detalle: '' });
    expect(c).toEqual([
      { campo: 'forma_pago', antes: 'Tarjeta', despues: 'Efectivo' },
      { campo: 'forma_pago_detalle', antes: '1234', despues: 'sin detalle' },
    ]);
  });
  it('el concepto cambiado', () => {
    expect(cambiosDelVale(ANTES, { ...ANTES, comentarios: 'Focos LED para bodega' }))
      .toEqual([{ campo: 'comentarios', antes: 'Focos para bodega', despues: 'Focos LED para bodega' }]);
  });
  it('los archivos: cuántos quitó y cuántos agregó', () => {
    const c = cambiosDelVale(ANTES, { ...ANTES, files: [{ url: 'u2', role: 'evidencia_1', live: true }, { url: 'u3', role: 'comprobante_1' }] });
    expect(c).toEqual([{ campo: 'files', antes: '2 archivos', despues: '2 archivos (quitó 1, agregó 1)' }]);
  });
  it('lee los archivos como vienen de la base (texto JSON) igual que como arreglo', () => {
    expect(cambiosDelVale({ ...ANTES, files: JSON.stringify(ANTES.files) }, ANTES)).toEqual([]);
    expect(cambiosDelVale({ ...ANTES, files: 'no es json' }, { ...ANTES, files: [] })).toEqual([]);
  });
  it('una forma de pago desconocida se muestra tal cual, y la vacía se dice', () => {
    expect(cambiosDelVale({ forma_pago: null }, { forma_pago: 'trueque' }))
      .toEqual([{ campo: 'forma_pago', antes: 'sin forma de pago', despues: 'trueque' }]);
  });
});

describe('[GX.116] firmaConVersionVieja (D2)', () => {
  it('si se editó después de abrirlo, la firma se frena', () => {
    expect(firmaConVersionVieja(0, 1)).toBe(true);
    expect(firmaConVersionVieja(1, 2)).toBe(true);
  });
  it('si vio la última versión, se firma', () => {
    expect(firmaConVersionVieja(0, 0)).toBe(false);
    expect(firmaConVersionVieja(2, 2)).toBe(false);
  });
  it('sin lo que vio (otra pantalla, servidor viejo) no se frena: no se afirma lo que no se midió', () => {
    expect(firmaConVersionVieja(undefined, 3)).toBe(false);
    expect(firmaConVersionVieja(null, 3)).toBe(false);
    expect(firmaConVersionVieja(Number.NaN, 3)).toBe(false);
  });
});
