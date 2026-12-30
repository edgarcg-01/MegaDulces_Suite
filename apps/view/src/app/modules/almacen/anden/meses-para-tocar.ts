/** Un semestre por renglón, con sus seis meses: la caducidad se toca, no se teclea. */
export interface Semestre { anio: string; llave: string; meses: { mes: string; texto: string; paso: boolean }[] }

const CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** Tres años: de lo recibido con fecha (medido el 2026-12-29), todo caduca dentro de 36 meses. Lo demás, a un toque. */
export const SEMESTRES_A_LA_VISTA = 6;
/** Un dulce no caduca a más de 10 años (igual que al teclearla). */
const MAX_SEMESTRES = 21;

/** `hoy`: `AAAA-MM-DD` en la Ciudad de México. `pagina` 0 empieza en el semestre de hoy; los meses que ya pasaron no se tocan. */
export function semestres(hoy: string, pagina: number): Semestre[] {
  const [a, m] = [Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7))];
  const primero = a * 2 + (m > 6 ? 1 : 0) + Math.max(0, pagina) * SEMESTRES_A_LA_VISTA;
  return Array.from({ length: SEMESTRES_A_LA_VISTA }, (_, i) => {
    const s = primero + i;
    const anio = String(Math.floor(s / 2));
    const desde = s % 2 ? 7 : 1;
    return {
      anio, llave: `${anio}-${desde}`,
      meses: Array.from({ length: 6 }, (_x, k) => {
        const mes = `${anio}-${String(desde + k).padStart(2, '0')}`;
        return { mes, texto: CORTOS[desde + k - 1], paso: mes < hoy.slice(0, 7) };
      }),
    };
  });
}

export function hayMasSemestres(pagina: number): boolean {
  return (pagina + 1) * SEMESTRES_A_LA_VISTA < MAX_SEMESTRES;
}

/** La página donde está un mes ya anotado, para que se vea marcado. */
export function paginaDelMes(hoy: string, mes: string | null | undefined): number {
  if (!mes) return 0;
  const s = (t: string): number => Number(t.slice(0, 4)) * 2 + (Number(t.slice(5, 7)) > 6 ? 1 : 0);
  return Math.max(0, Math.floor((s(mes) - s(hoy)) / SEMESTRES_A_LA_VISTA));
}

/** «agosto de 2027», para quien lo oye en vez de verlo. */
export function mesEnPalabras(mes: string): string {
  return new Date(`${mes}-15T12:00:00Z`).toLocaleDateString('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
