import { Module } from '@nestjs/common';
import { BuzonesAdminController } from './buzones-admin.controller';
import { BuzonesAdminService } from './buzones-admin.service';
import { RemitenteService } from './remitente.service';

/**
 * `[OBS.0.5]` — De qué buzón sale el correo de cada quien, y la pantalla para decirlo.
 *
 * Exporta también `RemitenteService` porque es la MISMA regla leída desde el otro lado: acá se
 * asigna, allá se resuelve al mandar. Que convivan en un módulo es lo que impide que la pantalla
 * y el enviador terminen con dos precedencias distintas.
 */
@Module({
  controllers: [BuzonesAdminController],
  providers: [BuzonesAdminService, RemitenteService],
  exports: [BuzonesAdminService, RemitenteService],
})
export class BuzonesAdminModule {}
