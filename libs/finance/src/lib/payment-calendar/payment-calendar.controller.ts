import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, RequireAnyPermission, Permission } from '@megadulces/platform-core';
import {
  PaymentCalendarService, ObligationSource, CreateAllocationDto, AllocationItemDto, ItemDiscountDto,
  PrepareAllocationDto, PrepararEnTransferenciasDto, CreateAgreementDto, ReprogramReason,
} from './payment-calendar.service';
import type { AllocationRowLite, DayOrderRank, PrepararEnPartesDto } from './payment-calendar.service';
import type { CfdiDelRenglon } from '@megadulces/contracts/finance/cfdi-factura';
import { PaymentCalendarDocumentService } from './payment-calendar-document.service';
// `[PGP.257]` Sólo tipos: el cuerpo es un tipo de contrato (con `import type` no hay metadato que Nest resuelva).
import type { CorteEvidenciaHttp, CorteLiberacionRow, LiberarCorteBody, PagadaEnCajaRow } from '@megadulces/contracts';
import type { AnticipoDeudaRow, AnticipoRow, CoberturaDelProgramaHttp, VencidosConMotivo, CorteSueltaRow, GuiaFueraDePrograma, PagosAtrasadosDia, PayableEvidenceFile, PayableEvidenceRow, PaymentCalendarBandeja, PaymentCalendarEnsayoKepler, PaymentCalendarEscrituraKepler, PaymentCalendarAjusteAlSaldo, PaymentCalendarItemDiscountResult, PaymentCalendarNoEraEstaSalida, PaymentCalendarPartido, PaymentCalendarRebote, PaymentCalendarReprogramado, PaymentCalendarSuficiencia, PaymentCalendarWeek, PaymentOriginAccount, PayableEvidenceQuery, SupplierCreditRow, SupplierPaymentHabit, SupplierUnappliedCreditRow } from '@megadulces/contracts';

interface AuthedRequest { user?: { username?: string; full_name?: string } }

/**
 * Fase TP.1 — Calendario de Pagos (ADR-064). Consumidor: lee obligaciones de los tres orígenes,
 * las asigna a un día dentro de la capacidad de Presupuestos, y prepara su ejecución. Reusa
 * FINANCE_PAYMENTS_VER/GESTIONAR (misma familia que Programa de Pagos / Pagos a proveedor).
 */
@ApiTags('finance-payment-calendar')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/payment-calendar')
export class PaymentCalendarController {
  constructor(
    private readonly svc: PaymentCalendarService,
    private readonly docs: PaymentCalendarDocumentService,
  ) {}

  /**
   * `[PGP.14]` El crédito a favor SIN aplicar, por acreedor. Va aparte de `obligations` porque esa
   * consulta tiene presupuesto de 500 ms y corre en 325-377; ésta cuesta 135-143 ms sola.
   */
  @Get('creditos-a-favor')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Notas de crédito, devoluciones, bonificaciones y anticipos que todavía NO se aplicaron contra ninguna factura, agrupados por acreedor. Medido el 2026-10-26: $8,264,176 en 201 documentos, de los cuales $4,484,249 son de 54 acreedores a los que además les debemos (eso es lo neteable). ⚠️ Es un PISO: kdxf sobre-cuenta lo aplicado por replicación de sucursal.' })
  listUnappliedCredits(): Promise<SupplierUnappliedCreditRow[]> {
    return this.svc.listUnappliedCredits();
  }

  /**
   * `[PGP.113]` Las facturas de sucursal anteriores al corte que se SUELTAN del candado de `[PGP.13]`.
   * Va aparte de `obligations` por la misma razón que el crédito a favor: cuesta 435-534 ms sola.
   */
  @Get('corte-sueltas')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Facturas de sucursal que vencen antes del corte del 1-oct-2026 y que Oficinas NUNCA registró: sin cargo del mismo acreedor por el importe o lo pendiente (±$1) en la 00 —salvo que su referencia tenga la serie de otra sucursal y otro número ([PGP.147])—, sin pago/anticipo de la 00 por el importe o lo pendiente, y sin nota, devolución o ajuste aplicado (un pago o anticipo de su propia sucursal no bloquea). Ésas se pueden programar; las demás siguen «por confirmar» (pueden estar pagadas desde Oficinas). Medido el 2026-11-18: 73 de 208 facturas, $1,471,894.74 pendientes.' })
  listCorteSueltas(): Promise<CorteSueltaRow[]> {
    return this.svc.listCorteSueltas();
  }

  /** `[PGP.257]` Por qué una factura sigue «por confirmar»: sus copias y pagos en Oficinas, lo aplicado y si ya se liberó. */
  @Get('corte-evidencia')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[PGP.257] La evidencia de una factura «por confirmar»: copias y pagos de Oficinas del mismo acreedor por su importe o lo pendiente (±$1), lo aplicado (y si su documento se canceló en Kepler) y si ya se liberó.' })
  corteEvidencia(@Query('entity_ref') entityRef: string): Promise<CorteEvidenciaHttp> {
    return this.svc.corteEvidencia(entityRef);
  }

  /** `[PGP.266]` Lo que Caja General ya pagó en efectivo y Kepler todavía debe: no se vuelve a pagar. */
  @Get('pagadas-en-caja')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[PGP.266] Las facturas con un egreso vivo en el libro de Caja General (gasto X-A-10 u orden de entrada X-A-20) que Kepler todavía debe, con el folio y el día del egreso, lo pagado que Kepler no tiene y lo pendiente. El Calendario resta lo pagado de lo disponible y no deja programarlo, prepararlo ni autorizarlo. Se libera al cancelar el egreso o cuando Kepler registra su pago de la cuenta 0011.' })
  listPagadasEnCaja(): Promise<PagadaEnCajaRow[]> {
    return this.svc.listPagadasEnCaja();
  }

  /** `[PGP.257]` Las liberaciones vivas: la factura liberada y las copias de Oficinas que quedaron bloqueadas. */
  @Get('corte-liberaciones')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[PGP.257] Las facturas «por confirmar» liberadas a mano (quién, cuándo, motivo) y las copias de Oficinas que cada una bloquea.' })
  corteLiberaciones(): Promise<CorteLiberacionRow[]> {
    return this.svc.corteLiberaciones();
  }

  /**
   * `[PGP.257]` Libera a mano una factura «por confirmar» con su motivo; sus copias de Oficinas sin pagar quedan
   * bloqueadas. Llave propia de Tesorería y Finanzas (`FINANCE_CORTE_LIBERAR`).
   */
  @Post('corte-liberaciones')
  @RequirePermissions(Permission.FINANCE_CORTE_LIBERAR)
  @ApiOperation({ summary: '[PGP.257] Libera una factura de sucursal «por confirmar» (corte del 1-oct) con su motivo. Sus copias de Oficinas sin pagar quedan bloqueadas para agendar. 409 si una copia ya está en un pago vivo; 400 sin motivo o sin confirmar cuando hay señal de que Oficinas ya la pagó.' })
  liberarCorte(@Body() body: LiberarCorteBody, @Req() req: AuthedRequest): Promise<CorteLiberacionRow> {
    return this.svc.liberarCorte(body, req.user?.username || 'sistema', req.user?.full_name || null);
  }

  /**
   * `[PGP.17]` El desglose de UN acreedor, con los DOS casos: lo que Kepler ya aplicó y lo que
   * no. Medido: 62 ms (el predicado por acreedor sí baja a la vista).
   */
  @Get('creditos-a-favor/:proveedor')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Todos los descuentos de un acreedor por tipo —nota de crédito, nota de crédito CFDI, devolución de compra, bonificación, anticipo, ajuste de abono— con su importe, lo que Kepler ya aplicó y lo que queda a favor. Incluye los YA APLICADOS a propósito: sin eso, un proceso que funciona (las notas de crédito se netean casi al 100%) se lee como que el sistema no hace nada. ⛔ Cheque y transferencia quedan fuera: son pagos, no descuentos.' })
  listSupplierCredits(@Param('proveedor') proveedor: string): Promise<SupplierCreditRow[]> {
    return this.svc.listSupplierCredits(proveedor);
  }

  /**
   * `[PGP.118]` El submódulo de Anticipos: todos los `X-D-60` sin aplicar. ~85-106 ms.
   */
  @Get('anticipos')
  // `[PGP.123]` También Compras (su puerta `/compras/anticipos`): pide y sigue anticipos de mercancía.
  @RequireAnyPermission(Permission.FINANCE_PAYMENTS_VER, Permission.COMPRAS_OBLIGACIONES_VER)
  @ApiOperation({ summary: 'Los anticipos a proveedor (X-D-60 de Kepler) que todavía no se aplicaron entero a una factura, documento por documento, de TODOS los acreedores — también gasto (G*) y tarjeta (TC*), que la pantalla separa. a_favor = el remanente de Kepler (kdxe.c20), 64/64 el 2026-11-13.' })
  listAnticipos(): Promise<AnticipoRow[]> {
    return this.svc.listAnticipos();
  }

  /**
   * `[PGP.118]` Lo que le debemos a esos acreedores (contra qué se aplica). En diferido: ~390-460 ms.
   */
  @Get('anticipos/deuda')
  // `[PGP.123]` También Compras (su puerta `/compras/anticipos`): pide y sigue anticipos de mercancía.
  @RequireAnyPermission(Permission.FINANCE_PAYMENTS_VER, Permission.COMPRAS_OBLIGACIONES_VER)
  @ApiOperation({ summary: 'La deuda viva (facturas con saldo, importe y vencimiento más próximo) de los acreedores pedidos en ?proveedores=C1,C2… Se pide aparte de la lista porque v_supplier_payables tiene un piso de ~390 ms.' })
  listAnticipoDeuda(@Query('proveedores') proveedores?: string): Promise<AnticipoDeudaRow[]> {
    return this.svc.listAnticipoDeuda(String(proveedores ?? '').split(','));
  }

  /**
   * `[PGP.19]` La prueba documental de los documentos de un acreedor. Se pide EN DIFERIDO: la
   * vista tiene un piso MEDIDO de ~2.2-2.5 s que no baja con ningun filtro (ver nota de costo).
   */
  @Get('evidencia/:proveedor')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'La MEJOR prueba documental de cada documento por pagar de un acreedor: el PDF que Compras adjuntó, o el UUID fiscal del CFDI, o la razón por la que no hay ninguna. No elige un carril: puntúa todos los candidatos por cuántas de 5 señales coinciden (importe, fecha, folio, referencia, RFC), exige ancla de importe o RFC, y corta en puntaje 3. Medido 2026-10-27 sobre 2,917 documentos exigibles: 774 con PDF, 367 con sólo UUID, 1,776 sin nada; placebo del umbral = 0 (precisión 100%). ⛔ El umbral 2 daría 59.7% de cobertura con 45% de precisión: se descartó, serían facturas ajenas pegadas al pago.' })
  listPayableEvidence(@Param('proveedor') proveedor: string): Promise<PayableEvidenceRow[]> {
    return this.svc.listPayableEvidence(proveedor);
  }

  /**
   * `[PGP.21]` Abre la factura sin salir de Pagos.
   *
   * ⛔ Vive acá, y NO se enlaza al endpoint de Compras, por una razón medida el 2026-10-27:
   *    de los 32 roles con `FINANCE_PAYMENTS_VER`, **3 no tienen `COMPRAS_ENTRADAS_VER`** —
   *    `finanzas_operativo` (Tesorería), `contabilidad` y `auditor_externo`. Enlazar allá le
   *    habría dado 403 justo a quien hace el pago.
   */
  /**
   * `[PGP.21]` La evidencia de los documentos que la pantalla tiene A LA VISTA, en UNA llamada.
   *
   * ⛔ No hay variante «por sucursal» ni «todo»: medidas el 2026-10-27 en 1,082-1,179 ms y
   *    2,128 ms. La vista tiene un piso MEDIDO de ~2.2-2.5 s que NO baja con ningun filtro (es armar el hash
   *    sobre los 169 mil CFDI recibidos), así que una llamada por acreedor multiplicaría ese
   *    piso por la cantidad de acreedores en pantalla.
   */
  @Get('evidencia')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'La prueba documental de una lista de documentos (hasta 200), separados por coma, con el mismo `entity_ref` que ya trae cada obligación. Devuelve el PDF del proveedor, el UUID fiscal, o la razón por la que no hay ninguno — nunca un hueco mudo. ⚠️ Con muchas llaves y un token grande la URL pasa del límite de Node (431): las pantallas usan `POST evidencia/consulta`; éste queda para pestañas abiertas antes del cambio.' })
  listEvidenceByRefs(@Query('refs') refs?: string): Promise<PayableEvidenceRow[]> {
    return this.svc.listEvidenceByRefs(String(refs ?? '').split(',').filter(Boolean));
  }

  /**
   * `[PGP.231]` La MISMA consulta, con las llaves en el cuerpo (`PayableEvidenceQuery`). Es POST porque una URL de 200
   * llaves más el token de un `superadmin` pasa los 16 KB de cabeceras de Node (431); no escribe nada (200, no 201).
   */
  @Post('evidencia/consulta')
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[PGP.231] La prueba documental de hasta 200 documentos, con las llaves `oblig:…` en el cuerpo `{ refs: string[] }` en vez de en la URL. Sólo lee.' })
  consultarEvidencia(@Body() body?: PayableEvidenceQuery): Promise<PayableEvidenceRow[]> {
    const refs = Array.isArray(body?.refs) ? body.refs.filter((r): r is string => typeof r === 'string') : [];
    return this.svc.listEvidenceByRefs(refs);
  }

  @Get('evidencia/archivo/:proofId')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Los archivos de un comprobante de evidencia, con URL prefirmada de 600 s para abrirlos desde la pantalla de Pagos. El `proofId` sale de `ref_evidencia` cuando `evidencia = pdf`.' })
  getEvidenceFiles(@Param('proofId') proofId: string): Promise<PayableEvidenceFile[]> {
    return this.svc.getEvidenceFiles(proofId);
  }

  @Get('obligations')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Obligaciones disponibles (UNION de los 4 orígenes: gasto, compromiso, factura capturada y deuda viva de Kepler). Devuelve { rows, total, limit, offset }: el total dice cuántas hay aunque el techo recorte. No se acota por día.' })
  listObligations(
    @Query('source') source?: ObligationSource,
    @Query('classification') classification?: string,
    @Query('search') search?: string,
    @Query('dueFrom') dueFrom?: string,
    @Query('dueTo') dueTo?: string,
    @Query('onlyCritical') onlyCritical?: string,
    @Query('all') all?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('prontoPago') prontoPago?: 'por_vencer' | 'capturable',
    /** `[PGP.7]` El orden de Pronto pago, dentro del Calendario: por fecha limite del descuento. */
    @Query('orden') orden?: 'vencimiento' | 'descuento' | 'cercania',
  ) {
    return this.svc.listObligations({
      source, classification, search, dueFrom, dueTo,
      onlyCritical: onlyCritical === 'true', onlyAvailable: all !== 'true',
      limit: limit ? Number(limit) : undefined, offset: offset ? Number(offset) : undefined,
      prontoPago, orden,
    });
  }

  @Get('weeks/:date')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[TP.16] La semana (lunes→domingo) que contiene :date — por día: resumen, pagos y folio del lote.' })
  week(@Param('date') date: string): Promise<PaymentCalendarWeek> {
    return this.svc.weekView(date);
  }

  @Get('origin-accounts')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[TP.16] Cuentas de ORIGEN elegibles al preparar un pago (activas, sin la caja).' })
  originAccounts(): Promise<PaymentOriginAccount[]> {
    return this.svc.originAccounts();
  }

  /**
   * `[PGP.218]` Antes del programa, el dinero del cargo en su cuenta (anexo CR §3.0, DCR9). Sólo lectura, siempre hoy.
   */
  @Get('suficiencia')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[PGP.218] Por cada cuenta de origen: el saldo al cierre de su último día conocido (el de Bancos), lo programado desde ella y los cargos que el banco cobra solo en los próximos 7 días (por su historia, [PGP.209]), con el primer cargo que no cubre y cuánto falta. Los depósitos por venir no se suman. Sin saldo: no_medido. Medido el 2026-11-25 reconstruyendo el 12-nov: Santander 2169 tenía $31,144.45 y esperaba $79,876 de la arrendadora el 14 (faltaban $48,731.55); el banco los cobró tarde.' })
  suficiencia(): Promise<PaymentCalendarSuficiencia> {
    return this.svc.suficiencia();
  }

  @Get('payment-habits')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[PGP.30] Con qué se le suele pagar a cada acreedor, para precargar método y cuenta. Propone, no decide.' })
  paymentHabits(): Promise<SupplierPaymentHabit[]> {
    return this.svc.paymentHabits();
  }

  /**
   * `[PGP.113]` La bandeja: cada pago en su etapa, de todos los días — pendientes y rebotados de
   * cualquier día y pagados de los últimos `pagados_dias` (30 por omisión, máx. 120).
   */
  @Get('bandeja')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'PGP.113 — los pagos de todos los días por etapa: pendientes, rebotados y pagados recientes.' })
  bandeja(@Query('pagados_dias') dias?: string): Promise<PaymentCalendarBandeja> {
    const n = Number(dias);
    return this.svc.bandeja(Number.isFinite(n) && n > 0 ? n : 30) as Promise<PaymentCalendarBandeja>;
  }

  /**
   * `[PGP.158][PGP.163]` El CFDI de las facturas de los pagos que la pantalla tiene a la vista, para el
   * aviso fiscal del renglón (PUE fuera de su mes, factura cancelada en el SAT). En diferido: la
   * bandeja no lo espera. `ids` = ids de pago separados por coma (hasta 300).
   */
  @Get('allocations-cfdi')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'PGP.158/163 — el CFDI de cada factura de esos pagos (PUE/PPD, forma y fecha) y, si no hay uno vigente, el cancelado que casa. Sólo lectura.' })
  cfdiDePagos(@Query('ids') ids?: string): Promise<Record<string, CfdiDelRenglon>> {
    return this.svc.cfdiDePagos(String(ids ?? '').split(','));
  }

  @Get('days/:date/summary')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  daySummary(@Param('date') date: string) {
    return this.svc.daySummary(date);
  }

  @Get('days/:date/allocations')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  dayAllocations(@Param('date') date: string) {
    return this.svc.listDayAllocations(date);
  }

  @Get('days/:date/lot')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'El lote del día tal cual (folio/status) — null si aún no hay pagos.' })
  getLot(@Param('date') date: string) {
    return this.svc.getLot(date);
  }

  @Post('allocations')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Asigna una o varias obligaciones a un día (fecha+monto, sin banco/método).' })
  createAllocation(@Body() dto: CreateAllocationDto, @Req() req: AuthedRequest) {
    return this.svc.createAllocation(dto, req.user?.username || 'sistema');
  }

  @Post('allocations/:id/items')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Agrega otra obligación al mismo pago (un pago cubre varias facturas).' })
  addItem(@Param('id') id: string, @Body() item: AllocationItemDto, @Req() req: AuthedRequest) {
    return this.svc.addItem(id, item, req.user?.username || 'sistema');
  }

  @Delete('allocations/:id/items/:itemId')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  // `[PGP.92]` Quita UNA factura del pago (nunca la última; sólo en un día sin autorizar) y registra quién.
  removeItem(@Param('id') id: string, @Param('itemId') itemId: string, @Req() req: AuthedRequest): Promise<{ ok: boolean }> {
    return this.svc.removeItem(id, itemId, req.user?.username || 'sistema');
  }

  /**
   * `[PGP.91]` El descuento al pagar de UNA factura ya puesta en el pago. Mismo permiso que armar el
   * pago (`GESTIONAR`, ya repartido): el descuento queda a la vista en el PDF que firma Gerencia.
   * ⛔ `ItemDiscountDto` es interfaz: en `design:paramtypes` emite `Object`, igual que los otros DTO.
   */
  @Post('allocations/:id/items/:itemId/descuento')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: '[PGP.91] Fija o quita (0) el descuento al pagar de UNA factura del pago: lo cubierto no cambia; baja lo que sale del banco. Sólo en un día sin autorizar.' })
  setItemDiscount(@Param('id') id: string, @Param('itemId') itemId: string, @Body() body: ItemDiscountDto, @Req() req: AuthedRequest): Promise<PaymentCalendarItemDiscountResult> {
    return this.svc.setItemDiscount(id, itemId, body, req.user?.username || 'sistema');
  }

  /**
   * `[PGP.148]` Baja cada factura de Kepler del pago a lo que debe HOY (una nota de crédito, devolución o pago bajó su
   * saldo después de armarlo; caso Mondelez). Mismo permiso que quitar una factura. Sólo pago pendiente, sin autorizar
   * y que no haya salido del banco; queda en la bitácora (`ajustado_al_saldo`).
   */
  @Post('allocations/:id/ajustar-al-saldo')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: '[PGP.148] Ajusta el pago al saldo de hoy en Kepler: cada factura que debe menos baja a lo que debe (nunca sube). Sólo pendiente, sin autorizar y sin salida del banco por su importe. Dice qué ajustó y qué no y por qué.' })
  ajustarAlSaldo(@Param('id') id: string, @Req() req: AuthedRequest): Promise<PaymentCalendarAjusteAlSaldo> {
    return this.svc.ajustarAlSaldo(id, req.user?.username || 'sistema');
  }

  /**
   * `[PGP.105]` El `X-D-26` que la Suite escribiría para este pago, leído de la réplica (no toca
   * Kepler), y su comparación contra lo que Tesorería capturó a mano. Sólo lectura.
   */
  @Get('allocations/:id/ensayo-kepler')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[PGP.105] Ensayo del pago en Kepler: el X-D-26 exacto que la Suite escribiría (armado con el mismo código que escribe, con datos de kepler_ods) o por qué no; si Tesorería ya lo capturó a mano, la comparación campo por campo. No escribe nada.' })
  ensayoKepler(@Param('id') id: string): Promise<PaymentCalendarEnsayoKepler> {
    return this.svc.ensayoKepler(id);
  }

  /** `[PGP.125]` Si la Suite escribe sola el `X-D-26` en Kepler, en qué servidores, y el último que escribió. */
  @Get('kepler-escritura')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[PGP.125] Estado de la escritura automática del pago en Kepler: la llave, los servidores con plantilla y el último X-D-26 que escribió la Suite. Sólo lectura.' })
  escrituraKepler(): Promise<PaymentCalendarEscrituraKepler> {
    return this.svc.escrituraKepler();
  }

  @Post('allocations/:id/reprogramar')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Mueve el pago a otro día (pendiente o fallido) — actualiza la capacidad consumida de ambas fechas. Exige motivo (TP.10). [PGP.184] El pago nuevo baja a lo que su factura debe hoy en Kepler si una nota o devolución ya lo bajó (ajuste_al_saldo).' })
  reprogram(@Param('id') id: string, @Body() body: { date: string; reason: ReprogramReason; reason_detail?: string; aunque_salio?: string }, @Req() req: AuthedRequest): Promise<PaymentCalendarReprogramado> {
    // `[PGP.199]` Si el dinero ya salió, se niega (409) salvo que la persona diga por qué esa salida no es de este pago.
    return this.svc.reprogram(id, body.date, body.reason, body.reason_detail, req.user?.username || 'sistema', undefined, body.aunque_salio);
  }

  @Post('allocations/:id/orden')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Ajusta manualmente el orden de pago (dónde "cortar" si falta capacidad).' })
  setPriorityRank(@Param('id') id: string, @Body() body: { priority_rank: number }, @Req() req: AuthedRequest) {
    return this.svc.setPriorityRank(id, Number(body.priority_rank), req.user?.username || 'sistema');
  }

  /**
   * `[PGP.41]` **Qué hay que pagar**, sin que nadie lo pida día por día. Sólo lectura.
   * Mismo permiso que ver el Calendario: decir qué conviene pagar no mueve dinero.
   */
  @Get('que-pagar')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Qué hay que pagar: acreedores con ventana de pronto pago abierta, por dinero en riesgo.' })
  quePagar(): ReturnType<PaymentCalendarService['quePagar']> {
    return this.svc.quePagar();
  }

  /** `[PGP.48]` Días ya pasados con pagos pendientes (apartan el saldo de sus facturas). Sólo lectura. */
  @Get('pendientes-atrasados')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Días ya pasados que todavía tienen pagos pendientes: fecha, cuántos y por cuánto.' })
  pendientesAtrasados(): Promise<PagosAtrasadosDia[]> {
    return this.svc.pendientesAtrasados();
  }

  /**
   * `[PGP.97]` **Pagado en el banco, falta en Kepler** — y qué salió sin pasar por el programa.
   * Sólo lectura: lee el workbook de bancos, Kepler y el Calendario; no escribe en ninguno.
   * Mismo permiso que ver el Calendario (repartido en prod a quien ya ve Pagos).
   */
  @Get('fuera-de-programa')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Salidas del banco a proveedores contra Kepler y el programa: qué falta capturar en Kepler y qué se pagó fuera del programa.' })
  fueraDePrograma(@Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<GuiaFueraDePrograma> {
    return this.svc.fueraDePrograma(desde, hasta);
  }

  /**
   * `[PGP.232]` **La cobertura del programa de pagos**: cuánto del pago a proveedores de la ventana pasó por el
   * Calendario, y qué pago de $100 mil o más no pasó. Por omisión, el mes en curso. Sólo lee.
   */
  @Get('cobertura')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[PGP.232] Cuánto del pago a proveedores pasó por el Calendario y qué pago grande no (mes en curso por omisión).' })
  cobertura(@Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<CoberturaDelProgramaHttp> {
    return this.svc.coberturaDelProgramaDePagos(desde, hasta);
  }

  /**
   * `[PGP.233]` **Por qué sigue aquí cada pago vencido**: la misma decisión que toma la pasada que libera, y las
   * cuentas cuya descarga atrasada impide medir. Sólo lee.
   */
  @Get('vencidos/motivos')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[PGP.233] Por qué se conserva cada pago vencido y qué cuenta de banco frena la medición.' })
  motivosDeVencidos(): Promise<VencidosConMotivo> {
    return this.svc.motivosDeVencidos();
  }

  /** `[PGP.76]` El orden completo de los pendientes del día, en una sola escritura (arrastrar o teclado). */
  @Post('days/:date/orden')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Fija el orden de pago de TODOS los pendientes del día de una vez; rechaza si la lista no es exactamente la de pendientes.' })
  reorderDay(@Param('date') date: string, @Body() body: { ids: string[] }, @Req() req: AuthedRequest): Promise<DayOrderRank[]> {
    return this.svc.reorderDay(date, body?.ids, req.user?.username || 'sistema');
  }

  @Post('days/:date/proponer-orden')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Propone el orden de pago del día (compromisos financieros → críticos → resto). Tesorería lo ajusta después.' })
  suggestOrder(@Param('date') date: string, @Req() req: AuthedRequest) {
    return this.svc.suggestPriorityOrder(date, req.user?.username || 'sistema');
  }

  @Post('allocations/:id/preparar')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Completa método de pago / cuenta de origen / destino — lo que quien dispersa necesita para ejecutar.' })
  prepare(@Param('id') id: string, @Body() dto: PrepareAllocationDto, @Req() req: AuthedRequest) {
    return this.svc.prepare(id, dto, req.user?.username || 'sistema');
  }

  @Post('allocations/:id/preparar-en-transferencias')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: '[PGP.190] Prepara un pago que sale en varias transferencias: lo parte en un pago por transferencia (mismo día, misma cuenta destino, cada uno con su cuenta de origen).' })
  prepararEnTransferencias(@Param('id') id: string, @Body() dto: PrepararEnTransferenciasDto, @Req() req: AuthedRequest): Promise<PaymentCalendarPartido> {
    return this.svc.prepararEnTransferencias(id, dto, req.user?.username || 'sistema');
  }

  @Post('allocations/:id/preparar-en-partes')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: '[PGP.234] Prepara un pago que sale en varias partes, cada una con su método: transferencia (misma cuenta destino), cheque (su número y a nombre de quién) o [PGP.263] efectivo (su caja de salida). Lo parte en un pago por parte, en el mismo día.' })
  prepararEnPartes(@Param('id') id: string, @Body() dto: PrepararEnPartesDto, @Req() req: AuthedRequest): Promise<PaymentCalendarPartido> {
    return this.svc.prepararEnPartes(id, dto, req.user?.username || 'sistema');
  }

  /**
   * `[TP.19.3]` Liga el pago con su documento en Kepler (O3): de qué día del calendario salió esta
   * transferencia. Aparte de `ejecutar` porque el dinero sale antes de que el ERP capture el
   * documento — exigirlo al ejecutar obligaría a inventar un folio.
   */
  /**
   * `[TP.19.4]` Propone el documento de Kepler de un pago ejecutado (monto ±$0.01, día del lote
   * ±3 y proveedor). `unico: true` = un solo candidato, que es cuando ligarlo no deja lugar a
   * duda; con dos, los devuelve y **no elige**.
   */
  @Get('allocations/:id/kepler/sugerencias')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'TP.19.4 — candidatos de Kepler para ligar un pago ejecutado. No liga: propone.' })
  sugerirKepler(@Param('id') id: string): ReturnType<PaymentCalendarService['sugerirKeplerPayment']> {
    return this.svc.sugerirKeplerPayment(id);
  }

  @Post('allocations/:id/kepler')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'TP.19.3 — liga el pago ejecutado con su documento de Kepler (sucursal, doc_prefix, folio). Verifica que exista en el espejo del ERP.' })
  linkKepler(
    @Param('id') id: string,
    @Body() dto: { sucursal: string; doc_prefix: string; folio: string },
    @Req() req: AuthedRequest,
  ): ReturnType<PaymentCalendarService['linkKeplerPayment']> {
    return this.svc.linkKeplerPayment(id, dto, req.user?.username || 'sistema');
  }

  @Post('allocations/:id/ejecutar')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Caja General: marca el pago como ejecutado. No vuelve a liberar capacidad.' })
  execute(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.svc.execute(id, req.user?.username || 'sistema');
  }

  @Get('allocations/:id/rebote')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'PGP.260 — antes de marcar que un pago YA PAGADO rebotó: la devolución del banco de esa salida y su documento en Kepler. Sólo lee.' })
  rebote(@Param('id') id: string): Promise<PaymentCalendarRebote> {
    return this.svc.vistaDelRebote(id);
  }

  @Get('allocations/:id/no-era-esta-salida')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'PGP.263 R3 — antes de regresar a pendiente un pago que el banco marcó pagado con una comisión o una compra con tarjeta: qué salida fue y qué tiene Kepler. Sólo lee.' })
  noEraEstaSalidaVista(@Param('id') id: string): Promise<PaymentCalendarNoEraEstaSalida> {
    return this.svc.vistaNoEraEstaSalida(id);
  }

  @Post('allocations/:id/no-era-esta-salida')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'PGP.263 R3 (D6) — «No era esta salida»: el pago marcado pagado con una comisión o una compra con tarjeta vuelve a pendiente, con motivo (obligatorio) y su fila en la bitácora. Se niega si Kepler tiene vivo un pago de sus facturas.' })
  noEraEstaSalida(@Param('id') id: string, @Body() body: { reason?: string }, @Req() req: AuthedRequest) {
    return this.svc.noEraEstaSalida(id, body?.reason, req.user?.username || 'sistema');
  }

  @Post('allocations/:id/fallo')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Marca el pago como fallido — NO liquida la obligación, su saldo regresa a revisión. PGP.260: también el ya pagado que el banco devolvió (con motivo), o el que se mandó a otra cuenta y regresó con el depósito `deposito_id`.' })
  fail(@Param('id') id: string, @Body() body: { reason?: string; aunque_salio?: string; deposito_id?: string }, @Req() req: AuthedRequest): Promise<AllocationRowLite> {
    return this.svc.fail(id, body?.reason, req.user?.username || 'sistema', body?.aunque_salio, undefined, body?.deposito_id);
  }

  @Post('allocations/:id/cancelar')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  cancelAllocation(@Param('id') id: string, @Body() body: { reason?: string; aunque_salio?: string }, @Req() req: AuthedRequest) {
    return this.svc.cancelAllocation(id, body?.reason, req.user?.username || 'sistema', body?.aunque_salio);
  }

  /**
   * `[PGP.113]` Se autoriza el PAGO, no el día (Edgar, 2026-11-10: «haremos una a una»). Mismo permiso
   * restringido que autorizaba el día. Exige el pago preparado, que quepa en el tope de su día y que
   * Kepler todavía deba sus facturas.
   */
  @Post('allocations/:id/autorizar')
  @RequirePermissions(Permission.FINANCE_PAYMENT_CALENDAR_AUTORIZAR)
  @ApiOperation({ summary: 'PGP.113 — autoriza UN pago (preparado, dentro del tope de su día). Ya no hace falta autorizar el día completo.' })
  authorize(@Param('id') id: string, @Req() req: AuthedRequest): Promise<AllocationRowLite> {
    return this.svc.authorize(id, req.user?.username || 'sistema');
  }

  @Post('allocations/:id/quitar-autorizacion')
  @RequirePermissions(Permission.FINANCE_PAYMENT_CALENDAR_AUTORIZAR)
  @ApiOperation({ summary: 'PGP.113 — le quita la autorización a un pago todavía no pagado (para cambiarlo o detenerlo). Queda en sus notas.' })
  unauthorize(@Param('id') id: string, @Body() body: { reason?: string }, @Req() req: AuthedRequest): Promise<AllocationRowLite> {
    return this.svc.unauthorize(id, body?.reason, req.user?.username || 'sistema');
  }

  @Post('days/:date/liberar')
  @RequirePermissions(Permission.FINANCE_PAYMENT_CALENDAR_AUTORIZAR)
  @ApiOperation({ summary: 'AUTORIZA y libera el lote del día — exige capacidad definida, consumo <= autorizado y orden de pago completo. Permiso restringido (TP.6): distinto de quien prepara.' })
  releaseLot(@Param('date') date: string, @Req() req: AuthedRequest) {
    return this.svc.releaseLot(date, req.user?.username || 'sistema');
  }

  @Get('days/:date/preliminar.pdf')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Documento preliminar para autorización (leyendas de control interno). Disponible aunque el día aún no esté autorizado.' })
  async preliminarPdf(@Param('date') date: string, @Res() res: Response): Promise<void> {
    const buf = await this.docs.renderPreliminar(date);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="preliminar-${date}.pdf"`);
    res.end(buf);
  }

  /**
   * `[PGP.165]` **El cheque del pago**, en PDF del tamaño del cheque (BanBajío). `?prueba=1`: la hoja de prueba en
   * carta con los datos de este pago. `?dx=&dy=`: corrimiento de la impresora en mm (±15). `[PGP.165.2]`
   * `?alimentacion=acostado`: la página acostada (160 × 70); sin él, parada (70 × 160), como la jala la Canon G3170.
   * Lo pide quien prepara los pagos (Tesorería): no escribe nada, y el importe y la fecha los pone el servidor.
   */
  @Get('allocations/:id/cheque.pdf')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'PGP.165 — el cheque del pago en PDF del tamaño del cheque, parado por omisión (?alimentacion=acostado: la página acostada; ?prueba=1: hoja de prueba en carta; ?dx=&dy=: corrimiento en mm). 409 con el motivo si el pago no puede salir en cheque.' })
  async chequePdf(
    @Param('id') id: string,
    @Query('prueba') prueba: string | undefined,
    @Query('dx') dx: string | undefined,
    @Query('dy') dy: string | undefined,
    @Query('alimentacion') alimentacion: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const esPrueba = prueba === '1' || prueba === 'true';
    const { pdf, folio } = await this.docs.renderCheque(id, {
      prueba: esPrueba, dx: Number(dx), dy: Number(dy), alimentacion: alimentacion === 'acostado' ? 'acostado' : 'parado',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${esPrueba ? 'prueba-' : ''}cheque-${folio}.pdf"`);
    res.end(pdf);
  }

  /**
   * `[PGP.168.1]` **La póliza del cheque**: media carta, ORIGINAL y COPIA (las dos hojas que van detrás del cheque). Lo
   * pide quien prepara los pagos; «Hecho por» es quien la imprime (la sesión, no la pantalla). No escribe nada.
   */
  @Get('allocations/:id/poliza.pdf')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'PGP.168.1 — la póliza del cheque del pago (media carta, original y copia): la copia del cheque, los documentos pagados y sus sumas iguales al centavo. 409 con el motivo si el pago no puede salir en cheque.' })
  async polizaPdf(@Param('id') id: string, @Req() req: AuthedRequest, @Res() res: Response): Promise<void> {
    const { pdf, folio } = await this.docs.renderPoliza(id, req.user?.full_name || req.user?.username || null);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="poliza-cheque-${folio}.pdf"`);
    res.end(pdf);
  }

  /** `[PGP.165]` La hoja de prueba sin pago (nombre y cantidad largos a propósito), para calibrar la impresora. */
  @Get('cheques/prueba.pdf')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'PGP.165 — hoja de prueba del cheque en carta, sin pago (?banco=BBAJIO; ?dx=&dy= en mm; ?alimentacion=acostado cambia las instrucciones de cómo meter el cheque).' })
  async chequePruebaPdf(
    @Query('banco') banco: string | undefined,
    @Query('dx') dx: string | undefined,
    @Query('dy') dy: string | undefined,
    @Query('alimentacion') alimentacion: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const pdf = await this.docs.renderChequePrueba(banco || 'BBAJIO', {
      dx: Number(dx), dy: Number(dy), alimentacion: alimentacion === 'acostado' ? 'acostado' : 'parado',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="prueba-cheque.pdf"');
    res.end(pdf);
  }

  /**
   * `[PGP.33]` La instrucción de ejecución. La ruta vieja (`caja-general.pdf`) se conserva **viva**
   * y sirve exactamente lo mismo: una pestaña abierta desde antes del despliegue la sigue pidiendo,
   * y un 404 ahí se leería como «el documento ya no existe». No es deuda sin nombre: se retira
   * cuando el tablero confirme que nadie la llama.
   */
  @Get(['days/:date/ejecucion.pdf', 'days/:date/caja-general.pdf'])
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: 'Instrucción de ejecución (Tesorería y/o Caja General, según la cuenta de origen) — sólo tras autorizar.' })
  async ejecucionPdf(@Param('date') date: string, @Res() res: Response): Promise<void> {
    const buf = await this.docs.renderEjecucion(date);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="instruccion-ejecucion-${date}.pdf"`);
    res.end(buf);
  }

  @Post('days/:date/cerrar')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  closeLot(@Param('date') date: string, @Req() req: AuthedRequest) {
    return this.svc.closeLot(date, req.user?.username || 'sistema');
  }

  @Get('agreements')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  listAgreements(@Query('source') source: ObligationSource, @Query('obligation_id') obligationId: string) {
    return this.svc.listAgreements(source, obligationId);
  }

  @Post('agreements')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: 'Registra un acuerdo de negociación (responsable/contraparte/fecha-monto comprometido/permite parcialidad/evidencia).' })
  createAgreement(@Body() dto: CreateAgreementDto, @Req() req: AuthedRequest) {
    return this.svc.createAgreement(dto, req.user?.username || 'sistema');
  }
}
