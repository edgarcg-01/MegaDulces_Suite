// `[RD.C2.8]` — **Comisiones pide y firma sus solicitudes de gasto por la puerta que Finanzas publica** (ley 7).
//
// Comercial no importa Finanzas. Cuando Dirección autoriza una catorcena de comisiones, Comercial pide por este
// puerto una solicitud de gasto por zona y tipo, y la firma en el mismo acto (decisión de Edgar el 2026-12-21:
// «autorizar ya es firmar»). Finanzas la crea con su propio servicio (`SolicitudGastoService.crear`) y la firma con
// el suyo (`ExpenseProofsService.approve`), que es el que la escribe en Kepler detrás del interruptor
// `solicitud_gasto`. Ninguna regla de Finanzas se copia aquí: este puerto sólo traduce.
//
// Repetir no duplica: `id_cliente` es el id del vale (idempotencia de `crear`), y si ya está firmada no se vuelve a
// firmar. El enlace vive en `apps/api/src/composition/commission-expense-request.binding.module.ts`.

export const COMMISSION_EXPENSE_REQUEST_PORT = 'COMMISSION_EXPENSE_REQUEST_PORT';

export interface RenglonDeSolicitudDeComision {
  /** Clave del concepto de Kepler (`110` = comisiones de ventas). */
  concepto: string;
  proyecto: string;
  departamento: string;
  /** Pesos con centavos, sin impuestos (una comisión no lleva IVA). */
  importe: number;
}

export interface PedidoDeSolicitudDeComision {
  /** UUID estable por corrida y grupo: repetir el pedido devuelve la misma solicitud. */
  id_cliente: string;
  sucursal: string;
  /** Clave de acreedor en Kepler (`GC002`). */
  acreedor: string;
  renglones: RenglonDeSolicitudDeComision[];
  /** El comentario de Kepler: qué catorcena, qué zona y qué tipo. */
  comentario: string;
  periodo_del: string;
  periodo_al: string;
  /** `YYYY-MM-DD`: el día de pago de la catorcena. */
  necesita_para: string;
  /** El documento que la ampara: el recibo de la corrida. */
  comprobante: { folio: string; fecha: string };
  /** El recibo en PDF, como `data:application/pdf;base64,…`. */
  recibo_pdf: string;
  /** Quien la pide: la persona de Prevención que dio el visto bueno. */
  solicitante: { nombre: string; usuario: string };
  /** Quien la firma: la persona de Dirección que autorizó la catorcena. */
  firmante: { nombre: string; usuario: string };
}

export interface SolicitudDeComisionPedida {
  /** `finance.expense_proofs.id`. */
  expense_proof_id: string;
  /** El estado del vale tras firmar (`validada` si todo salió). */
  status: string;
  /** Cómo va la escritura en Kepler (`written`, `pending`, `retry`…), o null si no se supo. */
  kepler_request_status: string | null;
}

/** Cómo va hoy una solicitud que pidió Comisiones: lo dice Finanzas, que es su dueña. */
export interface EstadoDeSolicitudDeComision {
  expense_proof_id: string;
  /** El folio X-A-15 de Kepler, o null mientras la escritura espera. */
  folio_solicitud: string | null;
  status: string;
  kepler_request_status: string | null;
}

export interface CommissionExpenseRequestPort {
  pedirYFirmar(p: PedidoDeSolicitudDeComision): Promise<SolicitudDeComisionPedida>;
  estados(ids: readonly string[]): Promise<EstadoDeSolicitudDeComision[]>;
}
