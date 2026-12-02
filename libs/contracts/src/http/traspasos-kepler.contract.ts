import type { Deteccion, PiernaSuelta, TraspasoDetectado, TraspasoKepler } from '../finance/traspasos-entre-cuentas.contract';

/**
 * `[CB.96c]` — **La API de los traspasos entre cuentas propias que la Suite escribe en Kepler** (`finance/bank/traspasos`).
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md §3 C2. Ver = `FINANCE_BANK_VER`; confirmar =
 * `FINANCE_BANK_GESTIONAR` (el permiso con el que Bancos ya escribe; como las comisiones de CB.62.4, no una clave
 * nueva sin nadie que la tenga). La escritura la hace la pasada automática; la API sólo la muestra y confirma.
 */

/** El estado de un traspaso en la bitácora de la Suite (`finance.bank_transfer_kepler_writes.status`). */
export type EstadoEscrituraTraspaso = 'confirmado' | 'escribiendo' | 'escrito' | 'ligado' | 'rechazado' | 'en_duda' | 'apagado';

/** Lo que la Suite ya hizo con un traspaso: escribirlo, ligarlo, o que una persona lo confirmó. */
export interface EscrituraTraspasoDto {
  id: string;
  estado: EstadoEscrituraTraspaso;
  folio: string | null;
  poliza: number | null;
  tabla_poliza: string | null;
  /** Qué pasó, en llano. */
  nota: string | null;
  intentos: number;
  escrito_en: string | null;
  confirmado_por: string | null;
  confirmado_en: string | null;
  /** `true` si hay PDF de soporte (lo hay en cuanto la bitácora tiene el traspaso). */
  con_soporte: boolean;
}

export type TraspasoConEscrituraDto = TraspasoDetectado & { escritura: EscrituraTraspasoDto | null };

/** La configuración de la escritura, para que la pantalla diga si está encendida y qué falta, sin intentar escribir. */
export interface ConfiguracionEscrituraTraspasosDto {
  encendida: boolean;
  /** Lo que falta para encenderla (variables, plantilla). Vacío = encendida. */
  motivos: string[];
  /** Desde qué fecha barre la pasada (el 1 de enero del año en curso: `kdc126` es del año). */
  barre_desde: string;
}

/** `GET finance/bank/traspasos?date_from&date_to` */
export interface TraspasosKeplerDto {
  desde: string;
  hasta: string;
  configuracion: ConfiguracionEscrituraTraspasosDto;
  resumen: Deteccion['resumen'] & {
    /** Escritos por la Suite (en la bitácora), del rango. */
    escritos_por_la_suite: number;
    /** Esperando la siguiente pasada: falta en Kepler o confirmados, sin escribir aún. */
    por_escribir: number;
    rechazados: number;
  };
  traspasos: TraspasoConEscrituraDto[];
  sueltas: PiernaSuelta[];
  solo_en_kepler: (TraspasoKepler & { motivo: 'cuenta_sin_descarga' | 'sin_movimiento_en_el_banco' })[];
  /** Los meses que el libro no tiene, por cuenta (CB.98): subir su estado de cuenta cierra sus piernas sueltas. */
  meses_sin_banco: { cuenta: string; meses: string[] }[];
}

/** `POST finance/bank/traspasos/confirmar` — el cuerpo que manda la pantalla. */
export interface ConfirmarTraspasoBody {
  /** `TraspasoDetectado.clave`: `<salida>|<entrada>`. */
  clave: string;
  /** `TraspasoDetectado.fecha` (YYYY-MM-DD): acota la relectura del detector. */
  fecha: string;
}

export type ConfirmarTraspasoDto =
  | { ok: true; escritura: EscrituraTraspasoDto }
  | { ok: false; motivo: string };
