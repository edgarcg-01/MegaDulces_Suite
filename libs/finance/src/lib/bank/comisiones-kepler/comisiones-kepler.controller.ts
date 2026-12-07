import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, Permission } from '@megadulces/platform-core';
import { ComisionesKeplerService } from './comisiones-kepler.service';

/**
 * `[CB.62]` Las comisiones de la terminal: de la descarga del banco a Kepler. Controlador propio para no tocar la
 * firma inyectada de los demás (#414).
 *
 * ⛔⛔ **`[CB.62.41]` (D6, Edgar 2026-12-07: *«que todo sea 100 % automático»*): este controlador SÓLO LEE.**
 * Hasta hoy tenía dos endpoints que escribían en el ERP —`POST generar` y `POST terminar-finanzas`— y los dos
 * se retiraron. No se apagaron detrás de una bandera: **se fueron**. Las razones, en orden:
 *
 *   1. **No agregaban capacidad.** Los dos corrían exactamente lo que el oyente de la conciliación ya corre
 *      con cada descarga del banco (`ENABLE_COMISIONES_AUTO`, `ENABLE_COMISIONES_TERMINAR_AUTO`, encendidos en
 *      `ops/k3s/42-worker.deployment.yaml`). Medido en prod el 2026-12-07 10:01, con los dos motores vivos:
 *      `0/13 escritos` y `0/34 terminados`. Apretar el botón habría corrido lo mismo y escrito lo mismo: nada.
 *   2. **El permiso no se podía quitar.** Los guardaba `FINANCE_BANK_GESTIONAR`, que gobierna 41 usos en 8
 *      controladores de Bancos: quitársela a alguien apaga el módulo entero. Lo que se retira es la
 *      **capacidad**, no la llave.
 *   3. **D3: «Finanzas ya no se encarga de esto, sólo observa»** (Edgar, 2026-12-04). Un endpoint vivo detrás
 *      de un botón escondido conserva justo lo que D3 quita, y se vuelve a encender el día que alguien
 *      tenga prisa.
 *
 * ⭐ **El rescate manual no desaparece, cambia de puerta**: `ComisionesKeplerEscritorService` sigue entero y lo
 * ejercen el oyente, el ensayo de `ops/prod/ensayo-comisiones-kepler/` y la sombra. Lo que ya no existe es una
 * puerta HTTP que una pantalla pueda apretar.
 *
 * - **Leer** la propuesta: `FINANCE_BANK_VER`, el mismo que ver Bancos.
 */
@ApiTags('finance-bank')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/bank/comisiones-kepler')
export class ComisionesKeplerController {
  constructor(private readonly svc: ComisionesKeplerService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CB.62] Qué comisiones de la descarga del banco irían a Kepler: listas, ya capturadas a mano (no se escriben) y por revisar, con su porqué. Trae además el latido del motor que las escribe solo. Sólo lee.' })
  propuesta(@Query('dias') dias?: string): ReturnType<ComisionesKeplerService['propuesta']> {
    return this.svc.propuesta(dias ? Number(dias) : undefined);
  }
}
