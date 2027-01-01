import { armarPlanDeFichaUnica, type NivelDeFicha, type PlanDeFichaUnica, type ReglaDeRedondeo, type UnidadDeFicha } from './ficha-unica.armador';
import type { EstadoDePrecioEnServidor } from './precio-producto.armador';

// `[CPK.1.9.7]` (D41) Varios niveles debajo del mínimo: la Suite los sube todos. Datos inventados y esperados hechos a mano: pieza con
// costo 40.00 (1.25 % = $0.50) y caja de 10 a $440.00. Por caja sale a $44.00: con 0.5 %, la pieza no baja de $44.22.
const REGLA: ReglaDeRedondeo = { modo: '50_arriba', topePct: '2.000' };
type Nivel = [desde: string, hasta: string, markup: string, precio: string];
const estado = (normal: [string, string], niveles: Nivel[], servidor = '01', caja: [string, string] = ['10.0000', '440.00']): EstadoDePrecioEnServidor => ({
  servidor,
  ficha: { clave: 'X1', descripcion: 'PRUEBA', proveedor: 'P1', iva: '0', ieps: '0', unidades: ['PZA', 'CJA', null], factores: ['1', '10', '0'], costos: ['40.00', '400.00', '0'], markups: [normal[0], caja[0], '0'], precios: [normal[1], caja[1], '0'] },
  lista: [{ proveedor: 'P1', costo: '400.00', descuentos: ['0', '0', null], totales: ['40.00', '400.00', '0'] }],
  tramos: niveles.map(([desde, hasta, markup, precio], i) => ({ unidad: 'PZA', nivel: String(i), desde, hasta, markup, precio })),
});
const A48: [string, string] = ['20.0000', '48.00'];
const DOS: Nivel[] = [['3', '5', '10.0000', '44.00'], ['6', '999999', '8.7500', '43.50']];
const TRES: Nivel[] = [['3', '5', '10.0000', '44.00'], ['6', '9', '8.7500', '43.50'], ['10', '999999', '7.5000', '43.00']];
const nivel = (desde: string, hasta: string | null, precio: string | null = null): NivelDeFicha => ({ desde, hasta, markup: null, precio, desdeHoy: null });
const pieza = (x: Partial<UnidadDeFicha> = { redondear: true }): UnidadDeFicha => ({ unidad: 'PZA', markup: null, precio: null, redondear: false, niveles: null, ...x });
const armar = (e: EstadoDePrecioEnServidor | EstadoDePrecioEnServidor[], x = pieza(), regla: ReglaDeRedondeo = REGLA, minimo: string | null = '0.500') =>
  armarPlanDeFichaUnica(Array.isArray(e) ? e : [e], [x], regla, 'prueba', minimo);
const niveles = (r: PlanDeFichaUnica) => r.unidades[0].niveles.map((v) => `${v.precio} ${v.markup}`);
const motivos = (r: PlanDeFichaUnica) => [...new Set(r.planes.flatMap((p) => p.motivos))];

describe('varios niveles debajo del mínimo [CPK.1.9.7]', () => {
  it('suben todos, el de más cantidad al mínimo y el otro un escalón arriba, y cada uno dice de dónde venía', () => {
    const r = armar(estado(A48, DOS));
    expect(niveles(r)).toEqual(['45.00 12.5000', '44.50 11.2500']);
    expect(r.unidades[0].niveles.map((v) => [v.origen, v.corregido, v.sinRedondear])).toEqual([
      ['sugerido', { antes: '44.00', minimo: '44.22' }, null], ['sugerido', { antes: '43.50', minimo: '44.22' }, null]]);
    expect([motivos(r), r.entreUnidades]).toEqual([[], undefined]);
    expect(r.planes[0].casillas.filter((c) => c.campo === 'c7').map((c) => [c.renglon, c.nuevo])).toEqual([['PZA|0', '45.00'], ['PZA|1', '44.50']]);
  });

  it('tres niveles, cada uno más barato que el anterior', () => {
    expect(niveles(armar(estado(A48, TRES)))).toEqual(['45.50 13.7500', '45.00 12.5000', '44.50 11.2500']);
  });

  it('sólo suben los que están abajo: el que ya cumple se queda y es el techo', () => {
    const r = armar(estado(A48, [['3', '5', '13.7500', '45.50'], ['6', '9', '10.0000', '44.00'], ['10', '999999', '8.7500', '43.50']]));
    expect(niveles(r)).toEqual(['45.50 13.7500', '45.00 12.5000', '44.50 11.2500']);
    expect(r.unidades[0].niveles.map((v) => !!v.corregido)).toEqual([false, true, true]);
    // 44.10 redondeado ya cumple, en 44.50: los otros dos caben debajo sólo exactos.
    expect(niveles(armar(estado(A48, [['3', '5', '10.2500', '44.10'], ['6', '9', '10.0000', '44.00'], ['10', '999999', '8.7500', '43.50']])))).toEqual(['44.50 11.2500', '44.23 10.5750', '44.22 10.5500']);
  });

  it('si redondeados no caben, queda exacto primero el de más cantidad; después, el que sigue', () => {
    const r = armar(estado(['12.5000', '45.00'], DOS)); // 44.50 y 45.00 alcanzaría al normal
    expect(niveles(r)).toEqual(['44.50 11.2500', '44.22 10.5500']);
    expect(r.unidades[0].niveles.map((v) => v.sinRedondear)).toEqual([null, 'empate']);
    expect(niveles(armar(estado(['11.2500', '44.50'], DOS)))).toEqual(['44.23 10.5750', '44.22 10.5500']);
  });

  it('un exacto que ya termina en .50 no dice que le faltó redondear', () => {
    const r = armar(estado(['12.5000', '45.00'], DOS, '01', ['10.6950', '442.78'])); // 44.278 + 0.5 % = 44.50
    expect(r.unidades[0].niveles.map((v) => [v.precio, v.sinRedondear])).toEqual([['44.51', 'empate'], ['44.50', null]]);
  });

  it('sin redondeo, o si redondear sube más que el tope, van exactos y uno arriba del otro', () => {
    expect(niveles(armar(estado(A48, DOS), pieza({ markup: '20' }), null))).toEqual(['44.23 10.5750', '44.22 10.5500']);
    const r = armar(estado(A48, DOS), pieza(), { modo: '50_arriba', topePct: '0.100' });
    expect(niveles(r)).toEqual(['44.23 10.5750', '44.22 10.5500']);
    expect(r.unidades[0].niveles.map((v) => v.sinRedondear)).toEqual(['tope', 'tope']);
  });

  it('si ni exactos caben, frena en cada uno, no cambia ninguno y dice cómo salir; cada salida funciona', () => {
    const e = estado(['10.5750', '44.23'], DOS), r = armar(e, pieza({ markup: '10.575' }), null);
    expect(niveles(r)).toEqual(['44.00 10.0000', '43.50 8.7500']);
    expect(r.entreUnidades?.map((f) => [f.desde, f.precio, f.sugerido])).toEqual([['3', '44.00', null], ['6', '43.50', null]]);
    expect(motivos(r)[0]).toBe('pieza, 3 a 5: el precio de $44.00 debe ser de al menos $44.22, porque por caja sale a $44.00 por pieza. No caben los 2 niveles que están abajo debajo del precio normal, de $44.23: quita ese nivel, sube el precio normal o baja el precio de caja');
    expect(r.planes[0].casillas).toEqual([]);
    expect(niveles(armar(e, pieza({ markup: '10.575', niveles: [nivel('3', null)] }), null))).toEqual(['44.22 10.5500']);
    expect(motivos(armar(e, pieza({ precio: '44.24' }), null))).toEqual([]);
  });

  it('lo tecleado a mano no se cambia: frena con su precio, y al ponerlo ya no frena ni empata', () => {
    const con = (precio: string) => armar(estado(A48, DOS), pieza({ redondear: true, niveles: [nivel('3', '5'), nivel('6', null, precio)] }));
    const r = con('43.50');
    expect(r.entreUnidades?.map((f) => [f.desde, f.sugerido])).toEqual([['6', '44.50']]);
    expect(niveles(r)).toEqual(['45.00 12.5000', '43.50 8.7500']);
    expect(r.unidades[0].niveles[1].sugerido).toBe('44.50'); // lo que dice que sugería también respeta el mínimo…
    const justo = con('44.23').unidades[0].niveles; // …y queda debajo del que se acaba de acomodar
    expect([justo[0].precio, justo[1].sugerido]).toEqual(['44.50', '44.22']);
    expect([motivos(con('44.50')), niveles(con('44.50'))]).toEqual([[], ['45.00 12.5000', '44.50 11.2500']]);
    // Tecleado más caro que el normal no hay dónde ponerlo arriba: basta con el mínimo, como con un solo nivel.
    expect(niveles(con('48.50'))[0]).toBe('44.50 11.2500');
  });

  it('dos tecleados abajo: cada uno frena con un precio distinto, y los dos juntos ya pasan', () => {
    const con = (a: string, b: string) => armar(estado(A48, DOS), pieza({ redondear: true, niveles: [nivel('3', '5', a), nivel('6', null, b)] }));
    expect(con('44.00', '43.50').entreUnidades?.map((f) => f.sugerido)).toEqual(['45.00', '44.50']);
    expect(motivos(con('45.00', '44.50'))).toEqual([]);
  });

  it('con sucursales distintas manda el mínimo más alto', () => {
    const red = [estado(A48, DOS), estado(A48, DOS, '03', ['11.0000', '444.00'])]; // 44.40 por pieza: 44.63 → 45.00
    expect(niveles(armar(red))).toEqual(['45.50 13.7500', '45.00 12.5000']);
  });

  it('apagado no cambia nada', () => {
    const r = armar(estado(A48, DOS), pieza(), REGLA, null);
    expect(niveles(r)).toEqual(['44.00 10.0000', '43.50 8.7500']);
    expect([motivos(r), r.unidades[0].niveles.some((v) => v.corregido)]).toEqual([[], false]);
  });
});
