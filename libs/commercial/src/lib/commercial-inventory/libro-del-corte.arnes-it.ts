/**
 * `[ICR.Z0.1]` / `[ICR.Z0.4]` — **Arnés de las pruebas de integración**: deja en la base de
 * pruebas las dos vistas del corte, DENTRO de la transacción de la prueba (se revierten con ella).
 *
 * ¿Por qué hace falta? Sus migraciones (`20261201213231`, `20261201213233`) se OMITEN en una base
 * sin las vecinas que en prod sí existen (`analytics.resolved_product_box_factor`,
 * `analytics.v_branch_erp_cutover`): medido, la base local y la del CI no las tienen. Y desde
 * `[ICR.Z0.1]` un folio TOTAL no se abre sin `v_inventory_count_book` (a propósito: sembrarlo de la
 * hermana perdería los negativos en silencio).
 *
 * Lo que hace, y nada más:
 *  · si falta una vecina, la crea VACÍA con las columnas que la vista lee (sin factor resuelto el
 *    factor sale 1, que es lo que la vista ya hace con un producto sin factor; sin fecha de corte
 *    del CEDIS la `00` queda fuera, y las pruebas no usan la `00`);
 *  · crea cada vista con el SELECT **exportado por su propia migración** (`SELECT_SQL`): se ejerce
 *    la consulta de prod, no una copia.
 *
 * ⛔ No es código de producción: sólo lo importan specs `*.it.spec.ts`.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';

const MIG = (f: string) => resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`);
const LIBRO = '20261201213231_icr_z_c0_existencia_sin_piso_para_el_folio_total.js';
const DOCUMENTOS = '20261201213233_icr_z_c0_documentos_del_corte_y_transito.js';

interface MigracionDeVista {
  VISTA: string;
  SELECT_SQL: string;
}

const cargar = (f: string): MigracionDeVista => createRequire(__filename)(MIG(f)) as MigracionDeVista;

async function existe(trx: Knex, obj: string): Promise<boolean> {
  const r = (await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [obj])) as { rows: { ok: boolean }[] };
  return r.rows[0]?.ok === true;
}

/**
 * Asegura `analytics.v_inventory_count_book` y `analytics.v_inventory_cut_documents` en `trx`.
 * Devuelve lo que tuvo que crear (para decirlo en la salida de la prueba).
 *
 * Con una TRANSACCIÓN, lo creado se revierte con ella. Con la conexión suelta (suites que commitean
 * y limpian a mano, como motivo-y-reparto), quien llama lo quita en su afterAll con
 * `quitarVistasDelCorte(knex, creado)`.
 */
export async function asegurarVistasDelCorte(trx: Knex): Promise<string[]> {
  const creado: string[] = [];
  const libro = cargar(LIBRO);
  if (!(await existe(trx, libro.VISTA))) {
    if (!(await existe(trx, 'analytics.resolved_product_box_factor'))) {
      await trx.raw(`CREATE VIEW analytics.resolved_product_box_factor AS
        SELECT NULL::uuid AS tenant_id, NULL::uuid AS product_id, NULL::numeric AS box_factor WHERE false`);
      creado.push('analytics.resolved_product_box_factor (vacía)');
    }
    if (!(await existe(trx, 'analytics.v_branch_erp_cutover'))) {
      await trx.raw(`CREATE VIEW analytics.v_branch_erp_cutover AS
        SELECT NULL::text AS kepler_code, NULL::date AS cutover_date WHERE false`);
      creado.push('analytics.v_branch_erp_cutover (vacía)');
    }
    await trx.raw(`CREATE VIEW ${libro.VISTA} WITH (security_invoker = true) AS ${libro.SELECT_SQL}`);
    creado.push(libro.VISTA);
  }
  const docs = cargar(DOCUMENTOS);
  if (!(await existe(trx, docs.VISTA))) {
    await trx.raw(`CREATE VIEW ${docs.VISTA} WITH (security_invoker = true) AS ${docs.SELECT_SQL}`);
    creado.push(docs.VISTA);
  }
  return creado;
}

/** Quita, en orden inverso, lo que `asegurarVistasDelCorte` creó con una conexión suelta. */
export async function quitarVistasDelCorte(k: Knex, creado: string[]): Promise<void> {
  for (const c of [...creado].reverse()) {
    const nombre = c.replace(/ \(vacía\)$/, '');
    if (!/^analytics\.[a-z_]+$/.test(nombre)) continue;
    await k.raw(`DROP VIEW IF EXISTS ${nombre}`);
  }
}
