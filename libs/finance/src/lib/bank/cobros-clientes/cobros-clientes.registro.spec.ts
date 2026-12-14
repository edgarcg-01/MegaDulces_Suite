import type { CobroClienteDto, CobrosClientesDto, RegistroDeLaSuiteDto } from '@megadulces/contracts';

import { conRegistro } from './cobros-clientes.armado';
import { CobroClienteKeplerAdapter } from './registrar-cobro.kepler';

/** `[CAU.1.3]` Qué depósito se puede registrar desde la bandeja, y qué lo impide. Datos inventados. */

const renglon = (o: Partial<CobroClienteDto>): CobroClienteDto => ({
  renglon_banco: 'L', fecha_banco: '2026-12-13', importe: 1160, evidencia: 'MD06C1001', estado: 'lista', motivo: null, por: 'codigo',
  sucursal: '06', cliente: 'C1001', cliente_nombre: 'ABARROTES', cuentas: [], factura: { folio: '0000951', fecha: '2026-12-01', saldo: 1160 },
  forma_pago: '01', testigo: 'sin_cobro', cobro_kepler: null, registro: null, registrable: false, bloqueo: null, ...o,
});
const bandeja = (renglones: CobroClienteDto[]): CobrosClientesDto => ({
  desde: '2026-12-01', hasta: '2026-12-14', depositos: renglones.length, renglones, registro_activo: [],
  resumen: { listas: 0, a_mano: {}, testigo: { coincide: 0, otra_factura: 0, otro_cliente: 0, sin_cobro: 0 } }, cartera_al: null,
});
const MEDIDAS = new Set(['01']);
const de = (r: CobrosClientesDto, k: string) => r.renglones.find((x) => x.renglon_banco === k);

describe('conRegistro', () => {
  it('registrable: lista, Kepler sin cobro, efectivo y la sucursal activa', () => {
    const r = conRegistro(bandeja([renglon({ renglon_banco: 'A' })]), new Map(), new Set(['06']), MEDIDAS);
    expect(de(r, 'A')).toMatchObject({ registrable: true, bloqueo: null, registro: null });
    expect(r.registro_activo).toEqual(['06']);
  });

  it('la sucursal inactiva lo bloquea y lo dice', () => {
    const r = conRegistro(bandeja([renglon({ renglon_banco: 'A' })]), new Map(), new Set(), MEDIDAS);
    expect(de(r, 'A')).toMatchObject({ registrable: false, bloqueo: 'sucursal_inactiva' });
  });

  it('la transferencia (forma sin medir) lo bloquea aunque la sucursal esté activa', () => {
    const r = conRegistro(bandeja([renglon({ renglon_banco: 'A', forma_pago: '03' })]), new Map(), new Set(['06']), MEDIDAS);
    expect(de(r, 'A')).toMatchObject({ registrable: false, bloqueo: 'forma_de_pago' });
  });

  it('lo que Kepler ya tiene, lo que va a mano y lo que la Suite ya registró no se ofrecen ni se bloquean', () => {
    const hecho: RegistroDeLaSuiteDto = { estado: 'escrito', folio: '0000672', nota: 'Cobro 0000672 timbrado' };
    const r = conRegistro(bandeja([
      renglon({ renglon_banco: 'K', testigo: 'coincide' }),
      renglon({ renglon_banco: 'M', estado: 'a_mano', testigo: null, motivo: 'sin_factura_exacta' }),
      renglon({ renglon_banco: 'S' }),
    ]), new Map([['S', hecho]]), new Set(['06']), MEDIDAS);
    for (const k of ['K', 'M', 'S']) expect(de(r, k)).toMatchObject({ registrable: false, bloqueo: null });
    expect(de(r, 'S')?.registro).toEqual(hecho);
  });

  it('un rechazo o una duda de la Suite se puede volver a intentar', () => {
    const r = conRegistro(bandeja([renglon({ renglon_banco: 'R' }), renglon({ renglon_banco: 'D' })]),
      new Map<string, RegistroDeLaSuiteDto>([['R', { estado: 'rechazado', folio: null, nota: 'Factura saldada' }], ['D', { estado: 'en_duda', folio: null, nota: null }]]),
      new Set(['06']), MEDIDAS);
    expect([de(r, 'R')?.registrable, de(r, 'D')?.registrable]).toEqual([true, true]);
  });
});

describe('CobroClienteKeplerAdapter.encendidas', () => {
  const sesion = { KEPLER_COBRO_USUARIO: 'u', KEPLER_COBRO_CONTRASENA: 'p', KEPLER_COBRO_ROL: 'r', KEPLER_COBRO_NOMBRE: 'n' };
  const con = (env: Record<string, string>) => new (class extends CobroClienteKeplerAdapter {
    protected override get env() { return env; }
  })();

  it('todas las sucursales del secreto con su interruptor encendido y su servidor, aunque no tengan depósitos en el periodo', () => {
    const a = con({ ...sesion, KEPLER_COBRO_CFDI_BANCO_ESCRITURA_06: 'encendida', KEPLER_PUSH_URL_06: 'postgres://h6/db',
      KEPLER_COBRO_CFDI_BANCO_ESCRITURA_01: 'encendida', KEPLER_PUSH_URL_01: 'postgres://h1/db' });
    expect(a.encendidas()).toEqual(['01', '06']);
  });

  it('⛔ apagada, sin servidor o sin la sesión completa, no cuenta', () => {
    expect(con({ ...sesion, KEPLER_COBRO_CFDI_BANCO_ESCRITURA_06: 'apagada', KEPLER_PUSH_URL_06: 'postgres://h6/db' }).encendidas()).toEqual([]);
    expect(con({ ...sesion, KEPLER_COBRO_CFDI_BANCO_ESCRITURA_06: 'encendida' }).encendidas()).toEqual([]);
    expect(con({ KEPLER_COBRO_CFDI_BANCO_ESCRITURA_06: 'encendida', KEPLER_PUSH_URL_06: 'postgres://h6/db' }).encendidas()).toEqual([]);
  });
});
