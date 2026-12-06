'use strict';
/**
 * `[PQ.3.32]` — **Los contactos del proveedor en su ficha, por papel** (anexo C §10.27; DC65–DC68).
 *
 * Francisco (2026-12-05): la ficha del proveedor lleva su contacto con correo y WhatsApp: el ejecutivo, cobranza,
 * Mercadotecnia y el gerente; uno por papel (DC66).
 *
 * UN SOLO directorio, el que ya existía (ADR-056; regla 2: no se abre una cuarta tabla de contactos ni se copia
 * ninguna): `finance.supplier_collection_contacts` (`[PGP.193]`, la cobranza del aviso de pago) gana el PAPEL.
 *   · `role`: `ejecutivo` · `cobranza` · `mercadotecnia` · `gerente`. Lo que ya había es la cobranza (el valor por
 *     omisión, que es también el del único camino que inserta hoy sin decir papel: el aviso de pago — regla 14).
 *   · La llave única pasa de (proveedor) a (proveedor, papel).
 *   · Las reglas que el dominio ya cumplía se vuelven CHECK: el WhatsApp normalizado (52 + 10, `normalizarWhatsApp`),
 *     el correo con la misma forma que el resto de la base (PQ.3.12) y el nombre de hasta 120.
 *   · El ejecutivo de `[PQ.3.13]` (`commercial.supplier_executives`) se MUDA como papel `ejecutivo`. Esa tabla NO se
 *     borra (regla 5): queda sin lector ni escritor, con su COMMENT de retirada (deuda con nombre: quitarla cuando
 *     Edgar lo autorice).
 * Y en Citas (`[PQ.3.32.2]`): `supplier_meeting_participants.contact_role`, el papel de la persona del proveedor en la
 * ficha (nulo = sin papel). Nula y sin valor por omisión: ningún camino que inserta se rompe (regla 14).
 *
 * ── Lo medido antes (prod, sólo lectura, 7688376744939610156, 2026-12-05) ───────────────────────────────────
 *  · Cobranza: 14 filas (14 proveedores), todas cumplen los tres CHECK nuevos (correo, WhatsApp y nombre: 0 fallan).
 *  · Ejecutivo: 1 fila, de un proveedor SIN cobranza (no choca con nada).
 *  · Kepler (`kdxd.c11`, rótulo «Correo»): 7 de 439 proveedores de compra. Lo de Kepler se LEE en vivo, no se copia.
 *  · Participantes del proveedor en Citas: 11, ninguno con papel (la columna es nueva).
 *
 * ⚠️ MIENTRAS SE DESPLIEGA: con esta migración aplicada y el código viejo corriendo, «Avisar» de un pago con un
 *    contacto escrito FALLA (el código viejo pide `ON CONFLICT (tenant_id, proveedor_code)` y esa llave ya no existe)
 *    y se reintenta en cuanto despliega. Aplicarla JUSTO antes de soltar.
 *
 * RLS FORZADA en las dos tablas que se leen: `row_security = off` hace que un rol que no la salta TRUENE en vez de
 * mudar cero filas sin decir nada (GOTCHAS §87.1). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'finance.supplier_collection_contacts';
const PAPELES = `('ejecutivo', 'cobranza', 'mercadotecnia', 'gerente')`;
// La misma forma de correo que `supplier_meeting_participants_email_chk` (PQ.3.12) y `normalizarCorreo`.
const CORREO = `'^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$'`;

async function check(knex, tabla, nombre, expr) {
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${nombre}' AND conrelid = '${tabla}'::regclass) THEN
        -- ⚠️ Un CHECK que da NULL deja pasar la fila (la trampa de PQ.3.2): COALESCE(…, false) lo vuelve rechazo.
        ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (COALESCE(${expr}, false));
      END IF;
    END $$`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SET LOCAL row_security = off`);
  const hay = (await knex.raw(`SELECT to_regclass('${T}') IS NOT NULL AS c,
                                      to_regclass('commercial.supplier_meeting_participants') IS NOT NULL AS p,
                                      to_regclass('commercial.supplier_executives') IS NOT NULL AS e`)).rows[0];
  if (!hay.c || !hay.p) throw new Error('[PQ.3.32] Faltan finance.supplier_collection_contacts (PGP.193) o los participantes de Citas (PQ.3.8): aplica antes sus migraciones.');

  // ── El papel ────────────────────────────────────────────────────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE ${T} ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'cobranza'`);
  await check(knex, T, 'supplier_collection_contacts_role_chk', `role IN ${PAPELES}`);
  await check(knex, T, 'supplier_collection_contacts_whatsapp_chk', `whatsapp IS NULL OR whatsapp ~ '^52[0-9]{10}$'`);
  await check(knex, T, 'supplier_collection_contacts_email_chk', `email IS NULL OR (char_length(email) <= 200 AND email ~* ${CORREO})`);
  await check(knex, T, 'supplier_collection_contacts_name_chk', `contact_name IS NULL OR (btrim(contact_name) <> '' AND char_length(contact_name) <= 120)`);
  // DC66: uno por papel. La llave vieja (uno por proveedor) se va: con ella no cabe más de un papel.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_supplier_collection_contacts_papel ON ${T} (tenant_id, proveedor_code, role)`);
  await knex.raw(`DROP INDEX IF EXISTS finance.ux_supplier_collection_contacts_proveedor`);
  await knex.raw(`COMMENT ON COLUMN ${T}.role IS '[PQ.3.32] El papel del contacto en la ficha del proveedor (DC65): ejecutivo, cobranza, mercadotecnia o gerente. Uno por papel (DC66).'`);
  await knex.raw(`COMMENT ON TABLE ${T} IS '[PQ.3.32] EL directorio de contactos del proveedor, uno por papel (ejecutivo, cobranza, mercadotecnia, gerente), por acreedor de Kepler. Nacio como la cobranza del aviso de pago (PGP.193); lo leen y escriben la ficha de Revision, Visitas, Citas y el aviso de pago.'`);

  // ── El ejecutivo de PQ.3.13 se muda ─────────────────────────────────────────────────────────────────────────
  let mudados = 0;
  if (hay.e) {
    const r = await knex.raw(`
      INSERT INTO ${T} (tenant_id, proveedor_code, role, contact_name, whatsapp, created_by, created_at, updated_by, updated_at)
      SELECT x.tenant_id, x.supplier_code, 'ejecutivo', x.name, x.whatsapp, x.created_by, x.created_at, x.updated_by, x.updated_at
        FROM commercial.supplier_executives x
      ON CONFLICT (tenant_id, proveedor_code, role) DO NOTHING`);
    mudados = r.rowCount ?? 0;
    await knex.raw(`COMMENT ON TABLE commercial.supplier_executives IS '[PQ.3.13] RETIRADA por PQ.3.32 (2026-12-05): su fila paso a finance.supplier_collection_contacts con papel ejecutivo; nada la lee ni la escribe. No se borra sin autorizacion (regla 5).'`);
  }

  // ── Citas: el papel de la persona del proveedor (PQ.3.32.2) ────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE commercial.supplier_meeting_participants ADD COLUMN IF NOT EXISTS contact_role text`);
  await check(knex, 'commercial.supplier_meeting_participants', 'supplier_meeting_participants_contact_role_chk',
    `contact_role IS NULL OR (side = 'supplier' AND contact_role IN ${PAPELES})`);
  await knex.raw(`COMMENT ON COLUMN commercial.supplier_meeting_participants.contact_role IS '[PQ.3.32.2] El papel de la persona del proveedor en su ficha (DC68): lo escrito en la reunion con papel se recuerda en el directorio. Nulo = sin papel.'`);

  const n = (await knex.raw(`SELECT role, count(*)::int n FROM ${T} GROUP BY 1 ORDER BY 1`)).rows;
  console.log(`[PQ.3.32] directorio: ${n.map((x) => `${x.role} ${x.n}`).join(' · ') || 'vacío'} · ejecutivo(s) mudado(s) ahora: ${mudados}`);
};

/**
 * Deshace lo que hizo el `up` sin borrar decisiones humanas (regla 5): si el directorio ya tiene papeles que no son
 * cobranza (el ejecutivo mudado o lo capturado después), la llave vieja no cabe y el papel se conserva; se dice.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SET LOCAL row_security = off`);
  if (await knex.schema.withSchema('commercial').hasColumn('supplier_meeting_participants', 'contact_role')) {
    const p = Number((await knex.raw(`SELECT count(*)::int n FROM commercial.supplier_meeting_participants WHERE contact_role IS NOT NULL`)).rows[0].n);
    if (p > 0) {
      console.log(`[PQ.3.32] ${p} persona(s) del proveedor en Citas tienen papel: contact_role se conserva (regla 5).`);
    } else {
      await knex.raw(`ALTER TABLE commercial.supplier_meeting_participants DROP CONSTRAINT IF EXISTS supplier_meeting_participants_contact_role_chk`);
      await knex.raw(`ALTER TABLE commercial.supplier_meeting_participants DROP COLUMN IF EXISTS contact_role`);
    }
  }
  if (!(await knex.schema.withSchema('finance').hasColumn('supplier_collection_contacts', 'role'))) return;
  const otros = Number((await knex.raw(`SELECT count(*)::int n FROM ${T} WHERE role <> 'cobranza'`)).rows[0].n);
  if (otros > 0) {
    console.log(`[PQ.3.32] El directorio tiene ${otros} contacto(s) que no son de cobranza: el papel y su llave se conservan (regla 5).`);
    return;
  }
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_supplier_collection_contacts_proveedor ON ${T} (tenant_id, proveedor_code)`);
  await knex.raw(`DROP INDEX IF EXISTS finance.ux_supplier_collection_contacts_papel`);
  for (const c of ['role', 'whatsapp', 'email', 'name']) await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS supplier_collection_contacts_${c}_chk`);
  await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS role`);
  await knex.raw(`COMMENT ON TABLE ${T} IS '[PGP.193] A quién de cobranza del proveedor se le manda el aviso de pago (correo y WhatsApp), por acreedor de Kepler. Se captura al avisar y se recuerda.'`);
};
