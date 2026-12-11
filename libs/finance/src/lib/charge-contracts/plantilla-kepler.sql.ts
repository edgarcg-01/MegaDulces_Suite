import type { Knex } from 'knex';
import {
  TOLERANCIA_IMPORTE_CARGO, plantillaDelRenglon, problemasDePlantilla, tipoSugeridoPorKepler, warehouseName,
  type CargoConSuGasto, type CatalogoKeplerDeGasto, type FormaKepler, type GuardarPlantillaKeplerBody, type ModoKeplerCargo,
  type NombresKepler, type PlantillaKeplerDeRenglon, type PlantillaKeplerDelContratoResponse, type PlantillaKeplerGuardada,
} from '@megadulces/contracts';
import { aplicacionesDeEstosPagos, llaveGasto, llavePago } from '../shared/pago-salda-gasto';
import { leerGastosDeKepler } from '../shared/gasto-de-kepler.sql';
import {
  acreedoresKepler, conceptosKepler, departamentosKepler, hayCatalogoKepler, proyectosKepler,
} from '../shared/catalogo-kepler.sql';
import { ErrorDeContrato } from './contratos-de-cargo.sql';

/**
 * `[PGP.216.1]` **La plantilla de Kepler de cada renglón de un contrato: leerla de la historia y guardar la que Tesorería
 * confirma** (anexo CR §3.9).
 *
 * La historia de UN cargo del banco, de punta a punta, sólo con lo que ya existe:
 *  1. el cargo y su renglón: `finance.v_automatic_bank_charges` (`[PGP.212]`);
 *  2. el pago `X-D-26` casado a ese movimiento: `finance.bank_recon_matches`. Un casado viejo sin sucursal se resuelve por
 *     folio + la cuenta del pago (`kdm1.c45`) = la cuenta del contrato, sólo si hay UNO. Sin casado, el candidato ÚNICO:
 *     un `X-D-26` de esa cuenta por el mismo importe (± $0.01) a ± 7 días, que ningún otro movimiento tenga casado ni
 *     reclame (medido en el C0: 76 de 159 cargos sin documento tenían uno);
 *  3. el gasto que saldó ese pago: `[CG.146]` (`pago-salda-gasto.ts`);
 *  4. la cabecera y los renglones del gasto: `gasto-de-kepler.sql.ts`;
 *  5. la forma del cargo y la plantilla del renglón: las reglas puras de `plantilla-kepler-de-cargo.contract.ts`.
 *
 * Cada eslabón que no se deja leer se DECLARA con su motivo (`ilegibles`), no se cuenta como «sin documento».
 *
 * Los caminos que escriben estas columnas son SÓLO `guardarPlantillaKepler` (regla 14).
 */

type Trx = Knex.Transaction;

/** Un año de cargos: la historia de un contrato mensual son 12 votos por renglón. */
export const DIAS_DE_HISTORIA = 365;
/** El candidato a un cargo sin casar (lo mismo que midió el C0 del 2026-12-09). */
const CANDIDATO_TOLERANCIA = 0.01;
const CANDIDATO_DIAS = 7;

/** Por qué un cargo no se deja leer, en las palabras de la pantalla (se pintan tal cual, REGLAS 18). */
export const MOTIVO = {
  otroDocumento: 'está conciliado con otro documento, no con un pago',
  sinSucursal: 'no se sabe de qué sucursal es su pago',
  pagoNoEnOds: 'no se encontró su pago en Kepler o está cancelado',
  pagoOtroImporte: 'su pago en Kepler es por otro importe',
  pagoSinGasto: 'su pago no se aplicó a ningún gasto',
  pagoAVarios: 'su pago salda varios gastos',
  gastoNoEnOds: 'no se encontró su gasto en Kepler o está cancelado',
} as const;

const t = (v: unknown): string => String(v ?? '').trim();
const cerca = (a: number, b: number, tol: number): boolean => Math.abs(Number(a) - Number(b)) <= tol + 1e-9;

const existeObjeto = async (trx: Trx, objeto: string): Promise<boolean> =>
  !!(await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [objeto])).rows[0]?.ok;

async function hayColumnasDePlantilla(trx: Trx): Promise<boolean> {
  const r = (await trx.raw(`SELECT count(*)::int AS n FROM information_schema.columns
     WHERE table_schema = 'finance' AND table_name = 'charge_contract_lines' AND column_name = 'kepler_confirmed_at'`)).rows[0];
  return Number(r?.n) > 0;
}

async function hayHistoriaKepler(trx: Trx): Promise<boolean> {
  const r = (await trx.raw(`SELECT to_regclass('kepler_ods.kdm1') IS NOT NULL AND to_regclass('kepler_ods.kdm6') IS NOT NULL
    AND to_regclass('analytics.v_pago_salda_gasto') IS NOT NULL AS ok`)).rows[0];
  return !!r?.ok && (await hayCatalogoKepler(trx));
}

const restarDias = (fecha: string, dias: number): string => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
};

interface CargoLeido { movimiento: string; renglon: string | null; fecha: string; importe: number }
interface Casado { suc: string | null; tipo: string; folio: string }

/**
 * Los cargos del contrato con lo que Kepler tiene de cada uno (pasos 1–4). Exportada para la prueba contra Postgres real:
 * es la que decide qué cargo vota y cuál se declara ilegible.
 */
export async function cargosConSuGasto(
  trx: Trx, tenantId: string, contratoId: string, cuentaDelContrato: string | null, desde: string, hasta: string,
): Promise<{ cargo: CargoLeido; leido: CargoConSuGasto }[]> {
  const cargos = ((await trx.raw(`
    SELECT a.bank_movement_id::text AS movimiento, a.contract_line_id::text AS renglon, to_char(a.movement_date, 'YYYY-MM-DD') AS fecha,
           a.amount::float8 AS importe
      FROM finance.v_automatic_bank_charges a
     WHERE a.tenant_id = ? AND a.contract_id = ? AND a.movement_date BETWEEN ?::date AND ?::date
     ORDER BY a.movement_date, a.bank_movement_id`, [tenantId, contratoId, desde, hasta])).rows as CargoLeido[])
    .map((c) => ({ ...c, importe: Number(c.importe) }));
  if (!cargos.length) return [];

  // Paso 2a: lo casado a cada movimiento, en el orden en que se casó.
  const casados = (await trx.raw(`
    SELECT r.bank_movement_id::text AS movimiento, r.kepler_sucursal AS suc, btrim(coalesce(r.kepler_doc_tipo, '')) AS tipo,
           btrim(coalesce(r.kepler_doc_folio, '')) AS folio
      FROM finance.bank_recon_matches r
     WHERE r.bank_movement_id = ANY(?::uuid[])
     ORDER BY r.bank_movement_id, r.created_at`, [cargos.map((c) => c.movimiento)])).rows as (Casado & { movimiento: string })[];
  const casadosDe = new Map<string, Casado[]>();
  for (const m of casados) (casadosDe.get(m.movimiento) ?? casadosDe.set(m.movimiento, []).get(m.movimiento)!).push(m);

  // Paso 2b: el casado viejo sin sucursal, por folio + la cuenta del pago (sólo si hay UNO).
  const sinSuc = [...new Set(casados.filter((m) => !m.suc && m.tipo === 'X-D-26' && m.folio).map((m) => m.folio))];
  const sucDelFolio = new Map<string, string>();
  if (sinSuc.length && cuentaDelContrato) {
    const filas = (await trx.raw(`
      SELECT btrim(m.c6) AS folio, array_agg(DISTINCT m.sucursal) AS sucs
        FROM kepler_ods.kdm1 m
       WHERE m.c2 = 'X' AND m.c3 = 'D' AND m.c4 = 26 AND btrim(m.c6) = ANY(?::text[]) AND btrim(coalesce(m.c45, '')) = ?
         AND btrim(coalesce(m.c43, '')) <> 'C'
       GROUP BY 1`, [sinSuc, cuentaDelContrato])).rows as { folio: string; sucs: string[] }[];
    for (const f of filas) if (f.sucs?.length === 1) sucDelFolio.set(f.folio, f.sucs[0]);
  }

  // Paso 2c: el candidato único de un cargo sin casar.
  const sinCasar = cargos.filter((c) => !casadosDe.get(c.movimiento)?.length);
  const candidatoDe = new Map<string, Casado>();
  if (sinCasar.length && cuentaDelContrato) {
    const filas = (await trx.raw(`
      SELECT c.mov AS movimiento, m.sucursal AS suc, btrim(m.c6) AS folio
        FROM unnest(?::text[], ?::date[], ?::numeric[]) AS c(mov, fecha, importe)
        JOIN kepler_ods.kdm1 m
          ON m.c2 = 'X' AND m.c3 = 'D' AND m.c4 = 26 AND btrim(coalesce(m.c43, '')) <> 'C' AND btrim(coalesce(m.c45, '')) = ?
         AND m.c16 BETWEEN c.importe - ?::numeric AND c.importe + ?::numeric
         AND m.c9 BETWEEN c.fecha - ?::int AND c.fecha + ?::int
       WHERE NOT EXISTS (SELECT 1 FROM finance.bank_recon_matches r
                          WHERE btrim(r.kepler_doc_tipo) = 'X-D-26' AND btrim(r.kepler_doc_folio) = btrim(m.c6)
                            AND (r.kepler_sucursal = m.sucursal OR r.kepler_sucursal IS NULL))`,
    [sinCasar.map((c) => c.movimiento), sinCasar.map((c) => c.fecha), sinCasar.map((c) => c.importe), cuentaDelContrato,
      CANDIDATO_TOLERANCIA, CANDIDATO_TOLERANCIA, CANDIDATO_DIAS, CANDIDATO_DIAS])).rows as { movimiento: string; suc: string; folio: string }[];
    const porMov = new Map<string, { suc: string; folio: string }[]>();
    const reclamantes = new Map<string, number>();
    for (const f of filas) {
      (porMov.get(f.movimiento) ?? porMov.set(f.movimiento, []).get(f.movimiento)!).push(f);
      reclamantes.set(llavePago(f.suc, f.folio), (reclamantes.get(llavePago(f.suc, f.folio)) ?? 0) + 1);
    }
    for (const [mov, xs] of porMov) {
      // Único para el cargo Y reclamado sólo por él: dos cargos iguales en la misma semana no se reparten un pago a ciegas.
      if (xs.length === 1 && reclamantes.get(llavePago(xs[0].suc, xs[0].folio)) === 1) candidatoDe.set(mov, { suc: xs[0].suc, tipo: 'X-D-26', folio: xs[0].folio });
    }
  }

  // El pago de cada cargo (o por qué no hay uno legible).
  const pagoDe = new Map<string, { suc: string; folio: string } | { motivo: string } | null>();
  for (const c of cargos) {
    const docs = casadosDe.get(c.movimiento) ?? [];
    if (!docs.length) {
      const cand = candidatoDe.get(c.movimiento);
      pagoDe.set(c.movimiento, cand ? { suc: cand.suc!, folio: cand.folio } : null);
      continue;
    }
    const pago = docs.find((d) => d.tipo === 'X-D-26');
    if (!pago) { pagoDe.set(c.movimiento, { motivo: MOTIVO.otroDocumento }); continue; }
    const suc = pago.suc ?? sucDelFolio.get(pago.folio) ?? null;
    pagoDe.set(c.movimiento, suc ? { suc, folio: pago.folio } : { motivo: MOTIVO.sinSucursal });
  }

  // Paso 2d: la cabecera de cada pago (vivo) y su total.
  const pagos = [...new Map([...pagoDe.values()].flatMap((p) => (p && 'suc' in p ? [[llavePago(p.suc, p.folio), p] as const] : []))).values()];
  const totalDelPago = new Map<string, number>();
  if (pagos.length) {
    const filas = (await trx.raw(`
      SELECT m.sucursal AS suc, btrim(m.c6) AS folio, m.c16::float8 AS total
        FROM kepler_ods.kdm1 m
        JOIN unnest(?::text[], ?::text[]) AS p(suc, folio) ON p.suc = m.sucursal AND p.folio = btrim(m.c6)
       WHERE m.c2 = 'X' AND m.c3 = 'D' AND m.c4 = 26 AND btrim(coalesce(m.c43, '')) <> 'C'`,
    [pagos.map((p) => p.suc), pagos.map((p) => p.folio)])).rows as { suc: string; folio: string; total: number }[];
    for (const f of filas) totalDelPago.set(llavePago(f.suc, f.folio), Number(f.total));
  }

  // Pasos 3 y 4: el gasto de cada pago y lo que dice.
  const aplicaciones = await aplicacionesDeEstosPagos(trx, tenantId, pagos.map((p) => ({ sucursal: p.suc, folio: p.folio })));
  const gastosDelPago = new Map<string, Set<string>>();
  for (const a of aplicaciones) {
    const k = llavePago(a.sucursal, a.pago_folio);
    (gastosDelPago.get(k) ?? gastosDelPago.set(k, new Set()).get(k)!).add(a.gasto_folio);
  }
  const gastosPedidos = [...gastosDelPago.entries()].flatMap(([k, gs]) => (gs.size === 1 ? [{ sucursal: k.split('|')[0], folio: [...gs][0] }] : []));
  const gastos = await leerGastosDeKepler(trx, gastosPedidos);

  return cargos.map((c) => {
    const base = { fecha: c.fecha, importe: c.importe };
    const p = pagoDe.get(c.movimiento);
    if (!p) return { cargo: c, leido: { ...base, gasto: null } };
    if ('motivo' in p) return { cargo: c, leido: { ...base, gasto: null, ilegible: p.motivo } };
    const kp = llavePago(p.suc, p.folio);
    const total = totalDelPago.get(kp);
    if (total === undefined) return { cargo: c, leido: { ...base, gasto: null, ilegible: MOTIVO.pagoNoEnOds } };
    if (!cerca(total, c.importe, TOLERANCIA_IMPORTE_CARGO)) return { cargo: c, leido: { ...base, gasto: null, ilegible: MOTIVO.pagoOtroImporte } };
    const gs = gastosDelPago.get(kp);
    if (!gs?.size) return { cargo: c, leido: { ...base, gasto: null, ilegible: MOTIVO.pagoSinGasto } };
    if (gs.size > 1) return { cargo: c, leido: { ...base, gasto: null, ilegible: MOTIVO.pagoAVarios } };
    const g = gastos.get(llaveGasto(p.suc, [...gs][0]));
    if (!g) return { cargo: c, leido: { ...base, gasto: null, ilegible: MOTIVO.gastoNoEnOds } };
    return { cargo: c, leido: { ...base, gasto: g } };
  });
}

interface RenglonConPlantilla {
  id: string; description: string;
  kepler_creditor: string | null; kepler_branch: string | null; kepler_mode: ModoKeplerCargo | null; kepler_concept: string | null;
  kepler_project: string | null; kepler_department: string | null; kepler_document: string | null;
  kepler_confirmed_at: Date | string | null; kepler_confirmed_by: string | null;
}

const guardadaDe = (r: RenglonConPlantilla): PlantillaKeplerGuardada | null => {
  if (!r.kepler_confirmed_at || !r.kepler_mode) return null;
  return {
    acreedor: t(r.kepler_creditor), sucursal: t(r.kepler_branch), modo: r.kepler_mode,
    concepto: r.kepler_concept, proyecto: r.kepler_project, departamento: r.kepler_department, documento: r.kepler_document,
    confirmada: { por: t(r.kepler_confirmed_by), el: r.kepler_confirmed_at instanceof Date ? r.kepler_confirmed_at.toISOString() : String(r.kepler_confirmed_at) },
  };
};

/**
 * `[PGP.216.1]` **Cómo se escribe en Kepler cada renglón del contrato**: la plantilla que dice la historia (con cuántas veces
 * la usó Finanzas y las otras formas) y la confirmada, si ya hay. Sin el ODS, `medido: false` y cada historia en `null`.
 */
export async function leerPlantillaKepler(trx: Trx, tenantId: string, contratoId: string, hoy: string): Promise<PlantillaKeplerDelContratoResponse> {
  if (!(await existeObjeto(trx, 'finance.charge_contracts'))) {
    throw new ErrorDeContrato('sin_medir', 'Los contratos todavía no existen en esta base (falta aplicar la migración 20261126001551).');
  }
  const c = (await trx.raw(`
    SELECT c.id::text, ba.account_label AS cuenta
      FROM finance.charge_contracts c JOIN finance.bank_accounts ba ON ba.id = c.charge_bank_account_id
     WHERE c.tenant_id = ? AND c.id = ?`, [tenantId, contratoId])).rows[0] as { id: string; cuenta: string | null } | undefined;
  if (!c) throw new ErrorDeContrato('no_existe', 'Ese contrato no existe.');
  const conPlantilla = await hayColumnasDePlantilla(trx);
  const renglones = (await trx.raw(`
    SELECT l.id::text, l.description,
           ${conPlantilla
    ? 'l.kepler_creditor, l.kepler_branch, l.kepler_mode, l.kepler_concept, l.kepler_project, l.kepler_department, l.kepler_document, l.kepler_confirmed_at, l.kepler_confirmed_by'
    : 'NULL AS kepler_creditor, NULL AS kepler_branch, NULL AS kepler_mode, NULL AS kepler_concept, NULL AS kepler_project, NULL AS kepler_department, NULL AS kepler_document, NULL AS kepler_confirmed_at, NULL AS kepler_confirmed_by'}
      FROM finance.charge_contract_lines l
     WHERE l.tenant_id = ? AND l.contract_id = ?
     ORDER BY l.sort_order, l.id`, [tenantId, contratoId])).rows as RenglonConPlantilla[];

  const desde = restarDias(hoy, DIAS_DE_HISTORIA);
  const vacios: PlantillaKeplerDeRenglon[] = renglones.map((r) => ({ renglon_id: r.id, descripcion: r.description, historia: null, guardada: guardadaDe(r) }));
  const nombresVacios: NombresKepler = { acreedores: {}, conceptos: {}, proyectos: {}, departamentos: {} };
  const base = { contrato_id: contratoId, desde, hasta: hoy, cargos_sin_renglon: 0, tipo_sugerido: null };
  if (!(await hayHistoriaKepler(trx)) || !(await existeObjeto(trx, 'finance.v_automatic_bank_charges'))) {
    return { ...base, medido: false, motivo: 'Sin el ODS de Kepler (o sin la vista de cargos automáticos) en esta base: no se puede leer cómo se capturó cada cargo.', renglones: vacios, nombres: nombresVacios };
  }

  const leidos = await cargosConSuGasto(trx, tenantId, contratoId, c.cuenta ? t(c.cuenta) : null, desde, hoy);
  const porRenglon = new Map<string, CargoConSuGasto[]>();
  let sinRenglon = 0;
  for (const { cargo, leido } of leidos) {
    if (!cargo.renglon) { sinRenglon++; continue; }
    (porRenglon.get(cargo.renglon) ?? porRenglon.set(cargo.renglon, []).get(cargo.renglon)!).push(leido);
  }
  const salida: PlantillaKeplerDeRenglon[] = renglones.map((r) => ({
    renglon_id: r.id, descripcion: r.description, historia: plantillaDelRenglon(porRenglon.get(r.id) ?? []), guardada: guardadaDe(r),
  }));
  const formas: Pick<FormaKepler, 'acreedor' | 'sucursal' | 'concepto' | 'proyecto' | 'departamento'>[] = [
    ...salida.flatMap((s) => s.historia?.formas.map((f) => f.forma) ?? []),
    ...salida.flatMap((s) => (s.guardada ? [{
      acreedor: s.guardada.acreedor, sucursal: s.guardada.sucursal, concepto: t(s.guardada.concepto), proyecto: t(s.guardada.proyecto),
      departamento: t(s.guardada.departamento),
    }] : [])),
  ];
  return {
    ...base, medido: true, motivo: null, renglones: salida, cargos_sin_renglon: sinRenglon,
    tipo_sugerido: tipoSugeridoPorKepler(salida.flatMap((s) => (s.historia ? [s.historia] : []))),
    nombres: await nombresDe(trx, formas),
  };
}

/** Los nombres de Kepler de las claves que aparecen, por sucursal (una consulta por catálogo y sucursal: son pocas). */
async function nombresDe(trx: Trx, formas: readonly Pick<FormaKepler, 'acreedor' | 'sucursal' | 'concepto' | 'proyecto' | 'departamento'>[]): Promise<NombresKepler> {
  const out: NombresKepler = { acreedores: {}, conceptos: {}, proyectos: {}, departamentos: {} };
  const porSuc = new Map<string, { acr: Set<string>; con: Set<string>; pry: Set<string>; dep: Set<string> }>();
  for (const f of formas) {
    const s = t(f.sucursal);
    if (!s) continue;
    const e = porSuc.get(s) ?? porSuc.set(s, { acr: new Set(), con: new Set(), pry: new Set(), dep: new Set() }).get(s)!;
    if (t(f.acreedor)) e.acr.add(t(f.acreedor));
    if (t(f.concepto)) e.con.add(t(f.concepto));
    if (t(f.proyecto)) e.pry.add(t(f.proyecto));
    if (t(f.departamento)) e.dep.add(t(f.departamento));
  }
  for (const [s, e] of porSuc) {
    for (const a of await acreedoresKepler(trx, s, [...e.acr])) out.acreedores[`${s}|${a.codigo}`] = a.nombre;
    for (const x of await conceptosKepler(trx, s, [...e.con])) out.conceptos[`${s}|${x.codigo}`] = x.nombre;
    for (const x of await proyectosKepler(trx, s, [...e.pry])) out.proyectos[`${s}|${x.codigo}`] = x.nombre;
    for (const x of await departamentosKepler(trx, s, [...e.dep])) out.departamentos[`${s}|${x.codigo}`] = x.nombre;
  }
  return out;
}

/** `[PGP.216.1]` El catálogo de gasto de una sucursal, para elegir lo que la historia no propone. */
export async function leerCatalogoKeplerDeGasto(trx: Trx, sucursal: string): Promise<CatalogoKeplerDeGasto> {
  if (!/^\d{2}$/.test(sucursal)) throw new ErrorDeContrato('invalido', 'La sucursal de Kepler son dos dígitos, como 00.');
  if (!(await hayCatalogoKepler(trx))) return { sucursal, medido: false, acreedores: [], conceptos: [], proyectos: [], departamentos: [] };
  return {
    sucursal, medido: true,
    acreedores: await acreedoresKepler(trx, sucursal),
    conceptos: await conceptosKepler(trx, sucursal),
    proyectos: await proyectosKepler(trx, sucursal),
    departamentos: await departamentosKepler(trx, sucursal),
  };
}

/** Las sucursales cuyo `kdco` llega recortado al ODS (`[CS.3.11]`): el mensaje lo dice para no afirmar que no existe. */
const CATALOGO_RECORTADO = new Set(['01', '06', '07', '08']);

/**
 * `[PGP.216.1]` **Tesorería confirma la plantilla de UN renglón.** Se niega, en llano, si le falta algo
 * (`problemasDePlantilla`), si el contrato ya no cobra (terminado o rechazado), si el renglón no es del contrato, o si una
 * clave no existe en el catálogo de Kepler de ESA sucursal según el ODS (sin el ODS no se guarda: no se puede revisar).
 * En `abono`, el documento tiene que ser un gasto `X-A-10` vivo de ese acreedor.
 */
export async function guardarPlantillaKepler(trx: Trx, tenantId: string, contratoId: string, actor: string, b: GuardarPlantillaKeplerBody): Promise<void> {
  const faltan = problemasDePlantilla(b);
  if (faltan.length) throw new ErrorDeContrato('invalido', faltan.join(' '));
  if (!(await hayColumnasDePlantilla(trx))) {
    // Sin las columnas de la migración 20261209121013: la base no está al día (lo arregla Sistemas, no la persona).
    throw new ErrorDeContrato('sin_medir', 'No se pudo guardar la plantilla: a esta base le falta una actualización. Avisa a Sistemas.');
  }
  const c = (await trx.raw(`SELECT status FROM finance.charge_contracts WHERE tenant_id = ? AND id = ? FOR UPDATE`, [tenantId, contratoId])).rows[0] as { status: string } | undefined;
  if (!c) throw new ErrorDeContrato('no_existe', 'Ese contrato no existe.');
  if (c.status !== 'propuesto' && c.status !== 'confirmado') {
    throw new ErrorDeContrato('transicion', `El contrato está ${c.status === 'cancelado' ? 'rechazado' : c.status}: ya no cobra, su plantilla no se cambia.`);
  }
  const renglon = await trx('finance.charge_contract_lines').where({ tenant_id: tenantId, contract_id: contratoId, id: t(b.renglon_id) }).first('id');
  if (!renglon) throw new ErrorDeContrato('invalido', 'Ese concepto no es de este contrato.');
  if (!(await hayCatalogoKepler(trx)) || !(await existeObjeto(trx, 'kepler_ods.kdm1'))) {
    throw new ErrorDeContrato('sin_medir', 'Sin dato de Kepler no se puede revisar que las claves existan: la plantilla no se guarda. Intenta más tarde.');
  }
  const s = t(b.sucursal);
  const acreedor = t(b.acreedor);
  const modo = b.modo;
  const suc = warehouseName(s) || s;
  const recortado = CATALOGO_RECORTADO.has(s) ? ` (el catálogo de ${suc} llega incompleto a la Suite: si existe en su Kepler, avísale a Sistemas)` : '';
  const no: string[] = [];
  if (!(await acreedoresKepler(trx, s, [acreedor])).length) no.push(`El Kepler de ${suc} no tiene al acreedor ${acreedor} en su catálogo.`);
  // El folio como lo escribe Kepler: 7 dígitos con ceros a la izquierda (12,700 de 12,700 gastos de 2026, medido el
  // 2026-12-09). Se acepta sin los ceros (`10185` = `0010185`) y se guarda como está en Kepler.
  let documento: string | null = null;
  if (modo === 'abono') {
    const doc = t(b.documento);
    const vivo = (await trx.raw(`
      SELECT btrim(c10) AS acreedor, btrim(c6) AS folio FROM kepler_ods.kdm1
       WHERE sucursal = ? AND c2 = 'X' AND c3 = 'A' AND c4 = 10 AND ltrim(btrim(c6), '0') = ltrim(?, '0') AND btrim(coalesce(c43, '')) <> 'C'
       LIMIT 1`, [s, doc])).rows[0] as { acreedor: string; folio: string } | undefined;
    if (!vivo) no.push(`El gasto ${doc} no está vivo en Kepler (${suc}): no existe o se canceló.`);
    else if (t(vivo.acreedor) !== acreedor) no.push(`El gasto ${doc} es de ${t(vivo.acreedor)}, no de ${acreedor}.`);
    else documento = t(vivo.folio);
  } else {
    const concepto = (await conceptosKepler(trx, s, [t(b.concepto)]))[0];
    if (!concepto) no.push(`El concepto ${t(b.concepto)} no está en el catálogo de Kepler de ${suc}${recortado}.`);
    else if (!t(concepto.cuenta)) no.push(`El concepto ${t(b.concepto)} no tiene cuenta contable en Kepler (${suc}): con él no se captura un gasto.`);
    if (!(await proyectosKepler(trx, s, [t(b.proyecto)])).length) no.push(`El proyecto ${t(b.proyecto)} no está en el catálogo de Kepler de ${suc}.`);
    if (!(await departamentosKepler(trx, s, [t(b.departamento)])).length) no.push(`El departamento ${t(b.departamento)} no está en el catálogo de Kepler de ${suc}.`);
  }
  if (no.length) throw new ErrorDeContrato('invalido', no.join(' '));
  await trx('finance.charge_contract_lines').where({ tenant_id: tenantId, id: t(b.renglon_id) }).update({
    kepler_creditor: acreedor, kepler_branch: s, kepler_mode: modo,
    kepler_concept: modo === 'abono' ? null : t(b.concepto),
    kepler_project: modo === 'abono' ? null : t(b.proyecto),
    kepler_department: modo === 'abono' ? null : t(b.departamento),
    kepler_document: modo === 'abono' ? documento : null,
    kepler_confirmed_at: trx.fn.now(), kepler_confirmed_by: actor,
    updated_at: trx.fn.now(), updated_by: actor,
  });
}
