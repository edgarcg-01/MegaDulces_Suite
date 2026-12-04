import { cajaPeriodo, notaDinero, notasDeMetodo } from './mkt-venta-pdf';
import type { ReporteArmado, SeccionId } from './mkt-reporte';
import type { Semana, VentaSemana } from './mkt-ranking.service';

/** `[MKT.59]` Lo que el PDF del reporte decide por sí mismo (el dibujo es jsPDF). */
const semana: Semana = { lunes: '2026-11-09', domingo: '2026-11-15', numero: 46, hasta: '2026-11-15', en_curso: false };
const d = (o: Partial<VentaSemana> = {}): VentaSemana => ({
  semana, filtro: { canal: null, sucursal: null, zona: null },
  dinero_contrastado: { mostrador: true, preventa: false, ruta: false, mayoreo: false }, ...o,
} as VentaSemana);
const armado = (ids: SeccionId[]): ReporteArmado => ({
  titulo: 'R', nota: '', horizontal: false, avisoPersonal: false, vacio: false,
  secciones: ids.map((id) => ({ id, titulo: id, sub: '', tablas: [], aviso: null, renglones: 0, columnas: 0 })),
});

describe('[MKT.59] PDF del reporte', () => {
  it('una semana se nombra «SEMANA N» con sus días', () => {
    expect(cajaPeriodo(semana)).toEqual({ titulo: 'SEMANA 46', linea: '9 al 15 nov', archivo: 'S46' });
  });

  it('[negativa] un RANGO no se nombra como semana (el PDF decía «SEMANA 45» con un rango del 2 al 8 nov)', () => {
    const c = cajaPeriodo({ ...semana, lunes: '2026-11-02', domingo: '2026-11-08', numero: 45, rango: true, dias: 7 });
    expect(c.titulo).toBe('RANGO');
    expect(c.titulo).not.toContain('SEMANA');
    expect(c.linea).toBe('Del 2 al 8 nov · 7 días');
    expect(c.archivo).toBe('2026-11-02-AL-2026-11-08');
  });

  it('[MKT.31] la nota del dinero dice qué canales no se han contrastado; sólo Sucursales, ninguno', () => {
    expect(notaDinero(d())).toBe('Dinero de Ruta vecinal, Ruta directa, Telemarketing: todavía sin contrastar contra el total de los documentos de Kepler.');
    expect(notaDinero(d({ filtro: { canal: 'mostrador', sucursal: null, zona: null } }))).toBe('Dinero contrastado contra el total de los documentos de Kepler.');
  });

  it('las notas de método son SÓLO de lo que el reporte lleva', () => {
    const soloNoActivas = notasDeMetodo(armado(['no_activas']), d());
    expect(soloNoActivas).toHaveLength(1);
    expect(soloNoActivas[0]).toContain('No activa');
    const activas = notasDeMetodo(armado(['activas']), d());
    expect(activas.some((n) => n.startsWith('Paquetes ='))).toBe(true);
    expect(activas.some((n) => n.includes('sin contrastar'))).toBe(true);
    expect(activas.some((n) => n.startsWith('Vendedores'))).toBe(false);
  });

  it('en un rango, la nota del objetivo dice que se prorratea', () => {
    expect(notasDeMetodo(armado(['activas']), d({ semana: { ...semana, rango: true, dias: 7 } }))[0]).toContain('se prorratea por días');
  });
});
