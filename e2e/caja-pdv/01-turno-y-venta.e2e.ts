import { test, expect } from '@playwright/test';
import { AGUA, CACAHUATE, CHICLE, PALETA, SERVILLETA, SUC, SUC_NOMBRE, cent, impuestosDe, mx } from './apoyo/catalogo';
import {
  CAJERA_MAYUS, abrirCaja, abrirTurno, aviso, cmd, escanear, filas, filasEnPantalla, leerLibro, prepararCaja, registrarCaja, sinFugas, teclear, tipos, total, contar,
  type Sim,
} from './apoyo/simulador';

/**
 * Casos 1 y 2: elegir sucursal, abrir el turno contando el fondo por pieza, y vender (código, nombre, cantidad, «1,000»,
 * mayoreo por escalón y granel por peso tecleado).
 *
 * Fondo de la prueba: 2 × $500 + 5 × $100 + 10 monedas de $10 + 4 de 50¢ = 1,000 + 500 + 100 + 2 = $1,602.00.
 */
const FONDO = { '500': 2, '100': 5, '10': 10, '0.5': 4 };
const FONDO_TXT = '$1,602.00';

let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));

test.describe('Caso 1 · sucursal y apertura de turno', () => {
  test('sin sucursal en la ficha: la elige y la registra, pero sólo ve la caja', async ({ page, context }) => {
    sim = await prepararCaja(page, context);
    await abrirCaja(page, { elegir: false });
    // Sin sucursal elegida no hay catálogo ni turno: lo dice.
    await expect(page.getByText('Elige la sucursal de esta caja')).toBeVisible();
    await page.getByRole('combobox', { name: 'Sucursal de la caja' }).click();
    await page.getByRole('option', { name: SUC_NOMBRE }).click();
    // Bajó la copia de precios de ESA sucursal.
    await expect.poll(() => sim!.vistas.some((v) => v.startsWith('GET kp/precios-todos?sucursal=' + SUC))).toBe(true);
    await expect(page.getByText('Caja sin registrar')).toBeVisible();
    await registrarCaja(page);
    expect(sim.registros).toEqual([{ device_id: expect.any(String), warehouse_code: SUC, label: 'Caja 1' }]);
    await expect(page.getByText('Con tu usuario sólo se ve la caja')).toBeVisible();
    await escanear(page, PALETA.clave);
    await expect(page.getByText('Abrir turno · cuenta el fondo que recibes')).toHaveCount(0);
    expect(await leerLibro(page)).toEqual([]);
  });

  test('el fondo se cuenta por pieza, lo confirma la encargada y queda en el libro', async ({ page, context }) => {
    sim = await prepararCaja(page, context, { sucursalPropia: SUC });
    await abrirCaja(page);
    await expect(page.getByText('Esta caja no está registrada')).toBeVisible();
    await registrarCaja(page);
    // Conteo: cada denominación muestra piezas = importe, y la suma la hace la caja.
    await expect(page.getByText('Abrir turno · cuenta el fondo que recibes')).toBeVisible();
    await contar(page, FONDO, false);
    await expect(page.locator('.cj-den', { hasText: '$500' }).first()).toContainText('2 = $1,000.00');
    await expect(page.locator('.cj-fila', { hasText: 'Fondo contado' })).toContainText(FONDO_TXT);
    await expect(page.getByText('Quien autoriza pasa el QR de su teléfono por el lector.')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(aviso(page)).toContainText('Quien autoriza confirma el fondo');
    await teclear(page, '482915', 'Enter');
    await expect(page.getByText(`Turno abierto con ${FONDO_TXT} de fondo. Escanea el primer producto.`)).toBeVisible();

    const libro = await leerLibro(page);
    // Abrir el turno manda abrir la gaveta; aquí no hay gaveta conectada, así que sólo queda el turno.
    expect(tipos(libro)).toEqual(['turno_abierto']);
    expect(libro[0]).toMatchObject({ seq: 1, prev_hash: null, warehouse_code: SUC, actor: CAJERA_MAYUS, authorized_by: 'ENCARGADA' });
    expect(libro[0].payload).toMatchObject({ practica: true, autorizacion: 'pin', moneda: 'MXN', fondo: 1602, denominations: { '500': 2, '100': 5, '10': 10, '0.5': 4 } });
    // Subió a la central con su huella (la central de la prueba la recalcula).
    await expect.poll(() => sim!.central.size).toBe(1);
  });

  test('CONTROL: un fondo de cero no abre el turno, y sin turno no se vende', async ({ page, context }) => {
    sim = await prepararCaja(page, context, { sucursalPropia: SUC });
    await abrirCaja(page);
    // Con sucursal en la ficha no hay selector: la caja es de su sucursal.
    await expect(page.getByRole('combobox', { name: 'Sucursal de la caja' })).toHaveCount(0);
    await expect(page.locator('.cj-suc')).toHaveText(SUC_NOMBRE);
    await registrarCaja(page);
    await contar(page, {});
    await expect(aviso(page)).toHaveText('El fondo no puede ser cero: vuelve a contar (Esc).');
    expect(await leerLibro(page)).toEqual([]);
    // Esc empieza el conteo de nuevo; el producto no entra sin turno.
    await page.keyboard.press('Escape');
    await expect(page.locator('.cj-fila', { hasText: 'Fondo contado' })).toContainText('$0.00');
  });
});

test.describe('Caso 2 · venta', () => {
  test.beforeEach(async ({ page, context }) => {
    sim = await prepararCaja(page, context, { sucursalPropia: SUC });
    await abrirCaja(page);
    await abrirTurno(page, FONDO, FONDO_TXT);
  });

  test('código de barras, clave, cantidad*código, nombre, mayoreo y granel: cada importe y el total a mano', async ({ page }) => {
    // 1) Código de barras de la paleta, y otra vez por su clave: suman en el MISMO renglón.
    await escanear(page, PALETA.barras[0].codigo);
    await expect(total(page)).toHaveText(mx(7.5));
    await escanear(page, PALETA.clave);
    await escanear(page, '1*' + PALETA.clave);
    // 3 × $7.50 = $22.50
    await expect(total(page)).toHaveText(mx(22.5));

    // 2) Chicle: 12 piezas → escalón de 10 a $2.20 → 12 × 2.20 = $26.40 (antes $2.50; ahorro 12 × 0.30 = $3.60).
    await escanear(page, '12*' + CHICLE.clave);
    await expect(page.locator('.cj-mayoreo').first()).toHaveText('antes $2.50');

    // 3) Granel por peso tecleado: 1.884 kg × $89.90 = 169.3716 → $169.37. Sin peso, lo pide.
    await escanear(page, CACAHUATE.clave);
    await expect(aviso(page)).toHaveText('A granel: teclea el peso, *, y el código. Ejemplo: 1.884*' + CACAHUATE.clave);
    await escanear(page, '1.884*' + CACAHUATE.clave);

    // 4) Por nombre: «servilleta» abre la lista; Enter elige la primera.
    await teclear(page, 'servilleta');
    await expect(page.getByRole('listbox', { name: 'Resultados de la búsqueda' })).toContainText(SERVILLETA.nombre);
    await page.keyboard.press('Enter');
    // 5) Agua, tasa 0.
    await escanear(page, AGUA.barras[0].codigo);

    const f = await filas(page);
    expect(f.map((x) => [x[0].split(' ').slice(0, 2).join(' '), x[2], x[4]])).toEqual([
      ['PALETA FRESA', '3', mx(22.5)],
      ['CHICLE MENTA', '12', mx(26.4)],
      ['CACAHUATE GRANEL', '1.884 kg', mx(169.37)],
      ['SERVILLETA DOBLE', '1', mx(18.9)],
      ['AGUA NATURAL', '1', mx(12)],
    ]);
    const esperado = cent(22.5 + 26.4 + cent(1.884 * 89.9) + 18.9 + 12);
    expect(esperado).toBe(249.17);
    await expect(total(page)).toHaveText(mx(esperado));
    // IVA: sólo los que lo causan, sacado del importe con impuestos (22.50 y 26.40 llevan además IEPS).
    const iva = cent(impuestosDe(22.5, 16, 8).iva + impuestosDe(26.4, 16, 8).iva + impuestosDe(18.9, 16, 0).iva);
    expect(iva).toBe(9.35);
    // 3 + 12 piezas + 1 granel (cuenta 1) + 1 + 1 = 18 artículos.
    await expect(page.locator('.cj-panel .cj-sub').first()).toContainText(`18 artículos · IVA ${mx(iva)} e IEPS`);
    await expect(page.locator('.cj-ahorro')).toHaveText('Ahorro por mayoreo ' + mx(3.6));
  });

  test('«1,000*código» en piezas no entra como UNA pieza: la caja pregunta; «1000*código» sí entra', async ({ page }) => {
    await escanear(page, '1,000*' + AGUA.clave);
    await expect(aviso(page)).toHaveText(`¿1,000 es 1000? Teclea la cantidad sin coma: 1000*${AGUA.clave}. El producto NO entró al ticket.`);
    expect(await filas(page)).toEqual([]);
    // CONTROL: el mismo 1,000 en granel SÍ es un peso (1.000 kg).
    await escanear(page, '1,000*' + CACAHUATE.clave);
    await expect(total(page)).toHaveText(mx(89.9));
    await escanear(page, '1000*' + AGUA.clave);
    await expect(total(page)).toHaveText(mx(89.9 + 12000));
  });

  test('mayoreo por escalón: 9 piezas a lista, la 10ª baja TODO el renglón al escalón, y el empujón lo anuncia', async ({ page }) => {
    await escanear(page, '9*' + CHICLE.clave);
    // 9 × 2.50 = 22.50 y «Lleva 1 más y queda en $2.20 c/u».
    await expect(total(page)).toHaveText(mx(22.5));
    await expect(page.locator('.cj-empujon')).toHaveText('Lleva 1 más y queda en $2.20 c/u');
    await page.keyboard.press('+');
    // 10 × 2.20 = 22.00: llevar uno más cuesta MENOS (así es el escalón de Kepler, y la pantalla lo dice).
    await expect(total(page)).toHaveText(mx(22));
    await expect(page.locator('.cj-empujon')).toHaveCount(0);
    await expect(page.locator('.cj-ahorro')).toHaveText('Ahorro por mayoreo ' + mx(3));
  });

  test('el paquete escaneado entra como PAQ a su precio, y un código que no existe NO entra', async ({ page }) => {
    await escanear(page, CHICLE.barras[1].codigo);
    const f = await filas(page);
    expect(f[0][1]).toContain('PAQ');
    await expect(total(page)).toHaveText(mx(23.48));
    await escanear(page, '9999999');
    await expect(aviso(page)).toHaveText('No encontrado: 9999999. El producto NO entró al ticket.');
    expect((await filas(page)).length).toBe(1);
    // El aviso del escaneo se va cuando el siguiente producto sí entra.
    await escanear(page, AGUA.clave);
    await expect(page.locator('.cj-aviso')).toHaveCount(0);
    await expect(cmd(page)).toBeFocused();
  });

  test('lo último que entra se ve arriba (Edgar, 2026-12-19), y el ticket guarda su orden de llegada', async ({ page }) => {
    await escanear(page, PALETA.clave);
    await escanear(page, AGUA.clave);
    await escanear(page, SERVILLETA.clave);
    expect(await filasEnPantalla(page)).toEqual([SERVILLETA.nombre, AGUA.nombre, PALETA.nombre]);
    // Control: en el ticket (lo que va al libro y al papel) el orden es el de llegada.
    const nombreDe = (celda: string) => [PALETA, AGUA, SERVILLETA].find((p) => celda.startsWith(p.nombre))?.nombre;
    expect((await filas(page)).map((r) => nombreDe(r[0]))).toEqual([PALETA.nombre, AGUA.nombre, SERVILLETA.nombre]);
    // Lo recién escaneado es lo seleccionado, arriba.
    await expect(page.locator('.cj-ticket tbody tr').first()).toHaveClass(/cj-sel/);
  });
});
