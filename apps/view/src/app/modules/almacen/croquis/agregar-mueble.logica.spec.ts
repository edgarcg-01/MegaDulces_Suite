import type { WarehouseFixture } from '@megadulces/contracts';
import { cuerpoDelAlta, letraLibre, letrasSueltas, loQueVaAPasar, motivoDeLaLetra, motivoDelBorrador, propuesta, textoDeAlta } from './agregar-mueble.logica';

/**
 * `[UB.PL.20]` R6b — Lo que «Agregar mueble» propone sin preguntar, y lo que dice antes de guardar.
 * La tienda de fondo tiene la forma de Padre Hidalgo: anaqueles A–C de 22 racks y 4 niveles, cabeceras
 * D y E de 2 racks, y una cabecera de 1 rack.
 */
const pieza = (pasillo: string | null, tipo: WarehouseFixture['tipo'], racks: number, niveles: number, zona: 'T' | 'B' = 'T', label: string | null = null): WarehouseFixture => ({
  id: `${zona}${pasillo ?? tipo}`, warehouse_id: 'w', zona, tipo, pasillo, racks, niveles, fila: null, columna: null, orden: null, label,
});
const tienda = [
  pieza('A', 'anaquel', 22, 4), pieza('B', 'anaquel', 22, 4), pieza('C', 'anaquel', 18, 5),
  pieza('D', 'cabecera', 2, 3), pieza('E', 'cabecera', 2, 3), pieza('G', 'cabecera', 1, 3),
  pieza(null, 'caja', 1, 1, 'T', 'Caja 1'),
  pieza('F', 'anaquel', 10, 2, 'B'),
];

describe('[UB.PL.20] la letra que se propone y la que se niega', () => {
  it('propone la primera letra que nadie usa EN ESA ZONA (la F de bodega no cuenta en tienda)', () => {
    expect(letraLibre(tienda, 'T')).toBe('F');
    expect(letraLibre(tienda, 'B')).toBe('A');
  });

  it('⛔ una letra repetida se niega al escribirla, en minúscula también, con el texto del servidor', () => {
    expect(motivoDeLaLetra('e', tienda, 'T')).toBe('La letra E ya es de Cabecera E: dos piezas con la misma letra producen los mismos códigos.');
    expect(motivoDeLaLetra('F', tienda, 'T')).toBeNull();
    expect(motivoDeLaLetra('Ñ', tienda, 'T')).toMatch(/sin Ñ/);
    expect(motivoDeLaLetra('', tienda, 'T')).toMatch(/Escribe la letra/);
  });

  it('⛔ no propone una letra con ubicaciones sueltas: ésas se ofrecen aparte, y sólo las que ningún mueble usa', () => {
    expect(letraLibre(tienda, 'T', ['F', 'h'])).toBe('I');
    expect(letrasSueltas(tienda, 'T', ['h', 'F', 'E', 'F'])).toEqual(['F', 'H']);
    expect(propuesta('cabecera', tienda, 'T', ['F']).pasillo).toBe('H');
  });

  it('con las 26 letras usadas, no inventa una', () => {
    const llena = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => pieza(l, 'anaquel', 1, 1));
    expect(letraLibre(llena, 'T')).toBeNull();
  });
});

describe('[UB.PL.20] lo que se propone al abrir', () => {
  it('una cabecera toma los racks y niveles que más se repiten entre las cabeceras de la zona', () => {
    expect(propuesta('cabecera', tienda, 'T')).toEqual({ tipo: 'cabecera', pasillo: 'F', racks: 2, niveles: 3, label: null });
  });

  it('una isla, sin islas en la zona, toma los de cualquier mueble con códigos, dentro de su tope', () => {
    // La moda de racks de la tienda es 2 (dos cabeceras) y cabe en el tope de 8 de la isla.
    expect(propuesta('isla', tienda, 'T')).toEqual({ tipo: 'isla', pasillo: 'F', racks: 2, niveles: 3, label: null });
  });

  it('nunca propone más racks de los que el tipo admite', () => {
    const anaqueles = [pieza('A', 'anaquel', 22, 4), pieza('B', 'anaquel', 22, 4)];
    expect(propuesta('cabecera', anaqueles, 'T').racks).toBe(4);
  });

  it('en una zona vacía, uno y cuatro', () => {
    expect(propuesta('anaquel', [], 'T')).toEqual({ tipo: 'anaquel', pasillo: 'A', racks: 1, niveles: 4, label: null });
  });

  it('una caja no lleva letra ni racks: se propone con el nombre que sigue', () => {
    expect(propuesta('caja', tienda, 'T')).toEqual({ tipo: 'caja', pasillo: null, racks: null, niveles: null, label: 'Caja 2' });
    expect(propuesta('mostrador', tienda, 'T').label).toBe('Mostrador 1');
  });

  it('⛔ el nombre que propone no repite uno que ya existe', () => {
    const conCaja2 = [...tienda, pieza(null, 'mostrador', 1, 1, 'T', 'Caja 2')];
    expect(propuesta('caja', conCaja2, 'T').label).toBe('Caja 3');
  });
});

describe('[UB.PL.20] lo que falta antes de guardar', () => {
  it('sin nada que falte, se puede mandar', () => {
    expect(motivoDelBorrador(propuesta('cabecera', tienda, 'T'), tienda, 'T')).toBeNull();
  });

  it('⛔ fuera del tope de racks o de niveles, lo dice con el tope', () => {
    expect(motivoDelBorrador({ ...propuesta('cabecera', tienda, 'T'), racks: 5 }, tienda, 'T')).toBe('Cabecera: de 1 a 4 racks.');
    expect(motivoDelBorrador({ ...propuesta('cabecera', tienda, 'T'), niveles: 0 }, tienda, 'T')).toBe('Cabecera: de 1 a 9 niveles.');
    expect(motivoDelBorrador({ ...propuesta('cabecera', tienda, 'T'), racks: null }, tienda, 'T')).toBe('Cabecera: de 1 a 4 racks.');
  });

  it('⛔ una caja sin nombre no se manda', () => {
    expect(motivoDelBorrador({ ...propuesta('caja', tienda, 'T'), label: '  ' }, tienda, 'T')).toMatch(/cómo se llama/);
  });

  it('⛔ una caja con el nombre de otro mueble no se manda', () => {
    expect(motivoDelBorrador({ ...propuesta('caja', tienda, 'T'), label: ' caja 1 ' }, tienda, 'T')).toBe('Ya hay un mueble que se llama Caja 1: ponle otro nombre.');
  });
});

describe('[UB.PL.20] la línea de lo que va a pasar', () => {
  it('dice cuántas se crean y cuántas ya existían, en singular y plural', () => {
    const sim = (nuevas: number, ya: number, de_baja = 0, quedan_fuera = 0) => ({ ok: true, motivo: null, total: nuevas + ya, nuevas, ya_existian: ya, de_baja, quedan_fuera });
    expect(loQueVaAPasar('cabecera', sim(4, 2))).toBe('Se crean 4 ubicaciones nuevas; 2 ya existían y se suman a este mueble.');
    expect(loQueVaAPasar('cabecera', sim(1, 1))).toBe('Se crea 1 ubicación nueva; 1 ya existía y se suma a este mueble.');
    expect(loQueVaAPasar('anaquel', sim(8, 0))).toBe('Se crean 8 ubicaciones nuevas.');
    expect(loQueVaAPasar('anaquel', sim(0, 3))).toBe('No se crea ninguna ubicación: las 3 ya existían y se suman a este mueble.');
    expect(loQueVaAPasar('anaquel', sim(0, 1))).toBe('No se crea ninguna ubicación: la que ya existía se suma a este mueble.');
  });

  it('⛔ dice las que siguen de baja y las de esa letra que se quedan fuera del mueble', () => {
    const sim = { ok: true, motivo: null, total: 2, nuevas: 1, ya_existian: 1, de_baja: 1, quedan_fuera: 3 };
    expect(loQueVaAPasar('cabecera', sim, 'e')).toBe(
      'Se crea 1 ubicación nueva; 1 ya existía y se suma a este mueble. De las que ya existían, 1 está dada de baja y sigue así. 3 ubicaciones de la letra E no caben en esos racks y niveles: se quedan sin mueble.',
    );
    expect(loQueVaAPasar('cabecera', { ...sim, de_baja: 0, quedan_fuera: 1 }, 'E')).toMatch(/1 ubicación de la letra E no cabe en esos racks y niveles: se queda sin mueble\.$/);
  });

  it('mientras no contesta el servidor no inventa un número; si se niega, dice por qué', () => {
    expect(loQueVaAPasar('cabecera', null)).toBe('Contando ubicaciones…');
    expect(loQueVaAPasar('cabecera', { ok: false, motivo: 'La letra A ya es de Anaquel de pasillo A.', total: 0, nuevas: 0, ya_existian: 0, de_baja: 0, quedan_fuera: 0 }))
      .toBe('La letra A ya es de Anaquel de pasillo A.');
  });

  it('una caja dice que no lleva ubicaciones, sin preguntar al servidor', () => {
    expect(loQueVaAPasar('caja', null)).toBe('No lleva ubicaciones: no guarda mercancía con código.');
  });
});

describe('[UB.PL.20] lo que dice el editor cuando el mueble nació', () => {
  it('con su cuenta, y sin «0 nuevas» cuando no hubo', () => {
    expect(textoDeAlta('Cabecera E', 4, 2, true)).toBe('Cabecera E se agregó con 4 ubicaciones nuevas y 2 que ya existían. Ya está en la mano: ponlo en el plano.');
    expect(textoDeAlta('Cabecera E', 0, 1, true)).toBe('Cabecera E se agregó con 1 que ya existía. Ya está en la mano: ponlo en el plano.');
    expect(textoDeAlta('Caja 2', 0, 0, false)).toBe('Caja 2 se agregó. Ya está en la mano: ponlo en el plano.');
  });
});

describe('[UB.PL.20] el cuerpo que va al servidor', () => {
  it('la letra va en mayúscula y una caja va sin letra, con uno y uno', () => {
    expect(cuerpoDelAlta({ tipo: 'cabecera', pasillo: 'f ', racks: 2, niveles: 3, label: null }, 'w', 'T', 'k'))
      .toEqual({ id: 'k', warehouse_id: 'w', zona: 'T', tipo: 'cabecera', pasillo: 'F', racks: 2, niveles: 3, label: null });
    expect(cuerpoDelAlta({ tipo: 'caja', pasillo: null, racks: null, niveles: null, label: ' Caja 2 ' }, 'w', 'T', 'k'))
      .toEqual({ id: 'k', warehouse_id: 'w', zona: 'T', tipo: 'caja', pasillo: null, racks: 1, niveles: 1, label: 'Caja 2' });
  });
});
