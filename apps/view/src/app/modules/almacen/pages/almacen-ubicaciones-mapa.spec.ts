import { FIXTURE_KINDS, nombrePieza, type FixtureFace, type WarehouseLocationRow } from '@megadulces/contracts';
import { ENVUELVE_PX, TELEFONO_PX, ariaDeRack, esTelefono, resumenEnUnaLinea, armarPasillos, fundirCaras, noCabeAlLado, rotuloDelRack, avanceDelPlano, cartelesDe, elAlmacenQueSiTieneTrabajo, estaAcomodada, estadoDeRack, formatoPorZona, hayQueAvisarDelBorrador, loQueDiceUnRack, loQueSeAnuncia, textoDeRetiro, nivelesEnElRack, nombresDeCarasSinLugar, productosDeRack, zonaConUbicaciones } from './almacen-ubicaciones-mapa.component';
import { avisoDeTope } from '../components/ubicaciones-contenido.logica';

const nivel = (p: Partial<WarehouseLocationRow>): WarehouseLocationRow => ({
  id: 'x', warehouse_id: 'w', warehouse_code: '01', code: 'BA051', label: null, familia: 'ubicacion',
  zona: 'B', pasillo: 'A', rack: 5, nivel: 1, tipo: null, estado: 'activa', motivo_estado: null,
  pick_sequence: 1, renglones_con_cantidad: 0, renglones_totales: 0, productos_asignados: 0, updated_at: '2026-10-08T00:00:00.000Z', ...p,
});

/**
 * `[UB.1]` El color de un rack en el mapa es el estado MÁS URGENTE de sus niveles. Si un nivel
 * bloqueado se escondiera detrás de dos niveles sanos, el mapa diría "todo bien" sobre un rack que
 * no se puede usar.
 */
describe('[UB.1] mapa · estado de un rack', () => {
  it('sin niveles = sin dar de alta (no se dibuja como activo)', () => {
    expect(estadoDeRack([])).toBe('vacio');
  });

  it('un solo nivel bloqueado manda sobre los demás', () => {
    expect(estadoDeRack([nivel({}), nivel({ renglones_con_cantidad: 3 }), nivel({ estado: 'bloqueada', motivo_estado: 'x' })])).toBe('bloqueada');
  });

  it('con mercancía gana a sólo activo', () => {
    expect(estadoDeRack([nivel({}), nivel({ renglones_con_cantidad: 1 })])).toBe('contenido');
  });

  it('la mercancía de un nivel dado de baja no cuenta como contenido vivo', () => {
    expect(estadoDeRack([nivel({ estado: 'baja', motivo_estado: 'x', renglones_con_cantidad: 2 })])).toBe('baja');
  });

  it('todo dado de alta y vacío = activo', () => {
    expect(estadoDeRack([nivel({}), nivel({ nivel: 2 })])).toBe('activa');
  });
});

/**
 * `[UB.RF.17]` El número del cuadro es **productos con lugar**, no niveles dados de alta.
 *
 * Medido el 2026-11-25: los 75 racks de CEDIS tenían los mismos 5 niveles y los 39 de Padre Hidalgo los
 * mismos 4 — el mapa pintaba 75 y 39 cuadros idénticos. Lo que sí variaba (2 racks de PH con producto
 * asignado, de 39) no se veía por ningún lado.
 */
describe('[UB.RF.17] mapa · el número que se pinta', () => {
  it('⭐ suma los productos asignados de los niveles del rack', () => {
    expect(productosDeRack([nivel({ productos_asignados: 2 }), nivel({ nivel: 2, productos_asignados: 3 })])).toBe(5);
  });

  it('⭐ NEGATIVA: un lugar en un nivel dado de baja no es un lugar', () => {
    expect(productosDeRack([nivel({ estado: 'baja', motivo_estado: 'x', productos_asignados: 7 })])).toBe(0);
  });

  it('un rack dado de alta sin productos no pinta número', () => {
    expect(productosDeRack([nivel({}), nivel({ nivel: 2 })])).toBe(0);
  });

  it('⭐ lo que oye quien no ve el cuadro dice frente, estado, niveles y productos (el color no porta nada solo)', () => {
    expect(ariaDeRack('A', 5, 'activa', 4, 3)).toBe('Rack A05, frente de nones, dada de alta, 4 niveles, 3 lugares de producto');
    expect(ariaDeRack('B', 1, 'activa', 1, 1)).toBe('Rack B01, frente de nones, dada de alta, 1 nivel, 1 lugar de producto');
    expect(ariaDeRack('C', 12, 'bloqueada', 2, 0)).toBe('Rack C12, frente de pares, con un nivel bloqueado, 2 niveles, sin lugares de producto');
  });

  it('NEGATIVA: un rack sin dar de alta no habla de niveles ni de productos que no tiene', () => {
    expect(ariaDeRack('A', 9, 'vacio', 0, 0)).toBe('Rack A09, frente de nones, sin dar de alta');
  });
});

/**
 * `[UB.RF.18]` **Un pasillo es un corredor con dos frentes enfrentados** (Edgar, 2026-11-25). El mapa
 * los dibuja como tales: los nones de un lado, los pares del otro, con el corredor en medio. El frente
 * se deduce del número de rack, no se captura.
 */
describe('[UB.RF.18] mapa · los dos frentes del pasillo', () => {
  const pasilloDe = (racks: number[], pasillo = 'A') =>
    racks.map((rack) => nivel({ code: `T${pasillo}${String(rack).padStart(2, '0')}1`, zona: 'T', pasillo, rack, nivel: 1 }));

  it('⭐ un pasillo de 6 racks sale en dos frentes de 3, apareados por columna', () => {
    const [p] = armarPasillos(pasilloDe([1, 2, 3, 4, 5, 6]), 'T');
    expect(p.columnas).toBe(3);
    expect(p.nones.celdas.map((c) => c.rack)).toEqual([1, 3, 5]);
    expect(p.pares.celdas.map((c) => c.rack)).toEqual([2, 4, 6]);
  });

  it('⭐ la columna k son los racks 2k-1 y 2k: el 05 queda EXACTAMENTE enfrente del 06', () => {
    const [p] = armarPasillos(pasilloDe([1, 2, 3, 4, 5, 6]), 'T');
    const col = 2; // tercera columna
    expect(p.nones.celdas[col].rack).toBe(5);
    expect(p.pares.celdas[col].rack).toBe(6);
  });

  it('⭐ cada pasillo usa SÓLO sus columnas: uno de 6 racks no arrastra las de uno de 25', () => {
    const ps = armarPasillos([...pasilloDe([1, 2, 3, 4, 5, 6], 'A'), ...pasilloDe([1, 2], 'B')], 'T');
    expect(ps.map((p) => [p.pasillo, p.columnas])).toEqual([['A', 3], ['B', 1]]);
  });

  it('un rack que falta en medio sale como hueco, no corre a los demás', () => {
    const [p] = armarPasillos(pasilloDe([1, 2, 5, 6]), 'T');
    expect(p.nones.celdas.map((c) => c.estado)).toEqual(['activa', 'vacio', 'activa']);
    expect(p.nones.celdas.map((c) => c.rack)).toEqual([1, 3, 5]);
  });

  it('⭐ los frentes se numeran en el orden en que se recorren: las flechas cruzan el corredor y siguen', () => {
    const ps = armarPasillos([...pasilloDe([1, 2], 'A'), ...pasilloDe([1, 2], 'B')], 'T');
    expect(ps.flatMap((p) => [p.nones, p.pares]).map((f) => [f.pasillo, f.cara, f.fi])).toEqual([
      ['A', 'nones', 0], ['A', 'pares', 1], ['B', 'nones', 2], ['B', 'pares', 3],
    ]);
  });

  it('⛔ NEGATIVA: un pasillo con un solo frente no inventa racks del otro lado', () => {
    const [p] = armarPasillos(pasilloDe([1, 3, 5]), 'T');
    expect(p.nones.celdas.map((c) => c.estado)).toEqual(['activa', 'activa', 'activa']);
    expect(p.pares.celdas.every((c) => c.estado === 'vacio')).toBe(true);
  });

  it('NEGATIVA: la zona que no se mira no entra al mapa', () => {
    expect(armarPasillos(pasilloDe([1, 2]), 'B')).toEqual([]);
  });
});

/**
 * `[UB.RC.2]` **La cabecera se dibuja distinta del anaquel, porque lo es.**
 *
 * Un anaquel es un corredor con dos frentes; una cabecera es la punta de ese anaquel y se ve de un
 * solo lado (`FIXTURE_KINDS.cabecera.dosFrentes === false`). Hasta hoy la rejilla repartía los racks
 * de TODA letra por paridad, así que una cabecera salía con los nones arriba, los pares abajo y un
 * corredor en medio que no existe.
 *
 * ⛔ Lo que esto corrige, medido en prod el 2026-12-21: **9 cabeceras** — Padre Hidalgo D, E, F, G,
 * H, J y K, y Yurécuaro D y E — contra 25 anaqueles. Las nueve se dibujaban con corredor.
 */
describe('[UB.RC.2] mapa · una cabecera no tiene corredor', () => {
  const letraDe = (racks: number[], pasillo = 'D') =>
    racks.map((rack) => nivel({ code: `T${pasillo}${String(rack).padStart(2, '0')}1`, zona: 'T', pasillo, rack, nivel: 1 }));
  const comoCabecera = new Map([['D', 'cabecera' as const]]);

  it('⭐ sus racks van TODOS en una fila, en orden, y el frente de enfrente queda sin celdas', () => {
    const [p] = armarPasillos(letraDe([1, 2, 3, 4]), 'T', comoCabecera);
    expect(p.unaCara).toBe(true);
    expect(p.nones.celdas.map((c) => c.rack)).toEqual([1, 2, 3, 4]);
    expect(p.pares.celdas).toEqual([]);
    expect(p.columnas).toBe(4);
  });

  it('⭐ se llama por lo que es: «Cabecera D», no «Pasillo D»', () => {
    const [p] = armarPasillos(letraDe([1, 2]), 'T', comoCabecera);
    expect(p.rotulo).toBe(FIXTURE_KINDS.cabecera.label);
    expect(p.tipo).toBe('cabecera');
  });

  it('⭐ y quien no ve la pantalla tampoco oye un frente que no existe', () => {
    const [p] = armarPasillos(letraDe([1, 2]), 'T', comoCabecera);
    expect(p.nones.celdas[1].aria).toContain('Rack D02,');
    expect(p.nones.celdas[1].aria).not.toContain('frente de');
  });

  it('⛔ NEGATIVA: un ANAQUEL con los mismos racks sigue con sus dos frentes y su corredor', () => {
    const [p] = armarPasillos(letraDe([1, 2, 3, 4], 'A'), 'T', new Map([['A', 'anaquel' as const]]));
    expect(p.unaCara).toBe(false);
    expect(p.rotulo).toBe(FIXTURE_KINDS.anaquel.label);
    expect(p.nones.celdas.map((c) => c.rack)).toEqual([1, 3]);
    expect(p.pares.celdas.map((c) => c.rack)).toEqual([2, 4]);
    expect(p.nones.celdas[0].aria).toContain('frente de nones');
  });

  it('⛔ NEGATIVA: sin croquis no se inventa un mueble — se dibuja como el pasillo que casi siempre es', () => {
    const [p] = armarPasillos(letraDe([1, 2, 3, 4]), 'T');
    expect(p.unaCara).toBe(false);
    expect(p.tipo).toBeNull();
    expect(p.rotulo).toBe('Pasillo');
    expect(p.pares.celdas.map((c) => c.rack)).toEqual([2, 4]);
  });

  it('⭐ el frente vacío NO es una parada de tabulador: los índices sólo cuentan frentes que llevan racks', () => {
    const ps = armarPasillos([...letraDe([1, 2], 'D'), ...letraDe([1, 2], 'A')], 'T', comoCabecera);
    const recorribles = ps.flatMap((p) => (p.unaCara ? [p.nones] : [p.nones, p.pares]));
    expect(recorribles.map((f) => [f.pasillo, f.cara])).toEqual([['A', 'nones'], ['A', 'pares'], ['D', 'nones']]);
    expect(recorribles.every((f) => f.celdas.length > 0)).toBe(true);
  });
});

/**
 * `[UB.RC.2]` **Tocar una cara no borra del plano los demás muebles.**
 *
 * Quitar, cambiar o agregar una cara contesta con las caras de ESE mueble. Pegarlas como si fueran
 * las del croquis entero dejaba el almacén con un solo mueble hasta recargar.
 *
 * ⛔ Medido en prod el 2026-12-21, quitando la cara de más de las cabeceras de Padre Hidalgo: la
 * bandeja «Fuera del plano» pasó de **13 caras a 1** en cuanto se quitó la primera, y hubo que
 * recargar la página entre un mueble y el siguiente para poder seguir.
 */
describe('[UB.RC.2] croquis · las caras de una pieza no pisan las de las otras', () => {
  const cara = (id: string, fixture_id: string, racks_modo: FixtureFace['racks_modo'] = 'todos'): FixtureFace =>
    ({ id, fixture_id, slot: 1, racks_modo, rack_desde: null, rack_hasta: null, label: null, fila: null, columna: null, mira: null });

  const croquis = [cara('a1', 'A'), cara('a2', 'A', 'pares'), cara('b1', 'B'), cara('c1', 'C')];

  it('⭐ QUITAR una cara deja en pie las de los demás muebles', () => {
    const r = fundirCaras(croquis, [cara('a1', 'A')], 'A');
    expect(r.map((c) => c.id)).toEqual(['a1', 'b1', 'c1']);
  });

  it('⭐ CAMBIAR una cara la actualiza EN SU LUGAR: la bandeja no se reordena sola', () => {
    const r = fundirCaras(croquis, [cara('a1', 'A', 'nones'), cara('a2', 'A', 'pares')], 'A');
    expect(r.map((c) => c.id)).toEqual(['a1', 'a2', 'b1', 'c1']);
    expect(r[0].racks_modo).toBe('nones');
  });

  it('⭐ AGREGAR una cara la pone al final y no toca a nadie más', () => {
    const r = fundirCaras(croquis, [cara('b1', 'B'), cara('b2', 'B', 'pares')], 'B');
    expect(r.map((c) => c.id)).toEqual(['a1', 'a2', 'b1', 'c1', 'b2']);
  });

  it('⛔ NEGATIVA: el defecto que esto corrige — pegar la respuesta tal cual dejaba UN solo mueble', () => {
    const comoAntes = [cara('a1', 'A')];
    expect(comoAntes.map((c) => c.id)).toEqual(['a1']);
    expect(fundirCaras(croquis, comoAntes, 'A').length).toBeGreaterThan(comoAntes.length);
  });

  it('⛔ NEGATIVA: sin saber de qué pieza son, no se tira nada', () => {
    expect(fundirCaras(croquis, [], null)).toBe(croquis);
  });

  it('una respuesta vacía con la pieza abierta sabida retira TODAS las de esa pieza, y sólo ésas', () => {
    expect(fundirCaras(croquis, [], 'A').map((c) => c.id)).toEqual(['b1', 'c1']);
  });
});

/**
 * `[UB.RF.19]` «Los productos no se están almacenando ni mostrando» (Edgar, 2026-11-25). Sí se estaban
 * almacenando: dos a las 13:54 y 13:55 en TA011 de Padre Hidalgo, sin un solo error. Lo que pasaba es
 * que quien no tiene almacén en su ficha abre en el primero por código —CEDIS, 375 ubicaciones y **0
 * productos**— y lee «no hay nada» sobre el almacén equivocado. A las 13:56 intentó dar de alta TA011.
 */
describe('[UB.RF.19] mapa · el almacén que sí tiene trabajo', () => {
  const cedis = { id: 'c', name: 'CEDIS', con_producto: 0 };
  const ph = { id: 'p', name: 'Padre Hidalgo', con_producto: 23 };
  const zamora = { id: 'z', name: 'Zamora Centro', con_producto: 0 };

  it('⭐ parado en un almacén sin productos, ofrece el que sí los tiene, por su NOMBRE', () => {
    expect(elAlmacenQueSiTieneTrabajo([cedis, ph, zamora], 'c')).toEqual(ph);
  });

  it('⭐ NEGATIVA: si el almacén de aquí ya tiene productos, no ofrece nada (no estorba a quien trabaja)', () => {
    expect(elAlmacenQueSiTieneTrabajo([cedis, ph], 'p')).toBeNull();
  });

  it('NEGATIVA: si ningún otro tiene productos, no inventa una salida', () => {
    expect(elAlmacenQueSiTieneTrabajo([cedis, zamora], 'c')).toBeNull();
  });

  it('entre varios con productos, ofrece el que más tiene', () => {
    const otro = { id: 'o', name: 'La Piedad Abastos', con_producto: 5 };
    expect(elAlmacenQueSiTieneTrabajo([cedis, otro, ph], 'c')).toEqual(ph);
  });

  it('NEGATIVA: sin almacén abierto todavía, no se ofrece nada', () => {
    expect(elAlmacenQueSiTieneTrabajo([cedis, ph], null)).toBeNull();
  });
});

/**
 * `[UB.PL]` El croquis: el mapa dibuja **la tienda**, no una rejilla. Lo que esto cierra, medido el
 * 2026-11-26: 60 de 315 ubicaciones de Padre Hidalgo eran cabeceras dadas de alta como «pasillos D a
 * H», y el mapa las dibujaba como pasillos porque los datos decían eso.
 */
describe('[UB.PL] mapa · cómo se dibuja cada pieza', () => {
  it('⭐ un anaquel de pasillo lleva corredor: tiene dos frentes', () => {
    expect(FIXTURE_KINDS.anaquel.dosFrentes).toBe(true);
  });

  it('⛔ NEGATIVA: una CABECERA no lleva corredor — es de una cara, y dibujarle dos es dibujar algo que no existe', () => {
    expect(FIXTURE_KINDS.cabecera.dosFrentes).toBe(false);
  });

  it('una caja no genera códigos, así que en el croquis va sin racks', () => {
    expect(FIXTURE_KINDS.caja.generaCodigos).toBe(false);
  });

  it('⭐ cada pieza se nombra en palabras de la tienda, y su nombre propio manda', () => {
    expect(nombrePieza({ tipo: 'cabecera', pasillo: 'D', label: null })).toBe('Cabecera D');
    expect(nombrePieza({ tipo: 'caja', pasillo: null, label: 'Caja 3' })).toBe('Caja 3');
  });
});

/**
 * `[UB.PL.10]` El botón «Configurar el croquis» armaba 8 piezas en Padre Hidalgo y la pantalla
 * quedaba **idéntica**: el aviso que las nombraba vivía dentro de `@if (hayCroquis())`, y una pieza
 * recién armada nunca cumple esa condición. Medido en prod el 2026-11-26: 8 piezas, 0 acomodadas,
 * seis clics seguidos y un `ThrottlerException`.
 */
describe('[UB.PL.10] mapa · una pieza recién armada todavía no tiene lugar', () => {
  it('⛔ NEGATIVA: la pieza que arma «Configurar el croquis» NO está acomodada — por eso el aviso no puede depender de que lo esté', () => {
    expect(estaAcomodada({ fila: null, columna: null })).toBe(false);
  });

  it('con fila pero sin columna tampoco se puede dibujar', () => {
    expect(estaAcomodada({ fila: 1, columna: null })).toBe(false);
  });

  it('⭐ el renglón 0 y la columna 0 son lugares válidos: no se confunden con «sin lugar»', () => {
    expect(estaAcomodada({ fila: 0, columna: 0 })).toBe(true);
  });
});

/** `[UB.RF.5]` CEDIS abría en «Bodega (0)» con sus 375 en Tienda (medido 2026-11-17). */
describe('[UB.RF.5] mapa · zona en la que abre', () => {
  it('⭐ si la elegida está vacía y la otra no, abre en la otra', () => {
    expect(zonaConUbicaciones('B', 0, 375)).toBe('T');
    expect(zonaConUbicaciones('T', 12, 0)).toBe('B');
  });
  it('NEGATIVA: con ubicaciones en la elegida, no se mueve (aunque la otra tenga más)', () => {
    expect(zonaConUbicaciones('B', 1, 375)).toBe('B');
  });
  it('NEGATIVA: un almacén sin ninguna, se queda donde está', () => {
    expect(zonaConUbicaciones('B', 0, 0)).toBe('B');
  });
});

/** `[UB.RF.10]` Carteles: uno, un rack, un pasillo o toda la zona; sin los dados de baja y en orden de recorrido. */
describe('[UB.RF.10] mapa · carteles a imprimir', () => {
  const ubs = [
    nivel({ code: 'BB012', pasillo: 'B', rack: 1, nivel: 2 }),
    nivel({ code: 'BA051', pasillo: 'A', rack: 5, nivel: 1 }),
    nivel({ code: 'BA011', pasillo: 'A', rack: 1, nivel: 1 }),
    nivel({ code: 'BA052', pasillo: 'A', rack: 5, nivel: 2, estado: 'baja', motivo_estado: 'x' }),
    nivel({ code: 'TA011', zona: 'T', pasillo: 'A', rack: 1, nivel: 1 }),
  ];
  it('⭐ toda la zona, en orden de recorrido y sin los dados de baja', () => {
    expect(cartelesDe(ubs, { zona: 'B' }, '01').map((c) => c.code)).toEqual(['BA011', 'BA051', 'BB012']);
  });
  it('un pasillo, un rack y uno solo', () => {
    expect(cartelesDe(ubs, { zona: 'B', pasillo: 'A' }, '01').map((c) => c.code)).toEqual(['BA011', 'BA051']);
    expect(cartelesDe(ubs, { zona: 'B', pasillo: 'A', rack: 5 }, '01').map((c) => c.code)).toEqual(['BA051']);
    expect(cartelesDe(ubs, { zona: 'B', code: 'BB012' }, '01')).toEqual([{ code: 'BB012', label: 'Bodega · nivel 2', almacen: '01' }]);
  });
  it('NEGATIVA: la zona de tienda no se cuela en los de bodega (y viceversa)', () => {
    expect(cartelesDe(ubs, { zona: 'T' }, '01').map((c) => c.code)).toEqual(['TA011']);
  });
});

describe('[UB.RF.12] mapa · qué se imprime por omisión', () => {
  it('⭐ en tienda, la etiqueta chica (un cartel grande le quita vista al producto); en bodega, el cartel', () => {
    expect(formatoPorZona('T')).toBe('etiqueta');
    expect(formatoPorZona('B')).toBe('cartel');
  });
});


/**
 * `[UB.PL.15]` El aviso de «sin lugar todavía» mira las CARAS, no las piezas.
 *
 * ── El defecto, medido en prod el 2026-11-27 ────────────────────────────────────────────────
 * Con el croquis de Padre Hidalgo ya dibujado —las dos caras del pasillo B y las dos del C en el
 * dibujo, a la vista— el aviso de abajo seguía diciendo **«7 piezas armadas, sin lugar todavía:
 * Anaquel de pasillo B, Anaquel de pasillo C, …»**. La pantalla afirmaba algo falso sobre algo
 * que el usuario tenía delante de los ojos.
 *
 * La causa: desde `[UB.PL.11]` el lugar vive en la CARA (`fila` · `columna` · `mira`) y
 * `fixture.fila` quedó como campo viejo que ya nadie escribe. El aviso seguía mirando ése.
 */
describe('[UB.PL.15] el aviso de «sin lugar» nombra CARAS, no piezas', () => {
  const pieza = (id: string, pasillo: string, tipo: 'anaquel' | 'cabecera') =>
    ({ id, zona: 'T', tipo, pasillo, racks: 10, niveles: 5, fila: null, columna: null, orden: 0, label: null,
       warehouse_id: 'w' }) as unknown as Parameters<typeof nombresDeCarasSinLugar>[1][number];
  const cara = (id: string, fixture_id: string, modo: string, puesta: boolean) =>
    ({ id, fixture_id, slot: 1, racks_modo: modo, rack_desde: null, rack_hasta: null, label: null,
       fila: puesta ? 1 : null, columna: puesta ? 1 : null, mira: puesta ? 'abajo' : null,
     }) as unknown as Parameters<typeof nombresDeCarasSinLugar>[0][number];

  const piezas = [pieza('b', 'B', 'anaquel'), pieza('d', 'D', 'cabecera')];

  it('⭐ una pieza con TODAS sus caras puestas no aparece — el caso que se vio en Padre Hidalgo', () => {
    const caras = [cara('b1', 'b', 'nones', true), cara('b2', 'b', 'pares', true)];
    expect(nombresDeCarasSinLugar(caras, piezas)).toEqual([]);
  });

  it('nombra sólo las caras que faltan, con su nombre de tienda', () => {
    const caras = [cara('b1', 'b', 'nones', true), cara('b2', 'b', 'pares', false), cara('d1', 'd', 'todos', false)];
    expect(nombresDeCarasSinLugar(caras, piezas)).toEqual(['Anaquel de pasillo B · pares', 'Cabecera D']);
  });

  it('⛔ NEGATIVA: la pieza puede estar «sin acomodar» y sus caras puestas — y manda la CARA', () => {
    // Las piezas de arriba tienen fila y columna en null, o sea `estaAcomodada()` da false para
    // las dos. Si el aviso mirara la pieza, diría que B no tiene lugar; mirando las caras, no.
    const caras = [cara('b1', 'b', 'nones', true), cara('b2', 'b', 'pares', true), cara('d1', 'd', 'todos', true)];
    expect(piezas.every((p) => !estaAcomodada(p))).toBe(true);
    expect(nombresDeCarasSinLugar(caras, piezas)).toEqual([]);
  });

  it('una cara cuya pieza no está en la zona se omite, no se nombra «sin nombre»', () => {
    const caras = [cara('x1', 'fantasma', 'nones', false), cara('d1', 'd', 'todos', false)];
    expect(nombresDeCarasSinLugar(caras, piezas)).toEqual(['Cabecera D']);
  });

  it('sin caras, no hay nada que avisar', () => {
    expect(nombresDeCarasSinLugar([], piezas)).toEqual([]);
  });
});

/**
 * `[UB.RF.30]` El panel del rack dice en qué NIVELES de ese rack está cada producto.
 *
 * Un producto puede tener lugares en varios racks y en las dos zonas; si no se filtrara por el
 * prefijo, el panel de `TA01` diría los niveles de `TB07`. Y el nivel se lee del código, que es
 * donde vive: `TA013` es el nivel 3 de `TA01`.
 */
describe('[UB.RF.30] mapa · en qué niveles del rack está el producto', () => {
  it('un solo nivel se dice en singular', () => {
    expect(nivelesEnElRack([{ code: 'TA013' }], 'TA01')).toBe('nivel 3');
  });

  it('⭐ varios niveles van ordenados y con «y» al final', () => {
    expect(nivelesEnElRack([{ code: 'TA013' }, { code: 'TA011' }, { code: 'TA015' }], 'TA01')).toBe('niveles 1, 3 y 5');
  });

  it('⭐ NEGATIVA: los lugares de OTRO rack no cuentan (si contaran, el panel mentiría)', () => {
    expect(nivelesEnElRack([{ code: 'TB071' }, { code: 'BA053' }], 'TA01')).toBe('');
  });

  it('⭐ NEGATIVA: TA011 y TA111 empiezan parecido pero son racks distintos', () => {
    expect(nivelesEnElRack([{ code: 'TA111' }], 'TA01')).toBe('');
    expect(nivelesEnElRack([{ code: 'TA111' }], 'TA11')).toBe('nivel 1');
  });

  it('sin lugares acá no se dice nada, en vez de «nivel» sin número', () => {
    expect(nivelesEnElRack([], 'TA01')).toBe('');
  });
});

/**
 * `[UB.VN.7]` **El panel del rack dice su corte con palabras.** ⚠️ Acá el universo es el RACK entero
 * —no un nivel—, así que este panel NUNCA tuvo el defecto de cortar y después filtrar: ese era de
 * Contenido y de Asignación. Lo que sí tenía es que el corte sólo se insinuaba con un botón
 * («Ver los 97 en Asignación»). Ahora se dice, con la misma frase y la misma función que las otras
 * dos pantallas (ADR-056: una sola implementación).
 */
describe('[UB.VN.7] mapa · el corte del panel del rack se dice', () => {
  it('con el tope de 25 del panel y un rack de 97, lo dice', () => {
    expect(avisoDeTope(25, 97)).toBe('Se muestran 25 de 97');
  });

  it('⭐ NEGATIVA: un rack que entra entero no muestra ningún aviso', () => {
    expect(avisoDeTope(12, 12)).toBeNull();
  });
});

/**
 * `[UB.CR.3.16]` La ayuda del campo de código ya se lee con el campo (`aria-describedby`). Cuando
 * ADEMÁS era región viva, el lector de pantalla la decía en cada tecla: cinco veces por código, y
 * cuatro de ellas sobre un código a medias ("Falta el rack", "Falta el nivel"…). Lo que se anuncia
 * es el veredicto, una vez, cuando ya hay código completo.
 */
describe('[UB.CR.3.16] el lector de pantalla no habla en cada tecla', () => {
  const ayuda = 'Bodega · pasillo A · rack 5 · nivel 3.';

  it('CONTROL: un código completo SÍ se anuncia', () => {
    expect(loQueSeAnuncia('BA053', ayuda)).toBe(ayuda);
  });

  it('⛔ NEGATIVA: a media captura no se anuncia NADA', () => {
    expect(loQueSeAnuncia('B', ayuda)).toBe('');
    expect(loQueSeAnuncia('BA', ayuda)).toBe('');
    expect(loQueSeAnuncia('BA0', ayuda)).toBe('');
    expect(loQueSeAnuncia('BA05', ayuda)).toBe('');
  });

  it('un código inválido pero COMPLETO sí se anuncia: ahí ya hay algo que decir', () => {
    expect(loQueSeAnuncia('BA0X3', 'El rack va de 01 a 99.')).toBe('El rack va de 01 a 99.');
  });

  it('los espacios no cuentan como código', () => {
    expect(loQueSeAnuncia('  BA0  ', ayuda)).toBe('');
  });
});

/**
 * `[UB.CR.3.18]` Cerrar el panel del mueble —o tocar otra cara— tiraba el nombre, el tipo o los
 * racks que alguien acababa de teclear, sin avisar y sin manera de recuperarlo.
 */
describe('[UB.CR.3.18] lo tecleado no se tira sin preguntar', () => {
  it('CONTROL: con el panel abierto y algo tecleado, se pregunta', () => {
    expect(hayQueAvisarDelBorrador({ label: 'Refrigerados' }, true)).toBe(true);
    expect(hayQueAvisarDelBorrador({ racks: 12 }, true)).toBe(true);
  });

  it('⛔ NEGATIVA: sin nada tecleado NO se estorba a nadie', () => {
    expect(hayQueAvisarDelBorrador({}, true)).toBe(false);
  });

  it('⛔ NEGATIVA: sin panel abierto no hay nada que perder', () => {
    expect(hayQueAvisarDelBorrador({ label: 'Refrigerados' }, false)).toBe(false);
  });
});

/**
 * `[UB.CR.3.19]` Retirar un mueble del croquis existía en el servidor desde `[UB.VN.5]` y la
 * pantalla no tenía cómo llamarlo. Lo que se dice después tiene que declarar las ubicaciones DADAS
 * DE BAJA que seguían colgando: no estorban, pero si no se nombran nadie sabe que quedaron ahí.
 */
describe('[UB.CR.3.19] lo que se dice después de retirar un mueble', () => {
  it('CONTROL: nombra el mueble, sus caras y las bajas que colgaban', () => {
    expect(textoDeRetiro({ id: 'x', nombre: 'Pasillo A', caras: 2, ubicaciones_de_baja: 3 }))
      .toBe('Pasillo A salió del croquis con sus 2 caras. Seguían colgando de él 3 ubicación(es) dadas de baja, que no se tocaron.');
  });

  it('⛔ NEGATIVA: sin bajas colgando NO se inventa la frase', () => {
    const f = textoDeRetiro({ id: 'x', nombre: 'Caja 3', caras: 1, ubicaciones_de_baja: 0 });
    expect(f).toBe('Caja 3 salió del croquis con sus 1 cara.');
    expect(f).not.toContain('baja');
  });
});

describe('[UB.CR.4.7] loQueDiceUnRack — el cuadro dice su número, y «no medido» dice «—»', () => {
  it('con productos ubicados y venta, dice las ventas al día y el periodo', () => {
    const r = loQueDiceUnRack({ visitas_90d: 1800, productos: 20 }, 90);
    expect(r.num).toBe('20');
    expect(r.medido).toBe(true);
    expect(r.aria).toBe('20 ventas al día en 90 días');
  });

  it('⛔ NEGATIVA — SIN productos ubicados dice «—» y declara que no se midió, nunca cero', () => {
    const r = loQueDiceUnRack({ visitas_90d: 0, productos: 0 }, 90);
    expect(r.num).toBe('—');
    expect(r.medido).toBe(false);
    expect(r.aria).toContain('no se midió');
    expect(r.num).not.toBe('0');
    // Y lo mismo cuando el rack no vino en la medición: no se inventa un cero.
    expect(loQueDiceUnRack(undefined, 90).num).toBe('—');
    expect(loQueDiceUnRack(undefined, 90).medido).toBe(false);
  });

  it('⭐ un rack CON productos y SIN una sola venta sí dice cero: eso se midió y es lo que decide moverlo', () => {
    const r = loQueDiceUnRack({ visitas_90d: 0, productos: 14 }, 90);
    expect(r.num).toBe('0');
    expect(r.medido).toBe(true);
    expect(r.aria).toBe('ninguna venta en 90 días');
  });

  it('menos de una venta al día se dice «<1», que no es lo mismo que ninguna', () => {
    const r = loQueDiceUnRack({ visitas_90d: 45, productos: 9 }, 90);
    expect(r.num).toBe('<1');
    expect(r.medido).toBe(true);
  });

  it('⛔ NEGATIVA — una ventana de cero días no se divide: no hay número, hay «—»', () => {
    expect(loQueDiceUnRack({ visitas_90d: 900, productos: 5 }, 0).num).toBe('—');
    expect(loQueDiceUnRack({ visitas_90d: 900, productos: 5 }, 0).medido).toBe(false);
  });
});

/**
 * `[UB.CR.4]` + `[UB.RF.20]` **El universo de la cifra del plano es el ALMACÉN, no el croquis.**
 *
 * Medido en prod el 2026-12-11, La Piedad Abastos, zona tienda: el mapa dibuja **7 pasillos, 14
 * caras y 80 racks**, y el croquis tiene **2 caras**, las del pasillo A. Con el denominador viejo
 * la pantalla publicaba «Plano por acomodar: 2, de 2 dibujadas» — cierto en el universo del
 * croquis y falso en el que lee la persona, que ve el mapa entero al lado. Dibujar una cara y
 * acomodarla son dos trabajos y los dos faltan, así que la cifra los suma.
 *
 * Y sigue valiendo lo de origen: **«0 por acomodar» y «nadie dibujó nada» se leen igual y
 * significan lo contrario**, uno es trabajo terminado y el otro trabajo que ni empezó (ADR-056).
 */
describe('[UB.CR.4] cuánto falta del plano, en la cifra de arriba', () => {
  it('⛔⛔ NEGATIVA, el caso de prod: con 14 caras y 2 dibujadas NO dice «2», dice las 14', () => {
    const m = avanceDelPlano(14, 2, 2); // La Piedad Abastos, tienda, 2026-12-11
    expect(m.value).toBe(14);
    expect(m.value).not.toBe(2);
    expect(m.label).toBe('Plano por dibujar');
    expect(m.sub).toBe('las 14 caras del almacén, ninguna en su lugar');
    expect(m.tone).toBe('warn');
  });

  it('⛔ NEGATIVA: sin ningún frente en el mapa NO publica un cero, declara que no está medido', () => {
    const m = avanceDelPlano(0, 0, 0);
    expect(m.value).toBe('sin medir');
    expect(m.state).toBe('no_medido');
    expect(m.stateNote).toBeTruthy();
    expect(m.value).not.toBe(0);
    expect(m.tone).toBeUndefined();
  });

  it('⛔ NEGATIVA: una cara dibujada y sin lugar NO absuelve a las que faltan por dibujar', () => {
    // 14 caras, 13 dibujadas, 1 de ellas sin lugar → faltan la que falta por dibujar + esa = 2.
    const m = avanceDelPlano(14, 13, 1);
    expect(m.value).toBe(2);
    expect(m.sub).toBe('de 14 caras del almacén');
  });

  it('con caras sin acomodar dice cuántas faltan, de cuántas, y lo marca', () => {
    const m = avanceDelPlano(15, 15, 9); // Padre Hidalgo el 2026-12-10: dibujadas todas, 9 sin lugar
    expect(m.value).toBe(9);
    expect(m.tone).toBe('warn');
    expect(m.sub).toBe('de 15 caras del almacén');
    expect(m.state).toBeUndefined();
  });

  it('con todas acomodadas dice «completo», y NO se marca como pendiente', () => {
    const m = avanceDelPlano(15, 15, 0);
    expect(m.value).toBe('completo');
    expect(m.sub).toBe('15 caras con su lugar');
    expect(m.tone).toBeUndefined();
    expect(m.state).toBeUndefined();
  });

  it('⭐ las cuatro ramas dan un rótulo distinto: ninguna se puede confundir con otra', () => {
    const rotulos = [avanceDelPlano(0, 0, 0), avanceDelPlano(14, 2, 2), avanceDelPlano(15, 15, 9), avanceDelPlano(15, 15, 0)].map((m) => `${m.label}=${m.value}`);
    expect(new Set(rotulos).size).toBe(4);
  });
});

/**
 * `[UB.RC.5]` **El detalle del rack no puede caer 3.8 pantallas abajo.** Medido en prod el 2026-12-21
 * a 390×846, CEDIS: el contenedor que desplaza mide 697 px, el contenido 2,938 px y el panel del rack
 * empieza a **2,655 px** del tope. Tocar un cuadro no mostraba nada; había que bajar casi cuatro
 * pantallas para encontrar lo que uno acababa de pedir. Y el módulo es de teléfono: **37 persona-días
 * en celular y 11 personas** en 30 días, contra 59 en computadora.
 */
describe('[UB.RC.5] mapa · dónde cabe el detalle del rack', () => {
  it('a 390 px (el teléfono medido) el panel NO cabe al lado', () => {
    expect(noCabeAlLado(390)).toBe(true);
  });

  it('justo por debajo del punto en que el flex envuelve, tampoco', () => {
    expect(noCabeAlLado(ENVUELVE_PX - 1)).toBe(true);
  });

  it('⭐ justo en el punto, y por encima, SÍ cabe: el panel se queda al lado', () => {
    expect(noCabeAlLado(ENVUELVE_PX)).toBe(false);
    expect(noCabeAlLado(1440)).toBe(false);
  });

  it('⭐ un ancho de 0 es «todavía no se midió», NO angosto: si contara, la pantalla nacería con el panel encima', () => {
    expect(noCabeAlLado(0)).toBe(false);
  });

  it('el umbral es la cuenta del propio flex: 36rem del mapa + 20rem del panel + .75rem de gap', () => {
    expect(ENVUELVE_PX).toBe(16 * (36 + 20 + 0.75));
  });
});

/**
 * `[UB.RC.5]` El rack se llama igual esté el panel al lado o encima. Vive en una sola función porque
 * son dos lugares de la plantilla los que lo escriben, y dos lugares es donde empiezan a divergir.
 */
describe('[UB.RC.5] mapa · el rótulo del rack', () => {
  it('lleva el pasillo, el rack a dos dígitos y la zona en palabras', () => {
    expect(rotuloDelRack('D', 1, 'T')).toBe('Rack D01 · tienda');
    expect(rotuloDelRack('A', 14, 'B')).toBe('Rack A14 · bodega');
  });

  it('⭐ el rack de dos dígitos no se rellena de más', () => {
    expect(rotuloDelRack('K', 22, 'B')).toBe('Rack K22 · bodega');
  });
});

/**
 * `[UB.IU.1]` **En un teléfono, el mapa estaba por debajo del pliegue.** Medido en prod el 2026-12-23
 * a 390×846, CEDIS: el primer rack nacía a **1,097 px** de una pantalla de 846 — en una pantalla que se
 * llama «Mapa» había que desplazar para ver el mapa. El marco pesaba: el encabezado **234 px** (59 en
 * escritorio) y la tira de cifras **213** (74 en escritorio), porque las piezas envuelven.
 */
describe('[UB.IU.1] mapa · un teléfono no es sólo una pantalla angosta', () => {
  it('a 390 px el contenedor es de teléfono', () => {
    expect(esTelefono(358)).toBe(true); // el ancho real del .ub-split a 390 px, medido en prod
  });

  it('⭐ una tableta de 768 px es angosta pero NO es teléfono: el detalle no cabe al lado, la tira sí', () => {
    expect(noCabeAlLado(768)).toBe(true);
    expect(esTelefono(768)).toBe(false);
  });

  it('justo en el umbral, y por encima, deja de ser teléfono', () => {
    expect(esTelefono(TELEFONO_PX)).toBe(false);
    expect(esTelefono(TELEFONO_PX - 1)).toBe(true);
  });

  it('⭐ un ancho de 0 es «todavía no se midió», NO un teléfono', () => {
    expect(esTelefono(0)).toBe(false);
  });

  it('el umbral son 34rem: por debajo, de 4 a 6 cifras de ~140 px envuelven en tres renglones', () => {
    expect(TELEFONO_PX).toBe(16 * 34);
  });
});

/**
 * `[UB.IU.1]` La tira en una línea **no esconde ninguna cifra**: las dice todas. Plegar dejaría a la
 * persona buscándolas; derivar se las da leídas.
 */
describe('[UB.IU.1] mapa · las mismas cifras, en una línea', () => {
  const tira = [
    { label: 'Ubicaciones en tienda', value: 1, sub: 'las que recorre este mapa' },
    { label: 'Ubicaciones con producto', value: 0, sub: 'nadie tiene lugar fijo todavia' },
    { label: 'Con mercancía', value: 'sin medir', format: 'text' as const, state: 'no_medido' as const },
    { label: 'Plano por dibujar', value: 2, sub: 'las 2 caras del almacén, ninguna en su lugar' },
  ];

  it('dice las cuatro, en el mismo orden', () => {
    expect(resumenEnUnaLinea(tira)).toBe(
      'ubicaciones en tienda 1 · ubicaciones con producto 0 · con mercancía sin medir · plano por dibujar 2',
    );
  });

  it('⛔ lo NO MEDIDO sigue diciendo «sin medir», nunca cero (ADR-056)', () => {
    const l = resumenEnUnaLinea(tira);
    expect(l).toContain('con mercancía sin medir');
    expect(l).not.toContain('con mercancía 0');
  });

  it('⭐ ninguna cifra se queda fuera: hay tantos tramos como cifras', () => {
    expect(resumenEnUnaLinea(tira).split(' · ')).toHaveLength(tira.length);
    const seis = [...tira, { label: 'Bloqueadas', value: 3 }, { label: 'Código libre', value: 7 }];
    expect(resumenEnUnaLinea(seis).split(' · ')).toHaveLength(6);
  });

  it('sin cifras no inventa texto', () => {
    expect(resumenEnUnaLinea([])).toBe('');
  });
});
