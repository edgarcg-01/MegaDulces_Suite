import {
  TIPO_INTERRUPTOR, TIPO_INTERRUPTOR_CON_NOMBRE, configuracionDe, entregaDeLaFila, gruposDeLaPasada, tipoDeLaFila, type FilaConversion,
} from './tickets-sin-factura.pasada';

/**
 * `[CSU.46]` C2 — la pasada con tickets de un cliente con nombre en la misma cola (anexo TF §8f, D3): cada renglón va con su
 * interruptor y su tope, y el escritor recibe el cliente. Un renglón sin clave de cliente es CONTADO, como todos los que ya
 * están en la cola (2,924 en prod el 2026-12-11).
 */
const AHORA = '2026-12-11T18:00:00.000Z';
const fila = (x: Partial<FilaConversion> = {}): FilaConversion => ({
  id: 'f1', sucursal: '08', caja: 4, ticket_folio: '0011073', ticket_date: '2026-12-09', amount: '116', status: 'pendiente',
  attempts: 0, updated_at: AHORA, kepler_folio: null, kepler_poliza: null, kepler_poliza_table: null, note: null, written_at: null,
  confirmed_by_name: 'finanzas.prueba', confirmed_at: AHORA, cut_key: 'C4-0000123', ...x,
});

describe('[CSU.46] qué interruptor aplica a cada renglón de la cola', () => {
  it('sin clave de cliente (null, ausente o en blanco) → el de CONTADO; con clave → el de los tickets con nombre', () => {
    expect(tipoDeLaFila(fila({ customer_code: null }))).toBe(TIPO_INTERRUPTOR);
    expect(tipoDeLaFila(fila())).toBe(TIPO_INTERRUPTOR);
    expect(tipoDeLaFila(fila({ customer_code: '  ' }))).toBe(TIPO_INTERRUPTOR);
    expect(tipoDeLaFila(fila({ customer_code: '20625' }))).toBe(TIPO_INTERRUPTOR_CON_NOMBRE);
    expect(TIPO_INTERRUPTOR_CON_NOMBRE).toBe('factura_no_fiscal_con_nombre');
  });
});

describe('[CSU.46] lo que la pasada le manda al escritor', () => {
  it('CONTADO: el ticket y su corte, sin cliente (igual que antes)', () => {
    expect(entregaDeLaFila(fila())).toEqual({ sucursal: '08', caja: 4, folio: '0011073', cutKey: 'C4-0000123' });
    expect(entregaDeLaFila(fila({ cut_key: null }))).toEqual({ sucursal: '08', caja: 4, folio: '0011073', cutKey: null });
  });
  it('con nombre: además la clave del cliente, sin espacios', () => {
    expect(entregaDeLaFila(fila({ customer_code: ' 20625 ' }))).toEqual({ sucursal: '08', caja: 4, folio: '0011073', cutKey: 'C4-0000123', cliente: '20625' });
  });
});

describe('[CSU.46] la pasada va por sucursal y por interruptor', () => {
  it('un grupo por (sucursal, tipo), en el orden de los candidatos, con sus renglones en orden', () => {
    const a = fila({ id: 'a', sucursal: '03' });
    const b = fila({ id: 'b', sucursal: '08', customer_code: '20625' });
    const c = fila({ id: 'c', sucursal: '08' });
    const d = fila({ id: 'd', sucursal: '03' });
    const e = fila({ id: 'e', sucursal: '08', customer_code: '30000' });
    const g = gruposDeLaPasada([a, b, c, d, e]);
    expect(g.map((x) => [x.sucursal, x.tipo, x.filas.map((f) => f.id)])).toEqual([
      ['03', TIPO_INTERRUPTOR, ['a', 'd']],
      ['08', TIPO_INTERRUPTOR_CON_NOMBRE, ['b', 'e']],
      ['08', TIPO_INTERRUPTOR, ['c']],
    ]);
  });
  it('sin candidatos, sin grupos', () => {
    expect(gruposDeLaPasada([])).toEqual([]);
  });
});

describe('[CSU.46] la configuración del interruptor de los tickets con nombre', () => {
  const abierto = { encendida: true, motivos: [] };
  it('el canario: la 08 encendida con tope 1', () => {
    expect(configuracionDe('08', abierto, { encendida: true, tope_dia: 1 }, 0, TIPO_INTERRUPTOR_CON_NOMBRE))
      .toMatchObject({ encendida: true, motivos: [], tope_dia: 1 });
  });
  it('❌ sin renglón (las otras siete tiendas, al nacer): apagada, y nombra SU interruptor', () => {
    const c = configuracionDe('07', abierto, null, 0, TIPO_INTERRUPTOR_CON_NOMBRE);
    expect(c.encendida).toBe(false);
    expect(c.motivos.join()).toBe('La sucursal 07 no tiene interruptor «factura_no_fiscal_con_nombre» (kepler_push_switch): apagada');
  });
  it('❌ como nace en la 08: apagado', () => {
    expect(configuracionDe('08', abierto, { encendida: false, tope_dia: 1 }, 0, TIPO_INTERRUPTOR_CON_NOMBRE).motivos.join())
      .toBe('El interruptor «factura_no_fiscal_con_nombre» de la sucursal 08 está apagado (kepler_push_switch)');
  });
  it('sin tipo, el de CONTADO: el mismo texto de antes', () => {
    expect(configuracionDe('07', abierto, null, 0).motivos.join())
      .toBe('La sucursal 07 no tiene interruptor «factura_no_fiscal» (kepler_push_switch): apagada');
  });
});
