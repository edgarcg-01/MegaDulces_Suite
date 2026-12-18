/**
 * `[NE.4.4]` R4 — **el sueldo pactado**: lo pactado a la semana, antes de impuestos y deducciones de
 * nómina, repartido entre banco y efectivo, con vigencia. Todo va detrás de `HR_SUELDO_GESTIONAR`.
 *
 * El dinero viaja en centavos como TEXTO (`…Minor`): es `bigint` en la base y un `number` de JS
 * pierde exactitud arriba de 2^53. MXN, base «pactado semanal, antes de impuestos» (ley 2).
 */

/** Los importes de un sueldo, en centavos (texto). */
export interface HrImportesSueldoDto {
  weeklyPayMinor: string;
  baseMinor: string;
  pantryMinor: string;
  punctualityMinor: string;
  attendanceMinor: string;
  /** `[NE.4.4]` R4c — la parte por banco (el bruto fiscal de NomiPAQ). El efectivo es pactado − banco. */
  bankMinor: string;
}

/** Un tramo de sueldo con su vigencia. */
export interface HrTramoSueldoDto extends HrImportesSueldoDto {
  id: string;
  validFrom: string;
  /** `null` = sigue vigente. */
  validTo: string | null;
  endedNote: string | null;
  authority: string;
  /** De dónde salió: la carga única del Access o un cambio en la Suite. */
  source: 'access' | 'suite';
  createdAt: string;
}

/** Una persona con su sueldo vigente. */
export interface HrSueldoVigenteDto extends HrTramoSueldoDto {
  userId: string;
  nombre: string;
}

/** Un sueldo que llegó del Access y todavía no tiene persona en la Suite. */
export interface HrSueldoSinPersonaDto extends HrImportesSueldoDto {
  id: string;
  accessCode: string;
  accessName: string | null;
  validFrom: string;
}

export interface HrSueldosDto {
  /** Hoy en la zona del negocio: la fecha contra la que se calcula lo vigente. */
  al: string;
  vigentes: HrSueldoVigenteDto[];
  sinPersona: HrSueldoSinPersonaDto[];
  resumen: {
    conSueldo: number;
    sinPersona: number;
    /** Suma de lo que se paga a la semana entre quienes tienen sueldo vigente, en centavos. */
    semanalMinor: string;
  };
}

export interface HrHistoriaSueldoDto {
  userId: string;
  nombre: string;
  tramos: HrTramoSueldoDto[];
}

/** Cambiar (o dar por primera vez) el sueldo de una persona desde una fecha. */
export interface HrCambiaSueldoDto extends HrImportesSueldoDto {
  desde: string;
  /** Quién decidió este sueldo (Dirección, RH…). */
  autoridad: string;
  /** La pantalla manda uno por intento: repetir la llamada no abre dos sueldos. */
  idempotencyKey: string;
}

/** Ligar con su persona un sueldo que llegó del Access sin ella. */
export interface HrLigaSueldoDto {
  userId: string;
}

export interface HrResultadoSueldoDto {
  tramo: HrTramoSueldoDto;
  /** El tramo que se cerró para abrir éste, si había uno. */
  cerrado: { id: string; validTo: string } | null;
  /** `true` si la llamada ya se había hecho con esta llave y no se escribió nada nuevo. */
  repetida: boolean;
}
