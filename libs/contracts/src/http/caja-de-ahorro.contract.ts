/**
 * `[CAH.1.2]` — El contrato de la semana de caja de ahorro entre la API y la pantalla.
 *
 * ⛔ **Por qué vive acá y no en `apps/api`:** `apps/view` sólo puede depender de `scope:shared` y
 * `scope:platform` (`eslint.config.js`). Si estos tipos se quedaran en el módulo de la API, la
 * pantalla tendría que redeclararlos, y dos declaraciones de la misma forma se separan.
 *
 * ⭐ El servicio de la API declara **estos mismos tipos** como su valor de retorno, así que si la
 * derivación de `libs/hr` cambia de forma, la API no compila. Ése es el amarre: no hay una prueba
 * que lo vigile porque no hace falta, lo vigila el compilador.
 *
 * ── El dinero ──────────────────────────────────────────────────────────────────────────────
 * Todo importe viaja en **centavos, como texto**. Ni `number` (pierde centavos al sumar miles de
 * renglones) ni `numeric` crudo de Postgres (llega como texto con seis decimales y se formatea mal).
 * El monto es **sin impuestos**: un descuento de nómina no los lleva.
 */

/** Los dos conceptos del recibo que son caja de ahorro. La pantalla los dice en palabras. */
export type ConceptoDeAhorro = '056' | '057';

/** Por qué una semana no puede entrar al libro. */
export type MotivoDeConflictoDeAhorro =
  | 'importe_distinto' | 'recibos_distintos' | 'repo_ajeno' | 'concepto_ajeno' | 'dato_invalido';

export interface ConflictoDeAhorro {
  employeeCode: string;
  semana: string;
  concepto: string;
  codigo: MotivoDeConflictoDeAhorro;
  /** En palabras, listo para mostrar: ya explica qué pasa y por qué no se adivina. */
  motivo: string;
  documentos: string[];
}

/** Una línea de lo que se asentaría: una persona, un concepto, una semana. */
export interface AsientoDeAhorro {
  employeeCode: string;
  nombre: string;
  semana: string;
  concepto: ConceptoDeAhorro;
  /** Centavos, como texto. */
  centavos: string;
  periodFrom: string;
  periodTo: string;
  paidOn: string;
  documentos: string[];
}

/** El detalle de una semana: lo que se asentaría y lo que lo detiene. */
export interface SemanaDeAhorroHttp {
  /** El sábado que nombra la semana. ⛔ No es `period_from`: ésos se solapan. */
  semana: string;
  asientos: AsientoDeAhorro[];
  conflictos: ConflictoDeAhorro[];
  /** Renglones que eran copia del mismo recibo y no se contaron dos veces. */
  copiasDescartadas: number;
  puedeAsentarse: boolean;
  totales: { ahorro: string; prestamo: string };
  /** Cuántos renglones se leyeron: el universo de la cifra. */
  renglonesLeidos: number;
}

/** Cómo está una semana, visto desde la bandeja. */
export type EstadoDeSemanaDeAhorro = 'lista' | 'detenida' | 'asentada' | 'parcial';

export interface SemanaEnLaBandejaHttp {
  semana: string;
  personas: number;
  ahorro: string;
  prestamo: string;
  conflictos: number;
  asentados: number;
  deberia: number;
  estado: EstadoDeSemanaDeAhorro;
}

export interface BandejaDeSemanasHttp {
  semanas: SemanaEnLaBandejaHttp[];
  /** El sábado desde el que se leyó: sin esto, «no hay semanas» no se puede interpretar. */
  desde: string;
  /**
   * La última semana que TIENE dato y cuándo llegó.
   *
   * ⛔ Sin estos dos campos, una semana sin renglones se lee como «nadie ahorró» cuando lo que
   * pasa es que el recibo todavía no llegó. Es la diferencia entre un cero y un «sin dato».
   */
  ultimaSemanaConDato: string | null;
  datoRecibidoEl: string | null;
}

export interface ResultadoDeSemanaHttp {
  semana: string;
  asentados: number;
  yaEstaban: number;
  entradas: Array<{ empleado: string; concepto: string; centavos: string; entryId: string; nuevo: boolean }>;
}

/**
 * Cómo se dice cada concepto en pantalla. ⛔ El código del recibo (`056`, `057`) **no se muestra**:
 * la hoja de reglas prohíbe los códigos internos en la interfaz.
 */
export function conceptoDeAhorroEnPalabras(c: string): string {
  return c === '057' ? 'Préstamo' : c === '056' ? 'Ahorro' : c;
}

/** El estado de una semana, en palabras de quien la opera. */
export function estadoDeSemanaEnPalabras(e: EstadoDeSemanaDeAhorro): string {
  switch (e) {
    case 'detenida': return 'Detenida';
    case 'asentada': return 'Registrada';
    case 'parcial': return 'A medias';
    default: return 'Lista';
  }
}
