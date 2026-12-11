import {
  cuentaBeneficiariaDeSalida, cuentasDelDestino, decidirPagosPorElBanco, salidaAOtraCuenta, segunLaDescarga, VENTANA_BANCO_DIAS,
  type CoberturaDeLaDescarga, type PagoPendiente, type ReclamanteDeLaDescarga, type SalidaBanco,
} from './pago-por-el-banco';
import { sqlSalidaAOtraCuenta } from './pago-por-el-banco.sql';

/**
 * `[PGP.121]` El banco dispara el pago. Formas tomadas de prod (2026-11-13): un pago planeado el 3-nov de
 * $452,754.08 que salió ese día de una sola cuenta («FERRERO DE MEXICO»), y los casos que no se adivinan.
 */
const HOY = '2026-11-13';
const p = (o: Partial<PagoPendiente> = {}): PagoPendiente => ({ id: 'p1', dia: '2026-11-03', importe: 452754.08, metodo: null, ...o });
const s = (o: Partial<SalidaBanco> = {}): SalidaBanco => ({ id: 'm1', cuenta_id: 'bbva', fecha: '2026-11-03', importe: 452754.08, ...o });

describe('[PGP.121] el banco dispara el pago', () => {
  it('una salida, una cuenta: probado, con la cuenta del movimiento (nadie la capturó)', () => {
    const d = decidirPagosPorElBanco([p()], [s(), s({ id: 'otra', importe: 100 })], HOY).get('p1');
    expect(d).toEqual({ estado: 'probado', movimiento_id: 'm1', cuenta_id: 'bbva', fecha: '2026-11-03', importe: 452754.08 });
  });

  it('tolera $1 y la ventana de días; fuera de eso no hay salida', () => {
    expect(decidirPagosPorElBanco([p()], [s({ importe: 452755.0 })], HOY).get('p1')?.estado).toBe('probado');
    expect(decidirPagosPorElBanco([p()], [s({ importe: 452755.2 })], HOY).get('p1')?.estado).toBe('sin_salida');
    expect(decidirPagosPorElBanco([p()], [s({ fecha: '2026-11-06' })], HOY).get('p1')?.estado).toBe('probado');
    expect(VENTANA_BANCO_DIAS).toBe(3);
    expect(decidirPagosPorElBanco([p()], [s({ fecha: '2026-11-07' })], HOY).get('p1')?.estado).toBe('sin_salida');
  });

  it('el mismo importe de dos cuentas: no se adivina', () => {
    expect(decidirPagosPorElBanco([p()], [s(), s({ id: 'm2', cuenta_id: 'banorte' })], HOY).get('p1')?.estado).toBe('varias_cuentas');
  });

  it('dos salidas iguales en la misma cuenta, o una salida para dos pagos: disputada', () => {
    expect(decidirPagosPorElBanco([p()], [s(), s({ id: 'm2', fecha: '2026-11-04' })], HOY).get('p1')?.estado).toBe('disputada');
    const dos = decidirPagosPorElBanco([p(), p({ id: 'p2', dia: '2026-11-04' })], [s()], HOY);
    expect(dos.get('p1')?.estado).toBe('disputada');
    expect(dos.get('p2')?.estado).toBe('disputada');
  });

  it('una salida que ya es prueba de otro pago no cuenta', () => {
    expect(decidirPagosPorElBanco([p()], [s()], HOY, new Set(['m1'])).get('p1')?.estado).toBe('sin_salida');
  });

  it('cheque y efectivo no los dispara el banco', () => {
    expect(decidirPagosPorElBanco([p({ metodo: 'cheque' })], [s()], HOY).get('p1')?.estado).toBe('excluido');
    expect(decidirPagosPorElBanco([p({ metodo: 'efectivo' })], [s()], HOY).get('p1')?.estado).toBe('excluido');
    expect(decidirPagosPorElBanco([p({ metodo: 'transferencia' })], [s()], HOY).get('p1')?.estado).toBe('probado');
  });

  it('un cheque excluido no le quita la salida a la transferencia del mismo importe', () => {
    const d = decidirPagosPorElBanco([p(), p({ id: 'ch', metodo: 'cheque' })], [s()], HOY);
    expect(d.get('p1')?.estado).toBe('probado');
  });

  it('un pago de un día que no ha llegado no se decide', () => {
    expect(decidirPagosPorElBanco([p({ dia: '2026-11-20' })], [s({ fecha: '2026-11-13' })], HOY).has('p1')).toBe(false);
  });
});

/**
 * `[PGP.146]` Lo que dice la DESCARGA del banco de un pago atrasado. Sólo lee; la regla es la de arriba con los
 * pagados también reclamando su salida, y «sin salida» diciendo qué cuentas no llegan a esos días.
 */
describe('[PGP.146] según la descarga del banco', () => {
  const r = (o: Partial<ReclamanteDeLaDescarga> = {}): ReclamanteDeLaDescarga => ({ ...p(), status: 'pending', cuenta_planeada: null, ...o });
  const cob: CoberturaDeLaDescarga[] = [
    { cuenta_id: 'bbva', cuenta: 'BBVA 6721', hasta: '2026-11-12' },
    { cuenta_id: 'stdr', cuenta: 'STDR 1621', hasta: '2026-11-04' },
    { cuenta_id: 'nueva', cuenta: 'STDR 5565', hasta: null },
  ];

  it('salió: fecha, cuenta con su nombre e importe — sin que nadie la haya preparado', () => {
    expect(segunLaDescarga([r()], [s()], cob, HOY).get('p1'))
      .toEqual({ estado: 'salio', fecha: '2026-11-03', cuenta_id: 'bbva', cuenta: 'BBVA 6721', importe: 452754.08 });
  });

  it('NEGATIVA: un pago YA pagado por el mismo importe sigue siendo dueño de su salida → no se le da al pendiente', () => {
    const pagado = r({ id: 'ya', status: 'executed', dia: '2026-11-02' });
    expect(segunLaDescarga([r(), pagado], [s()], cob, HOY).get('p1')?.estado).toBe('no_decide');
    // y el pagado no aparece en el resultado: sólo se habla de los pendientes
    expect(segunLaDescarga([r(), pagado], [s()], cob, HOY).has('ya')).toBe(false);
  });

  it('sin salida: nombra las cuentas cuya descarga no llega al día + 3 (o nunca se subió)', () => {
    expect(segunLaDescarga([r()], [], cob, HOY).get('p1')).toEqual({
      estado: 'sin_salida', revisadas: 1,
      sin_cubrir: [{ cuenta: 'STDR 1621', hasta: '2026-11-04' }, { cuenta: 'STDR 5565', hasta: null }],
    });
  });

  it('[PGP.202] una cuenta DORMIDA no se nombra como «sin cubrir» del pago sin cuenta; preparado EN ella, sí', () => {
    const dormida = cob.map((c) => (c.cuenta_id === 'nueva' ? { ...c, dormida: true } : c));
    expect(segunLaDescarga([r()], [], dormida, HOY).get('p1')).toEqual({
      estado: 'sin_salida', revisadas: 1, sin_cubrir: [{ cuenta: 'STDR 1621', hasta: '2026-11-04' }],
    });
    expect(segunLaDescarga([r({ cuenta_planeada: 'nueva' })], [], dormida, HOY).get('p1'))
      .toEqual({ estado: 'sin_salida', revisadas: 0, sin_cubrir: [{ cuenta: 'STDR 5565', hasta: null }] });
  });

  it('sin salida con la cuenta preparada: sólo se mira esa', () => {
    expect(segunLaDescarga([r({ cuenta_planeada: 'bbva' })], [], cob, HOY).get('p1'))
      .toEqual({ estado: 'sin_salida', revisadas: 1, sin_cubrir: [] });
  });

  it('el día de hoy sólo necesita cobertura hasta hoy, no hasta hoy + 3', () => {
    const c: CoberturaDeLaDescarga[] = [{ cuenta_id: 'bbva', cuenta: 'BBVA 6721', hasta: HOY }];
    expect(segunLaDescarga([r({ dia: HOY })], [], c, HOY).get('p1')).toEqual({ estado: 'sin_salida', revisadas: 1, sin_cubrir: [] });
  });

  it('un día por venir no se dice; un cheque no lo decide el banco', () => {
    expect(segunLaDescarga([r({ dia: '2026-11-20' })], [s({ fecha: '2026-11-20' })], cob, HOY).size).toBe(0);
    expect(segunLaDescarga([r({ metodo: 'cheque' })], [s()], cob, HOY).get('p1')?.estado).toBe('no_decide');
  });
});

/**
 * `[PGP.256]` Una salida que el banco mandó a OTRA cuenta no es de este pago. Formas de prod (2026-12-08): el pago de
 * GRUBERSA (CS006) a su cuenta de 10 dígitos y el SPEI de BB 3660 del mismo día y el mismo importe a CC010 (Banorte).
 */
describe('[PGP.256] una salida a otra cuenta no es de este pago', () => {
  const HOY_DIC = '2026-12-08';
  const SPEI_CC010 = 'SPEI Enviado: | Institucion Receptora: BANORTE | Beneficiario: COMERCIALIZADORA DULCERA DE AB (Dato no verificado por esta institucion) | Cuenta Beneficiario: 072180012345678901 RFC Beneficiario: ND | Referencia: 10001 | Hora: 17:25:44 | Clave de Rastreo: BB0000000000001 Concepto del Pago: 553 54 55 56 57 58 por (129,346.57) mxn | Recibo # 0000000000001';
  const grubersa = (o: Partial<PagoPendiente> = {}): PagoPendiente =>
    ({ id: 'cs006', dia: '2026-12-07', importe: 129346.57, metodo: 'transferencia', destino: '0198765432', ...o });
  const spei = (o: Partial<SalidaBanco> = {}): SalidaBanco =>
    ({ id: 'bb3660', cuenta_id: 'bb3660', fecha: '2026-12-07', importe: 129346.57, concepto: SPEI_CC010, ...o });
  const cob: CoberturaDeLaDescarga[] = [{ cuenta_id: 'bb3660', cuenta: 'BB 3660', hasta: '2026-12-07' }];

  it('lee la cuenta beneficiaria que escribe BanBajío; las demás no la traen', () => {
    expect(cuentaBeneficiariaDeSalida(SPEI_CC010)).toBe('072180012345678901');
    expect(cuentaBeneficiariaDeSalida('SPEI ENVIADO BAJIO/0011223344 030 0000002TRASPASO A BB')).toBeNull();
    expect(cuentaBeneficiariaDeSalida(null)).toBeNull();
  });

  it('el caso GRUBERSA: el mismo importe y el mismo día, a otra cuenta → no salió', () => {
    expect(decidirPagosPorElBanco([grubersa()], [spei()], HOY_DIC).get('cs006')?.estado).toBe('sin_salida');
    expect(segunLaDescarga([{ ...grubersa(), status: 'pending', cuenta_planeada: null }], [spei()], cob, HOY_DIC).get('cs006')?.estado).toBe('sin_salida');
    // movido a hoy, dentro de la ventana, tampoco se la queda (era lo que impedía liberarlo)
    expect(decidirPagosPorElBanco([grubersa({ dia: HOY_DIC })], [spei()], HOY_DIC).get('cs006')?.estado).toBe('sin_salida');
  });

  it('CONTROL: sin destino en el pago, o sin cuenta en el concepto, la regla de importe y fecha sigue igual', () => {
    expect(decidirPagosPorElBanco([grubersa({ destino: null })], [spei()], HOY_DIC).get('cs006')?.estado).toBe('probado');
    expect(decidirPagosPorElBanco([grubersa({ destino: 'BANORTE sin número' })], [spei()], HOY_DIC).get('cs006')?.estado).toBe('probado');
    expect(decidirPagosPorElBanco([grubersa()], [spei({ concepto: 'SPEI ENVIADO BANORTE/0198765432 072 0000001PAGO' })], HOY_DIC).get('cs006')?.estado).toBe('probado');
  });

  it('CONTROL: a la MISMA cuenta casa — la CLABE, el número de cuenta dentro de la CLABE o la ficha del catálogo', () => {
    for (const destino of ['072180012345678901', '0123456789', 'BANORTE · CLABE 072180012345678901 · Cta 0123456789 (pagos)']) {
      expect(decidirPagosPorElBanco([grubersa({ destino })], [spei()], HOY_DIC).get('cs006')?.estado).toBe('probado');
      expect(salidaAOtraCuenta(destino, SPEI_CC010)).toBe(false);
    }
    expect(salidaAOtraCuenta('0198765432', SPEI_CC010)).toBe(true);
  });

  it('la salida ajena no le quita su salida al pago que SÍ es de esa cuenta', () => {
    const cc010 = grubersa({ id: 'cc010', destino: '072180012345678901' });
    const d = decidirPagosPorElBanco([grubersa(), cc010], [spei()], HOY_DIC);
    expect(d.get('cc010')?.estado).toBe('probado');
    expect(d.get('cs006')?.estado).toBe('sin_salida');
  });

  // Revisión independiente (2026-12-08): lo que NO es la cuenta no puede decidir «a otra cuenta», porque entonces la guarda
  // de [PGP.199] deja de frenar. La paridad con la gemela SQL se probó aparte en el Postgres de prod (90 casos, 0 diferencias).
  it('la referencia del catálogo y el alias no cuentan como cuenta; una CLABE con espacios sí', () => {
    expect(cuentasDelDestino('BANORTE · CLABE 072180012345678901 · Cta 0123456789 · Ref 5550001112 (pagos)')).not.toContain('5550001112');
    expect(cuentasDelDestino('BANAMEX · Cta 1234567 · Ref 5550001112')).toEqual([]);
    expect(cuentasDelDestino('BBVA 0198765432 Referencia: 5550001112')).not.toContain('5550001112');
    expect(cuentasDelDestino('BB (0198765432) 0123456789')).not.toContain('0198765432');
    expect(cuentasDelDestino('BANORTE · CLABE 0721 8001 2345 6789 01')).toContain('072180012345678901');
    expect(cuentasDelDestino('PREFERENTE 0198765432')).toContain('0198765432'); // «ref» dentro de una palabra no es la referencia
    // una cuenta corta + una referencia de 10: antes era «a otra cuenta»; ahora no hay con qué comparar → la regla de siempre
    expect(decidirPagosPorElBanco([grubersa({ destino: 'BANAMEX · Cta 1234567 · Ref 5550001112' })], [spei()], HOY_DIC).get('cs006')?.estado).toBe('probado');
    expect(decidirPagosPorElBanco([grubersa({ destino: 'BANORTE · CLABE 0721 8001 2345 6789 01 · Ref 5550001112' })], [spei()], HOY_DIC).get('cs006')?.estado).toBe('probado');
  });

  it('juntar grupos de dígitos sólo agrega lecturas: la cuenta seguida de otro número se sigue reconociendo', () => {
    expect(salidaAOtraCuenta('BBVA 0123456789 2 pagos', SPEI_CC010)).toBe(false);
    expect(salidaAOtraCuenta('BBVA 0198765432 2 pagos', SPEI_CC010)).toBe(true);
    expect(salidaAOtraCuenta('0198 765432', SPEI_CC010)).toBe(true);
  });

  it('el espacio después de «Beneficiario:» es el mismo en TS y en SQL (un espacio duro no se lee en ninguna)', () => {
    expect(cuentaBeneficiariaDeSalida('Cuenta Beneficiario: 072180012345678901 RFC')).toBeNull();
    expect(cuentaBeneficiariaDeSalida('CUENTA BENEFICIARIO:072180012345678901 RFC')).toBe('072180012345678901');
  });

  it('la gemela SQL no trae «?»: la guarda corre con los «?» de knex como parámetros', () => {
    expect(sqlSalidaAOtraCuenta('s.concept', 'p.destino')).not.toContain('?');
  });
});
