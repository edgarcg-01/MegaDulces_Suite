import type { Knex } from 'knex';
import {
  PAPELES_CONTACTO, validarGuardarContacto,
  type ContactoEnKepler, type ContactoProveedor, type ContactosDelProveedor, type DatosContacto, type GuardarContactoDto, type PapelContacto,
} from '@megadulces/contracts';
import { ContactosError, exigirCodigo, exigirPapel, fusionarContacto, type ContactoGuardado } from './supplier-contacts.domain';

/**
 * `[PQ.3.32]` Los contactos del proveedor en su ficha — el acceso a la base (C2). EL directorio es
 * `finance.supplier_collection_contacts` (ADR-056: nació como la cobranza del aviso de pago, `[PGP.193]`, y ganó el
 * papel): uno por papel y por clave de acreedor de Kepler (DC66). Cada función recibe la transacción con el tenant ya
 * puesto (`TenantKnexService.run`); la prueba `database/tests/test-newdb-pq3-32-contactos-api.js` carga ESTE archivo con
 * ts-node y escribe como `app_runtime`.
 *
 * Lo usan la ficha de Revisión (leer y corregir), Visitas (el ejecutivo, DC58) y Citas (la gente del proveedor, DC68).
 * El aviso de pago (`libs/finance`, que no puede importar de aquí) escribe la cobranza con su propio `ON CONFLICT` sobre
 * la MISMA llave (proveedor, papel).
 */

const T = 'finance.supplier_collection_contacts';
const ISO = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
// La misma forma de correo que los CHECK de la base (PQ.3.12, PQ.3.32).
const CORREO = `'^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$'`;

/** El nombre del proveedor en el catálogo (también con ficha borrada: 24 claves vivas en Kepler sólo tienen ésa). */
export async function nombreProveedor(trx: Knex.Transaction, tenant: string, code: string): Promise<string | null> {
  const f: { name: string | null } | undefined = await trx('catalog.suppliers').where({ tenant_id: tenant, code })
    .orderByRaw('(deleted_at IS NULL) DESC, updated_at DESC').first('name');
  if (!f) throw new ContactosError('no_encontrada', `La clave ${code} no está en el catálogo de proveedores.`);
  return f.name;
}

interface FilaContacto {
  role: PapelContacto;
  contact_name: string | null;
  email: string | null;
  whatsapp: string | null;
  actualizado_por: string | null;
  actualizado: string | null;
}

async function filas(trx: Knex.Transaction, tenant: string, code: string, papel?: PapelContacto, bloquear = false): Promise<FilaContacto[]> {
  const { rows } = await trx.raw(`
    SELECT c.role, c.contact_name, c.email, c.whatsapp,
           -- Quién: Visitas, Citas y la ficha guardan el id del usuario; el aviso de pago, su nombre.
           COALESCE(ub.nombre, c.updated_by, c.created_by) AS actualizado_por, ${ISO('c.updated_at')} AS actualizado
      FROM ${T} c LEFT JOIN identity.users ub ON ub.id::text = c.updated_by
     WHERE c.tenant_id = ? AND c.proveedor_code = ?${papel ? ' AND c.role = ?' : ''}${bloquear ? ' FOR UPDATE OF c' : ''}`,
  papel ? [tenant, code, papel] : [tenant, code]);
  return rows as FilaContacto[];
}

const aContacto = (papel: PapelContacto, f: FilaContacto | undefined): ContactoProveedor => ({
  papel,
  guardado: !!f,
  nombre: f?.contact_name ?? null,
  email: f?.email ?? null,
  whatsapp: f?.whatsapp ?? null,
  actualizado_por: f?.actualizado_por ?? null,
  actualizado: f?.actualizado ?? null,
});

/** Un papel de la ficha (sin fila: «sin contacto»). */
export async function leerPapel(trx: Knex.Transaction, tenant: string, code: string, papel: PapelContacto): Promise<ContactoProveedor> {
  return aContacto(papel, (await filas(trx, tenant, code, papel))[0]);
}

/**
 * Lo que trae la ficha del acreedor en Kepler: el correo (`kdxd.c11`, el más repetido entre sucursales) y los teléfonos
 * (`c7`–`c9`, distintos, hasta 3). Si Kepler no se pudo leer, `measured: false` (nunca «no hay»).
 */
export async function leerKepler(trx: Knex.Transaction, code: string): Promise<ContactoEnKepler> {
  await trx.raw('SAVEPOINT pq332_kepler');
  try {
    const correo = (await trx.raw(`
      SELECT lower(btrim(k.c11)) AS correo FROM kepler_ods.kdxd k
       WHERE btrim(k.c2) = ? AND btrim(k.c11) ~* ${CORREO}
       GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1`, [code])).rows[0] as { correo: string } | undefined;
    const tels = (await trx.raw(`
      SELECT DISTINCT btrim(t.tel) AS tel
        FROM kepler_ods.kdxd k CROSS JOIN LATERAL unnest(ARRAY[k.c7, k.c8, k.c9]) AS t(tel)
       WHERE btrim(k.c2) = ? AND length(regexp_replace(coalesce(t.tel, ''), '\\D', '', 'g')) >= 10
       ORDER BY 1 LIMIT 3`, [code])).rows as { tel: string }[];
    await trx.raw('RELEASE SAVEPOINT pq332_kepler');
    return {
      measured: true,
      correo: correo?.correo ?? null,
      telefonos: tels.map((r) => r.tel),
      note: 'De la ficha del acreedor en Kepler («Correo», «Tel 1–3»). Kepler no dice de quién son: sirven para copiarlos, no como contacto.',
    };
  } catch {
    await trx.raw('ROLLBACK TO SAVEPOINT pq332_kepler');
    return { measured: false, correo: null, telefonos: [], note: 'No se pudo leer la ficha del acreedor en Kepler.' };
  }
}

/** `GET /compras/proveedores/contactos/:codigo` — los cuatro papeles, en orden, y lo de Kepler. */
export async function leerContactos(trx: Knex.Transaction, tenant: string, codigo: unknown): Promise<ContactosDelProveedor> {
  const code = exigirCodigo(codigo);
  const supplier_name = await nombreProveedor(trx, tenant, code);
  const porPapel = new Map((await filas(trx, tenant, code)).map((f) => [f.role, f]));
  return {
    supplier_code: code,
    supplier_name,
    contactos: PAPELES_CONTACTO.map((p) => aContacto(p, porPapel.get(p))),
    kepler: await leerKepler(trx, code),
  };
}

/** El único INSERT/UPDATE del directorio desde `commercial`: sólo reescribe si algo cambió (si no, no mueve quién y cuándo). */
async function escribir(trx: Knex.Transaction, tenant: string, actor: string, code: string, papel: PapelContacto, c: ContactoGuardado): Promise<boolean> {
  const r = await trx.raw(`
    INSERT INTO ${T} (tenant_id, proveedor_code, role, contact_name, email, whatsapp, created_by, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (tenant_id, proveedor_code, role) DO UPDATE
       SET contact_name = EXCLUDED.contact_name, email = EXCLUDED.email, whatsapp = EXCLUDED.whatsapp,
           updated_by = EXCLUDED.updated_by, updated_at = now()
     WHERE (${T}.contact_name, ${T}.email, ${T}.whatsapp) IS DISTINCT FROM (EXCLUDED.contact_name, EXCLUDED.email, EXCLUDED.whatsapp)`,
  [tenant, code, papel, c.nombre, c.email, c.whatsapp, actor, actor]);
  return (r.rowCount ?? 0) > 0;
}

/**
 * `PUT /compras/proveedores/contactos/:codigo/:papel` — la ficha corrige un papel en su lugar (DC66), con quién y
 * cuándo. Lo que llega es el papel COMPLETO: un campo vacío queda vacío; los tres vacíos = «sin contacto».
 */
export async function guardarContacto(
  trx: Knex.Transaction, tenant: string, actor: string, codigo: unknown, papel: unknown, dto: GuardarContactoDto,
): Promise<ContactosDelProveedor> {
  const code = exigirCodigo(codigo);
  const p = exigirPapel(papel);
  let datos: ContactoGuardado;
  try {
    datos = validarGuardarContacto(dto);
  } catch (e) {
    throw new ContactosError('invalida', (e as Error).message);
  }
  await nombreProveedor(trx, tenant, code);
  await escribir(trx, tenant, actor, code, p, datos);
  return leerContactos(trx, tenant, code);
}

/**
 * Otro lugar recuerda a alguien de un papel (Visitas: el ejecutivo, DC58; Citas: la gente del proveedor con papel,
 * DC68). Con la regla de `fusionarContacto`: otra persona reemplaza, la misma completa; un campo vacío no borra.
 * Bloquea la fila para que dos guardados a la vez no se pisen. `true` si cambió algo.
 */
export async function recordarContacto(
  trx: Knex.Transaction, tenant: string, actor: string, code: string, papel: PapelContacto, nuevo: DatosContacto,
): Promise<boolean> {
  const [f] = await filas(trx, tenant, code, papel, true);
  const queda = fusionarContacto(f ? { nombre: f.contact_name, email: f.email, whatsapp: f.whatsapp } : null, nuevo);
  return queda ? escribir(trx, tenant, actor, code, papel, queda) : false;
}
