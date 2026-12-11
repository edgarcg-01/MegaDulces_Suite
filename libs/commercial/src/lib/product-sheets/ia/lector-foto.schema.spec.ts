/**
 * `[NP.7.L.11d]` Compuerta del esquema de `output_config.format`: lo que la API de structured outputs rechaza con
 * 400 se detecta aquí, sin gastar una llamada. Reglas (documentación pública de structured outputs, leída el
 * 2026-11-04): todo objeto con `additionalProperties: false`; a lo más 16 parámetros con unión y 24 opcionales;
 * sin restricciones numéricas, de longitud ni de arreglos. Se rompe a propósito una vez (regla 12).
 */
import { ALERGENOS, LECTURA_FOTO_VERSION, LEYENDAS_NOM051, NIVELES_FISICOS, SELLOS_NOM051 } from './lectura-foto.contract';
import {
  contarNodosEsquema,
  ESQUEMA_LECTURA_FOTO,
  CAMPOS_CITABLES,
  NUTRIENTES,
  SYSTEM_LECTOR_FOTO,
  TOPE_NODOS_ESQUEMA,
  TOPE_UNIONES_STRUCTURED_OUTPUTS,
  UNIDADES_NUTRICION,
} from './lector-foto.schema';

type Nodo = Record<string, any>;

/**
 * Lo que la API no admite. `minItems` sí lo admite con 0 o 1, y `$ref` también, pero aquí se prohíben los dos:
 * el esquema no los necesita, y una referencia escondería uniones al conteo de esta compuerta.
 */
const PROHIBIDAS = [
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength',
  'minItems', 'maxItems', 'uniqueItems', 'minProperties', 'maxProperties', '$ref',
];

/** Recorre el esquema y junta lo que la API rechazaría. */
function auditarEsquema(raiz: Nodo): { uniones: number; opcionales: number; problemas: string[] } {
  let uniones = 0;
  let opcionales = 0;
  const problemas: string[] = [];
  const visitar = (n: Nodo, ruta: string) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n['anyOf']) || Array.isArray(n['type'])) uniones++;
    for (const p of PROHIBIDAS) if (p in n) problemas.push(`${ruta}: ${p} no lo admite la API`);
    if (n['type'] === 'object') {
      if (n['additionalProperties'] !== false) problemas.push(`${ruta}: additionalProperties no es false`);
      const props = Object.keys(n['properties'] ?? {});
      const req: string[] = n['required'] ?? [];
      opcionales += props.filter((k) => !req.includes(k)).length;
      for (const k of props) visitar(n['properties'][k], `${ruta}.${k}`);
    }
    if (n['items']) visitar(n['items'], `${ruta}[]`);
    for (const alt of n['anyOf'] ?? []) visitar(alt, ruta);
  };
  visitar(raiz, '$');
  return { uniones, opcionales, problemas };
}

describe('[NP.7.L.11d] esquema del lector', () => {
  it('cabe en los DOS topes de structured outputs: 0 uniones (tope 16) y el tamaño del esquema, 0 opcionales, sin palabras prohibidas', () => {
    const a = auditarEsquema(ESQUEMA_LECTURA_FOTO);
    expect(a.problemas).toEqual([]);
    expect(a.opcionales).toBe(0);
    // Cero uniones desde el rediseño del 2026-12-09: ni una `anyOf`, así que el esquema puede crecer sin acercarse al tope.
    expect(a.uniones).toBe(0);
    expect(a.uniones).toBeLessThanOrEqual(TOPE_UNIONES_STRUCTURED_OUTPUTS);
  });

  /**
   * ⛔ La compuerta que faltaba, y la que de verdad costó: el 400 que rechazó cada llamada del encendido del
   * 2026-12-09 fue `The compiled grammar is too large`, no el tope de uniones. El esquema anterior tenía 13
   * uniones —holgado contra 16— y la API lo rechazaba igual. Contar sólo uniones medía lo que no era.
   */
  it('⭐ cabe en el tamaño que la API compila: medido contra la API real, no sacado de la documentación', () => {
    const nodos = contarNodosEsquema(ESQUEMA_LECTURA_FOTO);
    expect(nodos).toBeLessThanOrEqual(TOPE_NODOS_ESQUEMA);
    // El tope se queda dentro de lo comprobado: 83 nodos compilaron, 104 fueron rechazados (2026-12-09).
    expect(TOPE_NODOS_ESQUEMA).toBeLessThan(104);
  });

  it('prueba negativa del tamaño: la compuerta SÍ ve un esquema que la API rechazaría', () => {
    // La forma vieja, en chico: un subobjeto {evidencia, valor, confianza} por campo. 21 campos la pasan del tope.
    const campos: Nodo = {};
    for (let i = 0; i < 21; i++) {
      campos[`c${i}`] = {
        type: 'object',
        additionalProperties: false,
        required: ['evidencia', 'valor', 'confianza'],
        properties: { evidencia: { type: 'string' }, valor: { type: 'string' }, confianza: { type: 'string', enum: ['alta'] } },
      };
    }
    const gordo: Nodo = { type: 'object', additionalProperties: false, required: ['campos'], properties: { campos: { type: 'object', additionalProperties: false, required: Object.keys(campos), properties: campos } } };
    expect(contarNodosEsquema(gordo)).toBeGreaterThan(TOPE_NODOS_ESQUEMA);
    // Y el instrumento no es un sí-a-todo: el esquema de verdad pasa.
    expect(contarNodosEsquema(ESQUEMA_LECTURA_FOTO)).toBeLessThanOrEqual(TOPE_NODOS_ESQUEMA);
  });

  it('prueba negativa: la compuerta SÍ ve 17 uniones, un objeto abierto, un opcional y un minLength', () => {
    const propiedades: Nodo = {};
    for (let i = 0; i < 17; i++) propiedades[`c${i}`] = { anyOf: [{ type: 'string' }, { type: 'null' }] };
    propiedades['c0'] = { anyOf: [{ type: 'string', minLength: 1 }, { type: 'null' }] };
    propiedades['abierto'] = { type: 'object', properties: {}, required: [] };
    // c16 queda fuera de `required`: un opcional.
    const requeridos = Object.keys(propiedades).filter((k) => k !== 'c16');
    const a = auditarEsquema({ type: 'object', properties: propiedades, required: requeridos, additionalProperties: false });
    expect(a.uniones).toBe(17);
    expect(a.uniones).toBeGreaterThan(TOPE_UNIONES_STRUCTURED_OUTPUTS);
    expect(a.opcionales).toBe(1);
    expect(a.problemas).toEqual(['$.c0: minLength no lo admite la API', '$.abierto: additionalProperties no es false']);
  });

  it('describe la forma de cable: valores planos, UNA lista de evidencias y la nutrición por renglones', () => {
    const p = ESQUEMA_LECTURA_FOTO['properties'] as Nodo;
    expect(Object.keys(p)).toEqual([
      'version', 'persona_visible', 'rostro_visible', 'legible', 'motivo_no_legible', 'nivel_fisico',
      'texto_literal', 'valores', 'nutricion_base', 'nutricion', 'evidencias',
    ]);
    expect(p['version']).toEqual({ type: 'string', const: LECTURA_FOTO_VERSION });
    // Booleanos obligatorios y NO anulables: «no sé» no existe en el cable.
    expect(p['persona_visible']).toEqual({ type: 'boolean' });
    expect(p['rostro_visible']).toEqual({ type: 'boolean' });
    expect(ESQUEMA_LECTURA_FOTO['required'] as string[]).toContain('rostro_visible');
    // El nivel físico es ahora un enum plano: su cita vive en `evidencias`, como la de cualquier otro campo.
    expect(p['nivel_fisico'].enum).toEqual([...NIVELES_FISICOS]);
    expect([...CAMPOS_CITABLES]).toContain('nivel_fisico');

    const valores = p['valores'].properties as Nodo;
    // Los 20 campos del contrato, con `empaque` abierto en sus tres partes (un subobjeto menos que compilar).
    expect(Object.keys(valores)).toEqual([
      'marca', 'denominacion', 'nombre_comercial', 'variante', 'edicion', 'fabricante',
      'contenido_neto', 'piezas', 'contenido_por_pieza',
      'sellos_nom051', 'leyendas_nom051', 'alergenos', 'puede_contener', 'alergenos_otros',
      'ingredientes', 'codigo_barras_visible', 'pais_origen', 'conservacion',
      'empaque_tipo', 'empaque_material', 'empaque_colores',
    ]);

    /**
     * ⭐ Las listas cerradas salieron del esquema y viven en el prompt (ver abajo). Es un cambio REAL de
     * garantía: antes la API no podía devolver un sello inventado; ahora sí puede, y quien lo cierra es
     * `normalizarLectura`, que descarta lo que no está en la lista. Por eso el esquema las deja abiertas.
     */
    for (const k of ['sellos_nom051', 'leyendas_nom051', 'alergenos', 'puede_contener', 'alergenos_otros']) {
      expect(valores[k], k).toEqual({ type: 'array', items: { type: 'string' } });
    }

    // Una entrada de evidencia por campo citado, con el campo tomado de la lista cerrada de nombres.
    const ev = p['evidencias'].items.properties as Nodo;
    expect(Object.keys(ev)).toEqual(['campo', 'cita', 'confianza']);
    expect(ev['campo'].enum).toEqual([...CAMPOS_CITABLES]);
    expect(ev['confianza'].enum).toEqual(['alta', 'media', 'baja']);

    // La tabla nutrimental: un renglón por nutriente impreso, con su unidad.
    const nut = p['nutricion'].items.properties as Nodo;
    expect(Object.keys(nut)).toEqual(['nutriente', 'cantidad', 'unidad']);
    expect(nut['nutriente'].enum).toEqual([...NUTRIENTES]);
    expect(nut['unidad'].enum).toEqual([...UNIDADES_NUTRICION]);
  });

  it('⭐ lo que el esquema dejó de cerrar, el PROMPT lo dice: sellos, leyendas, alérgenos y nutrientes, con sus valores', () => {
    for (const s of SELLOS_NOM051) expect(SYSTEM_LECTOR_FOTO, s).toContain(s);
    for (const l of LEYENDAS_NOM051) expect(SYSTEM_LECTOR_FOTO, l).toContain(l);
    for (const a of ALERGENOS) expect(SYSTEM_LECTOR_FOTO, a).toContain(a);
    for (const n of NUTRIENTES) expect(SYSTEM_LECTOR_FOTO, n).toContain(n);
  });

  it('el system prompt es estable (sin fechas) y no nombra a Kepler ni pide el SKU (testigo independiente)', () => {
    expect(SYSTEM_LECTOR_FOTO).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(SYSTEM_LECTOR_FOTO.toLowerCase()).not.toContain('kepler');
    expect(SYSTEM_LECTOR_FOTO).not.toMatch(/\bSKU\b/i);
    // Las reglas que el contrato fija están dichas.
    for (const t of ['persona_visible', 'rostro_visible', 'evidencia', 'texto_literal', 'codigo_barras_visible', 'empacado_en_tienda', 'caja_exterior']) {
      expect(SYSTEM_LECTOR_FOTO).toContain(t);
    }
  });

  /** El renglón del prompt que DEFINE un campo («nombre = …» o «nombre (…) = …»). */
  const definicion = (campo: string): string =>
    SYSTEM_LECTOR_FOTO.split('\n').find((l) => new RegExp(`^${campo}( \\([^)]*\\))? = `).test(l)) ?? '';

  it('⭐ rostros (Francisco, 2026-11-05): sólo un rostro REAL descarta; el impreso y las otras partes del cuerpo no', () => {
    const rostro = definicion('rostro_visible');
    expect(rostro).toMatch(/descarta la foto/);
    expect(rostro).toMatch(/ojos, nariz, boca, perfil/);
    expect(rostro).toMatch(/REAL/);
    expect(rostro).toMatch(/parcial/);
    expect(rostro).toMatch(/reflejado/);
    // Los ejemplos negativos, dichos con todas sus letras.
    const otrasPartes = SYSTEM_LECTOR_FOTO.split('\n').find((l) => l.includes('no son rostro')) ?? '';
    for (const parte of ['una mano sosteniendo el producto', 'un tatuaje en un brazo', 'una pierna', 'un zapato', 'la ropa']) {
      expect(otrasPartes, parte).toContain(parte);
    }
    expect(otrasPartes).toMatch(/→ rostro_visible false/);
  });

  /**
   * ¿El renglón de la excepción dice SÓLO lo que se decidió? Plan §10b.3 punto 7 (l. 1316) y anexo §2 (l. 57): «un
   * rostro impreso EN EL EMPAQUE es parte del producto y no cuenta». Nada más: ni cartel, ni anuncio, ni volante,
   * ni foto, ni credencial, ni pantalla (Francisco, 2026-11-05, por confirmar por Edgar y legal en D6).
   */
  const FUERA_DE_LA_EXCEPCION = ['cartel', 'anuncio', 'volante', 'pantalla', 'fotograf', 'credencial', 'gafete', 'otro empaque'];
  const excepcionComoSeDecidio = (linea: string): boolean =>
    /diseño impreso del empaque de un producto/.test(linea)
    && /personaje, caricatura, mascota o celebridad/.test(linea)
    && /→ rostro_visible false/.test(linea)
    && FUERA_DE_LA_EXCEPCION.every((t) => !linea.toLowerCase().includes(t));

  it('⭐ revisión 2026-11-05: la ÚNICA excepción es el rostro del diseño impreso del EMPAQUE (ni cartel, ni anuncio, ni foto)', () => {
    const excepciones = SYSTEM_LECTOR_FOTO.split('\n').filter((l) => /excepción|no cuenta/i.test(l));
    expect(excepciones).toHaveLength(1);
    expect(excepcionComoSeDecidio(excepciones[0])).toBe(true);
    // Prueba negativa del instrumento: el renglón de antes (más amplio que la regla) SÍ se detecta.
    const antes = '- Un rostro IMPRESO no cuenta: el personaje, la caricatura, la mascota, la celebridad o la foto de una persona impresos en el empaque del producto, en otro empaque, en un cartel o en un anuncio son parte de lo impreso → rostro_visible false.';
    expect(excepcionComoSeDecidio(antes)).toBe(false);
    expect(excepcionComoSeDecidio(excepciones[0].replace('de un producto', 'de un producto o en un cartel'))).toBe(false);
  });

  it('⭐ revisión 2026-11-05: el rostro en una pantalla, una foto, un cartel o una credencial SÍ cuenta (y la duda es «true»)', () => {
    const lineas = SYSTEM_LECTOR_FOTO.split('\n');
    const pantalla = lineas.filter((l) => l.includes('pantalla'));
    expect(pantalla).toHaveLength(1);
    for (const t of ['celular', 'televisión', 'monitor de cámaras', 'fotografía', 'credencial', 'gafete', 'cartel', 'anuncio', 'volante']) {
      expect(pantalla[0], t).toContain(t);
    }
    expect(pantalla[0]).toMatch(/SÍ cuenta → rostro_visible true, persona_visible true/);
    // ❌ Antes: «de una persona REAL que está en la escena» dejaba fuera la pantalla y la foto (ni escena ni empaque).
    expect(definicion('rostro_visible')).not.toMatch(/que está en la escena/);
    const duda = lineas.find((l) => /^- Si dudas/.test(l)) ?? '';
    expect(duda).toMatch(/diseño impreso del empaque de un producto/);
    expect(duda).toMatch(/rostro_visible true/);
    // persona_visible acompaña a rostro_visible aunque el rostro esté en una pantalla.
    expect(definicion('persona_visible')).toMatch(/si rostro_visible es true/);
  });

  it('⭐ persona_visible es informativo: ya no dice «ante la duda, true» ni descarta la foto', () => {
    const persona = definicion('persona_visible');
    expect(persona).not.toBe('');
    expect(persona).toMatch(/informativo, no descarta la foto/);
    expect(persona).toMatch(/pierna/);
    expect(persona).toMatch(/zapato/);
    expect(persona.toLowerCase()).not.toContain('ante la duda');
    // Prueba negativa del instrumento: con el renglón de antes, la aserción de arriba SÍ se pone roja.
    const antes = 'persona_visible = true si en la foto se ve cualquier parte de una persona: cara, mano, dedos, brazo, tatuaje, uña, o su reflejo. Si sólo se ven productos y anaqueles, false. Ante la duda, true.';
    expect(antes.toLowerCase()).toContain('ante la duda');
    expect(/^persona_visible( \([^)]*\))? = /.test(antes)).toBe(true);
  });
});
