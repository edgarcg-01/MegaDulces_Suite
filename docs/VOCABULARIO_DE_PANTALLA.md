# Vocabulario de pantalla — una palabra por concepto

> Lo que se escribe en la interfaz, para que el mismo concepto se diga igual en toda la app. Complementa
> la [hoja corta](REGLAS_DE_INTERFAZ.md) (regla 17). No es el [glosario técnico](GLOSSARY.md), que es para
> quien desarrolla.
> Estado: firmado por Edgar el 2026-12-07 (`[EA.2.2]`), salvo la clave de producto, que sigue por decidir.
> **Fuente** dice de dónde sale cada renglón: **código** (ya
> fijado en el repo), **estándar**, **uso** (la forma más usada hoy, medida en
> [02_TEXTOS](IMPLEMENTACION/FASES/FASE_EA_INVESTIGACION_INTERFACES/02_TEXTOS.md) §4.5) o **firma** (Edgar la
> decidió al firmar el vocabulario).

## Unidades

| Concepto | Se escribe | Columna angosta | No se escribe | Fuente |
|---|---|---|---|---|
| pieza | pieza, piezas | pz | pza, pzs, PZA | código: `libs/contracts/src/http/unit-ladder.contract.ts:20` |
| paquete | paquete, paquetes | paq | PAQ | código, ídem |
| caja | caja, cajas | cj | cja, Cja, CJA | código, ídem |
| kilogramo | kg | kg | kilos | código, ídem |
| bulto | bulto, bultos | bto | | código, ídem |
| cubeta | cubeta, cubetas | cub | | código, ídem |

## Dinero

| Concepto | Se escribe | No se escribe | Fuente |
|---|---|---|---|
| sólo IVA | con IVA · sin IVA | c/IVA, + IVA, IVA incluido | estándar §1.7 |
| IVA e IEPS | con impuestos | «con IVA» cuando lleva IEPS: no son sinónimos | estándar §1.7 |
| precio al público | a precio | | estándar §1.7 |
| dinero que entra o sale | el monto con su signo (+ o −), verde o rojo en el texto | «Δ», «delta» | Edgar, 2026-10-27 (Caja Fuerte) |

## Lugares

| Concepto | Se escribe | No se escribe | Fuente |
|---|---|---|---|
| sucursal | su nombre («Padre Hidalgo»); en columna angosta, su abreviatura | «01», «00», «la 07» | código: `warehouseName()` y la pipe `\| sucursal` |
| centro de distribución | CEDIS | «00» | glosario |
| almacén | almacén: donde hay inventario (CEDIS, tienda o camión) | | glosario |

## Inventario y compras

| Concepto | Se escribe | Columna angosta | No se escribe | Fuente |
|---|---|---|---|---|
| lo que hay en el almacén | existencia | exist. | stock, inventario (para la cantidad) | glosario · uso |
| el conteo físico | inventario, conteo | | | firma |
| producto sin venta | sin movimiento | | stock muerto | firma |
| orden de compra | orden de compra (títulos y botones) | OC (columnas y folios) | | uso · firma |
| a quien se le compra mercancía | proveedor | | | uso |
| a quien se le debe, sea o no proveedor | acreedor | | | firma |
| quien recibe un pago concreto | beneficiario | | | firma |
| número de un documento | folio | | ID, id, mov_id | estándar §3.9 |
| clave de producto | **por decidir** («SKU» está en 92 archivos) | | | pendiente de Edgar |

## Estado del dato

Cómo se cumple la regla 19 de la hoja (lo no medido se declara) con palabras de quien usa la pantalla.

| Situación | Se escribe | No se escribe |
|---|---|---|
| no hay dato | «—» o «Sin dato», en gris | sin medir, no medido, NO MEDIDO |
| dato viejo | «Actualizado hace 9 h» | frescura, latido, carril, stale |
| no se pudo leer | «No se pudo cargar. Reintentar» | error de la API, ¿corrió el feed? |
| cifra calculada | nada: se muestra la cifra | derivado del ERP, derivado del ODS |
| dos cifras de origen distinto, juntas | «De Kepler» al lado de la que viene de Kepler | testigo, fuente: analytics… |
| algo que la app aún no hace | qué hacer ahora («Cancélalo en Kepler») | la Suite todavía no…, por ahora, esta fase |

## Acciones

Verbo en infinitivo y su objeto, con mayúscula sólo al inicio: **Guardar conteo · Enviar a autorizar ·
Autorizar · Rechazar · Archivar (2) · Descartar cambios · Reintentar · Iniciar sesión.**
No: «Iniciar Sesión», «OK», «Submit», «Procesar» sin objeto.

## Sólo en Finanzas y Contabilidad

Los códigos de documento de Kepler (X-A-10, U-A-5, X-D-26) y las cuentas contables por número los
reconoce Finanzas; el piso, no. Fuera de esas pantallas se dice qué es el documento («la factura», «el
pago»).
