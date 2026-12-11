import type { Knex } from 'knex';

/**
 * `[PGP.216.1]` **El catálogo de gasto de Kepler de un servidor**, leído del ODS: conceptos (`kdco`, con su cuenta),
 * proyectos (`kdcp`), departamentos (`kdc3`) y acreedores (`kdxd`). La llave de cada catálogo es la del servidor: la
 * misma clave puede tener otro nombre (o no existir) en otra sucursal.
 *
 * ⚠️ El ODS trae `kdco` **incompleto en 01, 06, 07 y 08** (`[CS.3.11]`: 126–128 cuentas contra 158–168): una clave que
 * aquí no aparece en esas sucursales puede existir en su Kepler. Quien valida con esto lo dice en su mensaje.
 *
 * ⚠️ Deuda con nombre (ADR-056): `SolicitudGastoService` (`[PGP.122]`) lee los mismos tres catálogos con métodos
 * privados (`proyectosDelCatalogo`, `departamentosDelCatalogo` y la consulta de conceptos de `catalogo`); migrarlos a este
 * primitivo es `[PGP.216.3]`.
 */
type Db = Knex | Knex.Transaction;

export interface CodigoNombre { codigo: string; nombre: string }
export interface ConceptoKepler extends CodigoNombre { cuenta: string }

const t = (v: unknown): string => String(v ?? '').trim();

/** ¿Están en esta base las tablas del catálogo? Sin ellas no se ofrece ni se valida nada (no es «catálogo vacío»). */
export async function hayCatalogoKepler(db: Db): Promise<boolean> {
  const r = (await db.raw(`SELECT to_regclass('kepler_ods.kdco') IS NOT NULL AND to_regclass('kepler_ods.kdcp') IS NOT NULL
    AND to_regclass('kepler_ods.kdc3') IS NOT NULL AND to_regclass('kepler_ods.kdxd') IS NOT NULL AS ok`)).rows[0];
  return !!r?.ok;
}

export async function conceptosKepler(db: Db, sucursal: string, codigos?: readonly string[]): Promise<ConceptoKepler[]> {
  if (codigos && !codigos.length) return [];
  return ((await db.raw(`
    SELECT DISTINCT ON (btrim(c1)) btrim(c1) AS codigo, btrim(coalesce(c2, '')) AS nombre, btrim(coalesce(c3, '')) AS cuenta
      FROM kepler_ods.kdco
     WHERE sucursal = ? AND btrim(c1) <> '' ${codigos ? 'AND btrim(c1) = ANY(?::text[])' : ''}
     ORDER BY btrim(c1), c2`, codigos ? [sucursal, [...codigos]] : [sucursal])).rows as ConceptoKepler[]);
}

async function codigoNombre(db: Db, tabla: 'kdcp' | 'kdc3', sucursal: string, codigos?: readonly string[]): Promise<CodigoNombre[]> {
  if (codigos && !codigos.length) return [];
  return ((await db.raw(`
    SELECT DISTINCT ON (btrim(c1)) btrim(c1) AS codigo, btrim(coalesce(c2::text, '')) AS nombre
      FROM kepler_ods.${tabla}
     WHERE sucursal = ? AND btrim(c1) <> '' ${codigos ? 'AND btrim(c1) = ANY(?::text[])' : ''}
     ORDER BY btrim(c1)`, codigos ? [sucursal, [...codigos]] : [sucursal])).rows as CodigoNombre[]);
}

export const proyectosKepler = (db: Db, sucursal: string, codigos?: readonly string[]): Promise<CodigoNombre[]> =>
  codigoNombre(db, 'kdcp', sucursal, codigos);
export const departamentosKepler = (db: Db, sucursal: string, codigos?: readonly string[]): Promise<CodigoNombre[]> =>
  codigoNombre(db, 'kdc3', sucursal, codigos);

/**
 * Los acreedores (`kdxd`: `c2` clave, `c3` nombre) de ese servidor; con `codigos`, sólo esos. Sin `codigos` se listan
 * todos: 752–830 por sucursal (medido el 2026-12-09), lo que cabe en un selector con búsqueda.
 */
export async function acreedoresKepler(db: Db, sucursal: string, codigos?: readonly string[]): Promise<CodigoNombre[]> {
  if (codigos && !codigos.length) return [];
  return ((await db.raw(`
    SELECT DISTINCT ON (btrim(c2)) btrim(c2) AS codigo, btrim(coalesce(c3, '')) AS nombre
      FROM kepler_ods.kdxd
     WHERE sucursal = ? AND btrim(c2) <> '' ${codigos ? 'AND btrim(c2) = ANY(?::text[])' : ''}
     ORDER BY btrim(c2), c1`, codigos ? [sucursal, [...codigos]] : [sucursal])).rows as CodigoNombre[]).map((r) => ({ codigo: t(r.codigo), nombre: t(r.nombre) }));
}
