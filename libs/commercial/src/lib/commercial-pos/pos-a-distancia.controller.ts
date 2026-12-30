import { Body, Controller, Get, HttpCode, Injectable, Logger, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type {
  CambiarInterruptor, ContestarADistancia, InterruptorADistancia, PedirADistancia, ReporteADistancia, RespuestaContestar, RespuestaPedir, SolicitudEnCaja, SolicitudesDeCaja,
} from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { CANONICAL_PARAM, Permission, RequirePermissions, RolesGuard, ScopeService, TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import {
  anularSolicitud, contestarADistancia, interruptores, miSolicitud, pedirADistancia, prender, solicitudesPara, type PuedeEnSucursal,
} from './pos-a-distancia';
import { PosADistanciaAvisos } from './pos-a-distancia-avisos';
import { reporteADistancia } from './pos-a-distancia-reporte';
import { PosAutorizacionesService } from './pos-autorizaciones.controller';
import { periodoDeExcepciones } from './pos-excepciones.controller';

@Injectable()
export class PosADistanciaService {
  private readonly log = new Logger(PosADistanciaService.name);
  constructor(
    private readonly tk: TenantKnexService,
    private readonly ctx: TenantContextService,
    private readonly scope: ScopeService,
    private readonly autorizaciones: PosAutorizacionesService,
    private readonly avisos: PosADistanciaAvisos,
  ) {}

  private con() {
    const q = this.autorizaciones.yo();
    const puedeEn: PuedeEnSucursal = (suc) => this.autorizaciones.puedeEn(q.tenantId, suc);
    return { ...q, puedeEn };
  }

  async pedir(p: PedirADistancia): Promise<RespuestaPedir> {
    const suc = String(p?.warehouse_code ?? '').trim();
    await this.scope.assertCanRead('warehouse', suc);
    const a = this.con();
    const [r, aviso] = await this.tk.run(a.tenantId, async (trx) => {
      const s = await pedirADistancia(trx, { ...a, p: { ...p, warehouse_code: suc, device_id: p.device_id || null } });
      return [s, s.ok && this.avisos.toca(s.id) ? await this.avisos.leer(trx, a.tenantId, s.id, a.puedeEn) : null] as const;
    });
    if (r.ok && aviso) void this.avisos.mandar(r.id, aviso);
    return r;
  }

  async mia(id: string): Promise<SolicitudEnCaja> {
    const a = this.con();
    const [s, aviso] = await this.tk.run(a.tenantId, async (trx) => {
      const x = await miSolicitud(trx, { ...a, id });
      return [x, x?.estado === 'pendiente' && this.avisos.toca(x.id) ? await this.avisos.leer(trx, a.tenantId, x.id, a.puedeEn) : null] as const;
    });
    if (!s) throw new NotFoundException('Esa solicitud no existe.');
    if (aviso) void this.avisos.mandar(s.id, aviso);
    return s;
  }

  async anular(id: string): Promise<SolicitudEnCaja> {
    const a = this.con();
    const s = await this.tk.run(a.tenantId, (trx) => anularSolicitud(trx, { ...a, id }));
    if (!s) throw new NotFoundException('Esa solicitud no existe.');
    return s;
  }

  bandeja(): Promise<SolicitudesDeCaja> {
    const a = this.con();
    return this.tk.run(a.tenantId, (trx) => solicitudesPara(trx, a));
  }

  async contestar(id: string, b: ContestarADistancia): Promise<RespuestaContestar> {
    const a = this.con();
    const r = await this.tk.run(a.tenantId, (trx) => contestarADistancia(trx, { ...a, id, b }));
    if (!r.ok && (r.motivo === 'firma_mala' || r.motivo === 'no_te_toca' || r.motivo === 'misma_persona')) this.log.warn(`[PDV.DIS] respuesta rechazada (${r.motivo}) a la solicitud ${id} de ${a.username}`);
    return r;
  }

  async reporte(query: Record<string, unknown>): Promise<ReporteADistancia> {
    const periodo = periodoDeExcepciones(query['from'], query['to'], todayMx());
    const warehouse_codes = await this.scope.readParam(query, 'warehouse', 'commercial/pos/remote-approvals/report');
    const tenantId = this.ctx.requireTenantId();
    return { ...(await this.tk.run(tenantId, (trx) => reporteADistancia(trx, tenantId, { ...periodo, warehouse_codes }))), generated_at: new Date().toISOString() };
  }

  /** Las sucursales que la persona alcanza. Como en los límites de la gaveta, la llave decide el acto y el alcance de lectura, dónde. */
  async sucursales(): Promise<InterruptorADistancia[]> {
    const a = this.con();
    const sucs = (await this.scope.optionsFor(await this.scope.current(), 'warehouse')).map((o) => String(o.value));
    return this.tk.run(a.tenantId, (trx) => interruptores(trx, a.tenantId, sucs, a.puedeEn));
  }

  async cambiar(b: CambiarInterruptor): Promise<InterruptorADistancia> {
    const suc = String(b?.warehouse_code ?? '').trim();
    await this.scope.assertCanRead('warehouse', suc);
    const a = this.con();
    return this.tk.run(a.tenantId, async (trx) => {
      await prender(trx, { tenantId: a.tenantId, suc, enabled: b?.enabled, motivo: b?.motivo, quien: a.username });
      return (await interruptores(trx, a.tenantId, [suc], a.puedeEn))[0];
    });
  }
}

/**
 * `[PDV.DIS]` DL — Tres puertas (ley 8): pedir y anular es de la caja (`STORE_POS_LIBRO_SUBIR`); ver las solicitudes y
 * contestarlas, de quien autoriza (`STORE_POS_AUTORIZAR`); prenderlo o apagarlo, de quien fija las reglas de la gaveta
 * (`STORE_POS_LIMITE_FIJAR`). El reporte es de quien supervisa los arqueos (`RECONCILIATION_VER`), como las excepciones.
 */
@ApiTags('commercial-pos')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/pos/remote-approvals')
export class PosADistanciaController {
  constructor(private readonly service: PosADistanciaService) {}

  @Post()
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_LIBRO_SUBIR)
  @ApiOperation({ summary: 'Pedir una autorización a distancia', description: 'Le llega al jefe de la zona y, al minuto, a Dirección General. Vence en 5 minutos. Idempotente por id.' })
  pedir(@Body() p: PedirADistancia): Promise<RespuestaPedir> { return this.service.pedir(p); }

  @Get('inbox')
  @RequirePermissions(Permission.STORE_POS_AUTORIZAR)
  @ApiOperation({ summary: 'Las solicitudes de hoy que me tocan: las que esperan respuesta y las cerradas.' })
  bandeja(): Promise<SolicitudesDeCaja> { return this.service.bandeja(); }

  @Get('switches')
  @RequirePermissions(Permission.STORE_POS_LIMITE_FIJAR)
  @ApiOperation({ summary: 'En qué sucursales se autoriza a distancia, y a quién le llegarían las solicitudes.' })
  sucursales(): Promise<InterruptorADistancia[]> { return this.service.sucursales(); }

  @Post('switches')
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_LIMITE_FIJAR)
  @ApiOperation({ summary: 'Prender o apagar la autorización a distancia en una sucursal, con su motivo.' })
  cambiar(@Body() b: CambiarInterruptor): Promise<InterruptorADistancia> { return this.service.cambiar(b); }

  @Get('report')
  @RequirePermissions(Permission.RECONCILIATION_VER)
  @ApiQuery({ name: CANONICAL_PARAM.warehouse, required: false, description: 'Sucursal o CSV. Se recorta a tu alcance.' })
  @ApiQuery({ name: 'from', required: false, description: 'Desde (AAAA-MM-DD, México). Sin él, hoy.' })
  @ApiQuery({ name: 'to', required: false, description: 'Hasta (AAAA-MM-DD, inclusive). Sin él, el mismo día.' })
  @ApiOperation({ summary: 'Las autorizaciones a distancia del periodo, cotejadas con el libro de la caja, y los teléfonos registrados.' })
  reporte(@Query() query: Record<string, unknown>): Promise<ReporteADistancia> { return this.service.reporte(query); }

  @Get(':id')
  @RequirePermissions(Permission.STORE_POS_LIBRO_SUBIR)
  @ApiOperation({ summary: 'En qué va una solicitud propia.' })
  mia(@Param('id') id: string): Promise<SolicitudEnCaja> { return this.service.mia(id); }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_LIBRO_SUBIR)
  @ApiOperation({ summary: 'Anular una solicitud propia. Si ya la contestaron, devuelve esa respuesta.' })
  anular(@Param('id') id: string): Promise<SolicitudEnCaja> { return this.service.anular(id); }

  @Post(':id/answer')
  @HttpCode(200)
  @RequirePermissions(Permission.STORE_POS_AUTORIZAR)
  @ApiOperation({ summary: 'Autorizar o rechazar una solicitud, firmada con mi teléfono registrado.', description: 'Contesta 200 también cuando no se acepta, con el motivo.' })
  contestar(@Param('id') id: string, @Body() b: ContestarADistancia): Promise<RespuestaContestar> { return this.service.contestar(id, b); }
}
