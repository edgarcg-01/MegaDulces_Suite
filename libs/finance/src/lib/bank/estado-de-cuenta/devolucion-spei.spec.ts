import { DIAS_PARA_DEVOLVER, bancoDelSpei, salidasDevueltas, type MovimientoDeSpei } from './devolucion-spei';

// Datos inventados: el repo es público.
const mov = (id: string, fecha: string, importe: number, cuenta = 'c1'): MovimientoDeSpei => ({ id, cuenta, fecha, importe });

describe('[CB.131.2] la salida SPEI que el banco devolvió se casa con su regreso', () => {
  it('CONTROL: mismo importe al centavo, misma cuenta, días después → casa', () => {
    expect([...salidasDevueltas([mov('s1', '2026-11-20', 750000)], [mov('d1', '2026-11-22', 750000)])]).toEqual([['s1', 'd1']]);
  });
  it('⛔ otro importe, otra cuenta, antes de la salida o fuera del plazo → no casa', () => {
    const s = [mov('s1', '2026-11-20', 750000)];
    expect(salidasDevueltas(s, [mov('d', '2026-11-22', 750000.01)]).size).toBe(0);
    expect(salidasDevueltas(s, [mov('d', '2026-11-22', 750000, 'c2')]).size).toBe(0);
    expect(salidasDevueltas(s, [mov('d', '2026-11-19', 750000)]).size).toBe(0);
    expect(salidasDevueltas(s, [mov('d', `2026-11-${20 + DIAS_PARA_DEVOLVER + 1}`, 750000)]).size).toBe(0);
    expect(salidasDevueltas(s, [mov('d', `2026-11-${20 + DIAS_PARA_DEVOLVER}`, 750000)]).size).toBe(1);
  });
  it('uno a uno: dos salidas iguales y una sola devolución → sólo la MÁS CERCANA; dos devoluciones → las dos', () => {
    const s = [mov('s2', '2026-11-21', 500), mov('s1', '2026-11-20', 500)];
    expect([...salidasDevueltas(s, [mov('d1', '2026-11-22', 500)])]).toEqual([['s2', 'd1']]);
    expect(salidasDevueltas(s, [mov('d1', '2026-11-22', 500), mov('d2', '2026-11-23', 500)]).size).toBe(2);
  });
  it('⛔ el caso de prod: dos SPEI iguales el mismo día, uno con su traspaso en Kepler → casa el que NO tiene documento', () => {
    const conTraspaso = { ...mov('real', '2026-11-20', 340000), conDocumento: true };
    const devuelta = mov('sin-doc', '2026-11-20', 340000);
    expect([...salidasDevueltas([conTraspaso, devuelta], [mov('d', '2026-11-20', 340000)])]).toEqual([['sin-doc', 'd']]);
    // y si la única candidata tiene documento, no casa: no se toca lo que ya está en Kepler
    expect(salidasDevueltas([conTraspaso], [mov('d', '2026-11-20', 340000)]).size).toBe(0);
  });
  it('⛔ el otro caso de prod: la salida de hace 3 días tiene traspaso y la del mismo día no → casa la del mismo día', () => {
    const hace3 = { ...mov('s23', '2026-11-23', 1000000), conDocumento: true };
    const mismoDia = mov('s26', '2026-11-26', 1000000);
    expect(salidasDevueltas([hace3, mismoDia], [mov('d26', '2026-11-26', 1000000)]).get('s26')).toBe('d26');
  });
  it('⛔ el tercer caso de prod: dos SPEI de $1 M sin documento el mismo día, a Bajío y a Santander; Santander devuelve → casa el de Santander', () => {
    const aBajio = { ...mov('bajio', '2026-11-26', 1000000), banco: bancoDelSpei('SPEI ENVIADO BAJIO/0000001 030 TRASPASO A BB') };
    const aSantander = { ...mov('santander', '2026-11-26', 1000000), banco: bancoDelSpei('SPEI ENVIADO SANTANDER/0000002 014 S12') };
    const devuelto = { ...mov('d', '2026-11-26', 1000000), banco: bancoDelSpei('SPEI DEVUELTOSANTANDER/0000002 014 TRASPASO A B') };
    expect(devuelto.banco).toBe('SANTANDER');
    expect([...salidasDevueltas([aBajio, aSantander], [devuelto])]).toEqual([['santander', 'd']]);
    expect(salidasDevueltas([aBajio], [devuelto]).size).toBe(0);
  });
  it('el mismo día también casa (el banco a veces devuelve en el día)', () => {
    expect(salidasDevueltas([mov('s1', '2026-11-20', 340000)], [mov('d1', '2026-11-20', 340000)]).get('s1')).toBe('d1');
  });
});
