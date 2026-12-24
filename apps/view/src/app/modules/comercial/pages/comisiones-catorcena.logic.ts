import type { CommissionBoardRow, CommissionGate, CommissionLine } from '../comercial.service';
import { familiaDeRuta, type FamiliaDeSolicitud } from '@megadulces/contracts';
import { compararParaOrden, zonaCorta } from './comisiones-comun';
import type { EstadoRevision } from './comisiones-revision.logic';

/**
 * `[RD.C3.16]` La catorcena como la maqueta que Edgar aprobó (artefacto «Comisiones de ruta: las
 * pantallas del flujo nuevo», 2026-12-20): los pasos, cuatro cifras, lo que espera revisión con su
 * botón, una tabla por zona y los supervisores aparte. Funciones puras: la pantalla las pinta.
 *
 * ⛔ Un aviso sólo ofrece un botón que de verdad existe. «Detener la ruta» y «Pagar así» de la
 * maqueta no tienen todavía dónde guardarse en el servidor: no se pintan hasta que lo tengan.
 */

/** Motivos de no pago que dejan la ruta DENTRO del cálculo: comisiona y esta vez no cobra. */
const DENTRO = new Set(['sin_dato_en_la_fuente', 'bajo_umbral', 'bajo_piso', 'sin_costo', 'sin_tabulador']);

export function fueraDelCalculo(l: Pick<CommissionLine, 'motivo_no_pago'>): boolean {
  return !!l.motivo_no_pago && !DENTRO.has(l.motivo_no_pago);
}

/** Lo que de verdad se descontó de nómina: con el pago en el piso, sólo lo que se ganó. */
export function nominaAplicada(l: Pick<CommissionLine, 'nomina_banco' | 'deduccion_status' | 'comision' | 'bonos'>): number {
  const mandada = Number(l.nomina_banco) || 0;
  if (l.deduccion_status !== 'tope_piso') return mandada;
  return Math.min(mandada, Math.max(0, (Number(l.comision) || 0) + (Number(l.bonos) || 0)));
}

const cent = (n: unknown) => Math.round((Number(n) || 0) * 100);

// ── Los pasos ───────────────────────────────────────────────────────────────────────────

export type EstadoPaso = 'hecho' | 'aqui' | 'pendiente';
export interface PasoCatorcena { n: number; texto: string; estado: EstadoPaso; nota: string }

/**
 * Los cinco pasos de la maqueta. El que toca lleva «aquí»; los hechos, «hecho».
 * `generacion`: `null` si no se ha leído o no aplica; `true` si todas quedaron creadas.
 */
export function pasosDeLaCatorcena(
  status: string | null, revision: EstadoRevision, generacion: boolean | null, esProyeccion: boolean,
): PasoCatorcena[] {
  const t = ['Se calcula sola', 'Revisa Prevención', 'Autoriza Dirección', 'Se generan las solicitudes de gasto', 'Pagado'];
  let actual: number;
  if (esProyeccion || !status) actual = 1;
  else if (status === 'pagado') actual = 6;
  else if (status === 'aprobado') actual = generacion === true ? 5 : 4;
  else if (revision === 'visto_bueno') actual = 3;
  else actual = 2;
  return t.map((texto, i) => {
    const n = i + 1;
    const estado: EstadoPaso = n < actual ? 'hecho' : n === actual ? 'aqui' : 'pendiente';
    let nota = estado === 'hecho' ? 'hecho' : estado === 'aqui' ? 'aquí' : '';
    if (n === 1 && esProyeccion) nota = 'la catorcena sigue corriendo';
    if (n === 2 && estado === 'aqui' && revision === 'devuelta') nota = 'devuelta: aquí';
    if (n === 2 && estado === 'hecho') nota = 'visto bueno';
    return { n, texto, estado, nota };
  });
}

// ── Lo que espera revisión ──────────────────────────────────────────────────────────────

export interface AccionDeAviso {
  texto: string;
  /** Abre otra pantalla con el filtro puesto. */
  ruta?: string;
  query?: Record<string, string>;
  /** Abre el desglose de esta ruta, aquí mismo. */
  desglose?: string;
  /** Baja a una sección de esta pantalla. */
  ancla?: string;
}
export interface AvisoDeRevision {
  clave: string;
  /**
   * `[RD.C3.17]` ¿Necesita a una persona? Sólo lo que el motor NO pudo resolver: una ruta que cobra sin
   * chofer, o una que no pudo calcular. Lo demás (bajo el piso, bajo el umbral, configuración inactiva,
   * avisos técnicos) es la regla aplicada: se informa, no se decide.
   */
  decide: boolean;
  titulo: string;
  explica: string;
  rutas: string[];
  acciones: AccionDeAviso[];
}

type Linea = Pick<CommissionLine, 'route_code' | 'beneficiario' | 'beneficiario_nombre' | 'zona' | 'subtotal'
  | 'motivo_no_pago' | 'a_pagar' | 'costo_veredicto'>;

const ZONA = zonaCorta;
const lista = (xs: string[]) => xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;

export function avisosDeRevision(
  lines: readonly Linea[], gates: readonly CommissionGate[] | null | undefined,
  money: (n: number) => string, detalleGate: (d: string) => string,
): AvisoDeRevision[] {
  const out: AvisoDeRevision[] = [];
  const choferes = lines.filter((l) => l.beneficiario === 'chofer');

  for (const l of choferes) {
    if (fueraDelCalculo(l)) continue;
    const donde = `Ruta ${l.route_code} · ${ZONA(l.zona)}`;
    if (!(l.beneficiario_nombre ?? '').trim() && !l.motivo_no_pago) {
      out.push({
        clave: `sin-chofer-${l.route_code}`, rutas: [l.route_code], decide: true,
        titulo: `${donde} — no tiene chofer en el padrón`,
        explica: `Le tocan ${money(Number(l.a_pagar) || 0)} y no hay a quién pagárselos. La autorización no la incluye en ninguna solicitud de gasto.`,
        acciones: [{ texto: 'Asignar chofer', ruta: '/comercial/comisiones/quien-cobra', query: { alta: l.route_code } }],
      });
      continue;
    }
    switch (l.motivo_no_pago) {
      case 'bajo_umbral':
        out.push({
          clave: `umbral-${l.route_code}`, rutas: [l.route_code], decide: false,
          titulo: `${donde} — no cobra: quedó bajo el umbral`,
          explica: `Vendió ${money(Number(l.subtotal) || 0)} sin impuestos.`
            + (l.costo_veredicto === 'solo_wincaja_reexpresado'
              ? ' Su costo sale sólo de Wincaja, que dejó de alimentarse en septiembre: antes de dar por bueno el cero, mira su venta.' : ''),
          acciones: [{ texto: 'Ver su venta', desglose: l.route_code }],
        });
        break;
      case 'bajo_piso':
        out.push({
          clave: `piso-${l.route_code}`, rutas: [l.route_code], decide: false,
          titulo: `${donde} — ${l.beneficiario_nombre?.trim() || 'el chofer'} queda bajo el piso`,
          explica: `No cobra esta catorcena: vendió ${money(Number(l.subtotal) || 0)} sin impuestos, menos que el piso de su tabulador. Su supervisor sí cobra.`,
          acciones: [{ texto: 'Ver el tabulador', ruta: '/comercial/comisiones/tabulador' }, { texto: 'Ver su venta', desglose: l.route_code }],
        });
        break;
      case 'sin_costo':
      case 'sin_tabulador':
      case 'sin_dato_en_la_fuente':
        out.push({
          clave: `${l.motivo_no_pago}-${l.route_code}`, rutas: [l.route_code], decide: true,
          titulo: `${donde} — no cobra: ${l.motivo_no_pago === 'sin_costo' ? 'no tiene costo' : l.motivo_no_pago === 'sin_tabulador' ? 'su familia no tiene tabulador' : 'no hay venta en la fuente'}`,
          explica: 'La Suite no pudo calcularle comisión. Revísala antes de dar el visto bueno.',
          acciones: l.motivo_no_pago === 'sin_tabulador'
            ? [{ texto: 'Ver el tabulador', ruta: '/comercial/comisiones/tabulador' }]
            : [{ texto: 'Ver su venta', desglose: l.route_code }],
        });
        break;
    }
  }

  // Rutas con su configuración inactiva: una línea por zona, porque se arreglan juntas.
  const inactivas = new Map<string, Linea[]>();
  for (const l of choferes) {
    if (l.motivo_no_pago !== 'config_inactiva') continue;
    const z = ZONA(l.zona);
    inactivas.set(z, [...(inactivas.get(z) ?? []), l]);
  }
  for (const [z, ls] of inactivas) {
    const rutas = ls.map((l) => l.route_code).sort(compararParaOrden);
    const nombres = ls.map((l) => l.beneficiario_nombre?.trim()).filter((x): x is string => !!x);
    out.push({
      clave: `inactiva-${z}`, rutas, decide: false,
      titulo: `${rutas.length > 1 ? 'Rutas' : 'Ruta'} ${lista(rutas)} · ${z} — su configuración está inactiva`,
      explica: `${nombres.length ? lista(nombres) + ' no cobran' : 'No cobran'} por ${rutas.length > 1 ? 'estas rutas' : 'esta ruta'}. Si siguen trabajándolas, se activan en Quién cobra.`,
      acciones: [{ texto: 'Abrir Quién cobra', ruta: '/comercial/comisiones/quien-cobra' }],
    });
  }

  // Supervisores: la autorización no genera su solicitud (no se sabe cómo se les paga hoy).
  const sup = new Map<string, number>();
  for (const l of lines) {
    if (l.beneficiario !== 'supervisor' || l.motivo_no_pago) continue;
    const c = cent(l.a_pagar);
    if (c <= 0) continue;
    const k = l.beneficiario_nombre?.trim() || 'sin nombre';
    sup.set(k, (sup.get(k) ?? 0) + c);
  }
  const g = gates ?? [];
  const deduccion = g.find((x) => x.gate === 'deduccion_configurada' && x.estado !== 'pasa');
  if (sup.size || deduccion) {
    const total = [...sup.values()].reduce((s, c) => s + c, 0) / 100;
    const sinDeduccion = deduccion ? (deduccion.detalle.split(':')[1] ?? '').split('·').filter((x) => x.trim()).length : 0;
    out.push({
      clave: 'supervisores', rutas: [], decide: false,
      titulo: `Supervisores — ${money(total)} sin camino de pago`,
      explica: `Es lo que les toca a ${sup.size} ${sup.size === 1 ? 'persona' : 'personas'}, y la autorización no genera su solicitud de gasto: falta saber cómo se les paga hoy.`
        + (sinDeduccion ? ` A ${sinDeduccion} no se les ha cargado su deducción, así que todavía no se sabe cuánto reciben.` : ''),
      acciones: [{ texto: 'Ver a quién se le paga', ancla: 'cmx-a-quien' }],
    });
  }

  // Lo demás que el motor advierte, con su detalle en palabras.
  const NOMBRE: Record<string, string> = {
    bono_arbitrado: 'Bonos sobre una sola fuente de costo',
    cobertura: 'Rutas sin dato',
    cobertura_dias: 'Días con venta incompletos',
    frescura: 'La venta no está al día',
    corte_de_sistema: 'Cambio de sistema a media catorcena',
    periodo_cerrado: 'La catorcena no ha cerrado',
  };
  for (const x of g) {
    if (x.gate === 'deduccion_configurada' || x.estado === 'pasa' || x.estado === 'bloquea') continue;
    out.push({
      clave: `gate-${x.gate}`, rutas: [], decide: false,
      titulo: NOMBRE[x.gate] ?? x.gate.replace(/_/g, ' '),
      explica: x.estado === 'no_medido' ? `No se pudo medir: ${detalleGate(x.detalle)}.` : `${detalleGate(x.detalle)}.`.replace(/^./, (c) => c.toUpperCase()),
      acciones: [],
    });
  }
  return out;
}

// ── Las tablas por zona ─────────────────────────────────────────────────────────────────

export interface ZonaDeChoferes<L> {
  clave: string;
  titulo: string;
  familia: FamiliaDeSolicitud;
  lineas: L[];
  subtotal: number;
  comisionYBonos: number;
  nomina: number;
  aPagar: number;
}

/** Una tabla por zona y tipo (ruta directa o vecinal), como las solicitudes de gasto. */
export function zonasDeChoferes<L extends CommissionLine>(lines: readonly L[]): ZonaDeChoferes<L>[] {
  const m = new Map<string, ZonaDeChoferes<L>>();
  for (const l of lines) {
    if (l.beneficiario !== 'chofer' || fueraDelCalculo(l)) continue;
    const familia = familiaDeRuta(l.route_code);
    const zona = ZONA(l.zona);
    const clave = `${zona}|${familia}`;
    const z = m.get(clave) ?? {
      clave, familia, lineas: [], subtotal: 0, comisionYBonos: 0, nomina: 0, aPagar: 0,
      titulo: `Choferes de ${zona} · ${familia === 'vecinal' ? 'vecinal' : 'ruta directa'}`,
    };
    z.lineas.push(l);
    m.set(clave, z);
  }
  const out = [...m.values()];
  for (const z of out) {
    z.lineas.sort((a, b) => compararParaOrden(a.route_code, b.route_code));
    z.subtotal = z.lineas.reduce((s, l) => s + cent(l.subtotal), 0) / 100;
    z.comisionYBonos = z.lineas.reduce((s, l) => s + cent(l.comision) + cent(l.bonos), 0) / 100;
    z.nomina = z.lineas.reduce((s, l) => s + (l.motivo_no_pago ? 0 : cent(nominaAplicada(l))), 0) / 100;
    z.aPagar = z.lineas.reduce((s, l) => s + (l.motivo_no_pago ? 0 : cent(l.a_pagar)), 0) / 100;
  }
  // Ruta directa primero, después vecinal; dentro, por zona.
  return out.sort((a, b) => (a.familia === b.familia ? a.titulo.localeCompare(b.titulo, 'es') : a.familia === 'ruta_directa' ? -1 : 1));
}

// ── A quién se le paga ──────────────────────────────────────────────────────────────────

export interface RenglonDePago {
  clave: string;
  /** Vacío si la ruta cobra y no tiene chofer en el padrón. */
  nombre: string;
  rutas: string;
  zona: string;
  aPagar: number;
  esSupervisor: boolean;
  /** El renglón del chofer, para abrir su desglose. Un supervisor suma varias rutas: no lleva. */
  linea: CommissionLine | null;
}

/**
 * `[RD.C3.17]` Una sola lista: cada chofer que cobra y cada supervisor una vez, con sus rutas. Suma
 * exactamente lo mismo que `aPagar()`: lo que no cobra (con motivo) no está, y queda en lo resuelto.
 */
export function aQuienSePaga(lines: readonly CommissionLine[]): RenglonDePago[] {
  const choferes: RenglonDePago[] = [];
  const sup = new Map<string, RenglonDePago & { _rutas: string[]; _c: number }>();
  for (const l of lines) {
    if (l.motivo_no_pago) continue;
    const nombre = l.beneficiario_nombre?.trim() ?? '';
    if (l.beneficiario === 'chofer') {
      choferes.push({ clave: `c-${l.route_code}`, nombre, rutas: l.route_code, zona: ZONA(l.zona), aPagar: cent(l.a_pagar) / 100, esSupervisor: false, linea: l });
    } else {
      const k = nombre || `sin nombre ${l.route_code}`;
      const s = sup.get(k) ?? { clave: `s-${k}`, nombre, rutas: '', zona: ZONA(l.zona), aPagar: 0, esSupervisor: true, linea: null, _rutas: [], _c: 0 };
      s._rutas.push(l.route_code);
      s._c += cent(l.a_pagar);
      sup.set(k, s);
    }
  }
  choferes.sort((a, b) => a.zona.localeCompare(b.zona, 'es') || compararParaOrden(a.rutas, b.rutas));
  const sups = [...sup.values()]
    .map(({ _rutas, _c, ...s }) => ({ ...s, rutas: _rutas.sort(compararParaOrden).join(' · '), aPagar: _c / 100 }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return [...choferes, ...sups];
}

// ── Las cuatro cifras ───────────────────────────────────────────────────────────────────

/** Una ruta que cobra sin nombre en el padrón no es una persona: se cuenta aparte (`sinNombre`). */
export interface QuienCobra { personas: number; choferes: number; supervisores: number; rutas: number; sinNombre: number }

export function quienCobra(lines: readonly CommissionLine[]): QuienCobra {
  const ch = new Set<string>();
  const sp = new Set<string>();
  const rutas = new Set<string>();
  let sinNombre = 0;
  for (const l of lines) {
    if (l.motivo_no_pago || cent(l.a_pagar) <= 0) continue;
    const nombre = l.beneficiario_nombre?.trim();
    if (l.beneficiario === 'chofer') rutas.add(l.route_code);
    if (!nombre) { sinNombre++; continue; }
    if (l.beneficiario === 'chofer') ch.add(nombre);
    else sp.add(nombre);
  }
  return { personas: ch.size + sp.size, choferes: ch.size, supervisores: sp.size, rutas: rutas.size, sinNombre };
}

/** Lo que se paga: la suma de «A pagar» de quien sí cobra, choferes y supervisores. */
export function aPagar(lines: readonly CommissionLine[]): number {
  return lines.reduce((s, l) => s + (l.motivo_no_pago ? 0 : cent(l.a_pagar)), 0) / 100;
}

export interface ContraAnterior { periodo: number; delta: number; pct: number | null; subtotalPct: number | null }

/**
 * Contra la catorcena calculada inmediatamente anterior a ésta. Las dos cifras salen del tablero
 * (`total_a_pagar` y `total_subtotal` de cada corrida), para comparar lo mismo con lo mismo.
 */
export function contraLaAnterior(board: readonly CommissionBoardRow[], periodId: string): ContraAnterior | null {
  const i = board.findIndex((p) => p.period_id === periodId);
  if (i <= 0) return null;
  const este = board[i];
  if (!este.run_id || este.total_a_pagar == null) return null;
  const esteAPagar = Number(este.total_a_pagar) || 0;
  const esteSubtotal = Number(este.total_subtotal) || 0;
  const prev = [...board.slice(0, i)].reverse().find((p) => p.run_id && p.total_a_pagar != null);
  if (!prev) return null;
  const antes = Number(prev.total_a_pagar) || 0;
  const subAntes = Number(prev.total_subtotal) || 0;
  return {
    periodo: prev.period_no,
    delta: (cent(esteAPagar) - cent(antes)) / 100,
    pct: antes > 0 ? (esteAPagar - antes) / antes * 100 : null,
    subtotalPct: subAntes > 0 ? (esteSubtotal - subAntes) / subAntes * 100 : null,
  };
}

// ── Las fechas, dichas en palabras ──────────────────────────────────────────────────────

const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** `2026-12-19` → «viernes 19 de diciembre». Corta la cadena: un `date` de pg no pasa por la zona. */
export function diaLargo(iso: string | null | undefined, conDiaDeLaSemana = true): string {
  if (!iso) return 'sin fecha';
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  if (!y || !m || !d) return 'sin fecha';
  const semana = DIAS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${conDiaDeLaSemana ? semana + ' ' : ''}${d} de ${MESES_LARGOS[m - 1]}`;
}

/** «del 3 al 16 de diciembre», o «del 26 de noviembre al 9 de diciembre» si cruza de mes. */
export function rangoLargo(p: { date_from: string; date_to: string }): string {
  const mismoMes = p.date_from.slice(0, 7) === p.date_to.slice(0, 7);
  const desde = mismoMes ? String(Number(p.date_from.slice(8, 10))) : diaLargo(p.date_from, false);
  return `del ${desde} al ${diaLargo(p.date_to, false)}`;
}
