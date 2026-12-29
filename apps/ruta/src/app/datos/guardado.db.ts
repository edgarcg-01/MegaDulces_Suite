import Dexie, { type Table } from 'dexie';
import { Injectable } from '@angular/core';
import type { GuardaDePrecios } from '@megadulces/ui-web/campo';

interface Guardado { id: string; tipo: 'precios' | 'clientes'; datos: unknown; ultima_sincronizacion: string }

/**
 * [RD.CAJA.9] Lo que la app guarda para trabajar sin señal: precios y clientes. No es el libro de ventas, que tiene su propia
 * base (`md-caja-libro`): esto se puede volver a bajar; el libro, no.
 */
@Injectable({ providedIn: 'root' })
export class GuardadoDb extends Dexie implements GuardaDePrecios {
  private readonly guardado!: Table<Guardado, string>;

  constructor() { super('ruta-directa'); this.version(1).stores({ guardado: 'id, tipo' }); }

  async guardarCopiaPrecios(sucursal: string, datos: unknown): Promise<void> { await this.poner('precios', sucursal, datos); }
  async getCopiaPrecios(sucursal: string): Promise<Guardado | undefined> { return this.guardado.get('precios:' + sucursal); }
  async ultimaCopiaPrecios(): Promise<Guardado | undefined> {
    const g = (await this.guardado.where('tipo').equals('precios').toArray()).sort((a, b) => b.ultima_sincronizacion.localeCompare(a.ultima_sincronizacion))[0];
    // El prefijo con el que `CopiaDePrecios` lee de qué sucursal es.
    return g && { ...g, id: g.id.replace(/^precios:/, 'verificador-precios:') };
  }

  async guardarClientes(de: string, datos: unknown): Promise<void> { await this.poner('clientes', de, datos); }
  async getClientes(de: string): Promise<unknown> { return (await this.guardado.get('clientes:' + de))?.datos; }

  private async poner(tipo: Guardado['tipo'], de: string, datos: unknown): Promise<void> {
    await this.guardado.put({ id: tipo + ':' + de, tipo, datos, ultima_sincronizacion: new Date().toISOString() });
  }
}
