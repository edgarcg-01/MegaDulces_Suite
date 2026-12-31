import {
  DIAS_PARA_HALLAR_LA_TRANSFERENCIA, LARGO_MAXIMO_DE_REFERENCIA, estadoDeLaLiga, normalizarReferencia, revisarEntrega,
  revisarLiga, revisarVencimiento, sumarDias, ventanaDeLaTransferencia,
} from './entrega-de-prestamo';

/** `[CAH.1.4b]` Entregar por transferencia y ligar al banco. Fechas y cifras sacadas a mano. */
const CTA = 'cta-bbva';
const OTRA = 'cta-santander';
const AUTORIZADO = new Date('2027-02-03T18:00:00Z'); // 3-feb, 12:00 en México
const VENCE = new Date('2027-02-10T18:00:00Z');
const ENTREGADO = new Date('2027-02-04T17:00:00Z'); // 4-feb, 11:00 en México

const porEntregar = (x: Partial<Parameters<typeof revisarEntrega>[0]> = {}) =>
  ({ folio: 'PCA-2027-0001', estado: 'autorizado', pedidoPor: 'tesoreria-1', autorizadoPor: 'finanzas', venceLaAutorizacion: VENCE, ...x });
const entregar = (p = porEntregar(), x: Partial<Parameters<typeof revisarEntrega>[1]> = {}) =>
  revisarEntrega(p, { quien: 'tesoreria-2', ahora: ENTREGADO, cuentaId: CTA, cuentasDeLaEmpresa: [CTA, OTRA], referencia: ' spei  0123456 ', ...x });

describe('normalizarReferencia', () => {
  it('quita espacios de los lados, deja uno entre palabras y pasa a mayúsculas', () => {
    expect(normalizarReferencia('  spei   0123 abc\t')).toBe('SPEI 0123 ABC');
  });
  it('nada es una cadena vacía, no «UNDEFINED»', () => {
    expect(normalizarReferencia(undefined)).toBe('');
    expect(normalizarReferencia(null)).toBe('');
  });
});

describe('revisarEntrega', () => {
  it('entrega una tercera persona, dentro de la vigencia, y guarda la referencia normalizada', () => {
    expect(entregar()).toEqual({ ok: true, referencia: 'SPEI 0123456' });
  });
  it('un préstamo que no está autorizado no se entrega', () => {
    for (const estado of ['por_autorizar', 'entregado', 'cancelado', 'vencido']) {
      const r = entregar(porEntregar({ estado }));
      expect(r.ok ? null : r.motivo).toBe('no_autorizado');
    }
  });
  it('se entrega hasta el último instante de la vigencia, y un milisegundo después no', () => {
    expect(entregar(porEntregar(), { ahora: VENCE }).ok).toBe(true);
    const r = entregar(porEntregar(), { ahora: new Date(VENCE.getTime() + 1) });
    expect(r.ok ? null : r.motivo).toBe('autorizacion_vencida');
  });
  it('sin fecha de vencimiento no se entrega: no se da por vigente lo que no se sabe', () => {
    const r = entregar(porEntregar({ venceLaAutorizacion: null }));
    expect(r.ok ? null : r.motivo).toBe('autorizacion_vencida');
  });
  it('quien pidió no entrega', () => {
    const r = entregar(porEntregar(), { quien: 'tesoreria-1' });
    expect(r.ok ? null : r.motivo).toBe('entrega_quien_pidio');
  });
  it('quien autorizó no entrega', () => {
    const r = entregar(porEntregar(), { quien: 'finanzas' });
    expect(r.ok ? null : r.motivo).toBe('entrega_quien_autorizo');
  });
  it('la cuenta tiene que ser de la empresa', () => {
    for (const cuentaId of [null, '', 'cta-de-otro']) {
      const r = entregar(porEntregar(), { cuentaId });
      expect(r.ok ? null : r.motivo).toBe('cuenta_no_es_de_la_empresa');
    }
  });
  it('sin referencia, o con una de menos de cuatro caracteres, no se marca', () => {
    for (const referencia of ['', '   ', 'abc', undefined]) {
      const r = entregar(porEntregar(), { referencia });
      expect(r.ok ? null : r.motivo).toBe('sin_referencia');
    }
    expect(entregar(porEntregar(), { referencia: 'abcd' }).ok).toBe(true);
  });
  it('una referencia más larga que la del banco se rechaza: es otro texto pegado', () => {
    expect(entregar(porEntregar(), { referencia: 'X'.repeat(LARGO_MAXIMO_DE_REFERENCIA) }).ok).toBe(true);
    const r = entregar(porEntregar(), { referencia: 'X'.repeat(LARGO_MAXIMO_DE_REFERENCIA + 1) });
    expect(r.ok ? null : r.motivo).toBe('referencia_larga');
  });
  it('revisa primero el estado y después quién: a quien pidió un préstamo cancelado no se le dice «otra persona»', () => {
    const r = entregar(porEntregar({ estado: 'cancelado' }), { quien: 'tesoreria-1' });
    expect(r.ok ? null : r.motivo).toBe('no_autorizado');
  });
});

describe('la ventana de la transferencia', () => {
  it('va del día que se autorizó a cinco días después del que se marcó, en días de México', () => {
    expect(DIAS_PARA_HALLAR_LA_TRANSFERENCIA).toBe(5);
    expect(ventanaDeLaTransferencia({ autorizadoEl: AUTORIZADO, entregadoEl: ENTREGADO })).toEqual({ desde: '2027-02-03', hasta: '2027-02-09' });
  });
  it('un instante de las 11 de la noche en México ya es el día siguiente en UTC: cuenta el de México', () => {
    const noche = new Date('2027-02-04T05:30:00Z'); // 3-feb, 23:30 en México
    expect(ventanaDeLaTransferencia({ autorizadoEl: noche, entregadoEl: noche }).desde).toBe('2027-02-03');
  });
  it('sumarDias cruza el fin de mes', () => {
    expect(sumarDias('2027-02-26', 5)).toBe('2027-03-03');
  });
});

const entregado = (x: Partial<Parameters<typeof revisarLiga>[0]> = {}) => ({
  folio: 'PCA-2027-0001', estado: 'entregado', medio: 'transferencia', cuentaId: CTA, importeMinor: 500_000n,
  autorizadoEl: AUTORIZADO, entregadoEl: ENTREGADO, movimientoLigado: null, ...x,
});
const mov = (x: Partial<Parameters<typeof revisarLiga>[1]> = {}) =>
  ({ id: 'm1', cuentaId: CTA, fecha: '2027-02-04', salidaMinor: 500_000n, entradaMinor: 0n, ligadoA: null, ...x });
const motivoDeLiga = (p = entregado(), m = mov()) => { const r = revisarLiga(p, m); return r.ok ? null : r.motivo; };

describe('revisarLiga', () => {
  it('liga la salida de la misma cuenta, por el mismo importe y dentro de las fechas', () => {
    expect(revisarLiga(entregado(), mov())).toEqual({ ok: true });
  });
  it('acepta las dos orillas de la ventana y rechaza un día antes y uno después', () => {
    expect(motivoDeLiga(entregado(), mov({ fecha: '2027-02-03' }))).toBeNull();
    expect(motivoDeLiga(entregado(), mov({ fecha: '2027-02-09' }))).toBeNull();
    expect(motivoDeLiga(entregado(), mov({ fecha: '2027-02-02' }))).toBe('fuera_de_fechas');
    expect(motivoDeLiga(entregado(), mov({ fecha: '2027-02-10' }))).toBe('fuera_de_fechas');
  });
  it('un préstamo sin entregar, o entregado en efectivo, no se liga', () => {
    expect(motivoDeLiga(entregado({ estado: 'autorizado' }))).toBe('no_entregado');
    expect(motivoDeLiga(entregado({ entregadoEl: null }))).toBe('no_entregado');
    expect(motivoDeLiga(entregado({ medio: 'efectivo' }))).toBe('no_es_transferencia');
  });
  it('lo ya ligado no se vuelve a ligar', () => {
    expect(motivoDeLiga(entregado({ movimientoLigado: 'm0' }))).toBe('ya_ligado');
  });
  it('un movimiento que ya es la entrega de otro préstamo no se usa dos veces', () => {
    expect(motivoDeLiga(entregado(), mov({ ligadoA: 'PCA-2027-0002' }))).toBe('movimiento_usado');
  });
  it('⛔ el importe igual no basta: otra cuenta no es', () => {
    expect(motivoDeLiga(entregado(), mov({ cuentaId: OTRA }))).toBe('otra_cuenta');
  });
  it('una entrada de dinero no es la transferencia, aunque sea por el mismo importe', () => {
    expect(motivoDeLiga(entregado(), mov({ salidaMinor: 0n, entradaMinor: 500_000n }))).toBe('no_es_salida');
  });
  it('un centavo de diferencia no es el préstamo', () => {
    expect(motivoDeLiga(entregado(), mov({ salidaMinor: 500_001n }))).toBe('importe_distinto');
    expect(motivoDeLiga(entregado(), mov({ salidaMinor: 499_999n }))).toBe('importe_distinto');
  });
});

describe('estadoDeLaLiga', () => {
  const base = { ligado: false, autorizadoEl: AUTORIZADO, entregadoEl: ENTREGADO, estadoDeCuentaHasta: '2027-02-05', candidatos: 0 };
  it('ligada gana a todo', () => {
    expect(estadoDeLaLiga({ ...base, ligado: true, estadoDeCuentaHasta: null })).toBe('ligada');
  });
  it('con movimientos para escoger, falta que alguien escoja', () => {
    expect(estadoDeLaLiga({ ...base, candidatos: 2 })).toBe('por_ligar');
  });
  it('si la descarga no llega al último día de la ventana, se espera', () => {
    expect(estadoDeLaLiga({ ...base, estadoDeCuentaHasta: '2027-02-08' })).toBe('esperando_estado_de_cuenta');
    expect(estadoDeLaLiga({ ...base, estadoDeCuentaHasta: null })).toBe('esperando_estado_de_cuenta');
  });
  it('⛔ si la descarga ya cubre la ventana y no hay ninguno, es una alarma', () => {
    expect(estadoDeLaLiga({ ...base, estadoDeCuentaHasta: '2027-02-09' })).toBe('no_aparece');
  });
});

describe('revisarVencimiento', () => {
  const p = { folio: 'PCA-2027-0001', estado: 'autorizado', venceLaAutorizacion: VENCE };
  it('se marca vencido sólo después del último instante', () => {
    expect(revisarVencimiento(p, new Date(VENCE.getTime() + 1))).toEqual({ ok: true });
    const r = revisarVencimiento(p, VENCE);
    expect(r.ok ? null : r.motivo).toBe('no_ha_vencido');
  });
  it('lo que no está autorizado no vence', () => {
    const r = revisarVencimiento({ ...p, estado: 'entregado' }, new Date('2030-01-01T00:00:00Z'));
    expect(r.ok ? null : r.motivo).toBe('no_autorizado');
  });
});
