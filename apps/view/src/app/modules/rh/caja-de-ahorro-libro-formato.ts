import type {
  ControlDelLibroHttp, LibroDeCajaDeAhorroHttp, LibroDelAhorradorHttp, MovimientoEnElLibroHttp,
} from '@megadulces/contracts';
import { pesos, semanaEnPalabras } from './caja-de-ahorro-formato';

/**
 * `[CAH.2.4]` — Cómo se dice en «Socios» lo que la Suite tiene registrado de cada socio.
 *
 * Funciones puras, aparte del componente, porque aquí vive lo que puede mentir sin que se note:
 * llamar «saldo» a lo registrado, pintar en verde un control que no aplica, o mezclar en una
 * misma columna el acumulado del ahorro con el del préstamo.
 *
 * ⛔ Tres palabras que esta pantalla NO usa, y por qué:
 * - **«Saldo»**: lo que se ve es lo que la Suite registró de los recibos, no lo que el fondo le
 *   debe a la persona (la entrega del ahorro no se registra todavía).
 * - **«Debe»** del préstamo: el otorgamiento no se registra, así que lo que se ve es lo ABONADO.
 *   Lo que debe va como «Sin dato».
 * - **«Enviado al banco»** sin envío registrado: se dice «Sin dato» y lo retenido se dice retenido.
 *   Desde `[CAH.1.1b]`, con al menos un envío registrado, se muestra lo enviado y «Retenido sin enviar».
 */

/** Un renglón del cuadre: qué se comparó, en palabras, y si cuadra (`null` = no aplica). */
export interface RenglonDelCuadre {
  readonly texto: string;
  readonly cuadra: boolean | null;
}

/** El valor absoluto de una diferencia en centavos, en pesos. */
function cuanto(c: ControlDelLibroHttp): string {
  const d = c.diferenciaMinor.startsWith('-') ? c.diferenciaMinor.slice(1) : c.diferenciaMinor;
  return pesos(d);
}

/**
 * Los tres controles del cuadre, en palabras de quien opera el fondo.
 *
 * ⭐ Se escriben aquí y no se muestra la explicación del servidor: aquélla habla de asientos y de
 * actos, que es el idioma del libro, no el de RH.
 * ⛔ Un control que no aplica dice por qué y NO cuenta como «cuadra».
 */
export function cuadreEnPalabras(l: LibroDeCajaDeAhorroHttp): RenglonDelCuadre[] {
  const { cuentasContraAsientos: a, sumaCero: s, reciboContraLibro: r } = l.controles;
  return [
    {
      cuadra: r.cuadra,
      texto: r.cuadra === true ? 'Lo registrado coincide con el recibo de nómina'
        : r.cuadra === false ? `Lo registrado y el recibo de nómina difieren ${cuanto(r)}: el recibo cambió después de registrar la semana`
          : 'No se pudo comparar con el recibo de nómina',
    },
    {
      cuadra: a.cuadra,
      texto: a.cuadra === true ? 'Cada cuenta suma lo mismo que sus semanas registradas'
        : a.cuadra === false ? `Hay cuentas que no suman lo mismo que sus semanas: difieren ${cuanto(a)}`
          : 'No se pudo comparar cada cuenta con sus semanas',
    },
    {
      cuadra: s.cuadra,
      texto: s.cuadra === true ? 'Lo de los socios es exactamente lo retenido de nómina'
        : s.cuadra === false ? `Lo de los socios y lo retenido de nómina difieren ${cuanto(s)}`
          : 'Lo retenido tiene movimientos que no son de caja de ahorro: no se compara con lo de los socios',
    },
  ];
}

/** `true` sólo si los tres controles cuadran. Uno que no aplica no es un «todo cuadra». */
export function todoCuadra(l: LibroDeCajaDeAhorroHttp): boolean {
  return cuadreEnPalabras(l).every((c) => c.cuadra === true);
}

/** Lo que dice la columna «Ahorro registrado» de un socio. */
export interface RegistradoDelSocio {
  readonly texto: string;
  /** Su cuenta no cuadra con el recibo o con sus semanas: se señala en su fila. */
  readonly noCuadra: boolean;
}

/**
 * La columna de un socio. ⛔ Sin el dato (la lectura falló, o la persona no tiene cuenta) dice
 * «—», nunca «$0.00»: un cero es una medición y aquí no la hubo.
 */
export function registradoDelSocio(l: LibroDeCajaDeAhorroHttp | null, employeeCode: string): RegistradoDelSocio {
  const p = l?.personas.find((x) => x.employeeCode === employeeCode);
  if (!p) return { texto: '—', noCuadra: false };
  return { texto: pesos(p.ahorradoMinor), noCuadra: !p.cuadraConRecibo || !p.cuadraConAsientos };
}

/** «12 semanas registradas, la última del 4 al 10 de marzo». Vacío si no hay ninguna. */
export function semanasEnPalabras(l: LibroDeCajaDeAhorroHttp): string {
  if (!l.semanasRegistradas || !l.ultimaSemana) return '';
  const n = l.semanasRegistradas === 1 ? '1 semana registrada' : `${l.semanasRegistradas} semanas registradas`;
  return `${n}, la última ${semanaEnPalabras(l.ultimaSemana).toLowerCase()}`;
}

/** Un movimiento de la cuenta de un socio, listo para su renglón. */
export interface RenglonDeMovimiento {
  readonly id: string;
  readonly semana: string;
  readonly que: string;
  /** Lo que se le deshizo o por qué se deshizo; `null` si nada. */
  readonly nota: string | null;
  readonly importe: string;
  readonly queda: string;
  readonly recibos: string;
  readonly deshecho: boolean;
}

function renglon(m: MovimientoEnElLibroHttp): RenglonDeMovimiento {
  const esReversa = m.tipo === 'reversa';
  // `[CAH.1.1c]` La liquidación de su baja no es una semana: dice su folio y qué fue.
  if (m.tipo === 'baja') {
    return {
      id: m.entryId,
      semana: '—',
      que: m.cuenta === 'ahorro' ? 'Liquidación de su baja' : 'Cobrado de su ahorro al darse de baja',
      nota: m.folioDeBaja ? `Folio ${m.folioDeBaja}` : null,
      importe: pesos(m.centavos),
      queda: pesos(m.acumuladoMinor),
      recibos: '',
      deshecho: !!m.deshechoPor,
    };
  }
  // `[CAH.1.6]` El cierre del ciclo tampoco es una semana: su parte del rendimiento, y lo que se le entregó.
  if (m.tipo === 'reparto' || m.tipo === 'cierre' || m.tipo === 'otro') {
    return {
      id: m.entryId,
      semana: '—',
      que: m.tipo === 'reparto' ? 'Su parte del rendimiento del ciclo'
        : m.tipo === 'otro' ? 'Movimiento sin tipo conocido'
          : m.cuenta === 'ahorro' ? 'Entregado en el cierre del ciclo' : 'Cobrado de su ahorro en el cierre',
      nota: m.folioDeCierre ? `Folio ${m.folioDeCierre}` : null,
      importe: pesos(m.centavos),
      queda: pesos(m.acumuladoMinor),
      recibos: '',
      deshecho: !!m.deshechoPor,
    };
  }
  return {
    id: m.entryId,
    semana: m.semana ? semanaEnPalabras(m.semana) : '—',
    que: esReversa ? 'Se deshizo la semana'
      : m.cuenta === 'ahorro' ? 'Ahorro de la semana' : 'Abono al préstamo',
    nota: esReversa ? (m.motivo ? `Por qué: ${m.motivo}` : null)
      : m.deshechoPor ? 'Se deshizo después' : null,
    importe: pesos(m.centavos),
    queda: pesos(m.acumuladoMinor),
    recibos: m.recibos.length ? `Recibo ${m.recibos.join(', ')}` : '',
    deshecho: !esReversa && !!m.deshechoPor,
  };
}

/**
 * Los movimientos de un socio, **separados por cuenta**.
 *
 * ⛔ El acumulado que trae cada movimiento es el de SU cuenta: en una sola lista, el renglón del
 * ahorro diría «queda $5,000» y el siguiente, del préstamo, «queda $300», y se leería que el
 * ahorro bajó. Por eso son dos listas, y cada una se lee hacia abajo, de la más vieja a la nueva.
 */
export function movimientosPorCuenta(l: LibroDelAhorradorHttp): {
  ahorro: RenglonDeMovimiento[]; prestamo: RenglonDeMovimiento[];
} {
  return {
    ahorro: l.movimientos.filter((m) => m.cuenta === 'ahorro').map(renglon),
    prestamo: l.movimientos.filter((m) => m.cuenta === 'prestamo').map(renglon),
  };
}
