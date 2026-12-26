import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MiAutorizacion } from '@megadulces/contracts/pos/autorizacion-caja';
import { AuthService } from '../../../core/services/auth.service';
import { TelefonoAutorizaService, type LlaveLocal } from '../caja-libro/telefono-autoriza';
import { TiendaAutorizarComponent } from './tienda-autorizar.component';

/** `[PDV.QR]` La pantalla del teléfono: qué se ve en cada estado. El código y su firma los prueba `autorizacion-caja.spec.ts`. */
const LOCAL = { username: 'ANA', nombre: 'Ana Ruiz', key_code: 'AAAAAAAAAA', privada: {} as CryptoKey, desfase_ms: 0 } satisfies LlaveLocal;
const mia = (o: Partial<MiAutorizacion> = {}): MiAutorizacion => ({
  username: 'ANA', nombre: 'Ana Ruiz', telefono: { key_code: 'AAAAAAAAAA', label: 'iPhone', registrado_at: '2026-12-23T18:00:00.000Z' },
  pin_desde: null, generated_at: new Date().toISOString(), data_as_of: new Date().toISOString(), ...o,
});
let fx: ComponentFixture<TiendaAutorizarComponent>;
const texto = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
const boton = (t: string) => [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === t);
async function pinta() { for (let i = 0; i < 3; i++) { fx.detectChanges(); await fx.whenStable(); } }

async function abrir(o: { local?: LlaveLocal | null; mia?: MiAutorizacion | Error; soportado?: boolean }) {
  const tel = {
    soportado: () => o.soportado ?? true, leer: vi.fn(async () => o.local ?? null), guardar: vi.fn(async () => undefined), borrar: vi.fn(async () => undefined),
    mia: vi.fn(async () => { if (o.mia instanceof Error || o.mia instanceof HttpErrorResponse) throw o.mia; return o.mia ?? mia(); }),
    registrar: vi.fn(async () => ({ mia: mia(), llave: LOCAL })), pin: vi.fn(async () => mia({ pin_desde: '2026-12-23T18:00:00.000Z' })), quitar: vi.fn(async () => mia({ telefono: null })),
  };
  TestBed.configureTestingModule({
    imports: [TiendaAutorizarComponent],
    providers: [{ provide: TelefonoAutorizaService, useValue: tel }, { provide: AuthService, useValue: { user: () => ({ username: 'ana' }) } }],
  });
  fx = TestBed.createComponent(TiendaAutorizarComponent);
  document.body.appendChild(fx.nativeElement);
  await pinta();
  return tel;
}
afterEach(() => { fx?.destroy(); TestBed.resetTestingModule(); document.body.innerHTML = ''; });

describe('[PDV.QR] Autorizar en caja, en el teléfono', () => {
  it('con el teléfono registrado abre en el código, con el nombre de quien autoriza', async () => {
    await abrir({ local: LOCAL });
    expect(texto()).toContain('Ana Ruiz');
    expect(document.querySelector('.au-qr')).not.toBeNull();
    expect(boton('Usar este teléfono')).toBeUndefined();
  });

  it('sin señal, el teléfono ya registrado sigue mostrando su código', async () => {
    await abrir({ local: LOCAL, mia: new HttpErrorResponse({ status: 0 }) as unknown as Error });
    expect(document.querySelector('.au-qr')).not.toBeNull();
    expect(boton('Reintentar')).toBeUndefined();
  });

  it('NEGATIVA: si registró otro equipo, este código ya no se muestra y lo dice', async () => {
    await abrir({ local: LOCAL, mia: mia({ telefono: { key_code: 'BBBBBBBBBB', label: 'Teléfono Android', registrado_at: '2026-12-23T18:00:00.000Z' } }) });
    expect(document.querySelector('.au-qr')).toBeNull();
    expect(texto()).toContain('Hoy autorizas con otro equipo: Teléfono Android');
    expect(texto()).toContain('el otro deja de servir');
  });

  it('sin registrar, un solo botón lo registra y queda el código en pantalla', async () => {
    const tel = await abrir({ mia: mia({ telefono: null }) });
    boton('Usar este teléfono')!.click();
    await pinta();
    expect(tel.registrar).toHaveBeenCalledWith('ANA');
    expect(document.querySelector('.au-qr')).not.toBeNull();
    expect(texto()).toContain('ya autorizas con este teléfono');
  });

  it('el PIN sólo deja números, seis, y no se manda incompleto', async () => {
    const tel = await abrir({ local: LOCAL });
    boton('Crear PIN')!.click();
    await pinta();
    expect(fx.componentInstance.soloNumeros('48a29-157')).toBe('482915');
    fx.componentInstance.pin.set('4829');
    await fx.componentInstance.guardarPin();
    expect(tel.pin).not.toHaveBeenCalled();
    fx.componentInstance.pin.set('482915');
    await fx.componentInstance.guardarPin();
    await pinta();
    expect(tel.pin).toHaveBeenCalledWith('482915');
    expect(texto()).toContain('PIN guardado.');
  });

  it('a los dos minutos el código se quita y un toque lo regresa', async () => {
    await abrir({ local: LOCAL });
    const c = fx.componentInstance as unknown as { desde: { set(v: number): void }; pulso(): void };
    c.desde.set(Date.now() - 121_000);
    c.pulso();
    await pinta();
    expect(document.querySelector('.au-qr')).toBeNull();
    boton('Mostrar código')!.click();
    await pinta();
    expect(document.querySelector('.au-qr')).not.toBeNull();
  });
});
