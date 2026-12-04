/**
 * `[PGP.254]` **Las pruebas del escritor del pago en efectivo.** Cada candado con su control negativo:
 * una compuerta sin prueba de que se pone roja es una intención.
 *
 * Sin base de datos: la cola y el escritor de Kepler son dobles. Lo que se prueba acá es QUÉ se decide
 * y QUÉ se le entrega a Kepler; que la escritura en sí funcione lo prueba el ensayo contra el Kepler
 * vivo (`[PGP.255]`), que todavía NO se corrió.
 */
import type { GastoPorPagar, GastosPorPagar } from '@megadulces/contracts';
import { PagoDeGastoEnEfectivoService, motivoDeNoPagable, partesDeRef, referenciaDelGasto } from './pago-de-gasto.service';
import type { EntregaPagoKepler, ResultadoPagoKepler } from '../payment-calendar/kepler-pago/kepler-pago-sink.adapter';
import type { GastosPorPagarService } from './gastos-por-pagar.service';
import type { KeplerPagoSinkAdapter } from '../payment-calendar/kepler-pago/kepler-pago-sink.adapter';

const gasto = (p: Partial<GastoPorPagar> = {}): GastoPorPagar => ({
  ref: '04|XA1001|0000142',
  sucursal: '04',
  folio: '0000142',
  fecha: '2026-12-03',
  dias: 1,
  importe: 30,
  iva: 0,
  acreedor_clave: 'GG004',
  acreedor: 'GASTOS VARIOS',
  solicitud_folio: '0000090',
  origen: 'vale_de_la_suite',
  pagable: 'si',
  historial: { pagos: 11, efectivo: 11 },
  tarde: false,
  ...p,
});

const cola = (gastos: GastoPorPagar[]): GastosPorPagar => ({
  dias: 90, desde: '2026-09-05', hasta: '2026-12-04', gastos,
  total: gastos.reduce((a, g) => a + g.importe, 0),
  ritmo: [], datos_al: '2026-12-04T10:00:00Z',
  universo: { gastos_vivos: gastos.length, sucursales: ['04'], sin_gastos: [], nota: '' },
});

interface Doble {
  svc: PagoDeGastoEnEfectivoService;
  entregas: EntregaPagoKepler[];
  preguntas: number;
}

function armar(opts: {
  gastos: GastoPorPagar[];
  /** Lo que Kepler contesta a «¿ya existe un pago con esta referencia?», en orden de llamada. */
  folios?: Array<string[] | null>;
  resultado?: ResultadoPagoKepler;
}): Doble {
  const entregas: EntregaPagoKepler[] = [];
  const respuestas = [...(opts.folios ?? [[], []])];
  const estado = { preguntas: 0 };
  const colaSvc = { cola: async () => cola(opts.gastos) } as unknown as GastosPorPagarService;
  const kepler = {
    // ⛔ `shift() ?? []` NO: convertía el `null` («no se pudo preguntar») en «no hay pagos», y las dos
    // pruebas del caso incierto pasaban por el camino equivocado.
    foliosConReferencia: async () => { estado.preguntas += 1; return respuestas.length ? respuestas.shift()! : []; },
    entregar: async (e: EntregaPagoKepler) => { entregas.push(e); return opts.resultado ?? { estado: 'rechazado', motivo: 'sin resultado' }; },
  } as unknown as KeplerPagoSinkAdapter;
  const svc = new PagoDeGastoEnEfectivoService(colaSvc, kepler);
  return { svc, entregas, get preguntas() { return estado.preguntas; } };
}

const ESCRITO: ResultadoPagoKepler = { estado: 'escrito', kepler: { sucursal: '04', folios: ['0000190'], facturas: 1, serie: '1', tipo: 26 } };

describe('[PGP.254] la referencia y la llave del gasto', () => {
  it('la referencia es determinista: el mismo gasto da la misma', () => {
    expect(referenciaDelGasto('0000142')).toBe('GASTO 0000142');
    expect(referenciaDelGasto(' 0000142 ')).toBe('GASTO 0000142');
  });

  it('parte la ref de la cola, y rechaza lo que no lo es', () => {
    expect(partesDeRef('04|XA1001|0000142')).toEqual({ sucursal: '04', folio: '0000142' });
    // Controles negativos: ni otro tipo de documento, ni una sucursal de un dígito, ni basura.
    expect(partesDeRef('04|XD2601|0000142')).toBeNull();
    expect(partesDeRef('4|XA1001|0000142')).toBeNull();
    expect(partesDeRef('')).toBeNull();
  });
});

describe('[PGP.254] no paga lo que la cola no declaró pagable', () => {
  it('con el dial apagado NO escribe, y lo dice sin culpar a nadie', async () => {
    const d = armar({ gastos: [gasto({ pagable: 'apagada' })] });
    const r = await d.svc.pagar({ ref: '04|XA1001|0000142' });
    expect(r.estado).toBe('rechazado');
    expect(d.entregas).toHaveLength(0);
    expect(d.preguntas).toBe(0); // ni siquiera pregunta: el candado es anterior
  });

  it('si al acreedor NO siempre se le paga de la caja, no escribe', async () => {
    const d = armar({ gastos: [gasto({ pagable: 'no_es_de_efectivo', historial: { pagos: 11, efectivo: 7 } })] });
    const r = await d.svc.pagar({ ref: '04|XA1001|0000142' });
    expect(r).toEqual({ estado: 'rechazado', motivo: expect.stringContaining('7 de 11') });
    expect(d.entregas).toHaveLength(0);
  });

  it('sin historial suficiente, no escribe', async () => {
    const d = armar({ gastos: [gasto({ pagable: 'sin_historial', historial: { pagos: 2, efectivo: 2 } })] });
    expect((await d.svc.pagar({ ref: '04|XA1001|0000142' })).estado).toBe('rechazado');
    expect(d.entregas).toHaveLength(0);
  });

  it('⭐ el control positivo: con `pagable: si` SÍ escribe (si no, las tres de arriba no prueban nada)', async () => {
    const d = armar({ gastos: [gasto()], resultado: ESCRITO });
    const r = await d.svc.pagar({ ref: '04|XA1001|0000142' });
    expect(r).toEqual({ estado: 'escrito', sucursal: '04', folios: ['0000190'], gasto: '0000142', importe: 30 });
    expect(d.entregas).toHaveLength(1);
  });

  it('un gasto que ya no está en la cola no se paga: pudo haberlo pagado alguien', async () => {
    const d = armar({ gastos: [] });
    const r = await d.svc.pagar({ ref: '04|XA1001|0000142' });
    expect(r.estado).toBe('rechazado');
    expect(d.entregas).toHaveLength(0);
  });

  it('una ref mal formada se rechaza antes de tocar nada', async () => {
    const d = armar({ gastos: [gasto()] });
    expect((await d.svc.pagar({ ref: 'cualquier cosa' })).estado).toBe('rechazado');
    expect(d.entregas).toHaveLength(0);
  });

  it('un gasto sin acreedor no se paga: Kepler no sabría a quién', async () => {
    const d = armar({ gastos: [gasto({ acreedor_clave: null })] });
    expect((await d.svc.pagar({ ref: '04|XA1001|0000142' })).estado).toBe('rechazado');
    expect(d.entregas).toHaveLength(0);
  });
});

describe('[PGP.254] lo que se le entrega a Kepler', () => {
  it('⛔ lleva la fecha DEL GASTO, no la de hoy (GP5)', async () => {
    const d = armar({ gastos: [gasto({ fecha: '2026-11-28' })], resultado: ESCRITO });
    await d.svc.pagar({ ref: '04|XA1001|0000142' });
    expect(d.entregas[0].fecha).toBe('2026-11-28');
  });

  it('va marcado como efectivo y sin cuenta bancaria', async () => {
    const d = armar({ gastos: [gasto()], resultado: ESCRITO });
    await d.svc.pagar({ ref: '04|XA1001|0000142' });
    expect(d.entregas[0].efectivo).toBe(true);
    expect(d.entregas[0].origen).toEqual({ bank: '', account_label: '' });
  });

  it('salda UN documento: el gasto 10-1, por su importe entero (con impuestos)', async () => {
    const d = armar({ gastos: [gasto({ importe: 320 })], resultado: ESCRITO });
    await d.svc.pagar({ ref: '04|XA1001|0000142' });
    expect(d.entregas[0].facturas).toEqual([{ tipo: 10, subtipo: 1, folio: '0000142', aplicado: 320 }]);
    expect(d.entregas[0].importe).toBe(320);
  });
});

describe('[PGP.254] no puede pagar dos veces', () => {
  it('si Kepler ya tiene un pago de la Suite con esa referencia, NO escribe otro', async () => {
    const d = armar({ gastos: [gasto()], folios: [['0000190']], resultado: ESCRITO });
    const r = await d.svc.pagar({ ref: '04|XA1001|0000142' });
    expect(r).toEqual({ estado: 'escrito', sucursal: '04', folios: ['0000190'], gasto: '0000142', importe: 30 });
    expect(d.entregas).toHaveLength(0);
  });

  it('si no se puede PREGUNTAR, no escribe a ciegas', async () => {
    const d = armar({ gastos: [gasto()], folios: [null], resultado: ESCRITO });
    expect((await d.svc.pagar({ ref: '04|XA1001|0000142' })).estado).toBe('rechazado');
    expect(d.entregas).toHaveLength(0);
  });

  it('un «rechazado» que en realidad SÍ escribió se resuelve preguntando de nuevo', async () => {
    const d = armar({ gastos: [gasto()], folios: [[], ['0000191']], resultado: { estado: 'rechazado', motivo: 'se cayó la red' } });
    const r = await d.svc.pagar({ ref: '04|XA1001|0000142' });
    expect(r).toEqual({ estado: 'escrito', sucursal: '04', folios: ['0000191'], gasto: '0000142', importe: 30 });
  });

  it('y un rechazo de verdad queda rechazado, con el motivo de Kepler', async () => {
    const d = armar({ gastos: [gasto()], folios: [[], []], resultado: { estado: 'rechazado', motivo: 'La factura 10-1-0000142 de GG004 aparece 0 veces en Kepler (04)' } });
    const r = await d.svc.pagar({ ref: '04|XA1001|0000142' });
    expect(r).toEqual({ estado: 'rechazado', motivo: expect.stringContaining('aparece 0 veces') });
  });

  it('si Kepler respondió con error y tampoco se puede confirmar, se declara incierto (no «no se escribió»)', async () => {
    const d = armar({ gastos: [gasto()], folios: [[], null], resultado: { estado: 'rechazado', motivo: 'timeout' } });
    const r = await d.svc.pagar({ ref: '04|XA1001|0000142' });
    expect(r).toEqual({ estado: 'rechazado', motivo: expect.stringContaining('no se pudo confirmar') });
  });
});

describe('[PGP.254] el motivo se dice en palabras', () => {
  it('cada veredicto tiene su frase, y ninguna es un código', () => {
    for (const p of ['apagada', 'no_es_de_efectivo', 'sin_historial'] as const) {
      const m = motivoDeNoPagable(gasto({ pagable: p }));
      expect(m.length).toBeGreaterThan(20);
      expect(m).not.toContain('_');
    }
  });
});
