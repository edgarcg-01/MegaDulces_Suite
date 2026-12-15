'use strict';
/**
 * `[PQ.3.33]` — **Varios ejecutivos por proveedor, cada uno con las sucursales que atiende** (anexo C §10.28; DC69,
 * DC70; validadas por Edgar el 2026-12-14).
 *
 * Francisco (2026-12-13): un proveedor tiene dos ejecutivos, uno para La Piedad y Zamora y otro para Morelia. La ficha
 * de `[PQ.3.32]` guarda uno por papel (DC66) y el segundo reemplazaba al primero.
 *
 * ⭐ ES LA PRIMERA DE DOS (agregar, y después quitar). Desde el 2026-12-08 una migración empujada se aplica sola y no se
 * elige el momento; el aviso de pago que ya corre en prod nombra la llave (proveedor, papel) en su `ON CONFLICT`. Si
 * esta migración la quitara, «Avisar» un pago fallaría hasta que llegue el código nuevo (lo que pasó en la ventana de
 * PQ.3.32). Por eso aquí sólo se AGREGA:
 *   · `ux_supplier_collection_contacts_papel_unico`: uno por papel SALVO el ejecutivo (DC69). Es la llave que el código
 *     nuevo nombra (`ON CONFLICT (tenant_id, proveedor_code, role) WHERE role <> 'ejecutivo'`); con la llave vieja
 *     todavía puesta, la vieja también la cumple, así que el código nuevo corre igual antes y después de la segunda.
 *   · `finance.supplier_contact_branches`: qué sucursales de Kepler atiende cada ejecutivo. **Una sucursal, un
 *     ejecutivo** por proveedor (DC70) es un índice único sobre lo vigente. Quitarle una sucursal no borra: la suelta
 *     (`released_at`/`released_by`), con quién y cuándo. La llave al contacto es compuesta (id, tenant, proveedor):
 *     una sucursal no puede colgar del contacto de otro proveedor.
 * La segunda migración quita `ux_supplier_collection_contacts_papel` cuando este código ya corre en prod (otro PR).
 *
 * ── Lo medido antes (prod, sólo lectura, 7688376744939610156) ─────────────────────────────────────────────────
 *  · 2026-12-13: 23 contactos (17 de cobranza, 3 ejecutivos, 2 gerentes, 1 de Mercadotecnia); ningún proveedor con
 *    dos ejecutivos (la llave no lo deja). Kepler no distingue al ejecutivo por sucursal (0 de 441).
 *  · 2026-12-14: la zona de compra (`commercial.warehouses.purchase_zone`) cubre las 9 sucursales en cuatro plazas.
 *
 * Tabla nueva: `tenant_id` + auditoría + RLS FORZADA; `app_runtime` lee, inserta y actualiza, no borra. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const C = 'finance.supplier_collection_contacts';
const B = 'finance.supplier_contact_branches';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const hay = (await knex.raw(`SELECT to_regclass('${C}') IS NOT NULL AS c,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'finance' AND table_name = 'supplier_collection_contacts' AND column_name = 'role') AS r`)).rows[0];
  if (!hay.c || !hay.r) throw new Error('[PQ.3.33] Falta el directorio con papel (finance.supplier_collection_contacts.role): aplica antes 20261205092958 (PQ.3.32).');

  // ── La llave nueva: uno por papel, salvo el ejecutivo (DC69) ────────────────────────────────────────────────
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_supplier_collection_contacts_papel_unico ON ${C} (tenant_id, proveedor_code, role) WHERE role <> 'ejecutivo'`);
  // Lo que la llave compuesta de las sucursales necesita del contacto.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_supplier_collection_contacts_id_proveedor ON ${C} (id, tenant_id, proveedor_code)`);

  // ── Las sucursales de cada ejecutivo (DC70) ─────────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${B} (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL,
      contact_id uuid NOT NULL,
      proveedor_code text NOT NULL,
      branch_code text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      created_by text NOT NULL,
      released_at timestamptz,
      released_by text,
      CONSTRAINT supplier_contact_branches_contacto_fk FOREIGN KEY (contact_id, tenant_id, proveedor_code)
        REFERENCES ${C} (id, tenant_id, proveedor_code),
      -- La sucursal de Kepler: dos dígitos ('00' CEDIS … '08').
      CONSTRAINT supplier_contact_branches_sucursal_chk CHECK (COALESCE(branch_code ~ '^[0-9]{2}$', false)),
      -- Soltar dice quién y cuándo, las dos o ninguna.
      CONSTRAINT supplier_contact_branches_suelta_chk CHECK ((released_at IS NULL) = (released_by IS NULL))
    )`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_supplier_contact_branches_vigente ON ${B} (tenant_id, proveedor_code, branch_code) WHERE released_at IS NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_supplier_contact_branches_contacto ON ${B} (tenant_id, contact_id) WHERE released_at IS NULL`);
  await knex.raw(`COMMENT ON TABLE ${B} IS '[PQ.3.33] Que sucursales de Kepler atiende cada ejecutivo del proveedor (DC70): una sucursal, un ejecutivo por proveedor entre lo vigente. Quitar una sucursal la suelta (released_at/by), no la borra.'`);
  await knex.raw(`ALTER TABLE ${B} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${B} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS supplier_contact_branches_tenant ON ${B}`);
  await knex.raw(`CREATE POLICY supplier_contact_branches_tenant ON ${B} USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${B} TO app_runtime`);
  // Los privilegios por omisión del esquema pueden dar DELETE: aquí no se borra, se suelta.
  await knex.raw(`REVOKE DELETE, TRUNCATE ON ${B} FROM app_runtime`);
  await knex.raw(`COMMENT ON TABLE ${C} IS '[PQ.3.33] EL directorio de contactos del proveedor, por acreedor de Kepler: cobranza, Mercadotecnia y gerente, uno por papel (DC66); el ejecutivo, varios, cada uno con sus sucursales en supplier_contact_branches (DC69, DC70). Nacio como la cobranza del aviso de pago (PGP.193).'`);

  const n = (await knex.raw(`SELECT role, count(*)::int n FROM ${C} GROUP BY 1 ORDER BY 1`)).rows;
  const llaves = (await knex.raw(`SELECT indexname FROM pg_indexes WHERE schemaname = 'finance' AND tablename = 'supplier_collection_contacts' AND indexname LIKE 'ux_%' ORDER BY 1`)).rows;
  // eslint-disable-next-line no-console
  console.log(`[PQ.3.33] directorio: ${n.map((x) => `${x.role} ${x.n}`).join(' · ') || 'vacío'} · llaves: ${llaves.map((x) => x.indexname).join(', ')}`);
};

/**
 * Deshace lo que hizo el `up` sin borrar decisiones humanas (regla 5): con sucursales capturadas, la tabla se conserva y
 * se dice. La llave nueva sólo se quita si la vieja sigue puesta (sin ninguna, cobranza podría duplicarse).
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if ((await knex.raw(`SELECT to_regclass('${B}') IS NOT NULL AS ok`)).rows[0].ok) {
    await knex.raw(`SET LOCAL row_security = off`);
    const n = Number((await knex.raw(`SELECT count(*)::int n FROM ${B}`)).rows[0].n);
    if (n > 0) {
      // eslint-disable-next-line no-console
      console.log(`[PQ.3.33] ${B} tiene ${n} sucursal(es) asignadas por personas: se conserva (regla 5).`);
      return;
    }
    await knex.raw(`DROP TABLE ${B}`);
  }
  await knex.raw(`DROP INDEX IF EXISTS finance.ux_supplier_collection_contacts_id_proveedor`);
  const vieja = (await knex.raw(`SELECT to_regclass('finance.ux_supplier_collection_contacts_papel') IS NOT NULL AS ok`)).rows[0].ok;
  if (vieja) {
    await knex.raw(`DROP INDEX IF EXISTS finance.ux_supplier_collection_contacts_papel_unico`);
  } else {
    // eslint-disable-next-line no-console
    console.log('[PQ.3.33] La llave vieja (uno por papel) ya no está: la nueva se conserva para que cobranza no se duplique.');
  }
};
