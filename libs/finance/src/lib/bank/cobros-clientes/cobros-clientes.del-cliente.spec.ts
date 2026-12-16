import type { CobroClienteDto } from '@megadulces/contracts';

import { pendientesPorCliente, renglonesDeLaCuenta } from './cobros-clientes.armado';
import { patronDeCodigo } from './cobros-clientes.query';
import { leerCodigosDeCliente } from './propuesta-cobro';

/** `[CAU.1.7]` Los pagos del banco de UN cliente, para su detalle en Crédito. */
const renglon = (o: Partial<CobroClienteDto>): CobroClienteDto => ({
  renglon_banco: 'L1', fecha_banco: '2026-12-15', importe: 1500, evidencia: 'C1010', estado: 'lista', motivo: null, por: 'codigo',
  sucursal: '01', cliente: 'C1010', cliente_nombre: null, cuentas: [{ sucursal: '01', cliente: 'C1010', nombre: null }],
  factura: { folio: '0002587', fecha: '2026-12-01', saldo: 1500 }, forma_pago: '03', testigo: 'sin_cobro', cobro_kepler: null,
  registro: null, registrable: false, bloqueo: null, ...o,
});

describe('[CAU.1.7] renglonesDeLaCuenta', () => {
  it('la propuesta de esa cuenta, y los a mano donde es una de las candidatas', () => {
    const xs = [
      renglon({ renglon_banco: 'suya' }),
      renglon({ renglon_banco: 'candidata', estado: 'a_mano', motivo: 'varias_cuentas', sucursal: null, cliente: null,
        cuentas: [{ sucursal: '06', cliente: 'C1010', nombre: null }, { sucursal: '01', cliente: 'C1010', nombre: null }] }),
      renglon({ renglon_banco: 'otra-sucursal', sucursal: '06', cuentas: [{ sucursal: '06', cliente: 'C1010', nombre: null }] }),
      renglon({ renglon_banco: 'otro-cliente', cliente: 'C1011', cuentas: [{ sucursal: '01', cliente: 'C1011', nombre: null }] }),
    ];
    expect(renglonesDeLaCuenta(xs, '01', 'C1010').map((x) => x.renglon_banco)).toEqual(['suya', 'candidata']);
  });

  it('el código se compara sin espacios y en mayúsculas, como lo compara la propuesta', () => {
    expect(renglonesDeLaCuenta([renglon({ cliente: 'C1010 ', cuentas: [] })], '01', 'c1010')).toHaveLength(1);
  });

  it('⛔ la misma clave en otra sucursal no es esta cuenta', () => {
    expect(renglonesDeLaCuenta([renglon({ sucursal: '08', cuentas: [{ sucursal: '08', cliente: 'C1010', nombre: null }] })], '01', 'C1010')).toEqual([]);
  });
});

describe('[CAU.1.7] patronDeCodigo — el recorte de depósitos no pierde ninguno que la propuesta leería', () => {
  // El texto del banco sin espacios ni guiones, como lo deja la consulta antes del LIKE.
  const plano = (t: string) => t.toUpperCase().replace(/[ -]/g, '');
  const cumple = (patron: string, t: string) => new RegExp(`^${patron.replace(/%/g, '.*').replace(/_/g, '.')}$`, 's').test(plano(t));

  it('cada forma en que la propuesta lee C1010 pasa el recorte', () => {
    for (const t of ['Abono por cobranza Referencia Alfanúmerica: C1010', 'pago c 1010 abarrotes', 'C-1010', '01-C1010', 'MD01C1010', 'MD 01 C1010']) {
      expect(leerCodigosDeCliente([t]).map((c) => c.codigo)).toContain('C1010');
      expect(cumple(patronDeCodigo('C1010'), t)).toBe(true);
    }
  });

  it('un código numérico sólo detrás de MD y su sucursal, como lo lee la propuesta', () => {
    for (const t of ['MD0825025', 'MD 08 25025', 'MD-08-25025']) {
      expect(leerCodigosDeCliente([t]).map((c) => c.codigo)).toContain('25025');
      expect(cumple(patronDeCodigo('25025'), t)).toBe(true);
    }
  });

  it('⛔ un número suelto no es cliente: ni la propuesta lo lee ni el recorte lo trae', () => {
    expect(leerCodigosDeCliente(['FOLIO 25025'])).toEqual([]);
    expect(cumple(patronDeCodigo('25025'), 'FOLIO 25025')).toBe(false);
  });
});

describe('[CAU.1.7] pendientesPorCliente — la línea de Crédito', () => {
  it('cuenta por cliente sólo lo listo que Kepler no tiene igual; lo distinto o a medias se cuenta en «revisar»', () => {
    const xs = [
      renglon({ renglon_banco: 'a', importe: 100, registrable: true }),
      renglon({ renglon_banco: 'b', importe: 50.255, testigo: 'otra_factura' }),
      renglon({ renglon_banco: 'c', importe: 999, testigo: 'coincide' }),
      renglon({ renglon_banco: 'd', importe: 999, registro: { estado: 'escrito', folio: '1', nota: null } }),
      renglon({ renglon_banco: 'e', importe: 999, estado: 'a_mano', motivo: 'sin_factura_exacta' }),
      renglon({ renglon_banco: 'f', importe: 10, registro: { estado: 'en_duda', folio: null, nota: null } }),
      renglon({ renglon_banco: 'g', importe: 7, sucursal: '08', cliente: 'c2035 ', cliente_nombre: 'OTRO' }),
      renglon({ renglon_banco: 'h', importe: 3, sucursal: '08', cliente: 'C2035' }),
    ];
    expect(pendientesPorCliente(xs)).toEqual([
      { sucursal: '01', cliente: 'C1010', cliente_nombre: null, depositos: 3, importe: 160.26, revisar: 2, registrables: 1 },
      { sucursal: '08', cliente: 'c2035', cliente_nombre: 'OTRO', depositos: 2, importe: 10, revisar: 0, registrables: 0 },
    ]);
  });

  it('⛔ lo registrado por la Suite que Kepler tiene DISTINTO sigue pendiente', () => {
    const x = renglon({ testigo: 'otra_forma_de_pago', registro: { estado: 'escrito', folio: '1', nota: null } });
    expect(pendientesPorCliente([x])).toMatchObject([{ depositos: 1, revisar: 1 }]);
  });

  it('sin nada pendiente, vacía', () => {
    expect(pendientesPorCliente([renglon({ testigo: 'coincide' })])).toEqual([]);
  });
});
