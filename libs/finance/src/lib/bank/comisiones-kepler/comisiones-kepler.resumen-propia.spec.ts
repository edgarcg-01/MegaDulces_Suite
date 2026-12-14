import { cargosConGastoSinPago, solicitudPropia } from './comisiones-kepler.query';
import { loAjenoDelDia } from './comisiones-kepler.escritor.service';

// `[CB.136]` Dos defectos medidos en prod el 2026-12-14 sobre los días que CONTINÚAN una solicitud:
//  (1) el resumen contaba sus cargos dos veces (en `listos` y en «gasto capturado sin pago») → «por revisar» −20;
//  (2) cuando la solicitud continuada es de la propia Suite (el gasto falló por el tope diario del servidor), la nota
//      decía «Finanzas dejó abierta la solicitud …», que es falso.

type K = { tipo: 'comision' | 'iva'; kepler_pago: string | null; kepler_gasto: string | null; kepler_gasto_propio: boolean | null };
const k = (o: Partial<K> = {}): K => ({ tipo: 'comision', kepler_pago: null, kepler_gasto: null, kepler_gasto_propio: null, ...o });

describe('[CB.136] el resumen no cuenta dos veces el día que continúa una solicitud', () => {
  const continua = { estado: 'lista' as const, cargos: [k({ kepler_gasto: 'solicitud 0000573', kepler_gasto_propio: true }), k({ tipo: 'iva' })] };
  const sinPago = { estado: 'parcial' as const, cargos: [k({ kepler_gasto: 'gasto 0000395', kepler_gasto_propio: false }), k({ tipo: 'iva' }), k({ tipo: 'iva', kepler_pago: 'pago 1' })] };

  it('⭐ un día `lista` con su solicitud no entra en «gasto capturado sin pago»', () => {
    expect(cargosConGastoSinPago([continua])).toBe(0);
  });
  it('CONTROL: el día no listo con gasto y sin pago sí cuenta sus cargos sin pago', () => {
    expect(cargosConGastoSinPago([sinPago])).toBe(2);
    expect(cargosConGastoSinPago([continua, sinPago])).toBe(2);
  });
  it('CONTROL: un día sin gasto en Kepler no cuenta', () => {
    expect(cargosConGastoSinPago([{ estado: 'parcial', cargos: [k(), k({ tipo: 'iva' })] }])).toBe(0);
  });
});

describe('[CB.136] la solicitud que la Suite dejó a medias no se atribuye a Finanzas', () => {
  it('⭐ todas las comisiones con documento de la Suite → propia', () => {
    expect(solicitudPropia([k({ kepler_gasto_propio: true }), k({ kepler_gasto_propio: true }), k({ tipo: 'iva' })])).toBe(true);
  });
  it('⛔ una comisión ajena o sin dueño → no es propia', () => {
    expect(solicitudPropia([k({ kepler_gasto_propio: true }), k({ kepler_gasto_propio: false })])).toBe(false);
    expect(solicitudPropia([k({ kepler_gasto_propio: true }), k({ kepler_gasto_propio: null })])).toBe(false);
  });
  it('⛔ sin comisiones no se afirma nada', () => {
    expect(solicitudPropia([k({ tipo: 'iva', kepler_gasto_propio: true })])).toBe(false);
    expect(solicitudPropia([])).toBe(false);
  });
  it('⭐ la nota no nombra a Finanzas cuando la solicitud es de la Suite', () => {
    expect(loAjenoDelDia({ folio: '0000573', propia: true }, null, '06', '2026-11-23')).toBeNull();
  });
  it('CONTROL: la solicitud de Finanzas se sigue nombrando', () => {
    expect(loAjenoDelDia({ folio: '0000233' }, null, '06', '2026-11-23')).toMatch(/0000233/);
  });
  it('CONTROL: los otros documentos ajenos del día se siguen nombrando aunque la solicitud sea propia', () => {
    const nota = loAjenoDelDia({ folio: '0000573', propia: true }, ['gasto 0000400 ($10.00)'], '06', '2026-11-23');
    expect(nota).toMatch(/0000400/);
    expect(nota).not.toMatch(/0000573/);
  });
});
