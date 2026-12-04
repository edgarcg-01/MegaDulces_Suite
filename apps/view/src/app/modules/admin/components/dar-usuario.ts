/**
 * `[AU.49]` «Darle usuario» desde «Completar usuarios»: perfil, usuario y contraseña en un solo paso.
 *
 * Funciones puras: lo que el formulario propone y lo que no deja mandar. Las reglas son las MISMAS que el servidor
 * (`RenameUserDto`: 3–64 de `a-z0-9._-`; `UserWriteDto.password`: 6–128; `motivo_desvio` cuando el perfil se aparta
 * del que propone el puesto, `[OR.2]`), para que el botón no ofrezca lo que va a rebotar. El servidor vuelve a validar.
 */

export interface FormDarUsuario {
  perfil: string | null;
  usuario: string;
  clave: string;
  motivo: string;
}

const RE_USUARIO = /^[a-z0-9._-]{3,64}$/;

const limpio = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim();

/**
 * Usuario sugerido: `nombre.apellido` (primera palabra y primer apellido, sin acentos ni partículas).
 * «María José de la Rosa Pérez» → `maria.rosa`; «Carmen Rios Vega» → `carmen.rios`.
 */
export function sugerirUsuario(nombre: string | null | undefined): string {
  const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y']);
  const p = limpio(nombre ?? '').split(/\s+/).filter((w) => w && !PARTICULAS.has(w));
  if (!p.length) return '';
  // Con 3+ palabras, la 2a suele ser segundo nombre («Maria Jose Lopez») y el apellido es la penúltima.
  const apellido = p.length >= 4 ? p[p.length - 2] : p.length === 3 ? p[1] : p[1] ?? '';
  return [p[0], apellido].filter(Boolean).join('.').slice(0, 64);
}

/**
 * Contraseña inicial legible para dictarla: sin 0/O ni 1/l/I.
 * ⚠️ El servidor marca `must_change_password`, pero (medido 2026-12-04) ninguna app lo lee ni hay forma de que la
 * persona cambie su propia contraseña: la pantalla NO promete que se la cambiará.
 */
export function generarClave(azar: (n: number) => number = (n) => Math.floor(Math.random() * n)): string {
  const L = 'abcdefghjkmnpqrstuvwxyz';
  const N = '23456789';
  const pick = (s: string, k: number) => Array.from({ length: k }, () => s[azar(s.length)]).join('');
  return pick(L, 4) + pick(N, 4);
}

/** ¿El perfil elegido se aparta del que propone el puesto? (entonces el servidor pide motivo). */
export function hayDesvio(perfil: string | null, propuesto: string | null): boolean {
  return !!perfil && !!propuesto && perfil !== propuesto;
}

/** Qué falta para mandar, en palabras de quien lo llena; `null` = listo. */
export function problemaDarUsuario(f: FormDarUsuario, propuesto: string | null): string | null {
  if (!f.perfil || f.perfil === 'sin_acceso') return 'Elige su perfil de acceso.';
  const u = f.usuario.trim().toLowerCase();
  if (!RE_USUARIO.test(u)) return 'El usuario lleva de 3 a 64 letras, números, «.», «_» o «-», sin espacios.';
  if (f.clave.length < 6) return 'La contraseña lleva al menos 6 caracteres.';
  if (f.clave.length > 128) return 'La contraseña es demasiado larga.';
  if (hayDesvio(f.perfil, propuesto) && f.motivo.trim().length < 5) {
    return `Su puesto propone «${propuesto}»: escribe por qué le das otro perfil.`;
  }
  return null;
}
