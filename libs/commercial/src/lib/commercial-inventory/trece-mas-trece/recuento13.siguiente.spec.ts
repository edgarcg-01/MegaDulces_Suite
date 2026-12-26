import { Recuento13Service, CONTADOR_PUEDE_RECONTAR, excluidosDeLaFila, motivoSinTareas, paradasEnOrden, type LugarLeido13 } from './recuento13.service';
import { reconstruir13 } from './reconciliador';
import { Rechazo } from './modelo';
import { METODO_13_13 } from './metodo';
import { armarRepeticion, llaveDeFila, type FilaDeTarea, type LecturaParaRepetir } from './entradas-de-la-base';
import { filaDeTareaNueva } from './reconciliador';
import { repetir } from './repeticion';
import type { Tarea } from './modelo';
import { parametrosParaAbrir } from './metodo';

/**
 * `[ICR.13+13.E12]` `[ICR.13+13.E9]` Lo que trae «dame el siguiente recuento», sin base.
 *
 * E12 (prueba de La Piedad Abastos, 2026-12-08): la búsqueda decía «Búscalo en toda la sucursal» con el producto en el
 * mapa en TE04 nivel 8. Aquí se prueba que la tarea trae A DÓNDE IR (`ir_a`), en el orden del recorrido, bodega incluida.
 *
 * E9 (decisión del PM, 2026-12-08: «será la misma gente, que se pueda recontar pero no en el que contaron ellos»): el
 * contador del folio recibe un recuento AJENO y nunca uno suyo, y mientras trae anaquel no recibe ninguno.
 *
 * ⚠️ El modelo (`reconstruir13`) se sustituye por uno falso: quién puede tomar qué lo decide el modelo real, y eso se
 * prueba en `modelo.spec.ts` / `contador-y-recontador.spec.ts`. Lo que se prueba aquí es lo del SERVICIO: el candado
 * del contador que sigue contando, el segundo testigo de la regla 5 (`excluded_user_ids` de la fila) y el payload.
 * Su SQL (`CONTADOR_PUEDE_RECONTAR`, los lugares) lo ejerce `recuento13.it.spec.ts` contra Postgres.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
vi.mock('./reconciliador', async (importOriginal) => {
  const real = await importOriginal<typeof import('./reconciliador')>();
  return { ...real, candado13: vi.fn(async () => undefined), reconstruir13: vi.fn(), reconciliar13: vi.fn(async () => ({})) };
});

const F = '11111111-1111-4111-8111-111111111111';
const W = '22222222-2222-4222-8222-222222222222';
const ANA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BETO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RITA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SUP = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const TE04 = 'e0000000-0000-4000-8000-000000000004';
const TE048 = 'e0000000-0000-4000-8000-000000000048';
const T0 = Date.parse('2026-12-08T15:00:00.000Z');
const hora = (min: number) => new Date(T0 + min * 60000).toISOString();

interface FilaTarea {
  id: string;
  count_id: string;
  list: string;
  status: string;
  item_id: string | null;
  bin_id: string | null;
  aisle_id: string | null;
  excluded_user_ids: string[] | string | null;
  taken_by: string | null;
  taken_at: Date | null;
  orden: number;
}

interface Mundo {
  tareas: FilaTarea[];
  /** Por persona: sus filas de contador (`puede` = `CONTADOR_PUEDE_RECONTAR`). Sin entrada = no es contador. */
  contador?: Record<string, { puede: boolean }>;
  /** Quiénes acepta el modelo falso (recontadores del modelo) y quiénes son supervisores. */
  recontadores?: string[];
  supervisores?: string[];
  /** `false` = el modelo falso NO mira sus excluidos (para probar que la fila de la base sola alcanza). */
  modeloMiraExcluidos?: boolean;
  /** Los lugares que devolvería la base para un renglón del folio (por `item_id`). */
  lugares?: Record<string, LugarLeido13[]>;
  /** Lo que la base dice del lugar de la tarea (para muestra/barrido), por id de tarea. */
  lugarDeLaTarea?: Record<string, Record<string, unknown>>;
  /** Con esto, el folio se reconstruye con el modelo REAL desde la forma de la base (`armarRepeticion` + `repetir`). */
  base?: LecturaParaRepetir;
}

function montar(m: Mundo, uid: string) {
  const db = { tareas: m.tareas.map((t) => ({ ...t })) };
  const sqls: string[] = [];
  const raw = async (sql: string, b: unknown[] = []) => {
    sqls.push(sql);
    if (sql.includes('WITH lugares')) return { rows: m.lugares?.[String(b[1])] ?? [] };
    if (sql.includes('AS puede')) {
      const c = m.contador?.[String(b[1])];
      return { rows: c ? [{ rol: 'counter', puede: c.puede }] : [] };
    }
    if (sql.includes('FROM commercial.inventory_count_recounts r')) {
      const t = db.tareas.find((x) => x.id === b[0])!;
      return {
        rows: [
          {
            id: t.id, list: t.list, taken_at: t.taken_at, item_id: t.item_id, bin_id: t.bin_id, aisle_id: t.aisle_id,
            product_id: t.item_id ? `p-${t.item_id}` : null, product_sku: t.item_id ? '40080' : null, producto_nombre: t.item_id ? 'GLOBO GIRL O BOY #12/10 DAZZLE' : null,
            warehouse_id: W, nivel_codigo: null, anaquel_codigo: null, nivel_numero: null, zona: null, orden: null,
            ...(m.lugarDeLaTarea?.[t.id] ?? {}),
          },
        ],
      };
    }
    return { rows: [] };
  };
  const tabla = (nombre: string) => {
    const filtros: ((x: Record<string, unknown>) => boolean)[] = [];
    const q = {
      where(o: Record<string, unknown>) {
        filtros.push((x) => Object.entries(o).every(([k, v]) => x[k] === v));
        return q;
      },
      whereIn(col: string, vals: unknown[]) {
        filtros.push((x) => vals.includes(x[col]));
        return q;
      },
      whereNull() {
        return q;
      },
      orderBy() {
        return q;
      },
      async first() {
        if (nombre === 'commercial.inventory_counts')
          return { id: F, folio: 'LPA-13-PRUEBA', tenant_id: 'T', status: 'counting', method: METODO_13_13, warehouse_id: W, paused_until: null, paused_reason: null };
        if (nombre === 'commercial.inventory_count_recounts') return db.tareas.find((x) => filtros.every((f) => f(x as unknown as Record<string, unknown>)));
        return undefined;
      },
      async update(patch: Record<string, unknown>) {
        const hay = db.tareas.filter((x) => filtros.every((f) => f(x as unknown as Record<string, unknown>)));
        for (const x of hay) Object.assign(x, { status: patch['status'], taken_by: patch['taken_by'], taken_at: patch['status'] === 'tomada' ? new Date(T0 + 60 * 60000) : null });
        return hay.length;
      },
    };
    return q;
  };
  const trx = Object.assign(tabla, { raw, transaction: async (cb: (t: unknown) => unknown) => cb(trx) });

  // El modelo falso: la llave de cada tarea es la real (`llaveDeFila`); sus excluidos, los de la fila (si se pide).
  const recontadores = m.recontadores ?? [];
  const supervisores = m.supervisores ?? [];
  const anaquelDeNivel = new Map(db.tareas.filter((x) => x.bin_id && x.aisle_id).map((x) => [x.bin_id!, x.aisle_id!]));
  const folio = {
    tareaVivaPorLlave: (k: string) => {
      const t = db.tareas.find((x) => llaveDeFila(x, anaquelDeNivel) === k && x.status === 'pendiente');
      return t ? { id: `m:${t.id}`, estado: 'pendiente', excluidos: excluidosDeLaFila(t.excluded_user_ids) } : null;
    },
    tomar: (p: string, id: string) => {
      const t = db.tareas.find((x) => `m:${x.id}` === id)!;
      if (t.list === 'tercer_conteo') {
        if (!supervisores.includes(p)) throw new Rechazo('NO_ES_SUPERVISOR', p);
      } else if (!recontadores.includes(p)) throw new Rechazo('NO_ES_RECONTADOR', p);
      if (m.modeloMiraExcluidos !== false && excluidosDeLaFila(t.excluded_user_ids).includes(p)) throw new Rechazo('RECONTADOR_YA_LO_CONTO', p);
      return {};
    },
  };
  vi.mocked(reconstruir13).mockImplementation(async () => {
    if (m.base) {
      const l = { ...m.base, tareas: db.tareas as unknown as FilaDeTarea[] };
      const a = armarRepeticion(l);
      return { l, a, r: repetir(a.cfg, a.entradas) } as never;
    }
    return ({
      l: { tareas: db.tareas, roles: supervisores.map((s) => ({ user_id: s, rol: 'supervisor', work_finished_at: null })) },
      a: { anaquelDeNivel },
      r: { folio, tareaDe: new Map() },
    }) as never;
  });

  const svc = new Recuento13Service({ run: (cb: (t: unknown) => unknown) => cb(trx) } as never, { get: () => ({ userId: uid }) } as never);
  return { svc, db, sqls };
}

const tarea = (id: string, list: string, item: string | null, extra: Partial<FilaTarea> = {}): FilaTarea => ({
  id, count_id: F, list, status: 'pendiente', item_id: item, bin_id: null, aisle_id: null, excluded_user_ids: [], taken_by: null, taken_at: null, orden: 0, ...extra,
});
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('[ICR.13+13.E12] el recuento dice A DÓNDE IR', () => {
  it('⭐ la búsqueda trae las ubicaciones del producto en el orden del recorrido, bodega incluida (el GLOBO de La Piedad Abastos, TE04 nivel 8)', async () => {
    const { svc } = montar(
      {
        tareas: [tarea(id(1), 'busqueda', 'globo')],
        recontadores: [RITA],
        lugares: {
          globo: [
            { por: 'mapa', bin_id: 'bb023', aisle_id: 'bb02', anaquel: 'BB02', ubicacion: 'BB023', nivel: 3, zona: 'B', orden: '900011' },
            { por: 'mapa', bin_id: TE048, aisle_id: TE04, anaquel: 'TE04', ubicacion: 'TE048', nivel: '8', zona: 'T', orden: '50048' },
          ],
        },
      },
      RITA,
    );
    const s = await svc.siguiente(F);
    expect(s.estado).toBe('asignada');
    expect(s.tarea?.ir_a).toEqual([
      { anaquel: 'TE04', nivel: 8, ubicacion: 'TE048', zona: 'T', por: 'mapa' },
      { anaquel: 'BB02', nivel: 3, ubicacion: 'BB023', zona: 'B', por: 'mapa' },
    ]);
    // ⛔ Sin cantidades: dónde, nunca cuánto.
    expect(JSON.stringify(s.tarea?.ir_a)).not.toMatch(/cantidad|quantity|esperado|count_1/);
  });

  it('el renglón (muestra) va a su anaquel y su nivel; el barrido, al anaquel entero', async () => {
    const muestra = tarea(id(2), 'muestra', 'globo', { bin_id: TE048, aisle_id: TE04 });
    const barrido = tarea(id(3), 'barrido', null, { aisle_id: TE04, orden: 1 });
    const { svc, db } = montar(
      {
        tareas: [muestra, barrido],
        recontadores: [RITA],
        lugarDeLaTarea: {
          [id(2)]: { anaquel_codigo: 'TE04', nivel_codigo: 'TE048', nivel_numero: 8, zona: 'T', orden: 50048 },
          [id(3)]: { anaquel_codigo: 'TE04', zona: 'T', orden: 50041 },
        },
      },
      RITA,
    );
    const a = await svc.siguiente(F);
    expect([a.estado, a.tarea?.tipo]).toEqual(['asignada', 'muestra']);
    expect(a.tarea?.ir_a).toEqual([{ anaquel: 'TE04', nivel: 8, ubicacion: 'TE048', zona: 'T', por: 'tarea' }]);
    db.tareas[0].status = 'hecha';
    const b = await svc.siguiente(F);
    expect([b.estado, b.tarea?.tipo]).toEqual(['asignada', 'barrido']);
    expect(b.tarea?.ir_a).toEqual([{ anaquel: 'TE04', nivel: null, ubicacion: null, zona: 'T', por: 'tarea' }]);
  });

  it('un producto sin ubicación conocida trae la lista vacía: la pantalla lo dice, no inventa un lugar', async () => {
    const { svc } = montar({ tareas: [tarea(id(4), 'busqueda', 'sin-lugar')], recontadores: [RITA] }, RITA);
    expect((await svc.siguiente(F)).tarea?.ir_a).toEqual([]);
  });
});

describe('[ICR.13+13.E12] paradasEnOrden', () => {
  const l = (x: Partial<LugarLeido13>): LugarLeido13 => ({ por: 'mapa', bin_id: null, aisle_id: null, anaquel: null, ubicacion: null, nivel: null, zona: null, orden: null, ...x });
  it('una ubicación que sale de dos fuentes es UNA parada, con la razón más fuerte (se anotó gana a «está en el mapa»)', () => {
    const p = paradasEnOrden([l({ por: 'mapa', bin_id: 'n1', aisle_id: 'a1', anaquel: 'TA01', ubicacion: 'TA011', nivel: 1, orden: 11 }), l({ por: 'anotado', bin_id: 'n1', aisle_id: 'a1', anaquel: 'TA01', ubicacion: 'TA011', nivel: 1, orden: 11 })]);
    expect(p).toEqual([{ anaquel: 'TA01', nivel: 1, ubicacion: 'TA011', zona: null, por: 'anotado' }]);
  });
  it('en el orden del recorrido; lo que no trae orden, al final; y entre iguales por etiqueta con su número (TA2 antes que TA10)', () => {
    const p = paradasEnOrden([
      l({ bin_id: 'x', anaquel: null, ubicacion: 'CARRETA1' }),
      l({ bin_id: 'c', aisle_id: 'a10', anaquel: 'TA10', ubicacion: 'TA101', nivel: 1, orden: 5 }),
      l({ bin_id: 'b', aisle_id: 'a2', anaquel: 'TA2', ubicacion: 'TA21', nivel: 1, orden: 5 }),
      l({ bin_id: 'a', aisle_id: 'a1', anaquel: 'TA01', ubicacion: 'TA011', nivel: 1, orden: '1' }),
    ]);
    expect(p.map((x) => x.anaquel ?? x.ubicacion)).toEqual(['TA01', 'TA2', 'TA10', 'CARRETA1']);
  });
  it('una captura vieja sin nivel (el anaquel entero) no se repite si ya hay una parada en un nivel de ese anaquel', () => {
    const p = paradasEnOrden([l({ por: 'anotado', aisle_id: 'a1', anaquel: 'TA01', orden: 10 }), l({ bin_id: 'n', aisle_id: 'a1', anaquel: 'TA01', ubicacion: 'TA013', nivel: 3, orden: 13 })]);
    expect(p).toEqual([{ anaquel: 'TA01', nivel: 3, ubicacion: 'TA013', zona: null, por: 'mapa' }]);
    // CONTROL: sola, sí queda (el anaquel entero es mejor que nada).
    expect(paradasEnOrden([l({ por: 'anotado', aisle_id: 'a1', anaquel: 'TA01' })])).toEqual([{ anaquel: 'TA01', nivel: null, ubicacion: null, zona: null, por: 'anotado' }]);
  });
});

describe('[ICR.13+13.E9] el contador del folio recuenta lo AJENO, nunca lo suyo', () => {
  it('⭐ un contador que ya terminó recibe un recuento ajeno; el suyo (el más viejo de la fila) se salta', async () => {
    const suyo = tarea(id(10), 'muestra', 'de-ana', { bin_id: TE048, aisle_id: TE04, excluded_user_ids: [ANA], orden: 0 });
    const ajeno = tarea(id(11), 'dirigido', 'de-beto', { excluded_user_ids: [BETO], orden: 1 });
    const { svc, db } = montar({ tareas: [suyo, ajeno], contador: { [ANA]: { puede: true } }, recontadores: [ANA, BETO] }, ANA);
    const s = await svc.siguiente(F);
    expect([s.estado, s.tarea?.tarea_id]).toEqual(['asignada', id(11)]);
    expect(s.rechazos).toEqual({ RECONTADOR_YA_LO_CONTO: 1 });
    expect(db.tareas.find((x) => x.id === id(10))).toMatchObject({ status: 'pendiente', taken_by: null });
    expect(db.tareas.find((x) => x.id === id(11))).toMatchObject({ status: 'tomada', taken_by: ANA });
  });

  it('⛔ NUNCA uno propio: aunque el modelo no lo viera, la fila de la base lo niega (segundo testigo de la regla 5)', async () => {
    const { svc, db } = montar(
      { tareas: [tarea(id(20), 'dirigido', 'x', { excluded_user_ids: `{${ANA.toUpperCase()},${BETO}}` })], contador: { [ANA]: { puede: true } }, recontadores: [ANA], modeloMiraExcluidos: false },
      ANA,
    );
    const s = await svc.siguiente(F);
    expect(s.estado).toBe('sin_tareas');
    expect(s.rechazos).toEqual({ RECONTADOR_YA_LO_CONTO: 1 });
    expect(s.motivo).toMatch(/tú contaste eso/i);
    expect(db.tareas[0]).toMatchObject({ status: 'pendiente', taken_by: null });
  });

  it('CONTROL: la misma tarea, sin excluirla, sí se la da (el «nunca» de arriba no es un «nunca nada»)', async () => {
    const { svc } = montar({ tareas: [tarea(id(21), 'dirigido', 'x', { excluded_user_ids: [BETO] })], contador: { [ANA]: { puede: true } }, recontadores: [ANA], modeloMiraExcluidos: false }, ANA);
    expect((await svc.siguiente(F)).estado).toBe('asignada');
  });

  it('⛔ mientras trae anaquel (o no ha terminado) no recibe ninguno, y se le dice qué hacer', async () => {
    const { svc, db } = montar({ tareas: [tarea(id(30), 'dirigido', 'x', { excluded_user_ids: [BETO] })], contador: { [ANA]: { puede: false } }, recontadores: [ANA] }, ANA);
    const s = await svc.siguiente(F);
    expect(s.estado).toBe('sin_tareas');
    expect(s.motivo).toBe('Primero termina de contar tus anaqueles; después te tocan recuentos.');
    expect(db.tareas[0].status).toBe('pendiente');
  });

  it('un supervisor que además cuenta y no ha terminado sí puede hacer el tercer conteo (es otro trabajo)', async () => {
    const { svc } = montar(
      { tareas: [tarea(id(40), 'dirigido', 'x', { orden: 0 }), tarea(id(41), 'tercer_conteo', 'y', { orden: 1 })], contador: { [SUP]: { puede: false } }, supervisores: [SUP] },
      SUP,
    );
    const s = await svc.siguiente(F);
    expect([s.estado, s.tarea?.tarea_id]).toEqual(['asignada', id(41)]);
    expect(s.rechazos).toEqual({ CONTADOR_SIGUE_CONTANDO: 1 });
  });

  it('el recontador de fuera (sin fila de contador) sigue como siempre', async () => {
    const { svc } = montar({ tareas: [tarea(id(50), 'dirigido', 'x', { excluded_user_ids: [ANA] })], recontadores: [RITA] }, RITA);
    expect((await svc.siguiente(F)).estado).toBe('asignada');
  });

  const misFoliosCon = async (hayAyuda: boolean) => {
    const sqls: string[] = [];
    const svc = new Recuento13Service(
      {
        run: (cb: (t: unknown) => unknown) =>
          cb({
            raw: async (sql: string) => {
              sqls.push(sql);
              if (sql.includes('to_regclass')) return { rows: [{ hay: hayAyuda }] };
              return { rows: [{ id: F, folio: 'LPA-1', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: true, papeles: ['counter'] }] };
            },
          }),
      } as never,
      { get: () => ({ userId: ANA }) } as never,
    );
    return { folios: await svc.misFolios(), sql: sqls.find((x) => x.includes('array_agg'))! };
  };

  it('«mis folios» trae al contador sólo con la regla de cuándo puede recontar, y lo marca', async () => {
    const { folios, sql } = await misFoliosCon(true);
    expect(folios).toEqual([{ id: F, folio: 'LPA-1', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: true, papeles: ['counter'], recuenta_como_contador: true, recounts_ready: 0, racks_open: 0 }]);
    expect(sql).toContain(CONTADOR_PUEDE_RECONTAR);
    // La definición pide las tres cosas: terminó (o todo cerrado), sin anaquel tomado y sin niveles de ayuda abiertos.
    for (const pieza of ['work_finished_at IS NOT NULL', "s.status = 'taken' AND s.holder_id = a.user_id", 'o.closed_at IS NULL']) expect(CONTADOR_PUEDE_RECONTAR).toContain(pieza);
  });

  it('una base sin la tabla de la ayuda por niveles no revienta: la regla se arma sin esa parte (nadie puede traer niveles)', async () => {
    const { sql } = await misFoliosCon(false);
    expect(sql).not.toContain('inventory_count_level_owner');
    expect(sql).toContain("s.status = 'taken' AND s.holder_id = a.user_id");
  });
});

describe('[ICR.13+13.E9] con el modelo REAL, desde la forma de la base: el contador sin papel de recontador', () => {
  /**
   * ANA y BETO sólo son contadores (ninguna fila de recontador): cada quien contó su anaquel de dos niveles, con dos
   * productos de más (su dirigido nace al cerrar) y uno de menos; los dos terminaron. Como en la prueba de Abastos.
   */
  function laBase(): LecturaParaRepetir {
    const niveles: LecturaParaRepetir['niveles'] = [];
    const racks: LecturaParaRepetir['racks'] = [];
    const items: LecturaParaRepetir['items'] = [];
    const capturas: LecturaParaRepetir['capturas'] = [];
    [ANA, BETO].forEach((c, k) => {
      const a = `R${k + 1}`;
      niveles.push({ aisle_id: a, bin_id: `${a}-1` }, { aisle_id: a, bin_id: `${a}-2` });
      racks.push({ aisle_id: a, pass: 1, status: 'done', finished_by: c, finished_at: hora(10 * (k + 1) + 5), seal_status: null });
      for (let j = 1; j <= 6; j++) {
        const item = `I${k + 1}-${j}`;
        items.push({ item_id: item, product_id: `P${k + 1}-${j}`, expected_qty: j <= 2 ? 6 : j === 3 ? 14 : 10, count_1: 10 });
        capturas.push({ scan_uuid: `s${k + 1}-${j}`, item_id: item, slot: 'count_1', aisle_id: a, applied_by: c, applied_at: hora(10 * (k + 1) + j / 10), quantity_native: 10, capture_kind: 'add', undoes_scan_uuid: null, bin_id: `${a}-${j % 2 ? 1 : 2}`, unit: null, unit_factor: null });
      }
    });
    return {
      folio: { id: F, tenant_id: 'T', folio: 'LPA-13-PRUEBA', status: 'counting', method: METODO_13_13, method_params: parametrosParaAbrir(SUP), sample_seed: 'semilla-e9', started_at: hora(0), created_at: hora(0), paused_until: null, cut_at: hora(0) },
      roles: [ANA, BETO].map((c, k) => ({ user_id: c, rol: 'counter', work_finished_at: hora(10 * (k + 1) + 6) })),
      niveles, racks, items, capturas, vacios: [], vistas: [], tareas: [],
    };
  }

  /** Lo que el modelo pide, escrito como lo escribe el reconciliador (con `excluded_user_ids`). */
  function tareasDeLaBase(base: LecturaParaRepetir): FilaTarea[] {
    const a = armarRepeticion(base);
    const vivas = repetir(a.cfg, a.entradas).folio.pendientes();
    return vivas.map((t: Tarea, i: number) => {
      const f = filaDeTareaNueva(t, { tenant_id: 'T', count_id: F, actor: null, productoDe: new Map() });
      return {
        id: `00000000-0000-4000-9000-${String(i).padStart(12, '0')}`, count_id: F, list: String(f['list']), status: 'pendiente',
        item_id: (f['item_id'] as string | undefined) ?? null, bin_id: (f['bin_id'] as string | undefined) ?? null, aisle_id: (f['aisle_id'] as string | undefined) ?? null,
        excluded_user_ids: f['excluded_user_ids'] as string[], taken_by: null, taken_at: null, orden: i,
        sample_round: (f['sample_round'] as number | null | undefined) ?? null, reviewed_user_id: (f['reviewed_user_id'] as string | null | undefined) ?? null,
        recounted_by: null, recounted_at: null, quantity: null, parent_id: null, cancel_reason: null, created_at: hora(36),
      } as FilaTarea;
    });
  }

  /** ¿ANA contó lo que la fila recuenta? Aparte del modelo: su anaquel R1 y sus productos I1-*. */
  const loContoAna = (t: FilaTarea) => t.aisle_id === 'R1' || (t.item_id ?? '').startsWith('I1-');

  it('⭐ ANA (sólo contadora) pide y pide: recibe TODO lo ajeno y NADA de lo suyo, con la regla del modelo real', async () => {
    const base = laBase();
    const tareas = tareasDeLaBase(base);
    const suyas = tareas.filter(loContoAna);
    const ajenas = tareas.filter((t) => !loContoAna(t) && t.list !== 'tercer_conteo');
    expect(suyas.length).toBeGreaterThan(0);
    expect(ajenas.length).toBeGreaterThan(0);
    const { svc, db } = montar({ tareas, base, contador: { [ANA]: { puede: true } } }, ANA);
    const dadas: string[] = [];
    for (let vuelta = 0; vuelta < tareas.length + 1; vuelta++) {
      const s = await svc.siguiente(F);
      if (s.estado === 'sin_tareas') break;
      expect(s.estado).toBe('asignada');
      dadas.push(s.tarea!.tarea_id);
      // La da por cerrada (fuera de la fila) para pedir la siguiente.
      db.tareas.find((x) => x.id === s.tarea!.tarea_id)!.status = 'cancelada';
    }
    expect(dadas.filter((id) => suyas.some((t) => t.id === id))).toEqual([]);
    expect([...dadas].sort()).toEqual(ajenas.map((t) => t.id).sort());
  });

  it('CONTROL: lo suyo no se le da por el modelo real (RECONTADOR_YA_LO_CONTO), aunque la fila de la base no lo excluyera', async () => {
    const base = laBase();
    // Las tareas de ANA, sin excluidos en la base: el modelo sólo con su bitácora sigue sabiendo que las contó ella.
    const tareas = tareasDeLaBase(base).filter(loContoAna).map((t) => ({ ...t, excluded_user_ids: [] }));
    const { svc, db } = montar({ tareas, base, contador: { [ANA]: { puede: true } } }, ANA);
    const s = await svc.siguiente(F);
    expect(s.estado).toBe('sin_tareas');
    expect(Object.keys(s.rechazos)).toEqual(['RECONTADOR_YA_LO_CONTO']);
    expect(db.tareas.every((t) => t.status === 'pendiente' && t.taken_by === null)).toBe(true);
  });
});

describe('[ICR.13+13.E9] piezas', () => {
  it('excluidosDeLaFila lee la lista del driver o el texto de Postgres; nada = nadie', () => {
    expect(excluidosDeLaFila([ANA.toUpperCase()])).toEqual([ANA]);
    expect(excluidosDeLaFila(`{${ANA},"${BETO}"}`)).toEqual([ANA, BETO]);
    expect(excluidosDeLaFila('{}')).toEqual([]);
    expect(excluidosDeLaFila(null)).toEqual([]);
  });
  it('al contador que sigue contando se le dice sólo eso', () => {
    expect(motivoSinTareas(3, { CONTADOR_SIGUE_CONTANDO: 2, NO_ES_SUPERVISOR: 1 })).toBe('Primero termina de contar tus anaqueles; después te tocan recuentos.');
    expect(motivoSinTareas(0, {})).toBe('No hay recuentos pendientes.');
  });
});
