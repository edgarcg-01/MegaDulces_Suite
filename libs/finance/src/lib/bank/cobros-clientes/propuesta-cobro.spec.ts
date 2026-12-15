import { digitoVerificadorRfc } from '@megadulces/platform-core';
import type { FacturaQueCuadra } from '../../collection-deposits/facturas-que-cuadran';
import { formaDePagoDelRenglon, leerCodigosDeCliente, proponerCobro, referenciaDePago, rfcQueIdentifica, type ClienteDeSucursal, type RenglonDeposito } from './propuesta-cobro';

/**
 * `[CAU.1.2]` La propuesta de cobro. Los conceptos tienen la forma de los de la descarga real (medidos el 2026-12-12,
 * dígitos y nombres cambiados); las cuentas y las facturas son inventadas.
 */

const rfcValido = (base11: string) => base11 + digitoVerificadorRfc(base11);
const RFC_A = rfcValido('ABC010101AB');
const RFC_B = rfcValido('XYZ020202CD');

const factura = (folio: string, saldo: number): FacturaQueCuadra =>
  ({ doc_code: 'UD0801', folio, importe: saldo, saldo, fecha: '2026-11-20', vencimiento: '2026-11-27' });

const CLIENTES: ClienteDeSucursal[] = [
  { sucursal: '06', codigo: 'C1001', rfc: RFC_A },
  { sucursal: '06', codigo: 'C1002', rfc: 'XAXX010101000' },
  { sucursal: '08', codigo: 'C1001', rfc: 'XAXX010101000' }, // la MISMA clave, otro cliente en otra base
  { sucursal: '08', codigo: 'C2003', rfc: RFC_B },
  { sucursal: '08', codigo: 'C2004', rfc: RFC_B },          // un RFC con dos cuentas en la misma sucursal
];

const FACTURAS: Record<string, FacturaQueCuadra[]> = {
  '06|C1001': [factura('0000101', 1500), factura('0000102', 820.5)],
  '06|C1002': [factura('0000201', 300), factura('0000202', 300)],
  '08|C1001': [factura('0000301', 999.99)],
  '08|C2003': [factura('0000401', 1500)],
  '08|C2004': [factura('0000501', 1500)],
};
const facturasDe = (s: string, c: string) => FACTURAS[`${s}|${c}`] ?? [];

const renglon = (textos: string[], importe: number, rfc_ordenante: string | null = null): RenglonDeposito =>
  ({ line_key: 'k1', textos, importe, rfc_ordenante });

describe('[CAU.1.2] leerCodigosDeCliente', () => {
  it('lee el código como lo dejan la practicaja, la ventanilla y el SPEI', () => {
    expect(leerCodigosDeCliente(['DEPOSITO EFECTIVO PRACTIC/******1234 C1001 5678 FOLIO:4321']).map((c) => c.codigo)).toEqual(['C1001']);
    expect(leerCodigosDeCliente(['ABONO POR COBRANZA SUCURSAL: 123 REFERENCIA ALFANÚMERICA: C1001 AUTORIZACIÓN: 12345678']).map((c) => c.codigo)).toEqual(['C1001']);
    expect(leerCodigosDeCliente(['SPEI RECIBIDO ... CONCEPTO DEL PAGO: c1001 FULANA DE TAL']).map((c) => c.codigo)).toEqual(['C1001']);
  });

  it('lee la sucursal pegada adelante (D2) y la junta con el mismo código sin sucursal', () => {
    expect(leerCodigosDeCliente(['PAGO 06-C1001'])).toEqual([{ codigo: 'C1001', sucursal: '06', texto: '06-C1001' }]);
    expect(leerCodigosDeCliente(['PAGO 08C1001 C1001'])).toEqual([{ codigo: 'C1001', sucursal: '08', texto: '08C1001' }]);
  });

  it('⛔ no lo lee dentro de otra palabra, de una clave de rastreo ni de un número más largo', () => {
    expect(leerCodigosDeCliente(['ABC1001', 'CLAVE DE RASTREO: CPO123456789012', 'C10012', '991234C1001'])).toEqual([]);
  });

  it('el mismo código dos veces es uno; dos códigos distintos son dos', () => {
    expect(leerCodigosDeCliente(['C1001', 'C1001'])).toHaveLength(1);
    expect(leerCodigosDeCliente(['C1001 C1002'])).toHaveLength(2);
  });
});

describe('[CAU.1.2] rfcQueIdentifica', () => {
  it('el genérico, el vacío y el mal formado no identifican a nadie', () => {
    expect(rfcQueIdentifica('XAXX010101000')).toBeNull();
    expect(rfcQueIdentifica('')).toBeNull();
    expect(rfcQueIdentifica(RFC_A.slice(0, -1) + (RFC_A.endsWith('0') ? '1' : '0'))).toBeNull();
    expect(rfcQueIdentifica(` ${RFC_A}\r`)).toBe(RFC_A);
  });
});

describe('[CAU.1.2] proponerCobro', () => {
  it('lista: código y una factura cuyo saldo es el importe al centavo', () => {
    const p = proponerCobro(renglon(['DEPOSITO EN EFECTIVO POR 820.50 MXN C1001'], 820.5), CLIENTES, facturasDe);
    expect(p).toMatchObject({ estado: 'lista', sucursal: '06', cliente: 'C1001', por: 'codigo', evidencia: 'C1001' });
    expect(p.estado === 'lista' && p.factura.folio).toBe('0000102');
  });

  it('la misma clave en dos bases: sale la ÚNICA cuenta con factura exacta', () => {
    const p = proponerCobro(renglon(['DEPOSITO EN EFECTIVO C1001'], 999.99), CLIENTES, facturasDe);
    expect(p).toMatchObject({ estado: 'lista', sucursal: '08', cliente: 'C1001' });
  });

  it('el prefijo de sucursal manda: 06-C1001 no se va a la 08 aunque allá cuadre', () => {
    const p = proponerCobro(renglon(['06-C1001'], 999.99), CLIENTES, facturasDe);
    expect(p).toMatchObject({ estado: 'a_mano', motivo: 'sin_factura_exacta', cuentas: [{ sucursal: '06', cliente: 'C1001' }] });
  });

  it('⛔ el código de OTRO cliente no se corrige por el importe: va a mano con SU cuenta', () => {
    // C1002 depositó lo que cuadra con una factura de C1001: no se le aplica a C1001.
    const p = proponerCobro(renglon(['C1002'], 1500), CLIENTES, facturasDe);
    expect(p).toMatchObject({ estado: 'a_mano', motivo: 'sin_factura_exacta', cuentas: [{ sucursal: '06', cliente: 'C1002' }] });
  });

  it('⛔ dos facturas del cliente cuadran al centavo: elige la persona', () => {
    const p = proponerCobro(renglon(['C1002'], 300), CLIENTES, facturasDe);
    expect(p).toMatchObject({ estado: 'a_mano', motivo: 'varias_facturas_exactas' });
  });

  it('⛔ la misma clave con factura exacta en dos sucursales: no se adivina', () => {
    const p = proponerCobro(renglon(['C1001'], 1500), [...CLIENTES, { sucursal: '01', codigo: 'C1001' }],
      (s, c) => (s === '01' ? [factura('0000901', 1500)] : facturasDe(s, c)));
    expect(p).toMatchObject({ estado: 'a_mano', motivo: 'varias_cuentas' });
  });

  it('⛔ dos códigos distintos en el renglón', () => {
    expect(proponerCobro(renglon(['C1001 C1002'], 1500), CLIENTES, facturasDe)).toMatchObject({ estado: 'a_mano', motivo: 'varios_codigos' });
  });

  it('código que no existe', () => {
    expect(proponerCobro(renglon(['C9999'], 1500), CLIENTES, facturasDe)).toMatchObject({ estado: 'a_mano', motivo: 'codigo_desconocido' });
  });

  it('sin código: el RFC del ordenante, si identifica a una sola cuenta', () => {
    const p = proponerCobro(renglon(['SPEI RECIBIDO'], 1500, RFC_A), CLIENTES, facturasDe);
    expect(p).toMatchObject({ estado: 'lista', sucursal: '06', cliente: 'C1001', por: 'rfc', evidencia: RFC_A });
  });

  it('⛔ un RFC con dos cuentas en la misma sucursal no identifica, aunque las dos cuadren', () => {
    expect(proponerCobro(renglon(['SPEI RECIBIDO'], 1500, RFC_B), CLIENTES, facturasDe)).toMatchObject({ estado: 'a_mano', motivo: 'rfc_no_identifica' });
  });

  it('⛔ el RFC genérico no identifica', () => {
    expect(proponerCobro(renglon(['SPEI RECIBIDO'], 999.99, 'XAXX010101000'), CLIENTES, facturasDe)).toMatchObject({ estado: 'a_mano', motivo: 'sin_referencia' });
  });

  it('el código gana sobre el RFC', () => {
    const p = proponerCobro(renglon(['SPEI RECIBIDO C1001'], 999.99, RFC_A), CLIENTES, facturasDe);
    expect(p).toMatchObject({ estado: 'lista', sucursal: '08', por: 'codigo' });
  });

  it('importe no positivo', () => {
    expect(proponerCobro(renglon(['C1001'], 0), CLIENTES, facturasDe)).toMatchObject({ estado: 'a_mano', motivo: 'importe_invalido' });
  });
});

describe('[CAU.1.2] formaDePagoDelRenglon', () => {
  it('efectivo en ventanilla y en practicaja es 01; SPEI y transferencia entre cuentas es 03', () => {
    expect(formaDePagoDelRenglon(['Deposito en Efectivo por 1,234.56 mxn c1001', 'Recibo # 123'])).toBe('01');
    expect(formaDePagoDelRenglon(['DEPOSITO EFECTIVO PRACTIC/******1234 C1001 5678 FOLIO:4321'])).toBe('01');
    expect(formaDePagoDelRenglon(['SPEI RECIBIDO: | INSTITUCION CONTRAPARTE: X'])).toBe('03');
    expect(formaDePagoDelRenglon(['PAGO CUENTA DE TERCERO/ 1234567890 BNET 1234567890 C1001'])).toBe('03');
  });

  it('⛔ lo que no se reconoce, o dice las dos cosas, no se adivina', () => {
    expect(formaDePagoDelRenglon(['ABONO POR DEVOLUCION SUCURSAL: 123 REFERENCIA ALFANÚMERICA: C1001'])).toBeNull();
    expect(formaDePagoDelRenglon(['DEPOSITO EN EFECTIVO SPEI RECIBIDO'])).toBeNull();
    expect(formaDePagoDelRenglon([null, undefined])).toBeNull();
  });

  it('⛔ cliente y factura claros pero sin forma de pago: va a mano, con su cuenta', () => {
    const p = proponerCobro(renglon(['ABONO POR DEVOLUCION REFERENCIA ALFANÚMERICA: C1001'], 999.99), CLIENTES, facturasDe);
    expect(p).toMatchObject({ estado: 'a_mano', motivo: 'forma_de_pago_desconocida', cuentas: [{ sucursal: '08', cliente: 'C1001' }] });
  });

  it('[CAU.1.3] ⛔ la factura exacta no fiscal (U-D-13 o U-D-12) va a mano: el cobro CFDI no la salda', () => {
    for (const doc_code of ['UD1301', 'UD1201', 'UD0501', 'UD4101']) {
      const p = proponerCobro(renglon(['DEPOSITO EFECTIVO PRACTIC/******1234 C1001'], 777), CLIENTES,
        (s, c) => (s === '08' && c === 'C1001' ? [{ ...factura('0000777', 777), doc_code }] : []));
      expect(p).toMatchObject({ estado: 'a_mano', motivo: 'factura_no_fiscal', cuentas: [{ sucursal: '08', cliente: 'C1001' }] });
    }
  });

  it('[CAU.1.3] ⛔ una fiscal y una no fiscal del mismo importe siguen siendo empate: no se escoge la fiscal', () => {
    const p = proponerCobro(renglon(['DEPOSITO EFECTIVO PRACTIC/******1234 C1001'], 777), CLIENTES,
      (s, c) => (s === '08' && c === 'C1001' ? [factura('0000777', 777), { ...factura('0000778', 777), doc_code: 'UD1301' }] : []));
    expect(p).toMatchObject({ estado: 'a_mano', motivo: 'varias_facturas_exactas' });
  });

  it('la propuesta lista lleva la forma de pago', () => {
    const p = proponerCobro(renglon(['DEPOSITO EN EFECTIVO POR 820.50 MXN C1001'], 820.5), CLIENTES, facturasDe);
    expect(p).toMatchObject({ estado: 'lista', forma_pago: '01' });
  });
});

describe('[CAU.3.2] referenciaDePago (D11: MD + sucursal + código)', () => {
  it('ida y vuelta: lo que se imprime se lee con su sucursal, también dentro del texto del banco', () => {
    for (const [suc, cod] of [['06', 'c1001'], ['08', '25025'], ['01', 'AB123'], ['03', '99']]) {
      const ref = referenciaDePago(suc, cod);
      expect(ref).toBe(`MD${suc}${cod.toUpperCase()}`);
      for (const texto of [ref, `Deposito en Efectivo por 1.00 mxn ${ref}`, `CONCEPTO DEL PAGO: ${ref} FULANA`, `PAGO ${ref?.toLowerCase()}`]) {
        expect(leerCodigosDeCliente([texto])).toEqual([{ codigo: cod.toUpperCase(), sucursal: suc, texto: ref }]);
      }
    }
  });

  it('tolera el espacio o el guion que mete la practicaja, y no lo cuenta dos veces con el C#### suelto', () => {
    expect(leerCodigosDeCliente(['MD 06 C1001'])).toEqual([{ codigo: 'C1001', sucursal: '06', texto: 'MD 06 C1001' }]);
    expect(leerCodigosDeCliente(['MD-08-25025 C1001'])).toHaveLength(2);
    expect(leerCodigosDeCliente(['MD06C1001 C1001'])).toHaveLength(1);
  });

  it('⛔ un número suelto nunca es un cliente: sin la marca MD no se lee', () => {
    expect(leerCodigosDeCliente(['RECIBO # 0825025 FOLIO:25025 0625025'])).toEqual([]);
    expect(leerCodigosDeCliente(['CMD0825025', 'MD08250251234567'])).toEqual([]);
  });

  it('⛔ no inventa una referencia de lo que no cabe', () => {
    expect(referenciaDePago('6', 'C1001')).toBeNull();
    expect(referenciaDePago('06', 'C1234567')).toBeNull();
    expect(referenciaDePago('06', 'ABCD 99')).toBeNull();
    expect(referenciaDePago('06', '99-99')).toBeNull();
  });

  it('una referencia MD de código numérico llega a una propuesta lista', () => {
    const clientes = [...CLIENTES, { sucursal: '08', codigo: '25025' }];
    const p = proponerCobro(renglon(['Deposito en Efectivo por 700.00 mxn MD0825025'], 700), clientes,
      (s, c) => (s === '08' && c === '25025' ? [factura('0000777', 700)] : facturasDe(s, c)));
    expect(p).toMatchObject({ estado: 'lista', sucursal: '08', cliente: '25025', por: 'codigo', evidencia: 'MD0825025', forma_pago: '01' });
  });
});
