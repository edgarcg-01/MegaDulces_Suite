/**
 * `[CAH.1.2]` **De los renglones del recibo al asiento de la semana** — funciones PURAS.
 *
 * Este archivo decide una sola cosa: dado lo que el ODS de nómina trae de una semana, **qué se
 * asienta en el libro y qué se detiene**. El servicio lee, llama acá y escribe; la pantalla sólo
 * muestra el motivo que sale de acá. Si la regla viviera también en la pantalla, un día dirían
 * cosas distintas.
 *
 * ── Por qué NO se asienta por recibo ─────────────────────────────────────────────────────────
 *
 * La llave natural `(recibo, persona, concepto)` **es única en todo el repositorio** y aun así no
 * alcanza: el ODS trae el **mismo recibo cargado dos veces** bajo `guiddocument` distintos.
 * Asentar uno por recibo le cobraría doble a la gente. Medido en prod el 2026-12-11 (sólo
 * lectura, clúster `7688376744939610156`), sobre `12677b5d` y los conceptos `056`/`057`:
 *
 *   · **471 grupos** `(persona, semana, concepto)` traen más de un renglón. En **los 471**:
 *     mismo importe, misma fecha de pago, mismo tipo de nómina, misma periodicidad y mismo
 *     periodo. Lo único que cambia es `payroll_doc`, y en 470 de 471 también `synced_at`.
 *   · No es un accidente de 2026: son **tres semanas enteras** duplicadas al 100 %
 *     (2023-06-03, 2023-06-10, 2026-06-13) y **7 personas sueltas** (2020 y 2024).
 *   · En **nueve años no hay un solo grupo con importes distintos**. La regla de abajo puede
 *     dar rojo, pero el dato de hoy no la dispara. Ver `AUD-DAT.41`.
 *
 * ── Qué es «la semana» ───────────────────────────────────────────────────────────────────────
 *
 * El **sábado** de la semana de calendario que contiene `period_from`, no `period_from` mismo.
 * Medido: los periodos del ODS **se solapan** — 5 semanas de calendario en toda la historia
 * tienen dos periodos distintos (p. ej. 2026-03-07..03-13 y un tramo de 4 días 03-10..03-13
 * adentro). Con `period_from` como llave, una persona que cayera en los dos recibiría **dos
 * descuentos en una sola semana**. Hoy nadie está en los dos, pero la llave no se elige por lo
 * que pasa hoy.
 *
 * ── La regla, en una línea ───────────────────────────────────────────────────────────────────
 *
 * Dos renglones del mismo `(persona, semana, concepto)` son **el mismo recibo recargado** sólo si
 * coinciden en **todo lo visible menos el documento**. Cualquier otra diferencia **detiene la
 * semana y se declara**: no se promedia, no se elige y no se suma. Que dos recibos distintos de
 * una misma semana deban sumarse es posible y nunca ocurrió; si ocurre, lo mira una persona.
 *
 * ── El dinero ────────────────────────────────────────────────────────────────────────────────
 *
 * `amount` es `numeric(18,6)`, siempre **positivo** y **sin desglose de impuestos**
 * (`amount_taxed` y `amount_exempt` son 0 en los 7,220 renglones de 2026): es una **deducción**,
 * no una percepción. Viaja en **centavos de MXN** como `bigint`. Medido: ningún renglón trae más
 * de dos decimales, así que convertir no redondea nada — y si alguno los trajera, se detiene en
 * vez de redondear en silencio (ley 2).
 *
 * ⛔ Toda lectura del ODS que alimente a este archivo **filtra por `REPO_NOMINA_VIGENTE`**
 * (`[CAH.0.1c]`); acá se verifica otra vez, porque un renglón ajeno que llegue hasta acá es un
 * peso contado dos veces.
 */

import { REPO_NOMINA_VIGENTE } from '../nomina/repo-de-nomina';

/** Caja de ahorro: lo que la persona ahorra. Código del catálogo de ContPAQi, desde 2017. */
export const CONCEPTO_AHORRO = '056';
/** Caja de ahorro: el abono al préstamo. Mismo catálogo, mismo origen. */
export const CONCEPTO_PRESTAMO = '057';

export const CONCEPTOS_DE_CAJA_DE_AHORRO = [CONCEPTO_AHORRO, CONCEPTO_PRESTAMO] as const;
export type ConceptoDeCajaDeAhorro = (typeof CONCEPTOS_DE_CAJA_DE_AHORRO)[number];

/**
 * Un renglón de `contpaqi_ods.v_nomina_detalle_concepto`, ya pasado a texto por el servicio
 * (`toMxDateKey` para las fechas: el driver devuelve `Date` y construir uno acá cambiaría el día).
 */
export interface RenglonDeRecibo {
  sourceRepo: string;
  employeeCode: string;
  /** `guiddocument`: lo ÚNICO que distingue a dos copias del mismo recibo. */
  payrollDoc: string;
  conceptCode: string;
  /** Tal como viene del ODS: `'1200.000000'`. Positivo. */
  amount: string;
  /** `YYYY-MM-DD` */
  periodFrom: string;
  /** `YYYY-MM-DD` */
  periodTo: string;
  /** `YYYY-MM-DD` */
  paidOn: string;
  payrollType: string;
  periodicity: string;
}

/** Lo que se asienta: uno por persona, semana y concepto. */
export interface AsientoDeSemana {
  employeeCode: string;
  /** El sábado de la semana, `YYYY-MM-DD`. Parte de la llave de idempotencia. */
  semana: string;
  concepto: ConceptoDeCajaDeAhorro;
  /** Centavos de MXN, sin impuestos (una deducción no los lleva). */
  centavos: bigint;
  periodFrom: string;
  periodTo: string;
  paidOn: string;
  /** Los `payroll_doc` que lo respaldan: 2 cuando el ODS trajo el recibo recargado. */
  documentos: string[];
}

export type MotivoDeConflicto =
  | 'importe_distinto'
  | 'recibos_distintos'
  | 'repo_ajeno'
  | 'concepto_ajeno'
  | 'dato_invalido';

/** Un caso que NO se asienta solo. Cada uno lleva la frase que lee la persona. */
export interface ConflictoDeSemana {
  employeeCode: string;
  semana: string;
  concepto: string;
  codigo: MotivoDeConflicto;
  motivo: string;
  documentos: string[];
}

export interface SemanaDerivada {
  asientos: AsientoDeSemana[];
  conflictos: ConflictoDeSemana[];
  /** Renglones que eran copia de otro y no generaron un asiento aparte. */
  copiasDescartadas: number;
  /**
   * ⛔ `false` si hay un solo conflicto. La semana **no se asienta a medias**: una semana
   * incompleta que después se ve completa es peor que una semana que nadie asentó.
   */
  puedeAsentarse: boolean;
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * El **sábado** de la semana de calendario de `fecha` (`YYYY-MM-DD` → `YYYY-MM-DD`).
 *
 * Se arma con `Date.UTC` a partir de los números del texto: así no depende del huso del proceso
 * y nunca corre un día, que es la trampa que ya costó una fase (ver `mx-date.ts`).
 */
export function sabadoDeLaSemana(fecha: string): string {
  if (!FECHA.test(fecha)) throw new Error(`fecha inválida: ${JSON.stringify(fecha)}`);
  const [a, m, d] = fecha.split('-').map(Number);
  const t = Date.UTC(a, m - 1, d);
  const dia = new Date(t).getUTCDay(); // 0 domingo … 6 sábado
  const atras = (dia + 1) % 7;
  return new Date(t - atras * 86400000).toISOString().slice(0, 10);
}

/**
 * `'1200.000000'` → `120000n`. **No redondea**: si el valor trae más de dos decimales
 * significativos devuelve `null` y el llamador lo declara. Medido: hoy ninguno los trae.
 */
export function aCentavos(valor: string | number): bigint | null {
  const s = typeof valor === 'number' ? valor.toFixed(6) : String(valor).trim();
  const m = /^(-?)(\d+)(?:\.(\d*))?$/.exec(s);
  if (!m) return null;
  const [, signo, enteros, decimales = ''] = m;
  if (decimales.slice(2).replace(/0+$/, '') !== '') return null; // 3er decimal con valor
  const cent = BigInt(enteros) * 100n + BigInt((decimales + '00').slice(0, 2));
  return signo === '-' ? -cent : cent;
}

/** Las columnas en que dos copias del mismo recibo TIENEN que coincidir (medido: las cinco). */
function huella(r: RenglonDeRecibo): string {
  return [r.amount, r.paidOn, r.payrollType, r.periodicity, r.periodFrom, r.periodTo].join('|');
}

/**
 * De los renglones de una semana a los asientos, con sus conflictos declarados.
 *
 * No lanza por dato malo: devuelve el conflicto, porque quien llama tiene que poder **mostrar**
 * los 177 casos de una semana, no morirse en el primero.
 */
export function derivarSemanaDeAhorro(renglones: readonly RenglonDeRecibo[]): SemanaDerivada {
  const asientos: AsientoDeSemana[] = [];
  const conflictos: ConflictoDeSemana[] = [];
  let copiasDescartadas = 0;

  const grupos = new Map<string, RenglonDeRecibo[]>();
  for (const r of renglones) {
    if (r.sourceRepo !== REPO_NOMINA_VIGENTE) {
      conflictos.push({
        employeeCode: r.employeeCode, semana: '', concepto: r.conceptCode, codigo: 'repo_ajeno',
        motivo: `el renglón viene de ${r.sourceRepo}, no del repositorio vigente (${REPO_NOMINA_VIGENTE}): sumarlo cuenta el mismo peso dos veces`,
        documentos: [r.payrollDoc],
      });
      continue;
    }
    if (r.conceptCode !== CONCEPTO_AHORRO && r.conceptCode !== CONCEPTO_PRESTAMO) {
      conflictos.push({
        employeeCode: r.employeeCode, semana: '', concepto: r.conceptCode, codigo: 'concepto_ajeno',
        motivo: `el concepto ${r.conceptCode} no es de caja de ahorro (${CONCEPTO_AHORRO} ahorro, ${CONCEPTO_PRESTAMO} préstamo)`,
        documentos: [r.payrollDoc],
      });
      continue;
    }
    let semana: string;
    try {
      semana = sabadoDeLaSemana(r.periodFrom);
    } catch {
      conflictos.push({
        employeeCode: r.employeeCode, semana: '', concepto: r.conceptCode, codigo: 'dato_invalido',
        motivo: `el periodo del recibo no trae una fecha de inicio legible (${JSON.stringify(r.periodFrom)})`,
        documentos: [r.payrollDoc],
      });
      continue;
    }
    const k = `${r.employeeCode}\u0000${semana}\u0000${r.conceptCode}`;
    const g = grupos.get(k);
    if (g) g.push(r); else grupos.set(k, [r]);
  }

  for (const [k, g] of grupos) {
    const [employeeCode, semana, concepto] = k.split('\u0000');
    const documentos = [...new Set(g.map((r) => r.payrollDoc))].sort();

    const huellas = new Set(g.map(huella));
    if (huellas.size > 1) {
      const importes = new Set(g.map((r) => r.amount));
      const distinto = importes.size > 1;
      conflictos.push({
        employeeCode, semana, concepto,
        codigo: distinto ? 'importe_distinto' : 'recibos_distintos',
        motivo: distinto
          ? `esta semana trae ${importes.size} importes distintos para la misma persona (${[...importes].join(', ')}): no se promedia ni se elige, lo revisa una persona`
          : `esta semana trae ${documentos.length} recibos que no son copia uno del otro (difieren en fecha de pago, tipo de nómina o periodo): puede que deban sumarse, y eso no se adivina`,
        documentos,
      });
      continue;
    }

    const centavos = aCentavos(g[0].amount);
    if (centavos === null || centavos <= 0n) {
      conflictos.push({
        employeeCode, semana, concepto, codigo: 'dato_invalido',
        motivo: centavos === null
          ? `el importe ${g[0].amount} no cabe en centavos sin redondear`
          : `el importe ${g[0].amount} no es positivo, y un descuento de caja de ahorro siempre lo es`,
        documentos,
      });
      continue;
    }

    copiasDescartadas += g.length - 1;
    asientos.push({
      employeeCode, semana, concepto: concepto as ConceptoDeCajaDeAhorro, centavos,
      periodFrom: g[0].periodFrom, periodTo: g[0].periodTo, paidOn: g[0].paidOn, documentos,
    });
  }

  asientos.sort((a, b) => a.employeeCode.localeCompare(b.employeeCode) || a.concepto.localeCompare(b.concepto));
  conflictos.sort((a, b) => a.employeeCode.localeCompare(b.employeeCode) || a.concepto.localeCompare(b.concepto));

  return { asientos, conflictos, copiasDescartadas, puedeAsentarse: conflictos.length === 0 };
}

/*
 * ⛔ Acá vivía `llaveDeAsiento`, y se quitó el 2026-12-11 al escribir C2: la identidad del asiento
 * la define el LIBRO, no el dominio de nómina (`identidadDeSemanaDeAhorro`, en
 * `libs/finance/src/lib/cashbook/identidad.ts`). Tenerla en dos lugares ya había producido dos
 * formatos distintos para la misma llave —`CAH:…` acá y `cah:…` allá—, que es justo cómo empieza
 * un peso contado dos veces (ley 9). Este archivo dice QUÉ se asienta; el libro, cómo se llama.
 */
