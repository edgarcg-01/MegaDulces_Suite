import {
  PARAMETROS_PROPUESTOS,
  clienteBloqueado,
  decidirAutorizacion,
  marcaDeBloqueo,
  type EntradaAutorizacion,
} from './autorizacion-pedido.contract';

/**
 * `[GP.A.1]` La regla de autorización automática de pedidos TELEMARK (anexo EA §3.1). Cada condición
 * lleva su caso que pasa y su caso que falla; la base es un pedido que pasa las siete.
 */
const P = PARAMETROS_PROPUESTOS;
const base = (o: Partial<EntradaAutorizacion> = {}): EntradaAutorizacion => ({
  hoy: '2026-11-20',
  pedido: { importe: 1_000, fecha: '2026-11-19' },
  cliente: { nombre: 'ABARROTES UNO', limite: 10_000 },
  por_cobrar_kepler: 2_000,
  pedidos_abiertos: 500,
  facturas: [{ saldo: 2_000, importe: 2_000, vencimiento: '2026-11-30' }],
  edad_datos_min: 2,
  carril: { encendido: true, autorizados_hoy: 3, tope_dia: 50 },
  ...o,
});

describe('[GP.A.1] decidirAutorizacion', () => {
  it('pasa las siete → autorizar, sin motivos, con los números que vio', () => {
    const r = decidirAutorizacion(base(), P);
    expect(r.decision).toBe('autorizar');
    expect(r.motivos).toEqual([]);
    expect(r.numeros).toMatchObject({ limite: 10_000, comprometido: 3_500, excedente: null, vencido_fuera_de_gracia: 0 });
  });

  it('1 · sin límite (0 o null) → bandeja «sin límite en Kepler»', () => {
    for (const limite of [0, null]) {
      const r = decidirAutorizacion(base({ cliente: { nombre: 'X', limite } }), P);
      expect(r.decision).toBe('bandeja');
      expect(r.motivos).toContainEqual({ condicion: 1, texto: 'sin límite en Kepler' });
    }
  });

  it('2 · saldo + otros pedidos + este pedido sobre el límite → dice cuánto excede', () => {
    const r = decidirAutorizacion(base({ por_cobrar_kepler: 9_000 }), P);
    expect(r.decision).toBe('bandeja');
    expect(r.numeros.excedente).toBe(500);
    expect(r.motivos[0].texto).toBe('excede $500.00 su límite');
  });

  it('2 · justo en el límite pasa (negativo del anterior)', () => {
    expect(decidirAutorizacion(base({ por_cobrar_kepler: 8_500 }), P).decision).toBe('autorizar');
  });

  it('2 · ⛔ saldo u otros pedidos desconocidos NO se dan por cero', () => {
    for (const o of [{ por_cobrar_kepler: null }, { pedidos_abiertos: null }]) {
      const r = decidirAutorizacion(base(o), P);
      expect(r.decision).toBe('bandeja');
      expect(r.motivos).toContainEqual({ condicion: 2, texto: 'no pude verificar el saldo' });
    }
  });

  it('2 · [GP.A.0b] el 00031 de la captura de Zamora Centro: límite 10,000, por cobrar en Kepler 56,702.27 → excede', () => {
    const r = decidirAutorizacion(base({ por_cobrar_kepler: 56_702.27, pedidos_abiertos: 0, pedido: { importe: 6_563.14, fecha: '2026-11-19' } }), P);
    expect(r.decision).toBe('bandeja');
    expect(r.numeros.excedente).toBe(53_265.41);
  });

  it('2 · [GP.A.0b] un por cobrar NEGATIVO (saldo a favor, como el 00007) suma a favor, como en Kepler', () => {
    const r = decidirAutorizacion(base({ por_cobrar_kepler: -7_610.28, pedidos_abiertos: 0, pedido: { importe: 15_000, fecha: '2026-11-19' } }), P);
    expect(r.numeros.comprometido).toBe(7_389.72);
    expect(r.decision).toBe('autorizar');
  });

  it('3 · vencido fuera de la gracia → bandeja con monto y días', () => {
    const r = decidirAutorizacion(base({ facturas: [{ saldo: 12_300, importe: 12_300, vencimiento: '2026-09-19' }], por_cobrar_kepler: 0 }), P);
    expect(r.decision).toBe('bandeja');
    expect(r.motivos[0]).toEqual({ condicion: 3, texto: 'tiene $12,300.00 vencidos desde hace 62 días' });
  });

  it('3 · vencido DENTRO de la gracia no detiene (negativo del anterior)', () => {
    const r = decidirAutorizacion(base({ facturas: [{ saldo: 2_000, importe: 2_000, vencimiento: '2026-11-10' }] }), P);
    expect(r.decision).toBe('autorizar');
  });

  it('3 · ⭐ el cliente que sólo debe centavos de una factura cobrada se autoriza (los 17 de [GP.R.1])', () => {
    const r = decidirAutorizacion(base({ facturas: [{ saldo: 0.37, importe: 15_730.37, vencimiento: '2026-08-01' }] }), P);
    expect(r.decision).toBe('autorizar');
    expect(r.numeros.resto_ignorado).toBe(0.37);
  });

  it('3 · negativo: centavos de una factura que NUNCA tuvo cobro sí cuentan como vencido', () => {
    const r = decidirAutorizacion(base({ facturas: [{ saldo: 0.37, importe: 0.37, vencimiento: '2026-08-01' }] }), P);
    expect(r.decision).toBe('bandeja');
    expect(r.motivos[0].condicion).toBe(3);
  });

  it('3 · ⛔ sin cartera o con factura sin vencimiento → no pude verificar', () => {
    expect(decidirAutorizacion(base({ facturas: null }), P).motivos).toContainEqual({ condicion: 3, texto: 'no pude verificar lo vencido' });
    const r = decidirAutorizacion(base({ facturas: [{ saldo: 50, importe: 50, vencimiento: null }] }), P);
    expect(r.decision).toBe('bandeja');
    expect(r.motivos[0].condicion).toBe(3);
  });

  it('4 · «NO TOCAR» al inicio del nombre → bandeja y bloqueado (no se puede autorizar ni a mano)', () => {
    const r = decidirAutorizacion(base({ cliente: { nombre: '  no tocar abarrotes uno', limite: 10_000 } }), P);
    expect(r.decision).toBe('bandeja');
    expect(r.bloqueado).toBe(true);
  });

  it('4 · negativo: «no tocar» en medio del nombre o «BAJA» en «TRABAJADORES» no bloquean', () => {
    expect(clienteBloqueado('SINDICATO DE TRABAJADORES')).toBe(false);
    expect(clienteBloqueado('ABARROTES NO TOCAR')).toBe(false);
  });

  /**
   * `[GP.A.5]` El caso real que lo destapó (Padre Hidalgo, 2026-11-23): «NO USARRRRRRRRMA. LOURDES ENCINO
   * ALEMAN». GP.A.0c midió «NO TOCAR» y buscó otras ocho palabras, pero **«NO USAR» no estaba entre ellas**:
   * 63 filas más, 40 claves, 3 con límite vivo, que la regla dejaba pasar mientras el panel decía
   * «No está marcado NO TOCAR ✔».
   */
  it('4 · ⭐ «NO USAR» al inicio también bloquea, y el motivo dice CUÁL marca trae', () => {
    expect(clienteBloqueado('NO USARRRRRRRRMA. LOURDES ENCINO ALEMAN')).toBe(true);
    expect(clienteBloqueado('no usar - cliente moroso')).toBe(true);
    const r = decidirAutorizacion(base({ cliente: { nombre: 'NO USARRRRRRRRMA. LOURDES ENCINO ALEMAN', limite: 15_000 } }), P);
    expect(r.bloqueado).toBe(true);
    expect(r.motivos.find((m) => m.condicion === 4)?.texto).toContain('NO USAR');
    expect(marcaDeBloqueo('NO USARRRRRRRR X')).toBe('NO USAR');
    expect(marcaDeBloqueo('NO TOCAR X')).toBe('NO TOCAR');
  });

  it('⛔ negativo: la marca va al INICIO; en medio del nombre no bloquea (el caso «BAJA»/«trabajadores» de GP.A.0c)', () => {
    expect(clienteBloqueado('ABARROTES NO USAR')).toBe(false);
    expect(clienteBloqueado('DULCERIA LA USAR')).toBe(false);
    expect(marcaDeBloqueo('ABARROTES EL SOL')).toBeNull();
    expect(decidirAutorizacion(base({ cliente: { nombre: 'SINDICATO DE TRABAJADORES', limite: 10_000 } }), P).decision).toBe('autorizar');
  });

  it('5 · lectura vieja o de edad desconocida → bandeja', () => {
    expect(decidirAutorizacion(base({ edad_datos_min: 40 }), P).motivos[0]).toEqual({ condicion: 5, texto: 'no pude verificar el saldo: la lectura es de hace 40 min' });
    expect(decidirAutorizacion(base({ edad_datos_min: null }), P).decision).toBe('bandeja');
  });

  it('6 · carril apagado o con el tope alcanzado → bandeja', () => {
    expect(decidirAutorizacion(base({ carril: { encendido: false, autorizados_hoy: 0, tope_dia: 50 } }), P).decision).toBe('bandeja');
    const r = decidirAutorizacion(base({ carril: { encendido: true, autorizados_hoy: 50, tope_dia: 50 } }), P);
    expect(r.motivos[0]).toEqual({ condicion: 6, texto: 'ya se autorizaron 50 hoy: es el tope del día' });
  });

  it('[D-A16] encendida SIN tope autoriza igual: el tope dejó de ser requisito', () => {
    const r = decidirAutorizacion(base({ carril: { encendido: true, autorizados_hoy: 0, tope_dia: null } }), P);
    expect(r.decision).toBe('autorizar');
    expect(r.motivos).toEqual([]);
  });

  it('[D-A16] sin tope NO hay cuenta que agotar: con 999 autorizados hoy sigue autorizando', () => {
    const r = decidirAutorizacion(base({ carril: { encendido: true, autorizados_hoy: 999, tope_dia: null } }), P);
    expect(r.decision).toBe('autorizar');
  });

  it('⛔ CONTROL NEGATIVO de D-A16: un tope CONFIGURADO sigue frenando, y el apagado también', () => {
    // Si estos dos pasaran, «no hay tope» se habría convertido en «no hay freno», que es otra cosa.
    const conTope = decidirAutorizacion(base({ carril: { encendido: true, autorizados_hoy: 3, tope_dia: 3 } }), P);
    expect(conTope.decision).toBe('bandeja');
    expect(conTope.motivos.map((m) => m.condicion)).toEqual([6]);
    const apagada = decidirAutorizacion(base({ carril: { encendido: false, autorizados_hoy: 0, tope_dia: null } }), P);
    expect(apagada.decision).toBe('bandeja');
    expect(apagada.motivos[0]).toEqual({ condicion: 6, texto: 'la autorización automática está apagada en esta sucursal' });
  });

  it('⛔ CONTROL NEGATIVO de D-A16: sin tope NO se perdona ninguna otra condición', () => {
    // «No hay tope mientras haya saldo disponible»: lo segundo lo sostienen las condiciones 1-3, y siguen vivas.
    const sinLimite = decidirAutorizacion(base({ cliente: { nombre: 'X', limite: null }, carril: { encendido: true, autorizados_hoy: 0, tope_dia: null } }), P);
    expect(sinLimite.decision).toBe('bandeja');
    expect(sinLimite.motivos.map((m) => m.condicion)).toContain(1);
  });

  it('7 · pedido viejo → aparte (ni automático ni bandeja), aunque además falle otra', () => {
    const r = decidirAutorizacion(base({ pedido: { importe: 1_000, fecha: '2026-03-25' }, cliente: { nombre: 'X', limite: 0 } }), P);
    expect(r.decision).toBe('aparte');
    expect(r.motivos.map((m) => m.condicion)).toEqual([1, 7]);
  });

  it('7 · el último movimiento manda sobre la fecha del pedido (negativo del anterior)', () => {
    const r = decidirAutorizacion(base({ pedido: { importe: 1_000, fecha: '2026-03-25', ultimo_movimiento: '2026-11-18' } }), P);
    expect(r.decision).toBe('autorizar');
  });

  it('[D-A12] CONTADO sin límite ni por cobrar pasa: las condiciones de crédito no le aplican', () => {
    const r = decidirAutorizacion(base({ cliente: { nombre: 'CONTADO', limite: null, es_contado: true }, por_cobrar_kepler: null, pedidos_abiertos: null, facturas: null }), P);
    expect(r.decision).toBe('autorizar');
    expect(r.motivos).toEqual([]);
  });

  it('[D-A12] negativo: a CONTADO sí le aplican el carril y la antigüedad', () => {
    const r = decidirAutorizacion(base({ cliente: { nombre: 'CONTADO', limite: null, es_contado: true }, por_cobrar_kepler: null, carril: { encendido: false, autorizados_hoy: 0, tope_dia: 50 } }), P);
    expect(r.motivos.map((m) => m.condicion)).toEqual([6]);
    const v = decidirAutorizacion(base({ cliente: { nombre: 'CONTADO', limite: null, es_contado: true }, pedido: { importe: 1, fecha: '2026-05-01' } }), P);
    expect(v.decision).toBe('aparte');
  });

  // ── [D-A15] El saldo a favor que CUBRE el pedido ────────────────────────────────────────────────
  // Edgar, 2026-12-04. Sin límite en Kepler, un cliente que ya puso el dinero quedaba en la bandeja por la
  // condición 1; cubierto el pedido, esa condición no protege nada. Los números salen del caso real medido
  // en prod ese día (un cliente de telemarketing con el saldo a favor en decenas de miles).
  it('[D-A15] el saldo a favor cubre el pedido y el cliente NO tiene límite → autorizar, y se dice por qué', () => {
    const r = decidirAutorizacion(base({
      cliente: { nombre: 'CLIENTE CON SALDO A FAVOR', limite: null },
      por_cobrar_kepler: -41_332.57, pedidos_abiertos: 0, facturas: [],
      pedido: { importe: 29_661.32, fecha: '2026-11-19' },
    }), P);
    expect(r.decision).toBe('autorizar');
    expect(r.motivos).toEqual([]);
    expect(r.cubierto_por_saldo_a_favor).toBe(true);
    expect(r.numeros.comprometido).toBe(-11_671.25);
  });

  it('[D-A15] ⛔ negativo: saldo a favor de CENTAVOS que no cubre el pedido → sigue pidiendo límite', () => {
    // Medido en prod el 2026-12-04: de los 13 clientes de telemarketing con el saldo en negativo en 60 días,
    // 7 lo tenían en CENTAVOS (−$0.01 a −$0.49) con pedidos de hasta $52 mil. «Tiene saldo a favor» no basta.
    const r = decidirAutorizacion(base({
      cliente: { nombre: 'CLIENTE CON CENTAVOS A FAVOR', limite: null },
      por_cobrar_kepler: -0.08, pedidos_abiertos: 0, facturas: [],
      pedido: { importe: 52_041.15, fecha: '2026-11-19' },
    }), P);
    expect(r.decision).toBe('bandeja');
    expect(r.cubierto_por_saldo_a_favor).toBe(false);
    expect(r.motivos).toContainEqual({ condicion: 1, texto: 'sin límite en Kepler' });
  });

  it('[D-A15] ⛔ negativo: sus OTROS pedidos abiertos se comen el saldo a favor → ya no cubre', () => {
    const r = decidirAutorizacion(base({
      cliente: { nombre: 'CLIENTE CON SALDO A FAVOR', limite: null },
      por_cobrar_kepler: -41_332.57, pedidos_abiertos: 30_000, facturas: [],
      pedido: { importe: 29_661.32, fecha: '2026-11-19' },
    }), P);
    expect(r.cubierto_por_saldo_a_favor).toBe(false);
    expect(r.motivos).toContainEqual({ condicion: 1, texto: 'sin límite en Kepler' });
  });

  it('[D-A15] ⛔ negativo: un saldo o unos pedidos abiertos que no se pudieron leer NO cubren nada', () => {
    for (const o of [{ por_cobrar_kepler: null }, { pedidos_abiertos: null }]) {
      const r = decidirAutorizacion(base({ cliente: { nombre: 'X', limite: null }, facturas: [], ...o }), P);
      expect(r.cubierto_por_saldo_a_favor).toBe(false);
      expect(r.motivos).toContainEqual({ condicion: 1, texto: 'sin límite en Kepler' });
    }
  });

  it('[D-A15] ⛔ negativo: cubierto NO perdona lo vencido, ni el carril, ni la antigüedad', () => {
    const cubre = {
      cliente: { nombre: 'CLIENTE CON SALDO A FAVOR', limite: null },
      por_cobrar_kepler: -41_332.57, pedidos_abiertos: 0,
      pedido: { importe: 29_661.32, fecha: '2026-11-19' },
    };
    const v = decidirAutorizacion(base({ ...cubre, facturas: [{ saldo: 18_890.9, importe: 18_890.9, vencimiento: '2026-09-19' }] }), P);
    expect(v.decision).toBe('bandeja');
    expect(v.motivos.map((m) => m.condicion)).toEqual([3]);
    const c = decidirAutorizacion(base({ ...cubre, facturas: [], carril: { encendido: true, autorizados_hoy: 3, tope_dia: 3 } }), P);
    expect(c.motivos.map((m) => m.condicion)).toEqual([6]);
    const a = decidirAutorizacion(base({ ...cubre, facturas: [], pedido: { importe: 29_661.32, fecha: '2026-05-01' } }), P);
    expect(a.decision).toBe('aparte');
  });

  it('[D-A15] ⛔ negativo: con límite y saldo que NO cubre, la condición 2 manda igual que antes', () => {
    const r = decidirAutorizacion(base({ por_cobrar_kepler: 9_000 }), P);
    expect(r.cubierto_por_saldo_a_favor).toBe(false);
    expect(r.motivos).toContainEqual({ condicion: 2, texto: 'excede $500.00 su límite' });
  });

  it('[D-A13] la ruta vecinal va aparte aunque cumpla todo lo demás', () => {
    const r = decidirAutorizacion(base({ pedido: { importe: 1_000, fecha: '2026-11-19', ruta_vecinal: true } }), P);
    expect(r.decision).toBe('aparte');
    expect(r.motivos).toEqual([{ condicion: 8, texto: 'es de la ruta vecinal: va aparte' }]);
  });

  it('[D-A13] negativo: sin la marca de ruta vecinal no aparece la condición 8', () => {
    expect(decidirAutorizacion(base({ pedido: { importe: 1_000, fecha: '2026-11-19', ruta_vecinal: false } }), P).decision).toBe('autorizar');
  });

  it('junta TODOS los motivos, no sólo el primero', () => {
    const r = decidirAutorizacion(base({ cliente: { nombre: 'NO TOCAR X', limite: 0 }, edad_datos_min: 99 }), P);
    expect(r.motivos.map((m) => m.condicion)).toEqual([1, 4, 5]);
  });

  it('cuenta días de calendario y no inventa ante una fecha rota', () => {
    expect(decidirAutorizacion(base({ facturas: [{ saldo: 12_300, importe: 12_300, vencimiento: '2026-09-19' }] }), P).numeros.dias_vencido_max).toBe(62);
    const r = decidirAutorizacion(base({ pedido: { importe: 1_000, fecha: 'no-es-fecha' } }), P);
    expect(r.decision).toBe('aparte');
    expect(r.motivos).toContainEqual({ condicion: 7, texto: 'no entiendo la fecha del pedido' });
  });
});
