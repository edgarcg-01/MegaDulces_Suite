import type { FiscalFacturaSinRepDto, FiscalProveedorRepDto } from '@megadulces/contracts';
import {
  avisoDeProveedor, dineroExacto, fechaCorta, lineaDeFactura, resumenRep, textoCorreo, ultimoRepEnPalabras,
} from './rep-por-reclamar-formato';

function factura(p: Partial<FiscalFacturaSinRepDto> & { uuid: string }): FiscalFacturaSinRepDto {
  return {
    fecha: '2026-07-12', dias: 155, serie_folio: 'A-101', moneda: 'MXN', total: 1160, iva: 160, ieps: null,
    estado: 'pagada', documentos: '01-X-A-10-500', ...p,
  };
}

function proveedor(p: Partial<FiscalProveedorRepDto> & { emisor_rfc: string }): FiscalProveedorRepDto {
  return {
    emisor_nombre: 'Proveedor de prueba', ultimo_rep: null, facturas: [factura({ uuid: 'U1' })],
    total: 1160, iva: 160, ieps: 0, sin_desglose: 0, fuera_de_suma: 0, dias_mas_vieja: 155, ...p,
  };
}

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
  });
});
