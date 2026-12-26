// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga).
/**
 * `[ICR.RD1]` El conteo y reconteo de diferencias (Edgar, 2026-12-14, D30–D36): se cuenta, se compara contra Kepler,
 * lo que no cuadra se recuenta a ciegas por ubicación, y lo que el reconteo no resuelve pasa a Prevención y queda con
 * lo de Kepler. La calidad del conteo sale del conteo y del reconteo: no hay muestra aparte.
 */
import { Folio1313, Rechazo, type ConfiguracionFolio, type Sku } from './modelo';
import { entradasDeLaBitacora, repetir, tareasPorLlave } from './repeticion';
import { leerParametrosDelMetodo, parametrosParaAbrir } from './metodo';
import { reconstruir, verificarReglas } from './invariantes';
import { PARAMETROS_13_13, PARAMETROS_DIFERENCIAS } from './reglas';
import { correr13mas13, generarAlmacen, personal } from './piso';

const NIVELES: Record<string, string[]> = { A: ['1', '2'], B: ['1', '2'] };

function cfg(kepler: Record<Sku, number>, parametros = PARAMETROS_DIFERENCIAS): ConfiguracionFolio {
  return {
    folio: 'RD-1',
    semilla: 'rd',
    anaqueles: Object.entries(NIVELES).map(([id, niveles]) => ({ id, niveles })),
    kepler,
    contadores: ['ana', 'beto'],
    recontadores: ['rita', 'raul'],
    supervisores: ['sup'],
    firmante: 'edgar',
    capitan: 'cap',
    parametros,
  };
}

let envio = 0;
/** La persona pide su anaquel, lo cuenta nivel por nivel (sin captura = vacío confirmado) y lo cierra. */
function contarAnaquel(f: Folio1313, persona: string, en: number, capturas: Record<string, [Sku, number][]>): string {
  const a = f.pedirAnaquel(persona, en)!;
  for (const nivel of NIVELES[a]) {
    const cs = capturas[nivel] ?? [];
    if (!cs.length) {
      f.declararVacio(persona, a, nivel, true);
      continue;
    }
    for (const [sku, cantidad] of cs) {
      const e = `e${++envio}`;
      f.enviar(persona, e, { anaquel: a, nivel, sku, cantidad });
      expect(f.recibir(e)).toEqual({ aceptado: true });
    }
    f.terminarNivel(persona, a, nivel);
  }
  f.cerrarAnaquel(persona, a, 0, en);
  return a;
}

const rechaza = (fn: () => unknown, codigo: string) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(Rechazo);
    expect((e as Rechazo).codigo).toBe(codigo);
    return;
  }
  throw new Error(`se esperaba el rechazo ${codigo} y pasó`);
};

const diferencias = (f: Folio1313) => f.pendientes().filter((t) => t.tipo === 'diferencia');
const tareaDe = (f: Folio1313, renglon: string) => {
  const t = diferencias(f).find((x) => x.renglon === renglon);
  expect(t, `tarea de ${renglon}`).toBeDefined();
  return t!;
};
const recontar = (f: Folio1313, quien: string, renglon: string, cantidad: number, en: number) => {
  const t = tareaDe(f, renglon);
  f.tomar(quien, t.id);
  f.recontar(quien, t.id, cantidad, en);
};
/** La regla 7: el modelo y la reconstrucción independiente dicen lo mismo, y ninguna regla se rompe. */
const sinViolaciones = (f: Folio1313) => expect(verificarReglas(f.bitacora, { finales: f.finales(), exactitud_inferior: f.acta().exactitud.inferior })).toEqual([]);

/**
 * El folio de la mayoría de las pruebas. Kepler: X 10, Y 5, Z 0, W 20, V 8.
 * ana cuenta A: X 8 y W 20 en el nivel 1, Y 5 en el 2. beto cuenta B: X 6 en el 1, Z 3 en el 2. V no lo encuentra nadie.
 */
function folioContado() {
  const f = new Folio1313(cfg({ X: 10, Y: 5, Z: 0, W: 20, V: 8 }));
  expect(contarAnaquel(f, 'ana', 1, { '1': [['X', 8], ['W', 20]], '2': [['Y', 5]] })).toBe('A');
  expect(contarAnaquel(f, 'beto', 2, { '1': [['X', 6]], '2': [['Z', 3]] })).toBe('B');
  f.terminarTrabajo('ana', 3);
  f.terminarTrabajo('beto', 3);
  return f;
}

describe('[ICR.RD1] el reparto: se recuenta por ubicación sólo lo que no cuadra', () => {
  it('lo que no cuadra nace como UN reconteo por ubicación, con su contador excluido; sin muestra ni barrido', () => {
    const f = folioContado();
    const tareas = f.todas();
    expect(tareas.filter((t) => t.tipo === 'muestra' || t.tipo === 'barrido' || t.tipo === 'dirigido' || t.tipo === 'busqueda')).toEqual([]);
    expect(diferencias(f).map((t) => [t.renglon, t.excluidos]).sort()).toEqual([
      ['A|1|X', ['ana']],
      ['B|1|X', ['beto']],
    ]);
    // W y Y cuadran contra Kepler: nadie los recuenta.
    expect(f.cajon('W')).toBe('aceptado');
    expect(f.cajon('Y')).toBe('aceptado');
  });

  it('lo sobrante y lo no encontrado pasan DIRECTO a Prevención, sin reconteo, y quedan con lo de Kepler', () => {
    const f = folioContado();
    expect(f.enPrevencion()).toEqual([
      { sku: 'V', motivo: 'no_se_encontro', contado: 0, recontado: null, kepler: 8 },
      { sku: 'Z', motivo: 'sobrante', contado: 3, recontado: null, kepler: 0 },
    ]);
    expect(f.final('V')).toBe(8);
    expect(f.final('Z')).toBe(0);
    expect(f.resolucion('V')).toEqual({ valor: 8, por: 'prevencion_no_se_encontro' });
  });

  it('lo que falta espera mientras haya anaqueles abiertos: no se recuenta ni va a Prevención antes de tiempo', () => {
    const f = new Folio1313(cfg({ X: 10 }));
    contarAnaquel(f, 'ana', 1, { '1': [['X', 4]] });
    expect(f.cajon('X')).toBe('espera');
    expect(diferencias(f)).toEqual([]);
    expect(f.enPrevencion()).toEqual([]);
    contarAnaquel(f, 'beto', 2, {});
    expect(diferencias(f).map((t) => t.renglon)).toEqual(['A|1|X']);
  });

  it('quien contó la ubicación no la recuenta (regla 5), aunque esté en las dos listas', () => {
    const f = new Folio1313({ ...cfg({ X: 10 }), recontadores: ['rita', 'ana'] });
    contarAnaquel(f, 'ana', 1, { '1': [['X', 14]] });
    contarAnaquel(f, 'beto', 2, {});
    const t = tareaDe(f, 'A|1|X');
    rechaza(() => f.tomar('ana', t.id), 'RECONTADOR_YA_LO_CONTO');
    f.tomar('rita', t.id);
  });
});

describe('[ICR.RD1] la decisión: conteo, reconteo y Kepler, sin tercer conteo', () => {
  it('el reconteo da lo de Kepler: vale Kepler; la calidad dice quién acertó en SU ubicación', () => {
    const f = folioContado();
    recontar(f, 'rita', 'A|1|X', 8, 4); // ana anotó 8: acertó
    expect(f.resolucion('X')).toBeNull(); // falta la otra ubicación
    recontar(f, 'raul', 'B|1|X', 2, 5); // beto anotó 6: falló
    expect(f.resolucion('X')).toEqual({ valor: 10, por: 'recuento_igual_a_kepler' });
    expect(f.calidadPorContador()).toEqual([
      { persona: 'ana', revisados: 1, aciertos: 1 },
      { persona: 'beto', revisados: 1, aciertos: 0 },
    ]);
    expect(f.exactitud().muestra).toEqual({ aciertos: 1, revisados: 2 });
    sinViolaciones(f);
  });

  it('el reconteo confirma el conteo: vale lo contado', () => {
    const f = folioContado();
    recontar(f, 'rita', 'A|1|X', 8, 4);
    recontar(f, 'raul', 'B|1|X', 6, 5);
    expect(f.resolucion('X')).toEqual({ valor: 14, por: 'recuento_igual_al_primero' });
    expect(f.enPrevencion().map((p) => p.sku)).toEqual(['V', 'Z']);
    sinViolaciones(f);
  });

  it('el reconteo no da ni lo contado ni lo de Kepler: pasa a Prevención con sus tres números, y no se mueve', () => {
    const f = folioContado();
    recontar(f, 'rita', 'A|1|X', 8, 4);
    recontar(f, 'raul', 'B|1|X', 0, 5);
    expect(f.enPrevencion().find((p) => p.sku === 'X')).toEqual({ sku: 'X', motivo: 'reconteo_no_cuadra', contado: 14, recontado: 8, kepler: 10 });
    expect(f.final('X')).toBe(10);
    expect(f.pendientes().filter((t) => t.sku === 'X')).toEqual([]); // ni tercer conteo ni búsqueda
    sinViolaciones(f);
  });
});

describe('[ICR.RD1] la hora de corte (D33)', () => {
  it('sólo el supervisor o el capitán, con todo contado, y una sola vez', () => {
    const f = new Folio1313(cfg({ X: 10 }));
    contarAnaquel(f, 'ana', 1, { '1': [['X', 14]] });
    rechaza(() => f.cortarReconteo('sup', 2), 'ANAQUELES_ABIERTOS');
    contarAnaquel(f, 'beto', 2, {});
    rechaza(() => f.cortarReconteo('ana', 3), 'NO_PUEDE_CORTAR');
    f.cortarReconteo('cap', 3);
    rechaza(() => f.cortarReconteo('sup', 4), 'YA_SE_CORTO');
  });

  it('lo que no se alcanzó a recontar se cancela CON su motivo y pasa a Prevención con nombre, nunca en silencio', () => {
    const f = folioContado();
    const t = tareaDe(f, 'A|1|X');
    f.tomar('rita', t.id); // tomada, sin hacer
    recontar(f, 'raul', 'B|1|X', 6, 4);
    f.cortarReconteo('sup', 5);
    expect(diferencias(f)).toEqual([]);
    expect(f.bitacora.filter((e) => e.e === 'cancelar_tarea')).toEqual([{ e: 'cancelar_tarea', tarea: t.id, motivo: 'hora de corte: pasa a Prevención' }]);
    expect(f.enPrevencion().find((p) => p.sku === 'X')).toMatchObject({ motivo: 'corte', kepler: 10 });
    rechaza(() => f.recontar('rita', t.id, 8, 6), 'TAREA_NO_ES_TUYA');
    // La ubicación que sí se recontó cuenta para la calidad de beto.
    expect(f.calidadPorContador()).toEqual([{ persona: 'beto', revisados: 1, aciertos: 1 }]);
    sinViolaciones(f);
  });

  it('el 13+13 de La Piedad no tiene hora de corte, y el flujo de diferencias no ordena recuentos completos', () => {
    const clasico = new Folio1313(cfg({ X: 10 }, PARAMETROS_13_13));
    rechaza(() => clasico.cortarReconteo('sup', 1), 'NO_ES_FLUJO_DE_DIFERENCIAS');
    const f = folioContado();
    rechaza(() => f.ordenarRecuentoCompleto('ana', 'sup', 4), 'NO_APLICA_AL_FLUJO');
  });
});

describe('[ICR.RD1] el acta: todo contado y el recuento terminado; la exactitud se reporta', () => {
  it('con un reconteo vivo no cumple; resuelto todo, cumple y se firma', () => {
    const f = new Folio1313(cfg({ X: 10, W: 20 }));
    contarAnaquel(f, 'ana', 1, { '1': [['X', 14], ['W', 20]] });
    contarAnaquel(f, 'beto', 2, {});
    const antes = f.acta();
    expect(antes.condiciones.map((c) => [c.numero, c.cumple])).toEqual([
      [1, true],
      [2, false],
      [3, true], // [ICR.RD14] la exactitud es un reporte: medida, no compara contra ninguna meta
    ]);
    expect(antes.condiciones.filter((c) => c.informativa).map((c) => c.numero)).toEqual([3]);
    expect(antes.cumple).toBe(false);
    rechaza(() => f.firmar('edgar'), 'ACTA_NO_CUMPLE');
    recontar(f, 'rita', 'A|1|X', 10, 2);
    const a = f.acta();
    expect(a.exactitud).toMatchObject({ medida: true, inferior: 1, universo: 2, verificados: 2 });
    expect(a.cumple).toBe(true);
    f.firmar('edgar');
    sinViolaciones(f);
  });

  it('[ICR.RD14] lo de Prevención no cuenta como verificado, la exactitud se dice como es, y NO frena la firma', () => {
    const f = folioContado();
    recontar(f, 'rita', 'A|1|X', 8, 4);
    recontar(f, 'raul', 'B|1|X', 2, 5);
    // X, Y, W verificados; Z y V en Prevención.
    expect(f.exactitud()).toMatchObject({ medida: true, universo: 5, verificados: 3, sin_verificar: 2, inferior: 0.6 });
    const a = f.acta();
    expect(a.condiciones[2]).toMatchObject({ numero: 3, nombre: 'Exactitud del inventario', informativa: true });
    expect(a.condiciones[2].detalle).toMatch(/^60\.0 %: 3 de 5 productos/);
    expect(a.cumple).toBe(true);
    f.firmar('edgar');
    sinViolaciones(f);
  });

  it('⛔ [ICR.RD14] un folio que nadie ha empezado (sin anaqueles en la cola) no cumple ni se firma', () => {
    const f = new Folio1313({ ...cfg({ X: 10 }), anaqueles: [] });
    const a = f.acta();
    expect(a.condiciones[0]).toMatchObject({ cumple: false, detalle: 'nadie ha empezado a contar' });
    expect(a.condiciones[1]).toMatchObject({ medida: false, cumple: false });
    expect(a.exactitud).toMatchObject({ medida: false, inferior: null });
    expect(a.cumple).toBe(false);
    rechaza(() => f.firmar('edgar'), 'ACTA_NO_CUMPLE');
  });

  it('[ICR.RD14] el 13+13 de cinco condiciones conserva su meta', () => {
    const f = new Folio1313(cfg({ X: 10 }, PARAMETROS_13_13));
    expect(f.acta().condiciones[2]).toMatchObject({ numero: 3, nombre: 'Exactitud del inventario, límite inferior ≥ 95 %' });
    expect(f.acta().condiciones.some((c) => c.informativa)).toBe(false);
  });

  it('con anaqueles abiertos la exactitud NO está medida: no se pinta como cero', () => {
    const f = new Folio1313(cfg({ X: 10 }));
    contarAnaquel(f, 'ana', 1, { '1': [['X', 10]] });
    expect(f.exactitud()).toMatchObject({ medida: false, inferior: null });
  });
});

describe('[ICR.RD1] la regla 7 y la repetición', () => {
  it('⛔ cada parte rota a propósito, la reconstrucción la ve', () => {
    const f = folioContado();
    recontar(f, 'rita', 'A|1|X', 8, 4);
    recontar(f, 'raul', 'B|1|X', 0, 5);
    sinViolaciones(f);
    // Si el sistema moviera lo de Prevención (X al reconteo, 8), la regla 7 lo ve.
    expect(verificarReglas(f.bitacora, { finales: { ...f.finales(), X: 8 } }).map((v) => v.regla)).toEqual([7]);
    // Sin el «abrir» del flujo, la reconstrucción no sabe que es de diferencias y ya no dice lo mismo.
    const sinFlujo = f.bitacora.map((e) => (e.e === 'abrir' ? { ...e, flujo_diferencias: undefined } : e));
    expect(verificarReglas(sinFlujo, { finales: f.finales() }).some((v) => v.regla === 7)).toBe(true);
    // Un «cumple» firmado con un reconteo vivo es la regla 8.
    const g = folioContado();
    const conFirmaFalsa = [...g.bitacora, { e: 'firmar' as const, por: 'edgar', cumple: true, forzada_motivo: null, exactitud_inferior: 1 }];
    expect(verificarReglas(conFirmaFalsa).map((v) => v.regla)).toContain(8);
  });

  it('la reconstrucción independiente nombra lo de Prevención', () => {
    const f = folioContado();
    recontar(f, 'rita', 'A|1|X', 8, 4);
    recontar(f, 'raul', 'B|1|X', 0, 5);
    expect(reconstruir(f.bitacora).prevencion).toEqual(['V', 'X', 'Z']);
  });

  it('repetir la bitácora (con el corte) da el mismo folio', () => {
    const f = folioContado();
    recontar(f, 'raul', 'B|1|X', 6, 4);
    f.cortarReconteo('sup', 5);
    const r = repetir(cfg({ X: 10, Y: 5, Z: 0, W: 20, V: 8 }), entradasDeLaBitacora(f.bitacora));
    expect(r.inconsistencias).toEqual([]);
    expect(tareasPorLlave(r.folio.todas())).toEqual(tareasPorLlave(f.todas()));
    expect(r.folio.finales()).toEqual(f.finales());
    expect(r.folio.enPrevencion()).toEqual(f.enPrevencion());
    expect(r.folio.calidadPorContador()).toEqual(f.calidadPorContador());
  });
});

describe('[ICR.RD1] method_params: el flujo queda escrito en el folio', () => {
  it('abrir con el flujo de diferencias escribe la versión 3 y se lee igual', () => {
    const m = parametrosParaAbrir('edgar', PARAMETROS_DIFERENCIAS);
    expect(m.version).toBe(3);
    expect(leerParametrosDelMetodo(JSON.stringify(m)).parametros.flujo_diferencias).toBe(1);
  });

  it('un folio de antes (versión 2) se lee con el flujo 0: así se abrió', () => {
    const { flujo_diferencias: _fuera, ...v2 } = PARAMETROS_13_13;
    expect(leerParametrosDelMetodo({ version: 2, parametros: v2, firmante_user_id: null }).parametros.flujo_diferencias).toBe(0);
    expect(parametrosParaAbrir('edgar').version).toBe(2);
  });
});

describe('[ICR.RD1] a escala de La Piedad, en el piso simulado', () => {
  it('el mismo almacén y la misma gente: menos de la mitad de las tareas, sólo reconteos de ubicación, y ninguna regla rota', () => {
    // 3,287 productos como INV-2026-00027; 34 contadores; un cuarto de Kepler distinto de la verdad.
    const alm = generarAlmacen('lp', { anaqueles: 200, niveles: 5, productos: 3287, enDos: 0.3, keplerDifiere: 0.25, fantasmas: 0.03 });
    const gente = personal(34, 12);
    const conducta = { errorBase: 0.08, omision: 0.02 };
    const clasico = correr13mas13('lp', alm, gente, conducta);
    const f = correr13mas13('lp', alm, gente, conducta, PARAMETROS_DIFERENCIAS);
    expect(f.todas().length).toBeLessThan(clasico.todas().length / 2);
    expect(new Set(f.todas().map((t) => t.tipo))).toEqual(new Set(['diferencia']));
    expect(f.pendientes()).toEqual([]);
    expect(f.enPrevencion().length).toBeGreaterThan(0);
    expect(f.exactitud().muestra.revisados).toBe(f.todas().length);
    expect(verificarReglas(f.bitacora, { finales: f.finales(), exactitud_inferior: f.acta().exactitud.inferior })).toEqual([]);
  });
});
