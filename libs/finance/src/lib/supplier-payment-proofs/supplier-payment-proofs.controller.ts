import { Body, Controller, Get, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, Permission } from '@megadulces/platform-core';
import { SupplierPaymentProofsService, ListPaymentsQuery, AttachPaymentDto } from './supplier-payment-proofs.service';
import type { ResultadoComprobanteCalendario, ResultadoComprobanteDelRenglon } from '@megadulces/contracts/finance/validacion-pago';

interface AuthedRequest { user?: { username?: string; full_name?: string }; }
/** Lo único que se usa de la respuesta HTTP: poner un encabezado. */
interface ConEncabezados { setHeader(nombre: string, valor: string): void }

/** `[PC.4]` Las dos identidades de quien decide: la guarda compara contra ambas. */
const quienDecide = (req?: AuthedRequest) => ({ username: req?.user?.username, full_name: req?.user?.full_name });

/**
 * Fase CC (extensión) — Comprobantes de Pago a Proveedor. Lista los pagos de
 * Kepler (transferencia XD2601 + cheque XD2501) y les adjunta el comprobante
 * (imagen/PDF) con OCR. Captura/adjunto a nivel VER (el capturista); validación/rechazo
 * a nivel GESTIONAR (el revisor). No escribe a Kepler.
 */
@ApiTags('finance-supplier-payment-proofs')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/supplier-payments')
export class SupplierPaymentProofsController {
  constructor(private readonly svc: SupplierPaymentProofsService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Lista pagos a proveedor de Kepler + estado de su comprobante + KPIs.' })
  async list(
    @Query('estado') estado?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('search') search?: string,
    @Query('metodo') metodo?: string,
    // [PP.9] El MEDIO real (caja|banco|puente|sin_declarar), distinto del tipo de documento.
    @Query('medio') medio?: string,
    @Query('alertas') alertas?: string,
    @Query('limit') limit?: string,
    @Res({ passthrough: true }) res?: ConEncabezados,
  ): ReturnType<SupplierPaymentProofsService['listPayments']> {
    const q: ListPaymentsQuery = { estado, from, to, search, metodo, medio, alertas, limit: limit ? Number(limit) : undefined };
    const out = await this.svc.listPayments(q);
    // [PC.8] El desglose de tiempos, visible en DevTools → Network → Timing (sin abrir logs de prod).
    const t = out.tiempos_ms;
    res?.setHeader('Server-Timing', `duplicados;dur=${t.duplicados}, filas;dur=${t.filas}, kpis;dur=${t.kpis}, total;dur=${t.total}`);
    return out;
  }

  @Get(':sucursal/:folio')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Detalle del pago + sus comprobantes adjuntos.' })
  detail(@Param('sucursal') sucursal: string, @Param('folio') folio: string, @Query('doc_prefix') docPrefix?: string) {
    return this.svc.detail(sucursal, folio, docPrefix);
  }

  @Post('ocr')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Corre OCR sobre el comprobante (imagen/PDF) y devuelve los campos (preview, no guarda).' })
  ocr(@Body() body: { file_base64?: string; role?: string }) {
    return this.svc.runOcr(body?.file_base64 || '', body?.role);
  }

  @Post('match-pago')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Ficha-first: busca el pago que corresponde al OCR (monto + fecha + concepto/factura).' })
  matchPago(@Body() body: { monto?: number; fecha?: string; concepto?: string; limit?: number }) {
    return this.svc.matchPaymentsByOcr({ monto: body?.monto, fecha: body?.fecha, concepto: body?.concepto, limit: body?.limit });
  }

  /**
   * `[PC.6]` Re-compara con Kepler los comprobantes con diferencias y valida solo los que ya cumplen
   * las cuatro coincidencias. Basta VER: no es una decisión de nadie, es la regla determinista que
   * ya corre al adjuntar, aplicada otra vez contra lo que Kepler dice hoy.
   */
  @Post('recheck')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Vuelve a comparar con Kepler los comprobantes con diferencias; valida solo los que ya coinciden en banco, fecha, monto y proveedor.' })
  recheck(): Promise<{ revisados: number; validados: number; con_diferencias: number }> {
    return this.svc.recheck();
  }

  /**
   * `[AT.1]` Relee los comprobantes desde el archivo guardado y deja decidir a `[PC.6]`.
   *
   * ⭐ Es lo que `recheck` NO puede hacer: su guarda 2 exige una lectura **verificada**, y la
   * verificación vive en memoria con 8 h de TTL. Medido en prod: **1,199 de 1,259** comprobantes
   * `recibido` no tienen lectura verificable —incluidos los 189 que ya están en 4/4—, así que
   * apretar «Volver a comparar» mil veces valida **cero**. Acá el servidor baja la evidencia del
   * bucket y la lee él.
   *
   * Basta VER, igual que `recheck`: no es la decisión de nadie, es la regla determinista de
   * siempre con una lectura que el servidor puede firmar. El carril lo corre solo cada 20 min
   * (`PagosAutopilotService`); este botón sólo adelanta la próxima pasada.
   */
  @Post('relectura')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Relee los comprobantes sin lectura verificada desde el archivo guardado, recalcula las 4 coincidencias y valida solo los que cumplen.' })
  relectura(@Query('limite') limite?: string): ReturnType<SupplierPaymentProofsService['relectura']> {
    // ⚠️ Acotado a 10 desde la pantalla: cada comprobante es una bajada del bucket + una llamada
    // al modelo, o sea segundos. Un lote grande deja a la persona mirando un botón girando y se
    // le cae por timeout del proxy. El rezago lo drena el carril, no el botón.
    const n = Math.min(Math.max(Number(limite) || 10, 1), 25);
    return this.svc.relectura(n);
  }

  @Post(':id/bank-match')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Confirma que un cargo del estado de cuenta corresponde al pago (persiste en bank_recon_matches).' })
  confirmBank(@Param('id') id: string, @Body() body: { bank_movement_id?: string }, @Req() req: AuthedRequest) {
    return this.svc.confirmBank(id, body?.bank_movement_id || '', req?.user?.full_name || req?.user?.username);
  }

  @Post(':id/bank-unmatch')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Deshace la conciliación pago↔cargo.' })
  unlinkBank(@Param('id') id: string, @Body() body: { bank_movement_id?: string }) {
    return this.svc.unlinkBank(id, body?.bank_movement_id || '');
  }

  @Post('upload')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Sube el comprobante (imagen/PDF) a Cloudinary y devuelve su referencia.' })
  upload(@Body() body: { file_base64?: string; role?: string }) {
    return this.svc.uploadFile(body?.file_base64 || '', body?.role || 'comprobante');
  }

  /**
   * `[PGP.130]` El comprobante de una transferencia del Calendario: el servidor lo lee, lo casa con su pago y, si casa
   * solo, lo da por pagado y la Suite escribe el `X-D-26` en Kepler (D1, Edgar 2026-11-17). Marca un pago como
   * pagado, por eso pide el mismo permiso que marcarlo a mano (`execute` del Calendario).
   */
  @Post('calendario')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Sube el comprobante de una transferencia del Calendario: lo lee, lo casa con su pago y, si casa solo, lo da por pagado y lo registra en Kepler.' })
  calendario(@Body() body: { file_base64?: string }, @Req() req: AuthedRequest): Promise<ResultadoComprobanteCalendario> {
    return this.svc.comprobanteDelCalendario(body?.file_base64 || '', req?.user?.full_name || req?.user?.username);
  }

  /**
   * `[PGP.191]` El PDF que soltaron sobre el renglón de UN pago del Calendario: se revisa contra ese pago (no se busca) y,
   * si es suyo, se liga; el worker lo da por pagado o sólo lo liga. Mismo permiso que marcar pagado. `[PGP.261]` Con
   * `already_read`, el servidor usa la lectura que él mismo acaba de hacer de ese archivo en la carga en bloque.
   */
  @Post('calendario/:allocationId')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: '[PGP.191] Liga el PDF de la transferencia al pago del Calendario sobre cuyo renglón se soltó, si es de ese pago.' })
  calendarioDelRenglon(
    @Param('allocationId') allocationId: string, @Body() body: { file_base64?: string; already_read?: boolean }, @Req() req: AuthedRequest,
  ): Promise<ResultadoComprobanteDelRenglon> {
    return this.svc.comprobanteDelRenglon(
      allocationId, body?.file_base64 || '', req?.user?.full_name || req?.user?.username, undefined, body?.already_read === true,
    );
  }

  @Post('attach')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Adjunta la evidencia al pago (con archivos ya subidos + OCR). Calcula el cuadre de monto.' })
  attach(@Body() body: AttachPaymentDto, @Req() req: AuthedRequest) {
    return this.svc.attach(body, req?.user?.full_name || req?.user?.username);
  }

  @Post(':id/validate')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Valida la evidencia del pago. Auditado.' })
  validate(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.svc.validate(id, req?.user?.full_name || req?.user?.username, quienDecide(req));
  }

  @Post(':id/reject')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Rechaza la evidencia (con motivo). Auditado.' })
  reject(@Param('id') id: string, @Body() body: { motivo?: string }, @Req() req: AuthedRequest) {
    return this.svc.reject(id, req?.user?.full_name || req?.user?.username, body?.motivo, quienDecide(req));
  }
}
