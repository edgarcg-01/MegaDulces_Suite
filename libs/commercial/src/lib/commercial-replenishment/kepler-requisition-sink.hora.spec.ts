import * as fs from 'node:fs';
import * as path from 'node:path';

import { SQL_ENCABEZADO_CAPTURA, horaMx } from './kepler-requisition-sink.adapter';

/**
 * `[KR.18]` La hora del ticket (`kdm1.c62`) de lo que la Suite escribe en Kepler es la de México al escribirlo, no la de
 * la plantilla. Caso que la creó (2026-12-18): traspasos escritos a las 00:10 decían «22:10» (Morelia Abastos) y
 * «15:52» (CEDIS) en el Tablero de pedidos, que lee `c62`, y aparecían en el futuro («hace 0 min»).
 *
 * Los testigos no salen de este archivo: el escritor del pedido de Telemarketing (`kepler-pedido-tlmk-sink`) ya escribe
 * `c62` y `c69` con el mismo parámetro en prod, y el Tablero toma su hora de `c62`.
 */
const LIB = path.resolve(__dirname, '..');
const leer = (rel: string) => fs.readFileSync(path.join(LIB, rel), 'utf8');

describe('[KR.18] la hora del ticket que escribe la Suite', () => {
  it('⭐ el encabezado fija c62 con la misma hora que c69 ($2), no la deja de la plantilla', () => {
    expect(SQL_ENCABEZADO_CAPTURA).toMatch(/\bc62 = \$2\b/);
    expect(SQL_ENCABEZADO_CAPTURA).toMatch(/\bc69 = \$2\b/);
  });

  it('NEGATIVA: sin c62, la hora del ticket se queda con la de la plantilla', () => {
    const sinC62 = SQL_ENCABEZADO_CAPTURA.replace(/c62 = \$2, /, '');
    expect(sinC62).not.toMatch(/\bc62\b/);
    expect(/\bc62 = \$2\b/.test(sinC62)).toBe(false);
  });

  it('testigo: Telemarketing escribe c62 y c69 con un solo parámetro en el mismo U-D-40', () => {
    expect(leer('commercial-quotes/kepler-pedido-tlmk-sink.adapter.ts')).toMatch(/c62 = \$(\d+), c69 = \$\1\b/);
  });

  it('testigo: el Tablero de pedidos y la lista del surtidor toman la hora de c62', () => {
    expect(leer('warehouse-orders/warehouse-orders.service.ts')).toMatch(/btrim\(h\.c62::text\), ''\)\s+AS hora/);
    expect(leer('commercial-picking/lista-surtidor.ts')).toMatch(/btrim\(h\.c62::text\), ''\)\s+AS hora/);
  });

  it('la hora es la de México: 06:10 UTC del 18-dic son las 00:10 (UTC−6 en diciembre)', () => {
    expect(horaMx(new Date('2026-12-18T06:10:00Z'))).toBe('00:10');
    expect(horaMx(new Date('2026-12-18T04:10:00Z'))).toBe('22:10');
  });
});
