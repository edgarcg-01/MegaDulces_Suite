import 'reflect-metadata';
import type { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { CobroClienteDto, CobrosClientesDto, RegistroCobroClienteDto } from '@megadulces/contracts';

import { CobrosClientesService } from './cobros-clientes.service';
import { candidatosSinClic } from './cobros-clientes.armado';
import { CobrosClientesSinClicAvisoService } from './cobros-clientes-sin-clic.aviso.service';
import { CANAL_COBROS_CLIENTES } from './aviso-cobros-clientes';
import { FinanceBankModule } from '../finance-bank.module';
import { CobroClienteKeplerAdapter, altaSinClicEncendida, topeSinClicPorDia } from './registrar-cobro.kepler';

/**
 * `[CAU.1.7]` Registrar sin clic: al subir el estado de cuenta, los depósitos nuevos pasan por el motor del botón, sólo
 * donde la sucursal tiene su interruptor sin clic Y el de escritura. Nace apagado.
 */
const sesion = { KEPLER_COBRO_USUARIO: 'u', KEPLER_COBRO_CONTRASENA: 'p', KEPLER_COBRO_ROL: 'r', KEPLER_COBRO_NOMBRE: 'n' };
const adaptador = (env: Record<string, string>) => new (class extends CobroClienteKeplerAdapter {
  protected override get env() { return env; }
})();
const escritura06 = { ...sesion, KEPLER_COBRO_CFDI_BANCO_ESCRITURA_06: 'encendida', KEPLER_PUSH_URL_06: 'postgres://h6/db' };

describe('[CAU.1.7] el interruptor sin clic', () => {
  it('sólo «encendida» lo enciende, por sucursal', () => {
    expect(altaSinClicEncendida('06', { KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_06: 'encendida' }).ok).toBe(true);
    expect(altaSinClicEncendida('06', { KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_06: 'si' }).ok).toBe(false);
    expect(altaSinClicEncendida('06', { KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_08: 'encendida' }).ok).toBe(false);
    expect(altaSinClicEncendida('06', {}).ok).toBe(false);
  });

  it('⛔ sin el de escritura (o sin su sesión) no registra solo, aunque el sin clic esté encendido', () => {
    expect(adaptador({ ...escritura06, KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_06: 'encendida' }).sinClic('06')).toBe(true);
    expect(adaptador({ ...escritura06 }).sinClic('06')).toBe(false);
    expect(adaptador({ ...sesion, KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_06: 'encendida', KEPLER_PUSH_URL_06: 'postgres://h6/db' }).sinClic('06')).toBe(false);
  });
});

const renglon = (o: Partial<CobroClienteDto>): CobroClienteDto => ({
  renglon_banco: 'L', fecha_banco: '2026-12-15', importe: 100, evidencia: 'C1010', estado: 'lista', motivo: null, por: 'codigo',
  sucursal: '06', cliente: 'C1010', cliente_nombre: null, cuentas: [{ sucursal: '06', cliente: 'C1010', nombre: null }],
  factura: { folio: '0000001', fecha: '2026-12-01', saldo: 100 }, forma_pago: '01', testigo: 'sin_cobro', cobro_kepler: null,
  registro: null, registrable: true, bloqueo: null, ...o,
});

describe('[CAU.1.7] candidatosSinClic', () => {
  it('sólo lo listo, registrable, que Kepler no tiene, que nadie intentó y de una sucursal sin clic; lo más viejo primero', () => {
    const xs = [
      renglon({ renglon_banco: 'nuevo', fecha_banco: '2026-12-16' }),
      renglon({ renglon_banco: 'viejo', fecha_banco: '2026-12-10' }),
      renglon({ renglon_banco: 'otra-sucursal', sucursal: '08' }),
      renglon({ renglon_banco: 'no-registrable', registrable: false, bloqueo: 'forma_de_pago' }),
      renglon({ renglon_banco: 'ya-en-kepler', testigo: 'coincide' }),
      renglon({ renglon_banco: 'kepler-distinto', testigo: 'otra_factura' }),
      renglon({ renglon_banco: 'rechazado', registro: { estado: 'rechazado', folio: null, nota: 'x' } }),
      renglon({ renglon_banco: 'en-duda', registro: { estado: 'en_duda', folio: null, nota: null } }),
      renglon({ renglon_banco: 'a-mano', estado: 'a_mano', motivo: 'sin_factura_exacta' }),
    ];
    expect(candidatosSinClic(xs, (s) => s === '06')).toEqual(['viejo', 'nuevo']);
  });
});

describe('[CAU.1.7] pasadaSinClic', () => {
  const servicio = (env: Record<string, string>, renglones: CobroClienteDto[], respuesta: (key: string) => RegistroCobroClienteDto | Error, hechosHoy = 0) => {
    const llamadas: Array<[string, boolean, string]> = [];
    const rangos: string[][] = [];
    const svc = new (class extends CobrosClientesService {
      override async bandeja(desde: string, hasta: string): Promise<CobrosClientesDto> {
        rangos.push([desde, hasta]);
        return { renglones } as CobrosClientesDto;
      }
      override async registrar(key: string, ensayo: boolean, origen: 'clic' | 'sin_clic' = 'clic'): Promise<RegistroCobroClienteDto> {
        llamadas.push([key, ensayo, origen]);
        const r = respuesta(key);
        if (r instanceof Error) throw r;
        return r;
      }
      protected override async intentosSinClicDeHoy(): Promise<number> { return hechosHoy; }
    })({} as TenantKnexService, {} as TenantContextService, adaptador(env));
    return { svc, llamadas, rangos };
  };
  const res = (estado: RegistroCobroClienteDto['estado']): RegistroCobroClienteDto => ({ estado, folio: null, uuid: null, motivo: null });

  it('apagado en todas las sucursales: ni lee la bandeja', async () => {
    const { svc, llamadas, rangos } = servicio(escritura06, [renglon({})], () => res('escrito'));
    expect(await svc.pasadaSinClic()).toEqual({ apagado: true, candidatos: 0, cuenta: {} });
    expect([llamadas, rangos]).toEqual([[], []]);
  });

  it('encendido: 7 días, cada candidato por el motor sin ensayo y marcado sin clic; un error no detiene a los demás', async () => {
    const { svc, llamadas, rangos } = servicio({ ...escritura06, KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_06: 'encendida', KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA: '50' },
      [renglon({ renglon_banco: 'A', fecha_banco: '2026-12-10' }), renglon({ renglon_banco: 'B', fecha_banco: '2026-12-11' }), renglon({ renglon_banco: 'C', fecha_banco: '2026-12-12' }), renglon({ renglon_banco: 'D', testigo: 'coincide' })],
      (k) => (k === 'B' ? new Error('Kepler no contestó') : res(k === 'A' ? 'escrito' : 'cedido')));
    expect(await svc.pasadaSinClic()).toEqual({ apagado: false, candidatos: 3, cuenta: { escrito: 1, error: 1, cedido: 1 } });
    expect(llamadas).toEqual([['A', false, 'sin_clic'], ['B', false, 'sin_clic'], ['C', false, 'sin_clic']]);
    const [desde, hasta] = rangos[0];
    expect((Date.parse(hasta) - Date.parse(desde)) / 86_400_000).toBe(7);
  });
});

describe('[CAU.1.8] el tope diario de lo que se registra solo', () => {
  const sinClic06 = { ...escritura06, KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_06: 'encendida' };
  const tres = [renglon({ renglon_banco: 'A', fecha_banco: '2026-12-10' }), renglon({ renglon_banco: 'B', fecha_banco: '2026-12-11' }), renglon({ renglon_banco: 'C', fecha_banco: '2026-12-12' })];
  const servicio = (env: Record<string, string>, hechosHoy: number) => {
    const llamadas: string[] = [];
    const svc = new (class extends CobrosClientesService {
      override async bandeja(): Promise<CobrosClientesDto> { return { renglones: tres } as CobrosClientesDto; }
      override async registrar(key: string): Promise<RegistroCobroClienteDto> { llamadas.push(key); return { estado: 'escrito', folio: 'F', uuid: null, motivo: null }; }
      protected override async intentosSinClicDeHoy(): Promise<number> { return hechosHoy; }
    })({} as TenantKnexService, {} as TenantContextService, adaptador(env));
    return { svc, llamadas };
  };

  it('el tope es un entero del secreto; sin la línea o ilegible es 0', () => {
    expect(topeSinClicPorDia({ KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA: '50' })).toBe(50);
    expect(topeSinClicPorDia({ KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA: ' 7 ' })).toBe(7);
    expect(topeSinClicPorDia({ KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA: 'cincuenta' })).toBe(0);
    expect(topeSinClicPorDia({ KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA: '-5' })).toBe(0);
    expect(topeSinClicPorDia({})).toBe(0);
  });

  it('⛔ sin tope declarado no registra nada solo: todo se queda por registrar', async () => {
    const { svc, llamadas } = servicio(sinClic06, 0);
    expect(await svc.pasadaSinClic()).toEqual({ apagado: false, candidatos: 3, cuenta: { tope: 3 } });
    expect(llamadas).toEqual([]);
  });

  it('lo ya intentado hoy cuenta: con tope 2 y uno hecho, registra sólo el más viejo', async () => {
    const { svc, llamadas } = servicio({ ...sinClic06, KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA: '2' }, 1);
    expect(await svc.pasadaSinClic()).toEqual({ apagado: false, candidatos: 3, cuenta: { tope: 2, escrito: 1 } });
    expect(llamadas).toEqual(['A']);
  });

  it('tope gastado: nada; con lugar de sobra: todos', async () => {
    expect((await servicio({ ...sinClic06, KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA: '50' }, 50).svc.pasadaSinClic()).cuenta).toEqual({ tope: 3 });
    const libre = servicio({ ...sinClic06, KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA: '50' }, 10);
    expect((await libre.svc.pasadaSinClic()).cuenta).toEqual({ escrito: 3 });
    expect(libre.llamadas).toEqual(['A', 'B', 'C']);
  });
});

describe('[CAU.1.7] el oyente sin clic', () => {
  it('está entre los providers del módulo y pide cuatro dependencias', () => {
    expect(Reflect.getMetadata('providers', FinanceBankModule)).toContain(CobrosClientesSinClicAvisoService);
    expect(CobrosClientesSinClicAvisoService.length).toBe(4);
  });

  it('sólo el worker escucha; DISABLE_COBROS_CLIENTES_SIN_CLIC lo apaga entero', () => {
    const anterior = process.env.WORKER;
    const disable = process.env.DISABLE_COBROS_CLIENTES_SIN_CLIC;
    try {
      for (const [worker, apagado, esperado] of [['false', undefined, []], ['true', undefined, [CANAL_COBROS_CLIENTES]], ['true', 'true', []]] as const) {
        process.env.WORKER = worker;
        if (apagado === undefined) delete process.env.DISABLE_COBROS_CLIENTES_SIN_CLIC; else process.env.DISABLE_COBROS_CLIENTES_SIN_CLIC = apagado;
        const escuchar = vi.fn().mockReturnValue(() => undefined);
        const svc = new CobrosClientesSinClicAvisoService({} as never, {} as never, {} as never, { escuchar } as never);
        svc.onModuleInit();
        expect(escuchar.mock.calls.map((c) => c[0])).toEqual(esperado);
        svc.onModuleDestroy();
      }
    } finally {
      if (anterior === undefined) delete process.env.WORKER; else process.env.WORKER = anterior;
      if (disable === undefined) delete process.env.DISABLE_COBROS_CLIENTES_SIN_CLIC; else process.env.DISABLE_COBROS_CLIENTES_SIN_CLIC = disable;
    }
  });
});
