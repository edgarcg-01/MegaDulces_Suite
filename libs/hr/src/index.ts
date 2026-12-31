// Barrel de la lib de Recursos Humanos (Fase RH, ADR-084).
export * from './lib/attendance/ingest-batch';
export * from './lib/attendance/hr-ingest.guard';
export * from './lib/attendance/attendance-ingest.service';
export * from './lib/attendance/attendance-ingest.controller';
export * from './lib/attendance/attendance-agent.service';
export * from './lib/attendance/attendance-alerts.service';
export * from './lib/attendance/attendance-report.service';
export * from './lib/attendance/attendance-incidents.service';
export * from './lib/attendance/attendance-closures.service';
export * from './lib/attendance/attendance-schedules.service';
export * from './lib/attendance/attendance.controller';
export * from './lib/attendance/attendance-devices.service';
export * from './lib/attendance/attendance-devices.controller';
export * from './lib/attendance/logic/relojes';
export * from './lib/attendance/attendance-enrollments.service';
export * from './lib/talent/talent-candidates.service';
export * from './lib/talent/talent-jobs.service';
export * from './lib/talent/talent.controller';
export * from './lib/talent/talent-intake.service';
export * from './lib/talent/talent-public.controller';
export * from './lib/talent/talent-links.service';
export * from './lib/talent/bot/recruitment-bot.service';
export * from './lib/hr.module';
// Fase RH · frente NE — el periodo de nómina como llave (ADR-056: el primitivo vive en libs/).
export * from './lib/nomina/centro';
export * from './lib/nomina/periodo';
export * from './lib/nomina/recibo';
export * from './lib/nomina/sobre';
export * from './lib/nomina/entrega';
export * from './lib/nomina/puente-padrones';
export * from './lib/nomina/repo-de-nomina';
export * from './lib/nomina/cheques';
// Fase RH · frente NE — el costo de nómina por sucursal y área (`[NE.3.4]`).
export * from './lib/nomina/costo-de-nomina';
// [NE.4.2] la prenómina en sombra contra NomiPAQ.
export * from './lib/nomina/prenomina';
// Fase RH · frente CAH — la semana de caja de ahorro, derivada del recibo (ley 9: el acto vive en un solo lugar).
export * from './lib/caja-de-ahorro/semana-de-ahorro';
// Fase RH · frente CAH — deshacer una semana asentada reusando el reverso del libro (`[CAH.1.3]`).
export * from './lib/caja-de-ahorro/reverso-de-semana';
export * from './lib/caja-de-ahorro/estado-de-ahorrador';
// Fase RH · frente CAH — el PADRÓN: inscribir, dictar la cuota, suspender y dar de baja (`[CAH.1.0a-d]`).
export * from './lib/caja-de-ahorro/padron';
// Fase RH · frente CAH — cuánto lleva cada socio en el libro y sus tres controles (`[CAH.2.4]`).
export * from './lib/caja-de-ahorro/libro-del-ahorrador';
export * from './lib/caja-de-ahorro/envio-al-fondo';
export * from './lib/caja-de-ahorro/prestamo';
export * from './lib/caja-de-ahorro/reglas-del-prestamo';
export * from './lib/caja-de-ahorro/solicitud-de-prestamo';
export * from './lib/caja-de-ahorro/autorizacion-de-prestamo';
export * from './lib/caja-de-ahorro/entrega-de-prestamo';
export * from './lib/caja-de-ahorro/efectivo-de-prestamo';
export * from './lib/caja-de-ahorro/abonos-de-prestamo';
export * from './lib/caja-de-ahorro/baja-del-socio';
export * from './lib/caja-de-ahorro/cierre-de-ciclo';
export * from './lib/caja-de-ahorro/estado-de-cuenta-del-ahorrador';
// `[CAH.1.6]` La liga del estado de cuenta usa el MISMO token que «Mi semana» (ley 9: una pieza por acto).
export { crearToken, huellaToken, tenantDelToken } from './lib/attendance/attendance-firma-digital.service';
