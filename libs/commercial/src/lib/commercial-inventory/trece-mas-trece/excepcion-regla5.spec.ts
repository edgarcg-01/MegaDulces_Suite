/**
 * `[ICR.13+13.E14]` La excepción a la regla 5 (Edgar, 2026-12-08): *«será la misma gente; que se pueda recontar pero no en
 * el que contaron ellos. Si no existe más gente disponible, hacer la excepción»* y *«yo autorizo la excepción»*.
 *
 * Aquí se prueba, sin base:
 *  1. CONTROL: sin excepción, una tarea que contaron todos los que tienen el papel NO la toma nadie (está atorada);
 *  2. la compuerta: sólo el supervisor del folio o el capitán, nunca a sí mismo, con motivo, a quien contó eso, sin
 *     levantar la regla 6, y sólo si de verdad no queda nadie más;
 *  3. con la excepción, ESA persona (y sólo ella) la toma y la hace; la bitácora y el acta la dicen;
 *  4. la regla 5 sobre la bitácora la acepta sólo registrada antes (prueba negativa: sin el evento, roja);
 *  5. la repetición desde la base la reproduce, leída de la nota de la tarea (y sin la nota, la toma es inconsistente).
 */
// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga).
import { Folio1313, Rechazo, type ConfiguracionFolio, type Evento } from './modelo';
import { entradasDeLaBitacora, repetir, tareasPorLlave } from './repeticion';
import { excepcionesDeLaBitacora, verificarReglas } from './invariantes';
import { armarRepeticion, excepcionesDeLaNota, notaConExcepcion, notaLegible, type FilaDeTarea, type LecturaParaRepetir } from './entradas-de-la-base';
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

const MOTIVO = 'Sin más gente disponible';

/** ana y beto cuentan y recuentan; X se cuenta en los dos anaqueles (14 contra 10 de Kepler): su dirigido lo contaron los dos. */
const cfg = (extra: Partial<ConfiguracionFolio> = {}): ConfiguracionFolio => ({
  folio: 'T-e14',
  semilla: 's-e14',
  anaqueles: [
    { id: 'A', niveles: ['1'] },
    { id: 'B', niveles: ['1'] },
  ],
  kepler: { X: 10, Y: 5 },
  contadores: ['ana', 'beto'],
  recontadores: ['ana', 'beto'],
  supervisores: ['sup', 'sup2'],
  capitan: 'cap',
  firmante: 'edgar',
  ...extra,
});

function piso(extra: Partial<ConfiguracionFolio> = {}) {
  const f = new Folio1313(cfg(extra));
  expect(f.pedirAnaquel('ana', 0)).toBe('A');
  expect(f.pedirAnaquel('beto', 0)).toBe('B');
  f.enviar('ana', 'e1', { anaquel: 'A', nivel: '1', sku: 'X', cantidad: 7 });
  expect(f.recibir('e1')).toEqual({ aceptado: true });
  f.terminarNivel('ana', 'A', '1');
  f.cerrarAnaquel('ana', 'A', 0, 1);
  f.terminarTrabajo('ana', 1);
  f.enviar('beto', 'e2', { anaquel: 'B', nivel: '1', sku: 'X', cantidad: 7 });
  f.enviar('beto', 'e3', { anaquel: 'B', nivel: '1', sku: 'Y', cantidad: 5 });
  expect(f.recibir('e2')).toEqual({ aceptado: true });
  expect(f.recibir('e3')).toEqual({ aceptado: true });
  f.terminarNivel('beto', 'B', '1');
  f.cerrarAnaquel('beto', 'B', 0, 2);
  const dirigido = f.pendientes().find((t) => t.tipo === 'dirigido' && t.sku === 'X')!;
  expect(dirigido).toBeTruthy();
  return { f, dirigido };
}

const violacionesDe5 = (b: readonly Evento[]) => verificarReglas(b).filter((v) => v.regla === 5);

describe('[ICR.13+13.E14] la excepción a la regla 5: el modelo', () => {
  it('(1) CONTROL: lo contaron los dos que recuentan, así que nadie lo toma sin excepción; la excepción se puede pedir para los dos', () => {
    const { f, dirigido } = piso();
    // El dirigido nace al cerrar el último anaquel: lo contaron los dos y los dos son sus excluidos.
    expect(dirigido.excluidos).toEqual(['ana', 'beto']);
    rechaza(() => f.tomar('ana', dirigido.id), 'RECONTADOR_YA_LO_CONTO');
    rechaza(() => f.tomar('beto', dirigido.id), 'RECONTADOR_YA_LO_CONTO');
    expect(f.quienesPuedenTomar(dirigido.id)).toEqual([]);
    expect(f.candidatosDeExcepcion(dirigido.id)).toEqual(['ana', 'beto']);
    // Lo que alguien sí puede tomar no está atorado: no tiene candidatos a excepción.
    const libre = f.pendientes().find((t) => t.tipo === 'muestra' && t.de === 'ana')!;
    expect(f.quienesPuedenTomar(libre.id)).toEqual(['beto']);
    expect(f.candidatosDeExcepcion(libre.id)).toEqual([]);
  });

  it('(2) la compuerta: supervisor o capitán, nunca a sí mismo, con motivo, a quien lo contó, sin levantar la regla 6, y sólo sin nadie más', () => {
    const { f, dirigido } = piso();
    rechaza(() => f.autorizarExcepcion(dirigido.id, 'ana', 'beto', MOTIVO, 3), 'NO_PUEDE_AUTORIZAR');
    rechaza(() => f.autorizarExcepcion(dirigido.id, 'sup', 'sup', MOTIVO, 3), 'EXCEPCION_A_SI_MISMO');
    rechaza(() => f.autorizarExcepcion(dirigido.id, 'ana', 'sup', '  ', 3), 'MOTIVO_REQUERIDO');
    rechaza(() => f.autorizarExcepcion(dirigido.id, 'zoe', 'sup', MOTIVO, 3), 'NO_ES_RECONTADOR');
    rechaza(() => f.autorizarExcepcion('T999', 'ana', 'sup', MOTIVO, 3), 'TAREA_DESCONOCIDA');
    // La regla 6 no tiene excepción: quien vio el teórico sigue fuera, y deja de ser candidato.
    f.verTeorico('beto', 'X');
    expect(f.candidatosDeExcepcion(dirigido.id)).toEqual(['ana']);
    rechaza(() => f.autorizarExcepcion(dirigido.id, 'beto', 'sup', MOTIVO, 3), 'RECONTADOR_VIO_EL_TEORICO');
    // Nada de eso dejó rastro: ni bitácora ni acta.
    expect(excepcionesDeLaBitacora(f.bitacora)).toEqual([]);
    expect(f.acta().excepciones_regla5).toEqual([]);

    // Con alguien que NO lo contó en el equipo (rita), no hay excepción: ni para ella (no le hace falta) ni para ana.
    const otro = piso({ recontadores: ['ana', 'beto', 'rita'] });
    expect(otro.f.quienesPuedenTomar(otro.dirigido.id)).toEqual(['rita']);
    expect(otro.f.candidatosDeExcepcion(otro.dirigido.id)).toEqual([]);
    rechaza(() => otro.f.autorizarExcepcion(otro.dirigido.id, 'rita', 'sup', MOTIVO, 3), 'NO_HACE_FALTA_EXCEPCION');
    rechaza(() => otro.f.autorizarExcepcion(otro.dirigido.id, 'ana', 'sup', MOTIVO, 3), 'HAY_QUIEN_LA_HAGA');
  });

  it('(3) con la excepción, ESA persona la toma y la hace —la otra no—; la bitácora y el acta lo dicen, con quién, a quién, cuándo y por qué', () => {
    const { f, dirigido } = piso();
    f.autorizarExcepcion(dirigido.id, 'ana', 'sup', MOTIVO, 3);
    rechaza(() => f.autorizarExcepcion(dirigido.id, 'ana', 'sup2', MOTIVO, 3), 'EXCEPCION_YA_AUTORIZADA');
    expect(f.candidatosDeExcepcion(dirigido.id)).toEqual(['beto']);
    rechaza(() => f.tomar('beto', dirigido.id), 'RECONTADOR_YA_LO_CONTO');
    expect(f.tomar('ana', dirigido.id).autorizados).toEqual(['ana']);
    // Tomada, ya no admite excepción (sólo se autoriza lo pendiente).
    rechaza(() => f.autorizarExcepcion(dirigido.id, 'beto', 'cap', MOTIVO, 4), 'TAREA_NO_PENDIENTE');
    f.recontar('ana', dirigido.id, 14, 5);
    expect(f.estadoDe(dirigido.id)).toBe('hecha');
    const esperada = { tarea: dirigido.id, tipo: 'dirigido', llave: 'dirigido|X', persona: 'ana', por: 'sup', motivo: MOTIVO, en: 3 };
    expect(f.acta().excepciones_regla5).toEqual([esperada]);
    expect(excepcionesDeLaBitacora(f.bitacora)).toEqual([{ e: 'excepcion_regla5', tarea: dirigido.id, persona: 'ana', por: 'sup', motivo: MOTIVO, en: 3 }]);
  });

  it('(3b) el capitán también la autoriza, aunque no sea supervisor del folio', () => {
    const { f, dirigido } = piso();
    f.autorizarExcepcion(dirigido.id, 'beto', 'cap', MOTIVO, 3);
    expect(f.tomar('beto', dirigido.id).dueno).toBe('beto');
  });

  it('(4) la regla 5 sobre la bitácora la acepta registrada; ⛔ prueba negativa: sin el evento, o dada a sí mismo, sale roja', () => {
    const { f, dirigido } = piso();
    f.autorizarExcepcion(dirigido.id, 'ana', 'sup', MOTIVO, 3);
    f.tomar('ana', dirigido.id);
    f.recontar('ana', dirigido.id, 14, 5);
    expect(violacionesDe5(f.bitacora)).toEqual([]);
    const sinEvento = f.bitacora.filter((ev) => ev.e !== 'excepcion_regla5');
    expect(violacionesDe5(sinEvento).map((v) => v.detalle.replace(/^#\d+ /, ''))).toEqual([`ana tomó X, que contó él (dirigido)`, `ana recontó X, que contó él (dirigido)`]);
    const aSiMismo = f.bitacora.map((ev) => (ev.e === 'excepcion_regla5' ? { ...ev, por: 'ana' } : ev));
    expect(violacionesDe5(aSiMismo).length).toBe(3);
    const sinMotivo = f.bitacora.map((ev) => (ev.e === 'excepcion_regla5' ? { ...ev, motivo: ' ' } : ev));
    expect(violacionesDe5(sinMotivo).length).toBe(3);
  });

  it('(5) repetir la bitácora da el mismo folio, excepción incluida; sin la excepción, la toma de ana es inconsistente', () => {
    const { f, dirigido } = piso();
    f.autorizarExcepcion(dirigido.id, 'ana', 'sup', MOTIVO, 3);
    f.tomar('ana', dirigido.id);
    f.recontar('ana', dirigido.id, 14, 5);
    const entradas = entradasDeLaBitacora(f.bitacora);
    expect(entradas.filter((e) => e.k === 'excepcion')).toHaveLength(1);
    const r = repetir(cfg(), entradas);
    expect(r.inconsistencias).toEqual([]);
    expect(excepcionesDeLaBitacora(r.folio.bitacora)).toEqual(excepcionesDeLaBitacora(f.bitacora));
    expect(tareasPorLlave(r.folio.todas())).toEqual(tareasPorLlave(f.todas()));
    expect(r.folio.acta()).toEqual(f.acta());
    const sin = repetir(
      cfg(),
      entradas.filter((e) => e.k !== 'excepcion'),
    );
    expect(sin.inconsistencias.map((x) => [x.codigo, x.entrada.k])).toEqual([
      ['RECONTADOR_YA_LO_CONTO', 'tomar'],
      ['TAREA_SIN_TOMAR', 'recuento'],
    ]);
  });
});

// ── La nota de la tarea y la reconstrucción desde la base ─────────────────────────────────────────

describe('[ICR.13+13.E14] la excepción guardada en la nota de la tarea', () => {
  const u = (s: string) => `00000000-0000-4000-8000-${s.padStart(12, '0')}`;
  const C1 = u('c1');
  const C2 = u('c2');
  const SUP = u('5a');
  const T0 = Date.parse('2026-12-08T15:00:00.000Z');
  const hora = (min: number) => new Date(T0 + min * 60000).toISOString();

  it('la nota guarda la excepción, conserva lo que traía, y lo que no se entiende es null (se declara, no se calla)', () => {
    const x = { persona: C1, por: SUP, motivo: MOTIVO, en: hora(39) };
    expect(excepcionesDeLaNota(null)).toEqual([]);
    expect(excepcionesDeLaNota('se buscó en bodega')).toEqual([]);
    const una = notaConExcepcion(null, x);
    expect(excepcionesDeLaNota(una)).toEqual([x]);
    const dos = notaConExcepcion(una, { ...x, persona: C2 });
    expect(excepcionesDeLaNota(dos)).toEqual([x, { ...x, persona: C2 }]);
    expect(JSON.parse(notaConExcepcion('texto libre', x))).toMatchObject({ nota: 'texto libre' });
    expect(excepcionesDeLaNota('{"excepcion_regla5":[{"persona":"a"}]}')).toBeNull();
    expect(excepcionesDeLaNota('{"excepcion_regla5": roto')).toBeNull();
    expect(notaLegible(una)).toBe(`Excepción a la regla 5 (${MOTIVO})`);
    expect(notaLegible('se buscó en bodega')).toBe('se buscó en bodega');
  });

  /** Dos contadores (que también recuentan), un anaquel de un nivel cada uno; los dos anotan X (7 + 7 contra 10). */
  function laBase(): LecturaParaRepetir {
    const C = [C1, C2];
    return {
      folio: {
        id: 'F-e14',
        tenant_id: 'T',
        folio: 'E14-PRUEBA',
        status: 'counting',
        method: METODO_13_13,
        method_params: parametrosParaAbrir(SUP),
        sample_seed: 'semilla-e14',
        started_at: hora(0),
        created_at: hora(0),
        paused_until: null,
        cut_at: hora(0),
        captain_user_id: null,
      },
      roles: [...C.map((c, k) => ({ user_id: c, rol: 'counter', work_finished_at: hora(10 * (k + 1) + 6) })), { user_id: SUP, rol: 'supervisor', work_finished_at: null }],
      niveles: C.map((_, k) => ({ aisle_id: `R${k + 1}`, bin_id: `R${k + 1}-1` })),
      racks: C.map((c, k) => ({ aisle_id: `R${k + 1}`, pass: 1, status: 'done', finished_by: c, finished_at: hora(10 * (k + 1) + 5), seal_status: null })),
      items: [{ item_id: 'X', product_id: 'PX', expected_qty: 10, count_1: 14 }],
      capturas: C.map((c, k) => ({
        scan_uuid: `s${k + 1}`,
        item_id: 'X',
        slot: 'count_1',
        aisle_id: `R${k + 1}`,
        applied_by: c,
        applied_at: hora(10 * (k + 1) + 1),
        quantity_native: 7,
        capture_kind: 'add',
        undoes_scan_uuid: null,
        bin_id: `R${k + 1}-1`,
        unit: null,
        unit_factor: null,
      })),
      vacios: [],
      vistas: [],
      tareas: [],
    };
  }

  const reconstruir = (l: LecturaParaRepetir) => {
    const a = armarRepeticion(l);
    const r = repetir(a.cfg, a.entradas);
    return { a, r, d: diagnosticar13({ l, a, r }) };
  };

  /** Lo que el motor pidió, escrito como lo escribe el reconciliador; el dirigido de X, tomado por c1 a los 40 minutos. */
  function conElDirigidoTomado(nota: string | null): LecturaParaRepetir {
    const l = laBase();
    const r0 = reconstruir(l);
    expect(r0.r.inconsistencias).toEqual([]);
    const tareas: FilaDeTarea[] = r0.r.folio.pendientes().map((t, i) => {
      const f = filaDeTareaNueva(t, { tenant_id: 'T', count_id: 'F-e14', actor: null, productoDe: new Map() });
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
        created_at: hora(30),
        orden: i,
      };
    });
    const dirigido = tareas.find((t) => t.list === 'dirigido' && t.item_id === 'X')!;
    expect(dirigido).toBeTruthy();
    Object.assign(dirigido, { status: 'tomada', taken_by: C1, taken_at: hora(40), note: nota });
    return { ...l, tareas };
  }

  it('⛔ CONTROL: sin la excepción en la nota, la toma de c1 (que contó X) es inconsistente', () => {
    const { r } = reconstruir(conElDirigidoTomado(null));
    expect(r.inconsistencias.map((x) => [x.codigo, x.entrada.k])).toEqual([['RECONTADOR_YA_LO_CONTO', 'tomar']]);
  });

  it('⭐ con la excepción en la nota (antes de tomarla), la reconstrucción la repite: sin inconsistencias, y el acta la dice', () => {
    const nota = notaConExcepcion(null, { persona: C1, por: SUP, motivo: MOTIVO, en: hora(39) });
    const { a, r, d } = reconstruir(conElDirigidoTomado(nota));
    expect(a.no_modelado).toEqual([]);
    expect(a.entradas.map((e) => e.k).slice(-2)).toEqual(['excepcion', 'tomar']);
    expect(r.inconsistencias).toEqual([]);
    expect(d.sobran).toEqual([]);
    expect(r.folio.acta().excepciones_regla5).toEqual([{ tarea: expect.any(String), tipo: 'dirigido', llave: 'dirigido|X', persona: C1, por: SUP, motivo: MOTIVO, en: 39 }]);
    expect(violacionesDe5(r.folio.bitacora)).toEqual([]);
  });

  it('una nota con excepciones que no se entienden se DECLARA en lo no modelado (y la toma sigue inconsistente)', () => {
    const { a, r } = reconstruir(conElDirigidoTomado('{"excepcion_regla5":[{"persona":"x"}]}'));
    expect(a.no_modelado.some((x) => x.includes('excepciones a la regla 5 que no se entienden'))).toBe(true);
    expect(r.inconsistencias.map((x) => x.codigo)).toEqual(['RECONTADOR_YA_LO_CONTO']);
  });
});
