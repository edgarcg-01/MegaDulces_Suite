import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type { DepositoPorIdentificarDto, DepositosPorIdentificarDto, HuecoDelEstadoDeCuentaDto } from '@megadulces/contracts';

import { PermissionsService } from '../../../../core/services/permissions.service';
import { cuentasConHueco } from './depositos.ui';
import { FinanzasDepositosPorIdentificarComponent } from './finanzas-depositos-por-identificar.component';

/**
 * `[CSU.51]` R1.1 — Con un día en medio sin subir, la bandeja no dice «no te falta ninguno» a secas: dice a qué cuenta le
 * faltan movimientos y de qué días. Cuentas y cifras inventadas.
 */
const hueco = (cuenta: string, desde: string, hasta = desde, banco = 'Banamex'): HuecoDelEstadoDeCuentaDto => ({ banco, cuenta, desde, hasta });

describe('[CSU.51] R1.1 la frase de los días que faltan', () => {
  it('nombra la cuenta y los días; dos de la misma cuenta no la repiten; del resto, cuántos días', () => {
    expect([
      [],
      [hueco('9999', '2026-12-08')],
      [hueco('9999', '2026-12-08'), hueco('9999', '2026-12-10', '2026-12-11')],
      [hueco('9999', '2026-12-08'), hueco('1111', '2026-12-03', '2026-12-04', 'BBVA')],
      [hueco('9999', '2026-12-08'), hueco('1111', '2026-12-09', '2026-12-09', 'BBVA'), hueco('2222', '2026-12-10', '2026-12-12', 'BBVA')],
      [hueco('9999', '2026-12-08'), hueco('9999', '2026-12-09'), hueco('9999', '2026-12-11')],
    ].map((xs) => cuentasConHueco(xs))).toEqual([
      '',
      'Al estado de cuenta de Banamex 9999 le faltan movimientos del martes 8 de diciembre.',
      'Al estado de cuenta de Banamex 9999 le faltan movimientos del martes 8 de diciembre y del 10 al 11 de diciembre.',
      'Al estado de cuenta de Banamex 9999 le faltan movimientos del martes 8 de diciembre y al de BBVA 1111, del 3 al 4 de diciembre.',
      'Al estado de cuenta de Banamex 9999 le faltan movimientos del martes 8 de diciembre, al de BBVA 1111, del miércoles 9 de diciembre, y faltan movimientos de otros 3 días.',
      'Al estado de cuenta de Banamex 9999 le faltan movimientos del martes 8 de diciembre, del miércoles 9 de diciembre, y faltan movimientos de otro día.',
    ]);
    expect(cuentasConHueco(undefined)).toBe('');
  });
});

const deposito = (x: Partial<DepositoPorIdentificarDto> = {}): DepositoPorIdentificarDto => ({
  id: 'a', banco: 'BBVA', cuenta: '1111', fecha: '2026-12-09', importe: 100, como_entro: 'Efectivo en ventanilla', referencia: '1', dice: null, texto: '', cola: 'tiendas',
  puede_ser_de_otro: false, pista: null, pasado: null, ...x,
});
const lista = (x: Partial<DepositosPorIdentificarDto> = {}): DepositosPorIdentificarDto => ({
  desde: '2026-12-01', hasta: '2026-12-17', descarga_hasta: '2026-12-16', atrasadas: [], colas: [{ cola: 'tiendas', faltan: 0 }], cola: 'tiendas', depositos: [],
  solos: 40, por_persona: 5, sucursales: ['03', '06'], ultimos: [], ...x,
});

function respuesta(datos: DepositosPorIdentificarDto) {
  TestBed.configureTestingModule({
    imports: [FinanzasDepositosPorIdentificarComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } }],
  });
  TestBed.inject(PermissionsService).load({ FINANCE_BANK_IDENTIFICAR_TIENDAS: true }, 'finanzas');
  const f = TestBed.createComponent(FinanzasDepositosPorIdentificarComponent);
  f.detectChanges();
  TestBed.inject(HttpTestingController).expectOne((r) => r.method === 'GET' && r.url.endsWith('/finance/bank/deposit-identification')).flush(datos);
  f.detectChanges();
  return { r: f.componentInstance.respuesta(), texto: ((f.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ') };
}

describe('[CSU.51] R1.1 la respuesta de arriba con un día en medio sin subir', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('sin pendientes no dice «no te falta ninguno» a secas, y dice a qué cuenta le faltan movimientos', () => {
    const { r, texto } = respuesta(lista({ huecos: [hueco('9999', '2026-12-08')] }));
    expect(r).toEqual({
      titulo: 'No te falta ninguno de los que ya están aquí',
      detalle: 'Los 45 que llegaron del 1 al 16 de diciembre ya están identificados. Al estado de cuenta de Banamex 9999 le faltan movimientos del martes 8 de diciembre.',
    });
    expect(texto).toContain('Banamex 9999 le faltan movimientos del martes 8 de diciembre');
  });

  it('con pendientes y una cuenta atrasada, van las dos frases: primero el hueco', () => {
    const { r } = respuesta(lista({ depositos: [deposito()], huecos: [hueco('9999', '2026-12-08')], atrasadas: [{ banco: 'BBVA', cuenta: '2222', hasta: '2026-12-11' }] }));
    expect(r?.detalle).toMatch(/identificados\. Al estado de cuenta de Banamex 9999 le faltan movimientos del martes 8 de diciembre\. El estado de cuenta de BBVA 2222 llega al 11 de diciembre\.$/);
  });

  it('sin huecos, o con un servidor que todavía no los manda, dice lo mismo que antes', () => {
    expect(respuesta(lista({ huecos: [] })).r).toEqual({ titulo: 'No te falta ninguno', detalle: 'Los 45 que llegaron del 1 al 16 de diciembre ya están identificados.' });
    TestBed.resetTestingModule();
    expect(respuesta(lista()).r?.titulo).toBe('No te falta ninguno');
  });
});
