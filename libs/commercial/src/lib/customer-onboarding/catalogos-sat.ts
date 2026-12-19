import type { Knex } from 'knex';
import type { OpcionCatalogo, RegimenFiscalOpcion, UsoCfdiOpcion } from '@megadulces/contracts';
import { estadoCorto } from './ficha-kepler';

/**
 * Los catálogos del SAT que trae el propio Kepler, vigentes hoy. Vivían como métodos privados de
 * `CustomerOnboardingService` (`[ALC.3.4]`, `[ALC.3.6]`); se sacan aquí, IGUALES, para que la factura por QR (`[PDV.VAL]`
 * R1c) valide con las MISMAS reglas que Alta de clientes (ley 9: una sola pieza por acto). Las consultas no cambian.
 */

/** `c_RegimenFiscal`, con si lo admite persona física o moral. */
export async function regimenesSat(trx: Knex | Knex.Transaction): Promise<RegimenFiscalOpcion[]> {
  const { rows } = await trx.raw(
    `/* alc:regimenes */
     SELECT btrim(r.c1) AS clave, btrim(r.c2) AS descripcion,
            upper(left(btrim(r.c3), 1)) = 'S' AS persona_fisica,
            upper(left(btrim(r.c4), 1)) = 'S' AS persona_moral
       FROM kepler_ods.kdfe33satrf r
      WHERE r.sucursal = '00' AND btrim(coalesce(r.c1, '')) <> ''
        AND (r.c6 IS NULL OR r.c6 < '1900-01-01' OR r.c6 > now())
      ORDER BY 1`,
  );
  return rows.map((r: RegimenFiscalOpcion) => ({ ...r, persona_fisica: !!r.persona_fisica, persona_moral: !!r.persona_moral }));
}

/** `[ALC.3.6]` `c_UsoCFDI`, con los regímenes que lo admiten (`c7`). */
export async function usosCfdiSat(trx: Knex | Knex.Transaction): Promise<UsoCfdiOpcion[]> {
  const { rows } = await trx.raw(
    `/* alc:usos-cfdi */
     SELECT btrim(u.c1) AS clave, btrim(u.c2) AS descripcion, coalesce(u.c7, '') AS regimenes
       FROM kepler_ods.kdfe33satuso u
      WHERE u.sucursal = '00' AND btrim(coalesce(u.c1, '')) <> ''
        AND (u.c6 IS NULL OR u.c6 < '1900-01-01' OR u.c6 > now())
      ORDER BY 1`,
  );
  return rows.map((r: { clave: string; descripcion: string; regimenes: string }) => ({
    clave: r.clave, descripcion: r.descripcion,
    regimenes: r.regimenes.split(',').map((x) => x.trim()).filter(Boolean),
  }));
}

/** `[ALC.3.6]` `c_FormaPago`. */
export async function formasPagoSat(trx: Knex | Knex.Transaction): Promise<OpcionCatalogo[]> {
  const { rows } = await trx.raw(
    `/* alc:formas-pago */ SELECT btrim(c1) AS clave, btrim(c2) AS nombre FROM kepler_ods.kdfe33satfopg
      WHERE sucursal = '00' AND btrim(coalesce(c1, '')) <> '' ORDER BY 1`,
  );
  return rows.map((r: OpcionCatalogo) => ({ clave: String(r.clave), nombre: String(r.nombre) }));
}

/** `[ALC.3.4]` El estado del SAT de un CP, como lo escribe Kepler; `null` si no está en el catálogo (o no es un CP). */
export async function estadoDelCpSat(trx: Knex | Knex.Transaction, cpRaw: unknown): Promise<string | null> {
  const cp = String(cpRaw ?? '').trim();
  if (!/^\d{5}$/.test(cp)) return null;
  const { rows: [edo] } = await trx.raw(
    `/* alc:cp-estado */ SELECT btrim(e.c3) AS estado
       FROM kepler_ods.kdfe33satcp p
       JOIN kepler_ods.kdfe33satedo e ON e.sucursal = '00' AND btrim(e.c1) = btrim(p.c2) AND btrim(e.c2) = 'MEX'
      WHERE p.sucursal = '00' AND btrim(p.c1) = ?
      LIMIT 1`,
    [cp],
  );
  return edo?.estado ? estadoCorto(edo.estado) : null;
}

/**
 * ¿El uso de CFDI lo admite el régimen? Lo mismo que revisa Alta de clientes: el uso trae la lista de regímenes que lo
 * admiten (`c7`); vacía = cualquiera.
 */
export function usoAdmitido(usos: readonly UsoCfdiOpcion[], uso: string, regimen: string): boolean {
  const u = usos.find((x) => x.clave === uso);
  return !!u && (u.regimenes.length === 0 || u.regimenes.includes(regimen));
}
