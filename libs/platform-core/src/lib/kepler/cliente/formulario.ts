/**
 * `[CC.40]` `[CSU.GL.2]` **Las piezas con que se arma el formulario que la pantalla de Kepler le manda a `libKDoc.DocNew`.**
 * Nacieron en el cobro CFDI (`cobro-docnew.armador.ts`) y la factura global usa las mismas: la forma de un combo, la de la
 * sesión y cómo escribe los números el script no dependen del documento.
 *
 * Puro: sin red ni base de datos. No sabe qué es un cobro ni una factura (ley 7).
 */
import type { KHijo, KNodo } from './mensaje';

/** Versión del cliente de Kepler, medida en las dos capturas (2026-12-10 y 2026-12-14). */
export const DLL_CLIENTE_KEPLER = '202406010';

export const campoKepler = (nombre: string, valor = '', hijos: KHijo[] = []): KHijo => ({ tipo: 'elm', nodo: { nombre, valor, hijos } });
export const atributoDeCampo = (nombre: string, valor: string): KHijo => ({ tipo: 'att', nombre, valor });

/** Un combo de la pantalla: el valor, sus columnas `c*`, el alias de su catálogo y las filas `r*`. */
export function comboKepler(valor: string, columnas: string[], alias: [string, number][]): KHijo {
  const hijos: KHijo[] = columnas.map((c, i) => campoKepler(`c${i}`, c));
  for (const [nombre, i] of alias) hijos.push(campoKepler(nombre, columnas[i]));
  const filas = [...columnas, ...alias.map(([, i]) => columnas[i])];
  // las filas `r*` repiten las columnas y luego los alias, en ese orden
  filas.forEach((x, i) => hijos.push(campoKepler(`r${i}`, x)));
  return campoKepler('', valor, hijos);
}

export function conNombreKepler(h: KHijo, nombre: string): KHijo {
  if (h.tipo !== 'elm') return h;
  return { tipo: 'elm', nodo: { ...h.nodo, nombre } };
}

/** El hijo-elemento directo con ese nombre (no baja a los nietos: para eso está `buscar`). */
export const hijoKepler = (n: KNodo | undefined, nombre: string): KNodo | undefined =>
  n?.hijos.flatMap((h) => (h.tipo === 'elm' && h.nodo.nombre === nombre ? [h.nodo] : []))[0];
export const valorKepler = (n: KNodo | undefined, nombre: string): string | undefined => hijoKepler(n, nombre)?.valor;

/** Número como lo escribe el script de la pantalla (sin ceros de más; hasta 6 decimales). */
export function numeroKepler(x: number): string {
  if (!Number.isFinite(x)) throw new Error(`número inválido: ${x}`);
  return String(Number(x.toFixed(6)));
}

export interface SesionDeFormulario {
  usuario: string;
  rol: string;
  idioma?: string;
  nombreUsuario: string;
  /** Hoy en el servidor, `YYYY-MM-DD`. */
  fechaServidor: string;
  /** La sucursal del usuario en Kepler, o `*` si ve todas. */
  sucursalDeTrabajo?: string;
}

/** El bloque `k_session` de una página: quién la abre, con qué fechas de trabajo y con qué parámetros. */
export function sesionDeFormulario(s: SesionDeFormulario, pagina: string, params: KHijo[], n: number): KHijo {
  const [anio] = s.fechaServidor.split('-');
  return campoKepler('k_session', '', [
    campoKepler('kplName', pagina),
    campoKepler('DllCliVer', DLL_CLIENTE_KEPLER),
    campoKepler('user', '', [atributoDeCampo('name', s.usuario), atributoDeCampo('role', s.rol), atributoDeCampo('language', s.idioma ?? 'ESPAÑOL')]),
    campoKepler('temp', '', [
      atributoDeCampo('k_workDate', '1'),
      atributoDeCampo('k_workYear', anio),
      atributoDeCampo('k_workMonth', '0'),
      atributoDeCampo('k_workDateIni', `${anio}-01-01`),
      atributoDeCampo('k_workDateEnd', `${anio}-01-30`),
      atributoDeCampo('k_srvDate', s.fechaServidor),
      atributoDeCampo('k_localDate', s.fechaServidor.replace(/-/g, '/')),
      atributoDeCampo('k_workBranch', s.sucursalDeTrabajo ?? '*'),
      atributoDeCampo('k_userName', s.nombreUsuario),
      atributoDeCampo('k_workCurrency', 'MXN'),
    ]),
    campoKepler('pagParam', '', [atributoDeCampo('nParam', String(n)), ...params]),
  ]);
}
