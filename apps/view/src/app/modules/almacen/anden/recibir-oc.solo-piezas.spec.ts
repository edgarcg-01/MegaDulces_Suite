import { armarPedido, nuevoEnCurso, quitarUltimaCaja, sumarCaja } from './recibir-oc';

// Padre Hidalgo, 2026-12-18, punto 9: «si sólo llegan piezas no me deja colocar piezas». Al escanear se cuenta la caja 1;
// «Llegaron sólo piezas» la quita, y lo que se guarda son sólo las piezas, sin caja y sin caducidad de caja.
const producto = nuevoEnCurso({
  sku: '06001', nombre: 'GALLETA', caja: { unidad: 'CJA', uxc: 12 }, unidad_base: 'PZA', unidad_pedida: 'CJA',
  fuera_de_oc: false, liga_pendiente: false, codigo: '7501000000001',
}, '6f1e2d3c-4b5a-4968-8776-655443322110');

describe('[PQ.112.12] llegaron sólo piezas', () => {
  it('sin la caja 1 y con piezas, se guarda sólo lo suelto', () => {
    const p = { ...quitarUltimaCaja(sumarCaja(producto)), sueltas: 7 };
    const r = armarPedido(p, '01');
    expect(r).toMatchObject({ ok: true, pedido: { cajas: [], sueltas: 7, conteo: 'escaneado' } });
  });

  it('sin caja y sin piezas no hay nada que guardar', () => {
    expect(armarPedido(quitarUltimaCaja(sumarCaja(producto)), '01').ok).toBe(false);
  });

  it('con la caja 1 todavía pide su caducidad', () => {
    expect(armarPedido({ ...sumarCaja(producto), sueltas: 7 }, '01')).toEqual({ ok: false, motivo: 'Anota la caducidad de la caja.' });
  });
});
