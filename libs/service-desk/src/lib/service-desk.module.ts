import { Module } from '@nestjs/common';
import { BITACORA_PORT } from '@megadulces/contracts';
import { CloudinaryModule, RemitenteService, SpeechToTextService } from '@megadulces/platform-core';
import { ServiceDeskActorsService } from './actors.service';
import { ServiceDeskAgentsService } from './agents.service';
import { ServiceDeskAttachmentsService } from './attachments.service';
import { ServiceDeskDictationService } from './dictado.service';
import { ServiceDeskConfigService } from './service-desk-config.service';
import { ServiceDeskConfigAdminService } from './config-admin.service';
import { NullBitacoraAdapter } from './null-bitacora.adapter';
import { ServiceDeskNotificationsService } from './notifications.service';
import { ServiceDeskPreferencesService } from './preferences.service';
import { ServiceDeskQueueMembersService } from './queue-members.service';
import { ServiceDeskController } from './service-desk.controller';
import { ServiceDeskRequestsService } from './requests.service';
import { ServiceDeskReportsService } from './reports.service';
import { ServiceDeskRequestersService } from './requesters.service';
import { ServiceDeskRoutingService } from './routing.service';
import { ServiceDeskSlaService } from './sla.service';

/**
 * Fase MS — Mesa de Servicio (ADR-081). Tickets de soporte para toda la suite: cualquiera reporta, quien
 * atiende trabaja desde una bandeja priorizada, y cada ticket es a la vez una TAREA de su asignado.
 *
 * `CloudinaryModule` es el que exporta `ObjectStorageService` (el bucket privado de los adjuntos); no abre
 * ningún servicio de Cloudinary para esta fase.
 */
@Module({
  imports: [CloudinaryModule],
  controllers: [ServiceDeskController],
  providers: [
    ServiceDeskConfigService,
    ServiceDeskAttachmentsService,
    // `[MS.DICTADO]` audio → texto de la descripción (proveedor compartido de platform-core; no en áreas confidenciales).
    ServiceDeskDictationService,
    SpeechToTextService,
    ServiceDeskActorsService,
    ServiceDeskAgentsService,
    ServiceDeskNotificationsService,
    // [OBS.0.3] De que buzon sale un aviso por correo: el del area de quien lo provoco.
    RemitenteService,
    ServiceDeskPreferencesService,
    ServiceDeskQueueMembersService,
    ServiceDeskConfigAdminService,
    ServiceDeskRoutingService,
    ServiceDeskReportsService,
    ServiceDeskRequestersService,
    ServiceDeskRequestsService,
    ServiceDeskSlaService,
    // Preparado, no ejecutado (P5): hasta unificar con task, el espejo hacia la Bitácora es un no-op.
    // Unificar = escribir un adaptador y cambiar ESTE binding; `RequestsService` no se reabre.
    { provide: BITACORA_PORT, useClass: NullBitacoraAdapter },
  ],
  exports: [ServiceDeskRequestsService, ServiceDeskConfigService, ServiceDeskSlaService],
})
export class ServiceDeskModule {}
