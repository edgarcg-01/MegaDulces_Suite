// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga: compuerta spec-vivo).
import {
  costoDelProducto, factores, lucesDelProducto, mismasSucursales, repartir, temporadaQueCuenta, totales, ventanasDelFactor,
  type CeldaTemporada, type Factores, type LuzProducto, type TipoAlmacen,
} from './luces';

/**
 * `[PQ.97]` C1 — Las luces de la temporada en curso. Cada valor esperado está sacado A MANO en el comentario de su
 * caso (ley 16: la prueba no la dicta el código que prueba). Números inventados, ninguno del negocio. El testigo con
 * datos reales (la corrida del Excel de Navidad 2026) vive fuera del repo, porque el repo es público.
 */

const celda = (almacen: string, tipo: TipoAlmacen, x: Partial<CeldaTemporada> = {}): CeldaTemporada => ({
  sku: 'X', almacen, tipo, ventaU14: 0, ventaM14: 0, ventaUTemporada: 0, ventaMTemporada: 0, existencia: 0,
  enCamino: 0, enCaminoCosto: 0, costoUnitario: 6, ...x,
});
const F = (resto: number | null, cola: number | null): Factores => ({ resto, cola });
const suma = (p: LuzProducto, k: 'falta' | 'sobra' | 'remate' | 'envia' | 'recibe' | 'delCedis'): number =>
  p.sucursales.reduce((t, s) => t + (s[k] ?? 0), 0);
const reparto = (rs: { almacen: string; tipo: TipoAlmacen; saldo: number }[]) => {
  const r = repartir(rs);
  const de = (m: Map<string, number>) => Object.fromEntries(rs.map((s) => [s.almacen, m.get(s.almacen) ?? 0]));
  return { movible: r.movible, falta: de(r.falta), sobra: de(r.sobra), envia: de(r.envia), recibe: de(r.recibe), delCedis: de(r.delCedis) };
};

describe('repartir (D4: lo que sobra en una tienda cubre lo que falta en otra, luego el CEDIS)', () => {
  it('tiendas primero, CEDIS después', () => {
    // A −10, B +4, CEDIS +3. Movible = min(10, 4) = 4. Quedan 6 de falta; el CEDIS cubre 3 → falta 3 en A.
    const r = reparto([{ almacen: 'A', tipo: 'tienda', saldo: -10 }, { almacen: 'B', tipo: 'tienda', saldo: 4 }, { almacen: 'C', tipo: 'cedis', saldo: 3 }]);
    expect(r.movible).toBe(4);
    expect(r.falta).toEqual({ A: 3, B: 0, C: 0 });
    expect(r.recibe.A).toBe(4);
    expect(r.envia.B).toBe(4);
    expect(r.delCedis.A).toBe(3);
    expect(r.sobra).toEqual({ A: 0, B: 0, C: 0 });
  });

  it('el CEDIS en negativo lo cubre lo que todavía sobra en tiendas', () => {
    // A −2, B +5, CEDIS −1. Movible 2; a B le quedan 3; cubren el −1 del CEDIS → B sobra 2. Σ saldo = +2 = Σ sobra.
    const r = reparto([{ almacen: 'A', tipo: 'tienda', saldo: -2 }, { almacen: 'B', tipo: 'tienda', saldo: 5 }, { almacen: 'C', tipo: 'cedis', saldo: -1 }]);
    expect(r.movible).toBe(2);
    expect(r.sobra).toEqual({ A: 0, B: 2, C: 0 });
    expect(r.falta).toEqual({ A: 0, B: 0, C: 0 });
  });

  it('el CEDIS en negativo que nadie cubre queda como falta del CEDIS', () => {
    // A +1, CEDIS −4. Nadie le falta en tiendas: movible 0. El +1 cubre 1 del CEDIS → al CEDIS le faltan 3 = −Σ saldo.
    const r = reparto([{ almacen: 'A', tipo: 'tienda', saldo: 1 }, { almacen: 'C', tipo: 'cedis', saldo: -4 }]);
    expect(r.movible).toBe(0);
    expect(r.falta).toEqual({ A: 0, C: 3 });
    expect(r.sobra).toEqual({ A: 0, C: 0 });
  });

  it('lo que nadie cubre se reparte en proporción a lo que faltaba', () => {
    // A −6, B −2, C +4. Movible 4; falta 4 sin CEDIS: A 4·6/8 = 3, B 4·2/8 = 1. Recibe: A 3, B 1.
    const r = reparto([{ almacen: 'A', tipo: 'tienda', saldo: -6 }, { almacen: 'B', tipo: 'tienda', saldo: -2 }, { almacen: 'C', tipo: 'tienda', saldo: 4 }]);
    expect(r.falta).toEqual({ A: 3, B: 1, C: 0 });
    expect(r.recibe).toEqual({ A: 3, B: 1, C: 0 });
    expect(r.envia.C).toBe(4);
  });
});

describe('lucesDelProducto', () => {
  it('lo que sobra y la cola en tiendas distintas: el reparto suma el total del producto (crítica de Codex 1.1)', () => {
    // F_resto 0.5, F_cola 0.25. A vende 20 (a $10) y tiene 2; B vende 10 (a $15) y tiene 30; CEDIS 0. Costo 6.
    //   precio del producto = (200 + 150) / 30; demanda que falta = 30·0.5 = 15; cola = 30·0.25 = 7.5; oferta 32.
    //   Falta 0 · Sobra 32 − 15 = 17 · Remate 32 − 15 − 7.5 = 9.5.
    //   Saldos con F_resto: A 2 − 10 = −8, B 30 − 5 = +25 → Movible 8; B sobra 17.
    //   Saldos con F_resto + F_cola: A 2 − 15 = −13, B 30 − 7.5 = +22.5 → B remata 22.5 − 13 = 9.5 (no 22.5).
    const p = lucesDelProducto('X', 'confirmado', [
      celda('A', 'tienda', { ventaU14: 20, ventaM14: 200, existencia: 2 }),
      celda('B', 'tienda', { ventaU14: 10, ventaM14: 150, existencia: 30 }),
      celda('C', 'cedis', { existencia: 0 }),
    ], F(0.5, 0.25));
    expect(p.medido).toBe(true);
    expect(p.precio).toBeCloseTo(350 / 30, 9);
    expect(p.costo).toBe(6);
    expect([p.demandaResto, p.demandaCola, p.falta, p.sobra, p.remate, p.movible]).toEqual([15, 7.5, 0, 17, 9.5, 8]);
    expect([p.faltaDinero, p.sobraDinero, p.remateDinero, p.movibleDinero]).toEqual([0, 102, 57, 48]);
    const B = p.sucursales.find((s) => s.almacen === 'B');
    expect(B?.remate).toBe(9.5);
    expect(B?.envia).toBe(8);
    expect(suma(p, 'sobra')).toBe(17);
    expect(suma(p, 'remate')).toBe(9.5);
    expect(suma(p, 'envia')).toBe(suma(p, 'recibe'));
    // C3, «Remate por sucursal»: lo que remata cada almacén a costo. B remata 9.5 · $6 = 57; A y el CEDIS, 0. Suma 57,
    // el remate del producto.
    expect(p.sucursales.map((s) => [s.almacen, s.remateDinero])).toEqual([['A', 0], ['B', 57], ['C', 0]]);
    // Y el resto, para filtrar por sucursal: B sobra 17 · $6 = 102 y manda 8 · $6 = 48; nadie tiene falta (0 · precio).
    expect(p.sucursales.map((s) => [s.almacen, s.faltaDinero, s.sobraDinero, s.enviaDinero])).toEqual([['A', 0, 0, 0], ['B', 0, 102, 48], ['C', 0, 0, 0]]);
  });

  it('la falta se valora a precio y la cubre primero otra tienda y luego el CEDIS', () => {
    // F_resto 1, F_cola 0. A vende 10 ($50) y tiene 2; B tiene 3; CEDIS 1. Demanda 10, oferta 6 → falta 4, a $5 = 20.
    //   Saldos: A −8, B +3, CEDIS +1 → B le manda 3, el CEDIS 1, A queda con falta 4.
    const p = lucesDelProducto('X', 'confirmado', [
      celda('A', 'tienda', { ventaU14: 10, ventaM14: 50, existencia: 2, costoUnitario: 4 }),
      celda('B', 'tienda', { existencia: 3, costoUnitario: 4 }),
      celda('C', 'cedis', { existencia: 1, costoUnitario: 4 }),
    ], F(1, 0));
    expect([p.falta, p.sobra, p.remate, p.movible]).toEqual([4, 0, 0, 3]);
    expect(p.faltaDinero).toBe(20);
    const A = p.sucursales.find((s) => s.almacen === 'A');
    expect([A?.falta, A?.recibe, A?.delCedis]).toEqual([4, 3, 1]);
    // La falta de A a precio: 4 · $5 = 20, la del producto; B manda 3 a costo $4 = 12.
    expect([A?.faltaDinero, p.sucursales.find((s) => s.almacen === 'B')?.enviaDinero]).toEqual([20, 12]);
  });

  it('lo que viene en camino cuenta como oferta (D13 ya lo trae ponderado)', () => {
    // F_resto 1. A vende 10 y tiene 4; vienen 3 → oferta 7, falta 3 (sin lo que viene serían 6).
    const p = lucesDelProducto('X', 'confirmado', [celda('A', 'tienda', { ventaU14: 10, ventaM14: 100, existencia: 4, enCamino: 3, enCaminoCosto: 18 })], F(1, 0));
    expect(p.falta).toBe(3);
  });

  it('sin costo: el dinero no se dice, las piezas sí (D6)', () => {
    // F_resto 0.5: vende 4, tiene 10 → sobra 10 − 2 = 8 piezas, sin costo ni en camino → dinero null.
    const p = lucesDelProducto('X', 'confirmado', [celda('A', 'tienda', { ventaU14: 4, ventaM14: 40, existencia: 10, costoUnitario: null })], F(0.5, 0));
    // Tampoco el remate de cada sucursal: sin costo es null, no $0.
    expect([p.sucursales[0].sobraDinero, p.sucursales[0].remateDinero]).toEqual([null, null]);
    expect(p.costo).toBeNull();
    expect(p.sobra).toBe(8);
    expect(p.sobraDinero).toBeNull();
    expect(p.remateDinero).toBeNull();
  });

  it('sin existencia y sin venta: lo que viene en camino es dinero en riesgo, al costo de lo que viene', () => {
    // Ningún renglón de existencia y ninguna venta: nunca llegó. Vienen 10 que cuestan 80 → costo 8, sobra 10 = $80.
    const p = lucesDelProducto('X', 'confirmado', [celda('A', 'tienda', { existencia: null, enCamino: 10, enCaminoCosto: 80, costoUnitario: null })], F(0.3, 0.2));
    expect(p.medido).toBe(true);
    expect(p.costo).toBe(8);
    expect(p.costoDeLoQueViene).toBe(true);
    expect(p.sobra).toBe(10);
    expect(p.sobraDinero).toBe(80);
    expect(p.precio).toBeNull();
  });

  it('con venta y sin ningún renglón de existencia: no se puede medir (la llave no cuadra)', () => {
    const p = lucesDelProducto('X', 'confirmado', [celda('A', 'tienda', { ventaU14: 5, ventaM14: 50, existencia: null }), celda('C', 'cedis', { existencia: null })], F(0.3, 0.2));
    expect(p.medido).toBe(false);
    expect(p.motivo).toBe('sin_existencia');
    expect([p.falta, p.sobra, p.remate, p.movible, p.faltaDinero]).toEqual([null, null, null, null, null]);
  });

  it('sin ningún renglón: la existencia, su valor y el reparto por sucursal llegan null, no 0 (ley 12)', () => {
    // Vendió 5 y ningún almacén tiene renglón: no se sabe cuánto hay, ni cuánto vale, ni cómo se reparte.
    const p = lucesDelProducto('X', 'por_decidir', [celda('A', 'tienda', { ventaU14: 5, ventaM14: 50, existencia: null }), celda('C', 'cedis', { existencia: null })], F(0.3, 0.2));
    expect([p.existencia, p.existenciaDinero]).toEqual([null, null]);
    for (const s of p.sucursales) {
      expect([s.existencia, s.demandaResto, s.falta, s.sobra, s.remate, s.envia, s.recibe, s.delCedis]).toEqual([null, null, null, null, null, null, null, null]);
    }
  });

  it('con un renglón en algún almacén sí se mide aunque otro no lo tenga', () => {
    const p = lucesDelProducto('X', 'confirmado', [celda('A', 'tienda', { ventaU14: 5, ventaM14: 50, existencia: null }), celda('C', 'cedis', { existencia: 0 })], F(1, 0));
    expect(p.medido).toBe(true);
    expect(p.falta).toBe(5);
  });

  it('sin factor (no hay año anterior): no medido, nunca cero', () => {
    const p = lucesDelProducto('X', 'confirmado', [celda('A', 'tienda', { ventaU14: 5, ventaM14: 50, existencia: 3 })], F(null, null));
    expect(p.medido).toBe(false);
    expect(p.motivo).toBe('sin_factor');
    expect(p.falta).toBeNull();
    // La existencia sí se sabe (3); lo que no se sabe es la demanda, así que el reparto tampoco.
    expect(p.existencia).toBe(3);
    expect([p.sucursales[0].existencia, p.sucursales[0].demandaResto, p.sucursales[0].falta, p.sucursales[0].sobra]).toEqual([3, null, null, null]);
  });

  it('una sucursal con más devoluciones que venta no resta demanda ni hace sobrar más de lo que hay', () => {
    // A devolvió 4 más de lo que vendió y tiene 10; B vendió 6 y tiene 0. F_resto 1, F_cola 0.
    // Demanda: A max(0, −4) = 0, B 6 → 6 (sin piso sería −4 + 6 = 2). Oferta 10 → falta 0, sobra 4, remate 4.
    // Saldos: A 10 − 0 = +10, B 0 − 6 = −6 → movible min(10, 6) = 6; a A le sobran 4. La venta que se reporta es la neta: 2.
    const p = lucesDelProducto('X', 'confirmado', [
      celda('A', 'tienda', { ventaU14: -4, ventaM14: -40, existencia: 10 }),
      celda('B', 'tienda', { ventaU14: 6, ventaM14: 60, existencia: 0 }),
    ], F(1, 0));
    expect([p.ventaU14, p.demandaResto, p.falta, p.sobra, p.remate, p.movible]).toEqual([2, 6, 0, 4, 4, 6]);
    const a = p.sucursales.find((s) => s.almacen === 'A');
    const b = p.sucursales.find((s) => s.almacen === 'B');
    expect([a?.demandaResto, a?.sobra, a?.envia, b?.demandaResto, b?.recibe, b?.falta]).toEqual([0, 4, 6, 6, 6, 0]);
    expect(p.sobra ?? 0).toBeLessThanOrEqual((p.existencia ?? 0) + p.enCamino);
  });

  it('el precio cae a la temporada cuando no vendió en 14 días', () => {
    // 0 en 14 días; en la temporada 8 piezas por $96 → $12.
    const p = lucesDelProducto('X', 'confirmado', [celda('A', 'tienda', { ventaUTemporada: 8, ventaMTemporada: 96, existencia: 1 })], F(0.5, 0.5));
    expect(p.precio).toBe(12);
  });

  it('conservación: en 300 productos al azar, cada luz por sucursal suma la del producto', () => {
    let semilla = 7;
    const azar = (): number => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
    for (let i = 0; i < 300; i++) {
      const n = 1 + Math.floor(azar() * 5);
      const celdas: CeldaTemporada[] = Array.from({ length: n }, (_, k) => celda(`T${k}`, 'tienda', {
        ventaU14: Math.floor(azar() * 40), ventaM14: 100, existencia: azar() < 0.15 ? null : Math.floor(azar() * 60) - 5,
        enCamino: azar() < 0.3 ? Math.floor(azar() * 20) : 0, enCaminoCosto: 50,
      }));
      celdas.push(celda('C', 'cedis', { existencia: Math.floor(azar() * 30) - 8 }));
      const p = lucesDelProducto('X', 'confirmado', celdas, F(azar(), azar()));
      if (!p.medido) continue;
      expect(suma(p, 'falta')).toBeCloseTo(p.falta as number, 6);
      expect(suma(p, 'sobra')).toBeCloseTo(p.sobra as number, 6);
      expect(suma(p, 'remate')).toBeCloseTo(p.remate as number, 6);
      expect(suma(p, 'envia')).toBeCloseTo(p.movible as number, 6);
      expect(suma(p, 'recibe')).toBeCloseTo(p.movible as number, 6);
    }
  });
});

describe('costoDelProducto (D6, como el Excel)', () => {
  it('promedio de la existencia valorada; el almacén sin costo usa el promedio de la red', () => {
    // A 10 a $4, B 30 a $8 → red = (40 + 240) / 40 = 7. C 20 sin costo → a 7. Valor = 40 + 240 + 140 = 420; 420/60 = 7.
    const r = costoDelProducto([
      celda('A', 'tienda', { existencia: 10, costoUnitario: 4 }),
      celda('B', 'tienda', { existencia: 30, costoUnitario: 8 }),
      celda('C', 'tienda', { existencia: 20, costoUnitario: null }),
    ]);
    expect(r.costo).toBe(7);
    expect(r.existenciaDinero).toBe(420);
    expect(r.deLoQueViene).toBe(false);
  });

  it('la existencia negativa no resta valor', () => {
    // A −5 a $9 no cuenta; B 10 a $3 → $3.
    expect(costoDelProducto([celda('A', 'tienda', { existencia: -5, costoUnitario: 9 }), celda('B', 'tienda', { existencia: 10, costoUnitario: 3 })]).costo).toBe(3);
  });
});

describe('totales', () => {
  const luz = (sku: string, grupo: 'confirmado' | 'por_decidir', x: Partial<LuzProducto> = {}): LuzProducto => ({
    sku, grupo, medido: true, motivo: null, existencia: 0, enCamino: 0, ventaU14: 0, demandaResto: 0, demandaCola: 0,
    precio: 1, costo: 1, costoDeLoQueViene: false, falta: 0, sobra: 0, remate: 0, movible: 0,
    faltaDinero: 0, sobraDinero: 0, remateDinero: 0, movibleDinero: 0, existenciaDinero: 0, sucursales: [], ...x,
  });

  it('suman sólo los confirmados medidos; «falta desde una pieza» deja fuera la falta de fracción', () => {
    const t = totales([
      luz('a', 'confirmado', { falta: 3, faltaDinero: 30, sobraDinero: 5 }),
      luz('b', 'confirmado', { falta: 0.4, faltaDinero: 2 }),
      luz('c', 'confirmado', { medido: false, motivo: 'sin_factor', falta: null, faltaDinero: null }),
      luz('d', 'por_decidir', { sobraDinero: 100, existenciaDinero: 70 }),
    ]);
    expect([t.confirmados, t.noMedidos, t.faltaDinero, t.faltaDineroDesdeUnaPieza, t.sobraDinero]).toEqual([3, 1, 32, 30, 5]);
    expect([t.porDecidir, t.porDecidirExistenciaDinero]).toEqual([1, 70]);
  });

  it('«Por decidir» cuenta cada producto una vez, y uno confirmado no es «Por decidir»', () => {
    const t = totales([
      luz('d', 'por_decidir', { existenciaDinero: 70 }),
      luz('d', 'por_decidir', { existenciaDinero: 70 }),
      luz('e', 'por_decidir', { existenciaDinero: 9 }),
      luz('e', 'confirmado', { sobraDinero: 4 }),
    ]);
    expect([t.porDecidir, t.porDecidirExistenciaDinero, t.confirmados, t.sobraDinero]).toEqual([1, 70, 1, 4]);
  });

  it('sin ningún confirmado medido el dinero de las luces es null, no $0 (ley 12)', () => {
    const t = totales([luz('a', 'confirmado', { medido: false, motivo: 'sin_factor', falta: null, sobra: null, remate: null, movible: null,
      faltaDinero: null, sobraDinero: null, remateDinero: null, movibleDinero: null })]);
    expect([t.confirmados, t.noMedidos]).toEqual([1, 1]);
    expect([t.faltaDinero, t.faltaDineroDesdeUnaPieza, t.sobraDinero, t.remateDinero, t.movibleDinero]).toEqual([null, null, null, null, null]);
    // Sin confirmados tampoco hay suma que decir.
    const v = totales([]);
    expect([v.confirmados, v.faltaDinero, v.sobraDinero, v.porDecidir, v.porDecidirExistenciaDinero, v.porDecidirSinValor]).toEqual([0, null, null, 0, null, 0]);
  });

  it('«Por decidir» sin valor se cuenta aparte y no suma como cero', () => {
    // d vale 70; f no tiene valor (sin renglón o sin costo) → la suma es 70 y 1 queda sin valor.
    const t = totales([luz('d', 'por_decidir', { existenciaDinero: 70 }), luz('f', 'por_decidir', { existenciaDinero: null })]);
    expect([t.porDecidir, t.porDecidirExistenciaDinero, t.porDecidirSinValor]).toEqual([2, 70, 1]);
    // Si ninguno tiene valor, la suma es null.
    const u = totales([luz('f', 'por_decidir', { existenciaDinero: null })]);
    expect([u.porDecidir, u.porDecidirExistenciaDinero, u.porDecidirSinValor]).toEqual([1, null, 1]);
  });

  it('sin costo cuenta los productos con piezas que sobran y dinero no dicho', () => {
    const t = totales([luz('a', 'confirmado', { costo: null, sobra: 8, sobraDinero: null }), luz('b', 'confirmado', { costo: null })]);
    expect(t.sinCosto).toBe(1);
    expect(t.sobraDinero).toBe(0);
  });
});

describe('ventanasDelFactor', () => {
  it('a media venta: 14 días, lo que falta y la cola, alineados por la distancia al fin', () => {
    const v = ventanasDelFactor(
      { sale_from: '2026-10-20', sale_to: '2026-12-24', colaHasta: '2027-02-02' },
      { sale_from: '2025-10-20', sale_to: '2025-12-24', colaHasta: '2026-02-02' },
      '2026-12-20', '2026-12-21',
    );
    expect(v).toEqual({
      u14: { desde: '2026-12-07', hasta: '2026-12-20' },
      u14Anterior: { desde: '2025-12-07', hasta: '2025-12-20' },
      restoAnterior: { desde: '2025-12-21', hasta: '2025-12-24' },
      colaAnterior: { desde: '2025-12-25', hasta: '2026-02-02' },
      temporada: { desde: '2026-10-20', hasta: '2026-12-20' },
      temporadaAnterior: { desde: '2025-10-20', hasta: '2025-12-20' },
    });
  });

  it('una temporada que se mueve de fecha se alinea por el día de la temporada, no por el del calendario', () => {
    // Termina el 28-mar este año y el 5-abr el anterior. Corte 20-mar = 8 días antes del fin → 28-mar del anterior.
    const v = ventanasDelFactor(
      { sale_from: '2027-03-01', sale_to: '2027-03-28', colaHasta: '2027-04-30' },
      { sale_from: '2026-03-09', sale_to: '2026-04-05', colaHasta: '2026-05-08' },
      '2027-03-20', '2027-03-21',
    );
    expect(v?.u14Anterior).toEqual({ desde: '2026-03-15', hasta: '2026-03-28' });
    expect(v?.restoAnterior).toEqual({ desde: '2026-03-29', hasta: '2026-04-05' });
    expect(v?.colaAnterior).toEqual({ desde: '2026-04-06', hasta: '2026-05-08' });
  });

  it('el día 45 del remate: ya no falta venta (F_resto = 0) y la cola sólo cuenta lo que queda', () => {
    // Fin 14-feb; corte 31-mar = fin + 45. La cola que queda arranca el 1-abr = fin + 46 → 1-abr del anterior.
    const v = ventanasDelFactor(
      { sale_from: '2027-01-05', sale_to: '2027-02-14', colaHasta: '2027-04-14' },
      { sale_from: '2026-01-05', sale_to: '2026-02-14', colaHasta: '2026-04-14' },
      '2027-03-31', '2027-04-01',
    );
    expect(v?.restoAnterior).toBeNull();
    expect(v?.colaAnterior).toEqual({ desde: '2026-04-01', hasta: '2026-04-14' });
    expect(v?.u14).toEqual({ desde: '2027-03-18', hasta: '2027-03-31' });
    expect(v?.temporada).toEqual({ desde: '2027-01-05', hasta: '2027-02-14' });
    expect(v?.temporadaAnterior).toEqual({ desde: '2026-01-05', hasta: '2026-02-14' });
    // Y el factor de lo que falta es 0, no null: se midió y ya no queda venta.
    const f = factores([{ almacen: 'A', u14: 100, resto: 999, cola: 30 }], new Set(['A']), v as NonNullable<typeof v>);
    expect(f).toEqual({ resto: 0, cola: 0.3 });
  });

  it('terminada la cola, no hay ventanas', () => {
    expect(ventanasDelFactor(
      { sale_from: '2027-01-05', sale_to: '2027-02-14', colaHasta: '2027-04-14' },
      { sale_from: '2026-01-05', sale_to: '2026-02-14', colaHasta: '2026-04-14' },
      '2027-04-14', '2027-04-15',
    )).toBeNull();
  });

  // D15 (firmada el 23-dic): lo que falta y la cola se cuentan desde hoy, el día de la foto de existencia.
  const NAV = { sale_from: '2026-10-20', sale_to: '2026-12-24', colaHasta: '2027-02-02' };
  const NAV_ANT = { sale_from: '2025-10-20', sale_to: '2025-12-24', colaHasta: '2026-02-02' };

  it('D15: una sucursal atrasa el corte: los 14 días terminan en el corte y lo que falta se cuenta desde hoy', () => {
    // Corte 18-dic, hoy 21-dic: el 19 y el 20 ya se vendieron y ya salieron de la existencia de hoy.
    const v = ventanasDelFactor(NAV, NAV_ANT, '2026-12-18', '2026-12-21');
    expect(v).toEqual({
      u14: { desde: '2026-12-05', hasta: '2026-12-18' },
      u14Anterior: { desde: '2025-12-05', hasta: '2025-12-18' },
      restoAnterior: { desde: '2025-12-21', hasta: '2025-12-24' },
      colaAnterior: { desde: '2025-12-25', hasta: '2026-02-02' },
      temporada: { desde: '2026-10-20', hasta: '2026-12-18' },
      temporadaAnterior: { desde: '2025-10-20', hasta: '2025-12-18' },
    });
  });

  it('D15: si hoy ya pasó el fin de la venta, ya no falta venta aunque el corte sea de antes', () => {
    const v = ventanasDelFactor(NAV, NAV_ANT, '2026-12-22', '2026-12-26');
    expect(v?.restoAnterior).toBeNull();
    expect(v?.colaAnterior).toEqual({ desde: '2025-12-26', hasta: '2026-02-02' });
    expect(v?.u14).toEqual({ desde: '2026-12-09', hasta: '2026-12-22' });
  });

  it('D15: si desde hoy ya no queda cola, la temporada terminó aunque el corte sea de antes', () => {
    expect(ventanasDelFactor(NAV, NAV_ANT, '2027-02-01', '2027-02-03')).toBeNull();
    // El último día de la cola todavía cuenta.
    expect(ventanasDelFactor(NAV, NAV_ANT, '2027-01-30', '2027-02-02')?.colaAnterior).toEqual({ desde: '2026-02-02', hasta: '2026-02-02' });
  });

  it('un hoy que no va adelante del corte no cuenta el corte dos veces: se cuenta desde el día siguiente', () => {
    expect(ventanasDelFactor(NAV, NAV_ANT, '2026-12-20', '2026-12-20')?.restoAnterior).toEqual({ desde: '2025-12-21', hasta: '2025-12-24' });
  });
});

describe('factores y mismas sucursales', () => {
  const v = ventanasDelFactor(
    { sale_from: '2026-10-20', sale_to: '2026-12-24', colaHasta: '2027-02-02' },
    { sale_from: '2025-10-20', sale_to: '2025-12-24', colaHasta: '2026-02-02' },
    '2026-12-20', '2026-12-21',
  ) as NonNullable<ReturnType<typeof ventanasDelFactor>>;

  it('mismas = las que vendieron la temporada los dos años', () => {
    expect([...mismasSucursales([
      { almacen: 'A', este: 10, anterior: 5 },
      { almacen: 'B', este: 10, anterior: 0 },
      { almacen: 'C', este: 0, anterior: 7 },
    ])]).toEqual(['A']);
  });

  it('uno por temporada, sumando sólo las mismas sucursales', () => {
    // A: 100 / 30 / 20 y B: 300 / 90 / 40 → (30 + 90) / 400 = 0.3 y (20 + 40) / 400 = 0.15. N (nueva) no entra.
    const f = factores([
      { almacen: 'A', u14: 100, resto: 30, cola: 20 },
      { almacen: 'B', u14: 300, resto: 90, cola: 40 },
      { almacen: 'N', u14: 500, resto: 500, cola: 500 },
    ], new Set(['A', 'B']), v);
    expect(f.resto).toBeCloseTo(0.3, 12);
    expect(f.cola).toBeCloseTo(0.15, 12);
  });

  it('base cero: no medido, nunca cero', () => {
    expect(factores([{ almacen: 'A', u14: 0, resto: 5, cola: 5 }], new Set(['A']), v)).toEqual({ resto: null, cola: null });
    expect(factores([], new Set(), v)).toEqual({ resto: null, cola: null });
  });
});

describe('temporadaQueCuenta (D12)', () => {
  it('cuenta en la que está en venta; si las dos o ninguna, en la que cierra primero', () => {
    const m = temporadaQueCuenta([
      { sku: 'x', season_date_id: 's1', state: 'en_venta', cierra: '2027-02-14' },
      { sku: 'x', season_date_id: 's2', state: 'por_iniciar', cierra: '2027-01-06' },
      { sku: 'y', season_date_id: 's1', state: 'en_venta', cierra: '2027-02-14' },
      { sku: 'y', season_date_id: 's2', state: 'en_venta', cierra: '2026-12-24' },
      { sku: 'z', season_date_id: 's1', state: 'por_iniciar', cierra: '2027-02-14' },
      { sku: 'z', season_date_id: 's2', state: 'en_remate', cierra: '2026-12-24' },
      { sku: 'w', season_date_id: 's9', state: 'en_venta', cierra: '2027-02-14' },
      { sku: 'w', season_date_id: 's3', state: 'en_venta', cierra: '2027-02-14' },
      { sku: 'u', season_date_id: 's1', state: 'en_venta', cierra: '2027-02-14' },
    ]);
    expect(Object.fromEntries(m)).toEqual({ x: 's1', y: 's2', z: 's2', w: 's3', u: 's1' });
  });
});
