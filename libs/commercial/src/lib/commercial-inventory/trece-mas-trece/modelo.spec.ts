// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga).
import { Folio1313, Rechazo, type ConfiguracionFolio, type Evento } from './modelo';
import { entradasDeLaBitacora, repetir, tareasPorLlave } from './repeticion';
import { leerParametrosDelMetodo, parametrosParaAbrir } from './metodo';
import { reconstruir, verificarReglas } from './invariantes';
import { clasificar, coinciden, tresTestigos, veredictoMuestra, altoTemprano, tolerancia, PARAMETROS_13_13 } from './reglas';
import { correr13mas13, generarAlmacen, personal } from './piso';
import { sortearConSemilla } from '@megadulces/platform-core';

/** Un folio chico, armado a mano, para las transiciones. */
function folioChico() {
  return new Folio1313({
    folio: 'T-1',
    semilla: 's1',
    anaqueles: [
      { id: 'A', niveles: ['1', '2', '3'] },
      { id: 'B', niveles: ['1', '2'] },
    ],
    kepler: { X: 10, Y: 5, Z: 0 },
    contadores: ['ana', 'beto'],
    recontadores: ['rita', 'raul'],
    supervisores: ['sup'],
    firmante: 'edgar',
  });
}

const rechaza = (f: () => unknown, codigo: string) => {
  try {
    f();
  } catch (e) {
    expect(e).toBeInstanceOf(Rechazo);
    expect((e as Rechazo).codigo).toBe(codigo);
    return;
  }
  throw new Error(`se esperaba el rechazo ${codigo} y pasó`);
};

const reglas = (f: Folio1313) => verificarReglas(f.bitacora, { finales: f.finales(), exactitud_inferior: f.acta().exactitud.inferior });

describe('[ICR.13+13.O2] reglas puras', () => {
  it('D-F2: ±2 % o 1 pieza, la mayor', () => {
    expect(tolerancia(10)).toBe(1);
    expect(tolerancia(500)).toBe(10);
    expect(coinciden(100, 102)).toBe(true);
    expect(coinciden(100, 103)).toBe(false);
    expect(coinciden(3, 4)).toBe(true);
    expect(coinciden(3, 5)).toBe(false);
  });

  it('reparto: se compara el TOTAL; «menos» espera mientras haya anaqueles abiertos', () => {
    expect(clasificar(10, 10, false)).toBe('aceptado');
    expect(clasificar(14, 10, false)).toBe('recontar');
    expect(clasificar(6, 10, false)).toBe('espera');
    expect(clasificar(6, 10, true)).toBe('recontar');
    expect(clasificar(0, 10, true)).toBe('buscar');
    expect(clasificar(3, 0, false)).toBe('sobrante_por_verificar');
    expect(clasificar(0, -4, true)).toBe('cero_solo');
    expect(clasificar(0, 0, false)).toBe('espera');
    // ⛔ Kepler 1 y nada encontrado: 1 pieza «cabe» en la tolerancia, pero nada pasa a cero sin búsqueda (G4).
    expect(clasificar(0, 1, true)).toBe('buscar');
    expect(clasificar(0, 1, false)).toBe('espera');
    expect(clasificar(1, 2, true)).toBe('aceptado');
  });

  it('tres testigos: recuento = primero → real; = Kepler → error del primero; si no, tercero y mayoría', () => {
    expect(tresTestigos(12, 12, 10, null)).toMatchObject({ valor: 12, error_del_primero: false });
    expect(tresTestigos(12, 10, 10, null)).toMatchObject({ valor: 10, error_del_primero: true });
    expect(tresTestigos(12, 7, 10, null)).toEqual({ tipo: 'tercer_conteo' });
    expect(tresTestigos(12, 7, 10, 7)).toMatchObject({ valor: 7, por: 'mayoria' });
    expect(tresTestigos(12, 7, 10, 30)).toMatchObject({ valor: 30, por: 'tercero_sin_mayoria' });
    // «Vale Kepler» nunca deja un número físico negativo.
    expect(tresTestigos(5, 0, -1, null)).toMatchObject({ valor: 0 });
  });

  it('muestra 13+13: 0 errores aprueba, 1 abre la segunda ronda, 2 escalan (y se corta en el segundo)', () => {
    const base = { renglones: 50, ronda: 1 as const, sorteados_en_ronda: 13 };
    expect(veredictoMuestra({ ...base, revisados_en_ronda: 13, errores_total: 0 })).toBe('aprobado');
    expect(veredictoMuestra({ ...base, revisados_en_ronda: 13, errores_total: 1 })).toBe('segunda_ronda');
    expect(veredictoMuestra({ ...base, revisados_en_ronda: 5, errores_total: 2 })).toBe('escalado');
    expect(veredictoMuestra({ ...base, ronda: 2, revisados_en_ronda: 13, errores_total: 1 })).toBe('aprobado');
    // `[ICR.13+13.RC]` Quien contó 26 o menos: recuento completo SÓLO en los folios con la regla automática (versión 1).
    expect(veredictoMuestra({ ...base, renglones: 26, revisados_en_ronda: 0, errores_total: 0 })).toBe('en_curso');
    expect(veredictoMuestra({ ...base, renglones: 26, revisados_en_ronda: 0, errores_total: 0 }, { ...PARAMETROS_13_13, recuento_completo_automatico: 1 })).toBe('recuento_completo');
    expect(veredictoMuestra({ ...base, renglones: 27, revisados_en_ronda: 0, errores_total: 0 }, { ...PARAMETROS_13_13, recuento_completo_automatico: 1 })).toBe('en_curso');
  });

  it('alto temprano: 4 de los primeros 5 escalan', () => {
    expect(altoTemprano(['escalado', 'escalado', 'aprobado', 'escalado', 'escalado'])).toBe(true);
    expect(altoTemprano(['escalado', 'escalado', 'aprobado', 'aprobado', 'escalado', 'escalado'])).toBe(false);
  });
});

describe('[ICR.13+13.O2] transiciones: lo que la especificación prohíbe, el modelo lo rechaza', () => {
  it('paso 1: sólo contadores; un anaquel a la vez; el nivel sin captura sólo cierra declarado vacío y CONFIRMADO', () => {
    const f = folioChico();
    rechaza(() => f.pedirAnaquel('rita', 0), 'NO_ES_CONTADOR');
    expect(f.pedirAnaquel('ana', 0)).toBe('A');
    rechaza(() => f.pedirAnaquel('ana', 1), 'YA_TIENE_ANAQUEL');
    rechaza(() => f.terminarNivel('ana', 'A', '1'), 'NIVEL_SIN_CAPTURA');
    rechaza(() => f.declararVacio('ana', 'A', '1', false), 'VACIO_SIN_CONFIRMAR');
    rechaza(() => f.declararVacio('beto', 'A', '1', true), 'NIVEL_AJENO');
  });

  it('regla 1: una captura de quien no es dueño del nivel se RECHAZA con motivo, no se pierde', () => {
    const f = folioChico();
    f.pedirAnaquel('ana', 0);
    f.enviar('beto', 'e1', { anaquel: 'A', nivel: '1', sku: 'X', cantidad: 3 });
    const r = f.recibir('e1');
    expect(r).toEqual({ aceptado: false, motivo: expect.stringContaining('no es de beto') });
    expect(f.bitacora.at(-1)).toMatchObject({ e: 'rechazar', envio: 'e1' });
  });

  it('el anaquel no cierra con niveles abiertos, con capturas por subir ni con envíos sin respuesta', () => {
    const f = folioChico();
    f.pedirAnaquel('ana', 0);
    f.enviar('ana', 'e1', { anaquel: 'A', nivel: '1', sku: 'X', cantidad: 10 });
    rechaza(() => f.cerrarAnaquel('ana', 'A', 0, 1), 'CAPTURAS_SIN_RESOLVER');
    f.recibir('e1');
    f.terminarNivel('ana', 'A', '1');
    rechaza(() => f.cerrarAnaquel('ana', 'A', 0, 1), 'NIVELES_SIN_DECLARAR');
    f.declararVacio('ana', 'A', '2', true);
    f.declararVacio('ana', 'A', '3', true);
    rechaza(() => f.cerrarAnaquel('ana', 'A', 2, 1), 'CAPTURAS_POR_SUBIR');
    f.cerrarAnaquel('ana', 'A', 0, 1);
  });

  it('D-F14: la ayuda es por NIVEL y el nivel cambia de dueño (nunca dos)', () => {
    const f = folioChico();
    f.pedirAnaquel('ana', 0);
    const ayuda = f.pedirAyuda('beto', 1);
    expect(ayuda).toEqual({ anaquel: 'A', nivel: '3' });
    f.enviar('ana', 'e1', { anaquel: 'A', nivel: '3', sku: 'X', cantidad: 1 });
    expect(f.recibir('e1')).toMatchObject({ aceptado: false });
    rechaza(() => f.declararVacio('ana', 'A', '3', true), 'NIVEL_AJENO');
    f.declararVacio('beto', 'A', '3', true);
    expect(verificarReglas(f.bitacora).filter((v) => v.regla === 4)).toEqual([]);
  });

  it('reglas 5 y 6: quien contó no recuenta; quien vio el teórico ya no es ciego', () => {
    const f = folioChico();
    f.pedirAnaquel('ana', 0);
    f.enviar('ana', 'e1', { anaquel: 'A', nivel: '1', sku: 'X', cantidad: 25 });
    f.recibir('e1');
    f.terminarNivel('ana', 'A', '1');
    f.declararVacio('ana', 'A', '2', true);
    f.declararVacio('ana', 'A', '3', true);
    f.cerrarAnaquel('ana', 'A', 0, 1);
    const t = f.pendientes().find((x) => x.tipo === 'dirigido' && x.sku === 'X');
    expect(t).toBeDefined();
    expect(t!.excluidos).toEqual(['ana']);
    f.verTeorico('rita', 'X');
    rechaza(() => f.tomar('rita', t!.id), 'RECONTADOR_VIO_EL_TEORICO');
    rechaza(() => f.tomar('sup', t!.id), 'NO_ES_RECONTADOR');
    f.tomar('raul', t!.id);
    rechaza(() => f.recontar('rita', t!.id, 25, 2), 'TAREA_NO_ES_TUYA');
  });

  it('acta: sin cumplir no se firma sin motivo; con motivo queda forzada; sólo el firmante', () => {
    const f = folioChico();
    rechaza(() => f.firmar('sup'), 'NO_ES_FIRMANTE');
    rechaza(() => f.firmar('edgar'), 'ACTA_NO_CUMPLE');
    const a = f.firmar('edgar', { motivo: 'prueba de firma forzada' });
    expect(a.cumple).toBe(false);
    expect(f.bitacora.at(-1)).toMatchObject({ e: 'firmar', cumple: false, forzada_motivo: 'prueba de firma forzada' });
    rechaza(() => f.pedirAnaquel('ana', 9), 'FOLIO_FIRMADO');
  });
});

describe('[ICR.13+13.O2] el recorrido completo en el piso simulado', () => {
  const chico = () => generarAlmacen('s-chico', { anaqueles: 12, niveles: 4, productos: 90, keplerDifiere: 0, fantasmas: 0 });

  it('⭐ un conteo PERFECTO con 3 contadores NO firma: 39 renglones de muestra no alcanzan para afirmar 95 % (propiedad de D-F3)', () => {
    const f = correr13mas13('ok', chico(), personal(3, 3));
    const a = f.acta();
    expect(a.exactitud.muestra).toEqual({ aciertos: 39, revisados: 39 });
    expect(a.condiciones.map((c) => [c.numero, c.medida, c.cumple])).toEqual([
      [1, true, true],
      [2, true, true],
      [3, true, false],
      [4, true, true],
      [5, true, true],
    ]);
    expect(a.exactitud.inferior!).toBeGreaterThan(0.93);
    expect(a.exactitud.inferior!).toBeLessThan(0.95);
    expect(a.cumple).toBe(false);
  });

  it('sin errores, con Kepler igual a la verdad y 6 contadores: cada número final ES la verdad, el acta cumple y las 8 reglas se sostienen', () => {
    const alm = generarAlmacen('s-ok6', { anaqueles: 40, niveles: 4, productos: 500, keplerDifiere: 0, fantasmas: 0 });
    const f = correr13mas13('ok', alm, personal(6, 3));
    const verdad: Record<string, number> = {};
    for (const a of alm.anaqueles) for (const n of a.niveles) for (const [s, q] of Object.entries(n.productos)) verdad[s] = (verdad[s] ?? 0) + q;
    expect(f.finales()).toEqual(verdad);
    const acta = f.acta();
    expect(acta.condiciones.map((c) => [c.numero, c.medida, c.cumple])).toEqual([
      [1, true, true],
      [2, true, true],
      [3, true, true],
      [4, true, true],
      [5, true, true],
    ]);
    expect(acta.cumple).toBe(true);
    f.firmar('edgar');
    expect(reglas(f)).toEqual([]);
  });

  it('la misma semilla da la MISMA bitácora; otra semilla, otra', () => {
    const a = correr13mas13('det', chico(), personal(3, 3)).bitacora;
    const b = correr13mas13('det', chico(), personal(3, 3)).bitacora;
    const c = correr13mas13('otra', chico(), personal(3, 3)).bitacora;
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(JSON.stringify(c)).not.toBe(JSON.stringify(a));
  });

  it('con diferencias REALES contra Kepler, productos fantasma y contadores que se equivocan: el final es la verdad', () => {
    const alm = generarAlmacen('s-real', { anaqueles: 30, niveles: 4, productos: 400, keplerDifiere: 0.15, fantasmas: 0.05, enDos: 0.3 });
    const f = correr13mas13('real', alm, personal(4, 4), { errorPorContador: { c1: 0.25, c2: 0.02, c3: 0, c4: 0.12 }, omision: 0.01 });
    const verdad: Record<string, number> = {};
    for (const s of Object.keys(alm.kepler)) verdad[s] = 0;
    for (const a of alm.anaqueles) for (const n of a.niveles) for (const [s, q] of Object.entries(n.productos)) verdad[s] = (verdad[s] ?? 0) + q;
    const finales = f.finales();
    const malos = Object.keys(verdad).filter((s) => finales[s] !== verdad[s]);
    // Con recontadores perfectos, lo único que puede quedar mal es un error que la muestra aprobó y coincide con Kepler.
    // Se declara cuánto quedó, y debe ser poco.
    expect(malos.length / Object.keys(verdad).length).toBeLessThan(0.02);
    const acta = f.acta();
    expect(acta.condiciones.every((c) => c.medida)).toBe(true);
    if (acta.cumple) f.firmar('edgar');
    else f.firmar('edgar', { motivo: 'escenario de prueba: se declara' });
    expect(reglas(f)).toEqual([]);
  });

  it('un contador malo (25 % de error, > 26 renglones) escala: TODO lo suyo se recuenta; uno bueno aprueba', () => {
    const alm = generarAlmacen('s-esc', { anaqueles: 40, niveles: 4, productos: 500, keplerDifiere: 0, fantasmas: 0 });
    const f = correr13mas13('esc', alm, personal(3, 3), { errorPorContador: { c1: 0.3, c2: 0, c3: 0 } });
    const veredictos = Object.fromEntries(f.bitacora.filter((e): e is Extract<Evento, { e: 'veredicto' }> => e.e === 'veredicto').map((e) => [e.persona, e.veredicto]));
    expect(veredictos.c1).toBe('escalado');
    expect(veredictos.c2).toBe('aprobado');
    const esc = f.todas().filter((t) => t.tipo === 'escalamiento' && t.de === 'c1');
    expect(esc.length).toBeGreaterThan(20);
    expect(esc.every((t) => t.estado === 'hecha')).toBe(true);
  });

  it('D-F10: si 4 de los primeros 5 escalan, se pausa la asignación 15 minutos', () => {
    const alm = generarAlmacen('s-alto', { anaqueles: 60, niveles: 4, productos: 900, keplerDifiere: 0, fantasmas: 0 });
    const f = correr13mas13('alto', alm, personal(5, 4), { errorBase: 0.35, errorPorContador: { c5: 0 } });
    expect(f.bitacora.some((e) => e.e === 'alto_temprano')).toBe(true);
  });

  it('G4: lo que Kepler tiene y nadie encontró se BUSCA; sólo pasa a cero si no aparece', () => {
    const alm = generarAlmacen('s-busca', { anaqueles: 10, niveles: 3, productos: 60, keplerDifiere: 0, fantasmas: 0.1 });
    const f = correr13mas13('busca', alm, personal(2, 2));
    const fantasmas = Object.keys(alm.kepler).filter((s) => s.startsWith('F'));
    expect(fantasmas.length).toBeGreaterThan(0);
    for (const s of fantasmas) {
      expect(f.final(s)).toBe(0);
      expect(f.todas().some((t) => t.tipo === 'busqueda' && t.sku === s && t.estado === 'hecha')).toBe(true);
    }
  });

  it('paso 5: el barrido encuentra lo que nadie anotó y lo suma (error de completitud)', () => {
    const alm = generarAlmacen('s-barr', { anaqueles: 20, niveles: 4, productos: 200, keplerDifiere: 0, fantasmas: 0 });
    const f = correr13mas13('barr', alm, personal(3, 3), { omision: 0.15 });
    const barridos = f.todas().filter((t) => t.tipo === 'barrido');
    expect(barridos.length).toBeGreaterThanOrEqual(2);
    const agregados = f.bitacora.filter((e) => e.e === 'barrido').flatMap((e) => (e.e === 'barrido' ? e.vistos : [])).length;
    expect(agregados).toBeGreaterThan(0);
  });
});

describe('[ICR.13+13.O2] ⛔ cada regla rota a propósito: la verificación la ve', () => {
  // Bitácora válida de partida, chica.
  const base = (): Folio1313 => {
    const alm = generarAlmacen('s-neg', { anaqueles: 6, niveles: 3, productos: 40, keplerDifiere: 0.2, fantasmas: 0.1 });
    const f = correr13mas13('neg', alm, personal(2, 2));
    f.firmar('edgar', f.acta().cumple ? {} : { motivo: 'base de las negativas' });
    return f;
  };
  const tiene = (v: ReturnType<typeof verificarReglas>, n: number) => expect(v.map((x) => x.regla)).toContain(n);

  it('la base no viola nada (control)', () => {
    expect(reglas(base())).toEqual([]);
  });

  it('regla 1: un envío sin respuesta en un anaquel cerrado; un rechazo sin motivo', () => {
    const b = [...base().bitacora];
    const i = b.findIndex((e) => e.e === 'aceptar');
    b.splice(i, 1);
    tiene(verificarReglas(b), 1);
    const c = [...base().bitacora];
    const j = c.findIndex((e) => e.e === 'aceptar');
    c[j] = { e: 'rechazar', envio: (c[j] as { envio: string }).envio, motivo: ' ' };
    tiene(verificarReglas(c), 1);
  });

  it('regla 2: un producto que pasa a cero sin búsqueda', () => {
    const b = [...base().bitacora].filter((e) => !(e.e === 'busqueda'));
    tiene(verificarReglas(b), 2);
  });

  it('regla 3: un nivel cerrado como contado sin captura; un vacío sin persona', () => {
    const b = [...base().bitacora];
    const i = b.findIndex((e) => e.e === 'declarar_vacio');
    const d = b[i] as Extract<Evento, { e: 'declarar_vacio' }>;
    b[i] = { e: 'terminar_nivel', anaquel: d.anaquel, nivel: d.nivel, por: d.por };
    tiene(verificarReglas(b), 3);
  });

  it('regla 4: una captura aceptada de quien no es dueño del nivel', () => {
    const b = [...base().bitacora];
    const i = b.findIndex((e) => e.e === 'enviar');
    b[i] = { ...(b[i] as Extract<Evento, { e: 'enviar' }>), por: 'intruso' };
    tiene(verificarReglas(b), 4);
  });

  it('regla 5: un recuento hecho por quien contó', () => {
    const f = base();
    const b = [...f.bitacora];
    const i = b.findIndex((e) => e.e === 'recuento');
    const t = f.todas().find((x) => x.id === (b[i] as { tarea: string }).tarea)!;
    b[i] = { ...(b[i] as Extract<Evento, { e: 'recuento' }>), por: t.excluidos[0] };
    tiene(verificarReglas(b), 5);
  });

  it('regla 6: un recuento después de ver el teórico', () => {
    const f = base();
    const b = [...f.bitacora];
    const i = b.findIndex((e) => e.e === 'recuento' && !!f.todas().find((t) => t.id === e.tarea)?.sku);
    const r = b[i] as Extract<Evento, { e: 'recuento' }>;
    const sku = f.todas().find((t) => t.id === r.tarea)!.sku!;
    b.splice(i, 0, { e: 'ver_teorico', por: r.por, sku });
    tiene(verificarReglas(b), 6);
  });

  it('regla 7: el sistema declara un número final distinto al recálculo independiente', () => {
    const f = base();
    const fin = f.finales();
    const sku = Object.keys(fin)[0];
    tiene(verificarReglas(f.bitacora, { finales: { ...fin, [sku]: fin[sku] + 1 } }), 7);
    tiene(verificarReglas(f.bitacora, { exactitud_inferior: 0.5 }), 7);
  });

  it('regla 8: un acta que dice «cumple» con un anaquel abierto; una forzada sin motivo', () => {
    const b = [...base().bitacora];
    const cierre = b.findIndex((e) => e.e === 'cerrar_anaquel');
    const sinCierre = b.filter((_, k) => k !== cierre).map((e) => (e.e === 'firmar' ? { ...e, cumple: true } : e));
    tiene(verificarReglas(sinCierre), 8);
    const forzada = b.map((e) => (e.e === 'firmar' ? { ...e, cumple: false, forzada_motivo: '' } : e));
    tiene(verificarReglas(forzada), 8);
  });

  it('la reconstrucción y el modelo dan lo mismo en un escenario grande (regla 7, sin mutar)', () => {
    const alm = generarAlmacen('s-r7', { anaqueles: 25, niveles: 4, productos: 300, keplerDifiere: 0.2, fantasmas: 0.05, enDos: 0.4 });
    const f = correr13mas13('r7', alm, personal(4, 3), { errorBase: 0.08, omision: 0.02 });
    const R = reconstruir(f.bitacora);
    expect(R.finales).toEqual(f.finales());
    expect(R.exactitud.inferior).toBe(f.acta().exactitud.inferior);
  });
});

describe('[ICR.13+13.O6.C1] los índices del modelo no cambian ninguna decisión', () => {
  /*
    El reparto ya no recorre los 2,500 productos en cada paso: sólo los que cambiaron. La huella del simulador (bitácora
    completa, evento por evento, antes y después) no vio quitar las marcas del RECUENTO, porque el simulador no arma el
    caso en que importan. Éste lo arma a mano: el contador anotó lo mismo que Kepler, la realidad es otra, y lo descubre
    el recuento de su renglón cuando ya todo cerró. Medido el 2026-12-04: sin esas marcas, esta prueba se pone roja.
  */
  it('⛔ el recuento de un renglón descubre la diferencia en un producto que CUADRABA con Kepler: nace el dirigido', () => {
    const f = new Folio1313({
      folio: 'T-idx',
      semilla: 's-idx',
      anaqueles: [{ id: 'A', niveles: ['1'] }],
      kepler: { X: 10 },
      contadores: ['ana'],
      recontadores: ['rita'],
      supervisores: ['sup'],
      firmante: 'edgar',
    });
    expect(f.pedirAnaquel('ana', 1)).toBe('A');
    f.enviar('ana', 'e1', { anaquel: 'A', nivel: '1', sku: 'X', cantidad: 10 });
    f.recibir('e1');
    f.terminarNivel('ana', 'A', '1');
    f.cerrarAnaquel('ana', 'A', 0, 2);
    expect(f.cajon('X')).toBe('aceptado');
    expect(f.pendientes().filter((t) => t.sku === 'X' && t.tipo === 'dirigido')).toEqual([]);
    f.terminarTrabajo('ana', 3); // ya la terminó el último cierre: no hace nada
    // `[ICR.13+13.RC]` Un solo renglón: la muestra lo cubre (antes era el recuento completo automático).
    const [rc] = f.pendientes().filter((t) => t.tipo === 'muestra' && t.sku === 'X');
    f.tomar('rita', rc.id);
    f.recontar('rita', rc.id, 14, 4);
    const dirigidos = f.pendientes().filter((t) => t.tipo === 'dirigido' && t.sku === 'X');
    expect(dirigidos).toHaveLength(1);
    f.tomar('rita', dirigidos[0].id);
    f.recontar('rita', dirigidos[0].id, 14, 5);
    expect(f.final('X')).toBe(14);
  });

  it('⛔ una SEGUNDA captura del mismo producto en el mismo nivel, con otro anaquel cerrando en medio: el reparto la ve', () => {
    // El teléfono manda escaneo por escaneo: el mismo producto entra dos veces al mismo renglón. El simulador no lo hace.
    const f = new Folio1313({
      folio: 'T-idx2',
      semilla: 's-idx2',
      anaqueles: [
        { id: 'A', niveles: ['1'] },
        { id: 'B', niveles: ['1'] },
        { id: 'C', niveles: ['1'] },
      ],
      kepler: { X: 10, Y: 3, Z: 2 },
      contadores: ['ana', 'beto', 'caro'],
      recontadores: ['rita'],
      supervisores: ['sup'],
      firmante: 'edgar',
    });
    expect(f.pedirAnaquel('ana', 1)).toBe('A');
    expect(f.pedirAnaquel('beto', 1)).toBe('B');
    expect(f.pedirAnaquel('caro', 1)).toBe('C');
    f.enviar('ana', 'e1', { anaquel: 'A', nivel: '1', sku: 'X', cantidad: 5 });
    f.recibir('e1');
    f.enviar('beto', 'e2', { anaquel: 'B', nivel: '1', sku: 'Y', cantidad: 3 });
    f.recibir('e2');
    f.terminarNivel('beto', 'B', '1');
    f.cerrarAnaquel('beto', 'B', 0, 2); // reparto: X lleva 5 de 10 con A abierto → espera
    expect(f.cajon('X')).toBe('espera');
    f.enviar('ana', 'e3', { anaquel: 'A', nivel: '1', sku: 'X', cantidad: 9 }); // mismo renglón: ya van 14
    f.recibir('e3');
    f.enviar('caro', 'e4', { anaquel: 'C', nivel: '1', sku: 'Z', cantidad: 2 });
    f.recibir('e4');
    f.terminarNivel('caro', 'C', '1');
    f.cerrarAnaquel('caro', 'C', 0, 3); // reparto con A todavía abierto: 14 contra 10 no espera
    expect(f.pendientes().filter((t) => t.tipo === 'dirigido' && t.sku === 'X')).toHaveLength(1);
  });
});

describe('[ICR.13+13.O6.C1] lo que la base exige, el modelo lo respeta', () => {
  it('⛔ el sorteo del bloque cae en un anaquel que YA tiene barrido (por 2 errores): no se abre un segundo', () => {
    // La base niega dos barridos vivos del mismo anaquel (uq_inv_recounts_13_viva_barrido). Antes el modelo los creaba.
    const semilla = [...Array(200).keys()].map((i) => `s-barrido-${i}`).find((s) => sortearConSemilla(['A', 'B'], 1, `${s}|barrido|0`, (x) => x)[0] === 'A')!;
    const f = new Folio1313({
      folio: 'T-barr',
      semilla,
      anaqueles: [
        { id: 'A', niveles: ['1', '2'] },
        { id: 'B', niveles: ['1'] },
      ],
      kepler: { X: 5, Y: 5, Z: 5 },
      contadores: ['ana', 'beto'],
      recontadores: ['rita'],
      supervisores: ['sup'],
      firmante: 'edgar',
    });
    expect(f.pedirAnaquel('ana', 1)).toBe('A');
    expect(f.pedirAnaquel('beto', 1)).toBe('B');
    for (const [id, nivel, sku] of [['e1', '1', 'X'], ['e2', '2', 'Y']]) {
      f.enviar('ana', id, { anaquel: 'A', nivel, sku, cantidad: 5 });
      f.recibir(id);
      f.terminarNivel('ana', 'A', nivel);
    }
    f.cerrarAnaquel('ana', 'A', 0, 2);
    f.terminarTrabajo('ana', 3); // 2 renglones: la muestra los cubre a los dos
    for (const t of f.pendientes().filter((t) => t.tipo === 'muestra')) {
      f.tomar('rita', t.id);
      f.recontar('rita', t.id, 9, 4); // dos errores en A: recuento del anaquel y su barrido
    }
    expect(f.pendientes().filter((t) => t.tipo === 'barrido').map((t) => t.anaquel)).toEqual(['A']);
    f.enviar('beto', 'e3', { anaquel: 'B', nivel: '1', sku: 'Z', cantidad: 5 });
    f.recibir('e3');
    f.terminarNivel('beto', 'B', '1');
    f.cerrarAnaquel('beto', 'B', 0, 5); // todo cerrado: el bloque parcial {A, B} sortea, y le toca a A
    expect(f.todas().filter((t) => t.tipo === 'barrido').map((t) => t.anaquel)).toEqual(['A']);
  });
});

describe('[ICR.13+13.O6.C1] nadie se queda sin muestra', () => {
  it('⛔ al cerrar el ÚLTIMO anaquel, quien no había terminado (se fue sin volver a pedir) termina: su muestra se sortea', () => {
    const f = new Folio1313({
      folio: 'T-fin',
      semilla: 's-fin',
      anaqueles: [
        { id: 'A', niveles: ['1'] },
        { id: 'B', niveles: ['1'] },
      ],
      kepler: { X: 5, Y: 5 },
      contadores: ['ana', 'beto'],
      recontadores: ['rita'],
      supervisores: ['sup'],
      firmante: 'edgar',
    });
    expect(f.pedirAnaquel('ana', 1)).toBe('A');
    expect(f.pedirAnaquel('beto', 1)).toBe('B');
    for (const [p, a, id, sku] of [['ana', 'A', 'e1', 'X'], ['beto', 'B', 'e2', 'Y']]) {
      f.enviar(p, id, { anaquel: a, nivel: '1', sku, cantidad: 5 });
      f.recibir(id);
      f.terminarNivel(p, a, '1');
    }
    f.cerrarAnaquel('ana', 'A', 0, 2);
    expect(f.veredictos()).toEqual([]); // ana no ha pedido otro: todavía no termina
    f.cerrarAnaquel('beto', 'B', 0, 3); // el último: ninguno de los dos vuelve a pedir
    expect(f.veredictos().map((v) => v.persona).sort()).toEqual(['ana', 'beto']);
    expect(f.pendientes().filter((t) => t.tipo === 'muestra').map((t) => t.de).sort()).toEqual(['ana', 'beto']);
    // `[ICR.13+13.RC]` Con la muestra en curso todavía no hay veredicto: la condición 4 se mide al recontarla.
    expect(f.acta().condiciones[3].medida).toBe(false);
    for (const t of f.pendientes().filter((t) => t.tipo === 'muestra')) {
      f.tomar('rita', t.id);
      f.recontar('rita', t.id, 5, 4);
    }
    expect(f.acta().condiciones[3].medida).toBe(true);
  });
});

describe('[ICR.13+13.O6.C2] el barrido anota lo que ve, nivel por nivel', () => {
  it('⛔ el mismo producto que nadie anotó, visto en DOS niveles del anaquel: cuentan los dos', () => {
    const f = new Folio1313({
      folio: 'T-barr2',
      semilla: 's-barr2',
      anaqueles: [{ id: 'A', niveles: ['1', '2'] }, { id: 'B', niveles: ['1'] }],
      kepler: { X: 5, Y: 5, W: 8 },
      contadores: ['ana', 'beto'],
      recontadores: ['rita'],
      supervisores: ['sup'],
      firmante: 'edgar',
    });
    expect(f.pedirAnaquel('ana', 1)).toBe('A');
    for (const [id, nivel, sku] of [['e1', '1', 'X'], ['e2', '2', 'Y']]) {
      f.enviar('ana', id, { anaquel: 'A', nivel, sku, cantidad: 5 });
      f.recibir(id);
      f.terminarNivel('ana', 'A', nivel);
    }
    f.cerrarAnaquel('ana', 'A', 0, 2);
    f.terminarTrabajo('ana', 3);
    for (const t of f.pendientes().filter((t) => t.tipo === 'muestra')) {
      f.tomar('rita', t.id);
      f.recontar('rita', t.id, 9, 4); // dos errores en A: su barrido
    }
    const b = f.pendientes().find((t) => t.tipo === 'barrido' && t.anaquel === 'A')!;
    f.tomar('rita', b.id);
    f.barrer('rita', b.id, [
      { nivel: '1', sku: 'W', cantidad: 3 },
      { nivel: '2', sku: 'W', cantidad: 5 },
    ]);
    expect(f.contado('W')).toBe(8);
    // Y el testigo independiente (regla 7) llega al mismo número: antes copiaba el mismo salto y no podía verlo.
    expect(reglas(f).filter((x) => x.regla === 7)).toEqual([]);
  });
});

/*
  ⛔ `[ICR.13+13.RC]` Edgar, 2026-12-07: «consideremos opcional que si contó menos de tantos renglones se recuente
  todo; es decisión del supervisor», persona por persona. Quien contó 26 renglones o menos lleva su muestra normal, y
  el supervisor puede ordenar «Recontar todo lo suyo». La regla automática sigue para los folios abiertos antes.
*/
describe('[ICR.13+13.RC] el recuento completo de quien contó poco lo ordena el supervisor', () => {
  /** Un folio de un anaquel donde ana anota `n` renglones que cuadran con Kepler y lo cierra (así termina). */
  const skusDe = (n: number) => Array.from({ length: n }, (_, i) => `P${String(i).padStart(2, '0')}`);
  const cfgRc = (n: number, parametros?: typeof PARAMETROS_13_13): ConfiguracionFolio => ({
    folio: 'T-rc',
    semilla: 's-rc',
    anaqueles: [{ id: 'A', niveles: ['1'] }],
    kepler: Object.fromEntries(skusDe(n).map((s) => [s, 5])),
    contadores: ['ana', 'beto'],
    recontadores: ['rita', 'raul'],
    supervisores: ['sup'],
    firmante: 'edgar',
    ...(parametros ? { parametros } : {}),
  });
  const folioCon = (n: number, parametros?: typeof PARAMETROS_13_13) => {
    const skus = skusDe(n);
    const f = new Folio1313(cfgRc(n, parametros));
    expect(f.pedirAnaquel('ana', 1)).toBe('A');
    skus.forEach((sku, i) => {
      f.enviar('ana', `e${i}`, { anaquel: 'A', nivel: '1', sku, cantidad: 5 });
      f.recibir(`e${i}`);
    });
    f.terminarNivel('ana', 'A', '1');
    f.cerrarAnaquel('ana', 'A', 0, 2);
    f.terminarTrabajo('ana', 3);
    return f;
  };
  const deAna = (f: Folio1313, tipo: string) => f.pendientes().filter((t) => t.tipo === tipo && t.de === 'ana');
  const AUTOMATICO = { ...PARAMETROS_13_13, recuento_completo_automatico: 1 };

  it('por omisión, quien contó poco lleva su MUESTRA, y el panel lo ofrece para recontar todo', () => {
    const f = folioCon(20);
    expect(deAna(f, 'muestra')).toHaveLength(13);
    expect(deAna(f, 'recuento_completo')).toEqual([]);
    expect(f.veredictos()).toEqual([{ persona: 'ana', ronda: 1, errores: 0, veredicto: 'en_curso' }]);
    expect(f.elegiblesParaRecuentoCompleto()).toEqual([{ persona: 'ana', renglones: 20 }]);
  });

  it('la orden cancela lo que quedaba de la muestra y recuenta TODO lo que nadie ha revisado (lo revisado no se repite)', () => {
    const f = folioCon(20);
    const [primera] = deAna(f, 'muestra');
    f.tomar('rita', primera.id);
    f.recontar('rita', primera.id, 5, 4); // coincide: ese renglón ya tiene su segundo conteo
    f.ordenarRecuentoCompleto('ana', 'sup', 5);
    expect(deAna(f, 'muestra')).toEqual([]);
    expect(f.todas().filter((t) => t.tipo === 'muestra' && t.estado === 'cancelada')).toHaveLength(12);
    const rc = deAna(f, 'recuento_completo');
    expect(rc).toHaveLength(19);
    expect(rc.map((t) => t.renglon)).not.toContain(primera.renglon);
    expect(rc.every((t) => t.excluidos.includes('ana'))).toBe(true); // regla 5: quien contó no recuenta
    expect(f.veredictos()[0].veredicto).toBe('recuento_completo');
    expect(f.bitacora.filter((e) => e.e === 'ordenar_recuento_completo')).toEqual([{ e: 'ordenar_recuento_completo', persona: 'ana', por: 'sup', en: 5 }]);
    expect(f.elegiblesParaRecuentoCompleto()).toEqual([]);
    rechaza(() => f.ordenarRecuentoCompleto('ana', 'sup', 6), 'YA_SE_RECUENTA_TODO');
    // Y el acta no da la condición 4 por cumplida mientras queden recuentos completos vivos.
    expect(f.acta().condiciones[3]).toMatchObject({ medida: true, cumple: false });
  });

  it('con la muestra ya APROBADA el supervisor todavía puede ordenarla, si queda algo sin revisar', () => {
    const f = folioCon(20);
    for (const t of deAna(f, 'muestra')) {
      f.tomar('rita', t.id);
      f.recontar('rita', t.id, 5, 4);
    }
    expect(f.veredictos()[0].veredicto).toBe('aprobado');
    f.ordenarRecuentoCompleto('ana', 'sup', 5);
    expect(deAna(f, 'recuento_completo')).toHaveLength(7); // 20 − 13 ya revisados
  });

  it('lo que la orden NO acepta, cada uno con su código', () => {
    rechaza(() => folioCon(27).ordenarRecuentoCompleto('ana', 'sup', 5), 'CONTO_MAS_DEL_TOPE');
    rechaza(() => folioCon(3, AUTOMATICO).ordenarRecuentoCompleto('ana', 'sup', 5), 'RECUENTO_COMPLETO_AUTOMATICO');
    // Todo lo suyo ya se revisó en la muestra: no queda nada que recontar.
    const todo = folioCon(3);
    for (const t of deAna(todo, 'muestra')) {
      todo.tomar('rita', t.id);
      todo.recontar('rita', t.id, 5, 4);
    }
    expect(todo.elegiblesParaRecuentoCompleto()).toEqual([]);
    rechaza(() => todo.ordenarRecuentoCompleto('ana', 'sup', 5), 'NADA_QUE_RECONTAR');
    // Ya escaló: todo lo suyo ya se recuenta.
    const esc = folioCon(20);
    for (const t of deAna(esc, 'muestra').slice(0, 2)) {
      esc.tomar('rita', t.id);
      esc.recontar('rita', t.id, 9, 4);
    }
    expect(esc.veredictos()[0].veredicto).toBe('escalado');
    rechaza(() => esc.ordenarRecuentoCompleto('ana', 'sup', 5), 'YA_ESCALADO');
    // Sigue contando: su muestra no se ha sorteado.
    const f = new Folio1313({
      folio: 'T-rc2',
      semilla: 's-rc2',
      anaqueles: [{ id: 'A', niveles: ['1'] }, { id: 'B', niveles: ['1'] }],
      kepler: { X: 5 },
      contadores: ['ana', 'beto'],
      recontadores: ['rita'],
      supervisores: ['sup'],
      firmante: 'edgar',
    });
    expect(f.pedirAnaquel('ana', 1)).toBe('A');
    f.enviar('ana', 'e1', { anaquel: 'A', nivel: '1', sku: 'X', cantidad: 5 });
    f.recibir('e1');
    f.terminarNivel('ana', 'A', '1');
    f.cerrarAnaquel('ana', 'A', 0, 2);
    rechaza(() => f.ordenarRecuentoCompleto('ana', 'sup', 3), 'NO_HA_TERMINADO');
  });

  it('los folios de ANTES (regla automática) siguen recontando todo solos, y no ofrecen la orden', () => {
    const f = folioCon(20, AUTOMATICO);
    expect(deAna(f, 'recuento_completo')).toHaveLength(20);
    expect(deAna(f, 'muestra')).toEqual([]);
    expect(f.elegiblesParaRecuentoCompleto()).toEqual([]);
  });

  it('⛔ con 13 renglones o menos y UN error, la segunda ronda no tiene qué sortear: aprueba (antes el folio esperaba para siempre)', () => {
    const f = folioCon(3);
    const [t1, t2, t3] = deAna(f, 'muestra');
    for (const [t, n] of [[t1, 9], [t2, 5], [t3, 5]] as const) {
      f.tomar('rita', t.id);
      f.recontar('rita', t.id, n, 4);
    }
    expect(f.veredictos()[0]).toMatchObject({ veredicto: 'aprobado', errores: 1 });
    expect(f.todas().filter((t) => t.tipo === 'muestra' && t.ronda === 2)).toEqual([]);
  });

  it('la orden se repite desde la bitácora y da el mismo folio', () => {
    const f = folioCon(20);
    f.ordenarRecuentoCompleto('ana', 'sup', 5);
    const g = repetir(cfgRc(20), entradasDeLaBitacora(f.bitacora));
    expect(g.inconsistencias).toEqual([]);
    expect(tareasPorLlave(g.folio.todas())).toEqual(tareasPorLlave(f.todas()));
  });
});

describe('[ICR.13+13.RC] method_params: la versión dice qué regla usó el folio', () => {
  const { recuento_completo_automatico: _fuera, ...sinElParametro } = PARAMETROS_13_13;
  it('versión 1 (antes del 2026-12-07) sin el parámetro: se lee con la regla automática, porque así se abrió', () => {
    expect(leerParametrosDelMetodo({ version: 1, parametros: sinElParametro, firmante_user_id: null }).parametros.recuento_completo_automatico).toBe(1);
  });
  it('versión 2 (lo que escribe hoy abrir un folio): lo decide el supervisor, y el parámetro viaja escrito', () => {
    const abierto = parametrosParaAbrir('edgar');
    expect(abierto.version).toBe(2);
    expect(leerParametrosDelMetodo(JSON.stringify(abierto)).parametros.recuento_completo_automatico).toBe(0);
  });
  it('versión 2 SIN el parámetro no se rellena: se rechaza (ADR-056)', () => {
    rechaza(() => leerParametrosDelMetodo({ version: 2, parametros: sinElParametro, firmante_user_id: null }), 'METODO_PARAMETROS_INCOMPLETOS');
    rechaza(() => leerParametrosDelMetodo({ version: 3, parametros: PARAMETROS_13_13, firmante_user_id: null }), 'METODO_VERSION');
  });
});
