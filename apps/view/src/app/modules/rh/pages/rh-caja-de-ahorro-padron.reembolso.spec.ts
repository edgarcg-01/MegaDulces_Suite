import { TestBed } from '@angular/core/testing';
import { ConfirmationService, MessageService } from 'primeng/api';
import { of } from 'rxjs';
import type { LibroDeCajaDeAhorroHttp, PadronDelFondoHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroPadronComponent } from './rh-caja-de-ahorro-padron.component';

/**
 * `[CAH.1.4f]` — **La deuda del fondo con la empresa, en «Registrado en la Suite».**
 *
 * ⛔ «Enviado al banco» tiene que decir lo que SALIÓ del banco: con un envío que descontó la deuda del
 * fondo, el fondo recibió más de lo que salió. Y la deuda que queda se dice, porque se descuenta del
 * siguiente envío.
 */
const ok = { cuadra: true, diferenciaMinor: '0', explicacion: 'x' } as const;
const libro = (x: Partial<LibroDeCajaDeAhorroHttp> = {}): LibroDeCajaDeAhorroHttp => ({
  personas: [], ahorradoMinor: '50000', abonadoAlPrestamoMinor: '0',
  retenidoNoEnviadoMinor: '0', asientosVivos: 2, semanasRegistradas: 1, ultimaSemana: '2027-01-02',
  controles: { cuentasContraAsientos: ok, sumaCero: ok, reciboContraLibro: ok },
  envioAlBancoRegistrado: true, enviadoAlFondoMinor: '50000', reembolsadoMinor: '20000', deudaDelFondoMinor: '15000',
  adeudoDePrestamoMedido: false, ...x,
});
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

describe('[CAH.1.4f] la deuda del fondo en el libro de Socios', () => {
  it('⭐ «Enviado al banco» es lo que salió; lo descontado y la deuda que queda, aparte', async () => {
    const texto = await montar(libro());
    expect(texto()).toMatch(/Enviado al banco\s*\$300\.00/);
    expect(texto()).toMatch(/Descontado de la deuda del fondo\s*\$200\.00/);
    expect(texto()).toContain('El fondo le debe a la empresa $150.00 por préstamos que ella adelantó');
  });

  it('sin descuento ni deuda, no aparecen líneas en cero', async () => {
    const texto = await montar(libro({ reembolsadoMinor: '0', deudaDelFondoMinor: '0' }));
    expect(texto()).toMatch(/Enviado al banco\s*\$500\.00/);
    expect(texto()).not.toContain('Descontado de la deuda del fondo');
    expect(texto()).not.toContain('El fondo le debe a la empresa');
  });
});
