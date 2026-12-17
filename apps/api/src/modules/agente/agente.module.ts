import { Module } from '@nestjs/common';
import { AgenteController } from './agente.controller';

/** `[PAS.2.1]` Pregúntale a la Suite: proxy al pod `agente` (ADR-137). Sin base de datos propia. */
@Module({ controllers: [AgenteController] })
export class AgenteModule {}
