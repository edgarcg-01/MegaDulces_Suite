import type { HrOtraPlazaDia } from '@megadulces/contracts';
import type { AsistenciaPersonas } from './asistencia-persona';
import { sedeDe, type FilaEstancia } from './cruces';

/**
 * Fase RH · `[RH.30.4]` — «Marcó en otra plaza» en la celda del día. Quien entra aquí y sale en otra tienda se veía con
 * una sola checada o como si hubiera salido antes, y quien trabajó el día completo allá, con falta. Aquí sólo se AVISA:
 * no mueve faltas, retardo, horas ni horas extra. Los relojes de una misma sede no cuentan como otra plaza.
 * `[RH.30.8]` Lo único que quita: la propuesta de usar horas extra por «salir antes» (`faltoPorSalirMin`) del día en que
 * su última checada fue en otra plaza. No salió antes: terminó allá.
 */
const hhmm = (h: string): string => String(h || '').slice(0, 5);

export function conOtraPlaza(a: AsistenciaPersonas, siteCode: string, filas: FilaEstancia[], nombres: Map<string, string>): AsistenciaPersonas {
  const aqui = sedeDe(siteCode);
  const porDia = new Map<string, FilaEstancia[]>();
  const fechas = new Map<string, Set<string>>();
  for (const f of filas) {
    fechas.set(f.user_id, (fechas.get(f.user_id) ?? new Set()).add(f.fecha));
    const k = `${f.user_id}|${f.fecha}`;
    porDia.set(k, [...(porDia.get(k) ?? []), f]);
  }
  if (!porDia.size) return a;
  const delDia = (userId: string, fecha: string): HrOtraPlazaDia[] => {
    const todas = porDia.get(`${userId}|${fecha}`) ?? [];
    const mias = todas.filter((f) => sedeDe(f.site_code) === aqui);
    const primera = todas.map((f) => f.primera).sort()[0];
    const ultima = todas.map((f) => f.ultima).sort().at(-1);
    return todas.filter((f) => sedeDe(f.site_code) !== aqui).sort((x, y) => x.primera.localeCompare(y.primera)).map((f) => {
      const entro = f.primera === primera, salio = f.ultima === ultima;
      return {
        site_code: f.site_code, plaza: nombres.get(f.site_code) ?? f.site_code, primera: hhmm(f.primera), ultima: hhmm(f.ultima), marcas: f.marcas,
        momento: !mias.length ? 'todo' : entro && salio ? 'ambas' : salio ? 'salida' : entro ? 'entrada' : 'durante',
      };
    });
  };
  return {
    ...a,
    personas: a.personas.map((p) => {
      const otraPlaza: Record<string, HrOtraPlazaDia[]> = {};
      for (const fecha of p.userId ? (fechas.get(p.userId) ?? []) : []) {
        const otras = delDia(p.userId as string, fecha);
        if (otras.length) otraPlaza[fecha] = otras;
      }
      if (!Object.keys(otraPlaza).length) return p;
      const terminoAlla = (f: string) => (otraPlaza[f] ?? []).some((o) => o.momento === 'salida' || o.momento === 'ambas');
      // Sólo se rehace la semana que pierde una propuesta: lo demás del reporte queda tal cual.
      const quita = (s: (typeof p.semanas)[number]) => s.dias.some((dia) => dia.faltoPorSalirMin && terminoAlla(dia.fecha));
      if (!p.semanas.some(quita)) return { ...p, otraPlaza };
      const semanas = p.semanas.map((s) => (!quita(s) ? s : {
        ...s,
        dias: s.dias.map((dia) => {
          if (!dia.faltoPorSalirMin || !terminoAlla(dia.fecha)) return dia;
          const { faltoPorSalirMin: _quitado, ...resto } = dia;
          return resto;
        }),
      }));
      return { ...p, semanas, otraPlaza };
    }),
  };
}
