import { TestBed } from '@angular/core/testing';
import { ConfirmationService, MessageService } from 'primeng/api';
import { of } from 'rxjs';
import type { LibroDeCajaDeAhorroHttp, PadronDelFondoHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroPadronComponent } from './rh-caja-de-ahorro-padron.component';

/**
 * `[CAH.1.1b]` R2 — **«Enviado al banco» en Socios.**
 *
 * Con un envío registrado, lo enviado se muestra medido y lo retenido pasa a decirse «sin enviar»,
 * porque eso es lo que la cifra es (lo retenido menos lo enviado). Sin envío registrado sigue
 * «Sin dato»: lo cubre `rh-caja-de-ahorro-padron.libro.spec.ts`.
 */
const ok = { cuadra: true, diferenciaMinor: '0', explicacion: 'x' } as const;
const libro = (x: Partial<LibroDeCajaDeAhorroHttp> = {}): LibroDeCajaDeAhorroHttp => ({
  personas: [], ahorradoMinor: '35000', abonadoAlPrestamoMinor: '5050',
  retenidoNoEnviadoMinor: '5050', asientosVivos: 4, semanasRegistradas: 1, ultimaSemana: '2026-12-05',
  controles: { cuentasContraAsientos: ok, sumaCero: ok, reciboContraLibro: ok },
  envioAlBancoRegistrado: true, enviadoAlFondoMinor: '35000', adeudoDePrestamoMedido: false, ...x,
});
// Con un socio: sin socios, la pantalla muestra el vacío y no la sección del libro.
const padron: PadronDelFondoHttp = {
  socios: [{ employeeCode: 'E100', nombre: 'Ana Ruiz', memberNo: 7, joinedOn: '2026-01-03', leftOn: null, leftReason: null,
    estado: 'activo', motivoDelEstado: null, cuotaMinor: '35000', cuotaDesde: '2026-01-03', autoridad: 'Dirección' }],
  activos: 1, suspendidos: 0, dadosDeBaja: 0, descuentanSinSerSocios: 0, ventana: null, porInscribir: [],
};

async function montar(l: LibroDeCajaDeAhorroHttp) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroPadronComponent],
    providers: [
      { provide: CajaDeAhorroService, useValue: { padron: () => of(padron), verLibro: () => of(l), verLibroDelAhorrador: () => of(null) } },
      { provide: PermissionsService, useValue: { has: () => false } },
    ],
  });
  TestBed.overrideComponent(RhCajaDeAhorroPadronComponent, { set: { providers: [ConfirmationService, MessageService] } });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroPadronComponent);
  fix.detectChanges(); await fix.whenStable(); fix.detectChanges();
  return () => (fix.nativeElement as HTMLElement).textContent ?? '';
}

describe('[CAH.1.1b] «Enviado al banco» en Socios', () => {
  it('⭐ con un envío registrado: lo enviado, medido, y lo retenido «sin enviar»', async () => {
    const texto = await montar(libro());
    expect(texto()).toMatch(/Enviado al banco\s*\$350\.00/);
    expect(texto()).toMatch(/Retenido sin enviar\s*\$50\.50/);
    expect(texto()).not.toContain('Retenido de nómina');
    expect(texto()).not.toMatch(/Enviado al banco\s*Sin dato/);
  });

  it('sin envío registrado no se inventa un cero: «Sin dato», y lo retenido es retenido', async () => {
    const texto = await montar(libro({ envioAlBancoRegistrado: false, enviadoAlFondoMinor: '0', retenidoNoEnviadoMinor: '40050' }));
    expect(texto()).toMatch(/Enviado al banco\s*Sin dato/);
    expect(texto()).toMatch(/Retenido de nómina\s*\$400\.50/);
    expect(texto()).not.toContain('Retenido sin enviar');
  });
});
