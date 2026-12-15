/**
 * `[NE.3.4]` R2 — **el costo de nómina por mes, sucursal y área**, y su recorrido hasta la persona,
 * la semana y el recibo. Lo arma `costoDeNomina` (`libs/hr/src/lib/nomina/costo-de-nomina.ts`) de
 * los movimientos de NomiPAQ (`contpaqi_ods.v_nomipaq_movimiento_periodo`) y del puente de RH
 * (`hr.payroll_department_map`, `hr.payroll_cost_concepts`).
 *
 * Decisiones (Edgar, 2026-12-15): D1 costo = percepciones + cuotas patronales; D2 la persona cuenta
 * en el departamento de su recibo de esa semana; D3 el puente es de RH y nace propuesto; D4 lo ven
 * Dirección y RH; D5 desde 2026.
 *
 * Dinero: **centavos de MXN enteros**, como el resto del frente de nómina (`hr-nomina.contract.ts`).
 * La nómina no lleva IVA. El servidor revienta antes de mandar un entero que no quepa exacto.
 */

/** De qué asignación sale la cifra. `sin_asignar` = el departamento no tiene vigencia en esa fecha. */
export type HrAsignacionCostoDto = 'confirmado' | 'propuesto' | 'sin_asignar';

/** Qué hace con el costo un concepto patronal; `null` = sin clasificar (no se sumó). */
export type HrClaseCostoDto = 'cuota_patronal' | 'subtotal' | 'no_es_costo' | null;

export interface HrEtiquetaCostoDto {
  codigo: string;
  /** Como lo nombra su catálogo (`v_erp_branch_catalog`, `identity.departments`). `null` si el código no está en él. */
  nombre: string | null;
}

export interface HrCeldaCostoDto {
  /** `YYYY-MM`, por la fecha de pago del movimiento. */
  mes: string;
  /** `null` = no se sabe a qué sucursal va. */
  sucursal: HrEtiquetaCostoDto | null;
  /** `null` = no se sabe a qué área va. */
  area: HrEtiquetaCostoDto | null;
  asignacion: HrAsignacionCostoDto;
  percepcionesCentavos: number;
  cuotasCentavos: number;
  totalCentavos: number;
  personas: number;
  /** Los departamentos del recibo que cayeron aquí, tal cual los escribe NomiPAQ. */
  departamentos: string[];
  /** Personas ubicadas con su departamento de HOY porque esa semana no hubo recibo. */
  personasSinRecibo: number;
}

export interface HrConceptoAparteDto {
  numero: number;
  nombre: string;
  clase: HrClaseCostoDto;
  importeCentavos: number;
}

export interface HrCostoNominaDto {
  /** El rango pedido, `YYYY-MM` las dos puntas. */
  desde: string;
  hasta: string;
  /** Los meses con movimientos desde `HR_COSTO_DESDE`, del más reciente al más viejo. */
  meses: string[];
  celdas: HrCeldaCostoDto[];
  totales: { percepcionesCentavos: number; cuotasCentavos: number; totalCentavos: number; personas: number };
  /** ⭐ Lo que NO entró al costo, con su porqué. */
  aparte: HrConceptoAparteDto[];
  avisos: {
    /** Alguna cifra sale de una asignación que RH no ha confirmado. */
    usaPropuestas: boolean;
    /** Algún concepto patronal no está clasificado: el total está incompleto. */
    hayConceptosSinClasificar: boolean;
    /** Cuánto del total no tiene área, y cuánto no tiene sucursal. */
    sinAreaCentavos: number;
    sinSucursalCentavos: number;
  };
  fuentes: {
    /** La última fecha de pago afectada en NomiPAQ: de ahí para atrás está todo. */
    nomipaqHasta: string | null;
    /** El repositorio del recibo timbrado del que sale el departamento de cada semana. */
    repoRecibo: string;
  };
}

export interface HrSemanaCostoPersonaDto {
  /** Fecha de pago, o fin del periodo si NomiPAQ no la guardó. */
  fecha: string;
  departamento: string | null;
  /** `recibo` = el de esa semana; `actual` = no hubo recibo y se usó el de hoy. */
  origenDepartamento: 'recibo' | 'actual';
  percepcionesCentavos: number;
  cuotasCentavos: number;
  totalCentavos: number;
  /** Los recibos timbrados de esa semana (`guiddocument`); vacío si no hubo. */
  recibos: string[];
}

export interface HrPersonaCostoDto {
  codigo: string;
  /** Nombre del padrón de nómina; `null` si no está. */
  nombre: string | null;
  percepcionesCentavos: number;
  cuotasCentavos: number;
  totalCentavos: number;
  semanas: HrSemanaCostoPersonaDto[];
}

export interface HrPersonasCostoDto {
  mes: string;
  sucursal: HrEtiquetaCostoDto | null;
  area: HrEtiquetaCostoDto | null;
  asignacion: HrAsignacionCostoDto;
  /** Debe dar lo mismo que la celda del tablero: es la misma cuenta. */
  totalCentavos: number;
  personas: HrPersonaCostoDto[];
}
