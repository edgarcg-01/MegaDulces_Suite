import type { HrCeldaCostoDto, HrPersonasCostoDto } from '@megadulces/contracts';
import {
  agruparCosto, avisosDelPeriodo, celdasDelPeriodo, consultaDeCelda, cuadraConCelda, diaDeCorte, dinero,
  mesCorto, mesLargo, mesesDelPeriodo, normalizarPeriodo, periodoPorOmision, porcentaje, porqueAparte,
  rangoEnPalabras, textoAsignacion, tituloCelda, totalesDelPeriodo, type GrupoCosto, type PeriodoCosto,
} from './costo-nomina-formato';

function celda(p: Partial<HrCeldaCostoDto> & { mes: string; totalCentavos: number }): HrCeldaCostoDto {
  const cuotas = p.cuotasCentavos ?? Math.round(p.totalCentavos / 5);
  return {
    sucursal: { codigo: '01', nombre: 'Sucursal uno' },
    area: { codigo: 'VEN', nombre: 'Ventas' },
    asignacion: 'propuesto',
    percepcionesCentavos: p.totalCentavos - cuotas,
    cuotasCentavos: cuotas,
    personas: 3,
    departamentos: ['VENTAS 01'],
    personasSinRecibo: 0,
    ...p,
  };
}

const SUC_01 = { codigo: '01', nombre: 'Sucursal uno' };
const SUC_07 = { codigo: '07', nombre: 'Sucursal siete' };
const VEN = { codigo: 'VEN', nombre: 'Ventas' };
const ALM = { codigo: 'ALM', nombre: 'Almacén' };

/** Un año chico con todo lo que la pantalla tiene que distinguir: sin área, sin sucursal y sin asignar. */
const CELDAS: HrCeldaCostoDto[] = [
  celda({ mes: '2026-01', sucursal: SUC_01, area: VEN, totalCentavos: 1_000_000_00 }),
  celda({ mes: '2026-01', sucursal: SUC_01, area: ALM, totalCentavos: 250_000_37 }),
  celda({ mes: '2026-01', sucursal: SUC_07, area: null, totalCentavos: 400_000_01 }),
  celda({ mes: '2026-01', sucursal: null, area: null, asignacion: 'sin_asignar', totalCentavos: 12_345_67 }),
  celda({ mes: '2026-02', sucursal: SUC_01, area: VEN, totalCentavos: 1_100_000_00 }),
  celda({ mes: '2026-02', sucursal: SUC_07, area: VEN, totalCentavos: 300_000_00 }),
  celda({ mes: '2026-02', sucursal: null, area: ALM, totalCentavos: 50_000_00 }),
  celda({ mes: '2026-03', sucursal: SUC_07, area: null, totalCentavos: 410_000_99 }),
  celda({ mes: '2025-12', sucursal: SUC_01, area: VEN, totalCentavos: 999_999_99 }),
];
const MESES = ['2026-03', '2026-02', '2026-01', '2025-12'];
const ANIO: PeriodoCosto = { desde: '2026-01', hasta: '2026-03' };

const suma = (xs: readonly { totalCentavos: number }[]) => xs.reduce((t, x) => t + x.totalCentavos, 0);

/** `[NE.3.4]` R2 — lo del costo de nómina que puede estar mal sin que se vea. */
describe('[NE.3.4] el costo de nómina en pantalla', () => {
  describe('⭐ lo agrupado suma el total del periodo', () => {
    const total = suma(celdasDelPeriodo(CELDAS, ANIO));

    it('por sucursal: la suma de los grupos es el total del periodo, al centavo', () => {
      const g = agruparCosto(CELDAS, ANIO, 'sucursal');
      expect(suma(g)).toBe(total);
      expect(total).toBe(totalesDelPeriodo(celdasDelPeriodo(CELDAS, ANIO)).totalCentavos);
      expect(total).toBe(1_000_000_00 + 250_000_37 + 400_000_01 + 12_345_67 + 1_100_000_00 + 300_000_00 + 50_000_00 + 410_000_99);
    });

    it('por área: la misma suma, aunque los grupos sean otros', () => {
      expect(suma(agruparCosto(CELDAS, ANIO, 'area'))).toBe(total);
    });

    it('cada grupo es la suma de sus renglones, en total, en percepciones, en cuotas y mes por mes', () => {
      for (const vista of ['sucursal', 'area'] as const) {
        for (const g of agruparCosto(CELDAS, ANIO, vista)) {
          expect(suma(g.hijos)).toBe(g.totalCentavos);
          expect(g.hijos.reduce((t, h) => t + h.percepcionesCentavos, 0)).toBe(g.percepcionesCentavos);
          expect(g.hijos.reduce((t, h) => t + h.cuotasCentavos, 0)).toBe(g.cuotasCentavos);
          expect(g.percepcionesCentavos + g.cuotasCentavos).toBe(g.totalCentavos);
          for (const [mes, c] of Object.entries(g.porMes)) {
            expect(g.hijos.reduce((t, h) => t + (h.porMes[mes] ?? 0), 0)).toBe(c);
          }
        }
      }
    });

    it('la suma de cada mes por grupo es el total de ese mes', () => {
      const g = agruparCosto(CELDAS, ANIO, 'sucursal');
      const porMes = totalesDelPeriodo(celdasDelPeriodo(CELDAS, ANIO)).porMes;
      for (const mes of mesesDelPeriodo(MESES, ANIO)) {
        expect(g.reduce((t, x) => t + (x.porMes[mes] ?? 0), 0)).toBe(porMes[mes]);
      }
    });

    it('un mes fuera del periodo no entra', () => {
      const g = agruparCosto(CELDAS, ANIO, 'sucursal');
      expect(g.some((x) => '2025-12' in x.porMes)).toBe(false);
      const soloFebrero = agruparCosto(CELDAS, { desde: '2026-02', hasta: '2026-02' }, 'sucursal');
      expect(suma(soloFebrero)).toBe(1_100_000_00 + 300_000_00 + 50_000_00);
    });

    it('PRUEBA NEGATIVA: si se pierde una celda, la suma ya no da el total', () => {
      const g = agruparCosto(CELDAS.slice(1), ANIO, 'sucursal');
      expect(suma(g)).not.toBe(total);
    });

    it('cada celda queda en UN solo renglón, el de su mes', () => {
      const g = agruparCosto(CELDAS, ANIO, 'sucursal');
      const abiertas = g.flatMap((x) => x.hijos.flatMap((h) => Object.values(h.celdas)));
      expect(abiertas).toHaveLength(celdasDelPeriodo(CELDAS, ANIO).length);
      expect(new Set(abiertas).size).toBe(abiertas.length);
    });
  });

  describe('lo que falta asignar se distingue y va al final', () => {
    const nombres = (g: GrupoCosto[]) => g.map((x) => x.nombre);

    it('por sucursal: la que más cuesta primero; «Sin sucursal» y «Sin asignar» al final, en ese orden', () => {
      const g = agruparCosto(CELDAS, ANIO, 'sucursal');
      expect(nombres(g).slice(2)).toEqual(['Sin sucursal', 'Sin asignar']);
      expect(g[0].clave).toBe('sucursal:01');
      expect(g[0].totalCentavos).toBeGreaterThan(g[1].totalCentavos);
      expect(g.map((x) => x.tipo)).toEqual(['normal', 'normal', 'sin', 'sin_asignar']);
    });

    it('«Sin asignar» es su propio grupo: no se revuelve con «Sin área» en la vista por área', () => {
      const g = agruparCosto(CELDAS, ANIO, 'area');
      const sinArea = g.find((x) => x.nombre === 'Sin área');
      const sinAsignar = g.find((x) => x.nombre === 'Sin asignar');
      expect(sinArea?.totalCentavos).toBe(400_000_01 + 410_000_99);
      expect(sinAsignar?.totalCentavos).toBe(12_345_67);
      expect(g[g.length - 1].tipo).toBe('sin_asignar');
    });

    it('la sucursal se nombra, nunca se numera', () => {
      const g = agruparCosto(CELDAS, ANIO, 'sucursal');
      for (const x of g) expect(x.nombre).not.toMatch(/^\d{2}$/);
    });
  });

  describe('los avisos del periodo', () => {
    it('«sin área» y «sin sucursal» incluyen lo sin asignar, igual que el servidor', () => {
      const a = avisosDelPeriodo(celdasDelPeriodo(CELDAS, ANIO));
      expect(a.sinAreaCentavos).toBe(400_000_01 + 12_345_67 + 410_000_99);
      expect(a.sinSucursalCentavos).toBe(12_345_67 + 50_000_00);
      expect(a.sinAsignarCentavos).toBe(12_345_67);
    });

    it('todo propuesto se dice así; una parte, como parte; nada, no se dice', () => {
      expect(avisosDelPeriodo(CELDAS).asignacion).toBe('propuesta');
      const mezcla = [...CELDAS, celda({ mes: '2026-01', asignacion: 'confirmado', totalCentavos: 100 })];
      expect(avisosDelPeriodo(mezcla).asignacion).toBe('parte_propuesta');
      const confirmado = [celda({ mes: '2026-01', asignacion: 'confirmado', totalCentavos: 100 })];
      expect(avisosDelPeriodo(confirmado).asignacion).toBeNull();
      expect(textoAsignacion('propuesta')).toBe('Asignación propuesta: RH no la ha confirmado.');
      expect(textoAsignacion(null)).toBeNull();
    });

    it('lo sin asignar no cuenta como propuesto ni como confirmado', () => {
      const soloSinAsignar = [celda({ mes: '2026-01', sucursal: null, area: null, asignacion: 'sin_asignar', totalCentavos: 5 })];
      expect(avisosDelPeriodo(soloSinAsignar).asignacion).toBeNull();
    });
  });

  describe('el periodo', () => {
    it('abre con el año del mes más reciente, hasta ese mes', () => {
      expect(periodoPorOmision(MESES)).toEqual({ desde: '2026-01', hasta: '2026-03' });
      expect(periodoPorOmision(['2027-01', '2026-12'])).toEqual({ desde: '2027-01', hasta: '2027-01' });
      expect(periodoPorOmision([])).toBeNull();
    });

    it('lo que no es un mes con nómina cae al de por omisión, y un rango al revés se voltea', () => {
      expect(normalizarPeriodo(MESES, '2026-03', '2026-01')).toEqual({ desde: '2026-01', hasta: '2026-03' });
      expect(normalizarPeriodo(MESES, 'basura', null)).toEqual({ desde: '2026-01', hasta: '2026-03' });
      expect(normalizarPeriodo(MESES, '2026-02', '2030-01')).toEqual({ desde: '2026-02', hasta: '2026-03' });
      expect(normalizarPeriodo([], '2026-01', '2026-02')).toBeNull();
    });

    it('las columnas van del mes más viejo al más nuevo', () => {
      expect(mesesDelPeriodo(MESES, ANIO)).toEqual(['2026-01', '2026-02', '2026-03']);
    });

    it('un mes a medias dice hasta qué día; uno completo, no', () => {
      expect(diaDeCorte('2026-12', '2026-12-11')).toBe(11);
      expect(diaDeCorte('2026-11', '2026-11-30')).toBeNull();
      expect(diaDeCorte('2026-11', '2026-12-11')).toBeNull();
      expect(diaDeCorte('2026-02', null)).toBeNull();
    });

    it('en palabras', () => {
      expect(mesLargo('2026-03')).toBe('marzo de 2026');
      expect(mesCorto('2026-03')).toBe('mar');
      expect(mesCorto('2026-03', true)).toBe('mar 2026');
      expect(rangoEnPalabras('2026-01', '2026-12')).toBe('enero a diciembre de 2026');
      expect(rangoEnPalabras('2026-03', '2026-03')).toBe('marzo de 2026');
      expect(rangoEnPalabras('2026-11', '2027-01')).toBe('noviembre de 2026 a enero de 2027');
    });
  });

  describe('lo no medido no se pinta como cero', () => {
    it('dinero sin dato es «—»; con dato, en pesos y centavos', () => {
      expect(dinero(null)).toBe('—');
      expect(dinero(undefined)).toBe('—');
      expect(dinero(Number.NaN)).toBe('—');
      expect(dinero(123456789)).toBe('$1,234,567.89');
      expect(dinero(0)).toBe('$0.00');
    });

    it('sin total no hay porcentaje; uno chico no se redondea a cero', () => {
      expect(porcentaje(5, 0)).toBe('—');
      expect(porcentaje(1, 1000)).toBe('menos de 1 %');
      expect(porcentaje(0, 1000)).toBe('0 %');
      expect(porcentaje(386, 1000)).toBe('39 %');
    });
  });

  describe('la celda abierta', () => {
    it('pide al servidor la misma llave con la que se armó', () => {
      expect(consultaDeCelda(celda({ mes: '2026-02', sucursal: SUC_07, area: null, totalCentavos: 1 })))
        .toEqual({ mes: '2026-02', sucursal: '07', area: null, sinAsignar: false });
      expect(consultaDeCelda(celda({ mes: '2026-01', sucursal: null, area: null, asignacion: 'sin_asignar', totalCentavos: 1 })))
        .toEqual({ mes: '2026-01', sucursal: null, area: null, sinAsignar: true });
    });

    it('cuadra sólo si las personas suman exactamente la celda', () => {
      const c = celda({ mes: '2026-01', totalCentavos: 300 });
      const persona = (total: number) => ({ codigo: 'X', nombre: null, percepcionesCentavos: total, cuotasCentavos: 0, totalCentavos: total, semanas: [] });
      const p: HrPersonasCostoDto = {
        mes: '2026-01', sucursal: c.sucursal, area: c.area, asignacion: 'propuesto', totalCentavos: 300,
        personas: [persona(200), persona(100)],
      };
      expect(cuadraConCelda(p, c)).toBe(true);
      expect(cuadraConCelda({ ...p, personas: [persona(200), persona(99)] }, c)).toBe(false);
      expect(cuadraConCelda({ ...p, totalCentavos: 301 }, c)).toBe(false);
    });

    it('el título nombra la sucursal y el área, y lo sin asignar se dice así', () => {
      expect(tituloCelda(celda({ mes: '2026-01', area: null, totalCentavos: 1 }))).toMatch(/ · Sin área$/);
      expect(tituloCelda(celda({ mes: '2026-01', asignacion: 'sin_asignar', sucursal: null, area: null, totalCentavos: 1 }))).toBe('Sin asignar');
    });

    it('cada concepto fuera del costo dice por qué', () => {
      expect(porqueAparte('subtotal')).toMatch(/dos veces/);
      expect(porqueAparte(null)).toMatch(/Sin clasificar/);
    });
  });
});
