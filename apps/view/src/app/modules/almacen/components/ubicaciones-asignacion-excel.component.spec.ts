import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { BulkAssignmentsPreview } from '@megadulces/contracts';
import { UbicacionesAsignacionExcelComponent } from './ubicaciones-asignacion-excel.component';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';

/**
 * `[UB.3]` Asignar desde Excel: lo que el subtítulo afirma del archivo ABIERTO.
 *
 * Un conteo que sobrevive al archivo que lo produjo es un rótulo que miente (ADR-056): dice
 * «5 vacíos ignorados» de un archivo que ya no está cargado, junto al nombre del nuevo.
 */
const WH = { id: 'w-ph', code: '01', name: 'Padre Hidalgo' };

const PREVIA: BulkAssignmentsPreview = {
  warehouse: WH,
  total: 1,
  conteo: { nueva: 1, cambia: 0, igual: 0, repetida: 0, error: 0 },
  filas: [],
  truncado: false,
} as unknown as BulkAssignmentsPreview;

/**
 * Un .csv de verdad, leído por el MISMO camino que usa la pantalla (`decodificarCsv` + `csvATabla`).
 * ⚠️ No se usa `new File(...)`: el `File` de jsdom no trae `arrayBuffer()`, y entonces `onArchivo`
 * caía al `catch` y el control daba 0 vacíos sin que nada estuviera mal en el código auditado.
 */
function csv(texto: string, nombre: string): File {
  const bytes = new TextEncoder().encode(texto);
  return { name: nombre, arrayBuffer: async () => bytes.buffer } as unknown as File;
}

const CON_DOS_VACIOS = 'Clave,Presentación,Ubicación,Papel\n70243,caja,BA053,surtido\n,,,\n,,,\n';
const SIN_VACIOS = 'Clave,Presentación,Ubicación,Papel\n70243,caja,BA053,surtido\n';

function montar() {
  const api = {
    assignmentsPreview: vi.fn(() => of(PREVIA)),
    assignmentsApply: vi.fn(() => of({ creadas: 1, actualizadas: 0, omitidas: 0 })),
  };
  TestBed.configureTestingModule({
    imports: [UbicacionesAsignacionExcelComponent],
    providers: [{ provide: AlmacenUbicacionesCatalogoService, useValue: api }],
  });
  const fix = TestBed.createComponent(UbicacionesAsignacionExcelComponent);
  fix.componentRef.setInput('warehouse', WH);
  fix.detectChanges();
  const cmp = fix.componentInstance;
  const abrir = async (f: File) => {
    await cmp.onArchivo({ target: { files: [f], value: '' } } as unknown as Event);
    await fix.whenStable();
    for (let i = 0; i < 6; i++) await Promise.resolve();
    fix.detectChanges();
  };
  const texto = () => (fix.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
  return { fix, cmp, api, abrir, texto };
}

describe('[UB.3] Asignar desde Excel · el subtítulo habla del archivo que está cargado', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('CONTROL: un archivo con 2 renglones vacíos los cuenta y lo dice', async () => {
    const { cmp, abrir, texto } = montar();
    await abrir(csv(CON_DOS_VACIOS, 'lote-1.csv'));
    expect(cmp.filas().length).toBe(1);
    expect(cmp.vacias()).toBe(2);
    expect(texto()).toContain('2 vacíos ignorados');
  });

  // ⚠️ Este NO es el canario: un archivo que SÍ se lee vuelve a escribir `vacias` y taparía la fuga.
  // Queda como control de que el arreglo no rompe el camino sano. El canario es el de abajo.
  it('CONTROL: otro archivo legible reporta SUS propios vacíos, no los del anterior', async () => {
    const { cmp, abrir, texto } = montar();
    await abrir(csv(CON_DOS_VACIOS, 'lote-1.csv'));
    expect(cmp.vacias()).toBe(2);

    await abrir(csv(SIN_VACIOS, 'lote-2.csv'));
    expect(cmp.vacias()).toBe(0);
    expect(texto()).toContain('lote-2.csv');
    expect(texto()).not.toContain('vacíos ignorados');
  });

  it('⭐ un archivo que NO se puede leer no hereda el conteo del que sí se leyó', async () => {
    const { cmp, abrir, texto } = montar();
    await abrir(csv(CON_DOS_VACIOS, 'lote-1.csv'));
    expect(cmp.vacias()).toBe(2);

    // Sin la columna de la clave: `leerTablaAsignaciones` no lo acepta y no hay nada que contar.
    await abrir(csv('Cosa,Otra\n1,2\n', 'lote-3.csv'));
    expect(cmp.filas().length).toBe(0);
    expect(cmp.vacias()).toBe(0);
    expect(texto()).toContain('lote-3.csv');
    expect(texto()).not.toContain('vacíos ignorados');
  });
});
