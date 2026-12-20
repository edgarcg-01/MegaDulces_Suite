import { cuadreDeLaDescarga, roturasDeLaDescarga, type ArchivoParaCuadre } from './cuadre-de-la-descarga';

// `[CSU.51]` R1.1 — Todos los lugares donde el saldo no sigue, con el MISMO recorrido del cuadre de Bancos (`[CB.73]`).
const archivo = (desde: string, hasta: string, abre: number, cierra: number, subido = `${hasta}T20:00:00.000000`): ArchivoParaCuadre =>
  ({ desde, hasta, abre, cierra, subido });

describe('[CSU.51] R1.1 roturasDeLaDescarga: dónde le faltan movimientos a una cuenta', () => {
  it('un día en medio sin archivo, en el que el saldo sí se movió: es hueco, con los días de los dos lados', () => {
    const r = roturasDeLaDescarga([archivo('2026-12-09', '2026-12-15', 900, 950), archivo('2026-12-03', '2026-12-07', 100, 200)], []);
    expect(r).toEqual([{ despues_de: '2026-12-07', antes_de: '2026-12-09', cierra: 200, abre: 900 }]);
  });

  it('un día sin archivo en el que el saldo no se movió no es hueco: no hubo movimientos que faltaran', () => {
    expect(roturasDeLaDescarga([archivo('2026-12-03', '2026-12-07', 100, 200), archivo('2026-12-09', '2026-12-15', 200, 950)], [])).toEqual([]);
  });

  it('da TODOS los huecos, no sólo el primero: uno viejo no tapa el de esta semana; el cuadre de Bancos sigue dando el primero', () => {
    const xs = [archivo('2026-11-01', '2026-11-18', 10, 20), archivo('2026-11-20', '2026-12-07', 30, 200), archivo('2026-12-09', '2026-12-15', 900, 950)];
    expect(roturasDeLaDescarga(xs, []).map((x) => [x.despues_de, x.antes_de])).toEqual([['2026-11-18', '2026-11-20'], ['2026-12-07', '2026-12-09']]);
    // Y sigue deteniéndose ahí: la descarga «llega» hasta antes del primer hueco, como antes de R1.1.
    expect(cuadreDeLaDescarga(xs, [], null, '2026-12-17')).toMatchObject({ rotura: { despues_de: '2026-11-18', antes_de: '2026-11-20' }, hasta: '2026-11-18', cuadra: false });
  });

  it('después de un hueco sigue con el saldo del archivo que rompió, no con el de antes', () => {
    const xs = [archivo('2026-12-01', '2026-12-04', 10, 20), archivo('2026-12-07', '2026-12-09', 50, 60), archivo('2026-12-10', '2026-12-11', 60, 70)];
    expect(roturasDeLaDescarga(xs, [])).toHaveLength(1);
  });

  it('un archivo encimado que abre en un saldo que la cuenta tuvo esa semana cuadra; si no lo tuvo, es hueco ese día', () => {
    const xs = [archivo('2026-12-01', '2026-12-10', 10, 90), archivo('2026-12-08', '2026-12-12', 55, 120)];
    expect(roturasDeLaDescarga(xs, [{ fecha: '2026-12-07', saldo: 55 }])).toEqual([]);
    expect(roturasDeLaDescarga(xs, [{ fecha: '2026-11-30', saldo: 55 }])).toEqual([{ despues_de: '2026-12-07', antes_de: '2026-12-08', cierra: 90, abre: 55 }]);
  });

  it('sin archivos no hay huecos que decir (la cuenta que nunca se subió ya sale como atrasada)', () => {
    expect(roturasDeLaDescarga([], [])).toEqual([]);
  });
});
