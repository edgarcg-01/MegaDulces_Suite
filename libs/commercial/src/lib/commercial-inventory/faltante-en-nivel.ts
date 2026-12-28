import { BadRequestException } from '@nestjs/common';
import type { Knex } from 'knex';

/**
 * ⭐ `[ICR.8E.9]` **Agregar lo que se saltaron en un nivel ya cerrado**, con motivo y sin tocar lo contado.
 *
 * Inventario del 27-dic: al revisar TA035 faltaban productos y el nivel ya estaba cerrado. Reabrir el anaquel después del
 * corte no se puede: el motor vuelve a contar la historia en orden, y un anaquel que «se abre otra vez» dejaría sin sostén
 * los recuentos que ya se hicieron. Lo que sí sabe leer es una captura TARDÍA: entra al nivel cerrado, a nombre de quien la
 * agrega, y si no cuadra con Kepler la recuenta otra persona.
 *
 * ⛔ Sólo suma lo que NO está: si el producto ya se anotó en ese nivel, se corrige recontándolo, no agregándolo otra vez.
 */
export interface AgregarFaltanteDto {
  /** La etiqueta del nivel, como está pegada en el anaquel: `TA035`. */
  nivel?: string;
  product_id?: string;
  cantidad?: number;
  unidad?: string;
  motivo?: string;
  /** Lo genera la pantalla: repetir el envío no lo duplica. */
  envio?: string;
}

export const MOTIVO_MINIMO_DEL_FALTANTE = 5;

export type NoSeAgrega =
  | 'NIVEL_SIN_CORTE'
  | 'RECUENTO_CERRADO'
  | 'ANAQUEL_ABIERTO'
  | 'YA_ESTA_EN_ESE_NIVEL'
  | 'RECONTADOR_VIO_EL_TEORICO';

export const MENSAJES_FALTANTE: Record<Exclude<NoSeAgrega, 'RECONTADOR_VIO_EL_TEORICO'> | 'NIVEL_NO_EXISTE', string> = {
  NIVEL_SIN_CORTE: 'Todavía no se inicia el conteo: en la precaptura se reabre el anaquel completo.',
  RECUENTO_CERRADO: 'El recuento ya se cerró: aparta el producto y pasa a Prevención.',
  ANAQUEL_ABIERTO: 'Ese anaquel todavía se está contando: que lo anote quien lo tiene.',
  YA_ESTA_EN_ESE_NIVEL: 'Ese producto ya está anotado en ese nivel. Si la cantidad está mal, se corrige al recontarlo.',
  NIVEL_NO_EXISTE: 'No hay un nivel con esa etiqueta en este inventario. Revisa la etiqueta del anaquel.',
};

/** Pura: lo que decide el servidor antes de escribir. `null` = se agrega. */
export function porQueNoSeAgrega(p: { conCorte: boolean; recuentoCerrado: boolean; anaquelCerrado: boolean; yaAnotado: boolean; vioElTeorico: boolean }): NoSeAgrega | null {
  if (!p.conCorte) return 'NIVEL_SIN_CORTE';
  if (p.recuentoCerrado) return 'RECUENTO_CERRADO';
  if (!p.anaquelCerrado) return 'ANAQUEL_ABIERTO';
  if (p.vioElTeorico) return 'RECONTADOR_VIO_EL_TEORICO';
  return p.yaAnotado ? 'YA_ESTA_EN_ESE_NIVEL' : null;
}

/** `ta-035`, `TA 035` y `TA035` son la misma etiqueta. */
export function etiquetaDeNivel(v: unknown): string {
  return String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function formaDelFaltante(dto: AgregarFaltanteDto): { nivel: string; product_id: string; cantidad: number; unidad: string | null; motivo: string; envio: string } {
  const nivel = etiquetaDeNivel(dto?.nivel);
  if (!nivel) throw new BadRequestException('Escribe la etiqueta del nivel.');
  if (!UUID.test(String(dto.product_id ?? ''))) throw new BadRequestException('product_id inválido');
  if (!UUID.test(String(dto.envio ?? ''))) throw new BadRequestException('envio inválido');
  if (typeof dto.cantidad !== 'number' || !Number.isFinite(dto.cantidad) || dto.cantidad <= 0) throw new BadRequestException('Escribe cuántas hay.');
  const motivo = String(dto.motivo ?? '').trim();
  if (motivo.length < MOTIVO_MINIMO_DEL_FALTANTE) throw new BadRequestException('Escribe por qué se agrega.');
  return { nivel, product_id: String(dto.product_id), cantidad: dto.cantidad, unidad: dto.unidad ? String(dto.unidad) : null, motivo: motivo.slice(0, 300), envio: String(dto.envio) };
}

export interface ProductoAgregado {
  envio: string;
  lugar: string | null;
  producto: string | null;
  sku: string | null;
  motivo: string;
  por: string | null;
  en: string;
}

/** La columna nace con su migración, que llega antes que el código; mientras no esté, no hay nada agregado. Se pregunta hasta que está. */
let conMotivo = false;

/** ⛔ Sin cantidades: el panel del supervisor es ciego mientras se cuenta. */
export async function leerAgregados(trx: Knex | Knex.Transaction, countId: string): Promise<ProductoAgregado[]> {
  conMotivo ||= await trx.schema.withSchema('commercial').hasColumn('inventory_count_scan_log', 'late_reason');
  if (!conMotivo) return [];
  const { rows } = (await trx.raw(
    `SELECT l.scan_uuid::text AS envio, b.code AS lugar, p.nombre AS producto, p.sku, l.late_reason AS motivo,
            COALESCE(u.nombre, u.username) AS por, l.applied_at AS en
       FROM commercial.inventory_count_scan_log l
       JOIN commercial.inventory_count_items i ON i.id = l.item_id
       LEFT JOIN catalog.products p ON p.id = i.product_id
       LEFT JOIN commercial.warehouse_bins b ON b.id = l.bin_id
       LEFT JOIN identity.users u ON u.id = l.applied_by
      WHERE l.count_id = ? AND l.late_reason IS NOT NULL AND l.quantity_native IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log d WHERE d.count_id = l.count_id AND d.undoes_scan_uuid = l.scan_uuid)
      ORDER BY l.applied_at, l.scan_uuid`,
    [countId],
  )) as { rows: (Omit<ProductoAgregado, 'en'> & { en: Date })[] };
  return rows.map((r) => ({ ...r, en: new Date(r.en).toISOString() }));
}
