import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Permission } from '@megadulces/platform-core';
import { FinanceBankModule } from '../finance-bank.module';
import { TarjetasEmpresaController } from './tarjetas-empresa.controller';
import { TarjetasEmpresaService } from './tarjetas-empresa.service';

/** `[CB.118]` Ver las tarjetas es ver Bancos; decir quién las trae, y leer los nombres de la nómina, es de quien confirma. */
const permisosDe = (m: keyof TarjetasEmpresaController): Permission[] => (Reflect.getMetadata('permissions', TarjetasEmpresaController.prototype[m] as object) ?? []) as Permission[];

describe('[CB.118] las tarjetas de la empresa', () => {
  it('ver pide sólo ver Bancos', () => expect(permisosDe('leer')).toEqual([Permission.FINANCE_BANK_VER]));
  it.each(['personas', 'asignar', 'baja'] as const)('⛔ `%s` pide la llave de confirmar', (m) => {
    expect(permisosDe(m)).toEqual([Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR]);
  });
  it('ninguna ruta queda sin permiso', () => {
    const rutas = Object.getOwnPropertyNames(TarjetasEmpresaController.prototype).filter((m) => m !== 'constructor' && Reflect.getMetadata('path', TarjetasEmpresaController.prototype[m as never]) !== undefined);
    expect(rutas.sort()).toEqual(['asignar', 'baja', 'leer', 'personas']);
    for (const m of rutas) expect(permisosDe(m as keyof TarjetasEmpresaController).length).toBe(1);
  });
  it('el módulo las provee, y el servicio pide sólo los dos globales (#414)', () => {
    expect(Reflect.getMetadata('controllers', FinanceBankModule)).toContain(TarjetasEmpresaController);
    expect(Reflect.getMetadata('providers', FinanceBankModule)).toContain(TarjetasEmpresaService);
    expect((Reflect.getMetadata('design:paramtypes', TarjetasEmpresaService) as { name: string }[]).map((x) => x.name)).toEqual(['TenantKnexService', 'TenantContextService']);
  });
  it('⛔ no escribe en Kepler: ni el servicio ni el repositorio traen un escritor', () => {
    for (const f of ['tarjetas-empresa.service.ts', 'compras-tarjeta.tarjetas.repo.ts', 'compras-tarjeta.asignaciones.ts']) {
      expect(readFileSync(join(__dirname, f), 'utf8')).not.toMatch(/SinkAdapter|EscritorService|INSERT INTO kepler|UPDATE kepler/i);
    }
  });
});
