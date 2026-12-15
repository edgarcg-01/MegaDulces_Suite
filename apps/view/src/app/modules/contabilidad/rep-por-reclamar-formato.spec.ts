import type { FiscalFacturaSinRepDto, FiscalProveedorRepDto } from '@megadulces/contracts';
import {
  avisoDeProveedor, dineroExacto, estadoDelReclamo, fechaCorta, lineaDeFactura, lineaSinPago, motivoValido,
  proveedoresSinReclamar, puedeMarcarReclamado, resumenRep, textoCorreo, ultimoRepEnPalabras, uuidsParaReclamar,
} from './rep-por-reclamar-formato';

// R2: el fixture trae los campos nuevos del contrato (`primer_pago`, `limite_rep`, `reclamada_el`, `reclamo`,
// `sin_reclamar`) y el estado `vencida`, que reemplazó a `pagada`. Ninguna expectativa de R1 cambió.
// R3: trae `pago_fuente` (de dónde sale `primer_pago`); por omisión, Kepler.
function factura(p: Partial<FiscalFacturaSinRepDto> & { uuid: string }): FiscalFacturaSinRepDto {
  return {
    fecha: '2026-07-12', dias: 155, serie_folio: 'A-101', moneda: 'MXN', total: 1160, iva: 160, ieps: null,
    estado: 'vencida', documentos: '01-X-A-10-500', primer_pago: '2026-08-01', pago_fuente: 'kepler', limite_rep: '2026-09-05', reclamada_el: null, ...p,
  };
}

function proveedor(p: Partial<FiscalProveedorRepDto> & { emisor_rfc: string }): FiscalProveedorRepDto {
  return {
    emisor_nombre: 'Proveedor de prueba', ultimo_rep: null, facturas: [factura({ uuid: 'U1' })],
    total: 1160, iva: 160, ieps: 0, sin_desglose: 0, fuera_de_suma: 0, dias_mas_vieja: 155,
    reclamo: null, sin_reclamar: 1, ...p,
  };
}

const RECLAMO = { id: '00000000-0000-0000-0000-000000000001', claimed_on: '2026-12-10', claimed_by: 'alopez', facturas: 2 };

/** `[PGP.259]` Lo que la vista «REP por reclamar» dice arriba y copia al correo. */
describe('[PGP.259] REP por reclamar en pantalla', () => {
  describe('el resumen de arriba y el renglón de total', () => {
    it('cuenta proveedores y facturas, y suma total, IVA e IEPS por separado', () => {
      const r = resumenRep([
        proveedor({ emisor_rfc: 'AAA', facturas: [factura({ uuid: 'U1' }), factura({ uuid: 'U2' })], total: 2320.1, iva: 320.05, ieps: 10 }),
        proveedor({ emisor_rfc: 'BBB', total: 100.2, iva: 0.1, ieps: 8.02 }),
      ]);
      expect(r).toEqual({ proveedores: 2, facturas: 3, total: 2420.3, iva: 320.15, ieps: 18.02, sinDesglose: 0, fueraDeSuma: 0 });
    });

    it('suma lo que manda el servidor por proveedor: lo de otra moneda no entra al IVA', () => {
      // El servidor ya dejó la factura en USD fuera de `iva`; recalcular desde las facturas la metería.
      const p = proveedor({
        emisor_rfc: 'USD', iva: 160, fuera_de_suma: 1,
        facturas: [factura({ uuid: 'U1' }), factura({ uuid: 'U2', moneda: 'USD', total: 50, iva: 8 })],
      });
      const r = resumenRep([p]);
      expect(r.iva).toBe(160);
      expect(r.facturas).toBe(2);
      expect(r.fueraDeSuma).toBe(1);
    });

    it('lista vacía: todo en cero, sin reventar', () => {
      expect(resumenRep([])).toEqual({ proveedores: 0, facturas: 0, total: 0, iva: 0, ieps: 0, sinDesglose: 0, fueraDeSuma: 0 });
    });

    it('los montos que llegan como texto (numeric de Postgres) se suman como números', () => {
      const r = resumenRep([proveedor({ emisor_rfc: 'S', total: '10.5' as unknown as number, iva: '1.25' as unknown as number })]);
      expect(r.total).toBe(10.5);
      expect(r.iva).toBe(1.25);
    });
  });

  describe('el aviso del proveedor', () => {
    it('sin faltantes no dice nada', () => {
      expect(avisoDeProveedor({ sin_desglose: 0, fuera_de_suma: 0 })).toBeNull();
    });
    it('dice las dos cosas, en pocas palabras', () => {
      expect(avisoDeProveedor({ sin_desglose: 2, fuera_de_suma: 1 })).toBe('2 sin desglose de impuestos · 1 en otra moneda, fuera de la suma');
    });
  });

  describe('fechas y dinero', () => {
    it('la fecha se parte a mano y no se corre un día', () => {
      expect(fechaCorta('2026-07-01')).toBe('1 jul 2026');
      expect(fechaCorta('2026-12-31T00:00:00Z')).toBe('31 dic 2026');
    });
    it('sin fecha, «—»; sin REP, «nunca»', () => {
      expect(fechaCorta(null)).toBe('—');
      expect(fechaCorta('basura')).toBe('—');
      expect(ultimoRepEnPalabras(null)).toBe('nunca');
      expect(ultimoRepEnPalabras('2026-06-30')).toBe('30 jun 2026');
    });
    it('el dinero lleva centavos, y la moneda si no es MXN', () => {
      expect(dineroExacto(1234.5)).toBe('$1,234.50');
      expect(dineroExacto('99.999')).toBe('$100.00');
      expect(dineroExacto(50, 'USD')).toBe('50.00 USD');
    });
  });

  describe('el texto para el correo', () => {
    it('una línea por factura con UUID, serie-folio, fecha y total con impuestos', () => {
      expect(lineaDeFactura(factura({ uuid: 'ABC-123', serie_folio: 'F-9', fecha: '2026-07-12', total: 1160 })))
        .toBe('- ABC-123 · F-9 · 12 jul 2026 · $1,160.00 con impuestos');
    });

    it('sin serie-folio lo dice, no deja el hueco', () => {
      expect(lineaDeFactura(factura({ uuid: 'X', serie_folio: null }))).toContain('· sin serie-folio ·');
    });

    it('lleva saludo, TODAS las facturas en su orden y el cierre', () => {
      const p = proveedor({
        emisor_rfc: 'PRO010101AAA', emisor_nombre: 'Dulces del Norte',
        facturas: [factura({ uuid: 'U-1', serie_folio: 'A-1' }), factura({ uuid: 'U-2', serie_folio: 'A-2' }), factura({ uuid: 'U-3', serie_folio: 'A-3', moneda: 'USD', total: 10 })],
      });
      const t = textoCorreo(p);
      const lineas = t.split('\n');
      expect(lineas[0]).toBe('Buen día, Dulces del Norte (RFC PRO010101AAA):');
      expect(t).toContain('las siguientes 3 facturas');
      const deFactura = lineas.filter((l) => l.startsWith('- '));
      expect(deFactura.map((l) => l.split(' · ')[0])).toEqual(['- U-1', '- U-2', '- U-3']);
      expect(deFactura[2]).toContain('10.00 USD');
      expect(lineas[lineas.length - 2]).toBe('Gracias, quedamos atentos.');
    });

    it('con una sola factura habla en singular', () => {
      const t = textoCorreo(proveedor({ emisor_rfc: 'UNO' }));
      expect(t).toContain('la siguiente factura');
      expect(t).toContain('su complemento de pago (REP)');
      expect(t).not.toContain('facturas');
    });

    it('sin nombre, saluda con el RFC', () => {
      expect(textoCorreo(proveedor({ emisor_rfc: 'SINNOMBRE', emisor_nombre: null })).split('\n')[0])
        .toBe('Buen día, SINNOMBRE (RFC SINNOMBRE):');
    });

    it('R3 · desde las vencidas afirma el pago (es el modo por omisión)', () => {
      const p = proveedor({ emisor_rfc: 'VEN', facturas: [factura({ uuid: 'U-1' }), factura({ uuid: 'U-2' })] });
      const t = textoCorreo(p, 'vencidas');
      expect(t.split('\n')[2]).toBe('Ya pagamos las siguientes 2 facturas y no hemos recibido sus complementos de pago (REP). ¿Nos ayudan a emitirlos y enviarlos?');
      expect(textoCorreo(p)).toBe(t);
    });

    it('R3 · desde «Sin ligar» no afirma el pago: lo pide «si ya se pagó», en singular y en plural', () => {
      const uno = textoCorreo(proveedor({ emisor_rfc: 'SL1', facturas: [factura({ uuid: 'S-1', estado: 'sin_ligar', primer_pago: null, pago_fuente: null, limite_rep: null })] }), 'sin_ligar');
      expect(uno.split('\n')[2]).toBe('Les pedimos el complemento de pago (REP) de la siguiente factura, si ya se pagó:');
      expect(uno).not.toContain('Ya pagamos');
      expect(uno).toContain('- S-1 · ');
      const varias = textoCorreo(proveedor({
        emisor_rfc: 'SL3', facturas: [factura({ uuid: 'S-1' }), factura({ uuid: 'S-2' }), factura({ uuid: 'S-3' })].map((f) => ({ ...f, estado: 'sin_ligar' as const, primer_pago: null, pago_fuente: null })),
      }), 'sin_ligar');
      const lineas = varias.split('\n');
      expect(lineas[2]).toBe('Les pedimos los complementos de pago (REP) de las siguientes 3 facturas, si ya se pagaron:');
      expect(varias).not.toMatch(/ya pagamos/i);
      expect(lineas.filter((l) => l.startsWith('- '))).toHaveLength(3);
      expect(lineas[lineas.length - 2]).toBe('Gracias, quedamos atentos.');
    });
  });

  describe('R2 · el reclamo', () => {
    it('sin reclamo no dice nada: la celda pinta «Sin reclamar»', () => {
      expect(estadoDelReclamo(proveedor({ emisor_rfc: 'A' }))).toEqual({ linea: null, nuevas: null });
    });

    it('con reclamo: fecha corta y quién; sin facturas nuevas no agrega la segunda línea', () => {
      expect(estadoDelReclamo(proveedor({ emisor_rfc: 'A', reclamo: RECLAMO, sin_reclamar: 0 })))
        .toEqual({ linea: 'Reclamado el 10 dic 2026 · alopez', nuevas: null });
    });

    it('cuenta las facturas nuevas desde el reclamo, en singular y en plural', () => {
      expect(estadoDelReclamo(proveedor({ emisor_rfc: 'A', reclamo: RECLAMO, sin_reclamar: 1 })).nuevas).toBe('1 factura nueva desde entonces');
      expect(estadoDelReclamo(proveedor({ emisor_rfc: 'A', reclamo: RECLAMO, sin_reclamar: 3 })).nuevas).toBe('3 facturas nuevas desde entonces');
    });

    it('si el usuario que reclamó ya no existe, no deja un «·» colgando', () => {
      expect(estadoDelReclamo(proveedor({ emisor_rfc: 'A', reclamo: { ...RECLAMO, claimed_by: null }, sin_reclamar: 0 })).linea)
        .toBe('Reclamado el 10 dic 2026');
    });

    it('«Marcar reclamado» se ofrece salvo con un reclamo vivo de hoy (el servidor no lo duplicaría)', () => {
      expect(puedeMarcarReclamado({ reclamo: null }, '2026-12-14')).toBe(true);
      expect(puedeMarcarReclamado({ reclamo: RECLAMO }, '2026-12-14')).toBe(true);
      expect(puedeMarcarReclamado({ reclamo: { ...RECLAMO, claimed_on: '2026-12-14' } }, '2026-12-14')).toBe(false);
      // Sin el «hoy» del servidor no se esconde: el servidor sigue sin duplicar.
      expect(puedeMarcarReclamado({ reclamo: { ...RECLAMO, claimed_on: '2026-12-14' } }, null)).toBe(true);
    });

    it('se reclaman sólo las facturas vencidas del proveedor, en su orden', () => {
      const p = proveedor({
        emisor_rfc: 'A',
        facturas: [factura({ uuid: 'V1' }), factura({ uuid: 'P1', estado: 'por_vencer' }), factura({ uuid: 'V2' }), factura({ uuid: 'S1', estado: 'sin_ligar' })],
      });
      expect(uuidsParaReclamar(p)).toEqual(['V1', 'V2']);
    });

    it('cuenta los proveedores con alguna factura sin reclamar', () => {
      expect(proveedoresSinReclamar([{ sin_reclamar: 0 }, { sin_reclamar: 2 }, { sin_reclamar: 1 }])).toBe(2);
      expect(proveedoresSinReclamar([])).toBe(0);
    });

    it('la línea de las facturas sin pago: nada en cero, singular y plural con su unidad', () => {
      expect(lineaSinPago(0)).toBeNull();
      expect(lineaSinPago(null)).toBeNull();
      // R3: «sin pago» ahora es sin pago en Kepler NI egreso en ContPAQi; la línea lo dice.
      expect(lineaSinPago(1)).toBe('1 factura sin pago en Kepler ni en ContPAQi: todavía no debe REP.');
      expect(lineaSinPago(1250)).toBe('1,250 facturas sin pago en Kepler ni en ContPAQi: todavía no deben REP.');
    });

    it('R3 · si la base no tiene las pólizas de egreso de ContPAQi, la línea sólo nombra Kepler', () => {
      expect(lineaSinPago(1, false)).toBe('1 factura sin pago en Kepler: todavía no debe REP.');
      expect(lineaSinPago(1250, false)).toBe('1,250 facturas sin pago en Kepler: todavía no deben REP.');
      expect(lineaSinPago(0, false)).toBeNull();
    });

    it('el motivo para deshacer pide 4 caracteres o más, sin contar espacios de las orillas', () => {
      expect(motivoValido('')).toBe(false);
      expect(motivoValido('  abc  ')).toBe(false);
      expect(motivoValido('Error')).toBe(true);
      expect(motivoValido(null)).toBe(false);
    });
  });
});
