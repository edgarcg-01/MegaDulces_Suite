import { readFileSync } from 'node:fs';
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { hayCambios, huellaDeFormulario } from './logistica-fleet.logic';

/**
 * `[FCO.R.3]` **Flotilla › Nueva unidad: lo tecleado no se tira sin preguntar, y el alta sale UNA vez.**
 *
 * Línea base medida el 2026-12-05 (prueba visual antes del arreglo): Esc, la X y «Cancelar» cerraban con la
 * placa tecleada y la perdían, 3 de 3; dos clics en el mismo cuadro mandaban dos altas (la 2ª volvía como
 * «Ya existe vehicle con placa»).
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const NUEVA = { plate: '', brand: '', model: '', year: null, capacity_boxes: null, capacity_kg: null, fuel_efficiency_km_l: null, status: 'disponible', notes: '' };

describe('hayCambios — contra cómo se abrió la ventana', () => {
  const h = huellaDeFormulario(NUEVA);
  it('recién abierta, no hay cambios', () => {
    expect(hayCambios(h, { ...NUEVA })).toBe(false);
  });
  it('una placa tecleada es un cambio', () => {
    expect(hayCambios(h, { ...NUEVA, plate: 'ABC-1234' })).toBe(true);
  });
  it('un número o el estado también', () => {
    expect(hayCambios(h, { ...NUEVA, capacity_boxes: 500 })).toBe(true);
    expect(hayCambios(h, { ...NUEVA, status: 'mantenimiento' })).toBe(true);
  });
  it('teclear y borrar NO es un cambio; espacios sueltos tampoco', () => {
    expect(hayCambios(h, { ...NUEVA, plate: '' })).toBe(false);
    expect(hayCambios(h, { ...NUEVA, notes: '   ' })).toBe(false);
    expect(hayCambios(h, { ...NUEVA, brand: undefined })).toBe(false);
  });
  it('«Editar» sin tocar nada no es un cambio; tocarlo, sí', () => {
    const unidad = { ...NUEVA, plate: 'PRU-0001', brand: 'ISUZU', year: 2020 };
    const he = huellaDeFormulario(unidad);
    expect(hayCambios(he, { ...unidad })).toBe(false);
    expect(hayCambios(he, { ...unidad, year: 2021 })).toBe(true);
  });
  it('el orden de las claves no importa', () => {
    expect(huellaDeFormulario({ a: 1, b: 'x' })).toBe(huellaDeFormulario({ b: 'x', a: 1 }));
  });
});

describe('la ventana de la unidad (fuente)', () => {
  const src = readFileSync(join(__dirname, 'logistica-fleet.component.ts'), 'utf8');
  const ventana = tramoDe(src, '<!-- Vehicle dialog -->', '<!-- Driver dialog -->');

  it('con algo tecleado o guardando, la X y Esc no la cierran', () => {
    expect(ventana).toMatch(/\[closable\]="!vTrabado\(\)"/);
    expect(ventana).toMatch(/\[closeOnEscape\]="!vTrabado\(\)"/);
    expect(src).toMatch(/vTrabado = computed\(\(\) => this\.vSucio\(\) \|\| this\.savingV\(\)\)/);
  });
  it('«Cancelar» es el de [LE.6.34], que pregunta antes de tirar lo tecleado', () => {
    expect(ventana).toMatch(/<app-descartar-cambios [^>]*\[sucio\]="vSucio\(\)"/);
    expect(ventana).not.toMatch(/\(click\)="vDialog = false"/);
  });
  it('guardar ignora el segundo clic mientras guarda', () => {
    expect(src).toMatch(/saveVehicle\(\) \{[^}]*if \(this\.vForm\.invalid \|\| this\.savingV\(\)\) return;/);
  });
  it('la huella se toma al abrir, después de llenar el formulario', () => {
    expect(src).toMatch(/private abrirVehiculo\(\) \{\s*this\.vHuella = huellaDeFormulario\(this\.vForm\.getRawValue\(\)\);/);
  });
});
