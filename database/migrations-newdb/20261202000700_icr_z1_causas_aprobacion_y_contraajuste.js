'use strict';
/**
 * `[ICR.Z1.8]` `[ICR.Z1.10]` — **Las piezas de la conciliación y del ajuste del inventario TOTAL**
 * (plan `FASE_ICR_PLAN_CUADRE_A_CERO.md`, etapas 6 y 7):
 *
 *  1. `commercial.inventory_variance_causes` — **UN catálogo cerrado de causas** de diferencia.
 *     Hoy hay DOS: `VARIANCE_REASONS` del conteo (10 códigos, opcional) y `ROOT_CAUSES` de los
 *     expedientes de Prevención (EC…PNI). Medido en el código el 2026-12-02: los dos se validan por
 *     separado y ninguno tiene las causas del plan (corte, producto parecido, mal ubicado, unidad o
 *     costo, no encontrado tras recuento). El catálogo nuevo trae las del conteo (mismos códigos:
 *     la pantalla ya los manda) más las del plan, y cada una dice a qué causa raíz de Prevención
 *     corresponde (`root_cause_code`), que es como los dos catálogos quedan siendo UNO.
 *     ⚠️ La lista se repite en `causas-de-diferencia.ts` (el servicio la valida aunque la tabla no
 *     exista todavía); `inventory-count.cuadre-a-cero.it.spec.ts` compara las dos y se pone roja
 *     si divergen.
 *
 *  2. `commercial.inventory_count_approvals` — la **segunda firma** del ajuste de un folio total
 *     cuando su valor pasa del umbral. Guarda la FIRMA del ajuste aprobado (renglón, cantidad
 *     final, causa): si algo cambia después de aprobar, la aprobación ya no corresponde y
 *     `reconcile` la rechaza. Lo que se aprobó no se edita.
 *
 *  3. `commercial.inventory_count_counter_adjustments` — el **contraajuste**: un folio
 *     reconciliado no se edita; se corrige con un renglón nuevo ligado al original, que propone
 *     una persona y aprueba OTRA (CHECK en la tabla, no sólo en el servicio).
 *
 *  4. La pregunta a Dirección: **¿a partir de qué monto se pide la segunda firma?**, como fila de
 *     `platform.business_definitions` (Fase DP: la regla que falta se PREGUNTA en el sistema).
 *     Nadie la ha contestado: mientras siga `sin_definir`, el servicio exige la segunda firma a
 *     TODO ajuste con valor distinto de cero (el lado seguro). Sin propuesta inventada.
 *
 * ── Lo medido antes (sólo lectura, código) ──────────────────────────────────────────────────
 *  · `reconcile` no pide causa salvo con umbral de recuento > 0 (`varianza_sin_motivo`).
 *  · `RECONCILIAR` es UNA sola llave: ninguna aprobación por monto (anexo de brecha, etapa 7).
 *  · 0 folios reconciliados en prod (A6): ninguna fila histórica que migrar.
 *
 * Idempotente. Sin borrar nada. No se aplica en prod desde una laptop (regla 17).
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const CAUSAS_T = 'commercial.inventory_variance_causes';
const APROB_T = 'commercial.inventory_count_approvals';
const CONTRA_T = 'commercial.inventory_count_counter_adjustments';
const DEFINICION = 'inventario.icr.umbral_aprobacion_ajuste';

/**
 * El catálogo, en el ORDEN DE INVESTIGACIÓN del plan (etapa 6: de lo barato a lo caro).
 * [code, label, orden, causa raíz de Prevención, acción, ¿vale en un inventario total?, ¿la pone el sistema?]
 * ⛔ Espejo EXACTO de `CAUSAS_DE_DIFERENCIA` en `libs/commercial/.../cuadre-a-cero.ts`.
 *
 * ⭐ La ACCIÓN (decisión del PM, 2-dic) dice qué hace la causa con el ajuste: `ajusta`,
 * `ajusta_e_investiga` (abre expediente de Prevención), `ajusta_y_corrige_factor`,
 * `capturar_documento` (se resuelve capturando el documento en Kepler: ajustar lo contaría dos
 * veces) y `no_ajusta_recuento` (error de conteo resuelto por recuento).
 */
const CAUSAS = [
  ['error_conteo', 'Error de conteo resuelto por recuento (sin ajuste por esta causa)', 1, 'EC', 'no_ajusta_recuento', true, false],
  ['dentro_tolerancia', 'Dentro de la tolerancia (ajusta sin investigación)', 1, 'EC', 'ajusta', true, false],
  ['corte', 'Documento del lado equivocado de la hora de corte', 2, 'EA', 'ajusta', true, false],
  ['producto_parecido', 'Producto parecido: se reclasifica dentro de la familia', 3, 'EA', 'ajusta', true, false],
  ['mal_ubicado', 'Mal ubicado: estaba en otra ubicación o tienda (traspaso, no merma)', 4, 'UB', 'ajusta', true, false],
  ['unidad_costo', 'Error de unidad o costo (caja contra pieza): ajusta y corrige el factor en el catálogo', 5, 'EA', 'ajusta_y_corrige_factor', true, false],
  ['error_sistema', 'Error de captura o de sistema (dígitos, renglón doble, venta no registrada)', 6, 'EA', 'ajusta', true, false],
  ['recepcion', 'Recepción sin capturar: se resuelve con el documento en Kepler (no ajusta)', 6, 'ER', 'capturar_documento', true, false],
  ['devolucion', 'Devolución de cliente no registrada', 6, 'DC', 'ajusta', true, false],
  ['devolucion_proveedor', 'Devolución a proveedor no registrada', 6, 'DP', 'ajusta', true, false],
  ['transferencia', 'Traspaso sin capturar: se resuelve con el documento en Kepler (no ajusta)', 6, 'TR', 'capturar_documento', true, false],
  ['caducado', 'Merma conocida: caducado o vencido', 7, 'MR', 'ajusta', true, false],
  ['dañado', 'Merma conocida: dañado', 7, 'MR', 'ajusta', true, false],
  ['robo', 'Robo o hurto', 7, 'MR', 'ajusta_e_investiga', true, false],
  ['encontrado', 'Encontrado o sobrante', 7, 'EC', 'ajusta', true, false],
  ['negativo_kepler', 'Negativo de Kepler: la existencia queda en lo contado (entrada)', 8, 'EA', 'ajusta', true, true],
  ['no_encontrado_recuento', 'No encontrado tras recuento: pasa a cero', 8, 'PNI', 'ajusta', true, true],
  ['merma', 'Merma desconocida, declarada con nombre y monto: ajusta y abre investigación', 8, 'PNI', 'ajusta_e_investiga', true, false],
  ['otro', 'Otro (detallar en notas) — no vale en un inventario total', 9, 'PNI', 'ajusta', false, false],
];

/** Da a la tabla nueva los mismos permisos que `inventory_count_items` (regla 20). */
async function proteger(knex, tabla, escritura) {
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
        IF r.escribir AND ${escritura ? 'true' : 'false'} THEN
          EXECUTE format('GRANT INSERT, UPDATE ON ${tabla} TO %I', r.rolname);
        END IF;
      END LOOP;
    END $$;
  `);
  const { rows } = await knex.raw(
    `SELECT rolname FROM pg_roles
      WHERE rolcanlogin
        AND has_table_privilege(rolname, 'commercial.inventory_count_items', 'SELECT')
        AND NOT has_table_privilege(rolname, '${tabla}', 'SELECT')`);
  if (rows.length) throw new Error(`[ICR.Z1] estos roles leen el folio y NO ${tabla}: ${rows.map((r) => r.rolname).join(', ')}`);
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

  // ── 1. El catálogo de causas ────────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${CAUSAS_T} (
      id                  uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
      tenant_id           uuid        NOT NULL,
      code                text        NOT NULL,
      label               text        NOT NULL,
      investigation_order smallint    NOT NULL,
      root_cause_code     text        NOT NULL,
      allowed_in_full     boolean     NOT NULL DEFAULT true,
      assigned_by_system  boolean     NOT NULL DEFAULT false,
      accion              text        NOT NULL DEFAULT 'ajusta',
      active              boolean     NOT NULL DEFAULT true,
      created_at          timestamptz NOT NULL DEFAULT now(),
      created_by          uuid,
      updated_at          timestamptz NOT NULL DEFAULT now(),
      updated_by          uuid,
      CONSTRAINT inventory_variance_causes_code_uk UNIQUE (tenant_id, code),
      CONSTRAINT inventory_variance_causes_root_ck CHECK (root_cause_code IN ('EC','ER','EA','DC','DP','TR','UB','MR','PNI')),
      CONSTRAINT inventory_variance_causes_label_ck CHECK (length(btrim(label)) > 0),
      CONSTRAINT inventory_variance_causes_accion_ck CHECK (accion IN
        ('ajusta','ajusta_e_investiga','ajusta_y_corrige_factor','capturar_documento','no_ajusta_recuento'))
    )`);
  await rls(knex, CAUSAS_T);

  // ── 1b. Lo que el cierre del total deja en cada renglón: el ajuste que SÍ se aplica ──────────
  // `variance` sigue siendo la diferencia (final − foto). `adjustment_qty` es lo que va a Kepler:
  // la diferencia, o 0 si la acción de su causa no ajusta. NULL = el renglón no se cerró con esta
  // regla (cíclicos, o un total todavía abierto). Nullable: ningún camino que inserta se rompe.
  for (const [col, tipo] of [['adjustment_qty', 'numeric(14,3)'], ['adjustment_action', 'text']]) {
    if (!(await knex.schema.withSchema('commercial').hasColumn('inventory_count_items', col)))
      await knex.raw(`ALTER TABLE commercial.inventory_count_items ADD COLUMN ${col} ${tipo}`);
  }
  await knex.raw(`COMMENT ON COLUMN commercial.inventory_count_items.adjustment_qty IS '[ICR.Z1.8] Inventario total: el ajuste que SÍ se aplica en Kepler (= variance, o 0 si la acción de la causa no ajusta: capturar_documento / no_ajusta_recuento). NULL = no cerrado con cuadre a cero. La exportación N-A-30/N-D-30 lee ESTA columna.'`);
  await knex.raw(`COMMENT ON COLUMN commercial.inventory_count_items.adjustment_action IS '[ICR.Z1.8] La acción de la causa con que se cerró el renglón (copia de inventory_variance_causes.action al reconciliar).'`);

  // ── 2. La segunda firma del ajuste ─────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${APROB_T} (
      id                    uuid          NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
      tenant_id             uuid          NOT NULL,
      count_id              uuid          NOT NULL REFERENCES commercial.inventory_counts (id) ON DELETE RESTRICT,
      approved_by           uuid          NOT NULL,
      approved_at           timestamptz   NOT NULL DEFAULT now(),
      adjustment_signature  text          NOT NULL,
      variance_value_abs    numeric(16,2),
      items_without_cost    integer       NOT NULL DEFAULT 0,
      threshold_value       numeric(16,2),
      threshold_state       text          NOT NULL,
      notes                 text,
      revoked_at            timestamptz,
      revoked_by            uuid,
      created_at            timestamptz   NOT NULL DEFAULT now(),
      created_by            uuid,
      updated_at            timestamptz   NOT NULL DEFAULT now(),
      updated_by            uuid,
      CONSTRAINT inventory_count_approvals_threshold_ck CHECK (threshold_state IN ('definida','sin_definir')),
      CONSTRAINT inventory_count_approvals_revoked_ck CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
    )`);
  // UNA aprobación viva por folio: aprobar otra vez exige revocar la anterior.
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS inventory_count_approvals_viva_uk
      ON ${APROB_T} (tenant_id, count_id) WHERE revoked_at IS NULL`);
  await rls(knex, APROB_T);

  // ── 3. El contraajuste ─────────────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${CONTRA_T} (
      id              uuid          NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
      tenant_id       uuid          NOT NULL,
      count_id        uuid          NOT NULL REFERENCES commercial.inventory_counts (id) ON DELETE RESTRICT,
      item_id         uuid          NOT NULL REFERENCES commercial.inventory_count_items (id) ON DELETE RESTRICT,
      product_id      uuid,
      quantity_delta  numeric(14,3) NOT NULL,
      reason_code     text          NOT NULL,
      notes           text          NOT NULL,
      status          text          NOT NULL DEFAULT 'pendiente',
      approved_by     uuid,
      approved_at     timestamptz,
      created_at      timestamptz   NOT NULL DEFAULT now(),
      created_by      uuid          NOT NULL,
      updated_at      timestamptz   NOT NULL DEFAULT now(),
      updated_by      uuid,
      CONSTRAINT inventory_count_counter_adj_delta_ck CHECK (quantity_delta <> 0),
      CONSTRAINT inventory_count_counter_adj_notes_ck CHECK (length(btrim(notes)) >= 10),
      CONSTRAINT inventory_count_counter_adj_status_ck CHECK (status IN ('pendiente','aprobado')),
      CONSTRAINT inventory_count_counter_adj_aprobado_ck CHECK (
        (status = 'aprobado') = (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
      -- ⛔ Quien propone el contraajuste no lo aprueba: escrito como física, no como un if.
      CONSTRAINT inventory_count_counter_adj_dos_personas_ck CHECK (approved_by IS NULL OR approved_by <> created_by)
    )`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_inventory_count_counter_adj_folio ON ${CONTRA_T} (tenant_id, count_id)`);
  await rls(knex, CONTRA_T);

  // ── El seed del catálogo y la pregunta, sólo si el tenant existe ────────────────────────────
  const { rows: [t] } = await knex.raw('SELECT id FROM identity.tenants WHERE id = ?', [TENANT]);
  if (t) {
    // El insert pasa por la política RLS (FORCE aplica también al dueño): se fija el tenant.
    await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    for (const [code, label, orden, raiz, accion, enTotal, sistema] of CAUSAS) {
      await knex.raw(
        `INSERT INTO ${CAUSAS_T} (tenant_id, code, label, investigation_order, root_cause_code, accion, allowed_in_full, assigned_by_system)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, code) DO UPDATE
           SET label = EXCLUDED.label, investigation_order = EXCLUDED.investigation_order,
               root_cause_code = EXCLUDED.root_cause_code, accion = EXCLUDED.accion,
               allowed_in_full = EXCLUDED.allowed_in_full,
               assigned_by_system = EXCLUDED.assigned_by_system, active = true, updated_at = now()`,
        [TENANT, code, label, orden, raiz, accion, enTotal, sistema],
      );
    }
    const { rows: [bd] } = await knex.raw(`SELECT to_regclass('platform.business_definitions') AS r`);
    if (bd.r) {
      await knex.raw(
        `INSERT INTO platform.business_definitions
           (tenant_id, key, area, consumer, question, decides, value_type, unit)
         VALUES (?, ?, 'direccion', 'commercial.inventory_counts', ?, ?, 'money', 'MXN a costo, sin IVA')
         ON CONFLICT (tenant_id, key) DO NOTHING`,
        [TENANT, DEFINICION,
          '¿A partir de qué monto (valor absoluto de la diferencia, a costo y sin IVA) el ajuste de un inventario total necesita una segunda firma?',
          'Si el ajuste de un folio total vale más que esto, no se reconcilia hasta que lo apruebe una segunda persona que no contó ni resolvió. Mientras no se conteste, TODO ajuste con valor distinto de cero pide la segunda firma.'],
      );
    }
  }

  await proteger(knex, CAUSAS_T, false);
  await proteger(knex, APROB_T, true);
  await proteger(knex, CONTRA_T, true);

  await knex.raw(`COMMENT ON TABLE ${CAUSAS_T} IS '[ICR.Z1.8] EL catálogo cerrado de causas de diferencia de inventario (uno solo: el del conteo y el de Prevención). investigation_order = el orden del plan (etapa 6, de lo barato a lo caro). root_cause_code = la causa raíz de los expedientes de Prevención. allowed_in_full=false no vale en un inventario total. assigned_by_system = la pone el sistema (no encontrado tras recuento).'`);
  await knex.raw(`COMMENT ON TABLE ${APROB_T} IS '[ICR.Z1.10] La segunda firma del ajuste de un inventario total cuando su valor pasa del umbral (definición ${DEFINICION}). adjustment_signature = huella de (renglón, cantidad final, causa) al aprobar: si cambia, la aprobación no corresponde. Una viva por folio.'`);
  await knex.raw(`COMMENT ON TABLE ${CONTRA_T} IS '[ICR.Z1.10] Contraajuste: un folio reconciliado no se edita; se corrige con un renglón ligado (quantity_delta sobre lo ajustado). Lo propone una persona y lo aprueba OTRA (CHECK).'`);

  const { rows: [n] } = await knex.raw(`SELECT count(*)::int AS causas FROM ${CAUSAS_T}`);
  console.log(`[ICR.Z1] OK — ${n.causas} causa(s) en el catálogo (sembradas sólo si el tenant existe), tablas de aprobación y contraajuste listas.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: las tres tablas y la pregunta (si nadie la contestó). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP TABLE IF EXISTS ${CONTRA_T}`);
  await knex.raw(`DROP TABLE IF EXISTS ${APROB_T}`);
  await knex.raw(`DROP TABLE IF EXISTS ${CAUSAS_T}`);
  await knex.raw(`ALTER TABLE commercial.inventory_count_items DROP COLUMN IF EXISTS adjustment_action`);
  await knex.raw(`ALTER TABLE commercial.inventory_count_items DROP COLUMN IF EXISTS adjustment_qty`);
  const { rows: [bd] } = await knex.raw(`SELECT to_regclass('platform.business_definitions') AS r`);
  if (bd.r) {
    await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    await knex.raw(
      `DELETE FROM platform.business_definitions d
        WHERE d.tenant_id = ? AND d.key = ?
          AND NOT EXISTS (SELECT 1 FROM platform.business_definition_answers a WHERE a.definition_id = d.id)`,
      [TENANT, DEFINICION],
    );
  }
};
