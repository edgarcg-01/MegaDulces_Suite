import type { FilaDia } from './asistencia-persona';
import { sedeDe } from './cruces';

/**
 * Fase RH · `[RH.34.2]` — LA CHECADA EN OTRA PLAZA CUENTA (David, con el «sí» de Edgar, 2026-12-22). Quien entraba en una
 * tienda y salía en otra se veía con una sola checada, y quien trabajó el día completo allá, con falta: `[RH.30.4]` sólo lo
 * avisaba. Ahora el día se arma con sus checadas de todas las plazas y cuenta en UNA sola: **la de su primera checada**.
 *
 * Por qué una sola: el banco de horas extra y el cierre son por plaza. Si el día contara en las dos, la hora extra se pagaría
 * dos veces. En la plaza que no se queda con el día, sus checadas de ese día salen del cálculo y el día queda justificado con
 * «Su día contó en …» (no es falta). Empate exacto: gana la plaza de código menor, para que las dos plazas decidan lo mismo.
 *
 * Sólo cubre a quien tiene sus códigos de las plazas ligados a una misma cuenta (`user_id`), como `[RH.30.4]`. Los relojes de
 * una misma sede (`sedeDe`) no son otra plaza.
 */
export interface AltaPlaza { user_id: string; site_code: string; codigo: string }
export interface ChecadasOtraPlaza { user_id: string; site_code: string; fecha: string; horas: string[] }
export interface RepartoOtraPlaza {
  filas: FilaDia[];
  /** Por código de ESTA plaza y fecha: la plaza donde contó su día (para justificarlo aquí). */
  contoEn: Map<string, Map<string, string>>;
}

const primera = (horas: readonly string[]): string | null => (horas.length ? [...horas].sort()[0] : null);

export function repartirOtraPlaza(
  siteCode: string, filas: readonly FilaDia[], altas: readonly AltaPlaza[], otras: readonly ChecadasOtraPlaza[], nombres: Map<string, string>,
): RepartoOtraPlaza {
  const aqui = sedeDe(siteCode);
  const contoEn = new Map<string, Map<string, string>>();
  // El código de cada cuenta en ESTA plaza (las filas son de este site_code).
  const codigoAqui = new Map<string, string>();
  for (const a of altas) if (a.site_code === siteCode && !codigoAqui.has(a.user_id)) codigoAqui.set(a.user_id, a.codigo);
  // Las checadas de otra sede, por código de aquí y fecha.
  const fuera = new Map<string, ChecadasOtraPlaza[]>();
  for (const o of otras) {
    const cod = codigoAqui.get(o.user_id);
    if (!cod || sedeDe(o.site_code) === aqui || !o.horas.length) continue;
    const k = `${cod}|${o.fecha}`;
    fuera.set(k, [...(fuera.get(k) ?? []), o]);
  }
  if (!fuera.size) return { filas: [...filas], contoEn };

  const salida: FilaDia[] = [];
  const vistos = new Set<string>();
  const decide = (cod: string, fecha: string, horasAqui: string[], nombreReloj: string): void => {
    const k = `${cod}|${fecha}`;
    vistos.add(k);
    const otrasDelDia = fuera.get(k);
    if (!otrasDelDia) { salida.push({ codigo: cod, nombreReloj, fecha, horas: horasAqui }); return; }
    // La primera checada de otra plaza (empate: la de código menor).
    const ganaFuera = otrasDelDia
      .map((o) => ({ site: o.site_code, h: primera(o.horas) as string }))
      .sort((x, y) => x.h.localeCompare(y.h) || x.site.localeCompare(y.site))[0];
    const pAqui = primera(horasAqui);
    const quedaAqui = pAqui !== null && (pAqui < ganaFuera.h || (pAqui === ganaFuera.h && siteCode < ganaFuera.site));
    if (quedaAqui) {
      const todas = [...new Set([...horasAqui, ...otrasDelDia.flatMap((o) => o.horas)])].sort();
      salida.push({ codigo: cod, nombreReloj, fecha, horas: todas });
      return;
    }
    // Su día es de la otra plaza: aquí sale del cálculo y se justifica.
    if (!contoEn.has(cod)) contoEn.set(cod, new Map());
    (contoEn.get(cod) as Map<string, string>).set(fecha, nombres.get(ganaFuera.site) ?? ganaFuera.site);
  };
  for (const f of filas) decide(f.codigo, f.fecha, f.horas, f.nombreReloj);
  // Días que sólo checó en otra plaza: aquí no tenía fila.
  for (const k of fuera.keys()) {
    if (vistos.has(k)) continue;
    const [cod, fecha] = k.split('|');
    decide(cod, fecha, [], '');
  }
  return { filas: salida, contoEn };
}

/** El texto con que se justifica aquí el día que contó en otra plaza. */
export const justificacionOtraPlaza = (plaza: string): string => `Su día contó en ${plaza}`;
