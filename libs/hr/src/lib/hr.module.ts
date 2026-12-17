import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AnthropicService, CloudinaryModule, PgListenService, SpeechToTextService, jwtVerifyOptions, requireJwtSecret } from '@megadulces/platform-core';
import { HrRelojesAvisosService } from './attendance/avisos-relojes';
import { HrExpedientePersonaController } from './expediente/expediente-persona.controller';
import { HrExpedientePersonaService } from './expediente/expediente-persona.service';
import { HrAttendanceIngestController, HrAttendanceMtCompatController } from './attendance/attendance-ingest.controller';
import { HrAttendanceDevicesController } from './attendance/attendance-devices.controller';
import { HrAttendanceDevicesService } from './attendance/attendance-devices.service';
import { HrAttendanceEnrollmentsController } from './attendance/attendance-enrollments.controller';
import { HrAttendanceEnrollmentsService } from './attendance/attendance-enrollments.service';
import { HrAttendanceIngestService } from './attendance/attendance-ingest.service';
import { HrIngestGuard } from './attendance/hr-ingest.guard';
import { HrAttendanceController } from './attendance/attendance.controller';
import { HrAttendanceAgentService } from './attendance/attendance-agent.service';
import { HrAttendanceAlertsService } from './attendance/attendance-alerts.service';
import { HrAttendanceReportService } from './attendance/attendance-report.service';
import { HrAttendanceIncidentsService } from './attendance/attendance-incidents.service';
import { HrAttendanceClosuresService } from './attendance/attendance-closures.service';
import { HrAttendanceSignoffsService } from './attendance/attendance-signoffs.service';
import { HrAttendanceSignoffsController } from './attendance/attendance-signoffs.controller';
import { HrAttendanceRegistroService } from './attendance/attendance-registro.service';
import { HrAttendanceRegistroController } from './attendance/attendance-registro.controller';
import { HrAttendanceCumplimientoService } from './attendance/attendance-cumplimiento.service';
import { HrAttendanceCumplimientoController } from './attendance/attendance-cumplimiento.controller';
import { HrAttendanceFirmaDigitalService } from './attendance/attendance-firma-digital.service';
import { HrAttendanceFirmaDigitalController } from './attendance/attendance-firma-digital.controller';
import { HrAttendanceFirmaPublicaController } from './attendance/attendance-firma-publica.controller';
import { HrAttendanceSchedulesService } from './attendance/attendance-schedules.service';
// `[NE.2.3]` El puente entre el padrón de nómina y el de la Suite: quien escribe
// `hr.person_aliases` es la APLICACIÓN (la única con `INSERT`), no un script.
import { HrNominaController } from './nomina/nomina.controller';
import { HrNominaColaService } from './nomina/nomina-cola.service';
import { HrNominaChequesService } from './nomina/nomina-cheques.service';
import { HrNominaCostoService } from './nomina/nomina-costo.service';
import { HrNominaPeriodosService } from './nomina/nomina-periodos.service';
import { HrNominaPuenteService } from './nomina/nomina-puente.service';
import { HrNominaPrenominaService } from './nomina/nomina-prenomina.service';
import { HrNominaSueldosService } from './nomina/nomina-sueldos.service';
import { HrNominaMapaService } from './nomina/nomina-mapa.service';
import { HrTalentController } from './talent/talent.controller';
import { HrTalentCandidatesService } from './talent/talent-candidates.service';
import { HrTalentJobsService } from './talent/talent-jobs.service';
import { HrTalentIntakeService } from './talent/talent-intake.service';
import { HrTalentPublicController } from './talent/talent-public.controller';
import { HrTalentLinksService } from './talent/talent-links.service';
import { HrTalentHoyService } from './talent/talent-hoy.service';
import { HrRecruitmentBotService } from './talent/bot/recruitment-bot.service';
import { HrRecruitmentInterpreterService } from './talent/bot/interprete-registro.service';
import { HrCvValidatorService } from './talent/bot/validar-cv.service';
import { HrDocumentClassifierService } from './talent/bot/clasificar-documento.service';
import { HrDocumentRequestService } from './talent/bot/pedir-documentos.service';

/**
 * Fase RH (ADR-084) — Recursos Humanos dentro de la Suite.
 *
 *   · `[RH.1.2]` la entrada de checadas de los relojes (máquina a máquina, por llave, también con
 *     las rutas del agente de Mega Talento) y la administración de los relojes y sus órdenes;
 *   · `[RH.1.5]` horarios deducidos, la asistencia por persona y el agente de alertas (`@Cron`
 *     en el worker, apagado hasta el corte: `ENABLE_HR_ATTENDANCE_AGENT`);
 *   · `[RH.1.6]` incidencias (6 estados, separación de funciones) y el cierre semanal;
 *   · `[RH.2.2]` reclutamiento: candidatos (etapas, eventos, marcas, papelera, fusión) y vacantes;
 *   · `[RH.2.4]` la bolsa de trabajo pública (vacantes y postulación, con las reglas de `logic/postulacion.ts`).
 *
 * Las pantallas son `[RH.1.7]`. Las claves `HR_*` gatean la API desde ya y se reparten con ellas.
 */
@Module({
  // `CloudinaryModule` exporta `ObjectStorageService`: el bucket PRIVADO de los expedientes de reclutamiento.
  // `JwtModule` local para las LIGAS de candidatos, con un secreto DERIVADO: una liga nunca vale como sesión de
  // usuario ni una sesión como liga, aunque las dos sean JWT (ver `talent-links.service.ts`).
  imports: [
    CloudinaryModule,
    JwtModule.register({
      secret: `${requireJwtSecret()}:talent-link`,
      signOptions: { algorithm: 'HS256' },
      verifyOptions: jwtVerifyOptions,
    }),
  ],
  controllers: [HrAttendanceIngestController, HrAttendanceMtCompatController, HrAttendanceController, HrAttendanceSignoffsController, HrAttendanceRegistroController, HrAttendanceCumplimientoController, HrAttendanceFirmaDigitalController, HrAttendanceFirmaPublicaController, HrAttendanceDevicesController, HrAttendanceEnrollmentsController, HrTalentController, HrTalentPublicController, HrNominaController, HrExpedientePersonaController],
  providers: [
    HrAttendanceIngestService, HrIngestGuard,
    // `[RH.1.3]` Los avisos al lector de relojes (SSE). `PgListenService` NO es global (cada módulo que escucha lo pone
    // en sus providers, como `CajaRealtimeModule`): una conexión dedicada de LISTEN por pod de API.
    PgListenService, HrRelojesAvisosService,
    HrAttendanceAgentService, HrAttendanceAlertsService, HrAttendanceReportService,
    HrAttendanceIncidentsService, HrAttendanceClosuresService, HrAttendanceSignoffsService, HrAttendanceRegistroService, HrAttendanceCumplimientoService, HrAttendanceFirmaDigitalService, HrAttendanceSchedulesService, HrAttendanceDevicesService, HrAttendanceEnrollmentsService,
    HrTalentCandidatesService, HrTalentJobsService, HrTalentIntakeService, HrTalentLinksService, HrRecruitmentBotService, HrTalentHoyService,
    // `[RH.3.2.1]` la IA del registro por WhatsApp, sobre el cliente compartido de Anthropic (infra leaf: cada módulo
    // que lo usa lo pone en sus providers). Sin `ANTHROPIC_API_KEY` no consulta nada y el registro sigue igual.
    AnthropicService, HrRecruitmentInterpreterService,
    // `[RH.3.3.1]` las notas de voz del registro (Groq Whisper compartido). Sin `GROQ_API_KEY` se le pide que escriba.
    SpeechToTextService,
    // `[RH.3.3.2]` revisa con visión que el CV lo sea (sin clave, acepta y marca para revisión).
    HrCvValidatorService,
    HrDocumentClassifierService,
    HrDocumentRequestService,
    // `[NE.2.3]` puente de padrones de nómina · `[NE.2.2]` el periodo, derivado de ContPAQi ·
    // `[NE.2.5]` la cola de los que no ligaron.
    // ⚠️ Los TRES van acá: `HrNominaController` inyecta los tres. Sin uno, Nest no arranca (#414).
    HrNominaPuenteService, HrNominaPeriodosService, HrNominaColaService, HrNominaChequesService, HrNominaCostoService,
    // `[NE.4.2]` la prenómina en sombra contra NomiPAQ (sólo lee) y el mapa de claves que RH confirma.
    HrNominaPrenominaService, HrNominaMapaService,
    // `[NE.4.4]` el sueldo pactado con vigencia. Va con el controlador de nómina, que lo inyecta (#414).
    HrNominaSueldosService,
    // `[AU.45]` El expediente de una persona (ficha de Personas). Va con su controlador: sin él, Nest no arranca (#414).
    HrExpedientePersonaService,
  ],
  // `[RH.3.1]` HrRecruitmentBotService se exporta para el binding de RECRUITMENT_BOT_PORT (composition root).
  exports: [HrAttendanceIngestService, HrAttendanceReportService, HrRecruitmentBotService],
})
export class HrModule {}
