import type { Knex } from 'knex';
import { cajaPagosDeDocumentosSql } from '@megadulces/platform-core';
import { relacionExiste } from './caja-db.util';
import type { RenglonLibro } from './caja-kepler-libro.engine';

/** Un `X-D-26` de Caja General cuyo dinero está en el libro por el documento que paga (`cajaPagosDeDocumentosSql`). */
export interface PagoDeDocumento {
  pago_ref: string;
  pago_monto: number;
  /** El egreso del libro; `null` si el pago cubre varios. */
  libro_id: string | null;
  /** Su folio, o los folios separados por coma. */
  libro_folio: string;
  libro_fecha: string | Date;
  libro_monto: number;
  libro_glosa: string | null;
  estado: 'ligado' | 'por_confirmar';
}

/** `[PGP.266]` R2 — De esas llaves, las que ya tocan un egreso del libro. Sin el ODS en la base no hay nada que ligar. */
export async function pagosDeDocumentos(trx: Knex | Knex.Transaction, refs: readonly string[]): Promise<PagoDeDocumento[]> {
  const pagos = refs.filter((r) => /\|X-D-26\|[^|]+\|0011$/.test(r));
  if (!pagos.length || !(await relacionExiste(trx, 'kepler_ods.kdxf')) || !(await relacionExiste(trx, 'kepler_ods.kdm1'))) return [];
  const r = await trx.raw(`SELECT * FROM (${cajaPagosDeDocumentosSql()}) lg WHERE lg.pago_ref = ANY(?)`, [pagos]);
  return (r.rows as PagoDeDocumento[]).map((p) => ({ ...p, pago_monto: Number(p.pago_monto), libro_monto: Number(p.libro_monto) }));
}

/** Los ligados, como renglones del libro, para que el Cuadre no los pinte como «falta capturar». */
export async function renglonesLigados(trx: Knex | Knex.Transaction, llaves: readonly string[]): Promise<RenglonLibro[]> {
  return (await pagosDeDocumentos(trx, llaves)).filter((p) => p.estado === 'ligado')
    .map((p) => ({ folio: p.libro_folio, estado: 'registrado', origen_tipo: 'pago_proveedor', origen_ref: p.pago_ref, declared_doc_ref: null }));
}
