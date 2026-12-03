import { BadRequestException, Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { RequestConCabeceras } from '@megadulces/platform-core';
// `import type`: con `emitDecoratorMetadata` + `isolatedModules`, un tipo en la firma de un método decorado entra así (TS1272).
import type { DecisionPedidoBody, PedidoAutorizadoSolo, ResultadoDecisionPedido } from '@megadulces/contracts';
import { AutorizacionDecisionService } from './autorizacion-decision.service';
import { AvisoAutorizacionAutomaticaService } from './aviso-autorizacion-automatica.service';

interface AuthedRequest extends RequestConCabeceras { user?: { username?: string } }

/**
 * `[GP.A.2]` La decisión de Crédito y cobranza sobre un pedido TELEMARK (autorizar, regresar, rechazar o pasar a
 * Dirección General). La bandeja se lee en `GET /api/finance/receivables/autorizacion-pedidos`; esto escribe, con su
 * propia llave y un prefijo propio para no competir con `:sucursal/:cliente` de `CustomerLedgerController`.
 */
@ApiTags('finance-autorizacion-pedidos')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/autorizacion-pedidos')
export class AutorizacionPedidosController {
  constructor(
    private readonly svc: AutorizacionDecisionService,
    private readonly aviso: AvisoAutorizacionAutomaticaService,
  ) {}

  /**
   * `[GP.A.3.c]` Los pedidos que la Suite autorizó **sola** y que nadie de Crédito y cobranza ha
   * acusado todavía. ⭐ Es el canal **principal** del aviso, no el de respaldo: medido el 2026-12-03,
   * 12 de las 14 personas que pueden autorizar no tienen correo capturado, así que un aviso que sólo
   * fuera por correo entregaría cero justo a quien le toca.
   */
  @Get('automaticos')
  @RequirePermissions(Permission.FINANCE_PEDIDOS_AUTORIZAR)
  @ApiOperation({ summary: '[GP.A.3.c] Pedidos autorizados automáticamente que Crédito y cobranza todavía no acusó.' })
  automaticos(): Promise<PedidoAutorizadoSolo[]> {
    return this.aviso.sinVer();
  }

  /**
   * El acuse: «ya los miré». Marca todo lo pendiente de esa persona, no un renglón —el acuse es de la
   * tanda—, salvo que manden `ids` explícitos.
   */
  @Post('automaticos/visto')
  @RequirePermissions(Permission.FINANCE_PEDIDOS_AUTORIZAR)
  @ApiOperation({ summary: '[GP.A.3.c] Acusa los avisos de pedidos autorizados solos.' })
  visto(@Body() body: { ids?: string[] } | undefined, @Req() req: AuthedRequest): Promise<{ vistos: number }> {
    const usuario = req.user?.username;
    if (!usuario) throw new BadRequestException('No sé quién acusa: vuelve a iniciar sesión.');
    const ids = Array.isArray(body?.ids) ? body.ids.map(String).filter(Boolean) : undefined;
    return this.aviso.marcarVisto(usuario, ids);
  }

  @Post(':sucursal/:serie/:folio')
  @RequirePermissions(Permission.FINANCE_PEDIDOS_AUTORIZAR)
  @ApiOperation({ summary: '[GP.A.2] Autoriza, regresa, rechaza o pasa a Dirección un pedido TELEMARK; autorizar y regresar escriben kdm1.c11 en Kepler.' })
  decidir(
    @Param('sucursal') sucursal: string, @Param('serie') serie: string, @Param('folio') folio: string,
    @Body() body: DecisionPedidoBody, @Req() req: AuthedRequest,
  ): Promise<ResultadoDecisionPedido> {
    return this.svc.decidir(sucursal, serie, folio, body, req.user?.username);
  }
}
