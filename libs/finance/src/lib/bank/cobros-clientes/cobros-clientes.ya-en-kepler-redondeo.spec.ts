import { cobroYaEnKepler } from '@megadulces/contracts';
import { armarCobrosClientes, cobroDelDepositoEnKepler } from './cobros-clientes.armado';
import type { HechosCobrosClientes } from './cobros-clientes.query';

/**
 * `[CAU.4.5]` El cliente redondea hacia arriba y Crédito captura en Kepler lo que debían las facturas.
 *
 * Medido el 2026-12-19: en 30 días, 3 depósitos estaban cobrados en Kepler por 21, 36 y 42 centavos menos, y la bandeja
 * los ofrecía para repartir otra vez: un segundo complemento de pago por el mismo dinero. Ninguno de 1 a 5 pesos, ninguno
 * con dos cobros candidatos. Datos inventados.
 */
const cobro = (o: Partial<HechosCobrosClientes['cobros'][number]> = {}): HechosCobrosClientes['cobros'][number] => ({
  sucursal: '06', folio: '0000700', cliente: 'C1001', total: 4558.64, fecha_pago: '2026-12-02', forma_pago: '03', facturas: ['0000951', '0000952'], ...o,
});
const deposito = { cuentas: [{ sucursal: '06', cliente: 'C1001' }], importe: 4559, fecha_banco: '2026-12-02' };

describe('[CAU.4.5] el cobro de Kepler por unos centavos menos que el depósito', () => {
  it('es el mismo dinero: el depósito ya está en Kepler', () => {
    expect(cobroDelDepositoEnKepler(deposito, [cobro()])?.folio).toBe('0000700');
    expect(cobroDelDepositoEnKepler(deposito, [cobro({ total: 4558.01 })])?.folio).toBe('0000700');
  });

  it('un peso o más de diferencia, o un cobro MAYOR que el depósito, no es este depósito', () => {
    for (const total of [4558, 4557.5, 4559.01, 4600]) {
      expect(cobroDelDepositoEnKepler(deposito, [cobro({ total })])).toBeNull();
    }
  });

  it('el exacto gana sobre el redondeado', () => {
    const k = cobroDelDepositoEnKepler(deposito, [cobro({ folio: '0000701', total: 4558.64 }), cobro({ folio: '0000702', total: 4559 })]);
    expect(k?.folio).toBe('0000702');
  });

  it('sigue pidiendo su cliente y que no sea de antes de 3 días del depósito', () => {
    expect(cobroDelDepositoEnKepler(deposito, [cobro({ cliente: 'C2002' })])).toBeNull();
    expect(cobroDelDepositoEnKepler(deposito, [cobro({ fecha_pago: '2026-11-28' })])).toBeNull();
  });

  it('la bandeja lo dice «ya en Kepler» y deja de esperar a Crédito', () => {
    const hechos: HechosCobrosClientes = {
      depositos: [{ line_key: 'M1', fecha: '2026-12-02', importe: 4559, textos: ['SPEI RECIBIDO MD06C1001'] }],
      clientes: [{ sucursal: '06', codigo: 'C1001' }],
      facturas: [
        { sucursal: '06', cliente: 'C1001', folio: '0000953', doc_code: 'UD0801', importe: 5725.32, saldo: 5725.32, fecha: '2026-11-25', vencimiento: null, aplicaciones: [] },
      ],
      cobros: [cobro()],
      cartera_al: '2026-12-19T08:00',
    };
    const m = armarCobrosClientes(hechos, '2026-12-02', '2026-12-02').renglones.find((x) => x.renglon_banco === 'M1');
    expect(m).toMatchObject({ estado: 'a_mano', testigo: 'coincide' });
    expect(m?.cobro_kepler?.folio).toBe('0000700');
    expect(cobroYaEnKepler(m!)).toBe(true);
  });
});
