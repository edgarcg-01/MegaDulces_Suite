import type { Knex } from 'knex';
import type { ReceivingOrigin } from './receiving-origin';
import { responsibleFor, type ClaimResponsible } from './receiving-claim';

/** A quién se le reclama: el proveedor del catálogo (si el código casa) o el almacén que embarcó (si se sabe). */
export interface ResponsableDelReclamo {
  responsible: ClaimResponsible;
  supplier: { id: string } | null;
  transferOrigin: { warehouse_id: string } | null;
}

/**
 * `[CE.2.4]` · `[PQ.112.19]` A quién se le reclama, para los tres caminos que levantan un reclamo: el cierre del vale de la
 * Suite, una caducidad rechazada y el cierre de una OC. El almacén que embarcó un `TI###` sale sólo del mapa capturado a mano
 * (`commercial.erp_transfer_origin`): el ERP se contradice y no se deduce.
 */
export async function responsableDelReclamo(
  trx: Knex | Knex.Transaction, origin: ReceivingOrigin, supplierCode: string | null, almacenQueEmbarco: string | null = null,
): Promise<ResponsableDelReclamo> {
  const responsible = responsibleFor(origin, supplierCode);
  const supplier: { id: string } | undefined = responsible.responsible_kind === 'supplier' && supplierCode
    ? await trx('catalog.suppliers').whereRaw('UPPER(TRIM(code)) = UPPER(TRIM(?))', [supplierCode]).whereNull('deleted_at').first('id')
    : undefined;
  const transferOrigin: { warehouse_id: string } | undefined = almacenQueEmbarco
    ? { warehouse_id: almacenQueEmbarco }
    : responsible.responsible_kind === 'branch' && supplierCode
      ? await trx('commercial.erp_transfer_origin').whereRaw('UPPER(TRIM(code)) = UPPER(TRIM(?))', [supplierCode]).first('code', 'warehouse_id')
      : undefined;
  return { responsible, supplier: supplier ?? null, transferOrigin: transferOrigin ?? null };
}
