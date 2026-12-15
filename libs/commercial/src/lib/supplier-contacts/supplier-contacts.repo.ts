import type { Knex } from 'knex';
import {
  PAPELES_CONTACTO, validarGuardarContacto, validarSucursales, warehouseName,
  type CoberturaEjecutivos, type ContactoEnKepler, type ContactoProveedor, type ContactosDelProveedor, type DatosContacto,
  type GuardarContactoDto, type GuardarEjecutivoDto, type PapelContacto, type SucursalDeCompra,
} from '@megadulces/contracts';
import {
  choquesDeSucursal, ContactosError, exigirCodigo, exigirPapel, fusionarContacto, mensajeChoques, mismoNombre,
  ordenarEjecutivos, recordarEjecutivo, type ContactoGuardado, type EjecutivoGuardado,
} from './supplier-contacts.domain';

/**
 * `[PQ.3.32]` Los contactos del proveedor en su ficha — el acceso a la base (C2). EL directorio es
 * `finance.supplier_collection_contacts` (ADR-056: nació como la cobranza del aviso de pago, `[PGP.193]`, y ganó el
 * papel): uno por papel y por clave de acreedor de Kepler (DC66), salvo el ejecutivo (`[PQ.3.33]`, DC69): varios, cada
 * uno con las sucursales que atiende en `finance.supplier_contact_branches` (DC70). Cada función recibe la transacción
 * con el tenant ya puesto (`TenantKnexService.run`); las pruebas `database/tests/test-newdb-pq3-32-contactos-api.js` y
 * `test-newdb-pq3-33-varios-ejecutivos-api.js` cargan ESTE archivo con ts-node y escriben como `app_runtime`.
 *
 * Lo usan la ficha de Revisión (leer y corregir), Visitas (el ejecutivo, DC58) y Citas (la gente del proveedor, DC68).
 * El aviso de pago (`libs/finance`, que no puede importar de aquí) escribe la cobranza con su propio `ON CONFLICT` sobre
 * la MISMA llave (proveedor, papel) de los papeles que no son ejecutivo.
 *
 * ⭐ La llave: `ON CONFLICT (tenant_id, proveedor_code, role) WHERE role <> 'ejecutivo'` usa la llave parcial de
 * PQ.3.33 y, mientras la vieja (uno por papel, también el ejecutivo) siga puesta, también la vieja: el mismo código corre
 * antes y después de la segunda migración. El ejecutivo se escribe por su `id`, nunca por esa llave.
 */

const T = 'finance.supplier_collection_contacts';
const B = 'finance.supplier_contact_branches';
const ISO = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
// La misma forma de correo que los CHECK de la base (PQ.3.12, PQ.3.32).
const CORREO = `'^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$'`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OTROS_PAPELES = PAPELES_CONTACTO.filter((p) => p !== 'ejecutivo');

/** El nombre del proveedor en el catálogo (también con ficha borrada: 24 claves vivas en Kepler sólo tienen ésa). */
export async function nombreProveedor(trx: Knex.Transaction, tenant: string, code: string): Promise<string | null> {
  const f: { name: string | null } | undefined = await trx('catalog.suppliers').where({ tenant_id: tenant, code })
    .orderByRaw('(deleted_at IS NULL) DESC, updated_at DESC').first('name');
  if (!f) throw new ContactosError('no_encontrada', `La clave ${code} no está en el catálogo de proveedores.`);
  return f.name;
}

interface FilaContacto {
  id: string;
  role: PapelContacto;
  contact_name: string | null;
  email: string | null;
  whatsapp: string | null;
  actualizado_por: string | null;
  actualizado: string | null;
  sucursales: string[];
}

/** Las filas del proveedor (las más recientes primero), con las sucursales vigentes de cada una. */
async function filas(trx: Knex.Transaction, tenant: string, code: string, papel?: PapelContacto, bloquear = false): Promise<FilaContacto[]> {
  const { rows } = await trx.raw(`
    SELECT c.id::text AS id, c.role, c.contact_name, c.email, c.whatsapp,
           -- Quién: Visitas, Citas y la ficha guardan el id del usuario; el aviso de pago, su nombre.
           COALESCE(ub.nombre, c.updated_by, c.created_by) AS actualizado_por, ${ISO('c.updated_at')} AS actualizado,
           COALESCE((SELECT array_agg(b.branch_code ORDER BY b.branch_code) FROM ${B} b
                      WHERE b.tenant_id = c.tenant_id AND b.contact_id = c.id AND b.released_at IS NULL), '{}') AS sucursales
      FROM ${T} c LEFT JOIN identity.users ub ON ub.id::text = c.updated_by
     WHERE c.tenant_id = ? AND c.proveedor_code = ?${papel ? ' AND c.role = ?' : ''}
     ORDER BY c.updated_at DESC, c.id${bloquear ? ' FOR UPDATE OF c' : ''}`,
  papel ? [tenant, code, papel] : [tenant, code]);
  return rows as FilaContacto[];
}

const aContacto = (papel: PapelContacto, f: FilaContacto | undefined): ContactoProveedor => ({
  papel,
  id: f?.id ?? null,
  sucursales: papel === 'ejecutivo' ? (f?.sucursales ?? []) : null,
  guardado: !!f,
  nombre: f?.contact_name ?? null,
  email: f?.email ?? null,
  whatsapp: f?.whatsapp ?? null,
  actualizado_por: f?.actualizado_por ?? null,
  actualizado: f?.actualizado ?? null,
});

const aGuardado = (f: FilaContacto): EjecutivoGuardado & { fila: FilaContacto } =>
  ({ id: f.id, nombre: f.contact_name, email: f.email, whatsapp: f.whatsapp, sucursales: f.sucursales, fila: f });

/**
 * ¿La ficha admite varios ejecutivos? Sí cuando la llave vieja (uno por papel, también el ejecutivo) ya no está: la
 * quita la segunda migración de PQ.3.33, después de que este código corra en prod.
 */
async function admiteVarios(trx: Knex.Transaction): Promise<boolean> {
  return (await trx.raw(`SELECT to_regclass('finance.ux_supplier_collection_contacts_papel') IS NULL AS ok`)).rows[0].ok === true;
}

/**
 * Las sucursales de Kepler que un ejecutivo puede atender, con su plaza (la zona de compra del almacén, `[RA-PRO.48]`):
 * los almacenes vivos cuya clave de Kepler es de sucursal (dos dígitos). Si no se pudo leer, `measured: false`.
 */
async function leerSucursalesDeCompra(trx: Knex.Transaction, tenant: string): Promise<{ measured: boolean; sucursales: SucursalDeCompra[] }> {
  await trx.raw('SAVEPOINT pq333_sucursales');
  try {
    const { rows } = await trx.raw(`
      SELECT DISTINCT ON (btrim(w.kepler_code)) btrim(w.kepler_code) AS code,
             COALESCE(NULLIF(btrim(w.name), ''), btrim(w.kepler_code)) AS nombre, NULLIF(btrim(w.purchase_zone), '') AS plaza
        FROM commercial.warehouses w
       WHERE w.tenant_id = ? AND w.deleted_at IS NULL AND w.active AND btrim(w.kepler_code) ~ '^[0-9]{2}$'
       ORDER BY btrim(w.kepler_code), w.is_purchase_hub DESC NULLS LAST, w.updated_at DESC NULLS LAST`, [tenant]);
    await trx.raw('RELEASE SAVEPOINT pq333_sucursales');
    // El nombre de siempre en la app (`warehouseName`, vocabulario de pantalla); el del almacén, sólo si la lista no lo conoce.
    return {
      measured: true,
      sucursales: (rows as SucursalDeCompra[]).map((s) => {
        const canonico = warehouseName(s.code);
        return { ...s, nombre: canonico && canonico !== s.code ? canonico : s.nombre };
      }),
    };
  } catch {
    await trx.raw('ROLLBACK TO SAVEPOINT pq333_sucursales');
    return { measured: false, sucursales: [] };
  }
}

/** Para los mensajes: cada sucursal por su nombre (se nombra, nunca se numera). */
async function nombresDeSucursal(trx: Knex.Transaction, tenant: string): Promise<Map<string, string>> {
  return new Map((await leerSucursalesDeCompra(trx, tenant)).sucursales.map((s) => [s.code, s.nombre]));
}

async function leerCobertura(trx: Knex.Transaction, tenant: string): Promise<CoberturaEjecutivos> {
  const s = await leerSucursalesDeCompra(trx, tenant);
  return { measured: s.measured, sucursales: s.sucursales, admite_varios: await admiteVarios(trx) };
}

/**
 * El ejecutivo «si hay uno»: el único con datos; sin ninguno, el último que alguien quitó o «sin contacto». Con varios,
 * `null` (quien lo pide tiene que elegir: `leerEjecutivos`).
 */
async function ejecutivoUnico(trx: Knex.Transaction, tenant: string, code: string): Promise<ContactoProveedor | null> {
  const xs = await filas(trx, tenant, code, 'ejecutivo');
  const llenos = xs.filter((f) => f.contact_name || f.email || f.whatsapp);
  if (llenos.length > 1) return null;
  return aContacto('ejecutivo', llenos[0] ?? xs[0]);
}

/**
 * Un papel de la ficha (sin fila: «sin contacto»). Para el ejecutivo, el único que hay; si hay varios, «sin contacto»
 * (`guardado: false`): para elegir entre ellos, `leerEjecutivos`.
 */
export async function leerPapel(trx: Knex.Transaction, tenant: string, code: string, papel: PapelContacto): Promise<ContactoProveedor> {
  if (papel === 'ejecutivo') return (await ejecutivoUnico(trx, tenant, code)) ?? aContacto('ejecutivo', undefined);
  return aContacto(papel, (await filas(trx, tenant, code, papel))[0]);
}

/** `[PQ.3.33]` Los ejecutivos con datos, en el orden de la ficha (por la primera sucursal que atienden). */
export async function leerEjecutivos(trx: Knex.Transaction, tenant: string, code: string): Promise<ContactoProveedor[]> {
  const xs = (await filas(trx, tenant, code, 'ejecutivo')).filter((f) => f.contact_name || f.email || f.whatsapp);
  const { sucursales } = await leerSucursalesDeCompra(trx, tenant);
  return ordenarEjecutivos(xs.map(aGuardado), sucursales.map((s) => s.code)).map((e) => aContacto('ejecutivo', e.fila));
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

/**
 * `GET /compras/proveedores/contactos/:codigo` — los ejecutivos (al menos uno, aunque sea «sin contacto»), luego
 * cobranza, Mercadotecnia y gerente; lo de Kepler; y las sucursales que un ejecutivo puede atender.
 */
export async function leerContactos(trx: Knex.Transaction, tenant: string, codigo: unknown): Promise<ContactosDelProveedor> {
  const code = exigirCodigo(codigo);
  const supplier_name = await nombreProveedor(trx, tenant, code);
  const todas = await filas(trx, tenant, code);
  const cobertura = await leerCobertura(trx, tenant);
  const ejecutivos = ordenarEjecutivos(todas.filter((f) => f.role === 'ejecutivo').map(aGuardado), cobertura.sucursales.map((s) => s.code));
  const porPapel = new Map(todas.filter((f) => f.role !== 'ejecutivo').map((f) => [f.role, f]));
  return {
    supplier_code: code,
    supplier_name,
    contactos: [
      ...(ejecutivos.length ? ejecutivos.map((e) => aContacto('ejecutivo', e.fila)) : [aContacto('ejecutivo', undefined)]),
      ...OTROS_PAPELES.map((p) => aContacto(p, porPapel.get(p))),
    ],
    kepler: await leerKepler(trx, code),
    cobertura,
  };
}

/**
 * El único INSERT/UPDATE de los papeles que NO son ejecutivo desde `commercial`: sólo reescribe si algo cambió (si no,
 * no mueve quién y cuándo). El ejecutivo va por `escribirEjecutivo`.
 */
async function escribir(trx: Knex.Transaction, tenant: string, actor: string, code: string, papel: PapelContacto, c: ContactoGuardado): Promise<boolean> {
  if (papel === 'ejecutivo') throw new Error('[PQ.3.33] El ejecutivo se escribe por su id (escribirEjecutivo).');
  const r = await trx.raw(`
    INSERT INTO ${T} (tenant_id, proveedor_code, role, contact_name, email, whatsapp, created_by, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (tenant_id, proveedor_code, role) WHERE role <> 'ejecutivo' DO UPDATE
       SET contact_name = EXCLUDED.contact_name, email = EXCLUDED.email, whatsapp = EXCLUDED.whatsapp,
           updated_by = EXCLUDED.updated_by, updated_at = now()
     WHERE (${T}.contact_name, ${T}.email, ${T}.whatsapp) IS DISTINCT FROM (EXCLUDED.contact_name, EXCLUDED.email, EXCLUDED.whatsapp)`,
  [tenant, code, papel, c.nombre, c.email, c.whatsapp, actor, actor]);
  return (r.rowCount ?? 0) > 0;
}

/** Dos guardados del mismo proveedor a la vez: el segundo espera y ve lo que dejó el primero (también al AGREGAR). */
async function candado(trx: Knex.Transaction, tenant: string, code: string): Promise<void> {
  await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`contactos-proveedor:${tenant}:${code}`]);
}

async function ejecutivosBloqueados(trx: Knex.Transaction, tenant: string, code: string): Promise<(EjecutivoGuardado & { fila: FilaContacto })[]> {
  await candado(trx, tenant, code);
  return (await filas(trx, tenant, code, 'ejecutivo', true)).map(aGuardado);
}

const conflicto = (e: unknown): never => {
  if ((e as { code?: string })?.code === '23505') throw new ContactosError('conflicto', 'Otra persona acaba de cambiar los ejecutivos de este proveedor: vuelve a abrir la ficha.');
  throw e;
};

/** Escribe un ejecutivo: con `id`, en su fila (sólo si algo cambió); sin `id`, una fila nueva. Devuelve su id. */
async function escribirEjecutivo(trx: Knex.Transaction, tenant: string, actor: string, code: string, id: string | null, c: ContactoGuardado): Promise<{ id: string; cambio: boolean }> {
  if (id) {
    const r = await trx.raw(`
      UPDATE ${T} SET contact_name = ?, email = ?, whatsapp = ?, updated_by = ?, updated_at = now()
       WHERE tenant_id = ? AND proveedor_code = ? AND id = ? AND role = 'ejecutivo'
         AND (contact_name, email, whatsapp) IS DISTINCT FROM (?::text, ?::text, ?::text)`,
    [c.nombre, c.email, c.whatsapp, actor, tenant, code, id, c.nombre, c.email, c.whatsapp]);
    return { id, cambio: (r.rowCount ?? 0) > 0 };
  }
  const r = await trx.raw(`
    INSERT INTO ${T} (tenant_id, proveedor_code, role, contact_name, email, whatsapp, created_by, updated_by)
    VALUES (?, ?, 'ejecutivo', ?, ?, ?, ?, ?) RETURNING id::text AS id`,
  [tenant, code, c.nombre, c.email, c.whatsapp, actor, actor]).catch(conflicto);
  return { id: (r.rows[0] as { id: string }).id, cambio: true };
}

/**
 * Deja al ejecutivo con EXACTAMENTE esas sucursales: suelta las que ya no (con quién y cuándo) y agrega las nuevas. La
 * regla «una sucursal, un ejecutivo» (DC70) la revisa quien llama; la llave de la base es la última palabra.
 */
async function asignarSucursales(trx: Knex.Transaction, tenant: string, actor: string, code: string, id: string, antes: readonly string[], despues: readonly string[]): Promise<boolean> {
  const soltar = antes.filter((s) => !despues.includes(s));
  const nuevas = despues.filter((s) => !antes.includes(s));
  if (soltar.length) {
    await trx.raw(`UPDATE ${B} SET released_at = now(), released_by = ?
       WHERE tenant_id = ? AND contact_id = ? AND released_at IS NULL AND branch_code = ANY(?::text[])`, [actor, tenant, id, soltar]);
  }
  for (const s of nuevas) {
    await trx.raw(`INSERT INTO ${B} (tenant_id, contact_id, proveedor_code, branch_code, created_by) VALUES (?, ?, ?, ?, ?)`,
      [tenant, id, code, s, actor]).catch(conflicto);
  }
  const cambio = soltar.length + nuevas.length > 0;
  // Cambiarle las sucursales es corregirlo: la ficha dice quién y cuándo.
  if (cambio) await trx.raw(`UPDATE ${T} SET updated_by = ?, updated_at = now() WHERE tenant_id = ? AND id = ?`, [actor, tenant, id]);
  return cambio;
}

const sinDatos = (c: ContactoGuardado) => !c.nombre && !c.email && !c.whatsapp;

function exigirDatos(dto: GuardarContactoDto | null | undefined): ContactoGuardado {
  try {
    return validarGuardarContacto(dto);
  } catch (e) {
    throw new ContactosError('invalida', (e as Error).message);
  }
}

async function exigirSucursalesValidas(trx: Knex.Transaction, tenant: string, crudo: unknown): Promise<string[]> {
  const s = await leerSucursalesDeCompra(trx, tenant);
  if (!s.measured && Array.isArray(crudo) && crudo.length) {
    throw new ContactosError('invalida', 'No se pudo leer la lista de sucursales: guarda al ejecutivo sin sucursales y asígnaselas después.');
  }
  try {
    return validarSucursales(crudo, s.sucursales);
  } catch (e) {
    throw new ContactosError('invalida', (e as Error).message);
  }
}

/**
 * Corrige un ejecutivo ya bloqueado: sus datos y, si se mandan, sus sucursales (DC70). Los tres datos vacíos = quitarlo:
 * la fila se queda con quién y cuándo, y suelta sus sucursales.
 */
async function corregir(
  trx: Knex.Transaction, tenant: string, actor: string, code: string,
  todos: readonly EjecutivoGuardado[], yo: EjecutivoGuardado, datos: ContactoGuardado, sucursales: readonly string[] | undefined,
): Promise<void> {
  if (sinDatos(datos)) {
    await escribirEjecutivo(trx, tenant, actor, code, yo.id, datos);
    await asignarSucursales(trx, tenant, actor, code, yo.id, yo.sucursales, []);
    return;
  }
  const otro = todos.find((e) => e.id !== yo.id && !sinDatos(e) && mismoNombre(e.nombre, datos.nombre));
  if (otro) throw new ContactosError('conflicto', `${otro.nombre} ya está en la ficha como otro ejecutivo.`);
  const quiere = sucursales ?? yo.sucursales;
  const choques = choquesDeSucursal(yo.id, quiere, todos);
  if (choques.length) throw new ContactosError('conflicto', mensajeChoques(choques, await nombresDeSucursal(trx, tenant)));
  await escribirEjecutivo(trx, tenant, actor, code, yo.id, datos);
  await asignarSucursales(trx, tenant, actor, code, yo.id, yo.sucursales, quiere);
}

/**
 * `PUT /compras/proveedores/contactos/:codigo/:papel` — la ficha corrige un papel en su lugar (DC66), con quién y
 * cuándo. Lo que llega es el papel COMPLETO: un campo vacío queda vacío; los tres vacíos = «sin contacto». Para el
 * ejecutivo vale mientras haya uno (sus sucursales no se tocan); con varios, se corrige cada uno por su id.
 */
export async function guardarContacto(
  trx: Knex.Transaction, tenant: string, actor: string, codigo: unknown, papel: unknown, dto: GuardarContactoDto,
): Promise<ContactosDelProveedor> {
  const code = exigirCodigo(codigo);
  const p = exigirPapel(papel);
  const datos = exigirDatos(dto);
  await nombreProveedor(trx, tenant, code);
  if (p !== 'ejecutivo') {
    await escribir(trx, tenant, actor, code, p, datos);
    return leerContactos(trx, tenant, code);
  }
  const todos = await ejecutivosBloqueados(trx, tenant, code);
  const llenos = todos.filter((e) => !sinDatos(e));
  if (llenos.length > 1) throw new ContactosError('conflicto', `Este proveedor tiene ${llenos.length} ejecutivos: corrige el que quieras desde la ficha.`);
  const yo = llenos[0] ?? todos[0];
  if (yo) await corregir(trx, tenant, actor, code, todos, yo, datos, undefined);
  else if (!sinDatos(datos)) await escribirEjecutivo(trx, tenant, actor, code, null, datos);
  return leerContactos(trx, tenant, code);
}

/**
 * `[PQ.3.33]` `POST /compras/proveedores/contactos/:codigo/ejecutivos` — agrega otro ejecutivo con sus sucursales
 * (DC69, DC70). Pide nombre (con varios, así se distinguen). Si ya está con los mismos datos, no hace nada (el doble
 * clic no lo duplica); con otros datos, se corrige en su lugar. Mientras la base guarde uno por papel, sólo entra si no
 * hay ninguno.
 */
export async function agregarEjecutivo(
  trx: Knex.Transaction, tenant: string, actor: string, codigo: unknown, dto: GuardarEjecutivoDto,
): Promise<ContactosDelProveedor> {
  const code = exigirCodigo(codigo);
  const datos = exigirDatos(dto);
  if (!datos.nombre) throw new ContactosError('invalida', 'Para agregar un ejecutivo escribe su nombre.');
  await nombreProveedor(trx, tenant, code);
  const sucursales = await exigirSucursalesValidas(trx, tenant, dto?.sucursales);
  const todos = await ejecutivosBloqueados(trx, tenant, code);
  const llenos = todos.filter((e) => !sinDatos(e));
  const ya = llenos.find((e) => mismoNombre(e.nombre, datos.nombre));
  if (ya) {
    const igual = ya.nombre === datos.nombre && ya.email === datos.email && ya.whatsapp === datos.whatsapp
      && ya.sucursales.length === sucursales.length && ya.sucursales.every((s) => sucursales.includes(s));
    if (igual) return leerContactos(trx, tenant, code);
    throw new ContactosError('conflicto', `${ya.nombre} ya está en la ficha: corrígelo ahí.`);
  }
  if (llenos.length && !(await admiteVarios(trx))) {
    // La base todavía guarda uno por papel (la segunda migración de PQ.3.33 no se ha aplicado): se dice qué hacer ahora.
    throw new ContactosError('conflicto', 'Este proveedor ya tiene ejecutivo: corrígelo o quítalo para poner a otro.');
  }
  const choques = choquesDeSucursal(null, sucursales, todos);
  if (choques.length) throw new ContactosError('conflicto', mensajeChoques(choques, await nombresDeSucursal(trx, tenant)));
  const reusar = todos.find((e) => sinDatos(e)) ?? null;
  const { id } = await escribirEjecutivo(trx, tenant, actor, code, reusar?.id ?? null, datos);
  await asignarSucursales(trx, tenant, actor, code, id, reusar?.sucursales ?? [], sucursales);
  return leerContactos(trx, tenant, code);
}

/**
 * `[PQ.3.33]` `PUT /compras/proveedores/contactos/:codigo/ejecutivos/:id` — corrige un ejecutivo: sus datos y, si se
 * mandan, sus sucursales (`[]` = «sin plaza»). Los tres datos vacíos lo quitan y sueltan sus sucursales.
 */
export async function corregirEjecutivo(
  trx: Knex.Transaction, tenant: string, actor: string, codigo: unknown, id: unknown, dto: GuardarEjecutivoDto,
): Promise<ContactosDelProveedor> {
  const code = exigirCodigo(codigo);
  const clave = typeof id === 'string' ? id.trim() : '';
  if (!UUID.test(clave)) throw new ContactosError('invalida', 'Falta el ejecutivo que se corrige.');
  const datos = exigirDatos(dto);
  await nombreProveedor(trx, tenant, code);
  const sucursales = dto?.sucursales === undefined ? undefined : await exigirSucursalesValidas(trx, tenant, dto.sucursales);
  const todos = await ejecutivosBloqueados(trx, tenant, code);
  const yo = todos.find((e) => e.id.toLowerCase() === clave.toLowerCase());
  if (!yo) throw new ContactosError('no_encontrada', 'Ese ejecutivo ya no está en la ficha del proveedor: vuelve a abrirla.');
  await corregir(trx, tenant, actor, code, todos, yo, datos, sucursales);
  return leerContactos(trx, tenant, code);
}

/**
 * Otro lugar recuerda a alguien de un papel (Visitas: el ejecutivo, DC58; Citas: la gente del proveedor con papel,
 * DC68). Con la regla de `fusionarContacto`: la misma persona completa; un campo vacío no borra; otra persona reemplaza.
 * El ejecutivo, con `recordarEjecutivo`: con varios en la ficha, a quien no es ninguno de ellos no se le adivina lugar.
 * Bloquea para que dos guardados a la vez no se pisen. `true` si cambió algo.
 */
export async function recordarContacto(
  trx: Knex.Transaction, tenant: string, actor: string, code: string, papel: PapelContacto, nuevo: DatosContacto,
): Promise<boolean> {
  if (papel !== 'ejecutivo') {
    const [f] = await filas(trx, tenant, code, papel, true);
    const queda = fusionarContacto(f ? { nombre: f.contact_name, email: f.email, whatsapp: f.whatsapp } : null, nuevo);
    return queda ? escribir(trx, tenant, actor, code, papel, queda) : false;
  }
  const todos = await ejecutivosBloqueados(trx, tenant, code);
  const d = recordarEjecutivo(todos, nuevo);
  switch (d.accion) {
    case 'nada':
      return false;
    case 'completar':
      return (await escribirEjecutivo(trx, tenant, actor, code, d.id, d.queda)).cambio;
    case 'reemplazar': {
      // Otra persona en la única fila: las sucursales eran de la anterior.
      await escribirEjecutivo(trx, tenant, actor, code, d.id, d.queda);
      await asignarSucursales(trx, tenant, actor, code, d.id, todos.find((e) => e.id === d.id)?.sucursales ?? [], []);
      return true;
    }
    case 'agregar': {
      const reusada = d.reusar ? todos.find((e) => e.id === d.reusar) : undefined;
      const { id } = await escribirEjecutivo(trx, tenant, actor, code, d.reusar, d.queda);
      // Entra sin sucursales: si la fila reusada tenía (no debería: al quitarlo se sueltan), se sueltan.
      if (reusada?.sucursales.length) await asignarSucursales(trx, tenant, actor, code, id, reusada.sucursales, []);
      return true;
    }
  }
}
