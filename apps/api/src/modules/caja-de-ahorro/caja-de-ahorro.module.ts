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

@Module({
  controllers: [CajaDeAhorroController],
  providers: [CajaDeAhorroService],
  exports: [CajaDeAhorroService],
})
export class CajaDeAhorroModule {}
