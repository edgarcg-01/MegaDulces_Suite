import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * ⛔ `[ICR.8E.22]` **Contar y Recontar tienen lo mismo.** Recontar nació seis meses después, como otra pantalla, y de 36
 * cambios a Contar 27 no la tocaron: nada avisaba que faltaba la mitad. Esta prueba truena si una de las dos pierde algo de
 * la lista. Lo que una tiene y la otra no, a propósito, va en `DIFERENCIAS`, con su porqué: quitarlo de ahí obliga a ponerlo.
 *
 * Mira que la pieza esté conectada, no que funcione: eso lo prueban los spec de cada pantalla. ⚠️ Sin `import` de vitest.
 */
const leer = (f: string): string => readFileSync(join(__dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|^\s*\/\/.*$/gm, '');
const CONTAR = leer('comercial-inventory-count.component.ts');
const RECONTAR = leer('comercial-inventory-recuento.component.ts');

const PARIDAD: readonly { que: string; contar: RegExp; recontar: RegExp }[] = [
  { que: 'la app no se recarga sola a media captura', contar: /bloquearRecargaAutomatica\(/, recontar: /bloquearRecargaAutomatica\(/ },
  { que: 'la pantalla no se apaga', contar: /new PantallaEncendida\(\)/, recontar: /new PantallaEncendida\(\)/ },
  { que: 'el sonido y la vibración salen de la misma pieza', contar: /inject\(SenalDeConteoService\)/, recontar: /inject\(SenalDeConteoService\)/ },
  { que: 'suena al anotar', contar: /senal\('anotado'\)/, recontar: /senales\.dar\('anotado'\)/ },
  { que: 'un código en la cantidad no se confirma', contar: /pareceEscaneoEnCantidad\(/, recontar: /codigoEnLaCantidad\(/ },
  { que: 'una clave tecleada como cantidad se pregunta', contar: /cantidadQueSePregunta\(/, recontar: /cantidadQueSePregunta\(/ },
  { que: 'el lector teclea aunque nada tenga el foco', contar: /teclaSinCampo\(/, recontar: /teclaSinCampo\(/ },
  { que: 'al volver a la app el cursor regresa a su campo', contar: /volverAlPaso\(\)/, recontar: /volverAlCampo\(\)/ },
  { que: 'lee con la cámara', contar: /startScan\(\)/, recontar: /abrirCamara\(\)/ },
  { que: 'suma dos unidades en una cantidad', contar: /agregarOtraUnidad\(\)/, recontar: /agregarOtraUnidad\(\)/ },
  { que: 'la cantidad se captura con la misma pieza', contar: /<app-cantidad-contada/, recontar: /<app-cantidad-contada/ },
  { que: '«No hay» se dice con su botón', contar: /\(noHay\)=/, recontar: /\(noHay\)=/ },
  { que: 'sin marco de la app', contar: /\.entrar\(\)/, recontar: /\.entrar\(\)/ },
];

/** Lo que Contar tiene y Recontar todavía no, o no debe. */
const DIFERENCIAS: readonly { que: string; contar: RegExp; recontar: RegExp; porque: string }[] = [
  { que: 'corregir después de anotar', contar: /corrigiendo\b/, recontar: /corregirEnviada\(/, porque: 'un recuento enviado ya decidió qué sigue: corregirlo necesita su regla en el servidor' },
];

describe('[ICR.8E.22] Contar y Recontar tienen lo mismo', () => {
  for (const x of PARIDAD) {
    it(x.que, () => {
      expect(x.contar.test(CONTAR), `Contar perdió: ${x.que}`).toBe(true);
      expect(x.recontar.test(RECONTAR), `Recontar perdió: ${x.que}`).toBe(true);
    });
  }

  it('las diferencias escritas siguen siendo diferencias, y cada una dice por qué', () => {
    for (const d of DIFERENCIAS) {
      expect(d.contar.test(CONTAR), `ya no está en Contar: ${d.que}`).toBe(true);
      expect(d.recontar.test(RECONTAR), `Recontar ya lo tiene, pásalo a PARIDAD: ${d.que}`).toBe(false);
      expect(d.porque.length).toBeGreaterThan(20);
    }
  });

  it('⛔ prueba negativa: quitar una pieza de Recontar se nota', () => {
    for (const x of PARIDAD) {
      const mutante = RECONTAR.replace(new RegExp(x.recontar.source, 'g'), '');
      expect(x.recontar.test(mutante), x.que).toBe(false);
    }
  });
});
