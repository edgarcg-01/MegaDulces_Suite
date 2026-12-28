/**
 * `[ICR.SEG.15]` R1: quién puede tomar un producto del seguimiento, ahora que lo cuenta cualquiera de la sucursal
 * (DS20) y que el primero que lo abre lo aparta (DS21, Edgar 2026-12-27).
 *
 * ⛔ Los valores esperados salen de las decisiones, calculados a mano. El caso que más importa es el de la ceguera:
 * hasta hoy vivía sólo en `repartir()`, que es justo lo que DS20 elimina, así que si `sePuedeTomar` dejara pasar a
 * quien contó el producto en el inventario, la regla se perdería sin que ninguna otra prueba lo notara.
 */
import { CADUCA_LA_TOMA_EN_MINUTOS, caduco, sePuedeTomar, type TareaQueSeToma } from './seguimiento';

const YO = 'u-yo';
const OTRA = 'u-otra';
const AHORA = new Date('2026-12-28T10:00:00.000Z');
const haceMinutos = (m: number) => new Date(AHORA.getTime() - m * 60_000);

const tarea = (t: Partial<TareaQueSeToma> = {}): TareaQueSeToma =>
  ({ status: 'pendiente', taken_by: null, taken_at: null, excluded_user_ids: null, ...t });

describe('[ICR.SEG.15] sePuedeTomar: la tarea está viva', () => {
  it('una pendiente sin dueño se toma', () => {
    expect(sePuedeTomar(tarea(), YO, AHORA)).toEqual({ puede: true });
  });
  it('lo asentado y lo cancelado no se toman', () => {
    expect(sePuedeTomar(tarea({ status: 'hecha' }), YO, AHORA)).toEqual({ puede: false, porque: 'no_esta_viva' });
    expect(sePuedeTomar(tarea({ status: 'cancelada' }), YO, AHORA)).toEqual({ puede: false, porque: 'no_esta_viva' });
  });
});

describe('[ICR.SEG.15] sePuedeTomar: la ceguera manda sobre todo lo demás', () => {
  it('quien contó el producto en el inventario NO lo recuenta, ni aunque esté libre', () => {
    expect(sePuedeTomar(tarea({ excluded_user_ids: [OTRA, YO] }), YO, AHORA))
      .toEqual({ puede: false, porque: 'la_contaste_en_el_inventario' });
  });
  it('y tampoco si él mismo la tenía apartada', () => {
    expect(sePuedeTomar(tarea({ status: 'tomada', taken_by: YO, taken_at: AHORA, excluded_user_ids: [YO] }), YO, AHORA))
      .toEqual({ puede: false, porque: 'la_contaste_en_el_inventario' });
  });
  it('quien no la contó sí puede, aunque otros sí la hayan contado', () => {
    expect(sePuedeTomar(tarea({ excluded_user_ids: [OTRA] }), YO, AHORA)).toEqual({ puede: true });
  });
});

describe('[ICR.SEG.15] sePuedeTomar: apartada por otra persona', () => {
  it('recién apartada por otra, no se toma', () => {
    expect(sePuedeTomar(tarea({ status: 'tomada', taken_by: OTRA, taken_at: haceMinutos(1) }), YO, AHORA))
      .toEqual({ puede: false, porque: 'la_tiene_otra_persona' });
  });
  it('apartada por otra y caducada, se toma', () => {
    expect(sePuedeTomar(tarea({ status: 'tomada', taken_by: OTRA, taken_at: haceMinutos(CADUCA_LA_TOMA_EN_MINUTOS) }), YO, AHORA))
      .toEqual({ puede: true });
  });
  it('la mía es mía, aunque esté vieja', () => {
    expect(sePuedeTomar(tarea({ status: 'tomada', taken_by: YO, taken_at: haceMinutos(600) }), YO, AHORA)).toEqual({ puede: true });
  });
});

describe('[ICR.SEG.15] caduco: una toma sin fecha se trata como caducada', () => {
  it('sin fecha, o con una fecha que no se entiende, caducó', () => {
    expect(caduco(null, AHORA)).toBe(true);
    expect(caduco('no es una fecha', AHORA)).toBe(true);
  });
  it('el límite son 15 minutos cumplidos, no 14', () => {
    expect(caduco(haceMinutos(14), AHORA)).toBe(false);
    expect(caduco(haceMinutos(15), AHORA)).toBe(true);
    expect(CADUCA_LA_TOMA_EN_MINUTOS).toBe(15);
  });
  it('acepta la fecha como texto, que es como llega de la base', () => {
    expect(caduco(haceMinutos(20).toISOString(), AHORA)).toBe(true);
    expect(caduco(haceMinutos(2).toISOString(), AHORA)).toBe(false);
  });
});
