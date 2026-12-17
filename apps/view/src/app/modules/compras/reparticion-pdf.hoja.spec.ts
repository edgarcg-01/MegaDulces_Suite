import { vi } from 'vitest';

/**
 * `[PQ.196.1]` La hoja de repartición YA DIBUJADA: dónde queda cada cosa en el papel. El modelo se prueba aparte
 * (`reparticion-pdf.spec.ts`); aquí se dibuja el PDF real y se lee en qué página y a qué altura quedó cada texto.
 *  · El aviso de que la orden no suma lo mismo va ANTES de la tabla: estaba en la última hoja, en gris.
 *  · El pie no se encima con «Página N de M» en hoja vertical.
 */
type Trazo = { pagina: number; x: number; y: number; ancho: number; derecha: boolean; texto: string };
let trazos: Trazo[] = [];
let tablaY = 0;
let anchoHoja = 0;

vi.mock('./compras-pdf-comun', async (original) => {
  const real = await original<typeof import('./compras-pdf-comun')>();
  return {
    ...real,
    loadLogo: async () => null,
    loadLibs: async () => {
      const { jsPDF, autoTable } = await real.loadLibs();
      // jsPDF arma `text` y `save` en cada INSTANCIA (no en el prototipo): se envuelven al construir.
      class Espia extends (jsPDF as unknown as new (...a: unknown[]) => Record<string, any>) {
        constructor(...a: unknown[]) {
          super(...a);
          anchoHoja = this['internal'].pageSize.getWidth();
          const text = this['text'].bind(this);
          this['text'] = (t: string | string[], x: number, y: number, o?: { align?: string }) => {
            for (const linea of Array.isArray(t) ? t : [t]) {
              trazos.push({ pagina: this['getCurrentPageInfo']().pageNumber, x, y, ancho: this['getTextWidth'](linea), derecha: o?.align === 'right', texto: linea });
            }
            return text(t, x, y, o);
          };
          this['save'] = () => undefined;
        }
      }
      return {
        jsPDF: Espia as unknown as typeof jsPDF,
        autoTable: (doc: unknown, o: { startY?: number }) => { tablaY = o.startY ?? 0; autoTable(doc as never, o as never); },
      };
    },
  };
});

import type { ReparticionCompraDto } from '@megadulces/contracts';
import { avisoAntesDeRepartir, generarReparticionPdf } from './reparticion-pdf';

const SUCURSALES = [['01', 'Padre Hidalgo'], ['03', '8 Esquinas'], ['02', 'La Piedad'], ['04', 'Yurécuaro'], ['05', 'Zamora']];
/** Una compra inventada: `productos` renglones repartidos en las primeras `sucursales`. */
function compra(sucursales: number, productos = 1): ReparticionCompraDto {
  const cols = SUCURSALES.slice(0, sucursales);
  const por = Object.fromEntries(cols.map(([c]) => [c, 10]));
  return {
    estado: 'repartida', motivo: null,
    requisicion: { id: 'r1', folio: 'RQ-2026-00001', recibe: { code: '00', nombre: 'CEDIS' } },
    orden: { sucursal: '00', folio: '0000001', estatus_kepler: 'N' },
    sucursales: cols.map(([code, nombre]) => ({ code, nombre, recibe: false })),
    renglones: Array.from({ length: productos }, (_, i) => ({
      sku: String(70001 + i), nombre: `PRODUCTO DE PRUEBA ${i + 1}`, cajas: 10 * sucursales, por_sucursal: por,
      factor: { unidades_por_caja: 50, unidad: 'pz', fuente: 'orden' as const }, orden_cajas: 10 * sucursales, aviso: null,
    })),
    total: { cajas: 10 * sucursales * productos, por_sucursal: Object.fromEntries(cols.map(([c]) => [c, 10 * productos])),
      en_unidad: [{ unidad: 'pz', cantidad: 500 * sucursales * productos }], sin_factor: 0 },
    cuadre: { medido: true, cuadra: true, sin_medir: null, solo_en_orden: [], edicion: null },
  };
}
const noCuadra = (d: ReparticionCompraDto): ReparticionCompraDto => {
  d.renglones[0].aviso = 'La orden trae 30 cj y la repartición suma 40 cj.';
  d.cuadre = { ...d.cuadre, cuadra: false };
  return d;
};
const enCamino = (d: ReparticionCompraDto): ReparticionCompraDto => {
  d.cuadre = { ...d.cuadre, cuadra: null, sin_medir: 'Kepler aún muestra la cantidad anterior de 1 producto.', edicion_sin_reflejar: true };
  return d;
};
async function dibujar(d: ReparticionCompraDto): Promise<void> {
  trazos = []; tablaY = 0;
  await generarReparticionPdf(d, 'compras1', 'oc-abiertas');
}
/** Lo que se escribió al pie, junto al número de página. */
const encimados = (): string[] => {
  const numeros = trazos.filter((t) => /^Página \d+ de \d+$/.test(t.texto));
  expect(numeros.length, 'sin número de página esta prueba no mide nada').toBeGreaterThan(0);
  return numeros.flatMap((n) => {
    const desde = n.derecha ? n.x - n.ancho : n.x;
    return trazos.filter((t) => t !== n && t.pagina === n.pagina && Math.abs(t.y - n.y) < 7 && t.x + t.ancho > desde).map((t) => t.texto);
  });
};

describe('[PQ.196.1] avisoAntesDeRepartir', () => {
  it('si cuadra, no hay nada que revisar', () => {
    expect(avisoAntesDeRepartir(compra(4))).toBeNull();
  });
  it('si no cuadra, dice en cuántos productos y qué son las cajas de la hoja', () => {
    expect(avisoAntesDeRepartir(noCuadra(compra(4)))).toBe('Revisa antes de repartir: la orden de Kepler no suma lo mismo en 1 producto '
      + '(la diferencia, al final). Las cajas de esta hoja son las que se pidieron.');
    const d = noCuadra(compra(4));
    d.cuadre.solo_en_orden = [{ sku: '999', nombre: 'OTRO' }];
    expect(avisoAntesDeRepartir(d)).toContain('en 2 productos');
  });
  it('si la orden se acaba de cambiar, pide volver a sacar la hoja', () => {
    expect(avisoAntesDeRepartir(enCamino(compra(4)))).toBe('Revisa antes de repartir: la orden se cambió y Kepler aún muestra la cantidad anterior. '
      + 'Vuelve a sacar la hoja. Las cajas de esta hoja son las que se pidieron.');
  });
  it('lo que no se pudo comparar por falta de caja no frena a quien reparte: queda en las notas', () => {
    const d = compra(4);
    d.cuadre = { ...d.cuadre, cuadra: null, sin_medir: '1 producto no se pudo comparar: la orden no dice su caja.' };
    expect(avisoAntesDeRepartir(d)).toBeNull();
  });
});

describe('[PQ.196.1] la hoja dibujada', () => {
  it('el aviso va en la primera página y arriba de la tabla, aunque la hoja tenga varias', async () => {
    await dibujar(noCuadra(compra(5, 60)));
    const aviso = trazos.find((t) => t.texto.startsWith('Revisa antes de repartir'));
    expect(aviso, 'no se dibujó el aviso').toBeDefined();
    expect(Math.max(...trazos.map((t) => t.pagina)), 'con una sola página no se prueba nada').toBeGreaterThan(1);
    expect(aviso!.pagina).toBe(1);
    expect(aviso!.y).toBeLessThan(tablaY);
    // El detalle por producto sigue al final.
    expect(trazos.filter((t) => t.texto.includes('La orden trae 30 cj')).at(-1)!.pagina).toBeGreaterThan(1);
  });

  it('si cuadra, la tabla empieza donde siempre y no hay aviso', async () => {
    await dibujar(compra(4));
    const sinAviso = tablaY;
    expect(trazos.some((t) => t.texto.startsWith('Revisa antes'))).toBe(false);
    await dibujar(noCuadra(compra(4)));
    expect(tablaY).toBeGreaterThan(sinAviso);
  });

  it('en hoja vertical el pie no se encima con el número de página', async () => {
    await dibujar(compra(4));
    expect(anchoHoja).toBeLessThan(700); // vertical
    expect(encimados()).toEqual([]);
    // No se perdió nada por acomodarlo: de dónde salió y a qué hora se consultó.
    const pie = trazos.map((t) => t.texto).join(' | ');
    expect(pie).toContain('Generado desde');
    expect(pie).toContain('datos consultados');
  });

  it('`[PQ.196.2]` con «Por caja» el nombre del producto todavía cabe de una línea en hoja vertical', async () => {
    // La columna nueva le quita ancho al nombre. Con 4 sucursales (7 columnas) la hoja sigue siendo vertical:
    // si el nombre se parte en dos renglones, el umbral de `horizontal` se quedó corto.
    const d = compra(4);
    d.renglones[0].nombre = 'PALOMITA NATURAL 50G';   // un nombre real de la OC 0007678
    await dibujar(d);
    expect(anchoHoja).toBeLessThan(700);
    const entero = trazos.filter((t) => t.texto === '70001 · PALOMITA NATURAL 50G');
    expect(entero.length, 'el nombre se partió: la columna nueva ya no cabe en vertical').toBeGreaterThan(0);
    // Y la columna nueva se dibujó de verdad, con su unidad.
    expect(trazos.some((t) => t.texto === '50 pz'), 'no se dibujó «Por caja»').toBe(true);
    expect(trazos.some((t) => t.texto === 'Por caja')).toBe(true);
    // ⛔ Negativa: este instrumento SÍ sabe ver un nombre partido. Sin esto, «cabe» sería la única respuesta
    // que puede dar, y un día que deje de caber diría lo mismo.
    const largo = compra(4);
    largo.renglones[0].nombre = 'PALOMITA NATURAL EXTRA GRANDE CON CHILE Y LIMON PRESENTACION FAMILIAR 500G';
    await dibujar(largo);
    expect(trazos.some((t) => t.texto === `70001 · ${largo.renglones[0].nombre}`)).toBe(false);
  });

  it('en hoja horizontal sigue en una línea, y tampoco se encima', async () => {
    await dibujar(compra(5));
    expect(anchoHoja).toBeGreaterThan(700);
    expect(encimados()).toEqual([]);
    expect(trazos.some((t) => /Generado desde .* · datos consultados/.test(t.texto) && t.texto.startsWith('MEGA DULCES'))).toBe(true);
  });
});
