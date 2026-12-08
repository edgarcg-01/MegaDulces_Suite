import { describe, expect, it } from 'vitest';
import type { CargoComision, DiaComision, PropuestaComisiones } from '../../bank.service';
import {
  bandaDelMonton, cargosSinMovimiento, cerradosDeComisiones, filtrosDeComisiones, montonInicial, movimientosDelDia,
  origenDelEnlace, palabraDelDia, rotuloDelDia, testigoDelMotor, todasLasComisiones,
  polizaDelGasto, repartoDeComisiones, segmentosDeComisiones, textoDelEnlace,
  tasaDelDia, textoDeAjuste, textoDelReparto, textoDeTerminal, trabajoDeComisiones, vacioDelMonton, vistaDeComisiones,
  bancoConCuenta, cargosEnDosMeses, cuentaDelCuadre, diaDelCuadre, filtrarComisiones, hayFiltroDeComisiones,
  opcionesDeComisiones, periodoDelCuadre, vacioFiltradoDeComisiones, FILTRO_COMISIONES_VACIO,
} from './bancos-comisiones';

/**
 * `[CB.62]` La vista «Comisiones»: cada sección cuenta lo mismo que el resumen de la API (si la lista y la cifra de
 * arriba no casan, la pantalla miente), lo más reciente primero, y lo que ya está completo en Kepler no sale.
 */
const c = (id: string, tipo: 'comision' | 'iva', importe: number, o: Partial<CargoComision> = {}): CargoComision =>
  ({ id, cuenta: '4885', concepto: `${tipo === 'iva' ? 'IVA TASA' : 'APLI TASA'} DE DES CREDITO/175096865`, fecha: '2026-11-03', importe, tipo, kepler_pago: null, kepler_sucursal: null, kepler_ajuste_centavos: null, kepler_gasto: null, terminal: '5096865', clase: 'CREDITO', conciliado_con: null, conciliado_con_su_pago: null,
    // `[CB.62.18]` Por omisión el cargo SÍ está en el libro: medido en prod, 1,170 de 1,170. El caso raro se pide.
    movimiento_id: `m-${id}`, ...o });
const dia = (sucursal: string, dia_venta: string, estado: DiaComision['estado'], cargos: CargoComision[], o: Partial<DiaComision> = {}): DiaComision =>
  ({ sucursal, dia_venta, acreedor: 'GB004', banco: 'BBVA', estado, motivos: [], total: cargos.reduce((s, x) => s + x.importe, 0), iva: 0, venta: null, cargos, plan: null, ...o });

const PROPUESTA: PropuestaComisiones = {
  medido: true, motivo: null, desde: '2026-10-27', hasta: '2026-11-10', descarga: { hasta: '2026-11-10', subida_en: '2026-11-10T15:43:45Z' },
  dias: [
    dia('06', '2026-10-30', 'lista', [c('c22', 'comision', 59.25), c('c23', 'iva', 9.48)]),
    dia('05', '2026-10-31', 'lista', [c('c1', 'comision', 93.58), c('c2', 'iva', 14.97)], {
      plan: { total: 108.55, iva: 14.97, gasto: { kdm6: [{ c7: 1, c11: 93.58 }], poliza: { tipo: 'D', fecha: '2026-10-31', renglones: [{ c3: '201', c4: 'A', c5: 108.55 }, { c3: '122-001', c4: 'C', c5: 14.97 }, { c3: '611-003', c4: 'C', c5: 93.58 }] } }, pagos: [{ cargo: 'c1', poliza: { fecha: '2026-11-03' } }, { cargo: 'c2', poliza: { fecha: '2026-11-03' } }] },
    }),
    // Morelia Abastos: Finanzas capturó el gasto, sin pagos.
    dia('08', '2026-10-31', 'parcial', [c('c3', 'comision', 3946.68, { kepler_gasto: 'gasto 0000321' }), c('c4', 'iva', 631.47)], { motivos: ['Finanzas ya capturó 1 de 1 comisiones en Kepler (gasto 0000321)'] }),
    // Pagos sueltos de Finanzas sin su gasto: por revisar, sólo lo no pagado.
    dia('01', '2026-11-02', 'parcial', [c('c5', 'comision', 67.52, { kepler_pago: '0000140' }), c('c6', 'iva', 10.8)], { motivos: ['1 de 2 pagos capturados: no se escribe encima'] }),
    // Yurécuaro: Finanzas tiene de ese día otro importe (candado 3).
    dia('04', '2026-11-04', 'parcial', [c('c7', 'comision', 15.37), c('c8', 'iva', 2.46)], { motivos: ['Finanzas ya tiene de ese día gasto 0000084 ($17.32) con otros importes: se revisa, no se escribe encima'] }),
    dia('07', '2026-11-03', 'ya_en_kepler', [c('c9', 'comision', 471.78, { kepler_pago: '0000300' }), c('c10', 'iva', 75.48, { kepler_pago: '0000301' })]),
  ],
  por_revisar: [
    { deposito: { id: 'd1', cuenta: '4176', banco: 'BBVA', fecha: '2026-11-09', importe: 1000 }, cargos: [c('c11', 'comision', 20, { cuenta: '4176' }), c('c12', 'iva', 3.2, { cuenta: '4176' })], motivo: 'la sucursal aún no captura este depósito', espera: true },
    { deposito: { id: 'd2', cuenta: '4176', banco: 'BBVA', fecha: '2026-11-05', importe: 500 }, cargos: [c('c13', 'comision', 10, { cuenta: '4176' }), c('c14', 'iva', 1.6, { cuenta: '4176' })], motivo: 'la sucursal aún no captura este depósito', espera: true },
    { deposito: { id: 'd3', cuenta: '7744', banco: 'BANORTE', fecha: '2026-11-06', importe: 900 }, cargos: [c('c15', 'comision', 30, { cuenta: '7744' }), c('c16', 'iva', 4.8, { cuenta: '7744' })], motivo: 'la sucursal aún no captura este depósito', espera: true },
    { deposito: { id: 'd4', cuenta: '4885', banco: 'BBVA', fecha: '2026-11-03', importe: 800 }, cargos: [c('c17', 'comision', 12.05), c('c18', 'iva', 1.93)], motivo: 'el depósito no está en Kepler (U-A-5) después de 7 días', espera: false },
    // Finanzas ya pagó todos sus cargos aunque la sucursal no capturó el depósito: no es trabajo de nadie.
    { deposito: { id: 'd5', cuenta: '4885', banco: 'BBVA', fecha: '2026-11-03', importe: 700 }, cargos: [c('c19', 'comision', 9.35, { kepler_pago: '0000221' }), c('c20', 'iva', 1.5, { kepler_pago: '0000222' })], motivo: 'el depósito no está en Kepler (U-A-5) después de 7 días', espera: false },
  ],
  huerfanos: [c('c21', 'comision', 7)],
  resumen: { cargos: 23, listos: 4, ya_en_kepler: 5, gasto_capturado_sin_pago: 2, esperando_sucursal: 6, por_revisar: 6, monto_listo: 177.28 },
  // `[CB.62.41]` El latido del motor, con los números de prod del 2026-12-07 10:01: corrió, terminó bien
  // y escribió CERO — que es el caso que más confunde, porque un `ok` en cero no dice cuál de los dos pasó.
  motor: {
    escribir: { medido: true, ultima: '2026-12-07T16:01:42.339Z', ok: true, escritos: 0, nota: '0/13 escritos · apagado: ⛔ Este día agotó sus intentos y está DECLARADO (9)', error: null },
    terminar: { medido: true, ultima: '2026-12-07T16:01:43.611Z', ok: true, escritos: 0, nota: '0/34 terminados · rechazado: El gasto ya no tiene saldo', error: null },
  },
};

const cargosDe = (xs: { cargos: number | CargoComision[] }[]): number => xs.reduce((s, x) => s + (typeof x.cargos === 'number' ? x.cargos : x.cargos.length), 0);

describe('[CB.62] vistaDeComisiones', () => {
  const v = vistaDeComisiones(PROPUESTA);

  it('cada sección cuenta los mismos cargos que el resumen de la API, y entre todas suman el total', () => {
    const r = PROPUESTA.resumen;
    expect(cargosDe(v.listos)).toBe(r.listos);
    expect(v.medias.reduce((s, d) => s + d.cargos.filter((x) => !x.kepler_pago).length, 0)).toBe(r.gasto_capturado_sin_pago);
    expect(cargosDe(v.espera)).toBe(r.esperando_sucursal);
    expect(cargosDe(v.revisar)).toBe(r.por_revisar);
    expect(r.listos + r.ya_en_kepler + r.gasto_capturado_sin_pago + r.esperando_sucursal + r.por_revisar).toBe(r.cargos);
  });

  it('lo listo va primero lo más reciente', () => {
    expect(v.listos.map((d) => `${d.sucursal} ${d.dia_venta}`)).toEqual(['05 2026-10-31', '06 2026-10-30']);
  });

  it('«a medias» es el día con un gasto de Finanzas (Morelia Abastos, gasto 0000321)', () => {
    expect(v.medias.map((d) => d.sucursal)).toEqual(['08']);
  });

  it('lo que espera a la sucursal va por cuenta: el banco no dice de qué sucursal es', () => {
    expect(v.espera).toEqual([
      { cuenta: '4176', banco: 'BBVA', depositos: 2, cargos: 4, total: 34.8, desde: '2026-11-05' },
      { cuenta: '7744', banco: 'BANORTE', depositos: 1, cargos: 2, total: 34.8, desde: '2026-11-06' },
    ]);
  });

  it('por revisar dice por qué: el día con otros importes, los pagos sueltos, el depósito viejo y el huérfano', () => {
    // Lo más reciente primero: 4-nov, el depósito y el huérfano del 3-nov (mayor importe antes), el día del 2-nov.
    expect(v.revisar.map((f) => [f.sucursal ?? f.cuenta, f.cargos])).toEqual([['04', 2], ['4885', 2], ['4885', 1], ['01', 1]]);
    expect(v.revisar[0].motivo).toMatch(/gasto 0000084/);
    expect(v.revisar[0].dia?.sucursal).toBe('04');
  });

  it('⛔ lo que ya tiene todos sus pagos en Kepler no sale en ninguna lista (ni el día ni el depósito)', () => {
    const ids = [...v.listos, ...v.medias].flatMap((d) => d.cargos.map((x) => x.id));
    expect(ids).not.toContain('c9');
    expect(v.revisar.some((f) => f.clave === 'b|d5')).toBe(false);
  });
});

describe('[CB.62] cifras y póliza', () => {
  it('la póliza del gasto se lee por cuenta, cargo o abono e importe', () => {
    expect(polizaDelGasto(PROPUESTA.dias[1])).toEqual([
      { cuenta: '201', lado: 'Abono', importe: 108.55 }, { cuenta: '122-001', lado: 'Cargo', importe: 14.97 }, { cuenta: '611-003', lado: 'Cargo', importe: 93.58 },
    ]);
    expect(polizaDelGasto(PROPUESTA.dias[0])).toEqual([]);
  });
});

describe('[CB.62] los centavos de Finanzas', () => {
  it('el pago que Finanzas capturó a 1 ¢ se dice, no se esconde', () => {
    expect(textoDeAjuste(c('i1', 'iva', 55.3, { kepler_pago: '0000464', kepler_ajuste_centavos: -1 }))).toBe('Finanzas capturó $55.29, 1 ¢ menos que el banco');
    expect(textoDeAjuste(c('i2', 'iva', 12.93, { kepler_pago: '0000223', kepler_ajuste_centavos: 1 }))).toBe('Finanzas capturó $12.94, 1 ¢ más que el banco');
  });
  it('exacto o sin pago: nada que decir', () => {
    expect(textoDeAjuste(c('i3', 'iva', 3.54, { kepler_pago: '0000233', kepler_ajuste_centavos: 0 }))).toBeNull();
    expect(textoDeAjuste(c('i4', 'iva', 3.54))).toBeNull();
  });
});

/**
 * `[CB.62.41]` **El testigo del motor, donde estaba la nota del botón.** Lo que se prueba es que
 * distinga los tres casos que una pantalla sin acciones tiene que separar, porque confundirlos es
 * exactamente lo que haría que alguien crea que nadie está escribiendo nada (o lo contrario).
 */
describe('[CB.62.41] el testigo del motor', () => {
  const vivo = { medido: true, ultima: '2026-12-07T16:01:42.339Z', ok: true, escritos: 0, nota: '0/13 escritos', error: null };

  it('⭐ corrió y escribió: lo dice con su número y su unidad', () => {
    expect(testigoDelMotor({ ...vivo, escritos: 3 }, 'dia').titulo).toBe('El motor corrió y escribió 3 días.');
    expect(testigoDelMotor({ ...vivo, escritos: 1 }, 'dia').titulo).toBe('El motor corrió y escribió 1 día.');
    expect(testigoDelMotor({ ...vivo, escritos: 2 }, 'gasto').titulo).toBe('El motor corrió y escribió 2 gastos.');
  });

  it('⭐⭐ corrió y NO escribió ninguno NO es lo mismo que no haber corrido', () => {
    const corrio = testigoDelMotor(vivo, 'dia');
    const nunca = testigoDelMotor({ ...vivo, medido: false }, 'dia');
    expect(corrio.tono).toBe('vivo');
    expect(corrio.titulo).toContain('no escribió ninguno');
    expect(nunca.tono).toBe('nunca');
    expect(nunca.titulo).toContain('no ha corrido');
    expect(corrio.titulo).not.toBe(nunca.titulo);
  });

  it('⛔ sin latido NO se dibuja una corrida en cero, y se dice a quién avisar', () => {
    for (const sin of [null, undefined, { ...vivo, medido: false }, { ...vivo, ultima: null }]) {
      const x = testigoDelMotor(sin, 'dia');
      expect(x.tono).toBe('nunca');
      expect(x.ultima).toBeNull();
      expect(x.titulo).toContain('Sistemas');
    }
  });

  it('⛔ una corrida que FALLÓ se ve distinta y publica su error', () => {
    const x = testigoDelMotor({ ...vivo, ok: false, error: 'no se pudo conectar al Kepler de la 05' }, 'dia');
    expect(x.tono).toBe('rojo');
    expect(x.titulo).toContain('falló');
    expect(x.nota).toContain('Kepler de la 05');
  });

  it('⭐⭐ la nota del motor viaja ENTERA: es lo único que separa «no había nada» de «había 13 y ninguno se pudo»', () => {
    const larga = '0/13 escritos · apagado: ⛔ Este día agotó sus intentos y está DECLARADO: no se reintenta solo (9) · apagado: 4 cargos son anteriores al cambio de manos';
    expect(testigoDelMotor({ ...vivo, nota: larga }, 'dia').nota).toBe(larga);
  });

  it('⛔ el testigo NUNCA invita a apretar nada: no hay nada que apretar', () => {
    const todos = [testigoDelMotor(vivo, 'dia'), testigoDelMotor(null, 'dia'),
      testigoDelMotor({ ...vivo, ok: false, error: 'x' }, 'gasto'), testigoDelMotor({ ...vivo, escritos: 5 }, 'gasto')];
    for (const x of todos) {
      const txt = x.titulo.toLowerCase();
      for (const palabra of ['genera', 'escribe ', 'apreta', 'haz clic', 'bot\u00f3n']) {
        expect(txt).not.toContain(palabra);
      }
    }
  });
});
/**
 * `[CB.62.9]` El contexto que la pantalla no publicaba: de qué terminal salió cada comisión y contra cuánta
 * venta se cobró. La tasa medida en noviembre es 2.010 % en crédito y 1.689 % en débito.
 */
describe('[CB.62.9] textoDeTerminal', () => {
  const c = (terminal: string | null, clase: string | null) => ({ terminal, clase });

  it('dice la terminal y la clase en el idioma de la persona, no en el del banco', () => {
    expect(textoDeTerminal(c('5096838', 'CREDITO'))).toBe('terminal 5096838 · crédito');
    expect(textoDeTerminal(c('5096865', 'DEBITO'))).toBe('terminal 5096865 · débito');
    expect(textoDeTerminal(c('5096852', 'INTER'))).toBe('terminal 5096852 · internacional');
    expect(textoDeTerminal(c('5096809', 'AMEX_NAL'))).toBe('terminal 5096809 · AMEX nacional');
    expect(textoDeTerminal(c('08991964C', 'BTE'))).toBe('terminal 08991964C · Banorte');
  });

  it('sin terminal devuelve null: el cargo huérfano no tiene bloque y no se le inventa uno', () => {
    expect(textoDeTerminal(c(null, 'CREDITO'))).toBeNull();
    expect(textoDeTerminal(c('', null))).toBeNull();
  });

  it('una clase que no conoce la dice tal cual en vez de callarla', () => {
    expect(textoDeTerminal(c('5096838', 'NUEVA_CLASE'))).toBe('terminal 5096838 · nueva_clase');
  });
});

describe('[CB.62.9] tasaDelDia', () => {
  it('mide la comisión SIN IVA contra la venta: la tasa de contrato de crédito', () => {
    // $100,000 de venta, $2,010 de comisión y su IVA: 2.010 %, la tasa medida en noviembre.
    const t = tasaDelDia({ venta: 100000, total: 2331.60, iva: 321.60 });
    expect(t).toBeCloseTo(0.0201, 6);
  });

  it('la de débito', () => {
    expect(tasaDelDia({ venta: 100000, total: 1959.24, iva: 270.24 })).toBeCloseTo(0.01689, 6);
  });

  it('⛔ sin venta medida devuelve null, NO cero: un 0 % diría que el banco no cobró', () => {
    expect(tasaDelDia({ venta: null, total: 100, iva: 13.79 })).toBeNull();
  });

  it('⛔ una venta en cero tampoco se divide: devuelve null', () => {
    expect(tasaDelDia({ venta: 0, total: 100, iva: 13.79 })).toBeNull();
  });
});

/**
 * `[CB.62.15]` **El rediseño.** La pantalla ya no pregunta «¿cuánto puedo escribir?» sino «¿dónde está
 * atorada la comisión, y de quién depende?». Lo que se prueba acá es exactamente lo que la auditoría del
 * 2026-12-01 encontró mal: que el reparto cuadre con el resumen (si no, la barra miente sobre el tamaño de
 * cada montón), que lo que espera a la sucursal NO se cuente como trabajo nuestro, que la pantalla abra en
 * un montón con filas, y que una fila sin venta medida no se rellene con un cero.
 */
describe('[CB.62.15] repartoDeComisiones', () => {
  it('reparte el universo igual que el resumen de la API: la barra no puede decir otra cosa que las cifras', () => {
    const x = repartoDeComisiones(PROPUESTA);
    expect([x.suite, x.finanzas, x.sucursal, x.revisar, x.cerrados]).toEqual([4, 2, 6, 6, 5]);
    expect(x.clasificados).toBe(23);
    expect(x.cargos).toBe(23);
    expect(x.sin_clasificar).toBe(0);
  });

  it('⭐ el titular NO cuenta lo que espera a la sucursal: ése no es trabajo nuestro', () => {
    // El hallazgo de la auditoría: 222 de los 492 atorados esperaban a la sucursal y se dibujaban igual.
    const x = repartoDeComisiones(PROPUESTA);
    expect(x.nuestros).toBe(4 + 2 + 6);
    expect(x.nuestros).not.toBe(x.clasificados - x.cerrados);
  });

  it('⛔ lo que el resumen no reparte se DECLARA sin clasificar, no se reparte entre los montones', () => {
    const p = { ...PROPUESTA, resumen: { ...PROPUESTA.resumen, cargos: 30 } };
    const x = repartoDeComisiones(p);
    expect(x.sin_clasificar).toBe(7);
    expect(x.clasificados).toBe(23);
    expect(segmentosDeComisiones(x).map((s) => s.label)).toContain('Sin clasificar');
  });

  it('y si la suma pasa al universo declarado, no se inventa un montón negativo', () => {
    const p = { ...PROPUESTA, resumen: { ...PROPUESTA.resumen, cargos: 10 } };
    expect(repartoDeComisiones(p).sin_clasificar).toBe(0);
  });

  it('cada segmento lleva su nombre escrito: el color nunca es el único portador (Q.6)', () => {
    const s = segmentosDeComisiones(repartoDeComisiones(PROPUESTA));
    expect(s.map((x) => x.label)).toEqual(['La Suite los escribe', 'Finanzas los termina', 'Esperan a la sucursal', 'Hay que mirarlos', 'Ya cerrados']);
    expect(s.every((x) => !!x.tone)).toBe(true);
    // Y lo que oye quien no la ve dice el reparto entero, no «imagen».
    expect(textoDelReparto(repartoDeComisiones(PROPUESTA)))
      .toBe('De 23 cargos: 4 los escribe la Suite, 2 los termina Finanzas, 6 esperan a la sucursal, 6 hay que mirarlos, 5 ya están cerrados.');
  });
});

describe('[CB.62.15] la lista de trabajo', () => {
  it('cada montón trae las MISMAS filas que su sección vieja: una tabla, cuatro universos', () => {
    const v = vistaDeComisiones(PROPUESTA);
    expect(trabajoDeComisiones(PROPUESTA, 'suite').map((f) => f.clave))
      .toEqual(v.listos.map((d) => `d|${d.sucursal}|${d.dia_venta}|${d.acreedor}`));
    expect(trabajoDeComisiones(PROPUESTA, 'finanzas').length).toBe(v.medias.length);
    expect(trabajoDeComisiones(PROPUESTA, 'sucursal').length).toBe(v.espera.length);
    expect(trabajoDeComisiones(PROPUESTA, 'revisar').map((f) => f.clave)).toEqual(v.revisar.map((f) => f.clave));
  });

  it('la fila de la Suite dice qué falta y se puede abrir; el total es el de sus cargos SIN pago', () => {
    const f = trabajoDeComisiones(PROPUESTA, 'suite').find((x) => x.sucursal === '05')!;
    expect(f.falta).toBe('escribirlo en Kepler');
    expect(f.dia).not.toBeNull();
    expect(f.cargos).toBe(2);
    expect(f.total).toBeCloseTo(108.55, 2);
  });

  it('la que espera a la sucursal va por cuenta, sin día de venta, y lo dice', () => {
    const f = trabajoDeComisiones(PROPUESTA, 'sucursal').find((x) => x.cuenta === '4176')!;
    expect(f.sucursal).toBeNull();
    expect(f.falta).toBe('2 depósitos sin capturar en Kepler');
    expect(f.dia).toBeNull();
  });

  it('⛔ una fila sin venta medida NO trae cero: trae null, y la pantalla lo escribe', () => {
    // Ninguna fila del juego de prueba tiene venta: todas deben venir en null, nunca en 0.
    for (const m of ['suite', 'finanzas', 'sucursal', 'revisar'] as const) {
      for (const f of trabajoDeComisiones(PROPUESTA, m)) {
        expect(f.venta).toBeNull();
        expect(f.tasa).toBeNull();
      }
    }
    // Y con venta medida sí sale la tasa, para que el control no esté midiendo siempre lo mismo.
    const con = { ...PROPUESTA, dias: PROPUESTA.dias.map((d) => (d.estado === 'lista' && d.sucursal === '05' ? { ...d, venta: 5000, iva: 14.97 } : d)) };
    const f = trabajoDeComisiones(con, 'suite').find((x) => x.sucursal === '05')!;
    expect(f.venta).toBe(5000);
    expect(f.tasa).toBeCloseTo(93.58 / 5000, 6);
  });
});

describe('[CB.62.15] montonInicial', () => {
  it('abre donde está el trabajo que podemos cerrar nosotros', () => {
    expect(montonInicial(PROPUESTA)).toBe('suite');
  });

  it('⛔ nunca abre en un montón vacío: sin nada listo baja a Finanzas, luego a lo que hay que mirar', () => {
    const sinListos = { ...PROPUESTA, resumen: { ...PROPUESTA.resumen, listos: 0 } };
    expect(montonInicial(sinListos)).toBe('finanzas');
    const soloRevisar = { ...PROPUESTA, resumen: { ...PROPUESTA.resumen, listos: 0, gasto_capturado_sin_pago: 0 } };
    expect(montonInicial(soloRevisar)).toBe('revisar');
  });

  it('la sucursal es lo ÚLTIMO: ahí no hay nada que hacer salvo esperar', () => {
    const soloEspera = { ...PROPUESTA, resumen: { ...PROPUESTA.resumen, listos: 0, gasto_capturado_sin_pago: 0, por_revisar: 0 } };
    expect(montonInicial(soloEspera)).toBe('sucursal');
  });

  it('los filtros existen siempre y cada vacío dice por qué está vacío', () => {
    // `[CB.62.19]` Eran cuatro (sólo trabajo) y son SEIS: faltaban lo ya cerrado y el universo entero.
    const todos = ['suite', 'finanzas', 'sucursal', 'revisar', 'cerrados', 'todas'] as const;
    expect(filtrosDeComisiones().map((f) => f.value)).toEqual([...todos]);
    const textos = todos.map(vacioDelMonton);
    expect(new Set(textos).size).toBe(todos.length);
  });
});

/**
 * `[CB.62.18]` El acceso directo al libro de bancos (Edgar, 2026-12-01).
 *
 * La liga ya existía y es exacta: cada cargo trae el `id` de su renglón en el libro. Lo que se prueba acá es que
 * el enlace **no inventa** — ni manda a buscar por importe, ni ofrece ir a donde no hay nada.
 */
describe('[CB.62.18] el acceso directo al libro', () => {
  it('⭐ un día manda los ids de sus cargos, sin repetir', () => {
    const d = dia('05', '2026-11-03', 'lista', [c('x1', 'comision', 10), c('x2', 'iva', 1.6)]);
    expect(movimientosDelDia(d.cargos)).toEqual(['m-x1', 'm-x2']);
    expect(textoDelEnlace(d.cargos)).toBe('Ver los 2 movimientos en el libro');
  });

  it('con un solo cargo el rótulo va en singular', () => {
    expect(textoDelEnlace([c('x1', 'comision', 10)])).toBe('Ver el movimiento en el libro');
  });

  it('⛔ la prueba negativa: un cargo que no llegó al libro NO viaja, y el rótulo lo dice', () => {
    const cargos = [c('x1', 'comision', 10), c('x2', 'iva', 1.6, { movimiento_id: null })];
    expect(movimientosDelDia(cargos)).toEqual(['m-x1']);
    expect(textoDelEnlace(cargos)).toBe('Ver el movimiento en el libro (1 todavía no llega al libro)');
  });

  it('⛔ y si NINGUNO llegó, no hay ids: el botón no puede mandar a una ventana vacía', () => {
    const cargos = [c('x1', 'comision', 10, { movimiento_id: null }), c('x2', 'iva', 1.6, { movimiento_id: null })];
    expect(movimientosDelDia(cargos)).toEqual([]);
    expect(cargosSinMovimiento(cargos)).toBe(2);
    expect(textoDelEnlace(cargos)).toBe('Ver los 0 movimientos en el libro (2 todavía no llegan al libro)');
  });

  it('un id repetido entre dos cargos se pide una sola vez', () => {
    const cargos = [c('x1', 'comision', 10), c('x2', 'iva', 1.6, { movimiento_id: 'm-x1' })];
    expect(movimientosDelDia(cargos)).toEqual(['m-x1']);
  });

  it('⛔ la ventana tiene que saber de dónde viene, o se lee como «el libro entero»', () => {
    expect(origenDelEnlace('05', '3 de noviembre de 2026')).toBe('comisiones de la sucursal 05, venta del 3 de noviembre de 2026');
  });
});

/**
 * `[CB.62.19]` **Lo que la barra cuenta, la lista lo abre.**
 *
 * El rediseño de `[CB.62.15]` dejó cuatro montones de trabajo y ninguno para lo ya cerrado: la barra
 * decía 944 cargos cerrados y no había dónde verlos — el número más grande de la pantalla era el único
 * inalcanzable. Lo encontró Edgar, no una compuerta.
 */
describe('[CB.62.19] todas las comisiones se pueden ver', () => {
  it('⭐⭐ el ancla: los cargos de «Ya cerrados» SUMAN lo que la barra promete', () => {
    const r = repartoDeComisiones(PROPUESTA);
    const suma = cerradosDeComisiones(PROPUESTA).reduce((s, f) => s + f.cargos, 0);
    expect(suma).toBe(r.cerrados);
  });

  it('⭐⭐ y «Todas» suma el universo entero, sin repetir ninguna fila', () => {
    const filas = todasLasComisiones(PROPUESTA);
    expect(filas.reduce((s, f) => s + f.cargos, 0)).toBe(PROPUESTA.resumen.cargos);
    expect(new Set(filas.map((f) => f.clave)).size).toBe(filas.length);
  });

  it('⛔ «Todas» NO es la unión de los montones: un día a medias sale UNA vez, con todos sus cargos', () => {
    const union = (['suite', 'finanzas', 'sucursal', 'revisar', 'cerrados'] as const)
      .flatMap((m) => trabajoDeComisiones(PROPUESTA, m));
    const todas = todasLasComisiones(PROPUESTA);
    // La unión repite claves (el día parcial está en dos montones); «Todas» no.
    expect(union.length).toBeGreaterThan(new Set(union.map((f) => f.clave)).size);
    expect(todas.length).toBe(new Set(todas.map((f) => f.clave)).size);
  });

  it('⛔ los cerrados NO se buscan por el estado del día: se buscan por el cargo que tiene su pago', () => {
    // Un día «parcial» con un cargo pagado y otro sin pagar aporta 1 a cerrados, aunque su estado no lo sea.
    const d = dia('09', '2026-11-05', 'parcial', [
      c('z1', 'comision', 10, { kepler_pago: '0000900' }), c('z2', 'iva', 1.6),
    ]);
    const p: PropuestaComisiones = { ...PROPUESTA, dias: [d], por_revisar: [], huerfanos: [],
      resumen: { ...PROPUESTA.resumen, cargos: 2, ya_en_kepler: 1 } };
    const filas = cerradosDeComisiones(p);
    expect(filas).toHaveLength(1);
    expect(filas[0].cargos).toBe(1);
    expect(filas[0].falta).toContain('0000900');
  });

  it('la lista completa dice de cada día qué le pasa, no sólo lo que falta', () => {
    const faltas = todasLasComisiones(PROPUESTA).map((f) => f.falta);
    expect(faltas.some((x) => x.includes('cerrado'))).toBe(true);
    expect(faltas.some((x) => x.includes('listo'))).toBe(true);
  });

  it('⭐ la barra es navegable: cada segmento lleva la llave de su montón', () => {
    const segs = segmentosDeComisiones(repartoDeComisiones(PROPUESTA));
    expect(segs.filter((s) => s.drill).map((s) => s.drill))
      .toEqual(['suite', 'finanzas', 'sucursal', 'revisar', 'cerrados']);
  });

  it('⛔ y los seis filtros existen, incluidos los dos que faltaban', () => {
    expect(filtrosDeComisiones().map((f) => f.value))
      .toEqual(['suite', 'finanzas', 'sucursal', 'revisar', 'cerrados', 'todas']);
    for (const f of filtrosDeComisiones()) expect(vacioDelMonton(f.value)).toBeTruthy();
  });

  it('⛔ sin trabajo en ningún montón abre en «Todas», no en un montón vacío', () => {
    const p: PropuestaComisiones = { ...PROPUESTA, resumen: { ...PROPUESTA.resumen,
      listos: 0, gasto_capturado_sin_pago: 0, por_revisar: 0, esperando_sucursal: 0 } };
    expect(montonInicial(p)).toBe('todas');
  });
});

/**
 * `[CB.62.41]` **La banda del montón, ya sin botón.** Lo que se prueba es que siga diciendo cuánto
 * espera y de qué montón es, y que lo que dice NO invite a apretar algo que no existe.
 */
describe('[CB.62.41] la banda del montón', () => {
  it('⭐ en «La Suite los escribe» dice el importe y que espera AL MOTOR, no a una persona', () => {
    const b = bandaDelMonton(PROPUESTA, 'suite');
    expect(b?.tipo).toBe('suite');
    expect(b?.texto).toContain('esperando al motor');
    expect(b?.texto).toContain('$177.28');
  });

  it('⭐ en «Finanzas los termina» dice cuántos gastos quedaron sin pagar', () => {
    const b = bandaDelMonton(PROPUESTA, 'finanzas');
    expect(b?.tipo).toBe('finanzas');
    expect(b?.texto).toContain('dejó sin pagar');
  });

  it('⭐⭐ cada montón lleva el latido de SU motor: son dos trabajos distintos', () => {
    expect(bandaDelMonton(PROPUESTA, 'suite')?.motor.nota).toContain('escritos');
    expect(bandaDelMonton(PROPUESTA, 'finanzas')?.motor.nota).toContain('terminados');
  });

  it('⛔ los demás montones no tienen banda: mirar no es trabajo de nadie', () => {
    for (const m of ['sucursal', 'revisar', 'cerrados', 'todas'] as const) {
      expect(bandaDelMonton(PROPUESTA, m)).toBeNull();
    }
  });

  it('⛔ sin dato medido no hay banda', () => {
    expect(bandaDelMonton(null, 'suite')).toBeNull();
    expect(bandaDelMonton({ ...PROPUESTA, medido: false }, 'suite')).toBeNull();
  });

  it('⭐ con el montón vacío la banda SIGUE, diciendo que no hay nada esperando', () => {
    const p: PropuestaComisiones = { ...PROPUESTA, resumen: { ...PROPUESTA.resumen, listos: 0 }, dias: [] };
    const b = bandaDelMonton(p, 'suite');
    expect(b).not.toBeNull();
    expect(b?.texto).toContain('Ningún día esperando');
  });

  it('⛔⛔ una propuesta SIN latido no tumba la banda: la pinta como «nunca corrió»', () => {
    const sinMotor = { ...PROPUESTA } as PropuestaComisiones;
    delete (sinMotor as { motor?: unknown }).motor;
    const b = bandaDelMonton(sinMotor, 'suite');
    expect(b?.motor.tono).toBe('nunca');
  });
});
/* ──────────────────────────────────────────────────────────────────────────────────────────── */

describe('[CB.62.23] el banco con su cuenta, los filtros y la liga al Cuadre de tres vías', () => {
  const nombre = (c: string | null): string => (c === '08' ? 'Morelia Abastos' : c === '07' ? 'Morelia Madero' : c ?? '');
  const coincide = (texto: string, q: string): boolean => {
    const n = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[$,]/g, '');
    const ks = n(q).trim().split(/\s+/).filter(Boolean);
    return ks.every((k) => n(texto).includes(k));
  };

  it('⭐ «BBVA» es un banco; «BBVA 4885» es una cuenta — y con dos, las dice las dos', () => {
    expect(bancoConCuenta('BBVA', ['4885'])).toBe('BBVA 4885');
    expect(bancoConCuenta('BBVA', ['4176', '4885'])).toBe('BBVA 4176 y 4885');
    expect(bancoConCuenta('BBVA', [])).toBe('BBVA');
  });

  it('cada fila lleva las cuentas de sus cargos, no una inventada', () => {
    const todas = todasLasComisiones(PROPUESTA);
    const banorte = todas.find((f) => f.banco === 'BANORTE');
    expect(banorte?.cuentas).toEqual(['7744']);
    expect(todas.every((f) => f.cuentas.every((x) => !!x))).toBe(true);
  });

  it('⭐ el buscador encuentra por NOMBRE de sucursal, aunque la fila guarde el código', () => {
    const filas = trabajoDeComisiones(PROPUESTA, 'todas');
    const r = filtrarComisiones(filas, { q: 'morelia abastos', sucursal: '', cuenta: '' }, nombre, coincide);
    expect(r.length).toBe(1);
    expect(r[0].sucursal).toBe('08');
  });

  it('⭐ y por la fecha en las dos escrituras: «31/10» y «2026-10-31» traen lo mismo', () => {
    const filas = trabajoDeComisiones(PROPUESTA, 'todas');
    const a = filtrarComisiones(filas, { q: '31/10', sucursal: '', cuenta: '' }, nombre, coincide);
    const b = filtrarComisiones(filas, { q: '2026-10-31', sucursal: '', cuenta: '' }, nombre, coincide);
    expect(a.length).toBeGreaterThan(0);
    expect(a.map((f) => f.clave).sort()).toEqual(b.map((f) => f.clave).sort());
  });

  it('⛔ prueba negativa: un filtro que no coincide devuelve CERO, no la lista entera', () => {
    const filas = trabajoDeComisiones(PROPUESTA, 'todas');
    expect(filtrarComisiones(filas, { q: 'zacatecas', sucursal: '', cuenta: '' }, nombre, coincide).length).toBe(0);
    expect(filtrarComisiones(filas, { q: '', sucursal: '99', cuenta: '' }, nombre, coincide).length).toBe(0);
    expect(filtrarComisiones(filas, { q: '', sucursal: '', cuenta: '0000' }, nombre, coincide).length).toBe(0);
  });

  it('sin filtro, la lista pasa entera y en el mismo orden: filtrar no reordena', () => {
    const filas = trabajoDeComisiones(PROPUESTA, 'todas');
    const r = filtrarComisiones(filas, FILTRO_COMISIONES_VACIO, nombre, coincide);
    expect(r.map((f) => f.clave)).toEqual(filas.map((f) => f.clave));
    expect(hayFiltroDeComisiones(FILTRO_COMISIONES_VACIO)).toBe(false);
    expect(hayFiltroDeComisiones({ q: '', sucursal: '04', cuenta: '' })).toBe(true);
  });

  it('los selectores ofrecen SÓLO lo que está en la lista: un filtro con opciones vacías miente', () => {
    const o = opcionesDeComisiones(trabajoDeComisiones(PROPUESTA, 'todas'), nombre);
    expect(o.sucursales.map((s) => s.value)).toEqual(['01', '04', '05', '06', '07', '08']);
    expect(o.cuentas.map((c) => c.value).sort()).toEqual(['4176', '4885', '7744']);
    expect(o.cuentas.find((c) => c.value === '7744')?.label).toBe('BANORTE 7744');
  });

  it('⛔⛔ un vacío POR FILTRO no se dice igual que un vacío por falta de trabajo', () => {
    const base = vacioFiltradoDeComisiones(38, 'finanzas', vacioDelMonton);
    expect(base).toContain('38');
    expect(base).not.toBe(vacioDelMonton('finanzas'));
    // Con el montón realmente vacío, vuelve a decir la verdad del negocio.
    expect(vacioFiltradoDeComisiones(0, 'finanzas', vacioDelMonton)).toBe(vacioDelMonton('finanzas'));
  });

  it('⭐ el periodo del Cuadre sale del CARGO, no del día de venta: el banco cobra después', () => {
    const d = dia('07', '2026-11-30', 'lista', [c('x1', 'comision', 10, { fecha: '2026-12-01' }), c('x2', 'iva', 1.6, { fecha: '2026-12-01' })]);
    expect(periodoDelCuadre(d)).toBe('2026-12');
    expect(diaDelCuadre(d)).toBe('2026-12-01');
    expect(cuentaDelCuadre(d)).toBe('4885');
    expect(cargosEnDosMeses(d)).toBe(false);
  });

  it('⛔ y si los cargos caen en dos meses, se sabe: el cuadre sólo muestra uno', () => {
    const d = dia('07', '2026-11-30', 'lista', [c('x1', 'comision', 10, { fecha: '2026-11-30' }), c('x2', 'iva', 1.6, { fecha: '2026-12-01' })]);
    expect(cargosEnDosMeses(d)).toBe(true);
    expect(periodoDelCuadre(d)).toBe('2026-11');
  });

  it('⛔ un día sin cargos no tiene a dónde llevar a nadie: null, no un periodo inventado', () => {
    const d = dia('07', '2026-11-30', 'lista', []);
    expect(periodoDelCuadre(d)).toBeNull();
    expect(diaDelCuadre(d)).toBeNull();
    expect(cuentaDelCuadre(d)).toBeNull();
  });
});

describe('[CB.62.33] el rótulo de la fecha dice con qué se supo', () => {
  it('el día que salió del depósito de la sucursal se llama «venta del …»', () => {
    expect(rotuloDelDia('deposito', '3 de noviembre de 2026')).toBe('venta del 3 de noviembre de 2026');
    expect(palabraDelDia('deposito')).toBe('día de venta');
  });
  it('⛔ el día derivado de la terminal se llama «cargo del …»: la pantalla no lo llama venta', () => {
    expect(rotuloDelDia('terminal', '3 de noviembre de 2026')).toBe('cargo del 3 de noviembre de 2026');
    expect(palabraDelDia('terminal')).toBe('día del cargo');
    expect(rotuloDelDia('terminal', '3 de noviembre de 2026')).not.toMatch(/venta/);
  });
  it('sin origen se comporta como el de siempre (ninguna pantalla vieja cambia de texto)', () => {
    expect(rotuloDelDia(undefined, '3 de noviembre de 2026')).toBe('venta del 3 de noviembre de 2026');
    expect(origenDelEnlace('05', '3 de noviembre de 2026')).toBe('comisiones de la sucursal 05, venta del 3 de noviembre de 2026');
  });
  it('y el enlace al libro arrastra el mismo rótulo', () => {
    expect(origenDelEnlace('05', '3 de noviembre de 2026', 'terminal')).toBe('comisiones de la sucursal 05, cargo del 3 de noviembre de 2026');
  });
});
