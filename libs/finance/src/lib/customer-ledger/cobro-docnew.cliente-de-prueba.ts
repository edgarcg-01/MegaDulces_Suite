/**
 * `[CC.40]` Un cliente inventado (C9999) con la forma de la respuesta de `GetDatosCliente` medida el
 * 2026-12-11, para las pruebas del armador y del escritor. Sin datos de ningún cliente real.
 */
import type { KHijo, KNodo } from '@megadulces/platform-core';

export const e = (nombre: string, valor = '', hijos: KHijo[] = []): KHijo => ({ tipo: 'elm', nodo: { nombre, valor, hijos } });
export const at = (nombre: string, valor: string): KHijo => ({ tipo: 'att', nombre, valor });

function factura(folio: string, saldo: string, montoOrig: string, iva: string): KHijo[] {
  return [
    e('k_naturaleza', 'D'), e('k_grupo', '8'), e('k_tipo', '1'), e('k_folio', folio), e('k_fecha', '2026/11/02'),
    e('k_moneda', 'PESOS'), e('k_vence', '2026/11/17'), e('k_refer', 'REF'), e('k_iva', iva), e('k_ivaRet', '0'),
    e('k_isrRet', '0'), e('k_ieps', '0'), e('k_docto', `UD0801-${folio}`), e('k_saldom', saldo), e('k_descr', 'Factura'),
    e('k_paridad', '1'), e('k_par_orig', '1'), e('k_monto_orig', montoOrig), e('k_par_ref', '1'),
    e('k_uuid', '00000000-0000-0000-0000-000000000001'), e('k_serieSAT', '08UD0801'), e('k_folioSAT', folio),
    e('k_monedaSAT', 'MXN'), e('k_mtdoPg', 'PPD'), e('k_ObjetoImp', '02'), e('k_satVersion', '4.0'), e('k_RegFac', '616'),
    e('k_numPrc', '1'), e('k_impData', '', [e('T', '', [e('1', '', [at('tipoImp', '002'), at('Tasa', '.16')])])]),
  ];
}

export function clienteDePrueba(regimen = '616'): KNodo {
  return {
    nombre: 'resLib',
    valor: '',
    hijos: [
      e('catalogo', '', [
        at('u2', 'C9999'), at('u3', 'CLIENTE DE PRUEBA'), at('u4', 'CALLE 1'), at('u5', 'COL. CENTRO'), at('u6', 'CIUDAD'),
        at('u10', 'XAXX010101000'), at('u11', ''), at('u12', '20001'), at('u16', '15'), at('u17', '2'), at('u18', ''),
        at('u19', ''), at('u24', ''), at('u25', ''), at('u26', ''), at('v3', 'AGENTE PRUEBA'), at('Regimen', regimen),
      ]),
      e('saldo', '', [e('k_limC', '10000'), e('k_saldoC', '12500.5')]),
      e('cartera', '', [e('r0', '', factura('0000001', '1160', '1160', '160')), e('r1', '', factura('0000002', '.5', '300', '0'))]),
      e('k_movOrig', '', [e('UD0801-0000001', '', [e('k_docto', 'UD0801-0000001')])]),
    ],
  };
}
