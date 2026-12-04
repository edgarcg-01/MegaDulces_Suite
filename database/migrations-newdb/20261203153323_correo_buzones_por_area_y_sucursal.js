'use strict';
/**
 * `[OBS.0.3]` — **De qué buzón sale un correo de la Suite: el del área o el de la sucursal de quien actúa.**
 *
 * Pedido de Edgar (2026-12-03): «que se puedan enviar desde el correo administrativo de cada usuario».
 * Al medir el directorio de Google apareció que **ese correo no es de cada usuario**: de las 50 cuentas del
 * dominio, **37 son buzones de función** (`contabilidad`, `pagos`, `logistica`, los de Mercadotecnia, los de
 * Recursos Humanos y **ocho de sucursal**) y sólo 13 llevan el nombre de una persona. O sea que el correo de
 * la empresa está organizado **por puesto y por plaza**, no por individuo, y modelarlo como «una columna
 * `email` por usuario» habría obligado a cargar 279 filas a mano para 50 direcciones repetidas.
 *
 * ── Lo medido antes (sólo lectura, prod + directorio, 2026-12-03) ───────────────────────────────────────
 *  · `identity.users`: **279 internos activos**; 191 con departamento y puesto, 125 con sucursal, **88 sin
 *    ninguno de los dos**. Con correo cargado: **2**.
 *  · `servicedesk.notification_log`: **203 avisos por correo en 7 días salieron `skipped` con motivo
 *    `sin_correo_registrado`** — el canal ya funciona (`[OBS.0.2]`, 2026-12-03) y aun así no llega a nadie.
 *  · Directorio: 50 cuentas activas. Las **8 sucursales casan 1 a 1 por nombre** contra
 *    `analytics.v_erp_branch_catalog` (Hidalgo 01, La Piedad Abastos 02, 8 Esquinas 03, Yurécuaro 04, Zamora
 *    Centro 05, Canindo 06, Morelia Madero 07, Morelia Abastos 08). La **00 (Cedis Oficinas, 3 personas) no
 *    tiene buzón propio**.
 *  · **Seis departamentos tienen un único buzón** y se cargan acá. **Cinco quedan FUERA a propósito porque
 *    son ambiguos** y un buzón mal puesto manda el correo de alguien a nombre de otro: `compras` (10
 *    personas, 3 buzones), `rh` (4 personas, 6 buzones), `mercadotecnia` (5 y 5, repartidos por zona),
 *    `finanzas` (9 personas, 5 buzones) y `direccion_zona` (5 personas, 1 buzón de 1 de las 3 zonas).
 *    Esos los asigna una persona; hasta entonces caen al remitente general, que es el comportamiento de hoy.
 *
 * ── Por qué una tabla y no una columna ──────────────────────────────────────────────────────────────────
 * El buzón cambia sin que cambie la persona (alguien se mueve de área, se abre una sucursal, se jubila un
 * alias). Una tabla de ~15 filas con su llave de alcance se corrige sin tocar 279 usuarios, y deja escrito
 * **quién decidió cada asignación** (`note`), que es justo lo que hoy no existe en ningún lado.
 *
 * Resolución, de lo más específico a lo más general: **`user` → `department` → `warehouse` → el general**.
 * Ese orden no es caprichoso: quien es de Contabilidad manda desde Contabilidad **aunque esté sentado en una
 * sucursal**, y quien es de `tienda` o `cajas` —que no tienen buzón de área— cae a la sucursal, que es lo
 * correcto. Si no hay nada, se usa el remitente general y **eso no es un error**: es el 55 % de la gente
 * (rutas, telemarketing, almacén y los 88 sin área), que no tiene buzón porque la empresa no se lo dio.
 *
 * ⛔ **El repo es PÚBLICO.** Acá se guarda sólo la parte izquierda del buzón; el dominio lo toma de lo que
 *    ya está configurado en prod (`MAIL_DOMAIN`, o el de `SMTP_FROM`/`SMTP_USER`). Publicar las 50
 *    direcciones completas de la empresa es regalarle la lista a cualquier cosechador de correos. Si no hay
 *    dominio configurado, la tabla se crea **vacía y lo dice**: nunca inventa una dirección.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS (regla 18). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';

/** De dónde sale el dominio, en orden. Nunca se escribe en el repo. */
function dominio() {
  const de = (v) => String(v || '').split('@')[1];
  return String(
    process.env.MAIL_DOMAIN || de(process.env.SMTP_FROM) || de(process.env.SMTP_USER) || ''
  ).trim().toLowerCase();
}

/**
 * El mapeo que SÍ es inequívoco. `buzon` es la parte izquierda; `nombre` es lo que ve quien recibe.
 * ⛔ No se agrega acá un área con más de un buzón: eso lo decide una persona, no una migración.
 */
const SUCURSALES = [
  { key: '01', buzon: 'padrehidalgo', nombre: 'Sucursal Hidalgo' },
  { key: '02', buzon: 'la.piedad.abastos', nombre: 'Sucursal La Piedad Abastos' },
  { key: '03', buzon: '8esquinas', nombre: 'Sucursal 8 Esquinas' },
  { key: '04', buzon: 'yurecuaro', nombre: 'Sucursal Yurécuaro' },
  { key: '05', buzon: 'zamora.centro', nombre: 'Sucursal Zamora Centro' },
  { key: '06', buzon: 'canindo', nombre: 'Sucursal Canindo' },
  { key: '07', buzon: 'morelia.madero', nombre: 'Sucursal Morelia Madero' },
  { key: '08', buzon: 'moreliaabastos', nombre: 'Sucursal Morelia Abastos' },
];

const DEPARTAMENTOS = [
  { key: 'contabilidad', buzon: 'contabilidad', nombre: 'Contabilidad' },
  { key: 'logistica', buzon: 'logistica', nombre: 'Logística' },
  { key: 'tesoreria', buzon: 'tesoreria', nombre: 'Tesorería' },
  { key: 'credito_cobranza', buzon: 'credito', nombre: 'Crédito y Cobranza' },
  { key: 'prevencion_auditoria', buzon: 'prevencion', nombre: 'Prevención y Auditoría' },
  { key: 'sistemas', buzon: 'sistemas', nombre: 'Sistemas' },
];

const NOTA = 'Carga inicial [OBS.0.3] (2026-12-03): las 8 sucursales casan 1 a 1 por nombre contra '
  + 'analytics.v_erp_branch_catalog, y estos 6 departamentos tienen un unico buzon en el directorio. '
  + 'Las areas con mas de un buzon (compras, rh, mercadotecnia, finanzas, direccion_zona) quedaron FUERA '
  + 'a proposito: las asigna una persona.';

exports.SUCURSALES = SUCURSALES;
exports.DEPARTAMENTOS = DEPARTAMENTOS;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('identity').hasTable('outbound_mailboxes'))) {
    await knex.schema.withSchema('identity').createTable('outbound_mailboxes', (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      /** Qué identifica al buzón: `user` (el id), `department` (`users.department_code`) o `warehouse` (`users.warehouse_code`). */
      t.text('scope').notNullable();
      t.text('scope_key').notNullable();
      /** La dirección completa. Se arma al cargar; el repo nunca la lleva escrita. */
      t.text('email').notNullable();
      /** Lo que ve quien recibe: «Contabilidad · Mega Dulces». Sin esto el correo llega firmado por un buzón y nadie sabe quién escribe. */
      t.text('display_name').notNullable();
      t.boolean('activo').notNullable().defaultTo(true);
      /** Por qué este buzón y quién lo decidió. Una asignación sin motivo es la que nadie se anima a cambiar después. */
      t.text('note');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'scope', 'scope_key']);
    });
  }

  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE identity.outbound_mailboxes DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE identity.outbound_mailboxes ADD CONSTRAINT ${nombre} CHECK (${expr})`);
  };
  await ck('outbound_mailboxes_scope_ck', `scope IN ('user','department','warehouse')`);
  // Forma de correo: no valida que exista, sí que no sea cualquier cosa. Un buzón mal escrito falla en el
  // envío, horas después y en el log de otro servicio.
  await ck('outbound_mailboxes_email_ck', `email ~ '^[^@[:space:]]+@[^@[:space:]]+\\.[a-z]{2,}$'`);
  await ck('outbound_mailboxes_nombre_ck', `btrim(display_name) <> ''`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS outbound_mailboxes_busca_idx
    ON identity.outbound_mailboxes (tenant_id, scope, scope_key) WHERE activo`);

  await knex.raw('ALTER TABLE identity.outbound_mailboxes ENABLE ROW LEVEL SECURITY');
  await knex.raw('ALTER TABLE identity.outbound_mailboxes FORCE ROW LEVEL SECURITY');
  await knex.raw('DROP POLICY IF EXISTS outbound_mailboxes_tenant ON identity.outbound_mailboxes');
  await knex.raw(`CREATE POLICY outbound_mailboxes_tenant ON identity.outbound_mailboxes
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw('REVOKE ALL ON identity.outbound_mailboxes FROM app_runtime');
  await knex.raw('GRANT SELECT, INSERT, UPDATE ON identity.outbound_mailboxes TO app_runtime');
  await knex.raw(`COMMENT ON TABLE identity.outbound_mailboxes IS
    '[OBS.0.3] De que buzon sale un correo de la Suite. Se resuelve de lo mas especifico a lo mas general: user -> department -> warehouse -> el remitente general. Quien no tiene fila cae al general, y eso no es un defecto: 55% de la gente no tiene buzon.'`);

  // ── La carga ────────────────────────────────────────────────────────────────────────────────────────
  const dom = dominio();
  if (!dom) {
    // ⛔ Sin dominio NO se inventa nada. Declarar que no se cargó es correcto; adivinar
    //    `@algo.com` dejaría 14 direcciones falsas que fallan recién al mandar el primer correo.
    console.log('[OBS.0.3] tabla creada VACIA: no hay MAIL_DOMAIN ni SMTP_FROM/SMTP_USER de donde sacar el dominio.');
    return;
  }

  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  const filas = [
    ...SUCURSALES.map((s) => ({ scope: 'warehouse', scope_key: s.key, buzon: s.buzon, nombre: s.nombre })),
    ...DEPARTAMENTOS.map((d) => ({ scope: 'department', scope_key: d.key, buzon: d.buzon, nombre: d.nombre })),
  ].map((f) => ({
    tenant_id: TENANT,
    scope: f.scope,
    scope_key: f.scope_key,
    email: `${f.buzon}@${dom}`,
    display_name: `${f.nombre} · Mega Dulces`,
    note: NOTA,
  }));

  // `ignore` y no `merge`: si alguien ya corrigió una fila a mano, esta migración NO la pisa.
  await knex('identity.outbound_mailboxes')
    .insert(filas)
    .onConflict(['tenant_id', 'scope', 'scope_key'])
    .ignore();

  const { rows } = await knex.raw(
    `SELECT scope, count(*)::int AS n FROM identity.outbound_mailboxes WHERE tenant_id = ? GROUP BY 1 ORDER BY 1`,
    [TENANT]
  );
  console.log('[OBS.0.3] buzones en la tabla: ' + rows.map((r) => `${r.scope}=${r.n}`).join(' · ')
    + ` (dominio tomado de la configuración, ${filas.length} propuestos)`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS identity.outbound_mailboxes');
};
