import { Module } from '@nestjs/common';
import { IdentityProgressController } from './identity-progress.controller';
import { IdentityProgressService } from './identity-progress.service';

/** `[ALC.10.4]` La identidad del catálogo de clientes: cuánto falta para que quede ordenado. */
@Module({
  controllers: [IdentityProgressController],
  providers: [IdentityProgressService],
})
export class CustomerIdentityModule {}
