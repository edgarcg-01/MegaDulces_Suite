import { fechaKepler } from './box-labels.contract';
import { MAX_CAJAS_POR_ENVIO, colorDelRollo, etiquetaDeCaja, fechaKeplerDeDia, mesCorto, validarRegistroDeCajas, type ColorDeRollo, type RegistrarCajasRequest } from './receiving-boxes.contract';

/**
 * `[PQ.112.12]` La etiqueta horizontal de la recepción. Los valores esperados salen de la maqueta que Edgar aprobó
 * el 2026-12-15 («ahora sí, la etiqueta está muy bien generada») y del cartel del andén de CEDIS (foto de Edgar).
 */
describe('mesCorto [PQ.112.12]', () => {
  it.each([
    ['2027-08-31', 'AGO 27'],
    ['2026-12-15', 'DIC 26'],
    ['2027-01-01', 'ENE 27'],
    [' 2027-11-30 ', 'NOV 27'],
  ])('%s → %s', (dia, esperado) => {
    expect(mesCorto(dia)).toBe(esperado);
  });

  it.each(['2027-13-01', '2027-00-10', '31/08/2027', '', null, undefined])('⛔ [negativa] %s no es un día', (dia) => {
    expect(mesCorto(dia)).toBeNull();
  });
});

/** El cartel del andén: verde 1/5/9, rosa 2/6/10, gris 3/7/11, amarillo 4/8/12, vigente desde 2026-12-01. */
const CARTEL: ColorDeRollo[] = [
  ['verde', '#B9DC7A'], ['rosa', '#F2A7C3'], ['gris', '#B4B4B8'], ['amarillo', '#FFF3A3'],
].flatMap(([color, hex], i) => [i + 1, i + 5, i + 9].map((mes) => ({ mes, color, hex, vigente_desde: '2026-12-01', vigente_hasta: null })));

describe('colorDelRollo [PQ.112.12]', () => {
  it('⭐ lo que llega en diciembre va en amarillo, y en enero en verde (el cambio de rollo de la PC del andén)', () => {
    expect(colorDelRollo(CARTEL, '2026-12-15')?.color).toBe('amarillo');
    expect(colorDelRollo(CARTEL, '2027-01-02')?.color).toBe('verde');
    expect(colorDelRollo(CARTEL, '2027-06-30')?.color).toBe('rosa');
  });

  it('⛔ [negativa] antes de que la regla existiera no hay color: no se adivina', () => {
    expect(colorDelRollo(CARTEL, '2026-11-30')).toBeNull();
  });

  it('una regla nueva (con su vigencia) gana sobre la anterior desde su día, y no antes', () => {
    const cambio: ColorDeRollo[] = [
      ...CARTEL.map((c) => (c.mes === 3 ? { ...c, vigente_hasta: '2027-03-10' } : c)),
      { mes: 3, color: 'azul', hex: '#9EC5F8', vigente_desde: '2027-03-10', vigente_hasta: null },
    ];
    expect(colorDelRollo(cambio, '2027-03-09')?.color).toBe('gris');
    expect(colorDelRollo(cambio, '2027-03-10')?.color).toBe('azul');
  });

  it('⛔ [negativa] un día mal escrito no tiene color', () => {
    expect(colorDelRollo(CARTEL, '15/12/2026')).toBeNull();
  });
});

describe('etiquetaDeCaja [PQ.112.12]', () => {
  const caja = {
    numero: '4000004716', sku: '06001', nombre: 'PALETA DE CAJETA 40 PZ CON CHILE Y TAMARINDO SURTIDA', uxc: 40,
    unidad_base: 'PZA', consecutivo: 4, caducidad: '2027-08-31', dia_recepcion: '2026-12-14',
    sucursal_nombre: 'CEDIS', oc_folio: 'X-A-35 0004512',
  };

  it('⭐ arma la etiqueta de la maqueta aprobada', () => {
    expect(etiquetaDeCaja(caja)).toEqual({
      numero: '4000004716',
      clave: 'C06001',
      consecutivo: '4',
      caducidad: 'AGO 27',
      recepcion: 'DIC 26',
      fecha: fechaKepler('2026-12-14T18:00:00Z'),
      contenido: '40 PZA',
      origen: 'CEDIS · OC X-A-35 0004512',
      nombre: 'PALETA DE CAJETA 40 PZ CON CHILE Y TAMARINDO SURTIDA',
    });
  });

  it('la fecha de Kepler es la misma que imprime la etiqueta de RE.ETQ para ese día', () => {
    for (const [dia, instante] of [['2026-12-14', '2026-12-14T18:00:00Z'], ['2027-01-01', '2027-01-01T18:00:00Z'], ['2028-12-31', '2028-12-31T18:00:00Z']]) {
      expect(fechaKeplerDeDia(dia)).toBe(fechaKepler(instante));
    }
  });

  it('⛔ [negativa] sin caducidad no se imprime una: el bloque va vacío', () => {
    expect(etiquetaDeCaja({ ...caja, caducidad: null }).caducidad).toBeNull();
  });

  it('sin OC ni nombre de sucursal, el origen no deja separadores sueltos; sin nombre, la clave', () => {
    const e = etiquetaDeCaja({ ...caja, oc_folio: null, sucursal_nombre: null, nombre: '  ' });
    expect(e.origen).toBe('');
    expect(e.nombre).toBe('06001');
  });

  it('por kilo: la cantidad conserva su fracción', () => {
    expect(etiquetaDeCaja({ ...caja, uxc: 2.5, unidad_base: 'KG' }).contenido).toBe('2.5 KG');
  });
});

describe('validarRegistroDeCajas [PQ.112.12]', () => {
  const bien: RegistrarCajasRequest = {
    request_key: 'r-1', sucursal: '00', sku: '06001', nombre: 'PALETA', unidad: 'CJA', unidad_base: 'PZA', uxc: 40,
    cajas: [{ consecutivo: 1, caducidad: '2027-08-31' }, { consecutivo: 2, caducidad: '2027-11-30' }, { consecutivo: 3, caducidad: null }],
  };

  it('CONTROL: el pedido de la pantalla pasa, con una caducidad distinta por caja y una sin caducidad', () => {
    expect(validarRegistroDeCajas(bien)).toBeNull();
  });

  it.each<[string, Partial<RegistrarCajasRequest>]>([
    ['sin llave del envío', { request_key: ' ' }],
    ['la sucursal por nombre', { sucursal: 'CEDIS' }],
    ['sin producto', { sku: '' }],
    ['sin unidad base', { unidad_base: '' }],
    ['cero piezas por caja', { uxc: 0 }],
    ['sin cajas', { cajas: [] }],
    ['una caja repetida', { cajas: [{ consecutivo: 1, caducidad: null }, { consecutivo: 1, caducidad: null }] }],
    ['un consecutivo en cero', { cajas: [{ consecutivo: 0, caducidad: null }] }],
    ['una caducidad que no es fecha', { cajas: [{ consecutivo: 1, caducidad: '31/08/2027' }] }],
    ['más cajas que el tope', { cajas: Array.from({ length: MAX_CAJAS_POR_ENVIO + 1 }, (_, i) => ({ consecutivo: i + 1, caducidad: null })) }],
  ])('⛔ [negativa] %s se rechaza con un mensaje', (_caso, cambio) => {
    const msg = validarRegistroDeCajas({ ...bien, ...cambio });
    expect(typeof msg).toBe('string');
    expect(msg!.length).toBeGreaterThan(5);
  });
});
