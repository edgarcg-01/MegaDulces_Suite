import type {
  CasillaFichaCliente,
  CasillaPedida,
  HallazgoCambioFicha,
} from '@megadulces/contracts';
import { ROTULO_CASILLA } from '@megadulces/contracts';

/**
 * `[ALC.7.2]` — **Las reglas de corregir una ficha**, puras y sin base de datos. Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_ALC_ANEXO_CONCENTRADOR_2026-12-03.md` §7.4 y **D27**
 * (Edgar, 2026-12-11: sólo identidad).
 *
 * ── Qué bloquea y qué avisa, y por qué ───────────────────────────────────────────────────────
 * **Bloquea** lo que se sabe: un formato que el SAT o Kepler definen (RFC, CURP, código postal,
 * teléfono, correo). **Avisa** lo que no se midió: el largo. El tope real de cada casilla vive en
 * **Kepler**, no en el ODS —ahí todas son `text` sin tope—, así que lo único medible desde aquí es
 * el valor más largo que ya convive en esas columnas: nombre 72, direcciones 40, estado 31,
 * correo 42 (medido el 2026-12-11 sobre 24,942 fichas). Eso es un **piso conocido**, no un tope:
 * pasarlo puede funcionar. Por eso avisa y no bloquea — bloquear por un número que no medí sería
 * inventarlo (ley 12).
 *
 * ── Lo que la basura heredada enseña ─────────────────────────────────────────────────────────
 * Limpiando el retorno de carro, **128** RFC pasan de 13 caracteres y **314** de 24,266 no tienen
 * formato válido; hay **98** códigos postales que no son cinco dígitos y **9** CURP de 19. Esas
 * fichas existen y se pueden seguir corrigiendo: la regla juzga el valor **nuevo**, nunca el que ya
 * estaba. Lo contrario dejaría sin corregir justo las fichas que peor están.
 * ⚠️ Y el número correcto salió de limpiar `\r` primero: `btrim()` a secas **no lo quita**, y sin
 * eso los RFC fuera de rango parecían 310 en vez de 128.
 */

/** Recorta espacios y los caracteres de control que el ERP guarda pegados (`\r`, `\n`, tab). */
export const limpiarValor = (v: unknown): string =>
  v == null ? '' : String(v).replace(/^[\s\u00a0]+/u, '').replace(/[\s\u00a0]+$/u, '');

/** Sólo dígitos, como ya lo hace el alta para `kdud.c7`. */
export const soloDigitos = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

/** Las casillas que son un teléfono. */
const TELEFONOS: ReadonlySet<string> = new Set(['c7', 'c8', 'c9']);

/** El piso conocido de largo por casilla: lo más largo que ya vive en Kepler. NO es el tope real. */
const LARGO_CONOCIDO: Readonly<Record<string, number>> = Object.freeze({
  c3: 72, c4: 40, c5: 40, c6: 31, c11: 42,
});

const RFC = /^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/;
const CURP = /^[A-Z]{4}[0-9]{6}[HM][A-Z]{5}[A-Z0-9][0-9]$/;
const CP = /^[0-9]{5}$/;
/** Deliberadamente laxo: valida la forma, no la existencia del buzón. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Deja el valor como va a quedar en Kepler. **Es el único lugar donde se normaliza**: lo que sale
 * de aquí es lo que se compara contra la base y lo que se escribe (ley 2).
 */
export function normalizarCasilla(campo: CasillaFichaCliente, valor: unknown): string {
  const v = limpiarValor(valor);
  if (TELEFONOS.has(campo)) return soloDigitos(v);
  if (campo === 'c10' || campo === 'c30') return v.toUpperCase();
  if (campo === 'c27') return soloDigitos(v);
  if (campo === 'c11') return v.toLowerCase();
  return v;
}

function revisarUna(campo: CasillaFichaCliente, valor: string, crudo: string): HallazgoCambioFicha[] {
  const h: HallazgoCambioFicha[] = [];
  const rotulo = ROTULO_CASILLA[campo];
  const avisa = (mensaje: string) => h.push({ campo, gravedad: 'aviso', mensaje });
  const bloquea = (mensaje: string) => h.push({ campo, gravedad: 'bloquea', mensaje });

  // Vaciar una casilla es un acto legítimo (un teléfono que ya no existe), salvo el nombre.
  // ⛔ Pero sólo si venía vacía: si la normalización la vació —"abcde" en un código postal, letras
  // en un teléfono— eso NO es vaciar, es un valor que no se entiende, y pasarlo por vaciado
  // borraría el dato bueno que hay en Kepler sin que nadie lo pidiera.
  if (valor === '') {
    if (campo === 'c3') bloquea('El nombre no puede quedar vacío.');
    else if (crudo !== '') bloquea(`${rotulo}: "${crudo}" no se entiende. Para dejarla vacía, borra el contenido.`);
    return h;
  }

  if (TELEFONOS.has(campo)) {
    if (valor.length !== 10) bloquea(`${rotulo}: un teléfono de México son 10 dígitos; éste trae ${valor.length}.`);
  } else if (campo === 'c10') {
    if (!RFC.test(valor)) bloquea('El RFC no tiene la forma que pide el SAT (12 o 13 caracteres).');
  } else if (campo === 'c30') {
    if (valor.length !== 18) bloquea(`La CURP son 18 caracteres; ésta trae ${valor.length}.`);
    else if (!CURP.test(valor)) bloquea('La CURP no tiene la forma que pide RENAPO.');
  } else if (campo === 'c27') {
    if (!CP.test(valor)) bloquea(`El código postal son 5 dígitos; éste trae ${valor.length}.`);
  } else if (campo === 'c11') {
    if (!EMAIL.test(valor)) bloquea('El correo no tiene forma de correo.');
  }

  const piso = LARGO_CONOCIDO[campo];
  if (piso && valor.length > piso) {
    avisa(`${rotulo}: lo más largo que hoy convive en Kepler son ${piso} caracteres y éste trae ${valor.length}. Puede que no quepa.`);
  }
  return h;
}

/** Normaliza, quita lo que no cambia y junta los hallazgos. No toca la base. */
export function revisarCambioFicha(
  cambios: readonly CasillaPedida[],
  motivo: string,
  permitidas: ReadonlySet<string>,
): { hallazgos: HallazgoCambioFicha[]; limpios: { campo: CasillaFichaCliente; valor: string }[] } {
  const hallazgos: HallazgoCambioFicha[] = [];
  const limpios: { campo: CasillaFichaCliente; valor: string }[] = [];

  if (limpiarValor(motivo).length < 3) {
    hallazgos.push({ campo: '', gravedad: 'bloquea', mensaje: 'Escribe por qué se corrige la ficha.' });
  }
  if (!cambios.length) {
    hallazgos.push({ campo: '', gravedad: 'bloquea', mensaje: 'No hay ninguna casilla que cambiar.' });
    return { hallazgos, limpios };
  }

  const vistas = new Set<string>();
  for (const c of cambios) {
    const campo = c?.campo;
    // ⛔ D27: fuera de identidad no se corrige desde la Suite, aunque Kepler lo permita.
    if (!campo || !permitidas.has(campo)) {
      hallazgos.push({
        campo: String(campo ?? ''),
        gravedad: 'bloquea',
        mensaje: `La casilla "${String(campo ?? '')}" no se corrige desde la Suite: sólo las de identidad.`,
      });
      continue;
    }
    if (vistas.has(campo)) {
      hallazgos.push({ campo, gravedad: 'bloquea', mensaje: `${ROTULO_CASILLA[campo]} viene dos veces con valores distintos.` });
      continue;
    }
    vistas.add(campo);
    const crudo = limpiarValor(c.valor);
    const valor = normalizarCasilla(campo, c.valor);
    hallazgos.push(...revisarUna(campo, valor, crudo));
    limpios.push({ campo, valor });
  }
  return { hallazgos, limpios };
}

export const bloqueaCambio = (h: readonly HallazgoCambioFicha[]): boolean =>
  h.some((x) => x.gravedad === 'bloquea');

export const avisaCambio = (h: readonly HallazgoCambioFicha[]): boolean =>
  h.some((x) => x.gravedad === 'aviso');
