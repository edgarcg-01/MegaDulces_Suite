/**
 * `[CAH.1.2]` — Módulo de caja de ahorro.
 *
 * Vive en `apps/api` y no en `libs/hr` ni en `libs/finance` porque el acto necesita las dos
 * mitades y los límites de Nx lo prohíben en las dos direcciones (`eslint.config.js`:
 * `scope:hr` → `hr|platform|shared`, `scope:finance` → `finance|platform|shared`, `scope:api` →
 * las dos). No es una excepción al límite: es dónde el límite lo pone.
 */
import { Module } from '@nestjs/common';
import { CajaDeAhorroController } from './caja-de-ahorro.controller';
import { CajaDeAhorroService } from './caja-de-ahorro.service';
import { CajaDeAhorroPrestamoController } from './caja-de-ahorro-prestamo.controller';
import { CajaDeAhorroPrestamoService } from './caja-de-ahorro-prestamo.service';
import { CajaDeAhorroPrestamoAutorizarService } from './caja-de-ahorro-prestamo-autorizar.service';
import { CajaDeAhorroPrestamoEntregarService } from './caja-de-ahorro-prestamo-entregar.service';
import { CajaDeAhorroPrestamoEfectivoService } from './caja-de-ahorro-prestamo-efectivo.service';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { CajaDeAhorroBajaController } from './caja-de-ahorro-baja.controller';
import { CajaDeAhorroBajaService } from './caja-de-ahorro-baja.service';
import { CajaDeAhorroCierreController } from './caja-de-ahorro-cierre.controller';
import { CajaDeAhorroCierreService } from './caja-de-ahorro-cierre.service';
import { CajaDeAhorroEstadoDeCuentaController, CajaDeAhorroEstadoDeCuentaPublicoController } from './caja-de-ahorro-estado-de-cuenta.controller';
import { CajaDeAhorroEstadoDeCuentaService } from './caja-de-ahorro-estado-de-cuenta.service';

@Module({
  controllers: [CajaDeAhorroController, CajaDeAhorroPrestamoController, CajaDeAhorroBajaController, CajaDeAhorroCierreController,
    CajaDeAhorroEstadoDeCuentaController, CajaDeAhorroEstadoDeCuentaPublicoController],
  providers: [CajaDeAhorroService, CajaDeAhorroPrestamoService, CajaDeAhorroPrestamoAutorizarService, CajaDeAhorroPrestamoEntregarService, CajaDeAhorroPrestamoEfectivoService,
    CajaDeAhorroPrestamoAbonosService, CajaDeAhorroBajaService, CajaDeAhorroCierreService, CajaDeAhorroEstadoDeCuentaService],
  exports: [CajaDeAhorroService],
})
export class CajaDeAhorroModule {}
