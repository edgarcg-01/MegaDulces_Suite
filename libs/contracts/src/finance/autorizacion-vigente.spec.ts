import { PARAMETROS_PROPUESTOS, decidirAutorizacion, type EntradaAutorizacion, type PedidoPorAutorizar } from './autorizacion-pedido.contract';
import {
  TOPES_VIGENTE_FIRMADOS,
  evaluarVigente,
  fotoDeLaBitacora,
  fotoDelPedido,
  type AutorizacionPrevia,
  type FotoActualVigente,
} from './autorizacion-vigente.contract';

/**
 * `[CAU.8.10]` La autorización vigente (FASE_CAU §8.10, D-H1 y D-H2). La base es un pedido que pasa: un cliente al
 * que se le autorizó ayer algo igual. Cada tope lleva su caso en el borde (pasa) y su caso que lo rompe.
 */
const HOY = '2026-12-29';
const actual = (o: Partial<FotoActualVigente> = {}): FotoActualVigente => ({
  importe: 1_000, deuda: 5_000, vencido: 2_000, atraso: 40, bloqueado: false, fresco: true, deudaConocida: true, ...o,
});
const previa = (o: Partial<AutorizacionPrevia> = {}): AutorizacionPrevia => ({
  fecha: '2026-12-28', importe: 1_000, deuda: 5_000, vencido: 2_000, atraso: 40, ...o,
});
const pasa = (a: FotoActualVigente, p: AutorizacionPrevia[] = [previa()]) => evaluarVigente(a, p, HOY);

describe('[CAU.8.10] evaluarVigente', () => {
  it('igual a lo que se le autorizó ayer → pasaría, sin razones', () => {
    expect(pasa(actual())).toEqual({ pasaria: true, razones: [], foto: { importe: 1_000, deuda: 5_000, vencido: 2_000, atraso: 40 } });
  });

  it('los topes son los firmados', () => {
    expect(TOPES_VIGENTE_FIRMADOS).toMatchObject({ recienteDias: 7, historialDias: 30, factorPedido: 1.2, factorDeuda: 1.1, atrasoMaximoDias: 120 });
  });

  it('pedido: 1.2 veces el más grande pasa; un centavo más, no', () => {
    expect(pasa(actual({ importe: 1_200 })).pasaria).toBe(true);
    const r = pasa(actual({ importe: 1_200.01 }));
    expect(r.pasaria).toBe(false);
    expect(r.razones).toEqual(['este pedido es más de 1.2 veces el más grande que se le autorizó en 30 días']);
  });

  it('deuda: 1.1 veces la más alta pasa; un centavo más, no', () => {
    expect(pasa(actual({ deuda: 5_500 })).pasaria).toBe(true);
    expect(pasa(actual({ deuda: 5_500.01 })).razones).toEqual(['con este pedido debe más de 1.1 veces lo más alto que se le autorizó en 30 días']);
  });

  it('vencido: 1.1 veces el más alto más un peso pasa; un centavo más, no', () => {
    expect(pasa(actual({ vencido: 2_201 })).pasaria).toBe(true);
    expect(pasa(actual({ vencido: 2_201.01 })).razones).toEqual(['su vencido es más de 1.1 veces el más alto que se le autorizó']);
  });

  it('atraso: 7 días más que el más largo pasa; 8, no', () => {
    expect(pasa(actual({ atraso: 47 })).pasaria).toBe(true);
    expect(pasa(actual({ atraso: 48 })).razones).toEqual(['su atraso creció más de 7 días sobre el más largo que se le autorizó']);
  });

  it('D-H2: 120 días pasa; 121, nunca, aunque ya se le haya autorizado con 121', () => {
    expect(pasa(actual({ atraso: 120 }), [previa({ atraso: 120 })]).pasaria).toBe(true);
    const r = pasa(actual({ atraso: 121 }), [previa({ atraso: 121 })]);
    expect(r.pasaria).toBe(false);
    expect(r.razones).toEqual(['tiene más de 120 días de vencido']);
  });

  it('sin autorización en los últimos 7 días → no pasa, aunque haya historial de 30', () => {
    expect(pasa(actual(), [previa({ fecha: '2026-12-22' })]).pasaria).toBe(true); // hace 7 días: aún cuenta
    const r = pasa(actual(), [previa({ fecha: '2026-12-21' })]); // hace 8
    expect(r.pasaria).toBe(false);
    expect(r.razones).toEqual(['nadie le autorizó un pedido en los últimos 7 días']);
    expect(pasa(actual(), []).razones).toEqual(['nadie le autorizó un pedido en los últimos 7 días']);
  });

  it('la de HOY no cuenta como «ya se le aprobó», ni una con fecha que no se entiende', () => {
    expect(pasa(actual(), [previa({ fecha: HOY })]).pasaria).toBe(false);
    expect(pasa(actual(), [previa({ fecha: 'ayer' })]).pasaria).toBe(false);
  });

  it('el máximo sale de los 30 días: una grande de hace 20 días sostiene un pedido grande hoy', () => {
    const p = [previa(), previa({ fecha: '2026-12-09', importe: 3_000, deuda: 9_000 })];
    expect(pasa(actual({ importe: 3_000, deuda: 9_000 }), p).pasaria).toBe(true);
    // la de hace 31 días ya no sostiene nada
    const viejo = [previa(), previa({ fecha: '2026-11-28', importe: 3_000, deuda: 9_000 })];
    expect(pasa(actual({ importe: 3_000, deuda: 9_000 }), viejo).pasaria).toBe(false);
  });

  it('bloqueado, dato viejo, deuda sin leer o vencido sin verificar → nunca pasa', () => {
    expect(pasa(actual({ bloqueado: true })).razones).toContain('está bloqueado en Kepler, o no se pudo leer');
    expect(pasa(actual({ fresco: false })).razones).toContain('el dato del ERP no está fresco');
    expect(pasa(actual({ deudaConocida: false })).razones).toContain('no se pudo leer lo que debe en Kepler o sus otros pedidos');
    expect(pasa(actual({ vencido: null })).razones).toContain('no se pudo verificar su vencido');
  });

  it('vencido nuevo sin una autorización con vencido conocido → no pasa; sin vencido, sí', () => {
    const p = [previa({ vencido: null })];
    expect(pasa(actual({ vencido: 500, atraso: 20 }), p).razones).toEqual(['no hay una autorización con vencido conocido contra la cual comparar']);
    expect(pasa(actual({ vencido: 0, atraso: 0 }), p).pasaria).toBe(true);
  });
});

// La frontera: lo que la regla de autorización escribe es lo que esta regla lee. Si alguien cambia el texto de la
// condición 3, esta prueba se pone roja antes de que la sombra deje de reconocer las autorizaciones viejas.
const entrada = (o: Partial<EntradaAutorizacion> = {}): EntradaAutorizacion => ({
  hoy: HOY,
  pedido: { importe: 1_000, fecha: '2026-12-28' },
  cliente: { nombre: 'ABARROTES UNO', limite: 10_000 },
  por_cobrar_kepler: 4_000,
  pedidos_abiertos: 500,
  facturas: [{ saldo: 1_234.5, importe: 1_234.5, vencimiento: '2026-11-01' }],
  edad_datos_min: 2,
  carril: { encendido: false, autorizados_hoy: 0, tope_dia: null },
  ...o,
});
const pedidoDe = (e: EntradaAutorizacion): PedidoPorAutorizar => ({
  sucursal: '08', sucursal_nombre: 'Morelia Abastos', serie: 1, folio: '1', fecha: e.pedido.fecha, dias_esperando: 1,
  cliente: '100', cliente_nombre: 'ABARROTES UNO', es_contado: false, ruta_vecinal: false, importe: e.pedido.importe,
  resultado: decidirAutorizacion(e, PARAMETROS_PROPUESTOS), limite: 10_000, plazo_dias: 15,
  por_cobrar_kepler: e.por_cobrar_kepler, saldo_cartera: null, otros_pedidos: e.pedidos_abiertos, otros_pedidos_detalle: [],
  pago: { facturas_pagadas: 0, mediana_dias: null, a_tiempo: null, peor_atraso: null }, decision: null,
});

describe('[CAU.8.10] fotoDelPedido y fotoDeLaBitacora', () => {
  it('del pedido de la bandeja: deuda = por cobrar + otros + este; el vencido y su atraso, de la regla', () => {
    const p = pedidoDe(entrada());
    const f = fotoDelPedido(p);
    expect(f).toMatchObject({ importe: 1_000, deuda: 5_500, bloqueado: false, fresco: true, deudaConocida: true });
    expect(f.vencido).toBe(1_234.5);
    expect(f.atraso).toBe(p.resultado.numeros.dias_vencido_max);
    expect(f.atraso).toBeGreaterThan(15);
  });

  it('sin vencido → vencido 0 y atraso 0', () => {
    const f = fotoDelPedido(pedidoDe(entrada({ facturas: [{ saldo: 1_000, importe: 1_000, vencimiento: '2027-01-15' }] })));
    expect(f).toMatchObject({ vencido: 0, atraso: 0 });
  });

  it('el texto que escribe la regla se lee de vuelta igual (lo viejo de la bitácora no trae foto)', () => {
    const p = pedidoDe(entrada());
    const regla = {
      motivos: p.resultado.motivos,
      numeros: { importe: 1_000, por_cobrar_kepler: 4_000, otros_pedidos: 500 },
    };
    expect(fotoDeLaBitacora(regla)).toEqual({ importe: 1_000, deuda: 5_500, vencido: 1_234.5, atraso: fotoDelPedido(p).atraso });
  });

  it('con miles: «$12,345.60» se lee 12345.6', () => {
    const regla = { motivos: [{ condicion: 3, texto: 'tiene $12,345.60 vencidos desde hace 95 días' }], numeros: { importe: 10 } };
    expect(fotoDeLaBitacora(regla)).toEqual({ importe: 10, deuda: 10, vencido: 12_345.6, atraso: 95 });
  });

  it('la foto guardada desde R1 gana sobre la reconstrucción', () => {
    const foto = { importe: 7, deuda: 8, vencido: 9, atraso: 10 };
    expect(fotoDeLaBitacora({ vigente: { foto }, numeros: { importe: 1 } })).toEqual(foto);
  });

  it('lo que no se entiende no cuenta: sin números → null; vencido sin verificar → vencido null', () => {
    expect(fotoDeLaBitacora(null)).toBeNull();
    expect(fotoDeLaBitacora({ motivos: [] })).toBeNull();
    const r = fotoDeLaBitacora({ motivos: [{ condicion: 3, texto: 'no pude verificar lo vencido' }], numeros: { importe: 5 } });
    expect(r).toEqual({ importe: 5, deuda: 5, vencido: null, atraso: 0 });
  });
});
