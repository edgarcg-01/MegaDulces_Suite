/**
 * `[CC.38]` El testigo de `cancelar-sin-timbre`: lee, con una conexión NUEVA (fuera de la transacción del método), cómo
 * está el cobro en Kepler — estado, total, aplicaciones, póliza y ficha. El ensayo exige que sea igual antes y después
 * del `ROLLBACK`; el script que confirma, que haya quedado como Kepler deja sus cobros sin timbre.
 */
import type { CancelacionSinTimbre } from '../../../libs/finance/src/lib/customer-ledger/kepler-cobro-sink.adapter';

export interface EstadoDelCobro {
  kdm1: { estatus: string; total: string; referencia: string; capturista: string } | null;
  kdue: { saldo: string; referencia: string } | null;
  aplicaciones: number;
  poliza: number;
  fichas: { uuid: string }[];
}

export async function estadoDelCobro(url: string, e: CancelacionSinTimbre): Promise<EstadoDelCobro> {
  const { Client } = await import('pg');
  const k = new Client({ connectionString: url });
  await k.connect();
  try {
    const llave = [e.sucursal, e.folio];
    const h = (await k.query(
      `SELECT btrim(coalesce(c43,'')) AS estatus, round(c16::numeric,2)::text AS total, btrim(coalesce(c11,'')) AS referencia,
              btrim(coalesce(c67,'')) AS capturista, to_char(c9,'YYYY-MM-DD') AS fecha
         FROM md.kdm1 WHERE c1=$1 AND c2='U' AND c3='A' AND c4=7 AND btrim(c6)=$2`, llave)).rows[0];
    const u = (await k.query(
      `SELECT round(c11::numeric,2)::text AS saldo, btrim(coalesce(c16,'')) AS referencia
         FROM md.kdue WHERE c1=$1 AND c3='A' AND c4=7 AND btrim(c6)=$2`, llave)).rows[0];
    const a = Number((await k.query(
      `SELECT count(*)::int AS n FROM md.kdm5 WHERE c1=$1 AND c2='U' AND c3='A' AND c4=7 AND btrim(c6)=$2`, llave)).rows[0].n);
    let p = 0;
    if (h?.fecha) {
      const tb = `kdc2${h.fecha.slice(2, 4)}${h.fecha.slice(5, 7)}`;
      if (!/^kdc2\d{4}$/.test(tb)) throw new Error(`Tabla de póliza inválida: ${tb}`);
      p = Number((await k.query(
        `SELECT count(*)::int AS n FROM md.${tb} WHERE c8='I' AND btrim(c15)='U' AND btrim(c16)='A' AND btrim(c17::text)='7' AND btrim(c19)=$1`,
        [e.folio])).rows[0].n);
    }
    const f = (await k.query(
      `SELECT btrim(coalesce(c54,'')) AS uuid FROM md.kdfe33m1
        WHERE c1=$1 AND btrim(c9)='U' AND btrim(c10)='A' AND btrim(c11::text)='7' AND btrim(c13)=$2`, llave)).rows;
    return {
      kdm1: h ? { estatus: h.estatus, total: h.total, referencia: h.referencia, capturista: h.capturista } : null,
      kdue: u ? { saldo: u.saldo, referencia: u.referencia } : null,
      aplicaciones: a, poliza: p, fichas: f,
    };
  } finally {
    await k.end();
  }
}
