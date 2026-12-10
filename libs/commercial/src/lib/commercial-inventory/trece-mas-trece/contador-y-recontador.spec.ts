/**
 * `[ICR.13+13.E13]` La misma gente cuenta y recuenta (Edgar, 2026-12-08): *«será la misma gente, que se pueda recontar
 * pero no en el que contaron ellos»*.
 *
 * Lo que pasó en la prueba de La Piedad Abastos: a los tres contadores se les dio el papel de recontador para que
 * recontaran, y la reconstrucción del folio DESCARTÓ sus capturas del primer conteo (el papel se leía al momento, no
 * por lo que la persona hizo): canceló 97 dirigidos y 39 de muestra y pidió búsquedas para casi todo.
 *
 * Aquí se prueba, sin base:
 *  1. lo que capturó en el primer conteo cuenta como primer conteo, y su muestra se sortea igual;
 *  2. nunca recibe una tarea de lo que ÉL contó (renglón, anaquel o producto), aunque lo haya anotado DESPUÉS de que
 *     la tarea nació; todo lo demás sí lo puede tomar;
 *  3. un recuento suyo sobre lo ajeno vale como recuento;
 *  y el CONTROL con la forma de la base: el caso de hoy ya no cancela muestras ni dirigidos.
 */
// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga).
import { Folio1313, Rechazo, VACIO, llaveDeTarea, type ConfiguracionFolio, type Tarea } from './modelo';
import { entradasDeLaBitacora, repetir, tareasPorLlave } from './repeticion';
import { verificarReglas } from './invariantes';
import { armarRepeticion, type FilaDeTarea, type LecturaParaRepetir } from './entradas-de-la-base';
import { diagnosticar13, filaDeTareaNueva } from './reconciliador';
import { METODO_13_13, parametrosParaAbrir } from './metodo';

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

// ── El modelo ─────────────────────────────────────────────────────────────────────────────────────

const GENTE = ['ana', 'beto', 'caro'];

/** Los tres cuentan y los tres recuentan. Kepler: X de más (ana anota 25), W que nadie encontró (beto anota 0), Z que nadie vio. */
const cfgMisma = (recontadores: readonly string[] = GENTE): ConfiguracionFolio => ({
  folio: 'T-e13',
  semilla: 's-e13',
  anaqueles: [
    { id: 'A', niveles: ['1', '2'] },
    { id: 'B', niveles: ['1', '2'] },
    { id: 'C', niveles: ['1', '2'] },
  ],
  kepler: { X: 10, P1: 5, P2: 3, R1: 6, Y: 5, W: 7, Q1: 4, Z: 4 },
  contadores: [...GENTE],
  recontadores: [...recontadores],
  supervisores: ['sup'],
  firmante: 'edgar',
});

/** Lo que cada quien anotó en el primer conteo (además, caro declara vacío C-2). */
const ANOTADO: [string, string, string, string, number][] = [
  ['ana', 'A', '1', 'X', 25],
  ['ana', 'A', '1', 'P1', 5],
  ['ana', 'A', '2', 'P2', 3],
  ['caro', 'C', '1', 'X', 2],
  ['caro', 'C', '1', 'R1', 6],
  ['beto', 'B', '1', 'Y', 5],
  ['beto', 'B', '1', 'W', 0],
  ['beto', 'B', '2', 'Q1', 4],
];

/** ¿La persona contó lo que la tarea recuenta? Calculado aparte del modelo, con la regla 5 de la especificación. */
function conto(p: string, t: Tarea): boolean {
  const suyos = ANOTADO.filter((a) => a[0] === p).map((a) => ({ anaquel: a[1], nivel: a[2], sku: a[3] }));
  if (p === 'caro') suyos.push({ anaquel: 'C', nivel: '2', sku: VACIO });
  if (t.renglon) return suyos.some((s) => `${s.anaquel}|${s.nivel}|${s.sku}` === t.renglon);
  if (t.tipo === 'barrido') return suyos.some((s) => s.anaquel === t.anaquel);
  return suyos.some((s) => s.sku === t.sku);
}

/**
 * El piso: ana cuenta A (X de más: su dirigido nace en cuanto cierra) y termina; caro anota X en C DESPUÉS de que nació
 * ese dirigido, intenta tomarlo y cierra; beto cuenta B (W en cero) y, al cerrar el último anaquel, todos terminaron.
 */
function contarLaMismaGente(recontadores: readonly string[] = GENTE) {
  const f = new Folio1313(cfgMisma(recontadores));
  for (const [p, a] of [['ana', 'A'], ['beto', 'B'], ['caro', 'C']]) expect(f.pedirAnaquel(p, 0)).toBe(a);
  let n = 0;
  const anotar = (p: string, anaquel: string, nivel: string) => {
    for (const [q, a, nv, sku, cantidad] of ANOTADO) {
      if (q !== p || a !== anaquel || nv !== nivel) continue;
      const envio = `e${++n}`;
      f.enviar(p, envio, { anaquel: a, nivel: nv, sku, cantidad });
      expect(f.recibir(envio)).toEqual({ aceptado: true });
    }
  };
  anotar('ana', 'A', '1');
  anotar('ana', 'A', '2');
  f.terminarNivel('ana', 'A', '1');
  f.terminarNivel('ana', 'A', '2');
  f.cerrarAnaquel('ana', 'A', 0, 1);
  f.terminarTrabajo('ana', 1);
  anotar('caro', 'C', '1');
  f.terminarNivel('caro', 'C', '1');
  const dirigidoX = f.pendientes().find((t) => t.tipo === 'dirigido' && t.sku === 'X')!;
  let rechazoCaro: string | null = null;
  try {
    f.tomar('caro', dirigidoX.id);
  } catch (e) {
    if (!(e instanceof Rechazo)) throw e;
    rechazoCaro = e.codigo;
  }
  f.declararVacio('caro', 'C', '2', true);
  f.cerrarAnaquel('caro', 'C', 0, 2);
  f.terminarTrabajo('caro', 2);
  anotar('beto', 'B', '1');
  anotar('beto', 'B', '2');
  f.terminarNivel('beto', 'B', '1');
  f.terminarNivel('beto', 'B', '2');
  f.cerrarAnaquel('beto', 'B', 0, 3);
  return { f, dirigidoX, rechazoCaro };
}

describe('[ICR.13+13.E13] la misma gente cuenta y recuenta: el modelo', () => {
  it('(1) lo que capturó en el primer conteo cuenta como primer conteo, y su muestra se sortea igual', () => {
    const { f } = contarLaMismaGente();
    for (const p of GENTE) expect(f.renglonesDeLaPersona(p), p).toBe(3);
    expect(f.contado('X')).toBe(27);
    expect(f.veredictos().map((v) => [v.persona, v.veredicto]).sort()).toEqual([
      ['ana', 'en_curso'],
      ['beto', 'en_curso'],
      ['caro', 'en_curso'],
    ]);
    for (const p of GENTE) {
      const suya = f.pendientes().filter((t) => t.tipo === 'muestra' && t.de === p);
      expect(suya, p).toHaveLength(3);
      expect(suya.every((t) => t.excluidos.includes(p)), p).toBe(true);
    }
  });

  it('(2) nunca recibe una tarea de lo que ELLA contó —renglón, anaquel o producto—, aunque lo anotara después de que nació; lo demás sí lo toma', () => {
    const { f, dirigidoX, rechazoCaro } = contarLaMismaGente();
    // El dirigido de X nació antes de que caro anotara X: sus excluidos no la nombran, y aun así no lo toma.
    expect(dirigidoX.excluidos).toEqual(['ana']);
    expect(rechazoCaro).toBe('RECONTADOR_YA_LO_CONTO');
    // beto anotó W en cero: su búsqueda lo excluye a él (nadie encontró W, pero beto sí lo contó).
    const vivas = f.pendientes();
    expect(vivas.find((t) => t.tipo === 'busqueda' && t.sku === 'W')?.excluidos).toEqual(['beto']);
    expect(vivas.find((t) => t.tipo === 'busqueda' && t.sku === 'Z')?.excluidos).toEqual([]);
    expect([...new Set(vivas.map((t) => t.tipo))].sort()).toEqual(['barrido', 'busqueda', 'dirigido', 'muestra']);

    const entradas = entradasDeLaBitacora(f.bitacora);
    let negadas = 0;
    let dadas = 0;
    for (const t of vivas)
      for (const p of GENTE) {
        // Un folio nuevo por intento: tomar cambia el estado.
        const g = repetir(cfgMisma(), entradas).folio;
        const id = g.tareaVivaPorLlave(llaveDeTarea(t))!.id;
        if (conto(p, t)) {
          rechaza(() => g.tomar(p, id), 'RECONTADOR_YA_LO_CONTO');
          negadas++;
        } else {
          expect(g.tomar(p, id).dueno, `${p} toma ${llaveDeTarea(t)}`).toBe(p);
          dadas++;
        }
      }
    expect(negadas).toBeGreaterThan(0);
    expect(dadas).toBeGreaterThan(0);
  });

  it('(3) un recuento suyo sobre lo AJENO vale: decide el producto, avanza la muestra del otro, y la regla 5 lo acepta', () => {
    const { f } = contarLaMismaGente();
    const vivas = f.pendientes();
    const muestraDeBeto = vivas.find((t) => t.tipo === 'muestra' && t.de === 'beto' && t.renglon === 'B|1|Y')!;
    f.tomar('ana', muestraDeBeto.id);
    f.recontar('ana', muestraDeBeto.id, 5, 4);
    const dirigidoX = vivas.find((t) => t.tipo === 'dirigido' && t.sku === 'X')!;
    f.tomar('beto', dirigidoX.id);
    f.recontar('beto', dirigidoX.id, 27, 5);
    const buscaW = vivas.find((t) => t.tipo === 'busqueda' && t.sku === 'W')!;
    f.tomar('caro', buscaW.id);
    f.buscar('caro', buscaW.id, 7);
    expect([muestraDeBeto, dirigidoX, buscaW].map((t) => f.estadoDe(t.id))).toEqual(['hecha', 'hecha', 'hecha']);
    expect(f.final('X')).toBe(27); // el recuento de beto coincide con el primer conteo: la diferencia es real
    expect(f.final('W')).toBe(7);
    expect(f.exactitud().muestra).toEqual({ aciertos: 1, revisados: 1 }); // el recuento de ana cuenta para la muestra de beto
    expect(verificarReglas(f.bitacora).filter((v) => v.regla === 5 || v.regla === 6)).toEqual([]);
    // La base lo repite igual: ningún recuento de la misma gente queda inconsistente.
    const r = repetir(cfgMisma(), entradasDeLaBitacora(f.bitacora));
    expect(r.inconsistencias).toEqual([]);
    expect(tareasPorLlave(r.folio.todas())).toEqual(tareasPorLlave(f.todas()));
  });

  it('quien tomó el dirigido y DESPUÉS anotó ese producto en su conteo ya no lo hace (regla 5 también al hacer)', () => {
    const tomaYLuegoAnota = (anotaX: boolean) => {
      const f = new Folio1313(cfgMisma());
      f.pedirAnaquel('ana', 0);
      f.pedirAnaquel('beto', 0);
      f.enviar('ana', 'e1', { anaquel: 'A', nivel: '1', sku: 'X', cantidad: 25 });
      f.recibir('e1');
      f.terminarNivel('ana', 'A', '1');
      f.declararVacio('ana', 'A', '2', true);
      f.cerrarAnaquel('ana', 'A', 0, 1);
      const d = f.pendientes().find((t) => t.tipo === 'dirigido' && t.sku === 'X')!;
      f.tomar('beto', d.id); // beto todavía no ha anotado X
      if (anotaX) {
        f.enviar('beto', 'e2', { anaquel: 'B', nivel: '1', sku: 'X', cantidad: 3 });
        f.recibir('e2');
      }
      return { f, d };
    };
    const { f, d } = tomaYLuegoAnota(true);
    rechaza(() => f.recontar('beto', d.id, 28, 2), 'RECONTADOR_YA_LO_CONTO');
    expect(f.estadoDe(d.id)).toBe('tomada');
    // CONTROL: sin esa captura, el mismo recuento sí se hace.
    const sin = tomaYLuegoAnota(false);
    sin.f.recontar('beto', sin.d.id, 25, 2);
    expect(sin.f.estadoDe(sin.d.id)).toBe('hecha');
  });

  it('el papel sigue siendo la llave: quien sólo es contador no toma recuentos, y el tercer conteo sigue siendo del supervisor', () => {
    const soloAna = contarLaMismaGente(['ana']).f;
    const deAna = soloAna.pendientes().find((t) => t.tipo === 'muestra' && t.de === 'ana')!;
    const deBeto = soloAna.pendientes().find((t) => t.tipo === 'muestra' && t.de === 'beto')!;
    rechaza(() => soloAna.tomar('beto', deAna.id), 'NO_ES_RECONTADOR');
    rechaza(() => soloAna.tomar('sup', deBeto.id), 'NO_ES_RECONTADOR');
    expect(soloAna.tomar('ana', deBeto.id).dueno).toBe('ana');

    const { f } = contarLaMismaGente();
    const dirigidoX = f.pendientes().find((t) => t.tipo === 'dirigido' && t.sku === 'X')!;
    f.tomar('beto', dirigidoX.id);
    f.recontar('beto', dirigidoX.id, 15, 4); // primero 27, Kepler 10, recuento 15: tres testigos distintos
    const tercero = f.pendientes().find((t) => t.tipo === 'tercer_conteo' && t.sku === 'X')!;
    expect(tercero.excluidos).toEqual(['ana', 'beto']);
    rechaza(() => f.tomar('caro', tercero.id), 'NO_ES_SUPERVISOR');
    expect(f.tomar('sup', tercero.id).dueno).toBe('sup');
  });
});

// ── La reconstrucción desde la base (lo que corre el reconciliador) ────────────────────────────────

describe('[ICR.13+13.E13] el caso de hoy, con la forma de la base: dar el papel de recontador a quien contó ya no cancela nada', () => {
  const u = (s: string) => `00000000-0000-4000-8000-${s.padStart(12, '0')}`;
  const C = [u('c1'), u('c2'), u('c3')];
  const SUP = u('5a');
  const T0 = Date.parse('2026-12-08T15:00:00.000Z');
  const hora = (min: number) => new Date(T0 + min * 60000).toISOString();

  /**
   * Tres contadores, un anaquel de dos niveles cada uno, 15 renglones cada uno (la muestra es de 13). En cada anaquel
   * 3 productos se contaron de más (su dirigido nace al cerrar) y 2 de menos (nace al cerrar el último); y un producto
   * de Kepler que nadie vio (búsqueda). El «terminó» de cada uno lo escribió la cola en su fila de contador.
   */
  function laBase(): LecturaParaRepetir {
    const niveles: LecturaParaRepetir['niveles'] = [];
    const racks: LecturaParaRepetir['racks'] = [];
    const items: LecturaParaRepetir['items'] = [];
    const capturas: LecturaParaRepetir['capturas'] = [];
    C.forEach((c, k) => {
      const a = `R${k + 1}`;
      niveles.push({ aisle_id: a, bin_id: `${a}-1` }, { aisle_id: a, bin_id: `${a}-2` });
      racks.push({ aisle_id: a, pass: 1, status: 'done', finished_by: c, finished_at: hora(10 * (k + 1) + 5), seal_status: null });
      for (let j = 1; j <= 15; j++) {
        const id = `I${k + 1}-${j}`;
        items.push({ item_id: id, product_id: `P${k + 1}-${j}`, expected_qty: j % 5 === 0 ? 6 : j % 7 === 0 ? 14 : 10, count_1: 10 });
        capturas.push({
          scan_uuid: `s${k + 1}-${j}`,
          item_id: id,
          slot: 'count_1',
          aisle_id: a,
          applied_by: c,
          applied_at: hora(10 * (k + 1) + j / 10),
          quantity_native: 10,
          capture_kind: 'add',
          undoes_scan_uuid: null,
          bin_id: `${a}-${j % 2 ? 1 : 2}`,
          unit: null,
          unit_factor: null,
        });
      }
    });
    items.push({ item_id: 'FANTASMA', product_id: 'P-F', expected_qty: 5, count_1: null });
    return {
      folio: {
        id: 'F-e13',
        tenant_id: 'T',
        folio: 'LPA-13-PRUEBA',
        status: 'counting',
        method: METODO_13_13,
        method_params: parametrosParaAbrir(SUP),
        sample_seed: 'semilla-e13',
        started_at: hora(0),
        created_at: hora(0),
        paused_until: null,
        cut_at: hora(0),
      },
      roles: [...C.map((c, k) => ({ user_id: c, rol: 'counter', work_finished_at: hora(10 * (k + 1) + 6) })), { user_id: SUP, rol: 'supervisor', work_finished_at: null }],
      niveles,
      racks,
      items,
      capturas,
      vacios: [],
      vistas: [],
      tareas: [],
    };
  }

  const recontador = (c: string) => ({ user_id: c, rol: 'recounter', work_finished_at: null });

  /** Las tareas vivas del modelo, escritas como las escribe el reconciliador. */
  const comoEnLaBase = (ts: readonly Tarea[]): FilaDeTarea[] =>
    ts.map((t, i) => {
      const f = filaDeTareaNueva(t, { tenant_id: 'T', count_id: 'F-e13', actor: null, productoDe: new Map() });
      return {
        id: `db-${i}`,
        list: String(f['list']),
        status: 'pendiente',
        item_id: (f['item_id'] as string | undefined) ?? null,
        bin_id: (f['bin_id'] as string | undefined) ?? null,
        aisle_id: (f['aisle_id'] as string | undefined) ?? null,
        sample_round: (f['sample_round'] as number | null | undefined) ?? null,
        reviewed_user_id: (f['reviewed_user_id'] as string | null | undefined) ?? null,
        excluded_user_ids: f['excluded_user_ids'] as string[],
        taken_by: null,
        taken_at: null,
        recounted_by: null,
        recounted_at: null,
        quantity: null,
        parent_id: null,
        cancel_reason: null,
        created_at: hora(36),
        orden: i,
      };
    });

  const reconstruir = (l: LecturaParaRepetir) => {
    const a = armarRepeticion(l);
    const r = repetir(a.cfg, a.entradas);
    return { a, r, d: diagnosticar13({ l, a, r }) };
  };
  const porTipo = (ts: readonly { tipo?: string; list?: string }[]) => {
    const n: Record<string, number> = {};
    for (const t of ts) n[(t.tipo ?? t.list)!] = (n[(t.tipo ?? t.list)!] ?? 0) + 1;
    return n;
  };

  /** Antes de darles el papel: lo que el motor pidió, ya escrito en la base; y c1 recuenta un renglón de la muestra de c2. */
  function hoy(roles: LecturaParaRepetir['roles']): LecturaParaRepetir {
    const l0 = laBase();
    const r0 = reconstruir(l0);
    expect(r0.r.inconsistencias).toEqual([]);
    expect(r0.a.no_modelado).toEqual([]);
    expect(porTipo(r0.r.folio.pendientes())).toEqual({ muestra: 39, dirigido: 15, busqueda: 1, barrido: 1 });
    const tareas = comoEnLaBase(r0.r.folio.pendientes());
    const ajena = tareas.find((t) => t.list === 'muestra' && t.reviewed_user_id === C[1])!;
    Object.assign(ajena, { status: 'hecha', taken_by: C[0], taken_at: hora(40), recounted_by: C[0], recounted_at: hora(41), quantity: 10 });
    return { ...l0, roles, tareas };
  }

  it('⭐ CONTROL: los tres pasan a ser TAMBIÉN recontadores tras cerrar sus anaqueles: nada se cancela, nada nuevo, y el recuento de c1 sobre lo de c2 vale', () => {
    const l = hoy([...laBase().roles, ...C.map(recontador)]);
    const { a, r, d } = reconstruir(l);
    expect(a.no_modelado).toEqual([]);
    expect(a.cfg.contadores).toEqual([...C].sort());
    expect(a.cfg.recontadores).toEqual([...C].sort());
    expect(r.inconsistencias).toEqual([]);
    expect(d.sobran).toEqual([]); // ni muestras ni dirigidos cancelados
    expect(d.faltan).toEqual([]);
    expect(porTipo(r.folio.pendientes())).toEqual({ muestra: 38, dirigido: 15, busqueda: 1, barrido: 1 });
    expect(r.folio.exactitud().muestra).toEqual({ aciertos: 1, revisados: 1 });
    expect(d.capturas_vs_count_1.no_cuadran).toEqual([]);
  });

  it('⭐ `[E9]` el contador SIN papel de recontador también recuenta lo ajeno: la reconstrucción lo acepta; lo suyo, nunca', () => {
    const l = hoy(laBase().roles); // sólo filas de contador (y el supervisor): nadie le cambió el papel
    const { a, r, d } = reconstruir(l);
    expect(a.cfg.recontadores).toEqual([...C].sort());
    expect(a.cfg.recontadores).not.toContain(SUP);
    expect(r.inconsistencias).toEqual([]);
    expect(d.sobran).toEqual([]);
    // CONTROL: la base dice que c1 tomó un renglón de SU muestra: el modelo lo declara y no lo aplica.
    const propia = l.tareas.find((t) => t.list === 'muestra' && t.reviewed_user_id === C[0] && t.status === 'pendiente')!;
    Object.assign(propia, { status: 'tomada', taken_by: C[0], taken_at: hora(43) });
    expect(reconstruir(l).r.inconsistencias.map((x) => [x.codigo, x.entrada.k])).toEqual([['RECONTADOR_YA_LO_CONTO', 'tomar']]);
  });

  it('⛔ CONTROL negativo: si la reconstrucción tirara las capturas de quien también es recontador (lo de antes), la misma comparación SÍ lo ve', () => {
    const l = hoy([...laBase().roles, ...C.map(recontador)]);
    const sinSusCapturas = { ...l, capturas: l.capturas.filter((c) => c.applied_by !== C[0]) };
    const { d } = reconstruir(sinSusCapturas);
    const canceladas = d.sobran.map(([k]) => k.split('|')[0]);
    expect(canceladas).toContain('muestra');
    expect(canceladas).toContain('dirigido');
    expect(d.capturas_vs_count_1.no_cuadran.length).toBe(15);
  });

  it('la base como quedó hoy (sus filas de contador se borraron al darles el papel): sus capturas siguen siendo su primer conteo', () => {
    const l = hoy([{ user_id: SUP, rol: 'supervisor', work_finished_at: null }, ...C.map(recontador)]);
    const { a, r, d } = reconstruir(l);
    expect(a.no_modelado).toEqual([]);
    expect(a.cfg.contadores).toEqual([...C].sort());
    expect(r.inconsistencias).toEqual([]);
    // Con todos los anaqueles cerrados, su muestra se sorteó al cerrar el último: la misma.
    expect(d.sobran).toEqual([]);
    expect(d.faltan).toEqual([]);
  });

  it('⚠️ pero sin la fila de contador su «terminó» se pierde: con un anaquel abierto, su muestra espera al último cierre (por eso la fila de contador NO se borra)', () => {
    const conAnaquelAbierto = (roles: LecturaParaRepetir['roles']): LecturaParaRepetir => {
      const l = laBase();
      l.racks[2] = { ...l.racks[2], status: 'counting', finished_by: null, finished_at: null };
      const r0 = reconstruir(l);
      const muestras = r0.r.folio.pendientes().filter((t) => t.tipo === 'muestra');
      expect(new Set(muestras.map((t) => t.de))).toEqual(new Set([C[0], C[1], C[2]]));
      return { ...l, roles, tareas: comoEnLaBase(muestras.filter((t) => t.de !== C[2])) };
    };
    const conFila = reconstruir(conAnaquelAbierto([...laBase().roles, ...C.map(recontador)]));
    expect(conFila.d.sobran).toEqual([]);
    const sinFila = reconstruir(conAnaquelAbierto([{ user_id: SUP, rol: 'supervisor', work_finished_at: null }, ...C.map(recontador)]));
    expect(sinFila.d.sobran.map(([k]) => k.split('|')[0])).toEqual(Array(26).fill('muestra'));
  });
});
