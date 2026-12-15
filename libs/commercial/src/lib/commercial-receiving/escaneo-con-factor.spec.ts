// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver la nota de `allocation.spec.ts`).
import type { KdiiFila } from '../shared/kdii-codigo';
import { factorDeLaLectura, renglonQueRecibe, type RenglonEmbarcado } from './escaneo-con-factor';

/**
 * `[PQ.193]` Cuánto suma cada lectura del vale de traspaso (anexo T §10.8). Los testigos son fichas
 * REALES de `kepler_ods.kdii` de la 08 (el origen del piloto) y renglones reales de sus embarques TI,
 * leídos en prod el 2026-12-13 (`C:\DEV\_tmp\rts-recepcion\c0-testigos-r1*.js`, sólo lectura). Donde un
 * renglón es supuesto, lo dice. Un error acá cuenta una caja como un paquete: el vale diría que llegó
 * 1 donde llegaron 40, y el descuento al origen saldría mal.
 */

// Embarque 08/0000798: renglón en PAQ embarcado en CJA de 40. La base y la Unidad Dos comparten `71065`.
const ARBOLITO: KdiiFila = {
  sku: '71065', nombre: 'ARBOLITO NAVIDEÑO 110G / DELICIAS',
  u1: 'PAQ', u2: 'PAQ', f2: 1, u3: 'CJA', f3: 40,
  base: ['71065', '603554079555', ''], dos: ['71065', '', ''], tres: ['C71065'],
};
const R_ARBOLITO: RenglonEmbarcado = { sku: '71065', unidad: 'PAQ', presentacion: 'CJA', factor: 40 };

// Embarque 08/0000042: renglón en PZA embarcado en CJA de 216; la ficha trae el PAQ de 9. `20025` es el
// paquete y `020025` la pieza.
const CANELS: KdiiFila = {
  sku: '20025', nombre: 'CANELS ICEE MINI MORA  450 GR / 9',
  u1: 'PZA', u2: 'PAQ', f2: 9, u3: 'CJA', f3: 216,
  base: ['020025', '018804701351', ''], dos: ['20025', '018804057182', ''], tres: ['C20025'],
};
const R_CANELS: RenglonEmbarcado = { sku: '20025', unidad: 'PZA', presentacion: 'CJA', factor: 216 };

// Embarque 08/0000125: renglón en PAQ embarcado en CJA de 12, pero la ficha cuenta en PZA (PAQ 7, CJA 84
// = 12 × 7). Es el caso de los 148 «misma unidad, otro factor»: otra base.
const GALLETAS: KdiiFila = {
  sku: '44705', nombre: 'GALL HOJALDRADAS CAJETA-CHOC 315G / CUETARA',
  u1: 'PZA', u2: 'PAQ', f2: 7, u3: 'CJA', f3: 84,
  base: ['044705', '7501008730331', ''], dos: ['44705', '7501008730751', ''], tres: ['C44705'],
};
const R_GALLETAS: RenglonEmbarcado = { sku: '44705', unidad: 'PAQ', presentacion: 'CJA', factor: 12 };

// Ficha de la 08 con la caja en la Unidad Dos y factor 1: «Kepler no lo capturó» (ERP_KEPLER §5).
const SABRIPACK: KdiiFila = {
  sku: '01077', nombre: 'BOT SABRIPACK MIX / 25',
  u1: 'PAQ', u2: 'CJA', f2: 1, u3: null, f3: 0,
  base: ['7500478049554', '', ''], dos: ['C01077', '', ''], tres: [''],
};

// Dos fichas de la 08 con el mismo código de base `45300`.
const VELA_A: KdiiFila = {
  sku: '70216', nombre: '* DESCONTINUADO', u1: 'PAQ', u2: 'CJA', f2: 20, u3: null, f3: 0,
  base: ['45300', 'CB1270216', 'CB1370216'], dos: ['C70216', 'CB2270216', 'CB2370216'], tres: [''],
};
const VELA_B: KdiiFila = {
  sku: '84234', nombre: 'SUPER VELA AGUA TUBO/70 CHAPIS', u1: 'PAQ', u2: 'CJA', f2: 20, u3: null, f3: 0,
  base: ['45300', 'CB1284234', 'CB1384234'], dos: ['C84234', 'CB2284234', 'CB2384234'], tres: [''],
};

// De la sucursal 01 (`kdii-codigo.spec.ts`): base PZA y Unidad Dos también PZA con factor 1.
const LECHITA: KdiiFila = {
  sku: '78158', nombre: 'LECHITA SANTA CLARA SURTIDA 180 ML / 1',
  u1: 'PZA', u2: 'PZA', f2: 1, u3: 'CJA', f3: 27,
  base: ['78158', null, '7501055377213'], dos: ['7501055377183', null, null], tres: ['C78158'],
};

describe('factorDeLaLectura · 1, la presentación con que se embarcó cuenta el embarque (DT18)', () => {
  it('⭐ una caja de 40 suma 40 PAQ, no 1', () => {
    expect(factorDeLaLectura('C71065', [ARBOLITO], [R_ARBOLITO])).toEqual({
      tipo: 'suma', sku: '71065', peldano: 'tres', unidad: 'CJA', factorFicha: 40,
      unidadDelRenglon: 'PAQ', factor: 40, origen: 'embarque', discrepa: false,
    });
  });

  it('una caja de 216 suma 216 PZA; en minúsculas también', () => {
    expect(factorDeLaLectura('C20025', [CANELS], [R_CANELS])).toMatchObject({ tipo: 'suma', factor: 216, origen: 'embarque', discrepa: false });
    expect(factorDeLaLectura('c20025', [CANELS], [R_CANELS])).toMatchObject({ tipo: 'suma', factor: 216 });
  });

  it('⭐ otra base: la caja suma los 12 PAQ del embarque, no las 84 PZA de la ficha, y queda marcada', () => {
    expect(factorDeLaLectura('C44705', [GALLETAS], [R_GALLETAS])).toMatchObject({
      tipo: 'suma', unidadDelRenglon: 'PAQ', factor: 12, origen: 'embarque', factorFicha: 84, discrepa: true,
    });
  });

  it('caja sin factor en la ficha pero embarcada en caja (renglón supuesto): cuenta el embarque y marca', () => {
    const r: RenglonEmbarcado = { sku: '01077', unidad: 'PAQ', presentacion: 'CJA', factor: 25 };
    expect(factorDeLaLectura('C01077', [SABRIPACK], [r])).toMatchObject({
      tipo: 'suma', factor: 25, origen: 'embarque', factorFicha: null, discrepa: true,
    });
  });

  it('el mismo SKU en dos renglones (41 casos medidos): caja en uno y pieza en otro', () => {
    const rs: RenglonEmbarcado[] = [R_CANELS, { sku: '20025', unidad: 'PZA', presentacion: 'PZA', factor: 1 }];
    expect(factorDeLaLectura('C20025', [CANELS], rs)).toMatchObject({ tipo: 'suma', factor: 216, origen: 'embarque' });
    expect(factorDeLaLectura('020025', [CANELS], rs)).toMatchObject({ tipo: 'suma', factor: 1, origen: 'embarque', discrepa: false });
  });

  it('prueba negativa: dos renglones embarcan la misma presentación con otro factor (supuesto) → a mano', () => {
    const rs: RenglonEmbarcado[] = [R_CANELS, { ...R_CANELS, factor: 192 }];
    expect(factorDeLaLectura('C20025', [CANELS], rs)).toMatchObject({ tipo: 'a_mano', motivo: 'embarque_discrepa', unidadDelRenglon: 'PZA' });
  });
});

describe('factorDeLaLectura · 2, la unidad del renglón vale 1', () => {
  it('el paquete suelto suma 1 PAQ, por cualquiera de sus códigos', () => {
    expect(factorDeLaLectura('71065', [ARBOLITO], [R_ARBOLITO])).toMatchObject({ tipo: 'suma', factor: 1, origen: 'unidad_del_renglon' });
    expect(factorDeLaLectura('603554079555', [ARBOLITO], [R_ARBOLITO])).toMatchObject({ tipo: 'suma', factor: 1 });
  });

  it('⭐ 020025 es la PIEZA y suma 1; 20025 es el PAQUETE y no', () => {
    expect(factorDeLaLectura('020025', [CANELS], [R_CANELS])).toMatchObject({ tipo: 'suma', peldano: 'base', factor: 1 });
    expect(factorDeLaLectura('20025', [CANELS], [R_CANELS])).not.toMatchObject({ factor: 1 });
  });

  it('otra base: el paquete de la ficha en PZA es la unidad del renglón en PAQ, y suma 1', () => {
    expect(factorDeLaLectura('7501008730751', [GALLETAS], [R_GALLETAS])).toMatchObject({ tipo: 'suma', unidad: 'PAQ', factor: 1, origen: 'unidad_del_renglon' });
  });

  it('la Unidad Dos que se llama como la base y trae 1 (LECHITA) suma 1, sin marcarse como rótulo repetido', () => {
    const r: RenglonEmbarcado = { sku: '78158', unidad: 'PZA', presentacion: 'CJA', factor: 27 };
    expect(factorDeLaLectura('7501055377183', [LECHITA], [r])).toMatchObject({ tipo: 'suma', peldano: 'dos', factor: 1 });
  });
});

describe('factorDeLaLectura · 3, otra presentación con el factor de la ficha', () => {
  it('⭐ el PAQ de 9 suma 9 PZA cuando el renglón va en PZA y se embarcó en CJA', () => {
    expect(factorDeLaLectura('20025', [CANELS], [R_CANELS])).toMatchObject({
      tipo: 'suma', peldano: 'dos', unidad: 'PAQ', factor: 9, origen: 'ficha', factorFicha: 9, discrepa: false,
    });
    expect(factorDeLaLectura('018804057182', [CANELS], [R_CANELS])).toMatchObject({ tipo: 'suma', factor: 9 });
  });

  it('una caja de la ficha cuando el renglón se embarcó en otra presentación (supuesto): el factor de la ficha', () => {
    const r: RenglonEmbarcado = { sku: '20025', unidad: 'PZA', presentacion: 'PAQ', factor: 9 };
    expect(factorDeLaLectura('C20025', [CANELS], [r])).toMatchObject({ tipo: 'suma', factor: 216, origen: 'ficha' });
  });
});

describe('factorDeLaLectura · 4, lo que no suma se cuenta a mano (DT19)', () => {
  it('⭐ caja con factor 1 en la ficha («no capturado») y el renglón no se embarcó en caja → a mano, no 1', () => {
    const r: RenglonEmbarcado = { sku: '01077', unidad: 'PAQ', presentacion: 'PAQ', factor: 1 };
    expect(factorDeLaLectura('C01077', [SABRIPACK], [r])).toEqual({
      tipo: 'a_mano', sku: '01077', peldano: 'dos', unidad: 'CJA', factorFicha: null,
      unidadDelRenglon: 'PAQ', motivo: 'sin_factor',
    });
  });

  it('⭐ otra base: la pieza no se puede pasar a PAQ con la ficha → a mano', () => {
    expect(factorDeLaLectura('044705', [GALLETAS], [R_GALLETAS])).toMatchObject({ tipo: 'a_mano', unidad: 'PZA', motivo: 'otra_base' });
  });

  it('rótulo repetido con factores distintos (1 SKU medido, ninguno embarcado) → a mano', () => {
    const RARO: KdiiFila = { ...LECHITA, sku: '99001', f2: 12 };
    const r: RenglonEmbarcado = { sku: '99001', unidad: 'PZA', presentacion: 'CJA', factor: 27 };
    expect(factorDeLaLectura('7501055377183', [RARO], [r])).toMatchObject({ tipo: 'a_mano', motivo: 'rotulo_repetido' });
  });

  it('renglones del SKU en dos unidades (0 medidos; supuesto) → a mano, sin unidad', () => {
    const rs: RenglonEmbarcado[] = [R_CANELS, { sku: '20025', unidad: 'PAQ', presentacion: 'PAQ', factor: 1 }];
    expect(factorDeLaLectura('C20025', [CANELS], rs)).toMatchObject({ tipo: 'a_mano', motivo: 'renglones_en_otra_unidad', unidadDelRenglon: null });
  });
});

describe('factorDeLaLectura · el código (DT21) y lo que no viene', () => {
  it('⭐ código de dos productos: gana el que viene en el embarque', () => {
    const r: RenglonEmbarcado = { sku: '84234', unidad: 'PAQ', presentacion: 'CJA', factor: 20 };
    expect(factorDeLaLectura('45300', [VELA_A, VELA_B], [r])).toMatchObject({ tipo: 'suma', sku: '84234', factor: 1 });
  });

  it('prueba negativa: si el embarque no desempata, no suma', () => {
    expect(factorDeLaLectura('45300', [VELA_B, VELA_A], [R_CANELS])).toEqual({ tipo: 'ambiguo', candidatos: ['70216', '84234'] });
    const ambos: RenglonEmbarcado[] = [
      { sku: '70216', unidad: 'PAQ', presentacion: 'CJA', factor: 20 },
      { sku: '84234', unidad: 'PAQ', presentacion: 'CJA', factor: 20 },
    ];
    expect(factorDeLaLectura('45300', [VELA_A, VELA_B], ambos)).toEqual({ tipo: 'ambiguo', candidatos: ['70216', '84234'] });
  });

  it('un producto que no viene en el embarque es sobrante, con lo que dice la ficha', () => {
    expect(factorDeLaLectura('C20025', [CANELS], [R_ARBOLITO])).toEqual({
      tipo: 'fuera_del_embarque', sku: '20025', peldano: 'tres', unidad: 'CJA', factorFicha: 216, unidadBase: 'PZA',
    });
  });

  it('código que no está en ninguna ficha, o vacío', () => {
    expect(factorDeLaLectura('7500000000000', [CANELS], [R_CANELS])).toEqual({ tipo: 'desconocido' });
    expect(factorDeLaLectura('', [CANELS], [R_CANELS])).toEqual({ tipo: 'desconocido' });
    expect(factorDeLaLectura('C20025', [], [R_CANELS])).toEqual({ tipo: 'desconocido' });
  });
});

describe('renglonQueRecibe · el SKU en varios renglones del vale', () => {
  it('recibe el que más le falta; con todos completos, el primero', () => {
    const caja = { id: 'caja', expected_qty: '432', received_qty: '216' };
    const pieza = { id: 'pieza', expected_qty: '6', received_qty: '0' };
    expect(renglonQueRecibe([pieza, caja])).toBe('caja');
    expect(renglonQueRecibe([{ ...pieza, received_qty: '6' }, { ...caja, received_qty: '432' }])).toBe('pieza');
  });

  it('sin renglones no hay quién reciba', () => {
    expect(renglonQueRecibe([])).toBeNull();
  });
});
