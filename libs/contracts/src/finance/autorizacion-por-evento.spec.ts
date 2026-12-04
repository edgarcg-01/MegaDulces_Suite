/**
 * `[GP.A.3.a]` Pruebas de `planearPasada`, la pieza pura del carril por evento.
 *
 * Cada guarda tiene su **control negativo**: se comprueba que el plan dice que NO cuando debe decir que
 * no, no sólo que dice que sí cuando debe decir que sí (regla del repo: un gate sin prueba negativa es
 * una intención).
 */

import { planearPasada } from './autorizacion-por-evento.contract';
import type { CarrilDeSucursal } from './autorizacion-por-evento.contract';
import type {
  BandejaAutorizacion, MotivoAutorizacion, PedidoPorAutorizar, ResultadoAutorizacion,
} from './autorizacion-pedido.contract';

const res = (motivos: MotivoAutorizacion[], resto = 0): ResultadoAutorizacion => ({
  decision: motivos.length ? 'bandeja' : 'autorizar',
  bloqueado: false,
  motivos,
  numeros: {
    limite: 50_000, comprometido: 10_000, excedente: null, vencido_fuera_de_gracia: 0,
    dias_vencido_max: null, resto_ignorado: resto, dias_sin_movimiento: 0,
  },
  cubierto_por_saldo_a_favor: false,
});

const ped = (
  folio: string,
  opciones: Partial<PedidoPorAutorizar> & { motivos?: MotivoAutorizacion[]; resto?: number } = {},
): PedidoPorAutorizar => {
  const { motivos = [], resto = 0, ...resto_opciones } = opciones;
  return {
    sucursal: '08', sucursal_nombre: 'Morelia Abastos', serie: 1, folio, fecha: '2026-12-02',
    dias_esperando: 1, cliente: 'C' + folio, cliente_nombre: 'CLIENTE ' + folio, es_contado: false,
    ruta_vecinal: false, importe: 5_000, resultado: res(motivos, resto), limite: 50_000, plazo_dias: 15,
    por_cobrar_kepler: 5_000, saldo_cartera: 5_000, otros_pedidos: 0, otros_pedidos_detalle: [],
    pago: { facturas_pagadas: 9, mediana_dias: 14, a_tiempo: 8, peor_atraso: 3 }, decision: null,
    ...resto_opciones,
  };
};

const bandeja = (b: Partial<BandejaAutorizacion> = {}): BandejaAutorizacion => ({
  hoy: '2026-12-03',
  freshness: { data_as_of: '2026-12-03T18:00:00Z', age_minutes: 2, status: 'fresh' } as BandejaAutorizacion['freshness'],
  parametros: { graciaDias: 15, pedidoViejoDias: 2, abiertosHorizonteDias: 30, frescuraMaxMin: 15, origen: 'propuesta' },
  pendientes: [], aparte: [], contado: [], decididos: [],
  sucursales_encendidas: ['08'], sucursales_automaticas: ['08'], autorizados_hoy: 0,
  ...b,
});

const carril = (c: Partial<CarrilDeSucursal> = {}): CarrilDeSucursal =>
  ({ sucursal: '08', encendida: true, tope_dia: 5, ...c });

describe('[GP.A.3.a] planearPasada — el plan de una pasada del carril', () => {
  it('lo que la regla manda autorizar entra al plan, hasta el tope', () => {
    const p = planearPasada(bandeja({ pendientes: [ped('1'), ped('2')] }), carril());
    expect(p.puede_automatico).toBe(true);
    expect(p.autorizar.map((x) => x.folio)).toEqual(['1', '2']);
    expect(p.aplazados).toBe(0);
    expect(p.motivo).toBeNull();
  });

  it('⛔ el tope del día RECORTA, y lo que no cabe se DICE (no se pierde en silencio)', () => {
    const b = bandeja({ pendientes: [ped('1'), ped('2'), ped('3')], autorizados_hoy: 1 });
    const p = planearPasada(b, carril({ tope_dia: 2 }));
    expect(p.cupo).toBe(1);
    expect(p.autorizar).toHaveLength(1);
    expect(p.aplazados).toBe(2);
  });

  it('⛔ el recorte deja los que llevan MÁS esperando, no los que acaban de llegar', () => {
    const b = bandeja({
      pendientes: [ped('nuevo', { dias_esperando: 0 }), ped('viejo', { dias_esperando: 2 })],
    });
    const p = planearPasada(b, carril({ tope_dia: 1 }));
    expect(p.autorizar.map((x) => x.folio)).toEqual(['viejo']);
  });

  it('⛔ con el tope ya consumido no autoriza nada, y lo dice', () => {
    const b = bandeja({ pendientes: [ped('1')], autorizados_hoy: 5 });
    const p = planearPasada(b, carril({ tope_dia: 5 }));
    expect(p.cupo).toBe(0);
    expect(p.autorizar).toEqual([]);
    expect(p.motivo).toContain('tope del día');
  });

  it('[D-A16] encendida SIN tope autoriza: el cupo es «todos los que mandan autorizar»', () => {
    const b = bandeja({ pendientes: [ped('1'), ped('2')] });
    const p = planearPasada(b, carril({ tope_dia: null }));
    expect(p.puede_automatico).toBe(true);
    expect(p.cupo).toBe(2);
    expect(p.autorizar.length).toBe(2);
    expect(p.aplazados).toBe(0);
    expect(p.motivo).toBeNull();
  });

  it('[D-A16] sin tope, lo ya autorizado hoy no recorta nada', () => {
    const b = bandeja({ pendientes: [ped('1')], autorizados_hoy: 999 });
    const p = planearPasada(b, carril({ tope_dia: null }));
    expect(p.autorizar.length).toBe(1);
  });


  it('⛔ CONTROL NEGATIVO de D-A16: sin tope y sin ninguno que mande autorizar, el motivo NO es el del tope', () => {
    // `cupo === 0` sin tope significa «no había ninguno», no «se agotó el cupo»: confundirlos haría que la
    // pantalla culpara a un tope que no existe.
    const b = bandeja({ pendientes: [] });
    const p = planearPasada(b, carril({ tope_dia: null }));
    expect(p.cupo).toBe(0);
    expect(p.motivo).not.toContain('tope del día');
  });

  it('⛔ CONTROL NEGATIVO: con el carril apagado no autoriza nada', () => {
    const b = bandeja({ pendientes: [ped('1')], sucursales_encendidas: [], sucursales_automaticas: [] });
    const p = planearPasada(b, carril({ encendida: false, tope_dia: null }));
    expect(p.autorizar).toEqual([]);
    expect(p.motivo).toContain('apagada');
  });

  it('⛔ si el interruptor y la bandeja NO están de acuerdo, no autoriza y lo declara', () => {
    // El interruptor dice que sí puede; la bandeja (que es lo que vio la regla) dice que no.
    const b = bandeja({ pendientes: [ped('1')], sucursales_automaticas: [] });
    const p = planearPasada(b, carril({ tope_dia: 5 }));
    expect(p.desacuerdo_carril).toContain('lo contrario');
    expect(p.autorizar).toEqual([]);
    expect(p.motivo).toContain('no autorizo nada');
  });

  it('control positivo del desacuerdo: cuando coinciden, no se declara ninguno', () => {
    const p = planearPasada(bandeja({ pendientes: [ped('1')] }), carril());
    expect(p.desacuerdo_carril).toBeNull();
  });
});

describe('[GP.A.3.a] el saneo: la tolerancia de la Suite es la señal de que falta cerrar en Kepler', () => {
  it('un pedido cuyo resto la regla IGNORÓ pone a su cliente en la lista de saneo', () => {
    const b = bandeja({ pendientes: [ped('1', { resto: 0.37, cliente: 'C100' })] });
    const p = planearPasada(b, carril());
    expect(p.sanear).toHaveLength(1);
    expect(p.sanear[0]).toMatchObject({ sucursal: '08', cliente: 'C100', pesos: 0.37, pedidos: 1 });
  });

  it('⛔ CONTROL NEGATIVO: sin resto ignorado, no hay nada que sanear', () => {
    const p = planearPasada(bandeja({ pendientes: [ped('1', { resto: 0 })] }), carril());
    expect(p.sanear).toEqual([]);
  });

  it('⛔ el mismo cliente con VARIOS pedidos se cuenta UNA vez, y no se suman sus centavos dos veces', () => {
    // Los dos pedidos traen el mismo perdón porque son las mismas facturas del mismo cliente.
    const b = bandeja({
      pendientes: [ped('1', { resto: 0.37, cliente: 'C100' }), ped('2', { resto: 0.37, cliente: 'C100' })],
    });
    const p = planearPasada(b, carril());
    expect(p.sanear).toHaveLength(1);
    expect(p.sanear[0].pesos).toBe(0.37);
    expect(p.sanear[0].pedidos).toBe(2);
  });

  it('⭐ el saneo NO depende del tope ni del automático: cerrar un resto es correcto por sí mismo', () => {
    const b = bandeja({
      pendientes: [ped('1', { resto: 2.5, cliente: 'C100' })],
      sucursales_encendidas: [], sucursales_automaticas: [],
    });
    const p = planearPasada(b, carril({ encendida: false, tope_dia: null }));
    expect(p.puede_automatico).toBe(false);
    expect(p.autorizar).toEqual([]);
    expect(p.sanear).toHaveLength(1);
    expect(p.motivo).toBeNull(); // hay trabajo: sanear
  });

  it('los de CONTADO también entran al saneo y al automático; los de «aparte» NUNCA', () => {
    const b = bandeja({
      contado: [ped('c1', { es_contado: true, cliente: 'CONTADO' })],
      aparte: [ped('v1', { motivos: [{ condicion: 7, texto: 'lleva 90 días sin movimiento' }], resto: 9 })],
    });
    const p = planearPasada(b, carril());
    expect(p.autorizar.map((x) => x.folio)).toEqual(['c1']);
    expect(p.sanear).toEqual([]); // el de «aparte» no aporta saneo: no es trabajo del día
  });
});

describe('[GP.A.3.a] lo que queda para una persona', () => {
  it('cuenta los que la regla NO manda autorizar, y no los mezcla con los aplazados por tope', () => {
    const b = bandeja({
      pendientes: [
        ped('1'),
        ped('2', { motivos: [{ condicion: 2, texto: 'excede $500.00 su límite' }] }),
        ped('3', { motivos: [{ condicion: 3, texto: 'tiene $12,300.00 vencidos desde hace 62 días' }] }),
      ],
    });
    const p = planearPasada(b, carril({ tope_dia: 5 }));
    expect(p.autorizar).toHaveLength(1);
    expect(p.esperan_persona).toBe(2);
    expect(p.aplazados).toBe(0);
  });

  it('⛔ una pasada sobre una sucursal sin pedidos no inventa trabajo', () => {
    const p = planearPasada(bandeja(), carril());
    expect(p.autorizar).toEqual([]);
    expect(p.sanear).toEqual([]);
    expect(p.motivo).toContain('no hay pedidos');
  });

  it('⛔ los pedidos de OTRA sucursal no entran en el plan de ésta', () => {
    const b = bandeja({ pendientes: [ped('1'), ped('otro', { sucursal: '01' })] });
    const p = planearPasada(b, carril({ sucursal: '08' }));
    expect(p.autorizar.map((x) => x.folio)).toEqual(['1']);
    expect(p.esperan_persona).toBe(0);
  });
});
