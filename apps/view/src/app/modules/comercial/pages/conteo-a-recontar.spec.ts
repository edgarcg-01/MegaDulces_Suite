import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RUTA_RECONTAR, pasoARecontar } from './conteo-a-recontar';

/**
 * ⭐⭐ `[ICR.13+13.FLUIDO]` / `[ICR.13+13.E10]` De contar a recontar con un toque (prueba 13+13 en Abastos, 2026-12-08).
 * La lógica se prueba sola; la pantalla arrastra `@zxing/browser` y Capacitor y no se monta, así que de ella se afirma
 * que la regla sigue CONECTADA, cada afirmación con su negativa (como `conteo-sin-anaquel-13.spec`).
 */

// Los motivos tal como los manda la cola hoy (`inventory-rack-queue.service.ts`).
const TERMINADO_13 = 'Terminaste: ya no queda anaquel ni nivel para ti. Avisa a tu supervisor.';
const SIN_ANAQUEL_13 = 'No quedó anaquel ni nivel para ti: ya los tienen otras personas. Avisa a tu supervisor.';
const RECONTADOR = 'En este inventario eres recontador: tu trabajo es la lista de recuentos, no contar anaqueles.';

describe('[ICR.13+13.FLUIDO] qué ofrece «Contar» cuando la cola de un 13+13 ya no tiene anaquel', () => {
  it('terminó sus anaqueles: lo dice y el botón es «Recontar»', () => {
    expect(pasoARecontar(true, 'terminado', TERMINADO_13)).toEqual({
      aviso: 'Terminaste tus anaqueles. Sigue con los recuentos.',
      boton: 'Recontar',
    });
  });

  it('⛔ no contó nada (llegó tarde): no se le dice «Terminaste», pero también sigue con los recuentos', () => {
    const p = pasoARecontar(true, 'terminado', SIN_ANAQUEL_13);
    expect(p).toEqual({ aviso: 'Ya no queda anaquel para ti. Sigue con los recuentos.', boton: 'Recontar' });
    expect(p?.aviso).not.toMatch(/terminaste/i);
  });

  it('⛔ el aviso no repite «Avisa a tu supervisor» (contradecía el botón)', () => {
    for (const m of [TERMINADO_13, SIN_ANAQUEL_13, null]) expect(pasoARecontar(true, 'terminado', m)?.aviso).not.toMatch(/supervisor/i);
  });

  it('[ICR.13+13.E10] al recontador: «Ir a mis recuentos», sin el párrafo del servidor', () => {
    expect(pasoARecontar(true, 'recontador', RECONTADOR)).toEqual({ aviso: 'En este inventario eres recontador.', boton: 'Ir a mis recuentos' });
  });

  it('fuera de un 13+13 recontar no existe: nada (el «recontador» de la ayuda por niveles sigue como estaba)', () => {
    for (const e of ['terminado', 'recontador'] as const) expect(pasoARecontar(false, e, TERMINADO_13)).toBeNull();
  });

  it('otro estado de la cola (pausa, preconteo, sin libres, sin respuesta) no manda a recontar', () => {
    for (const e of ['pausado', 'preconteo', 'sin_libres', 'asignado', 'ya_era_tuyo', 'ayuda', null] as const)
      expect(pasoARecontar(true, e, 'x')).toBeNull();
  });
});

const RETORNO = String.fromCharCode(13);
const leer = (ruta: string) => readFileSync(join(__dirname, ruta), 'utf8').split(RETORNO).join('');
const CONTEO = leer('comercial-inventory-count.component.ts');
const RECONTAR = leer('comercial-inventory-recuento.component.ts');
const RUTAS = leer('../../../app.routes.ts');

function afirmarConexion(fuente: string) {
  // El paso sale de la cola sin anaquel en un 13+13 (el mismo pliegue del campo de escaneo).
  expect(fuente, 'el paso no sale del pliegue').toContain(
    'readonly aRecontar = computed(() => (this.sinTrabajo13() ? pasoARecontar(this.esTrece(), this.colaEstado(), this.colaAgotada()) : null));',
  );
  // En la zona pegada, ANTES del motivo crudo de la cola: si no, el motivo gana y no hay botón.
  const i = fuente.indexOf('} @else if (aRecontar(); as ar) {');
  const j = fuente.indexOf('} @else if (colaAgotada()) {');
  expect(i, 'falta la rama de recontar en la zona pegada').toBeGreaterThan(0);
  expect(i, 'la rama de recontar va antes del motivo de la cola').toBeLessThan(j);
  expect(fuente, 'el botón no lleva a recontar').toContain('(click)="irARecontar()"><span class="p-button-label">{{ ar.boton }}</span>');
  expect(fuente, 'el botón no recibe el foco').toContain('<button #recontarBtn pButton type="button" class="ic-a-recontar-btn"');
  expect(fuente, 'el foco no va al botón').toContain('if (this.aRecontar()) { this.recontarBtn?.nativeElement?.focus(); return; }');
  // Con ESTE folio, y sin la pregunta «Tienes un conteo en curso» (ya no hay anaquel que interrumpir).
  expect(fuente, 'no navega con el folio').toContain('this.router.navigate([RUTA_RECONTAR], { queryParams: { folio: id } })');
  expect(fuente, 'el guard preguntaría por un conteo que ya no existe').toContain('this.focus.stop();\n      const fue = await this.router.navigate(');
  // El aviso del cierre dice lo que sigue, no «Avisa a tu supervisor».
  expect(fuente, 'el aviso del cierre repite el motivo de la cola').toContain('const queSigue = this.aRecontar()?.aviso ?? r.siguiente?.motivo;');
}

describe('[ICR.13+13.FLUIDO] la pantalla está conectada', () => {
  it('la regla llega a la pantalla', () => {
    afirmarConexion(CONTEO);
  });

  it('la ruta existe y «Recontar» abre el folio que le llega por ?folio=', () => {
    expect(RUTA_RECONTAR).toBe('/almacen/inventory/recuento');
    expect(RUTAS).toContain("path: 'inventory/recuento',");
    expect(RECONTAR).toContain("this.route.snapshot.queryParamMap.get('folio')");
  });

  it('PRUEBA NEGATIVA: sin la rama de recontar (vuelve el motivo crudo), la afirmación truena', () => {
    const roto = CONTEO.replace('} @else if (aRecontar(); as ar) {', '} @else if (false) {');
    expect(roto).not.toBe(CONTEO);
    expect(() => afirmarConexion(roto)).toThrow();
  });

  it('PRUEBA NEGATIVA: si navega sin el folio, la afirmación truena', () => {
    const roto = CONTEO.replace('this.router.navigate([RUTA_RECONTAR], { queryParams: { folio: id } })', 'this.router.navigate([RUTA_RECONTAR])');
    expect(roto).not.toBe(CONTEO);
    expect(() => afirmarConexion(roto)).toThrow();
  });
});
