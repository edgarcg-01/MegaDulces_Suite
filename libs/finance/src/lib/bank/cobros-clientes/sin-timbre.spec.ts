import { cobrosSinTimbre, HORAS_PARA_AVISAR, type AltaEscrita } from './sin-timbre';

/** `[CAU.1.6]` Los cobros de la Suite que Kepler no timbró. Folios, clientes e importes inventados. */

const AHORA = new Date('2026-12-17T18:00:00Z');
const hace = (horas: number) => new Date(AHORA.getTime() - horas * 3_600_000).toISOString();
const alta = (o: Partial<AltaEscrita> = {}): AltaEscrita => ({
  renglon_banco: 'L1', fecha_banco: '2026-12-15', sucursal: '06', folio: '0001073', cliente: 'C2023', cliente_nombre: 'CLIENTE PRUEBA',
  factura: 'UD0801-0000951', importe: '1160.00', forma_pago: '01', registrado_en: hace(49), timbrado: false, cancelado: false, ...o,
});

describe('[CAU.1.6] cobrosSinTimbre', () => {
  it('avisa del cobro escrito que a las 48 h no tiene su nodo de pago en el ODS', () => {
    expect(cobrosSinTimbre([alta()], AHORA)).toEqual([{
      renglon_banco: 'L1', fecha_banco: '2026-12-15', sucursal: '06', folio: '0001073', cliente: 'C2023', cliente_nombre: 'CLIENTE PRUEBA',
      factura: 'UD0801-0000951', importe: 1160, forma_pago: '01', registrado_en: hace(49), horas: 49,
    }]);
  });

  it('⛔ no avisa antes de las 48 h: la réplica del ODS todavía puede no haberlo traído', () => {
    expect(cobrosSinTimbre([alta({ registrado_en: hace(47.9) })], AHORA)).toEqual([]);
    expect(cobrosSinTimbre([alta({ registrado_en: hace(HORAS_PARA_AVISAR) })], AHORA)).toHaveLength(1);
  });

  it('⛔ no avisa del timbrado ni del que Kepler ya canceló', () => {
    expect(cobrosSinTimbre([alta({ timbrado: true }), alta({ cancelado: true })], AHORA)).toEqual([]);
  });

  it('una fecha que no se lee no se avisa como si fuera vieja', () => {
    expect(cobrosSinTimbre([alta({ registrado_en: 'no es fecha' })], AHORA)).toEqual([]);
  });

  it('el más viejo primero, y la fecha puede llegar como Date (pg la da así)', () => {
    const r = cobrosSinTimbre([alta({ folio: '0001080', registrado_en: hace(50) }), alta({ folio: '0001075', registrado_en: new Date(hace(90)) })], AHORA);
    expect(r.map((x) => [x.folio, x.horas])).toEqual([['0001075', 90], ['0001080', 50]]);
  });
});
