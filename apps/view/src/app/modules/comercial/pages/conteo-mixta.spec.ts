/**
 * `[ICR.Z1.4]` La captura mixta en la pantalla del contador: «3 cajas + 2 paquetes + 7 piezas» en una
 * anotación, con la cuenta en palabras y el cuerpo que espera el servidor (agente N2).
 */
import { readFileSync } from 'node:fs';
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { admiteDecimales, agregarParte, cuentaDeLaMixta, cuerpoDeLaMixta, siguienteUnidad, textoDePartes } from './conteo-mixta';
import { lineasDeAnotado, type Anotado } from './conteo-niveles';

const unidades = [
  { unit: 'PZA', factor: 1, es_nativa: true }, { unit: 'PAQ', factor: 10 }, { unit: 'CJA', factor: 24 }, { unit: 'DIS', factor: null },
];

describe('[ICR.Z1.4] la captura mixta', () => {
  it('«3 cajas + 2 paquetes + 7 piezas = 99 piezas»', () => {
    const p = agregarParte(agregarParte(agregarParte([], { unidad: 'CJA', cantidad: 3 }), { unidad: 'PAQ', cantidad: 2 }), { unidad: 'PZA', cantidad: 7 });
    expect(textoDePartes(p)).toBe('3 cajas + 2 paquetes + 7 piezas');
    expect(cuentaDeLaMixta(p, unidades)).toMatchObject({ texto: '3 cajas + 2 paquetes + 7 piezas = 99 piezas', total: 99, faltan: [] });
    expect(cuerpoDeLaMixta(p)).toEqual({ partes: [{ unidad: 'CJA', cantidad: 3 }, { unidad: 'PAQ', cantidad: 2 }, { unidad: 'PZA', cantidad: 7 }], quantity: 12, capture_kind: 'add' });
  });
  it('⛔ sin el factor de una parte NO se inventa el total: lo dice', () => {
    const p = [{ unidad: 'CJA', cantidad: 3 }, { unidad: 'DIS', cantidad: 1 }];
    const c = cuentaDeLaMixta(p, unidades);
    expect(c.total).toBeNull();
    expect(c.texto).toBe('3 cajas + 1 exhibidor (falta saber cuánto trae cada exhibidor)');
  });
  it('la misma unidad dos veces se suma (el servidor rechazaría la repetida); 0 o vacío no agrega', () => {
    const p = agregarParte([{ unidad: 'CJA', cantidad: 3 }], { unidad: 'cja', cantidad: 2 });
    expect(p).toEqual([{ unidad: 'CJA', cantidad: 5 }]);
    expect(agregarParte(p, { unidad: 'PZA', cantidad: 0 })).toEqual(p);
    expect(agregarParte(p, { unidad: null, cantidad: 4 })).toEqual(p);
  });
  it('la unidad siguiente es la primera que no se usó', () => {
    expect(siguienteUnidad([{ unit: 'PZA' }, { unit: 'PAQ' }, { unit: 'CJA' }], [{ unidad: 'PZA', cantidad: 1 }])).toBe('PAQ');
    expect(siguienteUnidad([{ unit: 'PZA' }], [{ unidad: 'PZA', cantidad: 1 }])).toBeNull();
  });
  it('sólo el kilo lleva decimales (KG y KGS); sin unidad no se restringe', () => {
    expect([admiteDecimales('KG'), admiteDecimales('kgs'), admiteDecimales(null), admiteDecimales('CJA'), admiteDecimales('PZA')]).toEqual([true, true, true, false, false]);
  });
  it('la tarjeta «Anotado» la dice igual que se capturó', () => {
    const a: Anotado = { scan_uuid: 's', nombre: 'Ferrero', cantidad: 10, unidad: null, piezas: 79, unidadBase: 'PZA', sinEquivalencia: false, anaquel: 'TC06', nivel: 'nivel 2', llevas: null, sumo: false, sinSenal: false, partesTexto: '3 cajas + 7 piezas' };
    expect(lineasDeAnotado(a).cuanto).toBe('3 cajas + 7 piezas (= 79 piezas) en TC06 · nivel 2');
  });
});

describe('[ICR.Z1.4] conectada en la pantalla (fuente)', () => {
  const RET = String.fromCharCode(13);
  const C = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8').split(RET).join('');
  const submit = tramoDe(C, '  async submit() {', '  private focusCode()');
  const afirmar = (src: string, sub: string) => {
    expect(src).toContain('(click)="agregarOtraUnidad()"');
    expect(src).toContain('[admiteDecimales]="admiteDecimalesAhora()"');
    expect(sub).toContain('...(cuerpoMixta ? { partes: cuerpoMixta.partes } : {}),');
    expect(sub, 'la mixta pregunta el doble toque').toContain("if (tipo === 'add' && !sumarSinPreguntar && !cuerpoMixta) {");
  };
  it('la pantalla real', () => afirmar(C, submit));
  it('NEGATIVA — sin las partes en la captura, truena', () => {
    expect(() => afirmar(C, submit.replace('...(cuerpoMixta ? { partes: cuerpoMixta.partes } : {}),', ''))).toThrow();
  });
});
