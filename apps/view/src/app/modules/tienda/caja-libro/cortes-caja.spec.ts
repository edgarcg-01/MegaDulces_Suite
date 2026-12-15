/**
 * `[PDV.AUT]` AUT.2 R2 — Cómo se lee el corte de cada cajera en Arqueos por cajera. Los textos y montos esperados están
 * escritos a mano.
 */
import type { CorteCaja, CortesCajera, ExcepcionesCajera } from '@megadulces/contracts/pos/protocolo-caja';
import { cajerasConCortes, corteDe, cortesDe, diferenciaDelCorte, textoCorteCajera, textoDelCorte } from './excepciones-caja.service';

const resumen = (o: Partial<CortesCajera> = {}): CortesCajera => ({
  warehouse_code: '04', actor: 'ANA', nombre: 'Ana', practica: true, cortes: 1, cortes_con_diferencia: 0, cortes_sin_esperado: 0,
  faltante: 0, sobrante: 0, ultimo_corte: '2026-12-15T20:00:00.000Z', ...o,
});

const uno = (o: Partial<CorteCaja> = {}): CorteCaja => ({
  warehouse_code: '04', actor: 'ANA', contado_por: 'ANA', practica: true, occurred_at: '2026-12-15T20:00:00.000Z',
  contado: 1050, esperado: 1080, diferencia: -30, ...o,
});

const cajera = (o: Partial<ExcepcionesCajera> = {}): ExcepcionesCajera => ({
  warehouse_code: '04', actor: 'ANA', nombre: 'Ana', practica: true, tickets: 2, vendido_con_impuestos: 150,
  renglones_quitados: 0, quitado_con_impuestos: 0, correcciones_inmediatas: 0, tickets_cancelados: 0, cancelado_con_impuestos: 0,
  gaveta_aperturas: 1, gaveta_sin_orden: 0, retiros: 0, retirado: 0, ultimo_evento: '2026-12-15T18:00:00.000Z', ...o,
});

describe('[PDV.AUT] el corte de la caja en pantalla', () => {
  it('la celda: faltante y sobrante por separado, nunca neteados; sin diferencia dice que cuadra', () => {
    expect(textoCorteCajera(resumen({ faltante: 30, cortes_con_diferencia: 1 }))).toBe('Faltan $30.00');
    expect(textoCorteCajera(resumen({ cortes: 2, faltante: 30, sobrante: 30, cortes_con_diferencia: 2 }))).toBe('Faltan $30.00 · sobran $30.00');
    expect(textoCorteCajera(resumen({ sobrante: 12.5, cortes_con_diferencia: 1 }))).toBe('Sobran $12.50');
    expect(textoCorteCajera(resumen())).toBe('Cuadra');
    expect(textoCorteCajera(resumen({ cortes: 3 }))).toBe('Cuadran sus 3 cortes');
  });

  it('NEGATIVA: un corte sin lo esperado no se lee como cuadrado', () => {
    expect(textoCorteCajera(resumen({ cortes_sin_esperado: 1 }))).toBe('1 sin lo esperado');
    expect(diferenciaDelCorte(uno({ esperado: null, diferencia: null }))).toBeNull();
    expect(textoDelCorte(uno({ esperado: null, diferencia: null }))).toBe('Corte: contó $1,050.00, sin lo esperado en el libro');
  });

  it('cada corte: lo contado contra lo esperado, con signo, y quién contó si no fue la cajera', () => {
    expect(textoDelCorte(uno())).toBe('Corte: contó $1,050.00 de $1,080.00 esperados');
    expect(textoDelCorte(uno({ contado_por: 'SUPER' }))).toBe('Corte: contó $1,050.00 de $1,080.00 esperados · contó SUPER');
    expect(diferenciaDelCorte(uno())).toBe('−$30.00');
    expect(diferenciaDelCorte(uno({ diferencia: 12.5 }))).toBe('+$12.50');
    expect(diferenciaDelCorte(uno({ diferencia: 0 }))).toBe('Cuadra');
  });

  it('una cajera que sólo cortó en el periodo tiene su renglón; lo real va antes que la práctica', () => {
    const filas = cajerasConCortes(
      [cajera(), cajera({ actor: 'BETO', practica: false })],
      [resumen(), resumen({ actor: 'CARLA', faltante: 10, cortes_con_diferencia: 1 }), resumen({ actor: 'DANI', practica: false })],
    );
    expect(filas.map((c) => [c.actor, c.practica, c.tickets])).toEqual([
      ['BETO', false, 2], ['DANI', false, 0], ['ANA', true, 2], ['CARLA', true, 0],
    ]);
    // La que sólo cortó no tiene aperturas de gaveta registradas: la pantalla dice «Sin dato», no cero.
    expect(filas[3].gaveta_aperturas).toBe(0);
  });

  it('el corte va con su cajera: otra sucursal o la práctica no se mezclan', () => {
    const c = cajera();
    const res = [resumen({ warehouse_code: '01', faltante: 99 }), resumen({ practica: false, faltante: 5 }), resumen({ faltante: 30 })];
    expect(corteDe(c, res)?.faltante).toBe(30);
    expect(corteDe(cajera({ actor: 'NADIE' }), res)).toBeNull();
    expect(cortesDe(c, [uno(), uno({ warehouse_code: '01' }), uno({ practica: false }), uno({ contado: 1 })]).map((x) => x.contado)).toEqual([1050, 1]);
  });
});
