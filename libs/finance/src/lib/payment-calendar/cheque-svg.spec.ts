import { PLANTILLAS_CHEQUE, PLANTILLA_CHEQUE_BAJIO, PLANTILLA_CHEQUE_SANTANDER, cajaDeZona, camposDelCheque, datosDeChequeDePrueba, type PlantillaCheque } from '@megadulces/contracts';
import { AJUSTAR_CHEQUE_JS, DESPLAZAMIENTO_MAX_MM, alimentacionDe, chequeHtml, chequeSvg, desplazamiento, hojaDePruebaHtml, hojaDelCheque, opcionesPdfCheque } from './cheque-svg';

const pl = PLANTILLA_CHEQUE_BAJIO;
const campos = camposDelCheque({ fecha: '2026-11-20', beneficiario: 'A&B <Dulces> SA DE CV', centavos: 10_744_693 });

/**
 * `[PGP.165.2]` Lo que la impresora NO pinta, en mm desde cada orilla de la hoja PARADA. Canon, manual de la serie
 * G3010 (la familia de la G3170), «Printable Area»: arriba 3.0, abajo 5.0, a los lados 3.4 (A4/A5/B5/4×6…; para
 * tamaño personalizado no lo publica). Se pide 5 mm parejo: lo más ancho que publica, también a los lados.
 */
const MARGEN_G3170_MM = 5;

/**
 * Las zonas de un cheque que, PARADO, caen dentro del margen que la impresora no pinta. Un punto (x, y) del cheque cae
 * en (y, ancho − x) de la página (el giro de `chequeSvg`); se revisa la caja de cada zona, con dos renglones en la letra.
 */
function zonasEnElMargen(p: PlantillaCheque, margen: number): string[] {
  const h = hojaDelCheque(p, 'parado');
  const z = p.zonas;
  const malas: string[] = [];
  for (const [nombre, zona] of Object.entries(z)) {
    const c = cajaDeZona(zona, zona.renglones === 2);
    const izq = c.y, der = c.y2, arriba = p.anchoMm - c.x2, abajo = p.anchoMm - c.x;
    if (izq < margen || der > h.ancho - margen || arriba < margen || abajo > h.largo - margen) malas.push(nombre);
  }
  return malas;
}

describe('[PGP.165.2] el cheque sale PARADO: así lo jala la Canon G3170', () => {
  it('por omisión la página es la hoja que entra parada (70 × 160) y sin márgenes', () => {
    const html = chequeHtml(pl, campos);
    expect(html).toContain('@page{size:70mm 160mm;margin:0}');
    expect(html).toContain('viewBox="0 0 70 160"');
    expect(html).toContain('width="70mm" height="160mm"');
    // Medio milímetro menos que la hoja: con el contenido exacto, el redondeo mete una hoja en blanco ([UB.RF.16]).
    expect(html).toContain('.ch-hoja{width:70mm;height:159.5mm;overflow:hidden}');
    expect(opcionesPdfCheque(pl, false)).toMatchObject({ width: '70mm', height: '160mm' });
  });

  it('el cheque se gira un cuarto de vuelta a la izquierda: en la página, el importe arriba (entra primero) y el logo abajo', () => {
    const svg = chequeSvg(pl, campos);
    expect(svg).toContain('<g class="ch-giro" transform="translate(0 160) rotate(-90)">');
    // Los datos siguen en mm del cheque, como se lee: el giro va por fuera, y el corrimiento por dentro.
    expect(svg).toContain(`class="fit ch-benef" x="8" y="27.7"`);
    expect(chequeSvg(pl, campos, { dx: 1.5 })).toMatch(/rotate\(-90\)"><g transform="translate\(1.5 0\)"/);
  });

  it('el Santander sale idéntico al BanBajío (el mismo formato, Francisco 2026-12-08): 70 × 160 parado', () => {
    const html = chequeHtml(PLANTILLA_CHEQUE_SANTANDER, campos);
    expect(html).toBe(chequeHtml(pl, campos));
    expect(html).toContain('@page{size:70mm 160mm;margin:0}');
  });

  it(`ningún dato cae en el margen que la G3170 no pinta (${MARGEN_G3170_MM} mm de cada orilla, parado)`, () => {
    for (const p of PLANTILLAS_CHEQUE) expect(zonasEnElMargen(p, MARGEN_G3170_MM), p.clave).toEqual([]);
  });

  it('negativa: un importe pegado a la orilla derecha del cheque SÍ cae en el margen (la regla no es de adorno)', () => {
    const mala: PlantillaCheque = { ...pl, zonas: { ...pl.zonas, importe: { ...pl.zonas.importe, x: 130, ancho: 27 } } };
    expect(zonasEnElMargen(mala, MARGEN_G3170_MM)).toEqual(['importe']);
  });

  it('lo que no sea «acostado» es parado: es un parámetro de la URL', () => {
    expect(alimentacionDe(undefined)).toBe('parado');
    expect(alimentacionDe({ alimentacion: 'de lado' as never })).toBe('parado');
    expect(alimentacionDe({ alimentacion: 'acostado' })).toBe('acostado');
  });
});

describe('[PGP.165] el cheque en SVG', () => {
  it('acostado, la página es del tamaño del cheque y sin márgenes: la impresora no escala nada', () => {
    const html = chequeHtml(pl, campos, { alimentacion: 'acostado' });
    expect(html).toContain('@page{size:160mm 70mm;margin:0}');
    expect(html).toContain('viewBox="0 0 160 70"');
    expect(html).toContain('width="160mm" height="70mm"');
    expect(html).toContain('.ch-hoja{width:160mm;height:69.5mm;overflow:hidden}');
    expect(html).not.toContain('ch-giro');
    expect(opcionesPdfCheque(pl, false, { alimentacion: 'acostado' })).toMatchObject({ width: '160mm', height: '70mm' });
  });

  it('el importe va centrado en su recuadro, en las dos chequeras', () => {
    for (const p of [pl, PLANTILLA_CHEQUE_SANTANDER]) {
      expect(chequeHtml(p, campos, { alimentacion: 'acostado' })).toContain(`class="fit ch-importe" x="138" y="30.2" font-size="3.6" text-anchor="middle"`);
    }
  });

  it('ningún dato cae en el medio milímetro que se recorta (acostado: abajo; parado: la orilla izquierda del cheque)', () => {
    for (const p of PLANTILLAS_CHEQUE) {
      const z = p.zonas;
      for (const zona of [z.fecha, z.beneficiario, z.importe, z.letra, z.leyenda]) {
        expect(zona.base + zona.letraMax, p.clave).toBeLessThan(p.altoMm - 0.5);
        expect(zona.x, p.clave).toBeGreaterThan(0.5);
      }
    }
  });

  it('el cheque real lleva SÓLO los datos: ni contorno, ni líneas, ni rótulos de prueba', () => {
    const html = chequeHtml(pl, campos);
    expect(html).not.toContain('ch-guias');
    expect(html).not.toContain('stroke-dasharray');
    expect(html).not.toContain('NO ES UN CHEQUE');
    for (const t of ['20 DE NOVIEMBRE DE 2026', '**107,446.93**', '(CIENTO SIETE MIL CUATROCIENTOS CUARENTA Y SEIS PESOS 93/100 M.N.)']) {
      expect(html).toContain(t);
    }
  });

  it('el nombre se escapa: un «&» o un «<» en la razón social no rompen el documento', () => {
    const html = chequeHtml(pl, campos);
    expect(html).toContain('A&amp;B &lt;DULCES&gt; SA DE CV');
    expect(html).not.toContain('<DULCES>');
  });

  it('sin leyenda (DCH8 por firmar) no se dibuja su texto; con leyenda, sí', () => {
    expect(chequeSvg(pl, campos)).not.toContain('ch-leyenda');
    expect(chequeSvg(pl, { ...campos, leyenda: 'PARA ABONO EN CUENTA DEL BENEFICIARIO' })).toContain('PARA ABONO EN CUENTA DEL BENEFICIARIO');
  });

  it('cada dato lleva su ancho y sus tamaños para el ajuste en el navegador (el contrato con AJUSTAR_CHEQUE_JS)', () => {
    const svg = chequeSvg(pl, campos);
    expect(svg).toContain(`class="fit ch-benef" x="8" y="27.7" font-size="3.2" text-anchor="start" data-ancho="106"`);
    expect(svg).toContain(`class="fit ch-letra"`);
    expect(svg).toMatch(/class="fit ch-letra"[^>]*data-renglones="2" data-interlinea="3.2" data-max2="2.7"/);
    for (const attr of ['data-ancho', 'data-min', 'data-max', 'data-renglones', 'data-interlinea', 'data-max2']) expect(AJUSTAR_CHEQUE_JS).toContain(attr);
    expect(AJUSTAR_CHEQUE_JS).toContain('window.__chequeListo = true');
    // ⛔ Nunca se corta: ni recortes de texto ni puntos suspensivos.
    expect(AJUSTAR_CHEQUE_JS).not.toMatch(/substring|substr\(|ellipsis|text-overflow/);
  });

  it('partir en dos renglones conserva cada palabra, en orden, y reparte parejo', () => {
    const fuente = /function partir\(texto\) \{[\s\S]*?return mejor;\s*\}/.exec(AJUSTAR_CHEQUE_JS)?.[0];
    expect(fuente).toBeTruthy();
    const partir = new Function(`${fuente}; return partir;`)() as (t: string) => { a: string; b: string } | null;
    const letra = '(UN MILLÓN SETECIENTOS SETENTA Y SIETE MIL SETECIENTOS SETENTA Y SIETE PESOS 77/100 M.N.)';
    const dos = partir(letra)!;
    expect(`${dos.a} ${dos.b}`).toBe(letra);
    expect(Math.abs(dos.a.length - dos.b.length)).toBeLessThan(15);
    expect(partir('UNA')).toBeNull(); // una sola palabra no se parte: se comprime
  });

  it('el corrimiento de la impresora se aplica a los datos y se acota', () => {
    expect(chequeSvg(pl, campos, { dx: 1.5, dy: -0.75 })).toContain('translate(1.5 -0.75)');
    expect(desplazamiento({ dx: 99, dy: -99 })).toEqual({ dx: DESPLAZAMIENTO_MAX_MM, dy: -DESPLAZAMIENTO_MAX_MM });
    expect(desplazamiento({ dx: 'abc' as unknown as number })).toEqual({ dx: 0, dy: 0 });
    expect(desplazamiento(undefined)).toEqual({ dx: 0, dy: 0 });
  });
});

describe('[PGP.165] la hoja de prueba', () => {
  const prueba = hojaDePruebaHtml(pl, camposDelCheque(datosDeChequeDePrueba('2026-11-20')), { dx: 1 });

  it('va en hoja carta, con el contorno y las líneas del papel, y dice que no es un cheque', () => {
    expect(prueba).toContain('@page{size:letter;margin:0}');
    expect(prueba).toContain('ch-guias');
    expect(prueba).toContain('stroke-dasharray');
    expect(prueba).toContain('ESTA HOJA NO ES UN CHEQUE');
  });

  it('trae sus instrucciones; la plantilla calibrada ya no se anuncia «SIN CALIBRAR», una sin calibrar sí', () => {
    expect(prueba).toContain('Tamaño real');
    expect(prueba).toContain('cancelado');
    expect(prueba).not.toContain('SIN CALIBRAR');
    expect(prueba).toContain('confirmada en papel el 2026-12-08');
    expect(prueba).toContain('corrimiento aplicado: 1 mm a lo ancho');
    const sinCalibrar = hojaDePruebaHtml({ ...pl, calibrada: false }, camposDelCheque(datosDeChequeDePrueba('2026-11-20')));
    expect(sinCalibrar).toContain('SIN CALIBRAR');
  });

  it('[PGP.165.2] en la carta el cheque va acostado (para empalmarlo), y dice cómo meter el de verdad: parado', () => {
    expect(prueba).toContain('viewBox="0 0 160 70"');
    expect(prueba).not.toContain('ch-giro');
    expect(prueba).toContain('recortada a 7 × 16 cm');
    expect(prueba).toContain('importe entrando primero');
    expect(prueba).toContain('tamaño de papel <b>70 × 160 mm</b>');
    const acostada = hojaDePruebaHtml(pl, camposDelCheque(datosDeChequeDePrueba('2026-11-20')), { alimentacion: 'acostado' });
    expect(acostada).toContain('recortada a 16 × 7 cm');
    expect(acostada).not.toContain('importe entrando primero');
  });

  it('la de Santander dice de qué chequera es, con el mismo papel de 7 × 16 cm', () => {
    const s = hojaDePruebaHtml(PLANTILLA_CHEQUE_SANTANDER, camposDelCheque(datosDeChequeDePrueba('2026-11-26')));
    expect(s).toContain('HOJA DE PRUEBA · Santander · PYME (160 × 70 mm)');
    expect(s).toContain('recortada a 7 × 16 cm');
    expect(s).toContain('tamaño de papel <b>70 × 160 mm</b>');
    expect(s).not.toContain('162.3');
  });
});
