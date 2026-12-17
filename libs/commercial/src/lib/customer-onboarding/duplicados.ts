import { validarRfc } from '@megadulces/platform-core';
import type { GrupoDuplicado, PosibleDuplicado, SenalDuplicado } from '@megadulces/contracts';
import { normalizarNombre, parecido, UMBRAL_PARECIDO } from '../new-customers-kepler/new-customers-kepler.engine';

/**
 * `[ALC.6]` **Anti-duplicados de clientes: qué señal vale y cuánto.**
 *
 * C1 puro: aquí no se consulta nada. Entra una ficha candidata de Kepler y la que se está
 * capturando; sale qué señales coinciden y con qué fuerza. Lo que la pantalla hace con eso
 * —frenar o avisar— lo decide `fuerzaDe`.
 *
 * ── Medido en el maestro de Kepler (concentrador, 2,614 clientes, 2026-12-01) ────────────────
 * - **RFC propio repetido: 38 RFC → 79 claves (3.0 %).** De esos 38, **21 comparten también el
 *   nombre** (42 claves: duplicado casi seguro) y 17 tienen nombre distinto — persona física que
 *   factura para su negocio con su RFC —el colegio y su dueña, por ejemplo: mismo RFC, dos
 *   clientes legítimos—. Por eso el RFC solo **avisa fuerte**, y con el nombre **bloquea**.
 * - ⛔ **El nombre SOLO no sirve para identificar**: 120 nombres se repiten en 278 claves, y son
 *   negocios distintos: el nombre comercial más repetido del padrón lo usan **siete** tienditas
 *   en zonas distintas. Un
 *   sistema que las marque como duplicado se apaga el primer día. El nombre sube de grado sólo
 *   acompañado de teléfono o CP.
 * - **El teléfono discrimina pero casi no está**: 365 de 2,614 fichas (14 %) traen uno de 10
 *   dígitos; donde está, repetirlo casi siempre es el mismo cliente. Señal fuerte, cobertura baja.
 *
 * ── ⛔ El RFC se compara NORMALIZADO ─────────────────────────────────────────────────────────
 * `btrim()` **no quita `\r`**, y 21 fichas del maestro traen `XAXX010101000\r`: el genérico
 * correcto con un retorno de carro pegado, que en cualquier comparación por igualdad se comporta
 * como un RFC propio. En total 41 claves traen el genérico mal escrito (`XAX010101000`,
 * `XAXX0101010000`…) y 11 más tienen un largo imposible. Un RFC así **no es una identidad**: se
 * declara no comparable y se cae a las demás señales, en vez de hermanar a cuatro desconocidos.
 */

/** Una ficha del maestro de Kepler, ya leída, contra la que se compara. */
export interface FichaCandidata {
  clave: string;
  nombre: string;
  rfc: string | null;
  telefonos?: readonly (string | null | undefined)[];
  codigo_postal?: string | null;
  sucursales?: readonly string[];
}

/** La ficha que se está capturando. */
export interface FichaEnCaptura {
  nombre: string;
  rfc?: string | null;
  telefonos?: readonly (string | null | undefined)[];
  codigo_postal?: string | null;
}

const GENERICOS = new Set(['XAXX010101000', 'XEXX010101000']);

/** Sólo letras y dígitos, en mayúsculas: se lleva espacios, guiones, puntos y el `\r` de Kepler. */
export const normalizarRfc = (v: unknown): string => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Un teléfono mexicano utilizable como señal: exactamente 10 dígitos. */
export const telefonoComparable = (v: unknown): string | null => {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length === 10 ? d : null;
};

/** Un CP mexicano: 5 dígitos. */
const cpComparable = (v: unknown): string | null => {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length === 5 ? d : null;
};

export type RfcParaComparar =
  | { comparable: true; rfc: string }
  /** `generico` = es de todos, no identifica · `invalido` = está mal escrito · `vacio` = no hay. */
  | { comparable: false; motivo: 'generico' | 'invalido' | 'vacio' };

/**
 * ⛔ Decide si un RFC puede usarse como IDENTIDAD. El genérico no identifica a nadie (1,661 de las
 * 2,614 fichas lo traen) y uno mal escrito identifica a quien no es.
 */
export function rfcParaComparar(v: unknown): RfcParaComparar {
  const rfc = normalizarRfc(v);
  if (!rfc) return { comparable: false, motivo: 'vacio' };
  if (GENERICOS.has(rfc)) return { comparable: false, motivo: 'generico' };
  const r = validarRfc(rfc);
  if (!r.ok || r.generico) return { comparable: false, motivo: 'invalido' };
  return { comparable: true, rfc };
}

/** Las señales que coinciden entre lo que se captura y una ficha de Kepler, sin repetir. */
export function senalesDe(captura: FichaEnCaptura, ficha: FichaCandidata): SenalDuplicado[] {
  const out: SenalDuplicado[] = [];

  const mio = rfcParaComparar(captura.rfc);
  const suyo = rfcParaComparar(ficha.rfc);
  if (mio.comparable && suyo.comparable && mio.rfc === suyo.rfc) out.push('rfc');

  const mios = new Set((captura.telefonos ?? []).map(telefonoComparable).filter((t): t is string => !!t));
  if (mios.size) {
    for (const t of ficha.telefonos ?? []) {
      const n = telefonoComparable(t);
      if (n && mios.has(n)) { out.push('telefono'); break; }
    }
  }

  const a = normalizarNombre(captura.nombre);
  const b = normalizarNombre(ficha.nombre);
  if (a && b && parecido(a, b) >= UMBRAL_PARECIDO) {
    out.push('nombre');
    const cpA = cpComparable(captura.codigo_postal);
    const cpB = cpComparable(ficha.codigo_postal);
    if (cpA && cpB && cpA === cpB) out.push('codigo_postal');
  }

  return out;
}

/**
 * Qué tan seguro es que sea el mismo cliente.
 *
 * - `alta`   → el RFC coincide Y el nombre se parece, o coincide el teléfono: se **frena** y se pide confirmar.
 * - `media`  → una señal fuerte sola (RFC con otro nombre, o nombre + mismo CP): se **avisa**.
 * - `baja`   → sólo el nombre se parece: se **muestra**, sin frenar. Los siete homónimos viven aquí.
 */
export function fuerzaDe(senales: readonly SenalDuplicado[]): PosibleDuplicado['fuerza'] {
  const tiene = (s: SenalDuplicado) => senales.includes(s);
  if (tiene('telefono')) return 'alta';
  if (tiene('rfc')) return tiene('nombre') ? 'alta' : 'media';
  if (tiene('nombre')) return tiene('codigo_postal') ? 'media' : 'baja';
  return 'baja';
}

/** Por qué se está mostrando esta ficha, en una línea y en llano. */
export function porqueDe(senales: readonly SenalDuplicado[], homonimos: number): string {
  const partes: string[] = [];
  if (senales.includes('rfc')) partes.push('mismo RFC');
  if (senales.includes('telefono')) partes.push('mismo teléfono');
  if (senales.includes('nombre')) partes.push('nombre muy parecido');
  if (senales.includes('codigo_postal')) partes.push('mismo código postal');
  const base = partes.length ? partes.join(' · ') : 'parecido';
  // El homónimo se DICE: un nombre que ya se repite en Kepler no prueba nada por sí solo.
  if (senales.includes('nombre') && !senales.includes('rfc') && !senales.includes('telefono') && homonimos > 2) {
    return `${base} — ojo: ese nombre ya lo usan ${homonimos} clientes distintos en Kepler`;
  }
  return base;
}

/** Ordena lo que ve la persona: primero lo más probable, y entre iguales por clave. */
export function ordenarDuplicados(ds: readonly PosibleDuplicado[]): PosibleDuplicado[] {
  const peso = { alta: 0, media: 1, baja: 2 } as const;
  return [...ds].sort((x, y) => peso[x.fuerza] - peso[y.fuerza] || x.clave.localeCompare(y.clave));
}

/**
 * ¿Hay que pedir confirmación antes de guardar?
 *
 * Fuerza alta, **o** el RFC repetido aunque el nombre no se parezca. ⛔ Lo segundo no se afloja a
 * propósito: hoy ya frena y 17 de los 38 RFC repetidos son legítimos (una persona física y su
 * negocio), pero quitar un freno que existe es una decisión de negocio, no una de diseño. Lo que
 * cambia es que ahora también frena el teléfono repetido, que antes no miraba nadie.
 */
export const frena = (ds: readonly PosibleDuplicado[]): boolean =>
  ds.some((d) => d.fuerza === 'alta' || d.senales.includes('rfc'));

/** Qué tan pronto conviene decidir un grupo. Una sola clave viva se decide en segundos: la otra ya no vende. */
const turno = (g: GrupoDuplicado): number => (g.activas === 1 ? 0 : g.activas > 1 ? 1 : 2);

/**
 * `[ALC.10.4.2]` En qué orden se revisan los grupos: lo pendiente primero; de eso, lo que mueve el avance
 * (con alguna clave que vende) antes que lo que no, y lo fácil antes que lo difícil.
 */
export function ordenDeRevision(a: GrupoDuplicado, b: GrupoDuplicado): number {
  return Number(a.estado !== 'pendiente') - Number(b.estado !== 'pendiente')
    || turno(a) - turno(b)
    || Number(b.mismo_nombre) - Number(a.mismo_nombre)
    || (a.claves[0]?.clave ?? '').localeCompare(b.claves[0]?.clave ?? '');
}
