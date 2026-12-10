import type { HrPersonalSucursalDto, HrPreregistroBody, HrPreregistroCorregirBody } from '@megadulces/contracts';
import { Permission } from '../../core/constants/permissions';

/**
 * `[AU.46]` El formulario de «Completar registro» de la sucursal. `quien` = `'nueva'` (es alguien nuevo) o el
 * `user_id` de alguien que ya existe (los que la sucursal dio de alta a mano, o un candidato que propone el motor).
 */
export interface FormRegistro {
  quien: string;
  nombre: string;
  puesto: string | null;
  seccion: string;
  entrada: string;
  salida: string;
  comida: number | null;
  sabado: boolean;
  sabEntrada: string;
  sabSalida: string;
}

export const FORM_VACIO: FormRegistro = {
  quien: 'nueva', nombre: '', puesto: null, seccion: '', entrada: '', salida: '', comida: 60, sabado: false, sabEntrada: '', sabSalida: '',
};

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const palabras = (s: string) => s.trim().split(/\s+/).filter((p) => p.length > 1).length;

/**
 * Arma el cuerpo de `POST preregistro/:id` o dice qué falta, en palabras de la sucursal. El servidor vuelve a validar
 * todo (`errorDeHorario`, `validarAlta`): esto sólo evita mandar lo que ya se sabe que va a rebotar.
 */
export function cuerpoDelRegistro(f: FormRegistro): { body: HrPreregistroBody } | { error: string } {
  const nueva = f.quien === 'nueva';
  if (nueva && palabras(f.nombre) < 2) return { error: 'Escribe su nombre completo (nombre y apellidos).' };
  if (nueva && !f.puesto) return { error: 'Elige su puesto.' };
  if (!f.seccion.trim()) return { error: 'Elige su departamento en el reporte (sin él no entra al cierre semanal).' };
  if (!HORA.test(f.entrada) || !HORA.test(f.salida)) return { error: 'Escribe su hora de entrada y de salida.' };
  if (f.salida <= f.entrada) return { error: 'La salida tiene que ser después de la entrada.' };
  const comida = Number(f.comida ?? 0);
  if (!Number.isInteger(comida) || comida < 0 || comida > 180) return { error: 'La comida va en minutos, de 0 a 180.' };
  if (f.sabado) {
    if (!HORA.test(f.sabEntrada) || !HORA.test(f.sabSalida)) return { error: 'Escribe la entrada y la salida del sábado.' };
    if (f.sabSalida <= f.sabEntrada) return { error: 'La salida del sábado tiene que ser después de la entrada.' };
  }
  const horario: HrPreregistroBody['horario'] = {
    starts_at: f.entrada, ends_at: f.salida, lunch_minutes: comida, works_saturday: f.sabado,
    ...(f.sabado ? { saturday_starts_at: f.sabEntrada, saturday_ends_at: f.sabSalida } : {}),
  };
  const seccion = f.seccion.trim();
  return {
    body: nueva
      ? { nombre: f.nombre.trim(), puesto_code: f.puesto as string, seccion, horario }
      : { user_id: f.quien, seccion, horario },
  };
}

/** `[AU.51]` Lo que le falta a alguien de «Tu personal» para que Administración le pueda dar usuario. */
export type FaltaDato = 'nombre' | 'puesto' | 'nombre_y_puesto';

export const TEXTO_FALTA: Record<FaltaDato, string> = {
  nombre: 'falta nombre completo',
  puesto: 'falta puesto',
  nombre_y_puesto: 'falta nombre completo y puesto',
};

/**
 * `[AU.51]` Quien ya tiene usuario no entra (lo corrige Administración). Un nombre de una sola palabra es el apodo del
 * reloj (un nombre de pila, como «Zoraida»): con él no se le puede dar usuario a nadie. `(sin nombre)` es como llega un nombre vacío.
 */
export function faltaDato(p: Pick<HrPersonalSucursalDto, 'nombre' | 'puesto_code' | 'tiene_usuario'>): FaltaDato | null {
  if (p.tiene_usuario) return null;
  const sinNombre = !p.nombre || p.nombre === '(sin nombre)' || palabras(p.nombre) < 2;
  const sinPuesto = !p.puesto_code;
  if (sinNombre && sinPuesto) return 'nombre_y_puesto';
  if (sinNombre) return 'nombre';
  if (sinPuesto) return 'puesto';
  return null;
}

/** `[AU.51]` El cuerpo de «Corregir» o qué falta. El servidor vuelve a validar (y frena un nombre que ya es de otra persona). */
export function cuerpoDeCorreccion(nombre: string, puesto: string | null): { body: HrPreregistroCorregirBody } | { error: string } {
  const n = String(nombre ?? '').replace(/\s+/g, ' ').trim();
  if (n === '(sin nombre)' || palabras(n) < 2) return { error: 'Escribe su nombre completo (nombre y apellidos).' };
  if (!puesto) return { error: 'Elige su puesto.' };
  return { body: { nombre: n, puesto_code: puesto } };
}

/**
 * `[AU.47]` A dónde abre `/sucursal`: a la primera pantalla que la persona PUEDE abrir. Quien sólo registra personal
 * (sin la llave de Pendientes) rebotaba en Pendientes.
 */
export function destinoDeSucursal(tiene: (llave: Permission) => boolean): 'pendientes' | 'personal' {
  return !tiene(Permission.SUCURSAL_PENDIENTES_VER) && tiene(Permission.HR_PREREGISTRO_CAPTURAR) ? 'personal' : 'pendientes';
}

/** «hace 2 h», «ayer», «hace 5 días»: la última checada, para saber si sigue viniendo. */
export function haceCuanto(iso: string | null, ahora = new Date()): string {
  if (!iso) return 'sin checadas';
  const min = Math.max(0, Math.round((ahora.getTime() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ayer' : `hace ${d} días`;
}
