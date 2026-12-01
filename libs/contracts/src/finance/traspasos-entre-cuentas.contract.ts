/**
 * `[CB.93]`–`[CB.99]` **Los traspasos entre cuentas propias: la forma compartida del detector, la API y la pantalla.**
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md. El detector vive en
 * `libs/finance/src/lib/bank/traspasos-entre-cuentas/detector.ts` y usa ESTOS tipos (ADR-056: una forma, no dos).
 */

/** La evidencia de un par, en palabras que la pantalla y el PDF de soporte pueden decir. */
export type Evidencia =
  /** La salida nombra la cuenta destino (CLABE o número). */
  | 'salida_nombra_cuenta'
  /** La entrada nombra la cuenta origen (CLABE, número o la cuenta de la contraparte). */
  | 'entrada_nombra_cuenta'
  /** La salida sólo nombra el BANCO destino («TRASPASO A BB»). */
  | 'salida_nombra_banco'
  /** La entrada sólo nombra el BANCO origen («TRASPASO DE BTE»). */
  | 'entrada_nombra_banco'
  /** Las dos piernas comparten una llave del banco (rastreo, folio, referencia). */
  | 'llave_compartida'
  /** Tesorería marcó las dos piernas como traspaso en su libro (`TE` / `TI`). */
  | 'marcado_por_tesoreria';

/** Lo que cada evidencia dice, en llano: la pantalla y el PDF la muestran así. */
export const EVIDENCIA_EN_PALABRAS: Readonly<Record<Evidencia, string>> = {
  salida_nombra_cuenta: 'la salida nombra la cuenta destino',
  entrada_nombra_cuenta: 'la entrada nombra la cuenta de origen',
  salida_nombra_banco: 'la salida sólo dice el banco destino',
  entrada_nombra_banco: 'la entrada sólo dice el banco de origen',
  llave_compartida: 'las dos traen la misma clave de rastreo o referencia',
  marcado_por_tesoreria: 'Tesorería marcó las dos como traspaso',
};

/**
 * `[CB.99]` ¿La evidencia alcanza para que la Suite lo escriba SOLA? Nombrar la cuenta (en cualquiera de las dos piernas)
 * o compartir una llave del banco. Medido en los meses de 2026 que Kepler tiene completos: con eso, 1,020 de 1,039 pares
 * tienen su `N-A-26` con las mismas cuentas; con sólo el banco nombrado, 7 de 9; con sólo la marca de Tesorería, 3 de 12
 * (y el placebo de +7 días fabrica 8 por cada 82).
 */
export const EVIDENCIA_PARA_ESCRIBIR: readonly Evidencia[] = ['salida_nombra_cuenta', 'entrada_nombra_cuenta', 'llave_compartida'];
export const alcanzaParaEscribir = (evidencias: readonly Evidencia[]): boolean =>
  evidencias.some((e) => EVIDENCIA_PARA_ESCRIBIR.includes(e));

export type EstadoTraspasoEntreCuentas =
  /** Kepler ya lo tiene: se liga, no se escribe. */
  | 'en_kepler'
  /** El banco lo movió, las dos piernas se reconocen entre sí, y Kepler no lo tiene: la Suite lo escribe sola. */
  | 'falta_en_kepler'
  /**
   * La evidencia no alcanza para escribirlo solo (`alcanzaParaEscribir`): sólo importe y día, sólo el banco nombrado o
   * sólo la marca de Tesorería. Una persona lo confirma con un clic.
   */
  | 'por_confirmar'
  /** Una de las dos cuentas no tiene clave de tesorería en Kepler (`kdb1`): no hay dónde escribirlo. */
  | 'cuenta_sin_kepler'
  /**
   * `[CB.99]` Kepler tiene un `N-A-26` suelto del mismo importe, a ±3 días, con UNA de las dos cuentas distinta. Casi
   * seguro un tecleo equivocado en Kepler; escribir el del banco dejaría el dinero movido dos veces. Se corrige en Kepler.
   * Medido: 3 en todo 2026.
   */
  | 'kepler_con_otra_cuenta';

/** Una pierna de un traspaso: la cuenta y el renglón del banco tal como llegó (la evidencia del PDF de soporte). */
export interface PiernaDetectada {
  cuenta_id: string;
  etiqueta: string;
  clave_kepler: string | null;
  renglon_id: string;
  concepto: string | null;
  hora: string | null;
  /** `[CB.96b]` Lo demás del renglón, para la evidencia congelada. Opcional: el armador y el escritor no lo usan. */
  fecha?: string;
  referencia?: string | null;
  rastreo?: string | null;
  contraparte?: string | null;
  fuente?: 'descarga' | 'libro';
}

export interface TraspasoDetectado {
  /** La llave estable del traspaso: los ids de sus dos renglones del banco. */
  clave: string;
  fecha: string;
  origen: PiernaDetectada;
  destino: PiernaDetectada;
  importe: number;
  /** Días entre la salida y la entrada (0 o 1). */
  dias: number;
  /** 0 = sólo importe y día; 1–3 = cuántas piernas nombran a la otra + 1 si comparten llave. */
  evidencia: number;
  llave: boolean;
  /** `[CB.99]` La evidencia en detalle. ⚠️ Nombrar el banco acota pero no distingue entre cuentas del mismo banco. */
  evidencias: Evidencia[];
  /** `[CB.99]` De dónde salieron las dos piernas. */
  fuente: 'descarga' | 'libro' | 'mixta';
  estado: EstadoTraspasoEntreCuentas;
  /** El documento de Kepler cuando `en_kepler`. */
  kepler: { sucursal: string; folio: string; fecha: string; capturado: string | null; dias_de_atraso: number | null } | null;
  /** `[CB.99]` Cuando `kepler_con_otra_cuenta`: el `N-A-26` suelto que se le parece, con la cuenta que no coincide. */
  kepler_distinto?: { sucursal: string; folio: string; fecha: string; origen: string; destino: string | null } | null;
}

export type MotivoSuelta =
  /** Entra y sale a la vez, o ninguna: no es una pierna. */
  | 'importe_invalido'
  | 'fecha_fuera_del_estado'
  /** Dos contrapartes posibles que cambian el documento, sin evidencia para elegir. */
  | 'ambigua'
  | 'salida_sin_entrada'
  | 'entrada_sin_salida'
  /** La otra cuenta que el renglón nombra no tiene movimientos en la Suite ese día: la pareja existe, la Suite no la ve. */
  | 'otra_cuenta_sin_descarga'
  /** Un SPEI que el banco regresó a la misma cuenta. */
  | 'devuelta';

/** Una pierna sin pareja. Si Kepler tiene un traspaso que la explica, se dice. */
export interface PiernaSuelta {
  renglon_id: string;
  cuenta_id: string;
  etiqueta: string;
  fecha: string;
  importe: number;
  sentido: 'sale' | 'entra';
  concepto: string | null;
  motivo: MotivoSuelta;
  detalle: string;
  /** Las cuentas propias que nombra (etiquetas). */
  nombra: string[];
  kepler: { sucursal: string; folio: string } | null;
}

/** Un `N-A-26` de Kepler, ya con sus dos cuentas en clave de tesorería. */
export interface TraspasoKepler {
  sucursal: string;
  folio: string;
  /** `YYYY-MM-DD`: la fecha del documento (`kdm1.c9`), la del banco. */
  fecha: string;
  /** `YYYY-MM-DD`: el día que se tecleó (`kdm1.c68`). */
  capturado: string | null;
  origen: string;
  destino: string | null;
  importe: number;
}

export interface ResumenTraspasos {
  renglones_leidos: number;
  piernas: number;
  /**
   * Renglones que entraron sólo por la forma genérica del banco («TRANSFERENCIA ENLACE», «RETIRO DE RECURSOS»), sin
   * pareja y sin Kepler que los explique: no se reportan como traspaso suelto (son pagos o cobros), pero se cuentan.
   */
  genericas_sin_pareja: number;
  traspasos: number;
  en_kepler: number;
  falta_en_kepler: number;
  importe_falta_en_kepler: number;
  por_confirmar: number;
  /** `[CB.99]` Lo que Kepler tiene con una cuenta distinta: se corrige en Kepler, no se escribe. */
  kepler_con_otra_cuenta: number;
  sueltas: number;
  devueltas: number;
  solo_en_kepler: number;
  /** Días entre el banco y el día que se tecleó en Kepler, de los que Kepler tiene. `null` sin ninguno. */
  atraso_mediano: number | null;
}

export interface Deteccion {
  traspasos: TraspasoDetectado[];
  sueltas: PiernaSuelta[];
  /** Los `N-A-26` del rango que ningún renglón del banco explica (fuera de la descarga, o mal capturados). */
  solo_en_kepler: (TraspasoKepler & { motivo: 'cuenta_sin_descarga' | 'sin_movimiento_en_el_banco' })[];
  resumen: ResumenTraspasos;
}
