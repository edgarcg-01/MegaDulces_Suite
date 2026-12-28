import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * `[ICR.8E.35]` En la red de la sucursal la Suite se abre por `http://`, y ahí `crypto.randomUUID` no existe: el botón
 * «Agregar» del supervisor tronaba al tocarlo (visto en producción el 2026-12-28). Lo que manda llave usa `uuidV4`.
 */
const directas = (texto: string) => texto.split('\n').filter((l) => /\bcrypto(?:\.|\?\.)randomUUID\(/.test(l) && !/^\s*(\*|\/\/)/.test(l));

const MODULOS = join(__dirname, '..', '..');
const archivos = (dir: string, re: RegExp) => readdirSync(join(MODULOS, dir)).filter((f) => re.test(f) && !f.endsWith('.spec.ts')).map((f) => join(MODULOS, dir, f));

describe('[ICR.8E.35] las pantallas del inventario funcionan sin https', () => {
  const lista = [
    ...archivos('comercial/pages', /^(comercial-inventory|conteo-|recuento-|recontar-).*\.ts$/),
    ...archivos('comercial/components', /^inventory-.*\.ts$/),
    ...archivos('almacen/pages', /^salidas-de-bodega.*\.ts$/),
  ];

  it('ninguna pide la llave directo al navegador', () => {
    expect(lista.length).toBeGreaterThan(30);
    expect(lista.flatMap((f) => directas(readFileSync(f, 'utf8')).map((l) => `${f}: ${l.trim()}`))).toEqual([]);
  });

  it('CONTROL: el buscador sí reconoce la llamada directa', () => {
    expect(directas('  envio: crypto.randomUUID(),')).toHaveLength(1);
    expect(directas(' * `crypto.randomUUID()` no existe')).toHaveLength(0);
  });
});
