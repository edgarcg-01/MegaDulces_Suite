import { identidadDeCuenta } from './citas';
import { detectarTraspasos, devolucionesDeSpei, type CuentaPropia, type RenglonBanco, type TraspasoKepler } from './detector';

/**
 * `[CB.93]` El detector de traspasos entre cuentas propias. Puro: sin base.
 *
 * ⭐ El primer caso es el CONTROL POSITIVO: un traspaso de Santander a Santander que Kepler ya tiene sale `en_kepler`
 * con su folio. Sin él, un detector que no detectara nada pasaría todos los rechazos de abajo.
 * ⛔ CLABE, números, nombres: de MENTIRA (el repo es público). La FORMA de cada concepto es la medida en noviembre.
 */
const cuenta = (id: string, etiqueta: string, clave: string | null, nombre: string, clabe: string | null,
  desde: string | null = '2026-11-01', hasta: string | null = '2026-11-30'): CuentaPropia =>
  ({ id, etiqueta, clave_kepler: clave, identidad: identidadDeCuenta(id, nombre, clabe), descarga_desde: desde, descarga_hasta: hasta });

const STDR = cuenta('stdr', '2169', '2169', 'SANTANDER 77700002169', '014496777000021695');
const STDR2 = cuenta('stdr2', '1604', '1604', 'BANCO STDER CH 88830160', '014496777888301604');
const BB = cuenta('bb', '4166', '4166', 'BANCO BAJIO 0111141660201', '11114166');
const BB2 = cuenta('bb2', '854', '5854', 'BANCO DEL BAJIO CH 22225854', '030229900099995854');
const BBVA = cuenta('bbva', '4176', '4176', 'BBVA BANCOMER 0999934176', '012496009999341767');
const BBVA2 = cuenta('bbva2', '4885', '4885', 'BBVA BANCOMER 0999934885', '012496009999348854');
const BTE = cuenta('bte', '7133', '7133', 'BANORTE 1111137133', '072496011111371332');
const CUENTAS = [STDR, STDR2, BB, BB2, BBVA, BBVA2, BTE];

let n = 0;
const r = (cuenta_id: string, fecha: string, mov: { sale?: number; entra?: number }, concepto: string | null,
  extra: Partial<RenglonBanco> = {}): RenglonBanco => ({
  id: `r${String(++n).padStart(3, '0')}`, cuenta_id, fecha, hora: null, concepto, entra: mov.entra ?? 0, sale: mov.sale ?? 0,
  referencia: null, rastreo: null, contraparte: null, ...extra,
});
const k = (folio: string, fecha: string, origen: string, destino: string, importe: number, capturado = fecha): TraspasoKepler =>
  ({ sucursal: '00', folio, fecha, capturado, origen, destino, importe });

describe('detector de traspasos — el estado contra Kepler (CB.93)', () => {
  it('CONTROL: Santander a Santander por Enlace, con su N-A-26: en_kepler, folio y atraso', () => {
    const d = detectarTraspasos([
      r('stdr2', '2026-11-19', { sale: 530000 }, 'CARGO TRANSFERENCIA ENLACE', { referencia: '590000J101', hora: '16:59' }),
      r('stdr', '2026-11-19', { entra: 530000 }, 'ABONO TRANSFERENCIA ENLACE',
        { referencia: '590000J101', hora: '16:59', contraparte: '01449677788830160496' }),
    ], CUENTAS, [k('0001324', '2026-11-19', '1604', '2169', 530000, '2026-11-23')]);
    expect(d.traspasos).toHaveLength(1);
    const t = d.traspasos[0];
    expect([t.origen.etiqueta, t.destino.etiqueta, t.importe, t.estado]).toEqual(['1604', '2169', 530000, 'en_kepler']);
    expect(t.llave).toBe(true);
    expect(t.evidencia).toBe(2);
    expect(t.kepler).toEqual({ sucursal: '00', folio: '0001324', fecha: '2026-11-19', capturado: '2026-11-23', dias_de_atraso: 4 });
    expect(d.resumen).toMatchObject({ traspasos: 1, en_kepler: 1, falta_en_kepler: 0, sueltas: 0, solo_en_kepler: 0, atraso_mediano: 4 });
  });

  it('BanBajío a Santander por SPEI, sin N-A-26: falta_en_kepler, con la CLABE y la clave de rastreo', () => {
    const d = detectarTraspasos([
      r('bb2', '2026-11-20', { sale: 45000 }, 'SPEI Enviado: | Institucion Receptora: SANTANDER | Cuenta Beneficiario: '
        + '014535777000021695 RFC Beneficiario: ND | Clave de Rastreo: BB2000000020001 Concepto del Pago: S11005'),
      r('stdr', '2026-11-20', { entra: 45000 }, 'ABONO TRANSFERENCIA SPEI', { rastreo: 'BB2000000020001', contraparte: '030229900099995854' }),
    ], CUENTAS, []);
    expect(d.traspasos.map((t) => [t.origen.etiqueta, t.destino.etiqueta, t.estado, t.evidencia])).toEqual([['854', '2169', 'falta_en_kepler', 3]]);
    expect(d.resumen.importe_falta_en_kepler).toBe(45000);
  });

  it('⭐ la pareja que no se dice: el SPEI de BBVA no cita a nadie, quien lo recibe sí lo cita', () => {
    const d = detectarTraspasos([
      r('bbva', '2026-11-23', { sale: 1000000 }, 'SPEI ENVIADO SANTANDER/0031110003 014 0011005', { referencia: '0031110003' }),
      r('stdr', '2026-11-23', { entra: 1000000 }, 'ABONO TRANSFERENCIA SPEI',
        { rastreo: 'BNET01002611230031110003', contraparte: '012496009999341767' }),
    ], CUENTAS, []);
    expect(d.traspasos.map((t) => [t.origen.etiqueta, t.destino.etiqueta, t.estado, t.llave])).toEqual([['4176', '2169', 'falta_en_kepler', true]]);
  });

  it('⛔ el 19-nov: dos de $100,000 a la misma hora entre cuatro cuentas; cada entrada dice de dónde vino', () => {
    const d = detectarTraspasos([
      r('bte', '2026-11-19', { sale: 100000 }, 'COMPRA ORDEN DE PAGO SPEI 191126 =REFERENCIA CTA/CLABE: 030229900055500017, '
        + 'TRASPASO A BB CVE RASTREO: 7875APR1202611190000000001'),
      r('bbva2', '2026-11-19', { sale: 100000 }, 'TRASPASO CUENTAS PROPIAS/ 0061110006 CUENTA: 0999934176 BNET'),
      r('bbva', '2026-11-19', { entra: 100000 }, 'TRASPASO CUENTAS PROPIAS/ 0061110006 CUENTA: 0999934885 BNET'),
      r('bb', '2026-11-19', { entra: 100000 }, 'SPEI Recibido: | Institucion contraparte: BANORTE Cuenta Ordenante: '
        + '072496011111371332 | Clave de Rastreo: 7875APR1202611190000000001 Concepto del Pago: TRASPASO A BB'),
    ], CUENTAS, [k('0001283', '2026-11-19', '7133', '4166', 100000), k('0001290', '2026-11-19', '4885', '4176', 100000)]);
    expect(d.traspasos.map((t) => `${t.origen.etiqueta}->${t.destino.etiqueta} ${t.kepler?.folio}`).sort())
      .toEqual(['4885->4176 0001290', '7133->4166 0001283']);
    expect(d.sueltas).toEqual([]);
  });

  it('⛔ un SPEI devuelto no es traspaso, y se reconoce por su referencia aunque haya otro igual', () => {
    const renglones = [
      r('bbva', '2026-11-20', { sale: 340000 }, 'SPEI ENVIADO SANTANDER/0031110005 014 0011005S11', { referencia: '0031110005' }),
      r('bbva', '2026-11-20', { entra: 340000 }, 'SPEI DEVUELTOSANTANDER/0031110005 014 0011005S11', { referencia: '0031110005' }),
      r('bbva', '2026-11-20', { sale: 340000 }, 'SPEI ENVIADO SANTANDER/0031110001 014 0011005S11005', { referencia: '0031110001' }),
      r('stdr', '2026-11-20', { entra: 340000 }, 'ABONO TRANSFERENCIA SPEI',
        { rastreo: 'BNET01002611200031110001', contraparte: '012496009999341767' }),
    ];
    expect([...devolucionesDeSpei(renglones).entries()]).toEqual([[renglones[0].id, renglones[1].id], [renglones[1].id, renglones[0].id]]);
    const d = detectarTraspasos(renglones, CUENTAS, []);
    expect(d.traspasos.map((t) => t.origen.renglon_id)).toEqual([renglones[2].id]);
    expect(d.sueltas.map((s) => [s.renglon_id, s.motivo])).toEqual([[renglones[0].id, 'devuelta']]);
    expect(d.resumen.devueltas).toBe(1);
  });

  it('⛔ la devuelta se encuentra por su referencia aunque sea la SEGUNDA salida (no por orden)', () => {
    const renglones = [
      r('bbva', '2026-11-20', { sale: 340000 }, 'SPEI ENVIADO SANTANDER/0031110001 014 0011005S11005', { referencia: '0031110001' }),
      r('bbva', '2026-11-20', { sale: 340000 }, 'SPEI ENVIADO SANTANDER/0031110005 014 0011005S11', { referencia: '0031110005' }),
      r('bbva', '2026-11-20', { entra: 340000 }, 'SPEI DEVUELTOSANTANDER/0031110005 014 0011005S11', { referencia: '0031110005' }),
    ];
    expect(devolucionesDeSpei(renglones).get(renglones[2].id)).toBe(renglones[1].id);
  });

  it('⛔ el pago de un cliente del mismo banco («DE LA CUENTA: <la suya>») no entra', () => {
    const d = detectarTraspasos([
      r('bte', '2026-11-07', { entra: 3821.7 }, 'TRASPASO 0000261107 , DE LA CUENTA: 0400000001 CLIENTE'),
      r('bb', '2026-11-05', { entra: 3000 }, 'Entrega de Recursos por 3,000.00 mxn de la cuenta 6900001 Cheqsi-1'),
    ], CUENTAS, []);
    expect(d.resumen).toMatchObject({ piernas: 0, traspasos: 0, sueltas: 0, genericas_sin_pareja: 0 });
  });

  it('una forma genérica sola, sin Kepler, no se dice traspaso — pero se cuenta', () => {
    const d = detectarTraspasos([r('stdr', '2026-11-10', { sale: 11832 }, 'CARGO TRANSFERENCIA ENLACE')], CUENTAS, []);
    expect(d.sueltas).toEqual([]);
    expect(d.resumen.genericas_sin_pareja).toBe(1);
  });

  it('una genérica sola que Kepler explica, con la otra cuenta sin descarga: otra_cuenta_sin_descarga', () => {
    const sinDescarga = { ...STDR, descarga_desde: '2026-11-09' };
    const d = detectarTraspasos([r('stdr2', '2026-11-03', { sale: 550000 }, 'CARGO TRANSFERENCIA ENLACE')],
      [sinDescarga, STDR2, BB, BB2, BBVA, BBVA2, BTE], [k('0001253', '2026-11-03', '1604', '2169', 550000)]);
    expect(d.sueltas.map((s) => [s.motivo, s.kepler?.folio])).toEqual([['otra_cuenta_sin_descarga', '0001253']]);
    expect(d.solo_en_kepler).toEqual([]);
  });

  it('una salida que cita una cuenta sin descarga ese día lo dice, aunque Kepler no la tenga', () => {
    const sinDescarga = { ...STDR, descarga_desde: '2026-11-09' };
    const d = detectarTraspasos([
      r('bb', '2026-11-06', { sale: 600000 }, 'SPEI Enviado: | Institucion Receptora: SANTANDER | Cuenta Beneficiario: 014535777000021695'),
    ], [sinDescarga, STDR2, BB, BB2, BBVA, BBVA2, BTE], []);
    expect(d.sueltas.map((s) => [s.motivo, s.nombra])).toEqual([['otra_cuenta_sin_descarga', ['2169']]]);
  });

  it('dos piernas que sólo coinciden en importe y día: por_confirmar, nunca falta_en_kepler', () => {
    const d = detectarTraspasos([
      r('stdr2', '2026-11-12', { sale: 23768.4 }, 'CARGO TRANSFERENCIA ENLACE', { referencia: 'A00000001' }),
      r('stdr', '2026-11-12', { entra: 23768.4 }, 'ABONO TRANSFERENCIA ENLACE', { referencia: 'B00000002' }),
    ], CUENTAS, []);
    expect(d.traspasos.map((t) => [t.estado, t.evidencia])).toEqual([['por_confirmar', 0]]);
    expect(d.resumen.falta_en_kepler).toBe(0);
  });

  it('una cuenta sin clave de tesorería en Kepler: cuenta_sin_kepler (no hay dónde escribirlo)', () => {
    const sinClave = { ...BB, clave_kepler: null };
    const d = detectarTraspasos([
      r('bbva', '2026-11-23', { sale: 600000 }, 'SPEI ENVIADO BAJIO/0031110002 030 0231126TRASPASO A BB', { referencia: '0031110002' }),
      r('bb', '2026-11-23', { entra: 600000 }, 'SPEI Recibido: | Cuenta Ordenante: 012496009999341767 | Clave de Rastreo: BNET01002611230031110002'),
    ], [STDR, STDR2, sinClave, BB2, BBVA, BBVA2, BTE], [k('0001500', '2026-11-23', '4176', '2169', 600000)]);
    // El N-A-26 de 4176 a OTRA cuenta no es de este par: sin la clave del destino no se liga nada.
    expect(d.traspasos.map((t) => [t.estado, t.kepler])).toEqual([['cuenta_sin_kepler', null]]);
  });

  it('⛔ un N-A-26 a 5 días no es de este traspaso: Kepler pone la fecha del banco', () => {
    const d = detectarTraspasos([
      r('bbva', '2026-11-23', { sale: 1000000 }, 'SPEI ENVIADO SANTANDER/0031110003 014 0011005', { referencia: '0031110003' }),
      r('stdr', '2026-11-23', { entra: 1000000 }, 'ABONO TRANSFERENCIA SPEI', { rastreo: 'BNET01002611230031110003', contraparte: '012496009999341767' }),
    ], CUENTAS, [k('0001501', '2026-11-28', '4176', '2169', 1000000)]);
    expect(d.traspasos.map((t) => t.estado)).toEqual(['falta_en_kepler']);
    expect(d.solo_en_kepler.map((x) => x.folio)).toEqual(['0001501']);
  });

  it('lo que Kepler tiene y el banco no explica: por qué', () => {
    const d = detectarTraspasos([], CUENTAS, [
      k('0001254', '2026-11-05', '1463', '2169', 500000),
      k('0009999', '2026-11-20', '4176', '2169', 77000),
    ]);
    expect(d.solo_en_kepler.map((x) => [x.folio, x.motivo])).toEqual([
      ['0001254', 'cuenta_sin_descarga'], ['0009999', 'sin_movimiento_en_el_banco'],
    ]);
  });

  it('dos traspasos iguales el mismo día se llevan un documento cada uno; el de otra fecha queda fuera', () => {
    const par = (ref: string) => [
      r('bte', '2026-11-27', { sale: 50000 }, `TRASPASO A CUENTA PROPIA 0027112026 IVA:00000000.00 , A LA CUENTA 1111137744 ${ref}`),
    ];
    const bte2 = cuenta('bte2', '7744', '7744', 'BANORTE SA CTA 1111137744', '072496011111377448');
    const d = detectarTraspasos([
      ...par('A'), r('bte2', '2026-11-27', { entra: 50000 }, 'DEPOSITO DE CUENTA PROPIA 0027112026 , DE LA CUENTA 1111137133'),
      ...par('B'), r('bte2', '2026-11-27', { entra: 50000 }, 'DEPOSITO DE CUENTA PROPIA 0027112026 , DE LA CUENTA 1111137133'),
    ], [...CUENTAS, bte2], [
      k('0001400', '2026-11-27', '7133', '7744', 50000), k('0001401', '2026-11-27', '7133', '7744', 50000),
      k('0001402', '2026-11-20', '7133', '7744', 50000),
    ]);
    expect(d.traspasos.map((t) => t.kepler?.folio).sort()).toEqual(['0001400', '0001401']);
    expect(d.solo_en_kepler.map((x) => x.folio)).toEqual(['0001402']);
  });

  it('el orden de los renglones no cambia el resultado', () => {
    const renglones = [
      r('bbva', '2026-11-23', { sale: 1000000 }, 'SPEI ENVIADO SANTANDER/0031110003 014 0011005', { referencia: '0031110003' }),
      r('stdr', '2026-11-23', { entra: 1000000 }, 'ABONO TRANSFERENCIA SPEI', { rastreo: 'BNET01002611230031110003', contraparte: '012496009999341767' }),
      r('bbva', '2026-11-23', { sale: 1000000 }, 'SPEI ENVIADO SANTANDER/0031110004 014 0011005', { referencia: '0031110004' }),
      r('stdr', '2026-11-23', { entra: 1000000 }, 'ABONO TRANSFERENCIA SPEI', { rastreo: 'BNET01002611230031110004', contraparte: '012496009999341767' }),
    ];
    const pares = (rs: RenglonBanco[]) => detectarTraspasos(rs, CUENTAS, []).traspasos.map((t) => t.clave).sort();
    expect(pares(renglones)).toEqual(pares([...renglones].reverse()));
    expect(pares(renglones)).toEqual([`${renglones[0].id}|${renglones[1].id}`, `${renglones[2].id}|${renglones[3].id}`]);
  });
});

/**
 * `[CB.99]` El historial: antes de la descarga, el libro de Tesorería. Cuentas con su banco y su nombre de ContPAQi,
 * y el libro de junio de 2026 (las formas son las medidas; los números, de mentira).
 */
describe('detector de traspasos — el libro de Tesorería (CB.99)', () => {
  const libro = (id: string, etiqueta: string, clave: string, banco: string, nombre: string, meses = ['2026-06']): CuentaPropia => ({
    id, etiqueta, banco, nombre_contpaqi: nombre, clave_kepler: clave, identidad: identidadDeCuenta(id, nombre, null),
    descarga_desde: null, descarga_hasta: null, meses_libro: meses,
  });
  const C3041 = libro('c3041', '3041', '3041', 'BANORTE', 'BANORTE 9999933041');
  const C7744 = libro('c7744', '7744', '7744', 'BANORTE', 'BANORTE SA CTA 0999917744');
  const C4166 = libro('c4166', '4166', '4166', 'BBAJIO', 'BANCO BAJIO 0999941660201');
  const C6586 = libro('c6586', '6586', '6586', 'BBVA', 'BBVA BANCOMER 0999996586');
  const C4176 = libro('c4176', '4176', '4176', 'BBVA', 'BBVA BANCOMER 0999934176');
  const C5712 = libro('c5712', '5712', '5712', 'BBVA', 'BBVA BANCOMER CTA 0999915712');
  const C2169 = libro('c2169', '2169', '2169', 'SANTANDER', 'SANTANDER 77700002169', ['2026-04', '2026-06']);
  const LIBRO = [C3041, C7744, C4166, C6586, C4176, C5712, C2169];
  const l = (cuenta_id: string, fecha: string, mov: { sale?: number; entra?: number }, concepto: string, marcado = true) =>
    r(cuenta_id, fecha, mov, concepto, { fuente: 'libro', marcado_traspaso: marcado });

  it('CONTROL: dos piernas del libro que se nombran por su etiqueta: falta_en_kepler, de fuente libro', () => {
    const d = detectarTraspasos([
      l('c5712', '2026-06-17', { sale: 140000 }, 'TRASPASO A BTE 7744'),
      l('c7744', '2026-06-17', { entra: 140000 }, 'TRASPASO DE BBVA 5712'),
    ], LIBRO, []);
    expect(d.traspasos.map((t) => [t.origen.etiqueta, t.destino.etiqueta, t.estado, t.fuente])).toEqual([['5712', '7744', 'falta_en_kepler', 'libro']]);
    expect(d.traspasos[0].evidencias).toEqual(['salida_nombra_cuenta', 'entrada_nombra_cuenta', 'marcado_por_tesoreria']);
  });

  it('⭐ la etiqueta manda: «ENTRE CTAS 4166 POLIZA 0022» no se empareja con la 7744 (el 23-jun, Kepler: 3041 → 4166)', () => {
    const d = detectarTraspasos([
      l('c3041', '2026-06-23', { sale: 100000 }, 'TRASPASO ENTRE CTAS 4166 POLIZA 0022'),
      l('c7744', '2026-06-23', { entra: 100000 }, 'TRASPASO ENTRE CTAS 3041'),
      l('c4166', '2026-06-23', { entra: 100000 }, 'TRASPASO DE BTE'),
    ], LIBRO, [k('0000022', '2026-06-23', '3041', '4166', 100000)]);
    expect(d.traspasos.map((t) => `${t.origen.etiqueta}->${t.destino.etiqueta} ${t.estado}`)).toEqual(['3041->4166 en_kepler']);
  });

  it('sólo el banco nombrado, o sólo la marca de Tesorería: por_confirmar, nunca se escribe solo', () => {
    const d = detectarTraspasos([
      l('c2169', '2026-06-09', { sale: 230000 }, 'TRASPASO A BBVA'),
      l('c5712', '2026-06-09', { entra: 230000 }, 'TRASPASO DE SNTDR'),
      l('c6586', '2026-06-10', { sale: 77000 }, 'TRASPASO ENTRE CTAS'),
      l('c4176', '2026-06-10', { entra: 77000 }, 'TRASPASO ENTRE CTAS'),
    ], LIBRO, []);
    expect(d.traspasos.map((t) => [t.importe, t.estado, t.evidencias.join('+')])).toEqual([
      [230000, 'por_confirmar', 'salida_nombra_banco+entrada_nombra_banco+marcado_por_tesoreria'],
      [77000, 'por_confirmar', 'marcado_por_tesoreria'],
    ]);
    expect(d.resumen.falta_en_kepler).toBe(0);
  });

  it('⛔ el banco nombrado acota: una entrada de otro banco no es candidata', () => {
    const d = detectarTraspasos([
      l('c3041', '2026-06-04', { sale: 45000 }, 'TRASPASO A BB'),
      l('c5712', '2026-06-04', { entra: 45000 }, 'TRASPASO ENTRE CTAS'),
    ], LIBRO, []);
    expect(d.traspasos).toEqual([]);
  });

  it('⛔ Kepler con otra cuenta: el banco dice 6586 → 4176 y Kepler 6586 → 5712; no se escribe, se corrige en Kepler', () => {
    const d = detectarTraspasos([
      l('c6586', '2026-06-28', { sale: 60000 }, 'TRASPASO ENTRE CTAS 4176'),
      l('c4176', '2026-06-28', { entra: 60000 }, 'TRASPASO ENTRE CTAS 6586'),
    ], LIBRO, [k('0001216', '2026-06-28', '6586', '5712', 60000)]);
    expect(d.traspasos.map((t) => [t.estado, t.kepler_distinto?.folio, t.kepler_distinto?.destino])).toEqual([['kepler_con_otra_cuenta', '0001216', '5712']]);
    expect(d.solo_en_kepler).toEqual([]);
    expect(d.resumen).toMatchObject({ falta_en_kepler: 0, kepler_con_otra_cuenta: 1 });
  });

  it('un N-A-26 de OTRO importe o con las DOS cuentas distintas no es conflicto', () => {
    const d = detectarTraspasos([
      l('c6586', '2026-06-28', { sale: 60000 }, 'TRASPASO ENTRE CTAS 4176'),
      l('c4176', '2026-06-28', { entra: 60000 }, 'TRASPASO ENTRE CTAS 6586'),
    ], LIBRO, [k('0001217', '2026-06-28', '6586', '5712', 61000), k('0001218', '2026-06-28', '3041', '7744', 60000)]);
    expect(d.traspasos.map((t) => t.estado)).toEqual(['falta_en_kepler']);
  });

  it('la cobertura es por mes: la 2169 sin libro de mayo explica la salida que la nombra; con abril, no', () => {
    const mayo = detectarTraspasos([l('c7744', '2026-05-12', { sale: 350000 }, 'TRASPASO A SNTDR 2169')], LIBRO, []);
    expect(mayo.sueltas.map((s) => s.motivo)).toEqual(['otra_cuenta_sin_descarga']);
    const abril = detectarTraspasos([l('c7744', '2026-04-12', { sale: 350000 }, 'TRASPASO A SNTDR 2169')], LIBRO, []);
    expect(abril.sueltas.map((s) => s.motivo)).toEqual(['salida_sin_entrada']);
  });

  it('el libro de una cuenta y la descarga de la otra: fuente mixta', () => {
    const conDescarga: CuentaPropia = {
      ...C2169, descarga_desde: '2026-06-01', descarga_hasta: '2026-06-30',
      identidad: identidadDeCuenta('c2169', 'SANTANDER 77700002169', '014496777000021695'),
    };
    const d = detectarTraspasos([
      l('c7744', '2026-06-12', { sale: 90000 }, 'TRASPASO A SNTDR 2169'),
      r('c2169', '2026-06-12', { entra: 90000 }, 'ABONO TRANSFERENCIA SPEI', { contraparte: '072496000999917744' }),
    ], [C3041, C7744, C4166, C6586, C4176, C5712, conDescarga], []);
    expect(d.traspasos.map((t) => [t.fuente, t.estado])).toEqual([['mixta', 'falta_en_kepler']]);
  });
});
