import { vi } from 'vitest';

/**
 * `[PQ.196.2]` La OC de Kepler YA DIBUJADA. Existe por una razón concreta: al agregar la columna «Por caja»
 * hubo que correr los `colSpan` del pie (4 y 6 en vez de 3 y 5), y un `colSpan` mal deja el total de cajas
 * bajo la columna equivocada **en el papel que se le manda al proveedor**. La aritmética cuadra leyéndola;
 * esta prueba la mide.
 *
 * El espía envuelve `text` de cada instancia de jsPDF (jsPDF arma `text` y `save` por INSTANCIA, no en el
 * prototipo) y anota en qué página y a qué x/y quedó cada texto. Mismo patrón que `reparticion-pdf.hoja.spec.ts`.
 */
type Trazo = { pagina: number; x: number; y: number; ancho: number; texto: string };
let trazos: Trazo[] = [];

vi.mock('./compras-pdf-comun', async (original) => {
  const real = await original<typeof import('./compras-pdf-comun')>();
  return {
    ...real,
    loadLogo: async () => null,
    loadLibs: async () => {
      const { jsPDF, autoTable } = await real.loadLibs();
      class Espia extends (jsPDF as unknown as new (...a: unknown[]) => Record<string, any>) {
        constructor(...a: unknown[]) {
          super(...a);
          const text = this['text'].bind(this);
          this['text'] = (t: string | string[], x: number, y: number, o?: { align?: string }) => {
            for (const linea of Array.isArray(t) ? t : [t]) {
              trazos.push({ pagina: this['getCurrentPageInfo']().pageNumber, x, y, ancho: this['getTextWidth'](linea), texto: linea });
            }
            return text(t, x, y, o);
          };
          this['save'] = () => undefined;
        }
      }
      return { jsPDF: Espia as unknown as typeof jsPDF, autoTable };
    },
  };
});

import type { OcDetalleDto } from '@megadulces/contracts';
import { generarOcPdf } from './oc-kepler-pdf';

/**
 * Una OC con dos renglones: uno cuyo costo CONFIRMA el factor (900 paq a 20 por caja = 45 cj, el caso real
 * de `[RA-PRO.61]`) y uno donde no lo confirma. Así la hoja tiene que mostrar «20 paq» en el primero y
 * «sin dato» en el segundo.
 */
const oc = (): OcDetalleDto => ({
  orden: {
    sucursal: '00', folio: '0007698', fecha: '2026-12-17', vence: '2027-01-16', dias: 30,
    proveedor: 'PROVEEDOR DE PRUEBA', proveedor_rfc: 'XAXX010101000',
    condicion_pago: '30 días', concepto: null, referencia: null,
    estatus_kepler: 'N', monto: 58_000, iva: 8_000, ieps: null,
    sucursal_nombre: 'CEDIS', sucursal_direccion: null, moneda: 'PESOS', proveedor_direccion: null,
    forma_pago_sat: '03', tasas_iva: [16], tasas_ieps: null, autorizo: null,
  },
  lineas: [
    { linea: 1, sku: '83206', nombre: 'PALOMITA NATURAL', cantidad: 900, unidad: 'PAQ',
      costo_unitario: 56, importe: 50_400, unidades_por_caja: 20, costo_caja: 1_120 },
    { linea: 2, sku: '90001', nombre: 'SIN CAJA VERIFICADA', cantidad: 12, unidad: 'PZA',
      costo_unitario: 0.0008, importe: 0.01, unidades_por_caja: 12, costo_caja: 0.01 },
  ],
  recepciones: [], recepciones_descartadas: { n: 0, monto: 0 },
  recibido: 0, pct_surtido: 0, seguimiento: null, historia: [],
});

async function dibujar(d: OcDetalleDto = oc()): Promise<void> {
  trazos = [];
  await generarOcPdf(d, { emitido: new Date(2026, 11, 17, 14, 31), elaboro: 'compras1', sucursalNombre: 'CEDIS', interno: false });
}
/** La x del centro de la celda cuyo encabezado es `titulo`. Null si ese encabezado no se dibujó. */
const columnaDe = (titulo: string): number | null => {
  const h = trazos.find((t) => t.texto === titulo);
  return h ? h.x + h.ancho / 2 : null;
};
/** El texto cuyo centro cae más cerca de `x`, entre los que están a la misma altura que `ancla`. */
const enColumna = (x: number, ancla: string): string | null => {
  const a = trazos.find((t) => t.texto === ancla);
  if (!a) return null;
  const mismos = trazos.filter((t) => t !== a && Math.abs(t.y - a.y) < 3);
  if (!mismos.length) return null;
  return mismos.reduce((m, t) => (Math.abs(t.x + t.ancho / 2 - x) < Math.abs(m.x + m.ancho / 2 - x) ? t : m)).texto;
};

describe('[PQ.196.2] la OC dibujada: «Por caja» no corrió el pie', () => {
  it('la columna existe y dice qué trae una caja sólo donde el costo lo confirma', async () => {
    await dibujar();
    expect(trazos.some((t) => t.texto === 'Por caja'), 'no se dibujó el encabezado').toBe(true);
    // El renglón confirmado dice la caja; el que no, se declara.
    expect(trazos.some((t) => t.texto === '20 paq')).toBe(true);
    expect(trazos.some((t) => t.texto === 'sin dato')).toBe(true);
    // Y la columna «Cantidad» sigue diciendo las cajas: 900 ÷ 20 = 45.
    expect(trazos.some((t) => t.texto === '45 cj')).toBe(true);
  });

  it('⛔ el total de cajas sigue cayendo bajo «Cantidad», no bajo «Por caja»', async () => {
    await dibujar();
    const xCantidad = columnaDe('Cantidad');
    const xPorCaja = columnaDe('Por caja');
    expect(xCantidad, 'sin encabezado «Cantidad» esta prueba no mide nada').not.toBeNull();
    expect(xPorCaja).not.toBeNull();
    expect(xPorCaja!).toBeLessThan(xCantidad!);   // «Por caja» va antes que «Cantidad»
    // El renglón del pie: «Total de cajas» y su cifra (que además declara los renglones sin verificar).
    const cifra = trazos.find((t) => t.texto.startsWith('45 cj') && t.y === trazos.find((e) => e.texto === 'Total de cajas')!.y);
    expect(cifra, 'no se dibujó el total de cajas en el pie').toBeDefined();
    // ⛔ Se mide por DISTANCIA, no por «el texto más cercano»: en esa fila hay un solo texto además de la
    // etiqueta, así que «el más cercano» sería el mismo desde cualquier columna y no probaría nada. Si el
    // colSpan hubiera quedado en 3, la cifra caería bajo «Por caja» y esta distancia se invertiría.
    const centro = cifra!.x + cifra!.ancho / 2;
    expect(Math.abs(centro - xCantidad!), 'el total de cajas quedó bajo «Por caja», no bajo «Cantidad»')
      .toBeLessThan(Math.abs(centro - xPorCaja!));
  });

  it('⛔ el total en dinero sigue cayendo bajo «Importe», no bajo «Costo»', async () => {
    await dibujar();
    const xImporte = columnaDe('Importe sin impuestos');
    const xCosto = columnaDe('Costo sin impuestos');
    expect(xImporte, 'sin encabezado «Importe» esta prueba no mide nada').not.toBeNull();
    expect(xCosto).not.toBeNull();
    // El pie de dinero: la etiqueta ocupa todo menos la última columna, y el monto cae en ella. Si el
    // colSpan quedó corto, el monto aparece una columna antes — bajo «Costo».
    const montos = trazos.filter((t) => /^\$[\d,]+\.\d{2}$/.test(t.texto) && t.x > xCosto! - 40);
    expect(montos.length, 'no se dibujó ningún monto: esta prueba no mide nada').toBeGreaterThan(0);
    for (const m of montos) {
      const centro = m.x + m.ancho / 2;
      expect(Math.abs(centro - xImporte!), `el monto ${m.texto} no quedó en la columna de importes`)
        .toBeLessThan(Math.abs(centro - xCosto!));
    }
  });
});
