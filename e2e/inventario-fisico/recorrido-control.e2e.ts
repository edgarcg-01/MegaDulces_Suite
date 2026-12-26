import { test, expect } from '@playwright/test';
import { prepararSesion } from './apoyo/servidor-falso';
import { SUPERVISOR } from './apoyo/personas';
import { Recorrido } from './apoyo/recorrido';

/**
 * CONTROL del instrumento de recorrido (`apoyo/recorrido.ts`): sobre una pantalla cuyo contenido se conoce, tiene que
 * encontrar lo que se sabe que está, NO encontrar lo que se sabe que no está, y ubicar fuera de la primera vista lo que
 * está abajo. Si esto falla, ningún recorrido de la Fase EA vale.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FOLIO = '00000000-0000-4000-8000-0000000013a1';
const condicion = (numero: number, nombre: string, detalle: string) => ({ numero, nombre, medida: true, cumple: false, detalle });

test('CONTROL · el recorrido ve lo pintado, no lo que no está, y sabe qué queda abajo', async ({ page }) => {
  await prepararSesion(page, {
    persona: SUPERVISOR,
    mocks: [
      {
        cuando: `/counts/${FOLIO}/trece/estado`,
        cuerpo: {
          folio: { id: FOLIO, folio: 'INV-CONTROL-1', status: 'counting', sucursal: 'Sucursal de control', es_prueba: false },
          pausa: null,
          acta: { cumple: false, exactitud: { medida: false, inferior: null, verificados: 0, sin_verificar: 0, universo: 0, muestra: { aciertos: 0, revisados: 0 } }, condiciones: [condicion(1, 'Todos los anaqueles cerrados', 'abiertos: ZZ01'), condicion(5, 'Barridos hechos', '0 de 1 barridos hechos')] },
          veredictos: [], tareas: [], tomadas: [], contadores: [], recontadores: [], supervisores: [],
          motor: { al_dia: true, faltan: 0, sobran: 0 }, inconsistencias: [], no_modelado: [], capturas_vs_count_1: { renglones: 0, no_cuadran: [] },
        },
      },
      { cuando: `/counts/${FOLIO}/rack/board`, cuerpo: { folio: 'INV-CONTROL-1', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false, racks: [], resumen: { libres: 1, tomados: 0, terminados: 0 } } },
    ],
  });
  await page.goto(`/almacen/inventory/sessions/${FOLIO}/trece`);
  await expect(page.locator('.t13-c-det').first()).toContainText('abiertos: ZZ01');
  const r = new Recorrido(page, 'control');
  const p = await r.antes('el panel de control', page.getByRole('button', { name: /Actualizar/ }));
  r.guardar();
  const textos = p.textos.map((t) => t.texto);
  expect(textos).toContain('Inventario 13+13 · INV-CONTROL-1');
  expect(textos).toContain('· abiertos: ZZ01');
  expect(textos.join(' ')).not.toContain('Texto que no existe en la pantalla');
  expect(p.objetivo?.enLaPrimeraVista).toBe(true);
  expect(p.controles).toBeGreaterThan(0);
  expect(p.anchoDelDocumento).toBe(390);
  // Lo de abajo: «Anaqueles» es la última sección del panel; a 390 px no cabe en la primera vista.
  const acta = await r.antes('los anaqueles, abajo', page.getByRole('heading', { name: 'Anaqueles', exact: true }));
  expect(acta.objetivo?.enLaPrimeraVista).toBe(false);
  expect(acta.textos.find((t) => t.texto === 'Inventario 13+13 · INV-CONTROL-1')?.fs).toBeGreaterThan(acta.textos.find((t) => t.texto === '· abiertos: ZZ01')!.fs);
});
