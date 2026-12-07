/**
 * ⭐⭐ `[ICR]` **Mini-simulación auditada de un inventario TOTAL de punta a punta** (hoja de respuestas:
 * `docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_SIMULACION_2026-12-02.md`, escrita por el PM antes de correrla).
 *
 * Tester independiente: NO cambia código de producción. Ejecuta el guion de 9 pasos por los SERVICIOS
 * reales (los mismos métodos que llaman los controladores, con el payload de la pantalla) contra
 * Postgres LOCAL (`TP_IT_DB`), dentro de UNA transacción que se revierte al final (un SAVEPOINT por
 * llamada, como `inventory-count.cuadre-a-cero.it.spec.ts` y `compuerta/compuerta.service.it.spec.ts`).
 *
 * ⛔ Nunca prod: se compara el `system_identifier` contra el de pg-prod y la URL tiene que ser local.
 * ⛔ Lo que no coincide con la hoja NO se «arregla»: se anota (paso, servicio, error) y se sigue.
 *    Al final se imprime la tabla esperado vs obtenido, leída del reporte de G (`GET :id/indicators`) y
 *    de la exportación de E (`GET :id/ajuste-kepler`), sin recalcular nada.
 * ⚠️ Los guards de los controladores (RolesGuard, NoContadorDelFolioGuard) NO se ejercen: se llama al
 *    servicio con la sesión de cada persona. RLS tampoco (corre como el usuario de la conexión).
 */
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from './inventory-count.service';
import { InventoryRackQueueService } from './inventory-rack-queue.service';
import { InventoryGateService } from './compuerta/compuerta.service';
import { InventoryCutActService } from './inventory-cut-act.service';
import { AjusteKeplerService } from './ajuste-kepler/ajuste-kepler.service';
import { InventoryIndicatorsController } from './indicadores/inventory-indicators.controller';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';
// El candado de doble toque vive en la PANTALLA (F): se usa la misma función pura que decide «¿Otra vez 12?».
import { dobleToque, type CapturaPropia } from '../../../../../apps/view/src/app/modules/comercial/pages/conteo-anaquel';

/* eslint-disable @typescript-eslint/no-explicit-any, no-console */

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.SIM] NO MEDIDO: sin TP_IT_DB la simulación no corre.');

interface Rechazo { status: number; code: string | null; message: string; body: any }
async function rechazo(p: Promise<unknown>): Promise<Rechazo | null> {
  try { await p; return null; } catch (e) {
    const x = e as { getStatus?: () => number; getResponse?: () => unknown; message?: string };
    const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
    const code = body && typeof body === 'object' && typeof (body as any).code === 'string' ? (body as any).code : null;
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code, message: String(x.message ?? e), body };
  }
}

type Persona = 'CAP' | 'S1' | 'S2' | 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'R1' | 'R2' | 'AP' | 'AP2';
type Prod = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'P7' | 'P8' | 'P9' | 'P11';
type Rack = 'TA01' | 'TA02' | 'TB01' | 'TB02' | 'TC01' | 'BA01' | 'BA02';

/** Libro de Kepler al corte (kdil) y costo neto sin IVA (kdik). P9 no está en el libro. */
const LIBRO: Record<Prod, number | null> = { P1: 20, P2: -5, P3: -3, P4: 2, P5: 30, P6: 12, P7: 15, P8: 100, P9: null, P11: 50 };
const COSTO: Record<Prod, number> = { P1: 100, P2: 50, P3: 50, P4: 40, P5: 10, P6: 8, P7: 20, P8: 1, P9: 30, P11: 5 };

/** Racks: zona, pasillo, rack, orden de recorrido; dos niveles cada uno. */
const RACKS: Record<Rack, { zona: string; pasillo: string; rack: number; seq: number }> = {
  TA01: { zona: 'T', pasillo: 'A', rack: 1, seq: 10 }, TA02: { zona: 'T', pasillo: 'A', rack: 2, seq: 20 },
  TB01: { zona: 'T', pasillo: 'B', rack: 1, seq: 30 }, TB02: { zona: 'T', pasillo: 'B', rack: 2, seq: 40 },
  TC01: { zona: 'T', pasillo: 'C', rack: 1, seq: 50 }, BA01: { zona: 'B', pasillo: 'A', rack: 1, seq: 60 },
  BA02: { zona: 'B', pasillo: 'A', rack: 2, seq: 70 },
};
/** El mapa (asignaciones): producto → nivel. TC01 sin asignaciones. */
const MAPA: [Prod, Rack, number][] = [
  ['P1', 'TA01', 1], ['P7', 'TA02', 1], ['P8', 'TA02', 2], ['P3', 'TB01', 1], ['P11', 'TB01', 2],
  ['P4', 'TB02', 1], ['P5', 'TB02', 2], ['P7', 'BA01', 1], ['P6', 'BA02', 1],
];
/** Lo que hay físicamente, por rack y nivel (la vuelta 2 difiere sólo en P11: 40). */
interface Captura { p: Prod; nivel: number; partes: number[]; unit?: string }
const FISICO = (rack: Rack | null, pass: number): Captura[] | 'vacio' => {
  switch (rack) {
    case 'TA01': return [{ p: 'P1', nivel: 1, partes: [12] }];
    case 'TA02': return [{ p: 'P7', nivel: 1, partes: pass === 1 ? [5, 4] : [9] }, { p: 'P8', nivel: 2, partes: [102] }];
    case 'TB01': return [{ p: 'P3', nivel: 1, partes: [4] }, { p: 'P11', nivel: 2, partes: [pass === 1 ? 48 : 40] }];
    case 'TB02': return [{ p: 'P4', nivel: 1, partes: [10] }, { p: 'P5', nivel: 2, partes: [3], unit: 'CJA' }];
    case 'TC01': return [{ p: 'P9', nivel: 1, partes: [4] }];
    case 'BA01': return [{ p: 'P7', nivel: 1, partes: [6] }];
    default: return 'vacio'; // BA02 y el montón
  }
};

/** La hoja de respuestas (§3). */
const HOJA: Record<Prod, { final: number; ajuste: number; valor: number; doc: string; causa: string }> = {
  P1: { final: 12, ajuste: -8, valor: -800, doc: 'N-D-30', causa: 'merma' },
  P2: { final: 0, ajuste: 5, valor: 250, doc: 'N-A-30', causa: 'negativo_kepler' },
  P3: { final: 4, ajuste: 7, valor: 350, doc: 'N-A-30', causa: 'negativo_kepler' },
  P4: { final: 10, ajuste: 0, valor: 0, doc: 'capturar documento', causa: 'transferencia' },
  P5: { final: 18, ajuste: -12, valor: -120, doc: 'N-D-30', causa: 'unidad_costo' },
  P6: { final: 0, ajuste: -12, valor: -96, doc: 'N-D-30', causa: 'merma' },
  P7: { final: 15, ajuste: 0, valor: 0, doc: '—', causa: '— (cuadra)' },
  P8: { final: 102, ajuste: 2, valor: 2, doc: 'N-A-30', causa: 'dentro_tolerancia' },
  P9: { final: 4, ajuste: 4, valor: 120, doc: 'N-A-30', causa: 'encontrado' },
  P11: { final: 48, ajuste: -2, valor: -10, doc: 'N-D-30', causa: 'merma' },
};
const ORDEN: Prod[] = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P11'];

suite('[ICR.SIM] Mini-simulación de un inventario total, de punta a punta (Postgres local, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const s = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
  const U = {} as Record<Persona, string>;
  const NOMBRE = {} as Record<string, Persona>;
  const P = {} as Record<Prod, string>;
  const SKU = {} as Record<Prod, string>;
  const RACK = {} as Record<Rack, string>; // id del rack (v_warehouse_racks)
  const NIVEL = {} as Record<string, string>; // `${rack}:${nivel}` → bin_id
  const RACK_DE = {} as Record<string, Rack>; // id → código
  let wh = '';
  let kc = '';
  let folio = '';
  let folioTxt = '';
  const notas: string[] = [];
  const discrepancias: string[] = [];
  const rechazos: { esperado: string; obtenido: string }[] = [];
  let tablaFinal = '';
  const nota = (t: string) => { notas.push(t); };
  const discrepa = (t: string) => { discrepancias.push(t); };
  const control = (cond: boolean, ok: string, mal: string) => (cond ? nota(`✓ ${ok}`) : discrepa(mal));

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (p: Persona) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: U[p], username: `sim_${p}` }) });
  const conteo = (p: Persona) => new InventoryCountService(tk as never, ctx(p) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (p: Persona) => new InventoryRackQueueService(tk as never, ctx(p) as never);
  const compuerta = (p: Persona) => new InventoryGateService(tk as never, ctx(p) as never);
  const ajuste = (p: Persona) => new AjusteKeplerService(tk as never, ctx(p) as never, {
    disponible: async () => false,
    entregar: async () => ({ estado: 'rechazada', motivo: 'simulación: no escribe' }),
  } as never);
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const columna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name=? AND column_name=?`, [t, c])).rows.length > 0;
  const renglon = async (p: Prod) => trx('commercial.inventory_count_items').where({ count_id: folio, product_id: P[p] }).first();
  const num = (v: unknown) => (v == null ? null : Number(v));

  /** Quién tiene qué rack ahora: persona → { aisle, pass } (+ `niveles` si sólo AYUDA con algunos, `[ICR.Z1.16]`). */
  const tiene = new Map<Persona, { aisle: string | null; pass: number; niveles?: string[] }>();
  /** Quién hizo la vuelta 1 de cada rack (código, o 'montón'). */
  const vuelta1De = new Map<string, Persona>();
  const vuelta2De = new Map<string, Persona>();
  const codigo = (aisle: string | null) => (aisle ? RACK_DE[aisle] ?? aisle : 'montón');
  /** Lo que la pantalla guardaría en su lista local (para el candado de doble toque). */
  const propias: CapturaPropia[] = [];

  function anotarSiguiente(p: Persona, r: any) {
    const rack = r?.rack ?? r?.siguiente?.rack;
    // (integración) La cola puede dar AYUDA por niveles (`[ICR.Z1.16]`, agente L): sin anaquel libre, te
    // toca la mitad de los niveles de uno tomado. El guion la trabaja: cuenta sólo esos niveles.
    const ayuda = r?.estado === 'ayuda' ? r.ayuda : r?.siguiente?.estado === 'ayuda' ? r.siguiente.ayuda : null;
    if (rack) tiene.set(p, { aisle: rack.aisle_id ?? null, pass: Number(rack.pass) });
    else if (ayuda) {
      tiene.set(p, { aisle: ayuda.aisle_id, pass: Number(ayuda.pass), niveles: (ayuda.mis_niveles ?? []).map((n: any) => String(n.bin_id)) });
      nota(`${p} AYUDA en ${codigo(ayuda.aisle_id)} v${ayuda.pass} con ${(ayuda.mis_niveles ?? []).map((n: any) => n.code).join(', ')} de ${ayuda.dueno?.nombre}`);
    } else tiene.delete(p);
  }

  async function tomar(p: Persona) {
    const r = await cola(p).takeNext(folio);
    anotarSiguiente(p, r);
    return r;
  }

  /** Captura con el payload de la pantalla (suma por defecto, rack donde está parada, vuelta DEL RACK, nivel). */
  async function capturar(p: Persona, aisle: string | null, pass: number, c: Captura, cantidad: number, extra: Record<string, unknown> = {}) {
    const rack = aisle ? RACK_DE[aisle] : null;
    const scan = randomUUID();
    const body: any = {
      product_id: P[c.p], quantity: cantidad, scan_uuid: scan, capture_pass: pass, aisle_id: aisle ?? undefined,
      capture_kind: 'add', ...(c.unit ? { unit: c.unit } : {}),
      ...(rack && nivelesDisponibles ? { bin_id: NIVEL[`${rack}:${c.nivel}`] } : {}),
      ...extra,
    };
    const r = await conteo(p).submitCount(folio, body);
    propias.push({ scan_uuid: scan, count_id: folio, product_id: P[c.p], barcode: null, sku: SKU[c.p], nombre: c.p, aisle_id: aisle,
      capture_pass: pass, cantidad, unit: c.unit ?? null, tipo: 'add', deshecha: false, ts: Date.now() } as CapturaPropia);
    return r as any;
  }

  /** Cuenta el rack que la persona tiene, como lo dice FISICO, y lo cierra (con niveles vacíos declarados). */
  async function trabajarRack(p: Persona): Promise<any> {
    const h = tiene.get(p);
    if (!h) return null;
    const rack = h.aisle ? RACK_DE[h.aisle] : null;
    const f = FISICO(rack, h.pass);
    (h.pass === 1 ? vuelta1De : vuelta2De).set(codigo(h.aisle), p);
    if (f === 'vacio') {
      const r = await cola(p).finish(folio, { aisle_id: h.aisle, vacio: true } as never);
      anotarSiguiente(p, r);
      return r;
    }
    const visitados = new Set<number>();
    /** Niveles que cuenta OTRA persona (ayuda por niveles): no son míos, no se declaran vacíos. */
    const ajenos = new Set<number>();
    for (const c of f) {
      // Quien ayuda cuenta sólo SUS niveles.
      if (h.niveles && rack && !h.niveles.includes(NIVEL[`${rack}:${c.nivel}`])) { ajenos.add(c.nivel); continue; }
      for (const q of c.partes) {
        const r = await rechazo(capturar(p, h.aisle, h.pass, c, q));
        if (r && r.code === 'NIVEL_DE_OTRO') {
          // El nivel se lo dieron a quien ayuda: lo cuenta esa persona (no es un atasco).
          nota(`vuelta ${h.pass} · ${p} en ${codigo(h.aisle)}: el nivel ${c.nivel} lo cuenta otra persona (${r.message.slice(0, 60)})`);
          ajenos.add(c.nivel);
          break;
        }
        if (r) {
          discrepa(`vuelta ${h.pass} · ${p} en ${codigo(h.aisle)} no puede capturar ${c.p}: ${r.status} ${r.code} «${r.message.slice(0, 120)}» → el supervisor libera el rack y lo toma otra persona`);
          await cola('S1').release(folio, { aisle_id: h.aisle, pass: h.pass, reason: `${p} ya contó ${c.p} en la vuelta 1 en otro rack` });
          tiene.delete(p);
          (h.pass === 1 ? vuelta1De : vuelta2De).delete(codigo(h.aisle));
          return null;
        }
      }
      if (!ajenos.has(c.nivel)) visitados.add(c.nivel);
    }
    // ── (integración) «Lo cuenta otro» en ESTE anaquel y vuelta: mientras el anaquel sigue tomado, el
    // supervisor manda al recontador R1 (que no contó ese producto) a unirse y contarlo ahí. Antes, la
    // compuerta lo lista como pendiente. Después, deja de estarlo. ──
    if (h.aisle && !h.niveles) {
      const pend = (await cola('S1').loCuentaOtro(folio)).filter((o) => o.aisle_id === h.aisle && o.pass === h.pass && !o.contado_por_otro);
      for (const o of pend) {
        const prod = (Object.keys(P) as Prod[]).find((k) => P[k] === o.product_id);
        const c = prod && f !== 'vacio' ? f.find((x) => x.p === prod) : undefined;
        nota(`lo cuenta otro: ${prod} en ${codigo(h.aisle)} v${h.pass} (lo dejó ${NOMBRE[o.reported_by]}, nivel ${o.bin_code})`);
        // La compuerta evalúa la vuelta DEL FOLIO; el folio sigue en la 1 mientras la cola ya reparte la 2.
        // Se mira como la verá el acta de esta vuelta (savepoint: el folio vuelve a su vuelta).
        await trx.raw('SAVEPOINT sim_otro');
        await trx('commercial.inventory_counts').where({ id: folio }).update({ current_pass: h.pass });
        const g: any = await compuerta('CAP').gate(folio);
        await trx.raw('ROLLBACK TO SAVEPOINT sim_otro');
        const c1g = g.condiciones.find((x: any) => x.numero === 1);
        control(!!c1g?.faltan?.items?.some((x: any) => x.estado === 'lo_cuenta_otro' && x.item_id === o.item_id) && !g.puede_aplicar_cero,
          `la compuerta lista ${prod} en ${codigo(h.aisle)} como «lo cuenta otro» y no está verde`,
          `compuerta con lo cuenta otro de ${prod}: c1=${c1g?.estado} ${c1g?.texto} · lectura=${JSON.stringify(g.lectura ?? g.frescura ?? null).slice(0, 200)} · ${JSON.stringify(c1g?.faltan ?? null).slice(0, 300)}`);
        if (!c) { discrepa(`lo cuenta otro de ${prod}: el guion no sabe cuánto hay en ${codigo(h.aisle)}`); continue; }
        const j = await rechazo(cola('R1').join(folio, { aisle_id: h.aisle }));
        const k = await rechazo(capturar('R1', h.aisle, h.pass, c, c.partes.reduce((a, b) => a + b, 0)));
        control(!j && !k, `R1 se une a ${codigo(h.aisle)} y cuenta ${prod} (vuelta ${h.pass})`, `R1 contando ${prod} en ${codigo(h.aisle)}: unirse=${JSON.stringify(j)} capturar=${JSON.stringify(k)}`.slice(0, 400));
        const despues = (await cola('S1').loCuentaOtro(folio)).find((x) => x.item_id === o.item_id && x.aisle_id === h.aisle && x.pass === h.pass);
        control(!!despues?.contado_por_otro, `tras R1, ${prod} en ${codigo(h.aisle)} ya no está pendiente`, `lo cuenta otro después: ${JSON.stringify(despues)}`.slice(0, 300));
      }
    }
    const mios = (n: number) => (h.niveles ? h.niveles.includes(NIVEL[`${rack}:${n}`]) : !ajenos.has(n));
    const vacios = nivelesDisponibles && rack ? [1, 2].filter((n) => !visitados.has(n) && mios(n)).map((n) => NIVEL[`${rack}:${n}`]) : undefined;
    const r = await cola(p).finish(folio, { aisle_id: h.aisle, ...(vacios ? { niveles_vacios: vacios } : {}) } as never);
    anotarSiguiente(p, r);
    return r;
  }

  let nivelesDisponibles = false;
  const CONTADORES: Persona[] = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'];

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    nota(`base local: system_identifier ${rows[0].sid} (≠ prod ${PROD_SYSTEM_ID})`);
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    // Migraciones de la fase que a la base local le falten: DENTRO de la transacción (se revierten).
    const aplicadas: string[] = [];
    const asegura = async (falta: boolean, f: string) => { if (falta) { await migUp(MIG(f), trx); aplicadas.push(f); } };
    await asegura(!(await existe('commercial.v_product_bin_location')), '20261127150434_icr_c0_v_product_bin_location.js');
    await asegura(!(await columna('inventory_count_scan_log', 'unit_source')), '20261201134131_icr_m44_procedencia_del_factor_declarado.js');
    await asegura(!(await columna('inventory_count_rack_state', 'closed_empty')), '20261202000315_icr_z1_2_rack_cerrado_vacio.js');
    await asegura(!(await existe('commercial.inventory_count_coverage_acts')), '20261202000427_icr_z1_6_compuerta_recuentos_muestras_fuera_y_acta.js');
    await asegura(!(await columna('inventory_counts', 'captain_user_id')), '20261202000453_icr_z0_corte_y_capitan_del_folio_total.js');
    await asegura(!(await existe('commercial.inventory_adjustment_batches')), '20261202000601_icr_z7_lotes_de_ajuste_a_kepler.js');
    await asegura(!(await columna('inventory_count_scan_log', 'capture_kind')), '20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js');
    await asegura(!(await existe('commercial.inventory_variance_causes')), '20261202000700_icr_z1_causas_aprobacion_y_contraajuste.js');
    const migH = '20261202005143_icr_z1_3_la_captura_lleva_el_nivel_y_el_mapa_se_completa.js';
    const hayMigH = (() => { try { createRequire(__filename).resolve(resolvePath(__dirname, MIG(migH))); return true; } catch { return false; } })();
    if (hayMigH) await asegura(!(await columna('inventory_count_scan_log', 'bin_id')), migH);
    nivelesDisponibles = await columna('inventory_count_scan_log', 'bin_id');
    nota(nivelesDisponibles ? 'la migración del nivel (agente H) está: la captura lleva bin_id' : 'SIN la migración del nivel (agente H): guion sin nivel');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const vistas = await asegurarVistasDelCorte(trx);
    nota(`migraciones aplicadas en la transacción: ${aplicadas.join(', ') || 'ninguna'} · vistas del corte creadas: ${vistas.join(', ') || 'ninguna'}`);

    // Una clave de sucursal de 2 dígitos libre (la vista de documentos sólo reconoce traspasos entre claves NN).
    const libres: string[] = [];
    for (let i = 99; i >= 90 && libres.length < 2; i--) {
      const c = String(i);
      const ocupado = (await trx.raw(
        `SELECT (EXISTS (SELECT 1 FROM commercial.warehouses WHERE kepler_code = ?)
              OR EXISTS (SELECT 1 FROM kepler_ods.kdil WHERE sucursal = ?)
              OR EXISTS (SELECT 1 FROM kepler_ods.kdm1 WHERE sucursal = ?)
              OR EXISTS (SELECT 1 FROM kepler_ods.kdik WHERE sucursal = ?)) AS o`, [c, c, c, c])).rows[0].o;
      if (!ocupado) libres.push(c);
    }
    if (libres.length < 2) throw new Error('No hay dos claves de sucursal NN libres en la base local.');
    kc = libres[0];
    const kcOrigen = libres[1];

    // ── Personas (13) ──
    for (const p of ['CAP', 'S1', 'S2', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'R1', 'R2', 'AP', 'AP2'] as Persona[]) {
      const [u] = await trx('identity.users')
        .insert({ tenant_id: M, username: `sim_${p.toLowerCase()}_${s.toLowerCase()}`, nombre: `SIM ${p}`, password_hash: 'x', role_name: 'admin', activo: true })
        .returning('id');
      U[p] = u.id as string;
      NOMBRE[u.id] = p;
    }

    // ── Almacén SIM y el de origen del traspaso ──
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `SIM-${s}`.slice(0, 20), name: `Almacén SIM ${s}`, kepler_code: kc }).returning('id');
    wh = w.id as string;
    const [wo] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `SIMO-${s}`.slice(0, 20), name: `Origen SIM ${s}`, kepler_code: kcOrigen }).returning('id');

    // ── Racks con dos niveles ──
    for (const [code, r] of Object.entries(RACKS) as [Rack, (typeof RACKS)[Rack]][]) {
      for (const nivel of [1, 2]) {
        const [b] = await trx('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: wh, code: `${code}${nivel}`, familia: 'ubicacion', zona: r.zona, pasillo: r.pasillo, rack: r.rack, nivel, estado: 'activa', pick_sequence: r.seq + nivel })
          .returning('id');
        NIVEL[`${code}:${nivel}`] = b.id as string;
      }
    }
    for (const r of (await trx('commercial.v_warehouse_racks').where({ warehouse_id: wh }).select('id', 'code')) as { id: string; code: Rack }[]) {
      RACK[r.code] = r.id;
      RACK_DE[r.id] = r.code;
    }

    // ── Productos, libro (kdil), costo (kdik) y mapa ──
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: `SIM marca ${s}` }).returning('id');
    for (const p of ORDEN) {
      const sku = `SIM${s}${p}`.slice(0, 20);
      SKU[p] = sku;
      const [row] = await trx('catalog.products')
        .insert({ tenant_id: M, brand_id: b.id, nombre: `SIM ${p}`, sku, unit_sale: p === 'P1' ? 'CJA' : 'PZA',
          ...(p === 'P5' ? { unit_purchase: 'CJA', factor_purchase: null } : {}), cost_base: COSTO[p] })
        .returning('id');
      P[p] = row.id as string;
      if (LIBRO[p] != null)
        await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: LIBRO[p], c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
      await trx('kepler_ods.kdik').insert({ sucursal: kc, c1: kc, c2: sku, c16: COSTO[p] });
      // (integración, [ICR.Z0.5]) La FICHA (costo base en pieza) y lo PAGADO: los dos testigos con que la
      // vista de costo de O decide si el costo de Kepler es confiable.
      await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c2: `SIM ${p}`, c11: 'PZA', c77: String(COSTO[p]) });
      // Lo PAGADO: una compra X-A-40 al mismo costo, el testigo con que la vista
      // de costo de O confirma que el costo de Kepler es confiable (sin él, todo sale «sin costo confiable»).
      await trx('kepler_ods.kdij').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 'X', c5: 'A', c6: 40, c7: 1, c8: `SIMC${p}`, c9: 1, c10: trx.fn.now(), c11: 1, c12: 'PZA', c13: COSTO[p] });
    }
    for (const [p, rack, nivel] of MAPA)
      await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: wh, product_id: P[p], bin_id: NIVEL[`${rack}:${nivel}`], presentacion: 1, papel: 'exhibicion_tienda' });

    // ── Traspaso en tránsito de P4: embarque U-D-41 de la otra sucursal hacia SIM, ayer, sin recibir ──
    const destino = `SIM${s}`.slice(0, 10);
    await trx('analytics.transfer_dest_map').insert({ tenant_id: M, dest_code: destino, dest_label: 'SIM', warehouse_id: wh });
    void wo;
    const ayer = (await trx.raw(`SELECT ((now() AT TIME ZONE 'America/Mexico_City')::date - 1)::text AS d`)).rows[0].d as string;
    await trx('kepler_ods.kdm1').insert({ sucursal: kcOrigen, c1: kcOrigen, c2: 'U', c3: 'D', c4: 41, c5: 1, c6: 'SIMTR1', c9: ayer, c10: destino, c43: 'N', c68: ayer, c69: '10:00' });
    await trx('kepler_ods.kdm2').insert({ sucursal: kcOrigen, c1: kcOrigen, c2: 'U', c3: 'D', c4: 41, c5: 1, c6: 'SIMTR1', c7: 1, c8: SKU.P4, c9: 8, c11: 'PZA' });
    const libro = await trx('analytics.v_inventory_count_book').where({ warehouse_id: wh }).select('sku', 'qty_stock_units');
    nota(`libro al corte (vista del libro): ${libro.map((x: any) => `${String(x.sku ?? "∅").slice(-3)}=${Number(x.qty_stock_units)}`).join(' ')}`);
    const costos = await trx('analytics.v_erp_unit_cost').where({ warehouse_id: wh }).select('sku', 'costo_unitario', 'veredicto');
    nota(`costos (v_erp_unit_cost): ${costos.map((x: any) => `${String(x.sku ?? "∅").slice(-3)}=${x.costo_unitario}/${x.veredicto}`).join(' ')}`);
    // (integración, [ICR.Z0.5]) El costo que de verdad valúa: el confiable de O (sólo `usable`).
    if ((await trx.raw(`SELECT to_regclass('analytics.v_inventory_unit_cost') IS NOT NULL AS ok`)).rows[0].ok) {
      const conf = (await trx.raw(`SELECT p.sku::text AS sku, c.costo_unitario, c.usable, c.veredicto FROM analytics.v_inventory_unit_cost c JOIN catalog.products p ON p.id = c.product_id WHERE c.warehouse_id = ?`, [wh])).rows;
      nota(`costo confiable (v_inventory_unit_cost): ${conf.map((x: any) => `${String(x.sku ?? "∅").slice(-3)}=${x.costo_unitario}/${x.usable ? 'usable' : 'NO'}/${x.veredicto}`).join(' ')}`);
    }
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
    // Vitest calla la consola de las pruebas que pasan: todo se imprime aquí, al final.
    process.stdout.write(`\n[ICR.SIM] ═══ NOTAS ═══\n${notas.map((n) => `  · ${n}`).join('\n')}\n`);
    process.stdout.write(`${tablaFinal}\n`);
    process.stdout.write(`\n[ICR.SIM] ═══ DISCREPANCIAS (${discrepancias.length}) ═══\n${discrepancias.map((d, i) => `  ${i + 1}. ${d}`).join('\n')}\n`);
  });

  // ═════════════════════════════════════════════════════════════════════════════════════════════
  it('1 · Corte: folio full, foto con negativos, cut_at y acta de corte', async () => {
    // Payload de la pantalla de sesiones (comercial-inventory-sessions.component.ts:784-793).
    const r: any = await conteo('CAP').openCount({ warehouse_id: wh, type: 'full', freeze_movements: true, blind_double_count: true, recount_threshold_pct: 5, captain_user_id: U.CAP });
    folio = r.id;
    folioTxt = r.folio;
    nota(`folio ${folioTxt}: stock_source=${r.stock_source}, renglones=${r.expected_items}, negativos=${r.expected_negative_items}, cut_at=${r.cut_at}`);
    control(r.stock_source === 'erp_libro', 'la foto sale del libro con negativos', `stock_source=${r.stock_source}, no erp_libro`);
    const p2 = await renglon('P2');
    const p3 = await renglon('P3');
    control(num(p2?.expected_qty) === -5 && num(p3?.expected_qty) === -3, 'P2 = −5 y P3 = −3 en la foto (no aplastados a 0)',
      `foto P2=${p2?.expected_qty} P3=${p3?.expected_qty}`);
    control(!!r.cut_at, 'cut_at guardado', 'cut_at vacío');
    const acta = await new InventoryCutActService(tk as never).getCutAct(folio).catch((e) => ({ error: String(e?.message ?? e) }));
    nota(`acta de corte: ${JSON.stringify(acta).slice(0, 400)}`);
    control(!(acta as any).error, 'el acta de corte responde', `acta de corte falla: ${(acta as any).error}`);

    // Equipo (la pantalla llama setAssignments tras abrir).
    await conteo('CAP').setAssignments(folio, 'counter', ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'R1', 'R2'].map((p) => U[p as Persona]));
    await conteo('CAP').setAssignments(folio, 'supervisor', [U.S1, U.S2]);
    await compuerta('CAP').asignarZonas(folio, { user_id: U.S1, zonas: ['TA', 'TB', 'TC'] });
    await compuerta('CAP').asignarZonas(folio, { user_id: U.S2, zonas: ['BA'] });
    expect(folio).toBeTruthy();
  });

  it('2 · Cola: siembra los 7 racks (TC01 incluido) + el montón', async () => {
    const t = await tomar('C1');
    const filas = await trx('commercial.inventory_count_rack_state').where({ count_id: folio, pass: 1 }).select('aisle_id');
    const codigos = filas.map((f: any) => codigo(f.aisle_id)).sort();
    nota(`cola vuelta 1: ${codigos.join(', ')} · C1 recibe ${codigo((t as any).rack?.aisle_id ?? null)}`);
    control(filas.length === 8 && codigos.includes('TC01') && codigos.includes('montón'),
      '8 filas en la cola: 7 racks + montón', `la cola sembró ${filas.length}: ${codigos.join(', ')}`);
    expect(filas.length).toBeGreaterThan(0);
  });

  it('3 · Vuelta 1: racks de la cola, doble toque, suma, vacío con capturas (409) y BA02 vacío', async () => {
    for (const p of ['C2', 'C3', 'C4', 'C6'] as Persona[]) await tomar(p);
    nota(`reparto inicial: ${[...tiene.entries()].map(([p, h]) => `${p}→${codigo(h.aisle)}`).join(' ')}`);

    // C1 en TA01: 12, y a los 5 s otra vez 12 → la pantalla pregunta «¿Otra vez 12?» → «Era el mismo» (no se manda).
    const hC1 = tiene.get('C1')!;
    control(codigo(hC1.aisle) === 'TA01', 'C1 tiene TA01', `C1 tiene ${codigo(hC1.aisle)}`);
    const ta01 = FISICO('TA01', 1) as Captura[];
    await capturar('C1', hC1.aisle, 1, ta01[0], 12);
    vuelta1De.set('TA01', 'C1');
    const otra = dobleToque(propias, { count_id: folio, product_id: P.P1, barcode: null, aisle_id: hC1.aisle, capture_pass: 1, cantidad: 12, unit: null }, Date.now() + 5_000);
    control(!!otra, 'el candado de doble toque pregunta «¿Otra vez 12?» → «Era el mismo»: no se manda', 'el candado de doble toque NO preguntó');
    control(num((await renglon('P1'))?.count_1) === 12, 'P1 queda en 12, no 24', `P1 count_1=${(await renglon('P1'))?.count_1}`);

    // ⛔ Rechazo 1: cerrar TA01 «vacío» con capturas → 409.
    const r1 = await rechazo(cola('C1').finish(folio, { aisle_id: hC1.aisle, vacio: true } as never));
    rechazos.push({ esperado: 'vacío con capturas → 409', obtenido: r1 ? `${r1.status} ${r1.code}` : 'PASÓ (no rechazó)' });
    control(r1?.status === 409 && r1.code === 'RACK_VACIO_CON_CAPTURAS', 'TA01 «vacío» con capturas → 409 RACK_VACIO_CON_CAPTURAS', `vacío con capturas: ${JSON.stringify(r1)}`);
    const sigueSuyo = await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: hC1.aisle, pass: 1 }).first();
    control(sigueSuyo?.holder_id === U.C1 && sigueSuyo?.status === 'taken', 'TA01 sigue siendo de C1 tras el 409', `TA01 tras el 409: ${sigueSuyo?.status}/${sigueSuyo?.holder_id}`);
    // Cierre normal (nivel 2 sin visitar → declarado vacío).
    const vac = nivelesDisponibles ? { niveles_vacios: [NIVEL['TA01:2']] } : {};
    const f1 = await cola('C1').finish(folio, { aisle_id: hC1.aisle, ...vac } as never);
    anotarSiguiente('C1', f1);
    nota(`C1 cerró TA01 (faltan_del_catalogo=${(f1 as any).cerrado?.faltan_del_catalogo}, niveles=${JSON.stringify((f1 as any).cerrado?.niveles)}) y recibe ${codigo(tiene.get('C1')?.aisle ?? null)} v${tiene.get('C1')?.pass}`);

    // C5 toma el siguiente (BA02 en el recorrido) y lo cierra VACÍO.
    await tomar('C5');
    control(codigo(tiene.get('C5')?.aisle ?? null) === 'BA02', 'C5 recibe BA02', `C5 recibe ${codigo(tiene.get('C5')?.aisle ?? null)} (la hoja: C5 cierra BA02 vacío)`);

    // El resto de la vuelta 1: cada quien trabaja su rack de vuelta 1 hasta que no quede ninguno.
    for (let vuelta = 0; vuelta < 20; vuelta++) {
      const pendiente = [...tiene.entries()].find(([, h]) => h.pass === 1);
      if (!pendiente) break;
      await trabajarRack(pendiente[0]);
    }
    const p7 = await renglon('P7');
    control(num(p7?.count_1) === 15, 'P7 vuelta 1 = 9 (5+4 en TA02) + 6 (BA01) = 15', `P7 count_1=${p7?.count_1}`);
    const ta02 = await trx('commercial.inventory_count_scan_log').where({ count_id: folio, item_id: p7.id, aisle_id: RACK.TA02, slot: 'count_1' }).select('quantity_native', 'capture_kind');
    nota(`P7 en TA02, vuelta 1: ${ta02.map((x: any) => `${x.capture_kind}:${Number(x.quantity_native)}`).join(' + ')}`);
    const ba02 = await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: RACK.BA02, pass: 1 }).first();
    control(ba02?.closed_empty === true && ba02?.closed_empty_by === U.C5, 'BA02 cerrado VACÍO por C5', `BA02: closed_empty=${ba02?.closed_empty} por ${NOMBRE[ba02?.closed_empty_by] ?? ba02?.closed_empty_by}`);
    const p5 = await renglon('P5');
    nota(`P5 tras «3 CJA»: count_1=${p5?.count_1} unit=${p5?.count_1_unit} factor=${p5?.count_1_factor}`);
    const unidades = await tk.run((t) => conteo('C4').unidadesDeConteo(t as never, P.P5, null, wh));
    nota(`unidades que el servidor ofrece para P5: ${JSON.stringify(unidades.opciones)}`);
    const erp = await trx('analytics.v_erp_stock_on_hand').where({ warehouse_id: wh, product_id: P.P5 }).first('qty_stock_units', 'display_box_factor', 'unit_source');
    nota(`v_erp_stock_on_hand de P5: ${JSON.stringify(erp)}`);
    const p9 = await renglon('P9');
    control(!!p9 && num(p9.count_1) === 4 && num(p9.expected_qty) === 0, 'P9 se agregó al folio al capturarlo (teórico 0, contado 4)', `P9: ${JSON.stringify(p9 && { expected: p9.expected_qty, c1: p9.count_1 })}`);
    nota(`vuelta 1: ${[...vuelta1De.entries()].map(([r, p]) => `${r}:${p}`).join(' ')}`);
    nota(`al terminar la vuelta 1 tienen: ${[...tiene.entries()].map(([p, h]) => `${p}→${codigo(h.aisle)} v${h.pass}`).join(' ')}`);
  });

  it('4 · Vuelta 2 por rack: nace al cerrar la 1 y nunca va a quien hizo la 1; C1 en vuelta 2 de P1 → 409', async () => {
    const filas = await trx('commercial.inventory_count_rack_state').where({ count_id: folio }).select('aisle_id', 'pass', 'held_by', 'status');
    const v2 = filas.filter((f: any) => f.pass === 2);
    control(v2.length === 8, 'las 8 filas tienen su vuelta 2', `vuelta 2 nacida en ${v2.length} de 8`);
    const choques = v2.filter((f: any) => {
      const v1 = filas.find((x: any) => x.pass === 1 && x.aisle_id === f.aisle_id);
      return (f.held_by ?? []).some((u: string) => (v1?.held_by ?? []).includes(u));
    });
    control(choques.length === 0, 'ninguna vuelta 2 cayó en quien hizo su vuelta 1', `vuelta 2 en manos de quien hizo la 1: ${choques.map((c: any) => codigo(c.aisle_id)).join(', ')}`);

    // ⛔ Rechazo 2: C1 intenta capturar P1 en la vuelta 2 de TA01.
    const r2 = await rechazo(conteo('C1').submitCount(folio, { product_id: P.P1, quantity: 12, scan_uuid: randomUUID(), capture_pass: 2, aisle_id: RACK.TA01, capture_kind: 'add' } as never));
    rechazos.push({ esperado: 'segunda vuelta de quien hizo la primera → 409', obtenido: r2 ? `${r2.status} ${r2.code}` : 'PASÓ (no rechazó)' });
    control(r2?.status === 409, `C1 en vuelta 2 de P1 → 409 ${r2?.code}`, `C1 en vuelta 2: ${JSON.stringify(r2)}`);
  });

  it('5 · Compuerta de la vuelta 1: listas, sin equivalencia, recuentos y firma rechazada en rojo', async () => {
    const g: any = await compuerta('CAP').gate(folio, 200);
    const lista = (cond: number, l?: string) => ((g.condiciones.find((c: any) => c.numero === cond)?.faltan.items ?? []) as any[])
      .filter((x) => !l || x.lista === l).map((x) => ORDEN.find((p) => P[p] === x.product_id) ?? x.clave);
    nota(`compuerta v1: ${g.condiciones.map((c: any) => `${c.numero}:${c.estado}(${c.cifra?.texto ?? ''})`).join(' · ')} · bloqueos=${JSON.stringify(g.bloqueos)}`);
    const aCero = lista(2, 'pasan_a_cero');
    const negativos = lista(2, 'negativo_sin_contar');
    const sobrantes = lista(3);
    control(JSON.stringify(aCero.sort()) === JSON.stringify(['P6']), '«pasan a cero» = {P6}', `pasan a cero = {${aCero.join(', ')}} (hoja: {P6})`);
    control(JSON.stringify(sobrantes.sort()) === JSON.stringify(['P3', 'P9']), 'sobrantes = {P3, P9}', `sobrantes = {${sobrantes.join(', ')}} (hoja: {P3, P9})`);
    nota(`negativos sin contar (lista propia de la compuerta): {${negativos.join(', ')}}; falto_en_una_ubicacion: {${lista(2, 'falto_en_una_ubicacion').join(', ')}}`);
    const items: any[] = await conteo('S1').listItems(folio);
    const p5 = items.find((x) => x.product_id === P.P5);
    control(p5?.sin_equivalencia === true, 'P5 aparece «sin equivalencia» en listItems', `P5 sin_equivalencia=${p5?.sin_equivalencia} (count_1=${p5?.count_1}, unidad=${p5?.count_1_unit})`);
    const p5EnCompuerta = JSON.stringify(g).includes(P.P5);
    nota(`P5 nombrado en la compuerta: ${p5EnCompuerta ? 'sí' : 'no'} · no_medido=${JSON.stringify(g.no_medido)}`);

    // Recuentos de la vuelta 1 (R1 no contó nada).
    const it = async (p: Prod) => (await renglon(p)).id as string;
    for (const [p, lista_, res] of [['P6', 'pasan_a_cero', 'no_esta'], ['P2', 'negativo_sin_contar', 'no_esta'], ['P3', 'sobrante', 'encontrado'], ['P9', 'sobrante', 'encontrado']] as [Prod, string, string][]) {
      const r = await rechazo(compuerta('CAP').registrarRecuento(folio, { item_id: await it(p), lista: lista_, resultado: res, recontado_por: U.R1 } as never));
      control(!r, `R1 recuenta ${p} (${lista_}: ${res})`, `recuento de ${p} por R1 rechazado: ${JSON.stringify(r)}`);
    }
    const p6 = await renglon('P6');
    control(num(p6?.count_1) === 0, 'P6 queda en 0 en count_1 tras el recuento de R1', `P6 tras el recuento de R1: count_1=${p6?.count_1} (la hoja dice «→ 0 en count_1»; el recuento se registra en inventory_count_recounts, no en count_1)`);

    // Fuera de recorrido (las tres), con el traspaso de P4 como evidencia.
    await compuerta('CAP').declararFuera(folio, { tipo: 'transito', nota: 'Traspaso SIMTR1: 8 de P4 en camino desde la otra sucursal', evidencia: ['SIMTR1'] } as never);
    await compuerta('CAP').declararFuera(folio, { tipo: 'camionetas', nota: 'no hay', evidencia: [] } as never);
    await compuerta('CAP').declararFuera(folio, { tipo: 'terceros', nota: 'no hay', evidencia: [] } as never);

    // ⛔ Rechazo 3: firmar el acta con la compuerta en rojo.
    const r3 = await rechazo(compuerta('CAP').sign(folio));
    const rojas = (r3?.body?.compuerta?.condiciones ?? []).filter((c: any) => c.estado !== 'cumplida').map((c: any) => `${c.numero}:${c.trabajo ?? c.estado}`);
    rechazos.push({ esperado: 'firma del acta en rojo → rechazada', obtenido: r3 ? `${r3.status} ${r3.code} (rojas: ${rojas.join('; ')})` : 'PASÓ (no rechazó)' });
    control(r3?.status === 409 && r3.code === 'COMPUERTA_NO_VERDE', 'firma en rojo → 409 COMPUERTA_NO_VERDE', `firma en rojo: ${JSON.stringify(r3 && { s: r3.status, c: r3.code })}`);
    nota(`rojas al intentar firmar la v1: ${rojas.join(' · ')}`);
  });

  it('6 · Vuelta 2 y su compuerta: P11 40 → R2 recuenta 48; P6 → 0 por R2; actas de las dos vueltas', async () => {
    // Quien tiene un rack de vuelta 2 lo trabaja; si quedan libres, los toman los contadores en orden.
    for (let i = 0; i < 40; i++) {
      const conRack = [...tiene.entries()].find(([, h]) => h.pass === 2);
      if (conRack) { await trabajarRack(conRack[0]); continue; }
      const libres = await trx('commercial.inventory_count_rack_state').where({ count_id: folio, pass: 2 }).whereNot({ status: 'done' }).count<{ n: string }[]>('* as n');
      if (Number(libres[0].n) === 0) break;
      let alguien = false;
      for (const p of CONTADORES) { const r: any = await tomar(p); if (r.rack) { alguien = true; break; } }
      if (!alguien) { discrepa('vuelta 2: quedan racks sin cerrar y nadie los puede tomar'); break; }
    }
    nota(`vuelta 2: ${[...vuelta2De.entries()].map(([r, p]) => `${r}:${p}`).join(' ')}`);

    // ── (integración) «Lo cuenta otro» de P7 en BA01 (vuelta 2): quien recibió BA01 ya contó P7 en la 1. ──
    const otrosFin = await cola('S1').loCuentaOtro(folio);
    const p7ba01 = otrosFin.find((o) => o.product_id === P.P7 && o.aisle_id === RACK.BA01 && o.pass === 2);
    control(!!p7ba01, 'P7 en BA01 (vuelta 2) quedó «lo cuenta otro» (quien lo recibió ya contó P7 en la 1)', `lo cuenta otro: ${JSON.stringify(otrosFin)}`.slice(0, 400));
    control(!!p7ba01?.contado_por_otro, 'y lo contó otra persona (R1) en esa vuelta', `P7 en BA01: ${JSON.stringify(p7ba01)}`.slice(0, 300));
    const ba02 = await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: RACK.BA02 }).orderBy('pass').select('pass', 'closed_empty', 'closed_empty_by');
    control(ba02.length === 2 && ba02.every((x: any) => x.closed_empty === true) && ba02[0].closed_empty_by !== ba02[1].closed_empty_by,
      'BA02 vacío confirmado en las dos vueltas por personas distintas', `BA02: ${JSON.stringify(ba02.map((x: any) => ({ v: x.pass, vacio: x.closed_empty, por: NOMBRE[x.closed_empty_by] })))}`);
    const p11 = await renglon('P11');
    control(num(p11?.count_1) === 48 && num(p11?.count_2) === 40 && p11?.status === 'discrepancy', 'P11: 48 / 40 → discrepancia',
      `P11: c1=${p11?.count_1} c2=${p11?.count_2} status=${p11?.status}`);
    // Tercer conteo de P11 por R2, que no lo contó (count_3).
    const r = await rechazo(conteo('R2').submitCount(folio, { product_id: P.P11, quantity: 48, scan_uuid: randomUUID(), recount: true, aisle_id: RACK.TB01, capture_kind: 'add' } as never));
    control(!r, 'R2 recuenta P11 = 48 (tercer conteo)', `recuento de P11 por R2: ${JSON.stringify(r)}`);
    const p11b = await renglon('P11');
    nota(`P11 tras R2: c3=${p11b?.count_3} final=${p11b?.final_qty} status=${p11b?.status} causa=${p11b?.reason_code}`);
    // P6 → 0 por R2 (no R1).
    const r6 = await rechazo(compuerta('CAP').registrarRecuento(folio, { item_id: (await renglon('P6')).id, lista: 'pasan_a_cero', resultado: 'no_esta', recontado_por: U.R2 } as never));
    control(!r6, 'R2 recuenta P6 (no está)', `recuento de P6 por R2: ${JSON.stringify(r6)}`);

    // P5: S1 fija 18 pz con motivo (sin equivalencia).
    const r5 = await rechazo(conteo('S1').resolveItem(folio, (await renglon('P5')).id, { final_qty: 18, reason_code: 'unidad_costo', notes: '3 cajas de 6 piezas: el catálogo no trae el factor' }));
    control(!r5, 'S1 fija P5 en 18 pz con motivo', `S1 fijando P5: ${JSON.stringify(r5 && { s: r5.status, c: r5.code, m: r5.message })}`);

    // Muestras por zona (respuestas reales: lo capturado está; lo del mapa no capturado, no).
    for (const zona of ['TA', 'TB', 'TC', 'BA']) {
      const m: any = await compuerta('CAP').proponerMuestra(folio, zona);
      const g: any = await compuerta('CAP').guardarMuestra(folio, { zona, ronda: m.ronda, renglones: m.renglones.map((x: any) => ({ direccion: x.direccion, elegido: x.elegido, ubicacion_id: x.ubicacion_id, item_id: x.item_id, en_anaquel: x.direccion === 'captura_a_anaquel' })) } as never);
      nota(`muestra zona ${zona}: ${m.renglones.length} renglones → ${g.resultado} (fallas ${g.fallas})`);
    }
    const g: any = await compuerta('CAP').gate(folio, 200);
    nota(`compuerta (todo cerrado): ${g.condiciones.map((c: any) => `${c.numero}:${c.estado}(${c.cifra?.texto ?? ''})`).join(' · ')} · bloqueos=${JSON.stringify(g.bloqueos)} · puede_aplicar_cero=${g.puede_aplicar_cero}`);
    const c1 = g.condiciones.find((c: any) => c.numero === 1);
    control(c1?.cifra?.hechas === 7 && c1?.cifra?.de === 7, '7 de 7 ubicaciones cerradas', `condición 1: ${c1?.cifra?.texto}`);

    // Acta de la vuelta 1 (folio todavía en la fase 1), avance a la 2, acta de la vuelta 2.
    const a1 = await rechazo(compuerta('CAP').sign(folio));
    control(!a1, 'acta de la vuelta 1 firmada con todo en verde', `acta v1: ${JSON.stringify(a1 && { s: a1.status, c: a1.code, m: a1.message.slice(0, 200) })}`);
    const av = await rechazo(conteo('CAP').advancePass(folio, { forzar: true, motivo: 'P2 y P6 recontados por otra persona: no están, pasan a cero con el acta', desde_fase: 1 }));
    control(!av, 'el folio avanza a la fase 2', `advancePass 1→2: ${JSON.stringify(av && { s: av.status, c: av.code, m: av.message.slice(0, 200) })}`);
    const a2 = await rechazo(compuerta('CAP').sign(folio));
    control(!a2, 'acta de la vuelta 2 firmada', `acta v2: ${JSON.stringify(a2 && { s: a2.status, c: a2.code, m: a2.message.slice(0, 200) })}`);
    const actas = await trx('commercial.inventory_count_coverage_acts').where({ count_id: folio }).orderBy('pass').select('pass', 'signed_by');
    nota(`actas: ${actas.map((x: any) => `v${x.pass} por ${NOMBRE[x.signed_by]}`).join(', ')}`);
  });

  it('7 · Conciliación: cada diferencia con su causa del catálogo', async () => {
    const c = await rechazo(conteo('S1').computeDiscrepancies(folio));
    if (c) discrepa(`computeDiscrepancies: ${c.status} ${c.code} ${c.message.slice(0, 200)}`);
    const items = await trx('commercial.inventory_count_items').where({ count_id: folio }).select('*');
    const de = (p: Prod) => items.find((x: any) => x.product_id === P[p]);
    nota(`tras calcular: ${ORDEN.map((p) => `${p}[${de(p)?.status} f=${de(p)?.final_qty} v=${de(p)?.variance} ${de(p)?.reason_code ?? '-'}]`).join(' ')}`);
    // Las causas de la hoja, puestas por S1 (supervisor, no contó). P2 y P6 los cerró el sistema.
    const causas: [Prod, number, string][] = [
      ['P1', 12, 'merma'], ['P3', 4, 'negativo_kepler'], ['P4', 10, 'transferencia'], ['P5', 18, 'unidad_costo'],
      ['P6', 0, 'merma'], ['P8', 102, 'dentro_tolerancia'], ['P9', 4, 'encontrado'], ['P11', 48, 'merma'],
    ];
    for (const [p, q, causa] of causas) {
      const r = await rechazo(conteo('S1').resolveItem(folio, de(p).id, { final_qty: q, reason_code: causa }));
      if (r) discrepa(`paso 7 · resolveItem(${p}, ${q}, ${causa}) por S1 → ${r.status} ${r.code ?? ''} ${r.message.slice(0, 160)}`);
      else nota(`✓ ${p}: ${q} con causa ${causa}`);
    }
    const prog: any = await conteo('CAP').getProgress(folio);
    nota(`bloqueos para reconciliar: ${JSON.stringify((prog.bloqueos ?? []).map((b: any) => b.code))} · puede_reconciliar=${prog.puede_reconciliar}`);
  });

  it('8 · Cierre: C1 no reconcilia; segunda firma; AP reconcilia; no se aplica dos veces', async () => {
    // ⛔ Rechazo 4: quien contó no reconcilia.
    const r4 = await rechazo(conteo('C1').reconcile(folio));
    rechazos.push({ esperado: 'reconciliar quien contó → rechazado', obtenido: r4 ? `${r4.status} ${r4.code ?? ''} «${r4.message.slice(0, 90)}»` : 'PASÓ (no rechazó)' });
    control(r4?.status === 403, 'C1 (contó) no reconcilia → 403', `C1 reconciliando: ${JSON.stringify(r4 && { s: r4.status, c: r4.code, m: r4.message.slice(0, 150) })}`);
    const ap2 = await rechazo(conteo('AP2').approveAdjustment(folio, { notes: 'revisado contra el acta y el reporte' }));
    if (ap2) discrepa(`segunda firma (AP2): ${ap2.status} ${ap2.code} ${ap2.message.slice(0, 200)}`);
    const rec = await rechazo(conteo('AP').reconcile(folio));
    control(!rec, 'AP reconcilia', `AP reconciliando: ${JSON.stringify(rec && { s: rec.status, c: rec.code, m: rec.message.slice(0, 300) })}`);
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first();
    nota(`folio: status=${f.status} reconciled_by=${NOMBRE[f.reconciled_by] ?? f.reconciled_by}`);
    const antes = await trx('commercial.inventory_count_items').where({ count_id: folio }).orderBy('id').select('id', 'final_qty', 'variance', 'adjustment_qty');
    // ⛔ Rechazo 5: doble ajuste (reconciliar otra vez / recalcular).
    const r5a = await rechazo(conteo('AP').reconcile(folio));
    const r5b = await rechazo(conteo('S1').computeDiscrepancies(folio));
    rechazos.push({ esperado: 'doble ajuste → no aplica dos veces', obtenido: `reconcile otra vez: ${r5a ? `${r5a.status} «${r5a.message.slice(0, 50)}»` : 'PASÓ'} · recalcular: ${r5b ? `${r5b.status} «${r5b.message.slice(0, 50)}»` : 'PASÓ'}` });
    const despues = await trx('commercial.inventory_count_items').where({ count_id: folio }).orderBy('id').select('id', 'final_qty', 'variance', 'adjustment_qty');
    control(!!r5a && !!r5b && JSON.stringify(antes) === JSON.stringify(despues), 'reconciliar otra vez / recalcular: rechazado y los renglones no cambian', 'el doble ajuste no se frenó o cambió renglones');
    const stock = await trx('commercial.stock').where({ warehouse_id: wh }).count<{ n: string }[]>('* as n');
    control(Number(stock[0].n) === 0, 'el cierre no escribió existencia (commercial.stock)', `commercial.stock tiene ${stock[0].n} filas del almacén`);
  });

  it('9 · Exportación (E), reporte (G) y rastro de P4: la tabla esperado vs obtenido', async () => {
    let aj: any = await ajuste('CAP').resumen(folio).catch((e) => ({ error: String(e?.message ?? e) }));
    if (aj.error) discrepa(`GET ajuste-kepler: ${aj.error}`);
    nota(`ajuste-kepler (sin generar): lotes=${(aj.lotes ?? []).map((l: any) => `${l.seccion}/${l.documento}/${l.estado}/${l.renglones}`).join(', ')} falta=${JSON.stringify(aj.falta)}`);
    if ((aj.lotes ?? []).some((l: any) => !l.detalle)) {
      const gen = await rechazo(ajuste('AP').generar(folio, {}));
      if (gen) discrepa(`POST ajuste-kepler/generar: ${gen.status} ${gen.message.slice(0, 200)}`);
      aj = await ajuste('CAP').resumen(folio);
    }
    const ind: any = await new InventoryIndicatorsController(tk as never).indicators(folio, undefined);
    const rep = ind.reporte;
    const difs: any[] = rep?.diferencias_por_producto?.medido ? rep.diferencias_por_producto.valor.renglones : [];
    if (!rep?.diferencias_por_producto?.medido) discrepa(`reporte G: diferencias por producto NO MEDIDAS: ${JSON.stringify(rep?.diferencias_por_producto).slice(0, 300)}`);
    const items = await trx('commercial.inventory_count_items').where({ count_id: folio }).select('*');

    const lineas: { p: Prod; lote: string; cant: number; imp: number | null }[] = [];
    for (const l of aj.lotes ?? []) for (const d of l.detalle ?? []) {
      const p = ORDEN.find((x) => P[x] === d.product_id);
      if (p) lineas.push({ p, lote: l.documento, cant: d.cantidad, imp: d.importe_sin_iva });
    }
    const porCapturar = (aj.se_resuelve_capturando ?? []) as any[];

    const fmt = (v: unknown) => (v == null ? '—' : String(v));
    const filas: string[] = [];
    let coinciden = 0;
    for (const p of ORDEN) {
      const h = HOJA[p];
      const it = items.find((x: any) => x.product_id === P[p]);
      const g = difs.find((x) => x.item_id === it?.id);
      const ls = lineas.filter((x) => x.p === p);
      const cap = porCapturar.some((x: any) => x.product_id === P[p] || x.item_id === it?.id || x.sku === SKU[p]);
      const doc = ls.length ? ls.map((x) => x.lote).join('+') : cap ? 'capturar documento' : g?.que_se_hace?.codigo === 'capturar_documento' ? 'capturar documento (G)' : '—';
      const final = g ? g.contado : num(it?.final_qty);
      const ajusteObt = ls.length ? ls.reduce((a, x) => a + (x.lote === 'N-A-30' ? x.cant : -x.cant), 0) : num(it?.adjustment_qty);
      const valor = ls.length ? ls.reduce((a, x) => a + (x.lote === 'N-A-30' ? 1 : -1) * Number(x.imp ?? NaN), 0) : 0;
      const causa = g?.causa_code ?? it?.reason_code ?? null;
      const okFinal = Number(final) === h.final;
      const okAj = Number(ajusteObt) === h.ajuste;
      const okVal = Math.abs(Number(valor) - h.valor) < 0.005;
      const okDoc = h.doc === '—' ? doc === '—' : doc.startsWith(h.doc);
      const okCausa = h.causa.startsWith('—') ? true : causa === h.causa;
      const todo = okFinal && okAj && okVal && okDoc && okCausa;
      if (todo) coinciden++;
      const m = (ok: boolean) => (ok ? '' : ' ✗');
      filas.push(`| ${p} | ${h.final} / ${fmt(final)}${m(okFinal)} | ${h.ajuste} / ${fmt(ajusteObt)}${m(okAj)} | ${h.valor} / ${Number.isFinite(valor) ? valor : '—'}${m(okVal)} | ${h.doc} / ${doc}${m(okDoc)} | ${h.causa} / ${fmt(causa)}${m(okCausa)} | ${todo ? 'SÍ' : 'NO'} |`);
      if (!todo) discrepa(`${p}: final ${h.final}/${fmt(final)} · ajuste ${h.ajuste}/${fmt(ajusteObt)} · valor ${h.valor}/${valor} · doc ${h.doc}/${doc} · causa ${h.causa}/${fmt(causa)} · (G: dif=${g?.diferencia} valor=${g?.valor_sin_iva} qué=${g?.que_se_hace?.codigo}; renglón: variance=${it?.variance} adj=${it?.adjustment_qty} acción=${it?.adjustment_action})`);
    }
    const na = (aj.lotes ?? []).filter((l: any) => l.documento === 'N-A-30' && l.contraajuste_de == null);
    const nd = (aj.lotes ?? []).filter((l: any) => l.documento === 'N-D-30' && l.contraajuste_de == null);
    const suma = (ls: any[], k: string) => ls.reduce((a, l) => a + Number(l[k] ?? 0), 0);
    const dif = ind.diferencia?.medido ? ind.diferencia.valor : null;
    const p4item = items.find((x: any) => x.product_id === P.P4);
    const p4g = difs.find((x) => x.item_id === p4item?.id);
    const cob = ind.cobertura?.medido ? ind.cobertura.valor : ind.cobertura;
    const tot = [
      `| Diferencia neta ajustada (G) | −304 | ${dif ? dif.neta_sin_iva : JSON.stringify(ind.diferencia).slice(0, 120)} |`,
      `| Diferencia bruta ajustada (G) | 1,748 | ${dif ? dif.bruta_sin_iva : '—'} |`,
      `| Neto / bruto de la exportación (E) | −304 / 1,748 | ${aj.neto_sin_iva} / ${aj.bruto ? aj.bruto.entradas_sin_iva + aj.bruto.salidas_sin_iva : '—'} (entradas ${aj.bruto?.entradas_sin_iva}, salidas ${aj.bruto?.salidas_sin_iva}) |`,
      `| Aparte: P4 por documento | +8, $320 | G: dif ${p4g?.diferencia}, valor ${p4g?.valor_sin_iva}, qué ${p4g?.que_se_hace?.codigo} · E: se_resuelve_capturando ${porCapturar.length} renglón(es) ${JSON.stringify(porCapturar).slice(0, 160)} |`,
      `| N-A-30 | 4 renglones, +18, +$722 | ${suma(na, 'renglones')} renglones, +${suma(na, 'cantidad_total')}, +$${suma(na, 'importe_sin_iva')} (fecha ${na.map((l: any) => l.fecha_documento).join(',')}) |`,
      `| N-D-30 | 4 renglones, −34, −$1,026 | ${suma(nd, 'renglones')} renglones, −${suma(nd, 'cantidad_total')}, −$${suma(nd, 'importe_sin_iva')} (fecha ${nd.map((l: any) => l.fecha_documento).join(',')}) |`,
      `| Fecha de los dos = la del corte | ${aj.fecha_corte} | ${[...na, ...nd].map((l: any) => l.fecha_documento).join(', ')} (fuente ${aj.fecha_corte_fuente}) |`,
      `| Ubicaciones cerradas (G cobertura) | 7 de 7 | ${cob?.cerradas ?? '—'} de ${cob?.total ?? '—'} ${ind.cobertura?.medido ? '' : JSON.stringify(cob).slice(0, 120)} |`,
      `| Pasaron a cero tras recuento (G) | 1 (P6) | ${JSON.stringify(rep?.pasados_a_cero_tras_recuento)} |`,
      `| Negativos llevados a lo contado (G) | 2 (P2, P3) | ${JSON.stringify(rep?.negativos_a_lo_contado)} |`,
    ];
    const trail: any = await new InventoryIndicatorsController(tk as never).trail(folio, p4item.id).catch((e) => ({ error: String(e?.message ?? e) }));
    const docsP4 = trail?.documentos?.medido === false ? trail.documentos : (trail?.documentos?.valor ?? trail?.documentos);
    nota(`rastro de P4 · claves: ${Object.keys(trail ?? {}).join(', ')}`);
    for (const k of Object.keys(trail ?? {}).filter((x) => /docum|transit|que_se|recuent|fijado/.test(x)))
      nota(`rastro de P4 · ${k}: ${String(JSON.stringify(trail[k])).slice(0, 700)}`);
    void docsP4;

    tablaFinal = (`\n[ICR.SIM] ═══ TABLA esperado / obtenido (folio ${folioTxt}) ═══
| Producto | Final | Ajuste | Valor sin IVA | Documento | Causa | ¿Coincide? |
|---|---|---|---|---|---|---|
${filas.join('\n')}

Coinciden ${coinciden} de 10.

| Total | Hoja | Sistema |
|---|---|---|
${tot.join('\n')}

| Rechazo esperado | Lo que dio el sistema |
|---|---|
${rechazos.map((r) => `| ${r.esperado} | ${r.obtenido} |`).join('\n')}
`);
    expect(filas).toHaveLength(10);
    // ⛔ Dientes (regla 12, PM 2-dic): la simulación imprimía «Coinciden 2 de 10» y salía VERDE. Sin la
    // migración de ICR.Z1.17 la compuerta no deja firmar (bien) y todo lo de abajo se cae en cadena; una
    // prueba que no lo dice en rojo no es una compuerta. Lo que se afirma es el DINERO contra la hoja.
    expect(coinciden, `la tabla esperado/obtenido no coincide:\n${filas.join('\n')}`).toBe(10);
    expect(dif?.neta_sin_iva).toBe(-304);
    expect(dif?.bruta_sin_iva).toBe(1748);
    expect(Number(aj.neto_sin_iva)).toBe(-304);
    expect([suma(na, 'renglones'), suma(na, 'cantidad_total'), suma(na, 'importe_sin_iva')]).toEqual([4, 18, 722]);
    expect([suma(nd, 'renglones'), suma(nd, 'cantidad_total'), suma(nd, 'importe_sin_iva')]).toEqual([4, 34, 1026]);
  });
});
