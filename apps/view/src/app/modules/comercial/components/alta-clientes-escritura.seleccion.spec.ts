import { TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { of } from 'rxjs';
import type { FijarEscrituraAltaBody, TableroEscrituraAlta } from '@megadulces/contracts';

import { AltaClientesService } from '../alta-clientes.service';
import { AltaClientesEscrituraComponent } from './alta-clientes-escritura.component';

/**
 * `[ALC.5.2]` **Una o varias sucursales en una sola petición**, y **«encendida» no es «escribe»**.
 *
 * Las dos cosas se midieron en la pantalla viva el 2026-12-02: sólo se podía cambiar de a una (nueve
 * interruptores, nueve viajes, nueve confirmaciones), y el panel publicaba *«9 de 9 sucursales
 * escriben»* con el concentrador caído, o sea cuando NINGUNA escribía.
 */
function fila(sucursal: string, encendida: boolean, editable = true) {
  return {
    sucursal, nombre: `Sucursal ${sucursal}`, encendida, tope_dia: 10, nota: null,
    actualizado_el: null, actualizado_por: null, conexion_ok: true, falta: null, altas_hoy: 0, editable,
  };
}

/** Qué cambiarle a una sucursal concreta (p. ej. dejarla encendida pero sin conexión). */
type Parches = Record<string, Partial<ReturnType<typeof fila>>>;

function tablero(concentradorOk: boolean, parches: Parches = {}): TableroEscrituraAlta {
  const con = (f: ReturnType<typeof fila>) => ({ ...f, ...(parches[f.sucursal] ?? {}) });
  return {
    migrada: true,
    puede_editar: true,
    concentrador: { servidor: 'SC', configurado: concentradorOk, motivo: concentradorOk ? null : 'Kepler no publica la dirección del concentrador' },
    zonas: [
      { zona: '10000', nombre: 'La Piedad', sucursales: [fila('01', true), fila('02', false), fila('03', false)].map(con) },
      { zona: '20000', nombre: 'Morelia', sucursales: [fila('07', false), fila('08', false, false)].map(con) },
    ],
  } as TableroEscrituraAlta;
}

async function montar(concentradorOk = true, parches: Parches = {}) {
  const enviados: FijarEscrituraAltaBody[] = [];
  const api = {
    tableroEscritura: () => of(tablero(concentradorOk, parches)),
    fijarEscritura: (b: FijarEscrituraAltaBody) => { enviados.push(b); return of(tablero(concentradorOk, parches)); },
  };
  await TestBed.configureTestingModule({
    imports: [AltaClientesEscrituraComponent],
    providers: [{ provide: AltaClientesService, useValue: api }, MessageService],
  }).compileComponents();
  const fix = TestBed.createComponent(AltaClientesEscrituraComponent);
  fix.componentRef.setInput('abierto', true);
  fix.detectChanges();
  return { cmp: fix.componentInstance, fix, enviados };
}

describe('[ALC.5.2] la escritura a Kepler: una o varias sucursales', () => {
  it('marca varias sucursales sueltas y las manda en UNA sola petición', async () => {
    const { cmp, enviados } = await montar();
    cmp.marcar('02', true);
    cmp.marcar('07', true);
    expect(cmp.nSel()).toBe(2);

    cmp.aplicarSeleccion(false); // apagar no pide confirmación: frenar nunca necesita permiso
    expect(enviados).toHaveLength(1);
    expect(enviados[0].sucursales).toEqual(['02', '07']);
    expect(enviados[0].encendida).toBe(false);
    // Y la selección se suelta al terminar: dejarla marcada invita a repetir el cambio sin querer.
    expect(cmp.nSel()).toBe(0);
  });

  it('la zona marca todas las suyas, y sólo las que se pueden tocar', async () => {
    const { cmp } = await montar();
    cmp.marcarZona('10000', true);
    expect(cmp.nSel()).toBe(3);
    expect(cmp.zonaMarcada('10000')).toBe(true);

    // En Morelia, «08» no es editable: la zona se da por marcada con sólo «07».
    cmp.marcarZona('20000', true);
    expect(cmp.marcada('07')).toBe(true);
    expect(cmp.marcada('08')).toBe(false);
    expect(cmp.zonaMarcada('20000')).toBe(true);

    cmp.marcarZona('10000', false);
    expect(cmp.zonaMarcada('10000')).toBe(false);
    expect(cmp.nSel()).toBe(1);
  });

  it('⛔ control negativo: sin nada marcado no se manda nada', async () => {
    const { cmp, enviados } = await montar();
    cmp.aplicarSeleccion(true);
    expect(enviados).toHaveLength(0);
  });

  it('destildar una sucursal deja de marcar su zona', async () => {
    const { cmp } = await montar();
    cmp.marcarZona('10000', true);
    cmp.marcar('02', false);
    expect(cmp.zonaMarcada('10000')).toBe(false);
    expect(cmp.nSel()).toBe(2);
  });

  /**
   * ⚠️ `[ALC.7.1b]` Estas dos pruebas decían lo contrario hasta el 2026-12-03: que sin concentrador
   * NINGUNA escribía. Se midió que `SC` no tiene dirección en Kepler y pasó a ser opcional, así que
   * atar la cifra a él diría «0 de 5» justo cuando las cinco sí escriben.
   */
  it('⛔ sin concentrador, las sucursales SÍ escriben: la cifra cuenta las suyas', async () => {
    const { cmp } = await montar(false);
    expect(cmp.encendidas()).toBe(1);
    expect(cmp.escriben()).toBe(1);
    const m = cmp.metricas()[0];
    expect(m.value).toBe('1 de 5');
    expect(m.tone).toBe('default');
    expect(m.sub).toBeUndefined();
    // Y el concentrador no se calla ni se pinta como falla: se dice, con su motivo.
    const sc = cmp.metricas()[2];
    expect(sc.value).toBe('No se escribe');
    expect(sc.tone).toBe('muted');
    expect(sc.sub).toContain('dirección');
  });

  it('⛔ una sucursal encendida cuya base NO contesta no escribe, y la cifra lo separa', async () => {
    const { cmp } = await montar(true, { '01': { conexion_ok: false, falta: 'Sin conexión a Kepler' } });
    expect(cmp.encendidas()).toBe(1); // sigue encendida…
    expect(cmp.escriben()).toBe(0); // …y no escribe
    const m = cmp.metricas()[0];
    expect(m.value).toBe('0 de 5');
    expect(m.tone).toBe('bad');
    expect(m.sub).toContain('no contesta');
  });

  it('CONTROL: con todo en pie, la encendida cuenta y no hay aviso', async () => {
    const { cmp } = await montar(true);
    expect(cmp.escriben()).toBe(1);
    const m = cmp.metricas()[0];
    expect(m.value).toBe('1 de 5');
    expect(m.tone).toBe('default');
    expect(m.sub).toBeUndefined();
    expect(cmp.metricas()[2].tone).toBe('ok');
  });
});
