import type { RemisionLine } from '@megadulces/platform-core';
import { aprendibles, casiIgual, conciliarRenglones, lineSimilarity, normCodigo, tokenize, type EntradaConciliar, type RenglonKepler } from './conciliar-renglones';

/**
 * `[RE.53]` El caso que lo trajo (entrada 0001088 de 8 Esquinas, AGA), con importes SINTÉTICOS
 * (el repo es público) pero el mismo patrón: la remisión trae precios CON IVA, y los nombres
 * empujan a cruzar RED COLA 400 con 600.
 */
const rem = (descripcion: string, cantidad: number, importe: number | null, unidad = 'CJ'): RemisionLine =>
  ({ descripcion, cantidad, unidad, importe, precio_unitario: null, sku_proveedor: null, codigo_barras: null });
const kep = (linea: string, sku: string, nombre: string, cantidad: number, importe: number): RenglonKepler =>
  ({ linea, sku, nombre, unidad: 'PZA', cantidad, costo_unitario: importe / cantidad, importe });

const kepler = [
  kep('1', 'S600', 'RED COLA 600 ML', 192, 2000),
  kep('2', 'S400', 'RED COLA 400ML AGA', 192, 1000),
  kep('3', 'M600', 'SIDRAL AGA MANZANA 600ML', 48, 500),
  kep('4', 'Q2L', 'SQUIRT TORONJA 2LT AGA', 45, 900),
  kep('5', 'Z600', 'ZUBBA UVA 600ML AGA', 72, 800),
];
const bf = new Map([['S600', 24], ['S400', 24], ['M600', 24], ['Q2L', 9], ['Z600', 24]]);
const conIva = (x: number) => Math.round(x * 1.16 * 100) / 100;

const entrada = (remision: RemisionLine[], extra: Partial<EntradaConciliar> = {}): EntradaConciliar =>
  ({ remision, kepler, aliases: new Map(), barcodes: new Map(), boxFactor: bf, ...extra });

const remisionAga = [
  rem('RED COLA 24/400', 8, conIva(1000)),
  rem('RED COLA 24/600', 8, conIva(2000)),
  rem('AGA DE MANZANA 24/600', 2, conIva(500)),
  rem('SQUIRT 9/2.0', 5, conIva(900)),
  rem('ZUBBA 24/600', 3, conIva(800)),
  rem('CAB PINA 24/400', 4, conIva(700)),
];

describe('[RE.53] conciliación por renglón', () => {
  it('CONTROL del caso: por NOMBRE solo, «RED COLA 24/400» se parece más a «600 ML» que a «400ML»', () => {
    // Es lo que hacía cruzar al motor de RE.11: si este control deja de cumplirse, el caso de abajo
    // ya no prueba que la cantidad y el importe sean los que deciden.
    const t = tokenize('RED COLA 24/400');
    expect(lineSimilarity(t, tokenize('RED COLA 600 ML'))).toBeGreaterThan(lineSimilarity(t, tokenize('RED COLA 400ML AGA')));
  });

  it('empareja por cantidad e importe, no por el orden de la remisión: RED COLA 400↔400 y 600↔600', () => {
    const c = conciliarRenglones(entrada(remisionAga));
    const par = (d: string) => c.lines.find((l) => l.remision.descripcion === d)?.resolved_sku;
    expect(par('RED COLA 24/400')).toBe('S400');
    expect(par('RED COLA 24/600')).toBe('S600');
  });

  it('detecta que la remisión viene CON IVA y entonces el precio cuadra (antes: «Difiere precio» en todos)', () => {
    const c = conciliarRenglones(entrada(remisionAga));
    expect(c.base_precio).toBe('con_iva');
    const emparejados = c.lines.filter((l) => l.kepler);
    expect(emparejados.length).toBe(5);
    expect(emparejados.every((l) => l.status === 'cuadra')).toBe(true);
    expect(c.lines.find((l) => l.remision.descripcion === 'CAB PINA 24/400')?.status).toBe('sin_match');
  });

  it('NEGATIVA: un documento SIN IVA no se lee como con IVA, y un importe 16 % arriba sí difiere', () => {
    const sinIva = remisionAga.slice(0, 4).map((r) => ({ ...r, importe: Math.round((r.importe as number) / 1.16 * 100) / 100 }));
    sinIva[3] = { ...sinIva[3], importe: conIva(900) }; // un renglón 16 % arriba en un documento sin IVA
    const c = conciliarRenglones(entrada(sinIva));
    expect(c.base_precio).toBe('sin_iva');
    expect(c.lines.find((l) => l.remision.descripcion === 'SQUIRT 9/2.0')?.status).toBe('difiere_precio');
  });

  it('sin pares que cuadren en cantidad, la base no se adivina: «sin_medir»', () => {
    const c = conciliarRenglones(entrada([rem('RED COLA 24/400', 99, 50)]));
    expect(c.base_precio).toBe('sin_medir');
  });

  it('un alias aprendido manda sobre el nombre', () => {
    const aliases = new Map([['red cola 24 400', { sku: 'S400', nombre_interno: 'RED COLA 400ML AGA', box_factor: 24 }]]);
    const c = conciliarRenglones(entrada([rem('RED COLA 24/400', 8, conIva(1000))], { aliases }));
    expect(c.lines[0]).toMatchObject({ resolved_sku: 'S400', method: 'alias', alias_hit: true, status: 'cuadra' });
  });
});

describe('[RE.53] qué se aprende solo al dar por buena la factura', () => {
  it('aprende los pares con cantidad E importe cuadrando y nombre ≥ 50 %; no el de nombre flojo', () => {
    const a = aprendibles(conciliarRenglones(entrada(remisionAga)));
    const skus = a.map((x) => x.sku).sort();
    // ZUBBA 24/600 → «ZUBBA UVA 600ML AGA» cuadra en todo pero su nombre se parece < 50 %: no.
    expect(skus).toEqual(['M600', 'Q2L', 'S400', 'S600']);
    expect(a.find((x) => x.sku === 'S400')).toMatchObject({ descripcion: 'RED COLA 24/400', unidad_proveedor: 'CJ', box_factor: 24, refuerza: false });
  });

  it('NEGATIVA: un par que difiere en importe (el cruce del motor viejo) NO se aprende', () => {
    // Se fuerza el cruce con alias equivocados: el importe lo delata (1.58 / 0.63) y no se refuerza.
    const aliases = new Map([
      ['red cola 24 400', { sku: 'S600', nombre_interno: null, box_factor: 24 }],
      ['red cola 24 600', { sku: 'S400', nombre_interno: null, box_factor: 24 }],
    ]);
    const c = conciliarRenglones(entrada(remisionAga.slice(0, 2), { aliases }));
    expect(c.lines.map((l) => l.status)).toEqual(['difiere_precio', 'difiere_precio']);
    expect(aprendibles(c)).toEqual([]);
  });

  it('NEGATIVA: si dos renglones de la remisión resuelven al MISMO SKU, ninguno se aprende', () => {
    const aliases = new Map([
      ['red cola 24 400', { sku: 'S400', nombre_interno: null, box_factor: 24 }],
      ['otra cola', { sku: 'S400', nombre_interno: null, box_factor: 24 }],
    ]);
    const c = conciliarRenglones(entrada([rem('RED COLA 24/400', 8, conIva(1000)), rem('OTRA COLA', 8, conIva(1000))], { aliases }));
    expect(aprendibles(c).some((x) => x.sku === 'S400')).toBe(false);
  });
});

/**
 * `[PQ.148]` El código del proveedor (`NoIdentificacion` del CFDI) va antes que la descripción. Códigos
 * SINTÉTICOS (el repo es público); las reglas salen de lo medido en prod (anexo P §3): los códigos de
 * 1–2 caracteres son número de renglón y 27 de 2,274 facturas repiten un código en dos renglones.
 */
describe('[PQ.148] el código del proveedor manda sobre la descripción', () => {
  const conCodigo = (l: RemisionLine, codigo: string | null): RemisionLine => ({ ...l, sku_proveedor: codigo });
  const s400 = { sku: 'S400', nombre_interno: 'RED COLA 400ML AGA', box_factor: 24 };

  it('normCodigo: mayúsculas y espacios colapsados, los ceros se quedan; 1–2 caracteres no son código', () => {
    expect(normCodigo('  ag-0012 ')).toBe('AG-0012');
    expect(normCodigo('0012')).toBe('0012');
    expect(normCodigo('RC  400   24')).toBe('RC 400 24');
    for (const x of ['1', '27', ' 3 ', '', null, undefined]) expect(normCodigo(x)).toBeNull();
  });

  it('una descripción que ya no se parece a nada se resuelve por su código', () => {
    const r = conCodigo(rem('PRESENTACION NUEVA 7781', 7, conIva(900)), 'AGA-400');
    // CONTROL: sin la equivalencia por código, el renglón no tiene a quién ir (nombre y números no alcanzan).
    expect(conciliarRenglones(entrada([r])).lines[0]).toMatchObject({ resolved_sku: null, status: 'sin_match' });
    const c = conciliarRenglones(entrada([r], { aliasesPorCodigo: new Map([['AGA-400', s400]]) }));
    expect(c.lines[0]).toMatchObject({ resolved_sku: 'S400', method: 'alias', alias_hit: true });
    expect(c.lines[0].kepler?.sku).toBe('S400');
  });

  it('el código gana aunque la descripción tenga su propia equivalencia a otro producto', () => {
    const r = conCodigo(rem('RED COLA 24/400', 8, conIva(1000)), 'AGA-400');
    const aliases = new Map([['red cola 24 400', { sku: 'S600', nombre_interno: null, box_factor: 24 }]]);
    const c = conciliarRenglones(entrada([r], { aliases, aliasesPorCodigo: new Map([['AGA-400', s400]]) }));
    expect(c.lines[0]).toMatchObject({ resolved_sku: 'S400', status: 'cuadra' });
  });

  it('NEGATIVA: un código cuyo producto NO viene en la entrada no fija nada; manda la descripción', () => {
    const r = conCodigo(rem('RED COLA 24/400', 8, conIva(1000)), 'AGA-400');
    const aliases = new Map([['red cola 24 400', s400]]);
    const c = conciliarRenglones(entrada([r], { aliases, aliasesPorCodigo: new Map([['AGA-400', { sku: 'NO-VINO', nombre_interno: null, box_factor: null }]]) }));
    // Si el código fijara su SKU ausente, el renglón saldría «sin_match» con resolved_sku NO-VINO.
    expect(c.lines[0]).toMatchObject({ resolved_sku: 'S400', status: 'cuadra' });
  });

  it('se aprende con su código cuando el código es único en la factura', () => {
    const cods = ['AGA-400', 'AGA-600', 'AGA-M600', 'AGA-Q2L', 'AGA-Z600', 'AGA-PINA'];
    const a = aprendibles(conciliarRenglones(entrada(remisionAga.map((r, i) => conCodigo(r, cods[i])))));
    expect(a.find((x) => x.sku === 'S400')?.codigo_proveedor).toBe('AGA-400');
    expect(a.find((x) => x.sku === 'Q2L')?.codigo_proveedor).toBe('AGA-Q2L');
  });

  it('NEGATIVA: un código repetido en dos renglones de la factura, o de 1–2 caracteres, no se aprende como llave', () => {
    const cods = ['AGA-COLA', 'AGA-COLA', 'AGA-M600', '4', 'AGA-Z600', 'AGA-PINA'];
    const a = aprendibles(conciliarRenglones(entrada(remisionAga.map((r, i) => conCodigo(r, cods[i])))));
    expect(a.find((x) => x.sku === 'S400')).toMatchObject({ codigo_proveedor: null });
    expect(a.find((x) => x.sku === 'S600')).toMatchObject({ codigo_proveedor: null });
    expect(a.find((x) => x.sku === 'Q2L')).toMatchObject({ codigo_proveedor: null });
    // CONTROL dentro de la misma factura: el que sí es único conserva su código.
    expect(a.find((x) => x.sku === 'M600')?.codigo_proveedor).toBe('AGA-M600');
  });

  // Lo que enseña la HISTORIA (`commercial.v_supplier_item_code_history`): propone, no confirma.
  const hist = (codigo: string, sku: string) => new Map([[codigo, { sku, nombre_interno: `HIST ${sku}`, box_factor: null }]]);

  it('la historia resuelve por su código lo que la descripción ya no alcanza, y lo dice («historia», no «alias»)', () => {
    const r = conCodigo(rem('PRESENTACION NUEVA 7781', 7, conIva(900)), 'AGA-400');
    // CONTROL: sin la historia, el renglón no tiene a quién ir.
    expect(conciliarRenglones(entrada([r])).lines[0]).toMatchObject({ resolved_sku: null, status: 'sin_match' });
    const c = conciliarRenglones(entrada([r], { historiaPorCodigo: hist('AGA-400', 'S400') }));
    expect(c.lines[0]).toMatchObject({ resolved_sku: 'S400', method: 'historia', alias_hit: false });
    expect(c.lines[0].kepler?.sku).toBe('S400');
  });

  it('lo que una persona confirmó gana sobre la historia (por código y por descripción)', () => {
    const r = conCodigo(rem('RED COLA 24/400', 8, conIva(1000)), 'AGA-400');
    const porCodigo = conciliarRenglones(entrada([r], {
      aliasesPorCodigo: new Map([['AGA-400', s400]]), historiaPorCodigo: hist('AGA-400', 'S600'),
    }));
    expect(porCodigo.lines[0]).toMatchObject({ resolved_sku: 'S400', method: 'alias' });
    const porDescripcion = conciliarRenglones(entrada([r], {
      aliases: new Map([['red cola 24 400', s400]]), historiaPorCodigo: hist('AGA-400', 'S600'),
    }));
    expect(porDescripcion.lines[0]).toMatchObject({ resolved_sku: 'S400', method: 'alias' });
  });

  it('NEGATIVA: la historia no fija un producto que no vino en la entrada; sigue la descripción', () => {
    const r = conCodigo(rem('RED COLA 24/400', 8, conIva(1000)), 'AGA-400');
    const c = conciliarRenglones(entrada([r], { historiaPorCodigo: hist('AGA-400', 'NO-VINO') }));
    expect(c.lines[0]).toMatchObject({ resolved_sku: 'S400', method: 'descripcion', status: 'cuadra' });
  });

  it('NEGATIVA: un código de 1–2 caracteres no consulta la historia', () => {
    const r = conCodigo(rem('PRESENTACION NUEVA 7781', 7, conIva(900)), '7');
    const c = conciliarRenglones(entrada([r], { historiaPorCodigo: hist('7', 'S400') }));
    expect(c.lines[0]).toMatchObject({ resolved_sku: null, status: 'sin_match' });
  });

  it('lo que propuso la historia y cuadró se aprende al dar por buena la factura (no «refuerza»: es nuevo)', () => {
    const r = conCodigo(rem('PRESENTACION NUEVA 7781', 8, conIva(1000)), 'AGA-400');
    const c = conciliarRenglones(entrada([r], { historiaPorCodigo: hist('AGA-400', 'S400') }));
    expect(c.lines[0].status).toBe('cuadra');
    expect(aprendibles(c)).toEqual([expect.objectContaining({ sku: 'S400', codigo_proveedor: 'AGA-400', refuerza: false })]);
  });
});

/**
 * `[RE.56]` La entrada 0000276 de Canindo, con las cantidades de la pantalla e importes SINTÉTICOS
 * (precio parejo de $28 por pieza; el repo es público). La remisión y Kepler suman 340: la mercancía
 * está completa, y lo que no cuadraba era el EMPAREJAMIENTO.
 */
describe('[RE.56] N:1, faltas de ortografía y pares por números', () => {
  const P = 28;
  const kepFr = [
    kep('1', '07619', 'BOT DORADOS (500GR) / FABRICANTE', 150, 150 * P),
    kep('2', '07611', 'FRITURA DE PAPA (500GR) / FABRICANTE', 40, 40 * P),
    kep('3', '07622', 'CUADRO ENCHILADO / FABRICANTE', 20, 20 * P),
    kep('4', '07614', 'HOJUELA PAPA ADOBADA (500GR) / FABRICANTE', 20, 20 * P),
    kep('5', '07615', 'FRITURA DE HARINA (500GR) / FABRICANTE', 100, 100 * P),
    kep('6', '07624', 'FRITURA ADOBADA (500G) / FABRICANTE', 10, 10 * P),
  ];
  const r = (d: string, q: number, imp: number | null = q * P) => rem(d, q, imp, 'KGM');
  const remFr = [
    r('Dorados Botsmas', 150), r('Minirrueda', 40), r('Sabor papa 0.5 KG', 40), r('Enfruta de harina francesa', 30),
    r('Anillo', 30), r('Cacahuate enchilado 0.5 KG', 20), r('Ojuela', 20), r('Francesa sabor papa adobada', 10),
  ];
  const conc = (remision: RemisionLine[], k = kepFr) =>
    conciliarRenglones({ remision, kepler: k, aliases: new Map(), barcodes: new Map(), boxFactor: new Map() });
  const par = (c: ReturnType<typeof conc>, d: string) => c.lines.find((l) => l.remision.descripcion === d)!;

  it('CONTROL: «Francesa sabor papa adobada» no llega por nombre a «FRITURA ADOBADA» (0.22 < mínimo)', () => {
    expect(lineSimilarity(tokenize('Francesa sabor papa adobada'), tokenize('FRITURA ADOBADA (500G) / FABRICANTE'))).toBeLessThan(0.34);
  });

  it('una letra de diferencia es la misma palabra; números y palabras cortas no', () => {
    expect(casiIgual('ojuela', 'hojuela')).toBe(true);
    expect(casiIgual('400ml', '600ml')).toBe(false);
    expect(casiIgual('papa', 'pepa')).toBe(false);
    expect(casiIgual('fritura', 'enfruta')).toBe(false);
  });

  it('el caso completo: 5 pares cuadran, 3 renglones forman «FRITURA DE HARINA», nada sin pareja', () => {
    const c = conc(remFr);
    expect(par(c, 'Ojuela').resolved_sku).toBe('07614');
    expect(par(c, 'Francesa sabor papa adobada')).toMatchObject({ resolved_sku: '07624', method: 'numeros', status: 'cuadra' });
    for (const d of ['Minirrueda', 'Enfruta de harina francesa', 'Anillo']) {
      expect(par(c, d)).toMatchObject({ resolved_sku: '07615', status: 'agrupado', grupo: { linea: '5', renglones: 3 } });
    }
    expect(c.lines.filter((l) => l.status === 'cuadra')).toHaveLength(5);
    expect(c.lines.filter((l) => l.status === 'sin_match')).toHaveLength(0);
    expect(c.kepler_orphans).toHaveLength(0);
  });

  it('NEGATIVA: si dos combinaciones suman lo mismo, no se elige ninguna', () => {
    const c = conc([r('A', 50), r('B', 50), r('C', 50)], [kep('1', 'X', 'OTRO PRODUCTO', 100, 100 * P)]);
    expect(c.lines.every((l) => l.status === 'sin_match')).toBe(true);
    expect(c.kepler_orphans).toHaveLength(1);
  });

  it('NEGATIVA: la cantidad suma pero el importe no → no hay grupo', () => {
    const c = conc([r('A', 60, 60 * P), r('B', 40, 40 * P * 2)], [kep('1', 'X', 'OTRO PRODUCTO', 100, 100 * P)]);
    expect(c.lines.every((l) => l.status === 'sin_match')).toBe(true);
  });

  it('NEGATIVA: por números con importe desconocido sólo si la cantidad es única en la entrada', () => {
    const k = [kep('1', 'X', 'UNO', 10, 10 * P), kep('2', 'Y', 'DOS', 10, 10 * P)];
    const c = conc([r('ZZZ', 10, null)], k);
    expect(c.lines[0].status).toBe('sin_match');
  });

  it('lo agrupado no se aprende solo (todavía): la cantidad del renglón no se puede probar sola', () => {
    expect(aprendibles(conc(remFr)).some((a) => a.sku === '07615')).toBe(false);
  });
});

describe('[RE.60] lo que no es producto no se concilia, pero se dice', () => {
  // El caso: una remisión a mano con UN producto y la plaza escrita abajo («Abastos LP»). El OCR la
  // leyó como renglón con cantidad 0 y sin importe, y la pantalla pintaba «1 sin match».
  const k1 = [kep('1', 'P1', 'PINATA PERSONAJE MEDIANO', 10, 827.6)];
  const notaAMano: RemisionLine = { descripcion: 'Abastes Lp', cantidad: 0, unidad: null, importe: null, precio_unitario: null, sku_proveedor: null, codigo_barras: null };

  it('la nota sin cantidad ni importe sale de la conciliación y queda en no_producto', () => {
    const c = conciliarRenglones(entrada([rem('Pinata Med', 10, 960, 'PZA'), notaAMano], { kepler: k1, boxFactor: new Map() }));
    expect(c.lines.map((l) => l.status)).toEqual(['cuadra']);
    expect(c.no_producto.map((l) => l.descripcion)).toEqual(['Abastes Lp']);
  });

  it('NEGATIVA: un renglón con importe y sin cantidad legible SÍ se concilia (puede ser producto)', () => {
    const sinCantidad: RemisionLine = { ...notaAMano, descripcion: 'Pinata Grande', importe: 500 };
    const c = conciliarRenglones(entrada([rem('Pinata Med', 10, 960, 'PZA'), sinCantidad], { kepler: k1, boxFactor: new Map() }));
    expect(c.lines).toHaveLength(2);
    expect(c.no_producto).toHaveLength(0);
  });

  it('NEGATIVA: un renglón con cantidad y sin importe SÍ se concilia', () => {
    const c = conciliarRenglones(entrada([rem('Pinata Med', 10, null, 'PZA')], { kepler: k1, boxFactor: new Map() }));
    expect(c.lines).toHaveLength(1);
    expect(c.no_producto).toHaveLength(0);
  });
});

/**
 * `[RE.72]` La cantidad de Kepler está en su unidad BASE (`kdm2.c9`) y el rótulo del proveedor no es
 * confiable. Medido en prod (2026-11-14): 1,277 renglones salían «Difiere cantidad» con el importe
 * cuadrando. Importes sintéticos; el patrón es el de los casos reales.
 */
describe('[RE.72] la cantidad se lee en la unidad base de Kepler', () => {
  const k1 = (cantidad: number, importe: number, unidad = 'PAQ'): RenglonKepler =>
    ({ linea: '1', sku: 'CZ75', nombre: 'CERIZE 75 GRS', unidad, cantidad, costo_unitario: importe / cantidad, importe });
  const una = (r: RemisionLine, k: RenglonKepler, factores: Map<string, number>) =>
    conciliarRenglones({ remision: [r], kepler: [k], aliases: new Map(), barcodes: new Map(), boxFactor: factores }).lines[0];

  it('el proveedor rotula «H87» (pieza) lo que son cajas: 15 × factor 30 = 450 PAQ cuadra', () => {
    const l = una(rem('CERIZE 75 GRS', 15, 1000, 'H87'), k1(450, 1000), new Map([['CZ75', 30]]));
    expect(l.qty_match).toBe(true);
    expect(l.qty_remision_pz).toBe(450);
    expect(l.status).toBe('cuadra');
  });

  it('NEGATIVA: con el factor equivocado sigue siendo diferencia', () => {
    expect(una(rem('CERIZE 75 GRS', 15, 1000, 'H87'), k1(450, 1000), new Map([['CZ75', 24]])).status).toBe('difiere_cantidad');
  });

  it('kilos contra piezas no se comparan: ni cuadra ni difiere en cantidad', () => {
    const l = una(rem('CERIZE 75 GRS', 109.8, 1000, 'KGM'), k1(224, 1000, 'PZA'), new Map([['CZ75', 32]]));
    expect(l.qty_match).toBeNull();
    expect(l.status).toBe('revisar');
  });

  it('una caja SIN factor medido no se supone de 1 pieza: no se afirma diferencia', () => {
    const l = una(rem('CERIZE 75 GRS', 15, 1000, 'CJA'), k1(450, 1000), new Map());
    expect(l.box_factor).toBeNull();
    expect(l.qty_match).toBeNull();
    expect(l.status).not.toBe('difiere_cantidad');
  });

  it('al EMPAREJAR, «1 caja» no se va con el renglón de Kepler que trae 1 (se lee con su factor)', () => {
    const kep2: RenglonKepler[] = [
      { linea: '1', sku: 'NAP', nombre: 'CARAMELO NAPOLEON', unidad: 'PAQ', cantidad: 1, costo_unitario: 700, importe: 700 },
      { linea: '2', sku: 'NAP2', nombre: 'CARAMELO NAPOLEON', unidad: 'PAQ', cantidad: 12, costo_unitario: 700 / 12, importe: 700 },
    ];
    const c = conciliarRenglones({ remision: [rem('CARAMELO NAPOLEON', 1, 700, 'CJA')], kepler: kep2, aliases: new Map(), barcodes: new Map(), boxFactor: new Map([['NAP', 12], ['NAP2', 12]]) });
    expect(c.lines[0].kepler?.linea).toBe('2');
  });
});

describe('[RE.100] presentación capturada en la recepción', () => {
  const k: RenglonKepler = {
    linea: '1', sku: 'PRUEBA-CJA', nombre: 'PALETA TAMARINDO', unidad: 'PZA',
    cantidad: 120, costo_unitario: 250, importe: 30000,
    presentacion: { cantidad: 20, unidad: 'CJA', factor: 6 },
  };
  const comparar = (cantidad: number, importe: number, factor: number | null, unidad = 'PZA') =>
    conciliarRenglones({
      remision: [rem('PALETA TAMARINDO', cantidad, importe, unidad)],
      kepler: [{ ...k, presentacion: { cantidad: 20, unidad: 'CJA', factor } }],
      aliases: new Map(), barcodes: new Map(), boxFactor: new Map([['PRUEBA-CJA', 72]]),
    }).lines[0];

  it('usa 6 de la recepción sobre 72 del catálogo sin cambiar la unidad declarada', () => {
    expect(comparar(20, 30000, 6)).toMatchObject({
      remision: { cantidad: 20, unidad: 'PZA' }, box_factor: 6, qty_remision_pz: 120,
      qty_kepler: 120, status: 'cuadra', estado_unidad: 'equivalencia',
    });
  });

  it.each([null, 12])('pide confirmar cuando el factor %s no explica el renglón', (factor) => {
    expect(comparar(20, 30000, factor)).toMatchObject({
      qty_match: null, status: 'revisar', estado_unidad: 'por_confirmar',
    });
  });

  it('conserva discrepancias de cantidad e importe', () => {
    expect(comparar(19, 30000, 6).status).toBe('difiere_cantidad');
    expect(comparar(20, 27000, 6).status).toBe('difiere_precio');
    expect(comparar(120, 30000, 6).estado_unidad).toBeUndefined();
    expect(comparar(120, 30000, 6, 'CJA').status).toBe('difiere_cantidad');
  });
});

// `[RE.73]` «Cuadra» exige cantidad E importe: con el importe sin medir es «revisar».
describe('[RE.73] cuadra sólo con cantidad e importe', () => {
  const k: RenglonKepler = { linea: '1', sku: 'X1', nombre: 'GOMITA OSITO', unidad: 'PZA', cantidad: 10, costo_unitario: 10, importe: 100 };
  const una = (importe: number | null) => conciliarRenglones({ remision: [rem('GOMITA OSITO', 10, importe, 'PZA')], kepler: [k], aliases: new Map(), barcodes: new Map(), boxFactor: new Map() }).lines[0];

  it('la cantidad casa y el papel no trae importe: «revisar», no «cuadra»', () => {
    const l = una(null);
    expect(l.qty_match).toBe(true);
    expect(l.price_match).toBeNull();
    expect(l.status).toBe('revisar');
  });

  it('control: cantidad e importe casan → «cuadra»', () => {
    expect(una(100).status).toBe('cuadra');
  });
});

// `[RE.76]` Factura MIXTA (renglones exentos y gravados): la base de IVA no se decide por mayoría simple.
describe('[RE.76] factura con renglones con y sin IVA', () => {
  const NOMBRES = ['GOMITA OSITO', 'PALETA PAYASO', 'CHICLE MENTA', 'MAZAPAN ROSA', 'CHOCOLATE AMARGO', 'BOMBON BLANCO', 'CACAHUATE JAPONES', 'TAMARINDO ENCHILADO'];
  const doc = (factores: number[]) => {
    const kepler: RenglonKepler[] = factores.map((_, i) => ({ linea: String(i + 1), sku: `S${i}`, nombre: NOMBRES[i], unidad: 'PZA', cantidad: 10, costo_unitario: 10, importe: 100 }));
    const remision = factores.map((f, i) => rem(NOMBRES[i], 10, Math.round(100 * f * 100) / 100, 'PZA'));
    return conciliarRenglones({ remision, kepler, aliases: new Map(), barcodes: new Map(), boxFactor: new Map() });
  };

  it('3 exentos y 3 gravados: la base es con IVA y los 6 cuadran (antes los gravados «difiere precio»)', () => {
    const c = doc([1, 1, 1, 1.16, 1.16, 1.16]);
    expect(c.base_precio).toBe('con_iva');
    expect(c.lines.every((l) => l.status === 'cuadra')).toBe(true);
  });

  it('NEGATIVA: 6 sin IVA y 2 a ×1.16 (25 %, como el ruido de pares cruzados) sigue sin IVA y esos 2 difieren', () => {
    const c = doc([1, 1, 1, 1, 1, 1, 1.16, 1.16]);
    expect(c.base_precio).toBe('sin_iva');
    expect(c.lines.filter((l) => l.status === 'difiere_precio')).toHaveLength(2);
  });
});

/**
 * `[RE.84]` La entrada 0010301 de CEDIS (PAF), con importes SINTÉTICOS: el proveedor facturó el mismo
 * producto en DOS renglones —15 cajas con precio + 1 caja de regalo a un centavo— y Kepler lo recibió
 * en UNO (16 cajas × 12 = 192 pz). El 1:1 se quedaba con las 15 cajas («Difiere cantidad») y la de
 * regalo salía «Sin match», con el total cuadrando al centavo.
 */
describe('[RE.84] un par que difiere en cantidad cede ante un grupo exacto', () => {
  const kPalmer = [kep('1', '05071', 'SUPER SPORTS PALMER 100G / 6', 192, 1000.01)];
  const bfPalmer = new Map([['05071', 12]]);
  const e = (remision: RemisionLine[], kepler = kPalmer): EntradaConciliar =>
    ({ remision, kepler, aliases: new Map(), barcodes: new Map(), boxFactor: bfPalmer });
  const pagadas = rem('SUPER SPORTS PALMER 100 g x 6 pz x 12 d', 15, 1000, 'CAJAS');
  const regalo = rem('SUPER SPORTS PALMER 100 g x 6 pz x 12 d', 1, 0.01, 'CAJAS');

  it('las 15 cajas + la de regalo forman el renglón de Kepler: los dos «agrupado», ninguno «sin match»', () => {
    const c = conciliarRenglones(e([pagadas, regalo]));
    expect(c.lines.map((l) => l.status)).toEqual(['agrupado', 'agrupado']);
    expect(c.lines.every((l) => l.grupo?.linea === '1' && l.grupo?.renglones === 2)).toBe(true);
    expect(c.kepler_orphans).toEqual([]);
  });

  it('CONTROL: sin el renglón de regalo, las 15 cajas siguen diciendo «Difiere cantidad» (180 ≠ 192)', () => {
    const c = conciliarRenglones(e([pagadas]));
    expect(c.lines[0].status).toBe('difiere_cantidad');
  });

  it('NEGATIVA: si la suma no da el importe de Kepler, el par se queda como estaba', () => {
    const caro = rem('SUPER SPORTS PALMER 100 g x 6 pz x 12 d', 1, 80, 'CAJAS'); // 16 cajas, pero $1,080 ≠ $1,000.01
    const c = conciliarRenglones(e([pagadas, caro]));
    expect(c.lines[0].status).toBe('difiere_cantidad');
    expect(c.lines[1].status).toBe('sin_match');
  });

  it('NEGATIVA: con dos combinaciones posibles no se elige (dos regalos iguales)', () => {
    const c = conciliarRenglones(e([pagadas, regalo, { ...regalo }]));
    expect(c.lines[0].status).toBe('difiere_cantidad');
    expect(c.lines.some((l) => l.status === 'agrupado')).toBe(false);
  });

  it('NEGATIVA: un par que YA cuadra en cantidad nunca se deshace, aunque también hubiera grupo', () => {
    // 16 cajas = 192 pz cuadra solo; con el pico de 3 pz (¼ de caja) el grupo también «cuadraría» (195,
    // dentro del 2 %). Lo que ya cuadra se queda: el grupo sólo explica un par que DIFIERE.
    const dieciseis = rem('SUPER SPORTS PALMER 100 g x 6 pz x 12 d', 16, 1000, 'CAJAS');
    const pico = rem('SUPER SPORTS PALMER 100 g x 6 pz x 12 d', 0.25, 0.01, 'CAJAS');
    const c = conciliarRenglones(e([dieciseis, pico]));
    expect(c.lines[0].status).toBe('cuadra');
    expect(c.lines[1].status).toBe('sin_match');
  });
});
