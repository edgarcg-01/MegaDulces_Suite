// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga).
/**
 * `[ICR.RD2]` El cierre del conteo y reconteo de diferencias (Edgar, 2026-12-14, D31 y D35): lo confirmado ajusta
 * Kepler; lo que pasó a Prevención se queda como Kepler en CUALQUIER modo de cierre, con su motivo en palabras.
 *
 * Los valores esperados no salen del cierre: salen del modelo (`enPrevencion()`, el testigo de qué pasó a Prevención)
 * y de la regla de Edgar (D35, «Prevención no se mueve»).
 */
import { MODOS_DE_CIERRE, decidirAlCierre, type LecturaDelModelo, type ProductoAlCierre } from './cierre-con-ajuste';
import { lecturasDelModelo } from './recuento13.service';
import { PARAMETROS_DIFERENCIAS } from './reglas';
import { correr13mas13, generarAlmacen, personal } from './piso';

const lectura = (por: string, final: number, contado: number): LecturaDelModelo => ({ cajon: 'resuelto', por, contado, final, pendientes: [] });
const producto = (kepler: number, m: LecturaDelModelo, extra: Partial<ProductoAlCierre> = {}): ProductoAlCierre => ({
  kepler,
  modelo: m,
  sin_equivalencia: false,
  factores: [12],
  ...extra,
});

describe('[ICR.RD2] el cierre: lo que pasó a Prevención no mueve Kepler', () => {
  it.each([
    ['prevencion_reconteo_no_cuadra', 'el recuento ciego no cuadró'],
    ['prevencion_no_se_encontro', 'nadie lo encontró'],
    ['prevencion_sobrante', 'sobrante'],
    ['prevencion_corte', 'cerrar el recuento'],
  ])('%s: clase P, sin ajuste, en los dos modos, y el motivo dice por qué', (por, dice) => {
    for (const modo of MODOS_DE_CIERRE) {
      const d = decidirAlCierre(producto(40, lectura(por, 40, 31)), modo);
      expect(d).toMatchObject({ clase: 'P', ajusta: false, final: null, ajuste: 0 });
      expect(d.motivo).toContain('Prevención');
      expect(d.motivo).toContain(dice);
    }
  });

  it('gana a la clave, la unidad y la equivalencia: Prevención lo ve aunque tenga otro defecto', () => {
    const m = lectura('prevencion_reconteo_no_cuadra', 40, 480); // 480 = 40 × 12: la firma de un error de unidad
    expect(decidirAlCierre(producto(40, m, { sin_clave: true })).clase).toBe('P');
    expect(decidirAlCierre(producto(40, m, { sin_equivalencia: true })).clase).toBe('P');
    expect(decidirAlCierre(producto(40, m)).clase).toBe('P');
  });

  it('un motivo que el modelo agregue después se nombra tal cual, nunca en blanco', () => {
    expect(decidirAlCierre(producto(5, lectura('prevencion_otro', 5, 0))).motivo).toContain('otro');
  });

  it('lo que el reconteo SÍ resolvió sigue ajustando como confirmado (A1)', () => {
    const d = decidirAlCierre(producto(40, lectura('recuento_igual_al_primero', 31, 31)));
    expect(d).toMatchObject({ clase: 'A1', ajusta: true, final: 31, ajuste: -9 });
  });
});

describe('[ICR.RD2] a escala de La Piedad, en el piso simulado', () => {
  it('cada producto de Prevención cierra como P y ninguno ajusta; nada fuera de Prevención es P', () => {
    const alm = generarAlmacen('lp', { anaqueles: 200, niveles: 5, productos: 3287, enDos: 0.3, keplerDifiere: 0.25, fantasmas: 0.03 });
    const f = correr13mas13('lp', alm, personal(34, 12), { errorBase: 0.08, omision: 0.02 }, PARAMETROS_DIFERENCIAS);
    const prevencion = new Set(f.enPrevencion().map((p) => p.sku));
    expect(prevencion.size).toBeGreaterThan(0);

    const lecturas = lecturasDelModelo(f);
    for (const modo of MODOS_DE_CIERRE) {
      const enP = new Set<string>();
      let ajustan = 0;
      for (const [sku, m] of lecturas) {
        const d = decidirAlCierre({ kepler: alm.kepler[sku] ?? null, modelo: m, sin_equivalencia: false, factores: [], vendido_despues_del_corte: false }, modo);
        if (d.clase === 'P') {
          enP.add(sku);
          expect(d.ajusta).toBe(false);
        }
        if (d.ajusta) ajustan++;
      }
      expect(enP).toEqual(prevencion);
      expect(ajustan).toBeGreaterThan(0); // el cierre sigue ajustando lo confirmado
    }
  });
});
