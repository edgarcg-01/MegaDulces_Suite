'use strict';
/**
 * `[ICR.Z.K]` — **Lo que le faltaba al sistema para el informe final del inventario total**
 * (anexo `FASE_ICR_ANEXO_REPORTE_FINAL_Y_CRITERIOS_DE_EDGAR_2026-12-02.md`, «lo que falta en el
 * sistema»). Tres piezas propias (dato de la Suite, no de Kepler: regla 1 no aplica) y una columna:
 *
 *  1. `commercial.inventory_variance_causes.clase_de_merma` — cada causa del catálogo dice si su
 *     diferencia es merma **conocida** (caducidad, daño, robo con evidencia), **desconocida** (lo que
 *     no se explica: no encontrado tras recuento, merma declarada, sobrante sin explicar) o un error
 *     **administrativo** (documento sin capturar, unidad o costo, negativo de Kepler, corte). Así el
 *     informe separa la merma física de los errores de papel SIN repartir nada a ojo (Beck, RILA 2016).
 *     Seed de las 19 causas; espejo en `informe/clase-de-merma.ts` (la prueba IT compara los dos).
 *     NULLable: una causa nueva sin clase sale «sin clase» en el informe, nunca se adivina.
 *
 *  2. `commercial.inventory_count_findings` — los **hallazgos y el plan de acción** (sección 5):
 *     qué se encontró, evidencia, impacto a costo sin IVA, causa raíz, acción, dueño, fecha
 *     compromiso y estado; liga opcional al renglón y al expediente de Prevención.
 *
 *  3. `commercial.inventory_count_reports` + `commercial.inventory_count_report_signatures` — la
 *     **versión y las firmas** del informe. La PRIMERA firma congela la versión: guarda el contenido
 *     firmado (`contenido`, foto en el tiempo) y su huella; las demás firmas firman esa misma huella.
 *     ⛔ Una versión firmada no se edita (trigger, no sólo el servicio): se abre la versión siguiente
 *     con «qué cambió». Mientras la última versión esté firmada, los hallazgos tampoco se editan.
 *     Una firma por papel (capitán, encargado, Prevención, Contraloría, Dirección General enterado)
 *     y una persona no firma dos papeles.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-02) ────────────────────────────────────────
 *  · 0 folios `full` reconciliados (8 `full`, todos cancelados): ninguna fila que migrar.
 *  · Las tres tablas no existen; `inventory_variance_causes` (D, `20261202000700`) tiene 19 causas.
 *
 * Sin ella: `GET counts/:id/informe` sale igual pero con la clase de merma, hallazgos, versión y
 * firmas en NO MEDIDO («la tabla … no existe»); crear hallazgos, abrir versión y firmar dan 409
 * `INFORME_SIN_MIGRACION`.
 *
 * Idempotente. Sin borrar nada. No se aplica en prod desde una laptop (regla 17).
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const CAUSAS_T = 'commercial.inventory_variance_causes';
const HALLAZGOS_T = 'commercial.inventory_count_findings';
const INFORMES_T = 'commercial.inventory_count_reports';
const FIRMAS_T = 'commercial.inventory_count_report_signatures';

/** ⛔ Espejo EXACTO de `CLASE_DE_MERMA_POR_CAUSA` (`libs/commercial/.../informe/clase-de-merma.ts`). */
const CLASES = [
  ['error_conteo', 'administrativa'],
  ['dentro_tolerancia', 'desconocida'],
  ['corte', 'administrativa'],
  ['producto_parecido', 'administrativa'],
  ['mal_ubicado', 'administrativa'],
  ['unidad_costo', 'administrativa'],
  ['error_sistema', 'administrativa'],
  ['recepcion', 'administrativa'],
  ['devolucion', 'administrativa'],
  ['devolucion_proveedor', 'administrativa'],
  ['transferencia', 'administrativa'],
  ['caducado', 'conocida'],
  ['dañado', 'conocida'],
  ['robo', 'conocida'],
  ['encontrado', 'desconocida'],
  ['negativo_kepler', 'administrativa'],
  ['no_encontrado_recuento', 'desconocida'],
  ['merma', 'desconocida'],
  ['otro', 'desconocida'],
];

/** Mismos permisos que `inventory_count_items` (regla 20), como la migración de D. */
async function proteger(knex, tabla) {
  await knex.raw(`
    DO $$
    DECLARE r RECORD;
    BEGIN
      FOR r IN SELECT rolname,
                      has_table_privilege(rolname, 'commercial.inventory_count_items', 'SELECT') AS leer,
                      has_table_privilege(rolname, 'commercial.inventory_count_items', 'UPDATE') AS escribir
                 FROM pg_roles WHERE rolcanlogin
      LOOP
        IF r.leer THEN EXECUTE format('GRANT SELECT ON ${tabla} TO %I', r.rolname); END IF;
        IF r.escribir THEN EXECUTE format('GRANT INSERT, UPDATE ON ${tabla} TO %I', r.rolname); END IF;
      END LOOP;
    END $$;
  `);
  const { rows } = await knex.raw(
    `SELECT rolname FROM pg_roles
      WHERE rolcanlogin
        AND has_table_privilege(rolname, 'commercial.inventory_count_items', 'SELECT')
        AND NOT has_table_privilege(rolname, '${tabla}', 'SELECT')`);
  if (rows.length) throw new Error(`[ICR.Z.K] estos roles leen el folio y NO ${tabla}: ${rows.map((r) => r.rolname).join(', ')}`);
}

async function rls(knex, tabla) {
  await knex.raw(`ALTER TABLE ${tabla} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${tabla} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${tabla}`);
  await knex.raw(`
    CREATE POLICY tenant_isolation ON ${tabla}
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. Clase de merma en el catálogo de causas ─────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('inventory_variance_causes')))
    throw new Error('[ICR.Z.K] falta commercial.inventory_variance_causes: aplicar antes 20261202000700 (agente D).');
  if (!(await knex.schema.withSchema('commercial').hasColumn('inventory_variance_causes', 'clase_de_merma'))) {
    await knex.raw(`ALTER TABLE ${CAUSAS_T} ADD COLUMN clase_de_merma text`);
  }
  await knex.raw(`ALTER TABLE ${CAUSAS_T} DROP CONSTRAINT IF EXISTS inventory_variance_causes_clase_ck`);
  await knex.raw(`ALTER TABLE ${CAUSAS_T} ADD CONSTRAINT inventory_variance_causes_clase_ck
    CHECK (clase_de_merma IS NULL OR clase_de_merma IN ('conocida','desconocida','administrativa'))`);
  // Sólo donde no hay clase: una clase que alguien ya corrigió no se pisa al re-correr.
  for (const [code, clase] of CLASES) {
    await knex.raw(`UPDATE ${CAUSAS_T} SET clase_de_merma = ?, updated_at = now() WHERE tenant_id = ? AND code = ? AND clase_de_merma IS NULL`, [clase, TENANT, code]);
  }

  // ── 2. Versiones del informe ────────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${INFORMES_T} (
      id          uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
      tenant_id   uuid        NOT NULL,
      count_id    uuid        NOT NULL REFERENCES commercial.inventory_counts(id),
      version     integer     NOT NULL,
      estado      text        NOT NULL DEFAULT 'borrador',
      cambios     text,
      contenido   jsonb,
      huella      text,
      firmado_en  timestamptz,
      created_at  timestamptz NOT NULL DEFAULT now(),
      created_by  uuid,
      updated_at  timestamptz NOT NULL DEFAULT now(),
      updated_by  uuid,
      CONSTRAINT inventory_count_reports_version_uk UNIQUE (tenant_id, count_id, version),
      CONSTRAINT inventory_count_reports_version_ck CHECK (version >= 1),
      CONSTRAINT inventory_count_reports_estado_ck CHECK (estado IN ('borrador','firmado')),
      CONSTRAINT inventory_count_reports_cambios_ck CHECK (version = 1 OR length(btrim(coalesce(cambios, ''))) > 0),
      CONSTRAINT inventory_count_reports_firmado_ck CHECK (estado = 'borrador' OR (contenido IS NOT NULL AND huella IS NOT NULL AND firmado_en IS NOT NULL))
    )`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS inventory_count_reports_count_ix ON ${INFORMES_T} (count_id, version DESC)`);
  await rls(knex, INFORMES_T);

  // ⛔ Una versión firmada no cambia: ni su contenido, ni su huella, ni su «qué cambió», ni vuelve a borrador.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.icr_informe_firmado_no_se_edita() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        IF OLD.estado = 'firmado' THEN RAISE EXCEPTION 'INFORME_FIRMADO: la versión % del informe está firmada y no se borra', OLD.version USING ERRCODE = 'P0001'; END IF;
        RETURN OLD;
      END IF;
      IF OLD.estado = 'firmado' AND (NEW.estado IS DISTINCT FROM OLD.estado OR NEW.contenido IS DISTINCT FROM OLD.contenido
          OR NEW.huella IS DISTINCT FROM OLD.huella OR NEW.cambios IS DISTINCT FROM OLD.cambios OR NEW.version IS DISTINCT FROM OLD.version) THEN
        RAISE EXCEPTION 'INFORME_FIRMADO: la versión % del informe está firmada; se abre una versión nueva', OLD.version USING ERRCODE = 'P0001';
      END IF;
      RETURN NEW;
    END $$`);
  await knex.raw(`DROP TRIGGER IF EXISTS icr_informe_firmado_no_se_edita ON ${INFORMES_T}`);
  await knex.raw(`CREATE TRIGGER icr_informe_firmado_no_se_edita BEFORE UPDATE OR DELETE ON ${INFORMES_T}
    FOR EACH ROW EXECUTE FUNCTION commercial.icr_informe_firmado_no_se_edita()`);

  // ── 3. Firmas ───────────────────────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${FIRMAS_T} (
      id          uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
      tenant_id   uuid        NOT NULL,
      report_id   uuid        NOT NULL REFERENCES ${INFORMES_T}(id),
      papel       text        NOT NULL,
      user_id     uuid        NOT NULL,
      huella      text        NOT NULL,
      nota        text,
      signed_at   timestamptz NOT NULL DEFAULT now(),
      created_at  timestamptz NOT NULL DEFAULT now(),
      created_by  uuid,
      updated_at  timestamptz NOT NULL DEFAULT now(),
      updated_by  uuid,
      CONSTRAINT inventory_count_report_signatures_papel_ck CHECK (papel IN ('capitan','encargado','prevencion','contraloria','direccion_general')),
      CONSTRAINT inventory_count_report_signatures_papel_uk UNIQUE (report_id, papel),
      CONSTRAINT inventory_count_report_signatures_persona_uk UNIQUE (report_id, user_id)
    )`);
  await rls(knex, FIRMAS_T);

  // ── 4. Hallazgos y plan de acción ───────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${HALLAZGOS_T} (
      id               uuid          NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
      tenant_id        uuid          NOT NULL,
      count_id         uuid          NOT NULL REFERENCES commercial.inventory_counts(id),
      numero           integer       NOT NULL,
      hallazgo         text          NOT NULL,
      evidencia        text,
      impacto_sin_iva  numeric(14,2),
      causa_raiz       text,
      accion           text,
      dueno            text,
      dueno_user_id    uuid,
      fecha_compromiso date,
      estado           text          NOT NULL DEFAULT 'abierto',
      item_id          uuid,
      investigation_id uuid,
      version_desde    integer       NOT NULL DEFAULT 1,
      created_at       timestamptz   NOT NULL DEFAULT now(),
      created_by       uuid,
      updated_at       timestamptz   NOT NULL DEFAULT now(),
      updated_by       uuid,
      CONSTRAINT inventory_count_findings_numero_uk UNIQUE (tenant_id, count_id, numero),
      CONSTRAINT inventory_count_findings_estado_ck CHECK (estado IN ('abierto','en_proceso','cerrado')),
      CONSTRAINT inventory_count_findings_hallazgo_ck CHECK (length(btrim(hallazgo)) > 0),
      CONSTRAINT inventory_count_findings_cierre_ck CHECK (estado <> 'cerrado' OR (accion IS NOT NULL AND (dueno IS NOT NULL OR dueno_user_id IS NOT NULL)))
    )`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS inventory_count_findings_count_ix ON ${HALLAZGOS_T} (count_id)`);
  await rls(knex, HALLAZGOS_T);

  // ⛔ Mientras la ÚLTIMA versión del informe esté firmada, los hallazgos no se tocan.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.icr_hallazgo_con_informe_firmado() RETURNS trigger
    LANGUAGE plpgsql AS $$
    DECLARE v_estado text; v_version integer; v_count uuid;
    BEGIN
      v_count := CASE WHEN TG_OP = 'DELETE' THEN OLD.count_id ELSE NEW.count_id END;
      SELECT r.estado, r.version INTO v_estado, v_version
        FROM ${INFORMES_T} r WHERE r.count_id = v_count ORDER BY r.version DESC LIMIT 1;
      IF v_estado = 'firmado' THEN
        RAISE EXCEPTION 'INFORME_FIRMADO: la versión % del informe está firmada; abra la versión siguiente para cambiar hallazgos', v_version USING ERRCODE = 'P0001';
      END IF;
      RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END $$`);
  await knex.raw(`DROP TRIGGER IF EXISTS icr_hallazgo_con_informe_firmado ON ${HALLAZGOS_T}`);
  await knex.raw(`CREATE TRIGGER icr_hallazgo_con_informe_firmado BEFORE INSERT OR UPDATE OR DELETE ON ${HALLAZGOS_T}
    FOR EACH ROW EXECUTE FUNCTION commercial.icr_hallazgo_con_informe_firmado()`);

  for (const t of [INFORMES_T, FIRMAS_T, HALLAZGOS_T]) await proteger(knex, t);

  await knex.raw(`COMMENT ON COLUMN ${CAUSAS_T}.clase_de_merma IS '[ICR.Z.K] conocida | desconocida | administrativa. NULL = sin clase (se declara en el informe, no se adivina).'`);
  await knex.raw(`COMMENT ON TABLE ${INFORMES_T} IS '[ICR.Z.K] Versiones del informe final del inventario total. La primera firma congela contenido y huella; firmada no se edita (trigger).'`);
  await knex.raw(`COMMENT ON TABLE ${FIRMAS_T} IS '[ICR.Z.K] Firmas del informe: una por papel y una persona no firma dos papeles.'`);
  await knex.raw(`COMMENT ON TABLE ${HALLAZGOS_T} IS '[ICR.Z.K] Hallazgos y plan de acción del inventario (sección 5 del informe). No se editan mientras la última versión esté firmada.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP TABLE IF EXISTS ${HALLAZGOS_T}`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.icr_hallazgo_con_informe_firmado()`);
  await knex.raw(`DROP TABLE IF EXISTS ${FIRMAS_T}`);
  await knex.raw(`DROP TABLE IF EXISTS ${INFORMES_T}`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.icr_informe_firmado_no_se_edita()`);
  await knex.raw(`ALTER TABLE ${CAUSAS_T} DROP CONSTRAINT IF EXISTS inventory_variance_causes_clase_ck`);
  if (await knex.schema.withSchema('commercial').hasColumn('inventory_variance_causes', 'clase_de_merma'))
    await knex.raw(`ALTER TABLE ${CAUSAS_T} DROP COLUMN clase_de_merma`);
};
