import { Injectable, Logger } from '@nestjs/common';
import { TenantKnexService } from '@megadulces/platform-core';
import type {
  ArchivoDeLaSolicitud, CommissionExpenseRequestPort, CrearSolicitudGastoDto, EstadoDeSolicitudDeComision, PedidoDeSolicitudDeComision, SolicitudDeComisionPedida,
} from '@megadulces/contracts';
import { ExpenseProofsService } from './expense-proofs.service';
import { SolicitudGastoService } from './solicitud-kepler/solicitud-gasto.service';

/** Lo que se le pide a `SolicitudGastoService.crear`: una comisión no lleva IVA, se paga en efectivo y la ampara el recibo. */
export function dtoDeComision(p: PedidoDeSolicitudDeComision, archivo: ArchivoDeLaSolicitud): CrearSolicitudGastoDto {
  return {
    id_cliente: p.id_cliente,
    sucursal: p.sucursal,
    acreedor: p.acreedor,
    renglones: p.renglones.map((r) => ({ concepto: r.concepto, proyecto: r.proyecto, departamento: r.departamento, importe: r.importe })),
    iva: 0,
    comprobante: { tipo: 'ticket', folio: p.comprobante.folio, fecha: p.comprobante.fecha } as CrearSolicitudGastoDto['comprobante'],
    forma_pago: 'efectivo',
    files: [archivo],
    comentario: p.comentario,
    periodo_del: p.periodo_del,
    periodo_al: p.periodo_al,
    necesita_para: p.necesita_para,
  };
}

/**
 * `[RD.C2.8]` **La puerta por la que Comisiones pide y firma sus solicitudes de gasto** (ley 7). Sólo traduce: crea
 * con `SolicitudGastoService.crear` y firma con `ExpenseProofsService.approve`, con todas sus reglas (catálogo de
 * Kepler, presupuesto del año, el dueño no firma lo suyo, el interruptor `solicitud_gasto`). Ninguna se copia.
 *
 * Repetir no duplica: `id_cliente` es el id del vale; si ya está, `crear` devuelve la misma, y si ya no está
 * «recibida» no se vuelve a firmar.
 */
@Injectable()
export class CommissionExpenseRequestAdapter implements CommissionExpenseRequestPort {
  private readonly logger = new Logger(CommissionExpenseRequestAdapter.name);

  constructor(
    private readonly solicitudes: SolicitudGastoService,
    private readonly vales: ExpenseProofsService,
    private readonly tk: TenantKnexService,
  ) {}

  async pedirYFirmar(p: PedidoDeSolicitudDeComision): Promise<SolicitudDeComisionPedida> {
    const archivo = await this.vales.uploadFile(p.recibo_pdf, 'comprobante_1');
    const creada = await this.solicitudes.crear(dtoDeComision(p, archivo as ArchivoDeLaSolicitud), { nombre: p.solicitante.nombre, usuario: p.solicitante.usuario, puede_impuestos: false });

    let status = creada.status;
    let kepler: string | null = creada.kepler_request_status ?? null;
    if (status === 'recibida') {
      const firmada = await this.vales.approve(creada.id, p.firmante.nombre, { clasificacion: 'no_comprobable', comprobacion_nota: p.comentario },
        { username: p.firmante.usuario, full_name: p.firmante.nombre });
      status = firmada.status;
      const sk = (firmada as { solicitud_kepler?: { status?: string | null } }).solicitud_kepler;
      kepler = sk?.status ?? kepler;
    }
    this.logger.log(`[RD.C2.8] solicitud de comisiones ${creada.id} (${p.sucursal}, ${p.renglones.length} renglones): ${status}, Kepler ${kepler ?? '?'}`);
    return { expense_proof_id: creada.id, status, kepler_request_status: kepler };
  }

  async estados(ids: readonly string[]): Promise<EstadoDeSolicitudDeComision[]> {
    if (!ids.length) return [];
    return this.tk.run(async (trx) => (await trx('finance.expense_proofs').whereIn('id', [...ids])
      .select('id as expense_proof_id', 'folio_solicitud', 'status', 'kepler_request_status')) as EstadoDeSolicitudDeComision[]);
  }
}
