import 'reflect-metadata';
import type { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { CobroClienteDto, CobrosClientesDto, RegistroCobroClienteDto } from '@megadulces/contracts';

import { armarCobrosClientes, candidatosRepartoSinClic, facturasDeLaCuenta, propuestaDelDeposito, repartoAutomatico } from './cobros-clientes.armado';
import type { HechosCobrosClientes } from './cobros-clientes.query';
import { CobrosClientesService } from './cobros-clientes.service';
import { repartirCobro, type EleccionDeReparto } from './propuesta-cobro';
import { CobroClienteKeplerAdapter, repartoSinClicEncendido } from './registrar-cobro.kepler';

/**
 * `[CAU.4.6]` La Suite reparte sola el depósito que no cuadra con una factura (Edgar, 2026-12-18: «hagámoslo en
 * automático»). La regla: la factura que vale exactamente el depósito, o de la más vieja a la más nueva. Y nunca cuando
 * hay algo que decidir: dos cuentas posibles, un intento previo, o un cobro de Kepler de esa cuenta desde 3 días antes
 * del depósito (Crédito pudo capturarlo partido, y repartirlo otra vez aplicaría dos veces el mismo dinero).
 * Datos inventados.
 */
type Factura = HechosCobrosClientes['facturas'][number];
const factura = (folio: string, fecha: string, saldo: number): Factura => ({
  sucursal: '06', cliente: 'C1001', folio, doc_code: 'UD0801', importe: saldo, saldo, fecha, vencimiento: null, aplicaciones: [], metodo_pago: 'PPD',
});
const hechos = (importe: number, facturas: Factura[], cobros: HechosCobrosClientes['cobros'] = []): HechosCobrosClientes => ({
  depositos: [{ line_key: 'M1', fecha: '2026-12-08', importe, textos: ['SPEI RECIBIDO MD06C1001'] }],
  clientes: [{ sucursal: '06', codigo: 'C1001' }],
  facturas,
  cobros,
  cartera_al: '2026-12-14T08:00',
});
const ACTIVAS = new Set(['06']);
const FORMAS = new Set(['01', '03']);
const renglon = (h: HechosCobrosClientes) => armarCobrosClientes(h, '2026-12-08', '2026-12-08').renglones.find((x) => x.renglon_banco === 'M1')!;
const textos = (h: HechosCobrosClientes) => new Map(h.depositos.map((d) => [d.line_key, d.textos]));
const reparte = (h: HechosCobrosClientes, x = renglon(h)) => repartoAutomatico(x, h, textos(h), ACTIVAS, FORMAS);
const DOS = [factura('0000951', '2026-12-01', 1500), factura('0000960', '2026-12-02', 900)];

describe('[CAU.4.6] el reparto que hace la Suite sola', () => {
  it('de la factura más vieja a la más nueva; la última, en parte', () => {
    const h = hechos(1800, DOS);
    expect(renglon(h)).toMatchObject({ estado: 'a_mano', motivo: 'sin_factura_exacta' });
    expect(reparte(h)).toEqual({ sucursal: '06', cliente: 'C1001', facturas: [{ docto: 'UD0801-0000951', monto: 1500 }, { docto: 'UD0801-0000960', monto: 300 }] });
  });

  it('si dos facturas valen exactamente el depósito, paga la más vieja de ellas', () => {
    const h = hechos(640, [factura('0000970', '2026-12-03', 640), factura('0000951', '2026-12-01', 1500), factura('0000965', '2026-12-02', 640)]);
    expect(renglon(h).motivo).toBe('varias_facturas_exactas');
    expect(reparte(h)?.facturas).toEqual([{ docto: 'UD0801-0000965', monto: 640 }]);
  });

  it('lo que escoge pasa la misma revisión del servidor que el reparto de una persona', () => {
    const h = hechos(1800, DOS);
    const r = repartirCobro(propuestaDelDeposito(h, 'M1')!, h.depositos[0].textos, reparte(h)!, facturasDeLaCuenta(h, '06', 'C1001'));
    expect(r.ok).toBe(true);
  });

  it('no reparte si Kepler tiene CUALQUIER cobro de esa cuenta desde 3 días antes: Crédito pudo capturarlo partido', () => {
    const cobro = { sucursal: '06', folio: '0000700', cliente: 'C1001', total: 1000, fecha_pago: '2026-12-06', forma_pago: '03', facturas: ['0000951'] };
    expect(reparte(hechos(1800, DOS, [cobro]))).toBeNull();
    // Uno de antes de esa ventana no lo frena.
    expect(reparte(hechos(1800, DOS, [{ ...cobro, fecha_pago: '2026-12-04' }]))).not.toBeNull();
  });

  it('no reparte si el depósito apunta a dos cuentas con algo por cobrar: el dinero puede ser de cualquiera', () => {
    const h = hechos(1800, [...DOS, { ...factura('0000400', '2026-11-20', 300), sucursal: '01', doc_code: 'UD1201' }]);
    const x = renglon(h);
    const dos = { ...x, cuentas: [...x.cuentas, { ...x.cuentas[0], sucursal: '01' }] };
    expect(repartoAutomatico(dos, h, textos(h), new Set(['01', '06']), FORMAS)).toBeNull();
  });

  it('el mismo código en las nueve sucursales: reparte en la única cuenta que tiene algo por cobrar', () => {
    const SUC = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];
    // Y una remisión vieja con saldo en CEDIS (00), donde la Suite no registra cobros: no vuelve ambiguo el depósito.
    const cedis = { ...factura('0000123', '2026-09-10', 700), sucursal: '00', doc_code: 'UD1301' };
    const h: HechosCobrosClientes = {
      ...hechos(1800, [...DOS, cedis]),
      depositos: [{ line_key: 'M1', fecha: '2026-12-08', importe: 1800, textos: ['SPEI RECIBIDO C1001'] }],
      clientes: SUC.map((s) => ({ sucursal: s, codigo: 'C1001' })),
    };
    const x = renglon(h);
    expect(x.cuentas).toHaveLength(9);
    expect(repartoAutomatico(x, h, textos(h), new Set(SUC.slice(1)), FORMAS)).toEqual({
      sucursal: '06', cliente: 'C1001', facturas: [{ docto: 'UD0801-0000951', monto: 1500 }, { docto: 'UD0801-0000960', monto: 300 }],
    });
    // Un cobro reciente en OTRA de esas cuentas también lo frena: el código es el mismo cliente para el banco.
    const cobro = { sucursal: '02', folio: '0000700', cliente: 'C1001', total: 1000, fecha_pago: '2026-12-07', forma_pago: '03', facturas: [] };
    expect(repartoAutomatico(x, { ...h, cobros: [cobro] }, textos(h), new Set(SUC.slice(1)), FORMAS)).toBeNull();
  });

  it('no reparte si el cliente debe una factura timbrada PUE o sin timbre: no lleva complemento y el dinero pudo ser para ella', () => {
    const pue = { ...factura('0000940', '2026-11-28', 700), metodo_pago: 'PUE' };
    expect(reparte(hechos(1800, [...DOS, pue]))).toBeNull();
    expect(reparte(hechos(1800, [...DOS, { ...pue, metodo_pago: null }]))).toBeNull();
    // Una PUE fechada después del depósito no cuenta: el dinero no pudo ser para ella.
    expect(reparte(hechos(1800, [...DOS, { ...pue, fecha: '2026-12-10' }]))).not.toBeNull();
  });

  it('no reparte lo que la Suite ya intentó: lo rechazado o en duda espera a una persona', () => {
    const h = hechos(1800, DOS);
    const x = renglon(h);
    expect(reparte(h, { ...x, registro: { estado: 'rechazado' } as never })).toBeNull();
  });

  it('no cuenta facturas posteriores al depósito; si las de antes no alcanzan, no reparte', () => {
    const h = hechos(1800, [factura('0000951', '2026-12-01', 1500), factura('0000990', '2026-12-09', 900)]);
    expect(reparte(h)).toBeNull();
  });

  it('una factura del importe exacto pero posterior al depósito no la paga: ese dinero no era para ella', () => {
    const h = hechos(640, [factura('0000951', '2026-12-01', 1500), factura('0000990', '2026-12-09', 640)]);
    expect(renglon(h).estado).toBe('a_mano');
    expect(reparte(h)?.facturas).toEqual([{ docto: 'UD0801-0000951', monto: 640 }]);
  });

  it('sólo en la sucursal con su interruptor de reparto sin clic', () => {
    const h = hechos(1800, DOS);
    const b = armarCobrosClientes(h, '2026-12-08', '2026-12-08').renglones;
    expect(candidatosRepartoSinClic(b, h, ACTIVAS, FORMAS, () => false)).toEqual([]);
    expect(candidatosRepartoSinClic(b, h, ACTIVAS, FORMAS, (s) => s === '06').map((c) => c.renglon)).toEqual(['M1']);
  });
});

const sesion = { KEPLER_COBRO_USUARIO: 'u', KEPLER_COBRO_CONTRASENA: 'p', KEPLER_COBRO_ROL: 'r', KEPLER_COBRO_NOMBRE: 'n' };
const adaptador = (env: Record<string, string>) => new (class extends CobroClienteKeplerAdapter {
  protected override get env() { return env; }
})();
const sinClic06 = {
  ...sesion, KEPLER_COBRO_CFDI_BANCO_ESCRITURA_06: 'encendida', KEPLER_PUSH_URL_06: 'postgres://h6/db',
  KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_06: 'encendida', KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA: '2',
};
const listo = (renglon_banco: string): CobroClienteDto => ({
  renglon_banco, fecha_banco: '2026-12-10', importe: 100, evidencia: 'C1010', estado: 'lista', motivo: null, por: 'codigo',
  sucursal: '06', cliente: 'C1010', cliente_nombre: null, cuentas: [{ sucursal: '06', cliente: 'C1010', nombre: null }],
  factura: { folio: '0000001', fecha: '2026-12-01', saldo: 100 }, forma_pago: '01', testigo: 'sin_cobro', cobro_kepler: null,
  registro: null, registrable: true, bloqueo: null,
});
const ELECCION: EleccionDeReparto = { sucursal: '06', cliente: 'C1001', facturas: [{ docto: 'UD0801-0000951', monto: 1500 }] };

describe('[CAU.4.6] el interruptor y la pasada sin clic', () => {
  it('el reparto sin clic sólo con «encendida» por sucursal, y además del sin clic de esa sucursal', () => {
    expect(repartoSinClicEncendido('06', { KEPLER_COBRO_CFDI_BANCO_REPARTO_SIN_CLIC_06: 'encendida' }).ok).toBe(true);
    expect(repartoSinClicEncendido('06', { KEPLER_COBRO_CFDI_BANCO_REPARTO_SIN_CLIC_08: 'encendida' }).ok).toBe(false);
    expect(adaptador({ ...sinClic06, KEPLER_COBRO_CFDI_BANCO_REPARTO_SIN_CLIC_06: 'encendida' }).repartoSinClic('06')).toBe(true);
    expect(adaptador({ ...sinClic06 }).repartoSinClic('06')).toBe(false);
    const { KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_06: _, ...sinElSinClic } = sinClic06;
    expect(adaptador({ ...sinElSinClic, KEPLER_COBRO_CFDI_BANCO_REPARTO_SIN_CLIC_06: 'encendida' }).repartoSinClic('06')).toBe(false);
  });

  const servicio = (env: Record<string, string>, repartos: Array<{ renglon: string; eleccion: EleccionDeReparto }>) => {
    const llamadas: Array<{ key: string; origen?: string; reparto?: EleccionDeReparto | null }> = [];
    const svc = new (class extends CobrosClientesService {
      override async bandeja(): Promise<CobrosClientesDto> { return { renglones: [listo('A')] } as CobrosClientesDto; }
      protected override async repartosSinClic() { return repartos; }
      override async registrar(key: string, _e: boolean, origen?: 'clic' | 'sin_clic', reparto?: EleccionDeReparto | null): Promise<RegistroCobroClienteDto> {
        llamadas.push({ key, origen, reparto }); return { estado: 'escrito', folio: 'F', uuid: null, motivo: null };
      }
      protected override async intentosSinClicDeHoy(): Promise<number> { return 0; }
    })({} as TenantKnexService, {} as TenantContextService, adaptador(env));
    return { svc, llamadas };
  };

  it('después de lo que cuadra, el reparto va al mismo motor con su elección, sin clic', async () => {
    const { svc, llamadas } = servicio(sinClic06, [{ renglon: 'R', eleccion: ELECCION }]);
    const r = await svc.pasadaSinClic();
    expect(llamadas).toEqual([{ key: 'A', origen: 'sin_clic', reparto: undefined }, { key: 'R', origen: 'sin_clic', reparto: ELECCION }]);
    expect(r.cuenta).toEqual({ escrito: 1, 'reparto escrito': 1 });
  });

  it('comparte el tope del día: con tope 2, el tercero se queda para mañana o para Crédito', async () => {
    const { svc, llamadas } = servicio(sinClic06, [{ renglon: 'R', eleccion: ELECCION }, { renglon: 'S', eleccion: ELECCION }]);
    const r = await svc.pasadaSinClic();
    expect(llamadas.map((l) => l.key)).toEqual(['A', 'R']);
    expect(r.cuenta['tope']).toBe(1);
  });
});
