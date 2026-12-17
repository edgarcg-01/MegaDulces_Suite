import { Module } from '@nestjs/common';
import { AnthropicService, ObjectStorageService } from '@megadulces/platform-core';
import { CustomerIdentityModule } from '../customer-identity/customer-identity.module';
import { NewCustomersKeplerModule } from '../new-customers-kepler/new-customers-kepler.module';
import { CustomerOnboardingController } from './customer-onboarding.controller';
import { CustomerOnboardingService } from './customer-onboarding.service';
import { KeplerClienteSinkAdapter } from './kepler-cliente-sink.adapter';
import { LectorDocumentoAltaService } from './ia/lector-documento-alta.service';

/**
 * `[ALC]` Alta de clientes. Reusa la liga de MCP.3.8 (`NewCustomersKeplerService.link`) para el
 * cliente `V-` del vendedor. TenantKnexService, TenantContextService y ScopeService son globales;
 * `ObjectStorageService` se declara aquí como en `commercial-replenishment`.
 * `[ALC.2.7]` `KeplerClienteSinkAdapter` escribe el alta en Kepler (apagado por default).
 * `[ALC.10.4]` `CustomerIdentityModule` es el avance del catálogo; entra por aquí porque comparte dominio y llave.
 * `[ALC.4]` `LectorDocumentoAltaService` lee fotos y capturas con IA sobre el transporte compartido
 * `AnthropicService` (infra hoja: cada módulo que lo usa lo declara en sus providers).
 */
@Module({
  imports: [NewCustomersKeplerModule, CustomerIdentityModule],
  controllers: [CustomerOnboardingController],
  providers: [CustomerOnboardingService, ObjectStorageService, KeplerClienteSinkAdapter, AnthropicService, LectorDocumentoAltaService],
})
export class CustomerOnboardingModule {}
