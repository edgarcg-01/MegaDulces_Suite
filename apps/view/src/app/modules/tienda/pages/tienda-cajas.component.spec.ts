import { Component, forwardRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { Permission } from '../../../core/constants/permissions';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { CajaDeRutaComponent } from '../../almacen/components/caja-de-ruta.component';
import { StoreSocketService } from '../store-socket.service';
import { TiendaCajasComponent } from './tienda-cajas.component';

/** El panel real habla con Kepler: aquí sólo importa si se monta y si está abriendo. */
@Component({
  selector: 'app-caja-de-ruta', standalone: true, template: '<p>panel de la caja</p>',
  // la pantalla busca el panel por su clase: el doble se presenta con ese mismo token
  providers: [{ provide: CajaDeRutaComponent, useExisting: forwardRef(() => PanelFalso) }],
})
class PanelFalso { readonly abriendo = signal(false); }

/** `[MCP.71]` D-71.9: Cajas abiertas es donde se abre la caja de la ruta, sin darle el monitor a quien sólo abre. */
describe('[MCP.71] Cajas abiertas con la llave de abrir caja', () => {
  const openCajas = vi.fn();

  function montar(llaves: Permission[], admin = false) {
    openCajas.mockReset().mockReturnValue(of({
      cajas_abiertas: 0, cobrando_ahora: 0, open_cajas: [], cajeros_sin_sesion: [], generated_at: new Date().toISOString(),
    }));
    TestBed.configureTestingModule({
      imports: [TiendaCajasComponent],
      providers: [
        { provide: StoreSocketService, useValue: { openCajas } },
        { provide: AuthService, useValue: { user: () => ({ warehouse_code: '01' }) } },
        {
          provide: PermissionsService,
          useValue: {
            has: (k: Permission) => admin || llaves.includes(k),
            hasExplicit: (k: Permission) => llaves.includes(k),
          },
        },
      ],
    }).overrideComponent(TiendaCajasComponent, { remove: { imports: [CajaDeRutaComponent] }, add: { imports: [PanelFalso] } });
    const fx = TestBed.createComponent(TiendaCajasComponent);
    fx.detectChanges();
    return fx;
  }
  afterEach(() => TestBed.resetTestingModule());

  it('sólo con la llave de abrir: ve el panel y NO el monitor, que ni se pide', () => {
    const el = montar([Permission.PREVENTA_ABRIR_CAJA_KEPLER]).nativeElement as HTMLElement;
    expect(el.querySelector('app-caja-de-ruta')).not.toBeNull();
    expect(el.querySelector('p-table')).toBeNull();
    expect(el.textContent).not.toContain('Actualizar');
    expect(openCajas).not.toHaveBeenCalled();
  });

  it('NEGATIVA · sólo con el monitor: el monitor como siempre, sin panel', () => {
    const el = montar([Permission.STORE_LIVE_VER]).nativeElement as HTMLElement;
    expect(el.querySelector('app-caja-de-ruta')).toBeNull();
    expect(el.querySelector('p-table')).not.toBeNull();
    expect(openCajas).toHaveBeenCalledTimes(1);
  });

  it('NEGATIVA · el administrador ve el monitor, pero el panel pide la llave explícita', () => {
    const el = montar([], true).nativeElement as HTMLElement;
    expect(el.querySelector('p-table')).not.toBeNull();
    expect(el.querySelector('app-caja-de-ruta')).toBeNull();
  });

  it('con las dos llaves: el panel va arriba del monitor', () => {
    const el = montar([Permission.STORE_LIVE_VER, Permission.PREVENTA_ABRIR_CAJA_KEPLER]).nativeElement as HTMLElement;
    const panel = el.querySelector('app-caja-de-ruta') as Element;
    const tabla = el.querySelector('p-table') as Element;
    expect(panel.compareDocumentPosition(tabla) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('salir a media apertura pide confirmar; sin abrir, no', () => {
    const fx = montar([Permission.PREVENTA_ABRIR_CAJA_KEPLER]);
    const c = fx.componentInstance;
    expect(c.hasUnsavedChanges()).toBe(false);
    (fx.debugElement.query((d) => d.name === 'app-caja-de-ruta').componentInstance as PanelFalso).abriendo.set(true);
    expect(c.hasUnsavedChanges()).toBe(true);
    expect(c.mensajeDeSalida()).toContain('Se está abriendo la caja en Kepler');
  });
});
