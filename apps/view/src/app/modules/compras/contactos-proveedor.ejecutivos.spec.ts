import type { ContactoProveedor, ContactosDelProveedor, SucursalDeCompra } from '@megadulces/contracts';
import {
  atendidaPor, atiendeEnPalabras, estadoPlaza, gruposDeSucursales, marcarPlaza, ningunaMarcada, notaDeCasilla, puedeAgregarEjecutivo,
  sinEjecutivoEnPalabras,
} from './contactos-proveedor';

/**
 * `[PQ.3.33]` Varios ejecutivos, cada uno con sus sucursales — lo que la ficha pone en palabras (anexo C §10.28; DC69,
 * DC70). Las sucursales y plazas son las medidas en prod el 2026-12-14; el caso es el del pedido: un ejecutivo ve La
 * Piedad y Zamora, el otro Morelia.
 */
const S: SucursalDeCompra[] = [
  { code: '00', nombre: 'CEDIS', plaza: 'Corporativo' },
  { code: '01', nombre: 'Padre Hidalgo', plaza: 'La Piedad' },
  { code: '02', nombre: 'La Piedad Abastos', plaza: 'La Piedad' },
  { code: '03', nombre: '8 Esquinas', plaza: 'La Piedad' },
  { code: '04', nombre: 'Yurécuaro', plaza: 'La Piedad' },
  { code: '05', nombre: 'Zamora Centro', plaza: 'Zamora' },
  { code: '06', nombre: 'Canindo', plaza: 'Zamora' },
  { code: '07', nombre: 'Morelia Madero', plaza: 'Morelia' },
  { code: '08', nombre: 'Morelia Abastos', plaza: 'Morelia' },
];
const eje = (id: string, nombre: string | null, sucursales: string[], o: Partial<ContactoProveedor> = {}): ContactoProveedor => ({
  papel: 'ejecutivo', id, sucursales, guardado: true, nombre, email: null, whatsapp: null, actualizado_por: null, actualizado: null, ...o,
});
const cob = (o: Partial<NonNullable<ContactosDelProveedor['cobertura']>> = {}) => ({ measured: true, admite_varios: true, sucursales: S, ...o });
const LP_Z = ['01', '02', '03', '04', '05', '06'];
const ana = eje('a', 'Ana López', LP_Z);
const beto = eje('b', 'Beto Ruiz', ['07', '08']);

describe('[PQ.3.33] a quién atiende cada ejecutivo, en palabras', () => {
  it('el caso del pedido: la plaza entera por su nombre', () => {
    const d = { contactos: [ana, beto], cobertura: cob() };
    expect(atiendeEnPalabras(ana, d)).toBe('Atiende La Piedad y Zamora');
    expect(atiendeEnPalabras(beto, d)).toBe('Atiende Morelia');
  });
  it('uno solo y sin sucursales no dice nada (atiende todo, como siempre); con varios, el que no tiene dice «Sin sucursales asignadas»', () => {
    const solo = eje('a', 'Ana López', []);
    expect(atiendeEnPalabras(solo, { contactos: [solo], cobertura: cob() })).toBeNull();
    expect(atiendeEnPalabras(solo, { contactos: [solo, beto], cobertura: cob() })).toBe('Sin sucursales asignadas');
  });
  it('ninguna marcada en el diálogo: el único atiende todas; con otro en la ficha, queda sin sucursales', () => {
    const solo = eje('a', 'Ana López', []);
    expect(ningunaMarcada({ contactos: [solo], cobertura: cob() }, 'a')).toBe('Ninguna marcada: atiende todas.');
    expect(ningunaMarcada({ contactos: [solo, beto], cobertura: cob() }, 'a')).toBe('Ninguna marcada: queda sin sucursales asignadas.');
    expect(ningunaMarcada({ contactos: [solo], cobertura: cob() }, null)).toBe('Ninguna marcada: queda sin sucursales asignadas.');
    expect(ningunaMarcada({ contactos: [eje('q', null, [])], cobertura: cob() }, null)).toBe('Ninguna marcada: atiende todas.');
  });
  it('NEGATIVA: un ejecutivo quitado o un papel que no es ejecutivo no dicen a quién atienden', () => {
    const quitado = eje('q', null, ['01']);
    expect(atiendeEnPalabras(quitado, { contactos: [quitado, ana], cobertura: cob() })).toBeNull();
    const cobranza: ContactoProveedor = { ...ana, papel: 'cobranza', sucursales: null };
    expect(atiendeEnPalabras(cobranza, { contactos: [cobranza], cobertura: cob() })).toBeNull();
  });
  it('sin la lista (no se pudo leer), cada sucursal por su nombre de siempre: nunca su número', () => {
    const d = { contactos: [ana, beto], cobertura: cob({ measured: false, sucursales: [] }) };
    expect(atiendeEnPalabras(beto, d)).toBe('Atiende Morelia Madero y Morelia Abastos');
    expect(atiendeEnPalabras(beto, d)).not.toMatch(/\d/);
  });
});

describe('[PQ.3.33] qué sucursales quedan sin ejecutivo (DC70)', () => {
  it('el caso del pedido: el CEDIS, que nadie nombró, se dice por su nombre', () => {
    expect(sinEjecutivoEnPalabras({ contactos: [ana, beto], cobertura: cob() })).toBe('Sin ejecutivo: CEDIS');
  });
  it('quitar a Beto deja Morelia (la plaza entera) sin nadie', () => {
    const quitado = eje('b', null, []);
    expect(sinEjecutivoEnPalabras({ contactos: [ana, quitado], cobertura: cob() })).toBe('Sin ejecutivo: CEDIS y Morelia');
  });
  it('no se dice si la ficha no reparte sucursales, si todas tienen a alguien o si no se pudo leer la lista', () => {
    expect(sinEjecutivoEnPalabras({ contactos: [eje('a', 'Ana López', [])], cobertura: cob() })).toBeNull();
    expect(sinEjecutivoEnPalabras({ contactos: [eje('a', 'Ana López', ['00', ...LP_Z]), beto], cobertura: cob() })).toBeNull();
    expect(sinEjecutivoEnPalabras({ contactos: [ana, beto], cobertura: cob({ measured: false, sucursales: [] }) })).toBeNull();
    expect(sinEjecutivoEnPalabras({ contactos: [ana, beto] })).toBeNull();
  });
});

describe('[PQ.3.33] agregar otro ejecutivo', () => {
  it('sólo si la ficha ya admite varios y hay al menos uno (el primero se agrega en su renglón)', () => {
    expect(puedeAgregarEjecutivo({ contactos: [ana], cobertura: cob() })).toBe(true);
    expect(puedeAgregarEjecutivo({ contactos: [ana], cobertura: cob({ admite_varios: false }) })).toBe(false);
    expect(puedeAgregarEjecutivo({ contactos: [eje('q', null, [])], cobertura: cob() })).toBe(false);
    expect(puedeAgregarEjecutivo({ contactos: [ana] })).toBe(false);
  });
});

describe('[PQ.3.33] las casillas del diálogo', () => {
  const d = { contactos: [ana, beto], cobertura: cob() };
  it('por plaza; la plaza de una sola sucursal no lleva casilla propia; las de otro, con quién las atiende', () => {
    const g = gruposDeSucursales(d, 'a');
    expect(g.map((x) => [x.plaza, x.conCasilla])).toEqual([['Corporativo', false], ['La Piedad', true], ['Zamora', true], ['Morelia', true]]);
    expect(g[3].sucursales.map((s) => s.ocupadaPor)).toEqual(['Beto Ruiz', 'Beto Ruiz']);
    expect(g[1].sucursales.every((s) => s.ocupadaPor === null)).toBe(true);
    expect(atendidaPor(g[3].sucursales[0])).toBe('la atiende Beto Ruiz');
  });
  it('la plaza que atiende entera OTRO mismo ejecutivo lo dice una vez, en la plaza; sus sucursales ya no lo repiten', () => {
    const g = gruposDeSucursales(d, null);
    expect(g.map((x) => x.ocupadaPor)).toEqual([null, 'Ana López', 'Ana López', 'Beto Ruiz']);
    expect(atendidaPor(g[1])).toBe('la atiende Ana López');
    expect(g[1].sucursales.map((s) => notaDeCasilla(g[1], s))).toEqual([null, null, null, null]);
    expect(g[1].sucursales.every((s) => s.ocupadaPor === 'Ana López')).toBe(true);
  });
  it('NEGATIVA: la plaza a medias o de dos ejecutivos no se atribuye a nadie, y cada sucursal dice quién la atiende', () => {
    const p1 = eje('c', 'Carla Díaz', ['02']);
    const p2 = eje('e', 'Eva Mora', ['01', '03', '04']);
    const g = gruposDeSucursales({ contactos: [p1, beto], cobertura: cob() }, 'b');
    expect(g[1].ocupadaPor).toBeNull();
    expect(g[1].sucursales.map((s) => notaDeCasilla(g[1], s))).toEqual([null, 'la atiende Carla Díaz', null, null]);
    const dos = gruposDeSucursales({ contactos: [p1, p2], cobertura: cob() }, null);
    expect(dos[1].ocupadaPor).toBeNull();
    expect(dos[1].sucursales.map((s) => notaDeCasilla(dos[1], s))).toEqual(['la atiende Eva Mora', 'la atiende Carla Díaz', 'la atiende Eva Mora', 'la atiende Eva Mora']);
    // La plaza de una sola sucursal no tiene renglón propio: lo dice su sucursal.
    expect(gruposDeSucursales({ contactos: [eje('c', 'Carla Díaz', ['00'])], cobertura: cob() }, null)[0].ocupadaPor).toBeNull();
  });
  it('uno nuevo ve ocupadas las de todos', () => {
    const g = gruposDeSucursales(d, null);
    expect(g.flatMap((x) => x.sucursales).filter((s) => s.ocupadaPor).length).toBe(8);
  });
  it('sin la lista, ninguna casilla (no se ofrece lo que no se sabe)', () => {
    expect(gruposDeSucursales({ contactos: [ana], cobertura: cob({ measured: false, sucursales: [] }) }, 'a')).toEqual([]);
  });
  it('una plaza que atiende entera otro ejecutivo: ninguna libre, y marcarla no cambia nada', () => {
    const g = gruposDeSucursales(d, 'b');
    const zamora = g[2];
    expect(zamora.sucursales.every((s) => s.ocupadaPor === 'Ana López')).toBe(true);
    expect(estadoPlaza(zamora, ['07', '08'])).toBe('nada');
    expect(marcarPlaza(zamora, ['07', '08'], true, g)).toEqual(['07', '08']);
  });
  it('a medias, marcada y vacía — contando sólo las libres', () => {
    const libre = gruposDeSucursales({ contactos: [beto], cobertura: cob() }, 'b');
    const laPiedad = libre[1];
    expect(estadoPlaza(laPiedad, ['01'])).toBe('parte');
    expect(estadoPlaza(laPiedad, ['01', '02', '03', '04'])).toBe('toda');
    expect(estadoPlaza(laPiedad, [])).toBe('nada');
    expect(marcarPlaza(laPiedad, ['07', '01'], true, libre)).toEqual(['01', '02', '03', '04', '07']);
    expect(marcarPlaza(laPiedad, ['01', '02', '07'], false, libre)).toEqual(['07']);
  });
  it('NEGATIVA: marcar la plaza no toma las sucursales que atiende otro', () => {
    const parcial = eje('c', 'Carla Díaz', ['02']);
    const g = gruposDeSucursales({ contactos: [beto, parcial], cobertura: cob() }, 'b');
    const laPiedad = g[1];
    expect(marcarPlaza(laPiedad, [], true, g)).toEqual(['01', '03', '04']);
    expect(estadoPlaza(laPiedad, ['01', '03', '04'])).toBe('toda');
  });
});
