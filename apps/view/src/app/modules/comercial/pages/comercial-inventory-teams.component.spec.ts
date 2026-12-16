import { readFileSync } from 'fs';
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'path';

/**
 * `[ICR.T0]` — **«Equipos por pasillo» ya no reparte nada, y la pantalla lo dice.**
 *
 * El reparto del conteo lo hace la cola de anaqueles (`[ICR.M8b]`); el servidor responde 409 a
 * «generar» y «aplicar» por rack. Una pantalla que siguiera ofreciendo esos botones prometería
 * una acción que siempre falla, y su enlace a `/almacen/inventory/aisles` mandaba al catálogo
 * muerto. Lo que queda: el aviso y UN toque a la supervisión del folio.
 */
const fuente = readFileSync(join(__dirname, 'comercial-inventory-teams.component.ts'), 'utf8');
const plantilla = tramoDe(fuente, 'template: `', 'styles: [');

describe('ICR.T0 · la pantalla de equipos ya no reparte', () => {
  it('CONTROL: el instrumento encuentra la plantilla (no mide un texto vacío)', () => {
    expect(plantilla.length).toBeGreaterThan(200);
    expect(plantilla).toContain('<h1>');
  });

  it('⛔ no ofrece repartir: ni auto-generar, ni aplicar a un pasillo, ni las llamadas que lo hacían', () => {
    expect(fuente).not.toContain('inventoryGenerateTeams');
    expect(fuente).not.toContain('inventorySetAisleTeams');
    expect(plantilla).not.toMatch(/Auto-generar|Aplicar a este pasillo/);
  });

  it('⛔ no dice «Equipos por pasillo» ni «1 supervisor por pasillo»', () => {
    expect(plantilla).not.toContain('Equipos por pasillo');
    expect(plantilla).not.toMatch(/supervisor por pasillo/i);
  });

  it('⛔ no enlaza al catálogo muerto de pasillos', () => {
    expect(fuente).not.toContain('/almacen/inventory/aisles');
  });

  it('dice quién reparte y DÓNDE se agregan personas, y lleva ahí en UN toque', () => {
    expect(plantilla).toContain('cola de anaqueles');
    expect(plantilla).toContain('«Asignar»');
    // La lista de folios pide ASIGNAR o SUPERVISAR: quien llega acá (ASIGNAR) siempre puede entrar.
    expect(plantilla).toContain(`[routerLink]="['/almacen/inventory/sessions']"`);
  });

  it('⛔ no es un callejón: la supervisión (que pide SUPERVISAR) sólo se ofrece a quien la tiene', () => {
    const i = plantilla.indexOf(`[routerLink]="['/almacen/inventory/sessions', countId]"`);
    expect(i).toBeGreaterThan(0);
    const antes = plantilla.slice(0, i);
    expect(antes.lastIndexOf('@if (puedeSupervisar())')).toBeGreaterThan(antes.lastIndexOf('}'));
    expect(fuente).toContain('Permission.COMMERCIAL_INVENTORY_SUPERVISAR');
  });
});
