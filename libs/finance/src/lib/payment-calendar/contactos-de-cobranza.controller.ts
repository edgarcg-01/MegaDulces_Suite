import { Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { ContactosDelDia, ContactosGuardados, GuardarContactosDeCobranza } from '@megadulces/contracts/finance/contactos-de-cobranza';
import { ContactosDeCobranzaService } from './contactos-de-cobranza.service';

type ConUsuario = { user?: { username?: string; full_name?: string } };

/**
 * `[PGP.261]` **Los contactos de cobranza de los proveedores de un día de pago.** Las mismas llaves que el aviso
 * (`[PGP.194]`): verlos pide ver pagos; guardarlos, gestionarlos.
 */
@ApiTags('finance-payment-contacts')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/payment-contacts')
export class ContactosDeCobranzaController {
  constructor(private readonly svc: ContactosDeCobranzaService) {}

  @Get(':date')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_VER)
  @ApiOperation({ summary: '[PGP.261] Los proveedores con pago por transferencia ese día, con su contacto de cobranza y lo que propone Kepler.' })
  delDia(@Param('date') date: string): Promise<ContactosDelDia> {
    return this.svc.delDia(date);
  }

  @Put()
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: '[PGP.261] Guarda varios contactos de cobranza; cada proveedor se acepta o se rechaza por su cuenta.' })
  guardar(@Body() body: GuardarContactosDeCobranza, @Req() req: ConUsuario): Promise<ContactosGuardados> {
    return this.svc.guardar(body, req?.user?.full_name || req?.user?.username);
  }
}
