# Fase PQ · Anexo P — El proveedor empareja su factura con nuestra OC, y el vale llega hecho

> Anexo de [`FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md`](FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md). Se apoya en el
> [anexo R](FASE_PQ_ANEXO_RECEPCION_EN_KEPLER.md) (el vale escrito por la Suite, `[PQ.112]`) y en la
> conciliación de factura de Recepción (`[RE.53]`/`[RE.55]`, `commercial.supplier_item_aliases`).
> Agrega **PQ.148–PQ.156** y las decisiones **DP1–DP7**.

```
OBJETIVO: que el proveedor empareje SU factura con NUESTRA orden de compra antes de que llegue el
          camión, y que al llegar el almacén reciba por factura, en nuestros productos y unidades,
          con el vale de entrada ya armado. Lo que el proveedor confirma enseña a la Suite su
          catálogo (su código, su descripción, su unidad).
MÉTRICA:  HOY (2026-11-24, prod, sin CL005):
          · vales que nacen de una factura emparejada antes de llegar: 0 (no existe el acto);
          · vales ligados a su factura: 168 de 703 (24 %) llevan el folio en la referencia;
          · renglones de factura que emparejan solos con nuestro producto: 654 de 2,797 (23.4 %, 30 d),
            y sólo por descripción: por código del proveedor, 0 (la llave no existe).
          · OC capturadas a mano el mismo día que su vale, sin requisición («la factura pasada a OC»):
            1,306 de 1,618 (80.7 %, 90 d); vales cancelados y rehechos en ±1 día: 78 de 221 (§3.8).
          MÉTRICA PRINCIPAL: vales de la sucursal piloto nacidos de una cita del proveedor / vales de
          esa sucursal, 30 días. HOY: 0 %.
          → META (propuesta, a firmar con DP5): a 60 días de encender el piloto, ≥ 50 % de los vales de
          los proveedores del piloto.
CAPA TOPE: C3 — una pantalla para el proveedor (nueva, DP1) y el Andén que recibe por factura (existe)
ÁREA:      Compras · Almacén (recepción) · el proveedor
DUEÑO:     a firmar (lo pidió Francisco el 2026-11-24)
ESTADO:    🔨 2026-12-05: DP1 FIRMADA por Edgar — cuenta de proveedor, directo (§5). Con el reparto
           del anexo R («el proveedor escribe el vale»), este anexo pasa a ser el CAMINO PRINCIPAL.
           PQ.148 y PQ.150 ✅ en prod; PQ.149 y PQ.151 desplegados y APAGADOS: COMPRAS_AVISO_ENTREGA
           está en CERO roles (regla 20). Falta: repartir esa llave, el rol `proveedor` (acotar por
           proveedor NO existe), la revisión de seguridad de abrir a externos, y dueño de ejecución.
```

## 1. El pedido, literal

> «La intención es que el proceso del vale de entrada el proveedor lo corra desde nuestra Suite,
> porque hoy se pierde mucho tiempo cuando llega el producto en cotejar contra lo que se pidió: de una
> orden de 30 productos vienen 15 en una factura, 12 en otra, tres en otra y los otros no se surtieron.
> Que el proveedor acceda a la Suite, jale la orden de compra y la empareje con su factura; si ya
> tenemos el UUID del SAT, conecte y descuente de la orden lo que corresponde a esa factura; y cuando
> llegue su camión a nuestro almacén ya tenga el vale de entrada de las notas que trae, sin tener que
> emparejar contra la orden de compra.» — Francisco, 2026-11-24.

Y antes, el mismo día: emparejar nuestro catálogo con el de cada proveedor (su lista de precios y su
descripción en factura) para que al pedir no quede duda y la factura empareje fácil con la OC.

Y después, también el 2026-11-24, de lo que dicen los proveedores: «muchas empresas del sector ya
solicitan **la cita**: entran a su suite y generan la cita, que es cuando el proveedor tiene la tarea de
emparejar lo facturado contra lo que va a llegar, y su andén no sufre el proceso de tener una persona
cotejando». Y pidió validar dos cosas: que cuando hay muchas diferencias **Compras borra el vale y hace
uno nuevo** limpio con la factura, y que **OC grandes se hicieron chiquitas y enseguida salieron 4 o 5
OC nuevas** (§3.8).

## 2. En una pantalla

```
HOY                                              CON ESTE ANEXO
OC ──► camión llega ──► el almacén coteja ──►    OC ──► el proveedor sube su factura y la empareja
       papel contra OC, renglón por renglón,            con la OC (la Suite propone, él confirma)
       convierte cajas a piezas a mano,                 ──► la OC dice: pedido · en camino · por surtir
       captura vale ──► orden ──► aplicación     ──► camión llega ──► se escanea el QR de la factura
                                                        ──► el vale ya está, en nuestra unidad:
                                                            sólo se cuenta y se cierra
```

## 3. Lo medido (2026-11-24)

`pg-prod` (`system_identifier` 7688376744939610156), sólo lectura. Scripts de la sesión `m1`–`m7` (no
versionados; lo que dicen va aquí). **CL005 se mide aparte**: emite el 98 % de los renglones de
factura recibidos (facturas de miles de renglones con unidad `ACT`) y no se parece al resto.

**1. El proveedor ya nos manda su catálogo, en cada factura.** 30 días: 128,027 de 128,084 renglones
de CFDI de proveedores de compra traen `NoIdentificacion` (su código). Sin CL005: 2,797 renglones, 59
proveedores, 1,196 pares (proveedor, descripción) distintos. El código de barras sirve poco: de todos
los renglones (con CL005), sólo 176 traen un GTIN válido que exista en `catalog.product_barcodes`.

**2. La historia enseña el emparejamiento, sin capturar nada.** 60 días: 1,335 facturas de acreedores;
522 se juntan 1 a 1 con su aplicación `X-A-20` (mismo proveedor, total ±$1, fecha ±20 días; 24
ambiguas); dentro, 3,427 de 4,429 renglones ↔ renglón de Kepler por importe neto (±0.5 %, único).

| Control | Real | Placebo (renglón al azar del mismo documento) |
|---|---:|---:|
| Equivalencias (proveedor, código) aprendidas | 1,198 | — |
| Códigos vistos 2+ veces que caen **siempre en el mismo SKU** | **722 de 733 (98.5 %)** | 27 de 733 (3.7 %) |
| Factor de unidad estable por código | 697 de 733 (95 %) | — |

**El factor importa**: en el 70 % de los renglones emparejados (2,405) Kepler registra la cantidad de
la factura × un entero (el proveedor factura cajas; nosotros recibimos paquetes o piezas); igual sólo
en 746 (21.8 %). Es la conversión a mano del [anexo R §3b.5](FASE_PQ_ANEXO_RECEPCION_EN_KEPLER.md).

**3. Lo que ya existe y se queda corto.** `commercial.supplier_item_aliases` (`[RE.53]`, se aprende al
dar por buena una factura en Recepción): 335 equivalencias de 43 proveedores desde el 2026-11-09, ya
con `unidad_proveedor` y `box_factor`, pero **la llave es la descripción normalizada**, no el código del
proveedor. Y la lista de costos por proveedor de Kepler (`kdpv_prov_prod`, 88,122 filas) cubre el 92 %
de los renglones comprados en 90 días, pero guarda **nuestra** descripción (96.6 %): no es el catálogo
del proveedor.

**4. El universo.** 90 días de órdenes de entrada: 3,863 pares (proveedor, producto), 268
proveedores, $172.4 M. Concentrado (por cabecera, 262 proveedores): los 10 primeros son el **52.9 %**
del dinero, 20 el 65.4 %, 40 el 79.1 %.

**5. La factura existe antes que el camión.** En 703 cadenas factura → aplicación → orden → vale, la
factura se timbró **antes** de capturar el vale en 690 (98.2 %): mediana **50.5 h antes**, p25 25 h,
p75 99 h. La Suite la recibe (`fiscal.cfdis`, `source = contpaqi_add`) con mediana de **24.8 h** después
del timbrado (p90 34.7 h): si esperamos nuestra descarga, el margen típico antes del camión es ~1 día y
en un cuarto de los casos no alcanza; si el proveedor sube su XML, es de ~2 días.

**6. Cómo llegan hoy las OC** (OC vivas de 30–120 días, sin CL005): 2,616; con un solo vale 2,454
(93.8 %), con 2 vales 72, con 3 o más 39, sin vale 51. En las que tienen vale, de 15,973 renglones:
13,311 surtidos completos, 173 parciales y **2,489 (15.6 %) no se surtieron**. En Kepler la cadena es
lineal: 1 vale → 1 orden de entrada (2,598 de 2,619) → 1 aplicación (2,561 de 2,602) → 1 renglón de
cuentas por pagar. ⚠️ Que una aplicación junte varias facturas **no se sostiene**: probar sumas de 2 o 3
facturas da lo mismo que el placebo (9 contra 24). Lo que el pedido describe (una OC en tres facturas)
hoy no queda registrado como tal: **se hace una OC por factura el día que llega** (§3.8c, medido después).

**7. El hueco de identidad.** 887 de 1,985 aplicaciones de 60 días son de un proveedor sin RFC en el
catálogo de acreedores (`kdxd.c10`) de esa sucursal: por RFC no se ligan a su factura. Por qué, **NO
MEDIDO** (el RFC del acreedor «no es de fiar», [`ERP_KEPLER.md`](../../ERP_KEPLER.md) §3.z.4).

**8. Lo que Francisco pidió validar** (scripts `m8`–`m11`, cada prueba con su control).

*a) «Compras borra el vale y hace uno nuevo» — **confirmado**.* 90 días: 3,312 vales, **221 cancelados
(6.7 %)**; cancelar borra los renglones (0 de 221 los conservan, igual que la OC en el anexo K §3c). En
**78 (35.3 %)** aparece un vale vivo nuevo del mismo proveedor —y de la misma OC cuando la tenía— dentro
de ±1 día; el placebo (un vale vivo con OC y otro vale vivo de la misma OC en ±1 día) da **5.9 %**.
Quién cancela (`c67`, como en la OC): `COMPRAS` 99 · `9EMG` 33 · `30BRC` 21 · `5004` 20 · `30APL` 15. Si
además se BORRAN vales sin cancelarlos no se puede ver: los huecos de folio no sirven (el control,
órdenes de entrada y aplicaciones, tiene los mismos huecos).

*b) «OC grandes se hicieron chiquitas» — **no editándolas**, al menos donde hay testigo.* La OC nacida de
una requisición se puede comparar contra ella (Kepler la copia renglón por renglón): de 858 en 120 días,
**855 siguen iguales** y 2 se achicaron. Ningún documento de compra tiene huecos en la numeración de
renglones (0 de 9,485). Para las OC sin requisición no hay testigo del tamaño original (sólo el respaldo
nocturno lo tendría): **NO MEDIDO**.

*c) «Salieron 4 o 5 OC nuevas» — **sí, y es la regla, no la excepción: la OC se captura al llegar, a la
medida de la factura**.* OC vivas de 7 a 90 días capturadas a mano sin requisición:

| OC del mismo proveedor y sucursal capturadas ese día | OC | Con vale | Vale **el mismo día** que la OC | Un solo vale con el **mismo total** |
|---|---:|---:|---:|---:|
| 1 | 1,109 | 1,073 | 796 (74 %) | 842 |
| 2 | 241 | 238 | 226 (95 %) | 225 |
| 3 | 87 | 84 | 82 (98 %) | 82 |
| 4 o más | 228 | 223 | 202 (91 %) | 216 |
| **Total** | **1,665** | **1,618** | **1,306 (80.7 %)** | **1,365 (84.4 %)** |

⛔ **Control** (que `c68` de la OC no se reescriba al recibir, lo que fabricaría el «mismo día»): de 179 OC
escritas por la Suite con vale, en 157 el vale llegó días después, y **155 conservan la fecha en que la
Suite las escribió** (152 siguen diciendo `SUITE`, según `commercial.purchase_requisitions.kepler_pushed_at`).
El «mismo día» es real. Y las OC de la Suite sí se comportan como pedido previo: 88 % reciben días después.

⇒ **Para 4 de cada 5 OC capturadas a mano, la OC de Kepler no es lo que se pidió: es la factura, pasada a
OC el día que llega.** Cuando un pedido llega en varias facturas se hacen varias OC (556 OC en días con 2
o más del mismo proveedor), porque cada vale cuelga de una OC y lleva una factura. Lo que se pidió de
verdad vive en otro lado: en la OC de la Suite, cuando existe, o fuera del sistema. Para este anexo
significa que **el aviso se empareja contra el pedido real (la OC que escribió la Suite) y no hace falta
crear una OC por factura ni rehacer vales**: en 90 días, 1,306 OC hechas a la medida y 78 vales rehechos
que desaparecerían.

**9. A qué hora se recibe** (la cita; Kepler no guarda la llegada, `c69` del vale es el proxy). 60 días:
los vales se capturan de 6–9 h a 17–21 h según la sucursal; la 08 (621 vales) tiene su pico a las 14 h
(16 %), la 00 (584) a las 9 h (18 %), la 07 por la tarde (19 h, 19 %). De lunes a sábado (domingo: 14).

**10. La factura ligada a su aplicación (`[PQ.150]`, medido el 2026-11-25).** Aplicaciones `X-A-20` vivas
de 60 días (hasta hace 3, sin CL005): 1,938, $114.5 M. **El RFC del acreedor falta en Kepler para 1,147
(59.2 %)**, y `kdm1.c22` no lo suple: es su copia (vacío en las 939 sin RFC). Lo que sí está: el folio
del proveedor en la referencia (`kdm1.c11`), en 1,759 (90.8 %), el mismo que usa Recepción (`[RE.43]`).

| Llave (en orden, cada una uno a uno sobre lo que quedó libre) | Ligadas | Testigo por renglón* | Placebo* |
|---|---:|---:|---:|
| RFC + folio de la referencia (factura entre 0.5× y 2× la aplicación) | 571 | 78 % | 2.0 % |
| Folio + total ±$1 (el acreedor sin RFC) | 295 | 75 % | 4.1 % |
| RFC + total ±$1 + ±20 días (la regla de antes, sobre lo que quedó) | 96 | 93 % | 8.8 % |
| **Total** | **962 (49.6 %, $88.6 M = 77 %)** | | |
| *Antes: sólo RFC + total* | *553 (28.5 %, $47.4 M = 41 %)* | | |

\* Pares con la mitad o más de sus renglones casados por importe (±0.5 %, uno a uno); el placebo es la
misma factura contra otra aplicación del mismo acreedor.

- ⭐ **Las llaves no se contradicen.** El folio no mira el importe y el importe no mira el folio: donde
  cada una sola encuentra factura única, eligen la misma en **458 de 458**.
- **La banda del total** sale de lo medido: sin ella, 3 aplicaciones caían en facturas de $0 y $6.48 que
  repetían el número de folio.
- ⭐ **76 ligas por folio tienen el total distinto, y no es ruido**: 72 son de **dos proveedores**, con la
  aplicación sistemáticamente abajo de su factura (3.3–4.9 % en 46 aplicaciones, 9.0 % en 23), unos
  **$548 mil en 60 días**. Es el caso que valida `[PQ.157]`: ¿hay nota de crédito por esa diferencia?
  NO MEDIDO aquí.
- **Lo que no se liga** (976): 765 aplicaciones ($9.1 M) son de acreedores sin ninguna factura en
  ContPAQi (remisión, personas físicas, `[RE.35.2]`). El nombre del acreedor contra el del emisor
  (`parecidoNombre`, `[RE.59]`) sumaría 35: no entra (sería replicar en SQL otra pieza de Recepción).
- **Costo.** La vista entera: 5,243 pares de toda la historia en 8.3 s. Filtrarla por un proveedor no
  es más barato (el uno a uno se decide contra todos los candidatos; con el filtro el plan se fue a
  92 s): por eso se lee de una matvista que se refresca cada hora.

**Lo que gana la historia de `[PQ.148]`** (mismo método: aprende de lo anterior al 26-oct y se prueba
contra los 30 días siguientes; placebo = el código del renglón vecino):

| | Antes | Con estas ligas, **sólo pares con el total igual** |
|---|---:|---:|
| Equivalencias (estables) | 1,494 (1,396), 60 proveedores | **2,514 (2,348), 133 proveedores** |
| Vistas en 2+ facturas, siempre el mismo SKU | 89.7 % | 89.0 % |
| Acierta con datos que no vio | 99.6 % (placebo 0 %) | 99.5 % (placebo 0.1 %) |
| Renglones con propuesta, proveedores con RFC en Kepler | 60.0 % | 60.8 % |
| … sumando los acreedores sin RFC en Kepler | 39.2 % | **57.3 %** |

⛔ **La historia NO puede aprender de todas las ligas.** Con las 76 de total distinto, sus renglones casan
por accidente, ensucian códigos estables y la cobertura de los proveedores que ya cubría **baja de
60.0 % a 49.3 %**. La vista de PQ.150 publica todas (PQ.157 necesita justo esas); la historia filtra
`diferencia` < $1. Y la última fila sólo se cobra si Recepción busca por el RFC de la factura cuando
Kepler no lo tiene: hoy busca alias e historia **sólo** por el RFC de Kepler.

**11. Camiones con varias facturas (`DP8`, medido el 2026-12-01).** 90 días, 3,090 aplicaciones `X-A-20`
de `analytics.erp_goods_receipts` sin duplicados: cada una con su propio vale (3,090 vales distintos). Se
llamó **entrega** a los vales del mismo proveedor, sucursal y día capturados con ≤ 60 min entre uno y el
siguiente (la hora es la de captura del vale, `fecha_recepcion_fuente = 'vale'`: lo más cercano a la
llegada que guarda Kepler). Con 30 y 120 min la cifra apenas se mueve (33.2 % a 37.4 % de los vales).

| | Valor |
|---|---:|
| Entregas | 2,385 |
| Con 2 o más vales | **387** (227 con 2 · 69 con 3 · 54 con 4 · 37 con 5+ · máximo 11) |
| Vales y dinero en esas entregas | **35.3 % · 47.3 %** |
| Cada vale con una factura distinta (referencia útil, ≥ 3 dígitos, sin `S/N`) | **359 de 387**; sólo 14 parten una factura en dos vales |
| Traen varias OC · alguna factura sin OC · una sola OC | **233 (60 %) · 89 (23 %) · 70 (18 %)** |
| El mismo SKU en 2+ vales del mismo camión | **115 de 387 (29.7 %)**; 495 de 6,141 pares entrega–SKU |
| Sucursal 08 | 85 de 574 entregas; 33.8 % de sus vales; hasta 11 vales por camión; capturarlos toma mediana 9 min (p90 41) |

Un caso de la 08, 19-nov: cuatro vales de un mismo proveedor capturados de 16:55 a 16:58 (folios
consecutivos), cuatro facturas distintas, sólo una con OC, cada una en otra unidad (CJA, PZA, PAQ,
PAQ+PZA); $99,216.50 con impuestos (el importe `c16` es la suma de sus renglones × 1.08: IEPS 8 %).

**Lo que le pide a la interfaz:** (a) el proveedor arma **la entrega**, no la OC: cada factura se empareja
contra lo pendiente de **todas** sus OC abiertas en esa sucursal (DP3); (b) la factura sin OC entra a la
cita, marcada, y Compras elige su OC o la aprueba (DP2); (c) el Andén **cuenta el camión por producto** y
reparte lo contado entre los vales, porque en casi un tercio de esos camiones el mismo producto viene en
dos facturas y físicamente no llega separado. Una consulta de 90 días con los renglones superó 45 s y se
acotó (ONBOARDING §8.0b, punto 78: una a la vez, `statement_timeout` corto); la agrupación es un **proxy**.

**12. Un camión, varios orígenes: fleteras y logística interna (medido el 2026-12-01, 90 días).** Francisco:
*«una cita con camión trae varios proveedores, por ejemplo logística interna y fleteras»*. Dos fuentes distintas:

- **Compras:** el vale **no guarda el transporte** (en 347 vales de la 08 de 30 días, ninguna columna de unidad
  o chofer viene llena; `c83`/`c84` sólo se llenan en `U-D-40`/`U-D-41`). Proxy: vales de **distintos**
  proveedores capturados en la misma sucursal, por el mismo usuario de Kepler (`c67`), con ≤ 10 min entre uno y
  otro. 202 grupos juntan 2+ proveedores (19.5 % de los vales, 17.8 % del dinero; hasta 8 proveedores), pero
  de 433 pares sólo 14 se repiten en 3+ días. **Control:** de los días en que **ambos** entregaron, ¿en cuántos
  llegaron juntos? En **CEDIS (00)** casi siempre (dos pares 4 de 4; un grupo de 4 proveedores 3 de 3–4): la
  huella de una fletera que consolida. En la **07 y la 08** no: son proveedores de entrega casi diaria que
  coinciden por azar (un par, 5 de 49 días). De los proveedores de CEDIS, tres traen dirección de Guadalajara y
  el resto no trae dirección: la fletera es **probable, no probada**, y quién es no está en ningún dato. Es un
  mínimo: no ve a la fletera de visita menos frecuente ni lo que capturan dos personas.
- **Logística interna:** sale de las guías de embarque (`analytics.erp_shipment_stop_closure`, paradas tipo
  traspaso con su sucursal destino). **1,601 llegadas** de 1,392 viajes; **478 (29.9 %) traen 2+ traspasos**, que
  son el **64.8 %** de los traspasos; hasta 18 en una llegada; 100 viajes visitan 2+ sucursales y 31 llevan
  además clientes. La 08: 184 llegadas, 37 con varios traspasos. El 97 % de esas paradas tiene registrada su
  recepción. Kepler **sí** guarda unidad, placas, chofer y paradas del viaje. No medido: si el camión interno
  recoge mercancía de proveedores en el camino.

**Lo que cambia:** la cita es la **llegada de un camión**, con N documentos de uno o varios orígenes —facturas de
proveedores (cada una un vale, DP8) y traspasos (cada uno su recepción)—, no «la entrega de un proveedor». El
proveedor declara en su aviso **quién lo trae**; las facturas de una misma fletera se juntan en una cita; la cita
de logística interna puede nacer sola del embarque; y el reclamo se separa: faltante contra la factura al
proveedor, daño en el camino a la fletera, diferencia de traspaso a CEDIS (DP12–DP14).

**13. El renglón de la factura en la unidad de su OC (C0 de `[PQ.149]`, medido el 2026-12-01).** El aviso compromete
cantidades contra la OC antes del camión, así que primero hay que poder llevar la cantidad facturada (en la unidad
del proveedor) a la unidad de la OC sin adivinar. Las reglas son puras y viven en
`libs/contracts/src/http/supplier-delivery-notice.contract.ts`: código del proveedor → SKU por la equivalencia de
PQ.148 → cantidad × `factor_kepler` → escala contra el precio de la OC (la regla de PQ.157, pasada a TypeScript) →
cantidad y precio en la unidad de la OC. Tres testigos contra prod, sólo lectura, 60 días:

| Testigo | Resultado |
|---|---:|
| (a) la escala en TypeScript contra la vista SQL de PQ.157, sobre la misma entrada | **9,802 de 9,802 (100.0 %)** |
| (b) cantidad facturada × factor aprendido = cantidad que Kepler aplicó del mismo SKU | **5,043 de 5,319 (94.8 %)** |
| (c) la escala que sale del precio facturado = la que sale del precio aplicado | **3,434 de 3,441 (99.8 %)** |
| informativo: mismo igual/sube/baja con el precio facturado que con el aplicado | 3,166 de 3,441 (92.0 %) |

(a) es la prueba de que la regla escrita dos veces dice lo mismo (si alguien cambia una, se nota). (b) es la cifra
honesta de la cantidad: el 5.2 % restante son entregas parciales, cambios de unidad o capturas distintas, y por eso
la cantidad del aviso se **propone** y el Andén la **coteja**. De 8,079 conceptos de factura, quedan en la unidad de su
OC y cuadran **2,461 (30.5 %)**; el resto se detiene en: sin equivalencia 13.8 %, precio distinto 12.1 %, sin OC
11.8 %, equivalencia aprendida después 10.9 %, equivalencia inestable 9.9 %, sin código 8.5 %, factor inestable 1.7 %,
otra escala sin factor 0.7 %. 16 pruebas unitarias con casos de respuesta conocida; 8 de 8 mutantes en rojo (uno, la
banda de 2× a 3×, pasaba en verde hasta que se agregó el caso del borde).

**14. Lo pendiente de cada renglón de OC, en la unidad de la OC (C0 de `[PQ.149]`, medido el 2026-12-01).** El aviso
no puede comprometer contra el `c24` de Kepler: resta lo recibido **crudo, sin convertir**. En la 08 (30 días), los
2,025 renglones de vale ligados a su OC copian la etiqueta de la OC (100 %), pero **585 (29 %) se capturan en otra
escala** (la OC en caja, el vale por pieza, con la etiqueta de caja). La regla nueva, `pendienteDeLaOc` (mismo
contrato): lo pedido (`kdm2.c9`) menos cada vale vivo ligado (`c20..c23`), **cada uno llevado a la unidad de la OC con
su propia escala** (`elegirEscala`: su precio contra el de la OC y la ficha). Prod, sólo lectura, OC de 90 días:

| Testigo | Resultado |
|---|---:|
| Renglones de OC (sin canceladas) / con al menos un vale | 17,370 / 14,295 |
| Escala sin decidir: pendiente **NO MEDIDO** | 10 |
| (1) sin cambio de escala, igual al `c24` de Kepler | 11,887 de 13,094 (90.8 %) — **11,887 de 11,895 (99.9 %)** sin contar donde Kepler no descontó |
| (2) con cambio de escala: el nuestro no queda negativo / el `c24` sí | 1,058 de 1,191 (88.8 %) / 861 (72.3 %) |
| (3) OC que Kepler da por completas (`F`): el nuestro en cero | **9,757 de 9,757** |

De las 1,207 diferencias de (1), **1,199 son de Kepler**: el renglón tiene un vale vivo y su `c24` sigue igual a lo
pedido (829 en OC `N`, 286 en `R`, 87 en `F` y 5 en `A`). Es el «N con un vale vivo y el pendiente intacto» del anexo R,
ya contado. Quedan 8 diferencias sin explicar. De los 133 negativos de (2), 43 se pasan hasta 10 % y 90 más: es
**mercancía recibida de más**, comprobado por el precio (un caso: 5 cajas de 20 pedidas a $1,138.89; el vale trae 900
piezas a $56.944425 = $1,138.89 por caja → 45 cajas). Se dice, no se recorta: para el aviso es «excede lo pendiente».
23 pruebas unitarias; 5 de 5 mutantes en rojo (restar crudo, convertir al revés, escala sin decidir tratada como la
misma, recortar a cero, no marcar el cambio de escala). La medición con la función del contrato da lo mismo que con
el cálculo del guion.

**15. Las tablas del aviso (C1 de `[PQ.149]`, 2026-12-01).** Migración `20261201194952`; no escribe en Kepler.

| Pieza | Qué guarda | Qué NO guarda |
|---|---|---|
| `commercial.supplier_delivery_notices` | el aviso = **una factura** (DP6, DP8): sucursal, proveedor de Kepler y su factura en `fiscal.cfdis` (llave por tenant); estado y, si se cancela, motivo, quién y cuándo | lo del CFDI (emisor, receptor, folio, total, estatus SAT): se lee de `fiscal.cfdis` |
| `commercial.supplier_delivery_notice_lines` | un renglón por concepto (su posición en el XML) con la **decisión y su foto**: producto, factor, renglón de OC, precio de la OC sin impuestos, escala, comparación, estado, cantidad que compromete en la unidad de la OC y si la liga fue la propuesta o la puso la persona | lo que trae el XML (código, descripción, cantidad, importe): un CFDI timbrado no cambia |
| `commercial.v_supplier_delivery_in_transit` | lo **en camino** por renglón de OC: la suma de lo que comprometen los avisos confirmados | — es derivada; **NULL** si un renglón ligado no trae cantidad (y dice cuántos), nunca cero |

Una factura, un aviso vivo (índice único parcial: el «UUID no usado en otro aviso» de §4); cancelar no borra y libera
la factura. Los renglones son inmutables y el estado de cada uno tiene que ser coherente con lo que guarda, en los tres
grupos del contrato: **ligado** (cuadra, precio distinto, excede lo pendiente: con cantidad), **sin cantidad** (los
problemas de escala: con OC, sin cantidad) y **sin liga** (sin OC). Medido antes, sólo lectura: las 2,333 facturas
recibidas de proveedor de 60 días en `fiscal.cfdis` traen su XML (de ahí salen los conceptos); `conceptos_count` sólo
viene lleno en 718, así que no sirve para contarlos; estatus SAT 2,222 vigentes, 96 desconocidos y 14 cancelados (la
API valida y declara el desconocido). Probado contra Postgres real —la base vacía que arma el CI, como `app_runtime`,
en una transacción que se revierte—: 63 comprobaciones y **14 de 14 mutantes en rojo** (quitar el REVOKE, UPDATE por
tabla, índice no único, único sin filtro, sumar sólo lo que se sabe, contar cancelados, coherencia sin la comparación,
sin llave a la factura, llave del renglón sin tenant, RLS abierta, liga a medias, «misma» escala con cualquier factor,
un estado de más en el CHECK, `sin_precio` en otro grupo). La migración sube, se repite, baja y vuelve a subir. La
prueba con el payload de la pantalla (regla 13) es del endpoint, en el tramo siguiente.

**Lo que estas tablas no resuelven:**
- **(a) El doble conteo con un vale capturado a mano.** Un aviso deja de estar en camino sólo si se cancela. Mientras
  la Suite no escriba el vale (`[PQ.112.4]`) ni el Andén reciba por factura (`[PQ.153]`), un vale capturado en Kepler
  descuenta la OC (punto 14) y el aviso sigue en camino: lo «por surtir» saldría de menos. Ligar el aviso a su vale por
  la referencia no es confiable (sólo 24 % de los vales lleva el folio de su factura). Falta el estado «recibido» y
  quién lo pone: va con `[PQ.153]`.
- **(b) Un concepto repartido en dos renglones de OC** (el mismo producto en dos OC) no cabe: un concepto, una liga.
  Cuántas veces pasa: **NO MEDIDO**.
- **(c) Conceptos que no son mercancía** (flete, maniobras) entran «sin liga»; cuántas facturas los traen: **NO MEDIDO**.
- **(d) La cita** (el camión y quién lo trae, DP12) no vive aquí: `[PQ.156]`.

**16. La API del aviso (C2 de `[PQ.149]`, 2026-12-01).** `compras/avisos-entrega`, con la llave nueva
`COMPRAS_AVISO_ENTREGA` **sin repartir** (a qué puestos va lo decide Edgar: DP1 dice quién empareja) y el alcance por
sucursal de Almacén (proponer y ver piden VER la sucursal; confirmar y cancelar, ESCRIBIR en ella). No escribe en Kepler.

| Ruta | Qué hace |
|---|---|
| `GET propuesta?uuid=&sucursal=[&proveedor=]` | lo que la Suite propone para una factura recibida; **no escribe** |
| `POST /` | confirma: cada concepto con su renglón de OC o ninguno; el servidor vuelve a evaluar todo |
| `GET :id` | el aviso, con cada concepto leído del XML |
| `POST :id/cancelar` | con motivo; no borra, sale de lo en camino y libera la factura |

Cómo decide (las reglas viven en el contrato y son las que se midieron en los puntos 13 y 14):
- **El proveedor.** El RFC de la factura lleva a proveedores de Kepler por el RFC del acreedor (`kdxd`) y por la liga
  ya aprendida de `[PQ.150]`. Si uno solo tiene OC abiertas en la sucursal, es ése; si no, la persona elige, y no se
  acepta uno al que el RFC no lleva. Medido (prod, sólo lectura, 1,232 facturas recibidas de 30 días): **578 llevan a
  un solo proveedor con OC** en 90 días, 27 a dos, y 611 a ninguno con OC (340 a uno sin OC y 271 a ninguno:
  probablemente gasto, no mercancía).
- **Las OC.** Las que esperan mercancía: N, A o R de los últimos 120 días (la ventana de `/compras/oc-abiertas`). No se
  usa la `cerrada` de `analytics.erp_purchase_orders`: ahí una OC con un solo vale convertido ya cuenta como cerrada, y
  una R todavía espera renglones.
- **Lo pendiente** de cada renglón: lo pedido, menos los vales vivos llevados a la unidad de la OC (punto 14), menos lo
  en camino de otros avisos. Si no se puede medir, se dice.
- **Cada concepto** va al renglón de su producto con el mejor estado (cuadra, excede lo pendiente, precio distinto, sin
  cantidad) y, entre iguales, al de la OC más vieja. Lo que toma un concepto ya no está para el siguiente de la misma
  factura. **Pasa sola** si todo cuadra y lo pendiente se midió.
- **Confirmar.** La persona puede dejar la propuesta (`propuesta`), cambiar el renglón o quitar la liga (`persona`), o
  ligar a mano con su factor un código que la historia no conoce. Si liga sin factor algo que la historia no lleva a
  ese producto, se le pide. Los avisos del mismo proveedor y sucursal se confirman de uno en uno, para que dos no
  comprometan el mismo pendiente; la misma factura dos veces es un conflicto (409).
- **La factura** tiene que ser de ingreso, recibida, en pesos y no cancelada en el SAT; si el SAT no la ha confirmado,
  se dice. Las 2,333 facturas recibidas de 60 días vienen en pesos (MXN).
- La tabla ganó `oc_pending_before`, lo pendiente al decidir: sin él, un aviso guardado no podría decir si su
  «cuadra» comprobó la cantidad.

Probado: reglas del contrato, 39 pruebas con 9 de 9 mutantes en rojo; arranque del módulo, 14 pruebas (rutas, llave,
errores, la entrada basura y el alcance antes de la base); **contra Postgres real**, 11 pruebas con el payload de la
pantalla. Esas 11 cubren la equivalencia que la vista REAL de `[PQ.148]` aprende de una compra sembrada, el vale en
piezas contra la OC en cajas, lo en camino que le quita pendiente a la siguiente factura, cancelar, dos personas con la
misma factura a la vez, la otra empresa (RLS), las negativas, la base sin la historia calculada y el concepto sin código
ligado a mano. La prueba de la tabla da 65/0/0 con 15 mutantes y va en el job `pruebas-db` del CI (informativo). La de
la API contra base real corre **sólo en local**, como la de `[PQ.157]`: el CI no la corre.

**Revisión independiente antes del PR (2026-12-01).** Una revisión del diff con ojos frescos no encontró nada que
bloquee y sí cuatro defectos chicos, confirmados; al escribir la prueba de uno salió un quinto. Los cinco se
corrigieron, cada uno con su prueba y su mutante en rojo (5 de 5):
- un concepto **sin código del proveedor** (el atributo es opcional en el CFDI 4.0; 17 de 173 en el humo) no se podía
  ligar ni con el factor a mano: la regla cortaba en «sin código» antes de mirar la equivalencia de la persona. Ahora la
  liga a mano no pide código; la propuesta sigue dejándolo sin liga;
- el **factor escrito a mano** no tenía techo: 1e13 no cabe en `kepler_factor numeric(18,6)` y era un 500. Ahora va de
  0.0001 a 100,000 en el contrato y en el servicio;
- sin la historia de `[PQ.150]` calculada, el proveedor salía **una vez por sucursal** (`kdxd` trae un renglón por
  sucursal) y nunca se elegía solo; y la propuesta **tronaba**, porque las equivalencias se leían igual de una vista que
  depende de esa matvista. Hoy no pasa en prod (está calculada), pero la nota decía que se seguía sin ella y no era cierto;
- el **motivo de cancelar** se contaba en unidades UTF-16 y el `CHECK` de la base en caracteres: cinco emojis pasaban
  aquí y eran un 500 allá. Ahora se cuentan caracteres, y el repo convierte ese `CHECK` (y el número que no cabe) en 400.

**Humo contra prod (sólo lectura, 2026-12-01).** La función real de la propuesta sobre las 20 facturas de 4 días de
proveedores con OC abiertas en la 08 (las tablas del aviso todavía no existen en prod: se leyeron como vacías). **Corre:
0 errores, mediana de 202 ms por factura y máximo de 522 ms**, leyendo 477 renglones de OC, todos con su pendiente
medido. El proveedor se resolvió solo en 19 de 20; en la otra el RFC lleva a dos y la persona elige. De 173 conceptos,
**92 (53 %) no tienen equivalencia aprendida**, 17 no traen código, 9 cuadran y ninguna factura pasa sola. Es el
techo que ya midió la regla del 100 % en la 08 (6.8 %): la pantalla `[PQ.151]` va a vivir de la liga a mano, y cada
una enseña a la historia. Los 21 «excede lo pendiente» **no son un testigo**: buena parte de esas facturas ya tiene su
vale capturado, así que la OC ya descontó esa mercancía (el caso (a) del punto 15). En 19 de 20 el SAT todavía no
confirma la vigencia: con facturas de días es lo normal, y se dice.

## 4. Cómo se lleva a la Suite

**Un concepto nuevo, de la Suite: la cita.** Es lo que el sector ya le pide al proveedor (§1): una
fecha y una ventana en el andén de una sucursal, con **sus facturas** adentro —cada una un **aviso de
entrega**: la factura validada, con cada renglón emparejado a un renglón pendiente de sus OC—. Vive en
la Suite (dato propio, como un reclamo); **no escribe en Kepler** hasta que el almacén cuenta y cierra.
Sacar la cita ES emparejar: no hay cita sin facturas emparejadas.

1. **La OC se ve en el idioma del proveedor.** Con la equivalencia, cada renglón dice también su código,
   su descripción y su unidad («24 CJA = 576 PAQ»). Es lo que pidió Francisco: que al pedir no quede duda.
2. **El proveedor sube su factura** (el XML, o el UUID si la Suite ya la bajó del SAT). La Suite valida
   antes de mostrar nada: emisor = el proveedor de la OC, receptor = Mega Dulces, no cancelada, UUID no
   usado en otro aviso.
3. **La Suite propone, el proveedor confirma.** Cada renglón de la factura se empareja contra los
   pendientes de **sus** OC abiertas de esa sucursal: primero por su código (equivalencia), luego por
   descripción y cantidad × factor. Lo que no cuadra lo resuelve él; lo que la OC no tiene se marca
   (DP2). Una factura puede cubrir varias OC (DP3).
4. **Confirmar compromete la OC en la Suite.** La OC pasa a decir, por renglón: pedido · **en camino**
   (con qué factura) · por surtir. Compras ve **antes del camión** lo que no va a llegar (hoy el 15.6 %
   de los renglones) y decide (cancelar el saldo es `[PQ.110]`, ya existe).
4b. **El proveedor elige fecha y ventana** entre las que abre el almacén de esa sucursal (DP7). El
   almacén ve su día: quién viene, a qué hora y con qué facturas.
5. **Llega el camión → `/almacen/anden` recibe por cita.** Se escanea el QR de la factura (trae el UUID)
   o se abre la cita del proveedor; los renglones ya están en nuestros productos y en nuestra unidad. Se
   cuenta, y las diferencias van a reclamo (WMS-REC.8) en vez de borrar y rehacer el vale (§3.8a).
6. **El vale ES la cita** (Francisco, 2026-11-24; anexo R §3c y DR7): al confirmarla se escribe el vale
   `X-A-37`, **uno por factura** (DP6), con su referencia, y eso descuenta la OC en Kepler antes del
   camión. Si el camión no llega en su ventana, el vale se da de baja. Al llegar, el almacén **rastrilla
   en vivo** (código de barras, caducidad, cantidad) y eso es la orden de entrada (`[PQ.112.6]`, D37).
   Hasta que la Suite escriba en Kepler (`[PQ.112.4]`), la cita sirve igual para contar y el vale se
   captura en Kepler.
6b. **La aplicación valida el costo** (`[PQ.157]`, anexo R): con la equivalencia de este anexo, cada
   renglón de la factura se compara contra el precio de la OC; hoy 13.1 % llega a otro costo.
7. **Lo confirmado enseña.** Cada renglón confirmado por el proveedor y luego por el conteo refuerza la
   equivalencia (proveedor, código) → producto con su factor: el catálogo del proveedor se construye
   solo, con dos testigos independientes.

**Qué NO incluye:** la aplicación ni la cuenta por pagar (`[PQ.114]`, ⏸️); la lista de precios del
proveedor (DP4, después); pagos y estado de cuenta en el portal (eso es PGP); devoluciones `X-D-40`.

### 4b. La pantalla de `[PQ.151]`, por escrito antes de construirla (`diseno` §0a, 2026-12-02)

Medido en prod en sólo lectura el 2026-12-02, una consulta a la vez (scripts en el scratch de la sesión, fuera del repo).

**1. Propósito.** Cerrar UN acto: que una factura del proveedor quede emparejada con sus OC (el aviso confirmado)
antes de que llegue el camión. La frase: *«¿qué trae esta factura de mis órdenes?»*.

**2. Quién entra.** Compras (escalón A). En 30 días el detalle de una OC abierta se abrió **1,006 veces en 25 días**
(compras, compras_operaciones, gerente_compras, auxiliar_compras, encargado y auxiliar de tienda, facturación,
finanzas, dirección), y el seguimiento lo registran compras_operaciones y gerente_compras (262 veces en 17 días). La
llave `COMPRAS_AVISO_ENTREGA` está sin repartir: a quién va es de Edgar (regla 20). Propuesta: los dos puestos que dan
seguimiento.

**3. El estado real.**
- **La sucursal no sale de la factura.** De 1,931 pares (factura, sucursal posible) de 30 días, **1,777** son de
  facturas cuyo proveedor tiene OC abiertas en más de una sucursal. Contra la verdad (502 facturas ya aplicadas, la
  sucursal de su `X-A-20`): con dos o más candidatas (320), la regla «sus productos están en las OC de esa sucursal»
  decide en 122 y acierta en 101; «la sucursal de la última OC» acierta en 130 de 320; el azar, en 87. Ninguna alcanza
  para decidir sola. **Por eso se entra desde una OC**, donde la sucursal y el proveedor ya están dichos.
- **El margen.** De 982 facturas aplicadas (60 días), **181 (18 %) ya estaban aplicadas en Kepler cuando llegaron a la
  Suite** y 349 (36 %) se aplicaron el mismo día; mediana 0 días, p90 4.9. Con nuestra descarga del SAT, el escalón A
  llega a tiempo a cerca de la mitad de las facturas; la otra mitad es del escalón B (punto 12).
- **Cuánto lista una OC.** De 338 pares (sucursal, proveedor con OC abierta), 94 tienen alguna factura de 15 días sin
  aplicar: mediana 2, p90 7, máximo 18. La lista cabe en el panel de la OC.
- **Qué propone.** En el humo del 2026-12-01 (punto 16), el 53 % de los conceptos no tiene equivalencia aprendida, 17
  de 173 no traen código y ninguna factura pasa sola. La pantalla vive de la liga a mano (renglón + factor), así que
  **el factor se comprueba con el precio antes de confirmar**.
- **El documento.** De las 1,278 facturas recibidas de 30 días, la Suite tiene el XML de las 1,278 y el PDF de
  ninguna: «Ver la factura» baja el XML y lo dice.

**4. Qué ve, en qué orden.** (a) En el detalle de la OC (el panel que ya existe en Órdenes abiertas), «Facturas del
proveedor, 15 días»: las que faltan por emparejar, la más nueva primero (folio, fecha, total con IVA, «Emparejar»);
las emparejadas, con su aviso; las que Kepler ya aplicó, en una línea con su conteo. (b) La página de emparejar:
arriba la factura y contra qué proveedor y sucursal se compara; el veredicto en una línea («4 de 12 van solos a su
OC · 8 piden tu decisión»); los conceptos en el orden del XML, cada uno con su renglón de OC, la cantidad en la unidad
de la OC, el precio facturado contra el de la OC (sin impuestos) y el estado en palabras; un solo botón,
«Confirmar aviso». Abajo, lo que queda por surtir de cada renglón de OC después de esta factura.

**5. Qué no ve.**

| Pieza | Decisión | Por qué |
|---|---|---|
| Facturas de otros proveedores | fuera | la página es de UNA factura contra las OC de su proveedor |
| La escala y la ficha (`c81`/`c84`) | sólo si fallan | el estado lo dice en palabras («la OC y la factura no están en la misma unidad y la ficha no lo resuelve») |
| La equivalencia aprendida en detalle | fuera | se ve su efecto: el renglón propuesto y el factor |
| Las facturas ya aplicadas en Kepler | una línea con su conteo | no hay nada que emparejar; listarlas sería ruido |

**6. El mapa de desglose.**

| Cifra | Se abre en | Qué contiene | Endpoint |
|---|---|---|---|
| «N por emparejar» (panel de la OC) | la lista, en el mismo panel | folio, fecha, total con IVA, aviso | `GET compras/avisos-entrega/facturas` (nuevo) |
| El total de la factura | «Ver la factura» | el XML | `GET compras/avisos-entrega/facturas/:uuid/xml` (nuevo) |
| La cantidad y el precio de un concepto | su fila | la cantidad facturada × factor, en la unidad de la OC; el precio de la factura contra el de la OC | `GET …/propuesta`, `POST …/evaluar` (nuevo) |
| Lo pendiente de un renglón de OC | «Lo que queda por surtir» | pedido − recibido en vales vivos − en camino − lo que toma esta factura | `GET …/propuesta` |
| Un aviso confirmado | su página | la factura y cada concepto con lo que se confirmó; cancelar | `GET …/:id` |

**7. Accesibilidad.** Todo se hace con el teclado: el renglón se elige en un selector con búsqueda por SKU, producto o
folio de OC; el factor es un campo numérico que acepta coma de miles; Enter no confirma. El estado va en palabras,
nunca sólo en color. Al ligar a mano, la pregunta del factor dice las dos unidades («¿cuántas PZA de la OC trae cada
CJ facturada?») y el resultado se ve antes de confirmar.

**8. Ligas.** Viene de la OC (Órdenes abiertas) y de la factura del SAT (`fiscal.cfdis`). Va al aviso guardado, a lo
«en camino» de la OC (`[PQ.152]`) y al Andén (`[PQ.153]`). En cada concepto se ve el folio y el renglón de la OC; arriba,
el folio y el UUID de la factura.

**9. ¿Le toca a esta pantalla?** Emparejar sí (Compras). Recibir es del Andén (`[PQ.153]`); cancelar el saldo de la OC
ya vive en su detalle (`[PQ.110]`); la lista de precios es `[PQ.155]`.

**10. La maqueta.**

```
Compras › Órdenes abiertas › Emparejar factura                                     [Volver a la orden]
Factura A-1234 · 28/11/26 · $48,210.55 con IVA · SAT sin confirmar · Ver la factura (XML)
Contra las OC abiertas de <proveedor> en <sucursal>. No escribe en Kepler.
──────────────────────────────────────────────────────────────────────────────────────────────────────
4 de 12 conceptos van solos a su orden · 8 piden tu decisión
──────────────────────────────────────────────────────────────────────────────────────────────────────
# Concepto (del proveedor)      Facturado  Renglón de la OC                       En la OC     Precio sin imp.     Estado
1 GP1K Gomita panda 1 kg         5 CJ      [08-234 · r3 · 12345 Gomita panda ▾]   60 PZA        20.00 · OC 20.00   Va sola
2 —    Bolsa regalo              10 PZA    [Sin liga ▾]                            —             —                  Sin código: elige su renglón
3 X77  Paleta mango               2 CJ     [08-234 · r5 · 4567 Paleta mango ▾]    ¿Cuántas PZA trae cada CJ? [ 24 ]  48 PZA · 3.10 · OC 3.10  Ligado a mano
…                                                                                              [Confirmar aviso]
Lo que queda por surtir (renglones de las OC de este proveedor en la sucursal)
```

**11. Criterios de aceptación.** Carga con datos reales en menos de 1 s (humo: mediana 202 ms); cada concepto se liga,
se cambia y se deja sin liga con el teclado; un factor mal escrito se ve como «precio distinto» **antes** de
confirmar; salir con cambios sin guardar pregunta; un doble clic en Confirmar manda uno; 44 px al dedo; contraste AA;
prueba visual en los tres perfiles.

**12. Lo que la interfaz NO puede resolver.** (a) La sucursal de una factura que no se abre desde una OC (medido en el
punto 3). (b) La factura que llega tarde: el 18 % ya está aplicada al llegar; es del escalón B (`[PQ.154]`, DP1). (c) La
llave sin repartir (Edgar). (d) El vale ya capturado y todavía sin aplicar: la OC ya descontó esa mercancía y el concepto
sale «excede lo pendiente»; sin la liga vale ↔ factura (24 %) no se distingue. (e) El factor escrito a mano se guarda
contra la unidad de la OC (la escala sale «misma»); aprender de él es §4.7, después.

**Revisión independiente antes del PR (2026-12-03).** Una revisión del diff con ojos frescos encontró cinco cosas; se
verificaron una por una y se corrigieron, cada una con su prueba y su mutante en rojo (7 de 7):
- **El campo del factor perdía el cursor entre tecla y tecla** («24» llegaba como «2»): la tabla rehacía todas sus filas
  en cada cambio. Ahora sigue a cada concepto (`rowTrackBy`). La prueba visual lo midió tecleando de verdad, letra por
  letra: con el código de antes, `{"valor":"2","foco":false}`.
- **Una fila cambiada mostraba el resultado de la propuesta mientras se revisaba**, y si la revisión fallaba se quedaba
  así: «Cuadra con su orden» para un renglón de otro producto. Ahora dice «Revisando…» (y «Sin revisar» si falla), no
  cuenta en la tira ni le resta a lo que queda por surtir.
- **El XML se bajaba de cualquier factura recibida del tenant** con la llave de avisos (lo de `FISCAL_CFDI_VER`). Ahora
  sólo de las facturas del proveedor con que se empareja.
- **La lista del proveedor junta los RFC que la Suite aprendió de la liga «folio + total» de `[PQ.150]`**, que no usa
  RFC. Medido en prod: de 192 proveedores con OC abierta, 16 tienen aprendido un RFC distinto al de Kepler y por ahí
  entran **33 de 295** facturas de 15 días; puede ser otra razón social del proveedor o una liga equivocada. Quitar esa
  fuente dejaría sin lista a los 47 proveedores sin RFC en Kepler, así que la fila **lo dice**: «emitida con el RFC …,
  que no es el de Kepler».
- El 404 del XML llegaba como Blob y se leía «estado 404» en vez de su porqué; volver a lo propuesto dejaba el error de
  una revisión anterior con «Reintentar».

## 5. Decisiones a firmar

> ⛔⛔ **DP1 FIRMADA por Edgar el 2026-12-05: (a) cuenta de proveedor, directo.** La Suite **se abre a
> usuarios externos**. No es el respaldo (c): es el destino, de una vez. Viene junto con el reparto que
> firmó en el [anexo R](FASE_PQ_ANEXO_RECEPCION_EN_KEPLER.md) §6 —*«el proveedor escribe el vale de
> entrada y recepción la orden de entrada»*—, que convierte a este anexo en **el camino principal**, no
> en un complemento. Tarjeta: [`MegaDulces_PM#138`](https://github.com/edgarcg-01/MegaDulces_PM/issues/138).
>
> ⛔ **Condición de la firma: abrir la Suite a externos lleva su propia revisión de seguridad ANTES de la
> primera cuenta viva.** Medido en prod el 2026-12-05 (sólo lectura): el mecanismo de usuario externo ya
> existe (`kind='cliente'`, rol `customer_b2b` acotado a su `customer_id`), pero lo han usado **3 cuentas
> y sólo 2 entraron alguna vez** — existe y está **sin rodar**. Y **no hay rol de proveedor**: el
> acotamiento de hoy es «ve lo de su cliente» y hace falta «ve lo de su proveedor», que es una regla de
> acceso **nueva**, no una ya probada. Alta y baja de cuentas, y qué ve cada uno, siguen sin definir.
>
> ⛔ **Y lo que bloquea sin esperar a nadie:** `COMPRAS_AVISO_ENTREGA` está en **CERO roles** en
> producción, con `commercial.supplier_delivery_notices` y la pantalla de `[PQ.151]` ya desplegadas.
> Regla 20: un módulo no está entregado hasta que su permiso está repartido. El contraste del mismo día:
> `COMPRAS_COSTO_DECIDIR`, repartida a 10 personas, lleva 9 decisiones reales en 2 días.
>
> **Impuestos** (Edgar, 2026-12-05): *«las facturas pueden venir con el importe neto o el IVA desglosado
> según el proveedor»*. El aviso **no infiere** del número impreso: lee el desglose del XML del CFDI, que
> está en las facturas recibidas. Lo guardado conserva la base de Kepler; lo mostrado dice si lleva
> impuestos (`npm run check:montos`).

> **Respondidas por Francisco (Compras) el 2026-11-24 y RATIFICADAS por Edgar el 2026-12-09** (*«estoy de
> acuerdo»*), DP2–DP8 — DP1 ya estaba firmada aparte el 2026-12-05:
> **DP2** (a) se acepta marcado y Compras aprueba · **DP3** sí, renglón por renglón · **DP5** la 08 ·
> **DP6** un vale por factura · **DP7** las ventanas las abre el encargado de almacén de cada sucursal;
> sin cita se recibe, en la fila. **DP4 cambia la recomendación**: «ya que vamos a abrir la Suite a los
> proveedores, el estado de su lista de precios es parte de su responsabilidad; que viva en la Suite y
> que cada cambio lleve autorización hace una doble responsabilidad entre el vendedor y el comprador»
> (`[PQ.155]`). **DP1 ya no está abierta**: Edgar la firmó el 2026-12-05 — (a) cuenta de proveedor, directo (§5).

> **DP8, decidida por Francisco (Compras) el 2026-12-01:** *«la cita es la entrega del proveedor y el vale
> de entrada cada factura que comprende esa entrega; un proveedor puede llegar con un camión y 4 facturas, o
> sea 4 vales de entrada».* Confirma DP6 y fija que **una cita agrupa N vales**: N facturas → N vales →
> N órdenes de entrada → N aplicaciones, cada una con su CFDI. Lo medido la respalda (§3.11: en 359 de 387
> camiones con varios vales, cada vale ya es una factura distinta). Como DP2–DP7, **ratificada por Edgar
> el 2026-12-09**. DP9–DP11 salen de esa medición y son propuestas. **Ampliada el mismo día** (Francisco: *«una cita
> con camión trae varios proveedores, por ejemplo logística interna y fleteras»*): la cita es **el camión**, con
> facturas de uno o varios proveedores y traspasos internos (§3.12); de ahí DP12–DP14, propuestas.

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **DP1** | ¿Quién empareja la factura, y el proveedor entra a la Suite? | (a) cuenta por proveedor (rol `proveedor`, sólo sus OC y citas) · (b) liga firmada por OC, sin cuenta · (c) nadie de fuera: Compras o Almacén empareja la factura al bajarla del SAT | **(a) es el destino; (c) es el respaldo que no espera la firma.** Los proveedores ya sacan citas en las suites de otras empresas del sector (§1): el hábito existe, así que el piloto puede ir directo a (a) con pocos proveedores si Edgar firma abrir la Suite a externos (superficie expuesta, alta y baja de cuentas, qué ve cada uno). Mientras, (c) con la misma pantalla: Compras empareja la factura al bajarla del SAT (~1 día antes del camión, §3.5). (b) se descarta: una liga reenviada enseña precios a quien sea |
| **DP7** | La cita: ¿quién abre las ventanas y qué pasa con quien llega sin cita? | ventanas por sucursal que define el almacén · sin ventanas (sólo fecha) — sin cita: se recibe con fila · no se recibe | **Ventanas por sucursal, las abre el encargado de almacén** (hoy se recibe de 6–9 h a 17–21 h según la sucursal, con picos distintos: la 08 a las 14 h, la 00 a las 9 h, §3.9). **Sin cita se recibe** en el piloto, después de quien la trae; no recibir es una regla comercial que se decide cuando la cita ya funcione. **2026-11-24, Francisco (Compras):** «si la gente llega sin cita también se le recibe, pero va a la fila de recepción» — la regla de negocio coincide; **ratificada por Edgar el 2026-12-09** |
| **DP2** | Lo que la factura trae y la OC no (otro producto, más cantidad) | (a) se acepta marcado y Compras lo aprueba · (b) el portal no lo deja pasar | **(a).** La sustitución existe; bloquearla manda al proveedor de regreso al papel. El Andén cuenta lo que llegó; Compras decide si se queda |
| **DP3** | ¿Una factura puede cubrir varias OC? | sí, renglón por renglón (mismo proveedor y sucursal) · no | **Sí.** El proveedor factura por embarque, no por nuestra OC |
| **DP4** | La lista de precios del proveedor | subirla ahora · después, sobre las mismas equivalencias | **Después.** Es un dato nuevo (su Excel/PDF), no está en Kepler; con la equivalencia por código, cruzarla es directo. Primero lo que ya llega solo (la factura). **2026-11-24:** gana peso — validar el costo al aplicar (`[PQ.157]`) pregunta «¿se anunció el cambio?», y la respuesta es su lista vigente. **Francisco decidió otra cosa, mejor:** la lista **vive en la Suite y la mantiene el proveedor**; cada cambio (precio, vigencia, promoción) es una **solicitud que autoriza el comprador**. Doble responsabilidad: el vendedor responde por lo que publica, el comprador por lo que autoriza. Va con la cuenta del proveedor (DP1). Propuesta para arrancar: la Suite le precarga su lista con lo que ya sabemos (su código, su descripción, su unidad y el último costo aplicado) y él la confirma; cada diferencia es su primera solicitud. Si el cambio autorizado se escribe también en Kepler (`kdpv_prov_prod`): **no decidido** (es escribir en Kepler, de Edgar) |
| **DP5** | Piloto | proveedores × sucursal | **La sucursal del anexo R (DR4, 08) y sus proveedores de más renglones**; los 10 primeros de la empresa son el 52.9 % del dinero |
| **DP6** | ¿Un vale por factura? | sí · uno por OC | **Sí.** Es la forma de Kepler hoy (1 vale → 1 orden → 1 aplicación → 1 renglón de cuentas por pagar) y deja la factura ligada al vale por construcción (hoy, 24 %). Y sin crear una OC por factura (§3.8c): el vale de cada factura cuelga de la OC real; si una factura cubre renglones de varias OC, cada renglón del vale lleva la liga de su renglón de OC (`c19`–`c23`). Que Kepler acepte un vale con renglones de dos OC: **NO MEDIDO** (ensayo de `[PQ.112.4]`) |
| **DP8** ✅ | ¿Qué es la cita? | una entrega (camión) con N facturas · una cita por factura | **Decidida (Francisco, 2026-12-01): la cita es la entrega; cada factura, un vale.** Una cita por factura obligaría a 4 citas para un camión (§3.11) |
| **DP9** | ¿Una factura puede partirse en dos vales? | no · sí | **No.** Hoy pasa en 14 de 387 entregas; con la cita, una factura es exactamente un vale |
| **DP10** | Faltante de un producto que viene en varias facturas del mismo camión | (a) queda en la entrega y Compras lo asigna a una factura al validar el costo · (b) cae solo en la última factura que lo trae | **(a).** El Andén cuenta por producto y no sabe de qué factura era la caja; el dinero se decide al aplicar (`[PQ.157]`). El reclamo al proveedor sale igual |
| **DP11** | Factura sin OC dentro de una entrega | entra marcada y la cita se confirma · la cita espera a que tenga OC | **Entra marcada.** Pasa en el 23 % de los camiones con varias facturas; Compras elige su OC o la aprueba sin OC (DP2) antes de que llegue el camión |
| **DP12** | ¿Quién trae la mercancía? | el proveedor lo declara en su aviso (él o una fletera de un catálogo) · Compras lo captura al confirmar · no se registra | **Lo declara el proveedor en su aviso**; Compras lo corrige al confirmar. Las facturas de la misma fletera, sucursal y día se juntan en una cita. El catálogo de transportistas no existe en ningún dato (§3.12): nace aquí. La fletera no necesita cuenta al principio |
| **DP13** | ¿A quién se reclama? | separar por causa · todo al proveedor | **Por causa:** faltante contra la factura, al proveedor; daño o faltante en el camino, a la fletera; diferencia de traspaso, reclamo interno a CEDIS (ya existe). Si se le puede cobrar a la fletera depende de quién paga el flete y la maniobra: **NO MEDIDO** (anexo R) |
| **DP14** | La cita de logística interna | nace sola del embarque de Kepler · la captura almacén | **Nace sola:** la guía ya trae unidad, placas, chofer y paradas; la Suite crea la cita de cada sucursal destino con sus traspasos. La hora estimada podría venir del GPS de la flota (fase LT): **NO MEDIDO** |

## 6. El orden

**Dinero en juego:** alto y doble — el tiempo de recepción (NO MEDIDO, `[PQ.112.3]`) y la verdad de la
compra: lo que no se surte se sabe antes (15.6 % de los renglones), y la factura queda ligada a lo
recibido (hoy 24 %). **Esfuerzo:** C0 S; equivalencias M; aviso + pantalla M–L; portal externo L.

| Orden | Item | Capa | Por qué ahí |
|---|---|---|---|
| 1 | **PQ.148** las equivalencias por código, aprendidas de la historia | C0→C1 | Es lo que hace que todo lo demás proponga bien; ya medido el control (98.5 % contra 3.7 %) |
| 2 | **PQ.150** la factura ligada a su aplicación | C0 | 39 % hoy; sin esto la historia enseña la mitad de lo que podría |
| 3 | **PQ.149** el aviso de entrega (dominio y API) | C1–C2 | El concepto nuevo; no escribe en Kepler |
| 4 | **PQ.151** emparejar la factura con la OC (escalón A, interno) | C3 | La misma pantalla que después usará el proveedor |
| 5 | **PQ.152** la OC dice pedido · en camino · por surtir | C2–C3 | Compras ve lo que no llegará antes del camión |
| 6 | **PQ.153** el Andén recibe por factura | C3 | Une con `[PQ.112.5]` |
| 6b | **PQ.156** la cita: fecha y ventana | C1–C3 | El almacén ve su día; necesita DP7 |
| 7 | **PQ.154** el proveedor entra a la Suite (escalón B) | C2–C3 | Sólo con DP1 firmada |
| 8 | **PQ.155** la lista de precios vive en la Suite, la mantiene el proveedor y la autoriza el comprador | C1–C3 | Va con la cuenta del proveedor (PQ.154, DP1); es la referencia de PQ.157 |

## 7. Items

- **`[PQ.148]`** ⬜ **C0→C1 — Las equivalencias del proveedor, por su código.** Extender
  `commercial.supplier_item_aliases` (no otra tabla, ADR-056) con el código del proveedor
  (`NoIdentificacion`) como llave primera, la descripción como segunda, la unidad y el factor; cargar
  las aprendidas de la historia (§3.2) marcadas por origen y confianza, sin pisar las confirmadas.
  Las que cambian de producto (11 de 733) o de factor (36) no se aprenden solas: van a revisión.
  Cierre: renglones de factura (30 d, sin CL005) que emparejan solos, antes/después (HOY 654 de 2,797,
  23.4 %), con el placebo de §3.2 repetido.
- **`[PQ.149]`** ⬜ **C1–C2 — El aviso de entrega.** Tabla propia (`tenant_id`, auditoría): la factura
  validada (UUID, emisor, receptor, estado SAT) y sus renglones, cada uno ligado a un renglón de OC con
  cantidad en la unidad del proveedor y en la nuestra. Compromete cantidades en la Suite; no toca
  Kepler. Contrato en `libs/contracts`. Prueba contra base real con el payload de la pantalla (regla 13).
- **`[PQ.150]`** 🧪 **C0 — La factura ligada a su aplicación** (§3.10). **Primer tramo (2026-11-25):**
  `commercial.v_supplier_invoice_application` (derivada, `security_invoker`) con tres llaves —RFC + folio
  de la referencia, folio + total, RFC + total— y su copia por costo `analytics.mv_supplier_invoice_application`
  (cada hora, `AnalyticsRefreshService`); mig `20261125090951`. `kdm1.c22` se descartó medido (copia de
  `kdxd.c10`). Cierre medido: **553 → 962 de 1,938 aplicaciones (28.5 % → 49.6 %; dinero 41 % → 77 %)**,
  las llaves concuerdan 458 de 458, testigo por renglón contra placebo. **Segundo tramo** ✅ (en prod desde el 2026-11-27, `[PQ.150.2]`, mig
  `20261126232411`): la historia de `[PQ.148]` lee la matvista y aprende sólo de pares con el total igual, y
  Recepción busca alias e historia con el RFC de la factura primero y el de Kepler después (Kepler no tiene RFC
  en 947 pares y tiene otro en 814), y aprende bajo el de la factura. Cierre medido con el SQL real:
  equivalencias 1,547 → 2,539 con el mismo acierto (99.7 %, placebo 0 %); renglones con propuesta **39.4 % → 57.1 %**.
- **`[PQ.151]`** ⬜ **C3 — Emparejar la factura con la OC (escalón A: Compras).** La pantalla propone por
  código, descripción y cantidad × factor; la persona confirma. Las cinco preguntas de `diseno` §0b por
  escrito. Cierre: avisos del piloto en 30 días y renglones propuestos que se aceptaron sin cambio.
- **`[PQ.152]`** ⬜ **C2–C3 — La OC dice pedido · en camino · por surtir** en `/compras/oc-abiertas`, con
  la factura de cada parte. Cierre: lo «por surtir» del piloto visto antes del camión.
- **`[PQ.153]`** ⬜ **C3 — El Andén recibe por factura** (QR del CFDI → el aviso), en nuestra unidad; se
  une con `[PQ.112.5]` y, con `[PQ.112.4]`, cerrar escribe un vale por factura (DP6).
- **`[PQ.154]`** ⚠️ DP1 — **C2–C3 — El proveedor entra a la Suite (escalón B).** Rol `proveedor`, alcance
  por RFC, sólo sus OC y avisos; alta y baja de cuentas con dueño. ADR al firmar DP1.
- **`[PQ.155]`** ⚠️ DP1 — **C1–C3 — La lista de precios del proveedor vive en la Suite** (DP4, Francisco
  2026-11-24): la mantiene el proveedor por su código (equivalencia de `[PQ.148]`), con vigencia; cada
  cambio es una solicitud que autoriza el comprador, con quién y cuándo. Arranca precargada con lo que ya
  sabemos (último costo aplicado) para que él la confirme. Es la referencia de `[PQ.157]`: costo de
  factura fuera de la lista autorizada = cambio no anunciado. Cierre: proveedores del piloto con lista
  confirmada, y renglones aplicados fuera de lista antes/después. **Dónde vive:** Compras › Proveedores ›
  «Listas de precios» (DC32 del anexo C, 2026-11-24), no en Catálogo, donde hoy sólo hay un marcador vacío.
- **`[PQ.156]`** ⚠️ DP7 — **C1–C3 — La cita.** Ventanas por sucursal que abre el almacén; el proveedor (o
  Compras, en el respaldo de DP1) elige fecha y ventana al confirmar sus facturas; el Andén ve su día
  por hora. Cierre: citas del piloto cumplidas en su ventana, y OC «a la medida de la factura» y vales
  rehechos de esos proveedores, antes/después (HOY en 90 días: 1,306 y 78 en toda la empresa, §3.8).

## 8. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| DP1–DP6 sin firma | Edgar | abrir la Suite a externos; reglas del aviso | este anexo |
| El vale escrito por la Suite | Edgar | DR1 y DR5 del anexo R | anexo R |
| La factura llega a la Suite ~1 día después del timbrado | — | el carril `contpaqi_add` | escalón B (el proveedor sube su XML) |
| 59 % de aplicaciones sin RFC del acreedor en `kdxd` (medido el 2026-11-25; `kdm1.c22` es su copia) | Compras (captura del acreedor en Kepler) | el alta del acreedor no lo exige | `[PQ.150]` liga por el folio sin RFC; Recepción busca alias e historia con el RFC de la factura (`[PQ.150.2]` ✅ en prod). Medido el 2026-11-27: en los pares de total igual, 947 sin RFC en Kepler y 814 con OTRO; 42.1 % de las entradas de 30 días llegan sin RFC al espejo |
| CL005 no sigue la forma del resto | — | facturas de miles de renglones | se trata aparte; no entra al piloto |

## 9. Definición de terminado (método §5)

- [ ] C0 con árbitro: equivalencias (con su placebo) y liga factura ↔ aplicación, publicados aquí.
- [ ] DP1–DP6 firmadas, con quién y cuándo.
- [ ] El aviso probado contra base real con el payload de la pantalla (regla 13).
- [ ] Permiso repartido en prod (regla 20) y matriz de accesos regenerada; en el escalón B, el rol
      `proveedor` con su alcance probado con un proveedor que **no** debe ver otro.
- [ ] Métrica principal medida antes y después en el piloto.
- [ ] Tracker, log y ADR (DP1).

## 10. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-05 | ⛔⛔ **DP1 FIRMADA por Edgar: (a) cuenta de proveedor, directo.** Salió de la firma del [anexo R](FASE_PQ_ANEXO_RECEPCION_EN_KEPLER.md): al pedirle a Edgar la decisión previa «¿en qué pantalla se escribe el vale?», contestó *«el vale de entrada lo genera la empresa o proveedor; debemos generar una interfaz para los proveedores donde puedan agregar lo que de verdad nos mandaron»* — que es, con otras palabras, el pedido de Francisco del 24-nov que abrió este anexo. **Medido ese día en prod (sólo lectura) y es lo que decidió:** `COMPRAS_AVISO_ENTREGA` en **CERO roles** con el código ya desplegado, contra `COMPRAS_COSTO_DECIDIR` —repartida a 10 personas— con **9 decisiones reales en 2 días**. Una llave repartida se usa; una guardada no. El usuario externo ya existe (`kind='cliente'`, `customer_b2b`) pero lo han usado **3 cuentas y sólo 2 entraron**: el camino está sin rodar, y **no hay rol de proveedor**. Condiciones registradas en §5: revisión de seguridad antes de la primera cuenta viva, y el desglose de impuestos se lee del XML del CFDI porque las facturas vienen netas o con IVA desglosado según el proveedor. Tarjeta: `MegaDulces_PM#138` | Claude |
| 2026-12-03 | **`[PQ.151]` revisión independiente antes del PR** (§4b): cinco hallazgos verificados y corregidos con su prueba y su mutante (7 de 7): el factor perdía el cursor entre teclas, una fila cambiada mostraba un resultado ajeno, el XML de cualquier factura, el RFC aprendido por «folio + total» se dice en la fila (33 de 295 facturas), y dos mensajes. Antes, la copia limpia del PR destapó una prueba que fallaba de las 18:00 a la medianoche (días en UTC contra días de México) | Claude |
| 2026-12-02 | **`[PQ.151]` 🧪 la pantalla** (en local, §4b): el diseño por escrito con lo medido (la sucursal no sale de la factura → se entra desde la OC; 18 % ya aplicadas al llegar), lo que la API no tenía (la lista de facturas del proveedor, evaluar sin guardar, el XML) y las dos vistas: «Facturas del proveedor» en el detalle de la OC y «Emparejar factura» / el aviso guardado. Probado: contrato 44, arranque 17, contra Postgres real 14/14, vista 18, mutantes 10/10 del servidor y 8/8 de la vista, visual en 3 perfiles + oscuro sin fallas. Espera a que se fusione #677; la llave sigue sin repartir | Claude |
| 2026-12-01 | **`[PQ.149]` revisión independiente antes del PR** (punto 16): sin nada que bloquee; cinco defectos chicos corregidos con su prueba y su mutante (5 de 5 en rojo): el concepto sin código ya se puede ligar a mano, el factor a mano va de 0.0001 a 100,000 (1e13 era un 500), sin la historia calculada el proveedor ya no sale repetido por sucursal ni la propuesta truena, y el motivo de cancelar se cuenta en caracteres como en la base. Antes, la compuerta `spec-vivo` marcó el import de `vitest` del spec del contrato (con `globals: true` un spec así no carga; se quitó como en los specs vecinos) | Claude |
| 2026-12-01 | **`[PQ.149]` 🔨 tramo 4, la API** (en local, punto 16): `compras/avisos-entrega` — proponer (no escribe), confirmar, ver y cancelar — con la llave `COMPRAS_AVISO_ENTREGA` sin repartir (Edgar, DP1). El proveedor sale del RFC (578 de 1,232 facturas de 30 días llevan a uno solo con OC); OC abiertas N·A·R de 120 días; cada concepto al renglón de su producto con el mejor estado. Contrato 37 pruebas y 9 mutantes, arranque 14, **contra Postgres real 9/9 con el payload de la pantalla** (sólo local) y 10 de 10 mutantes del repo; la tabla ganó `oc_pending_before`. Humo en prod (sólo lectura, 20 facturas de la 08): 0 errores, 202 ms de mediana, 53 % de conceptos sin equivalencia aprendida | Claude |
| 2026-12-01 | **`[PQ.149]` 🔨 tramo 3, las tablas del aviso** (en local, mig `20261201194952`, punto 15): el aviso apunta a su factura en `fiscal.cfdis` sin copiarla (las 2,333 recibidas de 60 días traen XML), un aviso vivo por factura, renglones inmutables con la decisión y su foto, y la vista de lo en camino que dice NULL en vez de sumar lo que no se sabe. `test-newdb-pq149-aviso` 63/0/0 contra la base vacía del CI como `app_runtime`; 14 de 14 mutantes en rojo. Queda declarado el doble conteo con un vale capturado a mano hasta `[PQ.153]`. Antes, tramos 1 y 2: las reglas puras (puntos 13 y 14) | Claude |
| 2026-12-01 | **DP8 ampliada (Francisco): la cita es el camión**, que puede traer varios proveedores (fleteras) o traspasos (logística interna). Medido (§3.12): el vale no guarda el transporte; en CEDIS hay grupos de proveedores que llegan juntos casi siempre (huella de fletera, probable), en la 07 y la 08 no; la logística interna trae 2+ traspasos en el 29.9 % de sus 1,601 llegadas (64.8 % de los traspasos) y Kepler sí guarda su unidad y chofer. De ahí DP12–DP14 (propuestas) | Claude |
| 2026-12-01 | **DP8 decidida por Francisco:** la cita es la entrega del proveedor y cada factura de esa entrega es un vale (un camión con 4 facturas = 4 vales). Medido (§3.11): el 35.3 % de los vales y el 47.3 % del dinero llegan en camiones con varias facturas; en el 60 % de esos camiones vienen varias OC, en el 23 % alguna factura sin OC y en el 29.7 % el mismo producto en dos facturas. De ahí DP9–DP11 (propuestas) y la propuesta de interfaz: el proveedor arma la entrega (no la OC) y el Andén cuenta el camión por producto y reparte entre los vales. ⚠️ Una primera corrida dio 40 % por un error de la consulta (la comparación con el vale anterior se cruzaba entre umbrales); se corrigió antes de escribirla aquí | Claude |
| 2026-11-24 | **`[PQ.148]` 🧪** (segundo tramo, en local): lo aprendido de la historia es una **vista**, no una copia (regla 1): `commercial.v_supplier_item_code_history` (mig `20261124231441`, `security_invoker`), con el método de §3.2 —factura ↔ aplicación `X-A-20` uno a uno en los dos sentidos, renglón ↔ renglón por importe ±0.5 % uno a uno— y las guardas del primer tramo. Hoy: 1,494 equivalencias de 60 proveedores (desde 2025-10-27), 1,396 estables; de las vistas en 2+ facturas, 851 de 949 siempre en el mismo SKU (en un año cambia más que en 60 días: las demás no proponen solas, van a revisión). El motor la usa **al último**: lo confirmado (código, descripción) y el código de barras van antes, y su producto tiene que venir en la entrada; la pantalla lo rotula «Historial», sin negrita, y al dar por buena la factura pasa a confirmado. **Cierre medido** (prod, sólo lectura, aprende de lo anterior al 25-oct y prueba los 30 días siguientes): acierta 1,054 de 1,058 (99.6 %) contra 0 de 1,025 del placebo; renglones de factura con propuesta (366 facturas, sin CL005) **654 → 1,899 de 2,797 (23.4 % → 67.9 %)**, 74.5 % con la vista de hoy. Costo: la vista entera 4 s y un proveedor 0.4–1 s; tardaba 16 s hasta que la condición de fecha dejó de llevar `AT TIME ZONE` (con RLS, una función no *leakproof* no entra al índice). Pruebas: motor 44/44 con 5 mutantes en rojo; `test-newdb-pq148-code-history` 27/0/0 (casos armados con `VALUES`, 6 mutantes de la vista en rojo, el control contra Kepler en prod); la migración sube, se repite, baja y vuelve a subir contra Postgres real | Claude |
| 2026-11-24 | **`[PQ.148]` 🧪** (primer tramo, en local): `commercial.supplier_item_aliases` gana `codigo_proveedor` (mig `20261124210829`, columna + índice único por proveedor y código); el motor de Recepción empareja primero por código y cae a la descripción si ese producto no vino; se aprende con código salvo los de 1–2 caracteres (número de renglón) y los repetidos en la factura (medido: 98 % de los pares proveedor-código tienen una sola descripción). Probado: 39/39 del motor con 4 mutantes en rojo y 6/6 contra Postgres real como `app_runtime` con 3 negativas en rojo. De paso apareció `AUD-CI.1`: la prueba de RE.53 contra base real nunca corrió en el CI. Falta lo aprendido de la historia (como vista, regla 1) | Claude |
| 2026-11-25 | **`[PQ.150]` 🧪** (primer tramo, en local): la factura ligada a su aplicación es la vista `commercial.v_supplier_invoice_application` y su matvista por costo (mig `20261125090951`, refresco cada hora). Tres llaves, uno a uno: RFC + folio de la referencia, folio + total (el acreedor sin RFC: 59 % de las aplicaciones), RFC + total. **553 → 962 de 1,938 aplicaciones de 60 días (dinero 41 % → 77 %)**; las llaves concuerdan 458 de 458; testigo por renglón 75–93 % contra 2–9 % del placebo (§3.10). Control con respuesta conocida: la vista y una medición que usa las funciones TS de Recepción dan las mismas 962 ligas, par por par. Hallazgos: dos proveedores con la aplicación 3–9 % abajo de su factura en 69 aplicaciones (va a `[PQ.157]`); la historia de PQ.148 **no** puede aprender de las ligas de total distinto (la cobertura bajaría de 60.0 % a 49.3 %), así que filtra; Recepción busca alias e historia sólo por el RFC de Kepler. Pruebas: `test-newdb-pq150-invoice-application` 34/0/1 contra prod en sólo lectura y 29/0/1 en Postgres local (TS ≡ SQL en 33 mil valores reales, 18 casos armados, 7 mutantes en rojo); la migración sube, se repite, refresca con `CONCURRENTLY`, baja y vuelve a subir contra Postgres real, y su compuerta se niega con 5,000 aplicaciones y cero pares | Claude |
| 2026-11-27 | **`[PQ.150.2]` 🧪** (segundo tramo, en local): la historia de PQ.148 toma sus pares de la liga de PQ.150 (matvista, sólo total igual; mig `20261126232411`) y Recepción busca alias e historia con el RFC de la factura primero y el de Kepler después, y aprende bajo el de la factura. El plan decía «cuando Kepler no lo tiene»; medido antes de escribir, Kepler trae OTRO RFC en 814 de 4,235 pares (y ninguno en 947), así que se busca con los dos. Cierre medido con el SQL real contra el de PQ.148 (aprende antes de hace 30 días, prueba los 30 siguientes): **1,547 → 2,539 equivalencias**, 61 → 133 proveedores, acierto 99.7 % → 99.7 % (placebo 0 de 1,592), un proveedor 525–1,030 ms → 137–398 ms, renglones con propuesta **39.4 % → 57.1 %**. Pruebas: la cadena liga → historia sobre VALUES 32/0/0 con 7 mutantes en rojo y el control de PQ.148; la cañería de Recepción de punta a punta; los dos RFC contra Postgres real como `app_runtime`; 8 mutantes de Recepción en rojo; la migración up/up/down/up y su compuerta en rojo con la matvista vacía | Claude |
| 2026-11-29 | **`[PQ.150]` y `[PQ.150.2]` ✅ en prod.** #646 fusionado como `aa7ea4df7` el 27-nov, su migración aplicada ese día (batch 1276) y en prod ese mismo día con `832ab46c5`. En prod la historia lee la liga: 2,562 equivalencias de 133 proveedores (2,539 y 133 medidas antes de soltar). Pendiente de medir: cuántas conciliaciones buscan con el RFC de la factura | Claude |
| 2026-11-24 | Francisco responde las decisiones de Compras: DP2 (a), DP3 sí, DP5 la 08, DP6 sí, DP7 ventanas del encargado de almacén y sin cita a la fila; **DP4: la lista de precios vive en la Suite, la mantiene el proveedor y cada cambio lo autoriza el comprador** (`[PQ.155]` reescrito). Falta que Edgar las ratifique y decida DP1 | Claude |
| 2026-11-24 | Francisco: el vale ES la cita; la orden de entrada es rastrillar en vivo; la aplicación valida el costo (anexo R §3c, DR7, `[PQ.157]`). Sin cita se recibe, en la fila (DP7, falta ratificar). El paso 6 pasa a «el vale se escribe al confirmar la cita» | Claude |
| 2026-11-24 | Francisco trae lo que dicen los proveedores: el sector ya pide **la cita** (el proveedor empareja al sacarla). Se valida lo que pidió (§3.8): **vales borrados y rehechos, confirmado** (78 de 221 cancelados tienen vale nuevo de la misma OC en ±1 día; placebo 5.9 %; Compras cancela el 45 %); **OC achicadas editándolas, no** (855 de 858 OC iguales a su requisición); **OC nuevas por factura, sí y es la regla**: 1,306 de 1,618 OC sin requisición se capturan el mismo día que su vale (control: Kepler no reescribe la fecha al recibir, 155 de 157). Nacen la cita (PQ.156), DP7, y DP1 pasa a recomendar la cuenta del proveedor como destino | Claude |
| 2026-11-24 | Anexo P a pedido de Francisco: el proveedor empareja su factura con nuestra OC y el vale llega hecho; el catálogo del proveedor se aprende de sus facturas. Medido: el código del proveedor viene en casi todos los renglones; 1,198 equivalencias aprendibles de 60 días, estables 98.5 % contra 3.7 % del placebo, factor estable 95 %; la factura se timbra mediana 50.5 h antes del vale y la Suite la tiene 24.8 h después del timbrado; 15.6 % de los renglones de OC no se surten; sólo 24 % de los vales lleva el folio de su factura; una aplicación no junta varias facturas (igual al placebo). Nacen PQ.148–PQ.155 y DP1–DP6, sin firma | Claude |
