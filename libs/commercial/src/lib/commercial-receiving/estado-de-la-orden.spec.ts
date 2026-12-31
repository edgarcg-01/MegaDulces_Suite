/**
 * `[PQ.112.23]` En qué va una orden de compra (DR45, Edgar 2026-12-30; DR46, 2026-12-31). El testigo de cada caso es una orden real de prod
 * leída el 2026-12-30, no lo que la función contesta.
 */
import { coincideTodo, cuentaPorEstado, DIAS_CON_VALE, estadoDeLaOrden, LE_TOCA, type HechosDeLaOrden } from './estado-de-la-orden';

const NADA: HechosDeLaOrden = {
  estatus: 'N', entrada_viva: false, hubo_entrada: false, con_vale: false, dias_del_vale: null, renglones: 0, dias_del_escaneo: null, cierre: null,
};
const de = (x: Partial<HechosDeLaOrden>) => { const r = estadoDeLaOrden({ ...NADA, ...x }); return r.motivo ? `${r.estado}:${r.motivo}` : r.estado; };

describe('[PQ.112.23] El estado de una orden', () => {
  it('⭐ los cinco estados que firmó Edgar', () => {
    expect(de({})).toBe('por_llegar');
    expect(de({ renglones: 1 })).toBe('recibiendo');
    expect(de({ renglones: 4, cierre: 'pendiente' })).toBe('detenida:sin_vale');
    expect(de({ con_vale: true, dias_del_vale: 0, hubo_entrada: true, entrada_viva: true, estatus: 'F' })).toBe('completada');
    expect(de({ estatus: 'C' })).toBe('cancelada');
  });

  it('⭐ el vale de hoy es una compra que se está recibiendo; el de hace días, una detenida', () => {
    expect(de({ con_vale: true, dias_del_vale: 0 })).toBe('recibiendo:con_vale');
    expect(de({ con_vale: true, dias_del_vale: DIAS_CON_VALE })).toBe('recibiendo:con_vale');
    expect(de({ con_vale: true, dias_del_vale: DIAS_CON_VALE + 1 })).toBe('detenida:vale_sin_entrada');
    // Con algo ya escaneado se está recibiendo, tenga la edad que tenga su vale.
    expect(de({ con_vale: true, dias_del_vale: 9, renglones: 2 })).toBe('recibiendo');
  });

  it('⛔ una orden de entrada cancelada no completa la compra', () => {
    expect(de({ hubo_entrada: true, estatus: 'F', con_vale: true, dias_del_vale: 4 })).toBe('detenida:entrada_cancelada');
    // La escribió la Suite y luego la cancelaron en Kepler: tampoco.
    expect(de({ hubo_entrada: true, cierre: 'escrito', renglones: 3, con_vale: true })).toBe('detenida:entrada_cancelada');
    // 15 de las 16 de Padre Hidalgo tienen la compra cancelada: ésas son canceladas.
    expect(de({ hubo_entrada: true, estatus: 'C' })).toBe('cancelada');
    // Se canceló y hoy se está recibiendo otra vez, sin haberla cerrado aquí.
    expect(de({ hubo_entrada: true, renglones: 3, dias_del_escaneo: 0 })).toBe('recibiendo');
    expect(de({ hubo_entrada: true, renglones: 3, dias_del_escaneo: 9 })).toBe('detenida:entrada_cancelada');
    expect(de({ hubo_entrada: true, con_vale: true, dias_del_vale: 0 })).toBe('recibiendo:con_vale');
    expect(de({ hubo_entrada: true, cierre: 'escrito', con_vale: true, dias_del_vale: 0 })).toBe('detenida:entrada_cancelada');
    // De dos entradas, una viva: entró.
    expect(de({ hubo_entrada: true, entrada_viva: true })).toBe('completada');
  });

  it('cerrada en la Suite: completada en cuanto se escribe, aunque Kepler tarde en regresarla', () => {
    expect(de({ cierre: 'escrito', con_vale: true, renglones: 3 })).toBe('completada');
    expect(de({ cierre: 'pendiente', con_vale: true, renglones: 3 })).toBe('detenida:por_escribir');
    expect(de({ cierre: 'a_mano', con_vale: true, renglones: 3 })).toBe('detenida:a_mano');
    // Cerrada a mano y después capturada en Kepler (0001227 y 0001255): completada.
    expect(de({ cierre: 'a_mano', hubo_entrada: true, entrada_viva: true })).toBe('completada');
  });

  it('⛔ cerrada, en cualquiera de los siete estados del cierre, nunca sale «Recibiendo»', () => {
    const con = (cierre: HechosDeLaOrden['cierre'], con_vale = true) => de({ cierre, con_vale, dias_del_vale: 0, renglones: 3, dias_del_escaneo: 0 });
    for (const c of ['pendiente', 'escribiendo', 'en_duda', 'apagado'] as const) expect([c, con(c)]).toEqual([c, 'detenida:por_escribir']);
    for (const c of ['rechazado', 'a_mano'] as const) expect([c, con(c)]).toEqual([c, 'detenida:a_mano']);
    expect(con('escrito')).toBe('completada');
    // Sin vale, lo primero que falta es el vale, la escriba quien la escriba.
    for (const c of ['pendiente', 'a_mano', 'apagado'] as const) expect([c, con(c, false)]).toEqual([c, 'detenida:sin_vale']);
  });

  it('⛔ escaneada aquí y sin cerrar no está completada, aunque Kepler ya tenga su orden de entrada (DR46)', () => {
    // FEMSA 0001341, 2026-12-30: entró completa con la 0001166 y aquí se escaneó 1 de 3.
    expect(de({ estatus: 'F', hubo_entrada: true, entrada_viva: true, con_vale: true, renglones: 1, dias_del_escaneo: 0 })).toBe('recibiendo:falta_escanear');
    expect(de({ estatus: 'F', hubo_entrada: true, entrada_viva: true, con_vale: true, renglones: 3, dias_del_escaneo: 14, todo_escaneado: true })).toBe('recibiendo:falta_cerrar');
    // En cuanto se cierra, ya está.
    expect(de({ estatus: 'F', hubo_entrada: true, entrada_viva: true, con_vale: true, renglones: 3, cierre: 'pendiente' })).toBe('completada');
    // Entró sin que nadie la escaneara: completada.
    expect(de({ estatus: 'F', hubo_entrada: true, entrada_viva: true, con_vale: true })).toBe('completada');
  });

  it('⭐ su mercancía ya había entrado con otra orden: cerrada se detiene, abierta se cambia de orden', () => {
    // Fábricas Selectas 0000922: cerrada, sin vale, y sus 22 productos entraron con la 0001169 y la 0001279.
    expect(de({ cierre: 'pendiente', renglones: 22, ya_entro: true })).toBe('detenida:entro_con_otra');
    // ⛔ Con su vale capturado también: es justo cuando la Suite la escribiría otra vez.
    expect(de({ cierre: 'pendiente', renglones: 22, ya_entro: true, con_vale: true, dias_del_vale: 0 })).toBe('detenida:entro_con_otra');
    // Galfra 0001087: su entrada se canceló y entró con la 0001328.
    expect(de({ hubo_entrada: true, con_vale: false, ya_entro: true })).toBe('detenida:entro_con_otra');
    // Cabadas 0001273: escaneada y sin cerrar.
    expect(de({ renglones: 4, dias_del_escaneo: 13, ya_entro: true })).toBe('recibiendo:cambiar_de_orden');
    // Fábricas Selectas 0001169: comparte productos con la detenida; se resuelve con ella.
    expect(de({ renglones: 13, hubo_entrada: true, entrada_viva: true, espera_a_otra: true, todo_escaneado: false })).toBe('recibiendo:espera_a_otra');
    // Ya escrita en Kepler, no hay nada que preguntar.
    expect(de({ cierre: 'escrito', renglones: 22, ya_entro: true })).toBe('completada');
  });

  it('todo motivo dice a quién le toca', () => {
    expect(Object.entries(LE_TOCA).filter(([, a]) => a === 'compras').map(([m]) => m).sort()).toEqual(['entrada_cancelada', 'entro_con_otra', 'espera_a_otra', 'sin_vale', 'vale_sin_entrada']);
    expect(LE_TOCA.a_mano).toBe('recepcion');
    expect(LE_TOCA.por_escribir).toBe('suite');
  });

  it('la cuenta: todas las vivas, y de las cerradas sólo las de 30 días por el día en que entraron', () => {
    const o = (estado: Parameters<typeof cuentaPorEstado>[0][number]['estado'], dias: number, dias_de_la_entrada: number | null = null) => ({ estado, dias, dias_de_la_entrada });
    expect(cuentaPorEstado([
      o('por_llegar', 74), o('por_llegar', 1), o('detenida', 70),
      o('completada', 50, 2), o('completada', 50, 30), o('completada', 50, 31),
      o('cancelada', 30), o('cancelada', 31),
    ])).toEqual({ por_llegar: 2, recibiendo: 0, detenida: 1, completada: 2, cancelada: 1 });
  });

  it('buscar no distingue acentos ni mayúsculas y exige todas las palabras', () => {
    expect(coincideTodo('sebastian', ['0001300', 'SAN SEBASTIÁN'])).toBe(true);
    expect(coincideTodo('1300 san', ['0001300', 'SAN SEBASTIÁN'])).toBe(true);
    expect(coincideTodo('san agustin', ['0001300', 'SAN SEBASTIÁN'])).toBe(false);
    expect(coincideTodo('  ', ['0001300'])).toBe(false);
  });
});
