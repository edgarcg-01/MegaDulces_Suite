# Fase ALC — Alta de clientes (el embudo que MCP dejó como módulo aparte)

> Plan escrito el 2026-11-04 a pedido de Francisco, con la forma de Kepler «Datos del cliente» del
> concentrador (`md_cat_cli_sc.kpl`) y una Constancia de Situación Fiscal (CSF) real de persona física
> como insumos. ⛔ **La CSF no se versiona** (RFC, CURP y domicilio de una persona; el repo es público):
> las pruebas usan constancias sintéticas.
> Método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md). Nace de `[MCP]` D7
> ([`FASE_MCP_MESA_CONTROL_PREVENTA.md`](FASE_MCP_MESA_CONTROL_PREVENTA.md) §4 y §7).

```
OBJETIVO: Que dar de alta un cliente se haga UNA vez, desde su constancia o a mano, con los datos
          fiscales validados, sin duplicarlo, y que quede ligado a su clave de Kepler.
MÉTRICA:  Clientes de la Suite sin clave de Kepler — HOY (2026-11-04): 497 (187 con más de 90 días)
          → META: 0 con más de 1 día hábil, para <fecha que pone el PM>.
          Segunda: clientes de la Suite con régimen fiscal — HOY: 0 de 1,894 → META: 100 % de las
          altas hechas por este módulo.
CAPA TOPE: C3
ÁREA:      Comercial (toca Fiscal)
DUEÑO:     Francisco (lo pidió y lo construye; la escritura en Kepler, D1-b, es de Edgar)
ESTADO:    🧪 C0–C3 en código y probados en local el 2026-11-04 — empezada por Francisco POR ENCIMA
           DEL CUPO (7 fases 🔨 contra 4 y Fase 0 en curso). ⛔ **Edgar, 2026-12-09: NO la ratifica
           todavía** (*«espero porque tiene detalles por arreglar el módulo»*). Sigue fuera del cupo y no
           avanza hasta que esos detalles se arreglen y Edgar la vuelva a mirar
```

> ⛔ **Lo que falta para ✅** (§11): la migración aplicada en prod, la prueba con base real corriendo
> en `pruebas-db` (aquí no hay base de pruebas: Docker apagado y `assert-safe-target` impide prod),
> ALC.0.3 (dónde guarda Kepler el régimen del receptor) y la revisión de diseño independiente.
>
> **2026-11-07:** ALC.0.3 quedó resuelto (`kdfedir`, §4.1). La escritura directa en Kepler (D1-b)
> está **construida y apagada**; encenderla es configuración de Edgar, en el orden de §13.
>
> **2026-11-22:** el alta también lee **fotos y capturas** con IA (§4.2, `[ALC.4]`): los 7 documentos
> que juntó Francisco del histórico eran fotos o capturas, ninguno el PDF del SAT. **Edgar firmó D9 ese
> mismo día y quedó encendida en prod** (`ALC_AI_ENABLED=true`, tope de 60 lecturas al día).

Medido con `pg-prod` en sólo lectura (`system_identifier` 7688376744939610156, usuario `francisco`,
`transaction_read_only = on`) sobre `kepler_ods.kdud`, `kdm1`, `kdfe33*` y `commercial.customers`,
el 2026-11-04.

---

## 1. En una pantalla

Hoy un cliente nuevo se da de alta **tres veces o ninguna**: el vendedor lo crea en su app con un
código provisional `V-…` (nombre y, a veces, teléfono), alguien lo vuelve a capturar en Kepler en la
forma «Datos del cliente», y la sucursal liga una con otra a mano en `/almacen/clientes-nuevos`
(`[MCP.3.8]`). Los datos fiscales (RFC, régimen, CP fiscal) se teclean de la constancia en papel o en
PDF. No hay quién apruebe el crédito, no se guarda la constancia, y nada impide dar de alta dos veces
al mismo RFC.

| Hecho | Medido |
|---|---|
| Fichas en el maestro de Kepler (`kdud`) | **22,423** filas = **2,900 claves** distintas en 9 sucursales (2,353–2,764 por sucursal) |
| ⭐ El maestro es **compartido** | **2,291 de 2,900 claves (79 %) existen en las 9 sucursales**; 379 sólo en una («datos internos de la sucursal», el aviso de la forma) |
| …y no siempre igual | De 2,521 claves en más de una sucursal, **2,222 tienen el mismo nombre y RFC**; **299 difieren** entre sucursales |
| RFC real (no genérico, con formato válido) | **≈ 27 %** por sucursal (25.8 %–30.2 %). Genérico `XAXX…`/`XEXX…`: **15,086 filas (67 %)**; vacío: 682 |
| Correo · teléfono · CURP · CP de 5 dígitos | **3.9 %** · 15.6 % (3,487) · 5.5 % (1,244) · **95.7 %** |
| RFC real **repetido dentro de una sucursal** | 23–91 RFC por sucursal (02: 91 RFC en 191 fichas; 03: 89 en 191) |
| Clave | 5 dígitos numéricos en el 82 % de las fichas; la mayor es **30232**, la misma en las 9. La forma sugiere `00001` |
| Clientes de la Suite sin clave de Kepler | **497** `V-` (111 de 7–30 días · 199 de 30–90 · **187 de más de 90**); **0** creados en los últimos 7 días |
| …con pedidos | **30 clientes, 43 pedidos, $88,221.82** (`commercial.orders.total`) |
| …qué traen | 46 con teléfono · **0 con RFC** · 1 con autor (`created_by` se guarda desde MCP.3.8) |
| Datos fiscales en `commercial.customers` | 73 de 1,894 con RFC · **0 con régimen · 0 con uso de CFDI · 0 con CP fiscal** |
| Catálogos del SAT **ya en el ODS** | régimen `kdfe33satrf` (19 claves, con bandera física/moral) · CP `kdfe33satcp` (**95,748**) · uso de CFDI `kdfe33satuso` |
| La Suite ya escribe en Kepler en prod | requisición `X-A-30` (`compra`) encendida en 00–08 desde el 2026-10-28; `telemarketing` (COT.7) canario en 00, 01, 05, 06, 08 con tope 1/día |

### 1.1 La forma de Kepler, casilla por casilla

Del diccionario de formas ([`KEPLER_DICCIONARIO_FORMAS.json`](../KEPLER_DICCIONARIO_FORMAS.json),
`md_cat_cli_sc.kpl`, idéntico a `md_cat_cli.kpl`). Lo que la CSF trae se marca.

| Casilla | Columna | Tipo · largo | ¿La trae la CSF? |
|---|---|---|---|
| Clave | `kdud.c2` | texto (PK con `sucursal`) | no — la asigna Kepler o la Suite (D2) |
| Nombre | `c3` | texto 100 | ✅ nombre + apellidos, o razón social |
| Dirección (2 renglones) | `c4` · `c5` | texto 40 · 40 | ✅ vialidad, número, colonia, localidad (⚠️ hay que **componer y recortar a 40**) |
| Estado | `c6` | texto 40 | ✅ entidad federativa |
| Código postal | `c27` | número 5 | ✅ |
| Tel 1 · 2 · 3 | `c7` · `c8` · `c9` | texto 14 | no |
| RFC | `c10` | texto | ✅ |
| CURP | `c30` | mayúsculas 20 | ✅ (sólo persona física) |
| Email | `c11` | texto 60 | no |
| Vendedor · Grupo · Zona | `c12` · `c13` · `c14` | catálogo (`kduv` · `kduj` · `kduk`) | no — política comercial |
| Límite de crédito · Plazo | `c15` · `c16` | número | no — **dinero: se aprueba** (D3) |
| Descuentos (1)(2)(3) | `c17` · `c18` · `c19` | número 4 | no — `c17` es el descuento del cliente (`ERP_KEPLER.md` §2.6) |
| Comisiones S/Venta · S/Cobro | `c28` · `c29` | número 7 | no — `0.0000` en el 100 % |
| Dirección de entrega | `kdudent` (`c3` dirección … `c13` ruta asignada) | — | no — otra forma (`md_crmembentpag.kpl`) |
| **Régimen fiscal · CP fiscal** (CFDI 4.0) | ⛔ **no está en `kdud`** | — | ✅ — y es lo que el CFDI exige |

---

## 2. Cómo cambió el pedido

| # | Lo que se pidió | Efecto |
|---|---|---|
| 1 | MCP D7 (Francisco, 2026-10-08): *«embudo de altas de clientes en la Suite (manual o PDF); el pedido no se surte hasta que esté dado de alta. Módulo aparte»* | MCP sólo bloquea y declara el surtido de clientes sin clave |
| 2 | MCP.3.8 (2026-10-21): alta mínima del vendedor con «¿Es este?» + bandeja para ligar la clave | Resuelve la **liga**, no el alta: los datos fiscales y el crédito siguen sin dueño |
| 3 | Francisco, 2026-11-04: *«desarrollar un módulo para alta de clientes en la suite»*, con la forma de Kepler y una CSF | Esta fase. El alcance del PDF se vuelve concreto: **leer la constancia del SAT** |
| 4 | Francisco, 2026-11-04 (respuesta a §7): *«la firme en kepler, desarrollamos ahora la ficha y de la escritura en kepler lo haga edgar»* | D1-a ahora; D1-b (escribir `kdud`) queda para Edgar. Se construye C0–C3 sin esperar el cupo: **excepción al método, escrita aquí y pendiente de que el PM la ratifique** |

---

## 3. El universo y el trabajo

- **Universo:** 2,900 claves en Kepler y 1,894 clientes en la Suite.
- **Trabajo:** las **altas nuevas** (ritmo **NO MEDIDO**, ver §4) más los **497 `V-` sin clave**, de
  los que **30 tienen pedidos** ($88,221.82). Limpiar los 15,086 RFC genéricos o los 299 que difieren
  entre sucursales **no** es trabajo de esta fase (§6).

---

## 4. Lo que creíamos y cayó

| # | Lo que se suponía | Lo que midió prod |
|---|---|---|
| 1 | «Cada sucursal tiene su catálogo de clientes» | 79 % de las claves está en las 9; la forma es la del **concentrador** («capturados desde la nube»). ✅ **Medido el 2026-11-07 (§4.1):** la base NO replica; la librería del cliente `pv_sc_lib` repite cada escritura del concentrador en las 9 sucursales |
| 2 | «Las altas por mes se cuentan en Kepler» | `kdud` **no tiene fecha de alta** (`c1`, `c20`–`c23` vacías en las 22,423 filas). El proxy «primer documento en `kdm1`» se contamina con el arranque del ODS por sucursal (07 desde 2026-09-07, 08 desde 2026-09-18, 04 desde 2026-02-18): **NO MEDIDO** |
| 3 | «`kdfe33cedirfis` es la dirección fiscal del cliente» | Tiene **2–3 filas por sucursal**: es la del emisor, no la del receptor |
| 4 | «El régimen del cliente está en el maestro» | Las 31 columnas de `kdud` están decodificadas y ninguna es régimen ni uso de CFDI. ✅ **Medido el 2026-11-07 (§4.1, cierra ALC.0.3):** vive en `kdfedir` (`c1=3`): `c18` régimen, `c16` uso de CFDI, `c14` forma de pago, `c13` CP fiscal, `c19` nombre fiscal |

### 4.1 Lo que escribe un alta en Kepler (medido el 2026-11-07, sólo lectura)

Testigo: Francisco dio de alta un cliente en Kepler desde el concentrador con una factura vieja que
mandó el cliente, y se leyó en el ODS qué quedó escrito (los datos del cliente **no** van al repo:
es público). Clave **21054**.

| Tabla | Qué quedó | Dónde |
|---|---|---|
| `kdud` (30 columnas) | la ficha: `c2` clave · `c3` nombre · `c4`/`c5` dirección (renglón 2 = colonia + municipio) · `c6` estado · `c10` RFC · `c12` vendedor · `c13` grupo · `c14` zona · `c15` límite `0.00` · `c16` plazo `0` · `c27` CP · `c28`/`c29` `0.0000`; el resto vacío | **idéntica en las 9 bases** (00…08) |
| `kdfedir` (`c1=3`, `c2`=clave, `c3='1'`) | `c18` régimen · `c16` uso de CFDI · `c14` forma de pago (la bitácora `kdlogmov` registra las tres, con su número de columna, desde la pantalla `FE33Dir.kpl`); `c13` y `c19` vacíos | **sólo en la 08** |

**Cómo se propaga** (código de `md_cat_cli.kpl`, leído del recurso compartido de Kepler): cada casilla
que se guarda escribe una línea en `kdlogmov`, escribe en la base del servidor y, **si el servidor es
el concentrador** (`pv_suc_ip.c6 = 'SC'`), llama a `pv_sc_lib`, que repite la escritura en las
sucursales. La base no replica nada. `FE33Dir` no tiene ese paso: de 2,041 clientes con `kdfedir`,
1,157 lo tienen en **una** sola base y 259 en las nueve. El concentrador es un **décimo servidor**
que no está en el ODS (`pv_suc_ip` lo lista sin dirección).

**Consecuencia para la escritura directa (D1-b):** escribir en una base **no** propaga. La Suite
escribe en las **10** (concentrador primero, luego 00…08); si no escribiera en el concentrador, la
siguiente alta hecha ahí podría tomar la misma clave.

**`kdfedir`, medido en las 5,622 filas de clientes:**
- forma de pago: con crédito (claves `C…`), `99` en 689 de 769; de contado, `01` en 1,788 de 2,297;
- uso de CFDI: régimen 616 → `S01` en 3,542 de 3,567;
- `c13` (CP fiscal): igual al `kdud.c27` en 886, distinto en 116, vacío en 2,444;
- `c19` (nombre fiscal): igual al `kdud.c3` en 233, distinto en 51, vacío en 3,191.

Kepler sólo llena `c13` y `c19` cuando difieren de la ficha; el armador hace lo mismo.

**La clave** (Francisco, 2026-11-07, contrastada con las 2,468 fichas de la base 00):

| Serie | Qué es | Medido |
|---|---|---|
| `1xxxx` · `2xxxx` · `3xxxx` | contado de La Piedad · Morelia · Zamora | de las `2xxxx`, 1,008 de 1,027 tienen zona `20000` |
| `CR1###` · `CR2###` · `CR3###` | **crédito**, por zona: `CR1001` = crédito, La Piedad, consecutivo 001 (Francisco, 2026-11-08). Es la forma que da el módulo | 10 hoy (`CR1021`…`CR1066`, `CR2017`, `CR3093`, `CR3105`); ninguna aparece creada en la bitácora |
| `C1xxx` · `C2xxx` · `C3xxx` | crédito, forma vieja que sigue en uso | 120 · 120 · 111 (`C1120` se dio de alta el 2026-11-07). ⚠️ **9 de las 10 `CR` son el mismo cliente que la `C` de su número** (`CR1026` y `C1026`, mismo nombre): no son un consecutivo aparte (D8) |
| `O` + letra | otros ingresos no comerciales | 16 (`OC001`, `OD001`…) — **no** se dan de alta aquí |
| `TI…` | traspasos internos | 8 — **no** se dan de alta aquí |

Las zonas de clientes son `10000`, `20000` y `30000` en `kduk` (`01`, `02` y `03` son otras). El
grupo de «venta de piso» de cada sucursal y su vendedor de piso salen de `kduj`/`kduv` (p. ej.
`2VP01` Morelia Abastos → vendedor `20002` en 168 de 178 fichas).

**Por qué asistir tanto** (Francisco: *«ahora no permitimos que todos los usuarios den de alta
clientes… tenían bastantes errores ortográficos»*). Medido en las 2,468 fichas de la base 00:
- Michoacán está escrito de **11 maneras** (`MICHOACÁN` 361, `MICHOCAN` 12, `MICHOACAN\r` 9, `MORELIA` 8, `MCIHOACAN` 5…);
- 54 RFC mal formados (4 son `XAX010101000`) y 30 RFC repetidos entre claves;
- 118 fichas sin CP, y 150 cuyo estado no es el de su CP;
- 42 con un carácter de control pegado y 1 con apóstrofo (rompe los comandos de la propia forma).

**El armador reproduce la fila real:** con los mismos datos que se le dieron a Kepler, da 30 de 30
columnas iguales en `kdud` y 19 de 19 en `kdfedir`. La comparación se corrió fuera del repo.

### 4.2 Lo que llega para un alta no es sólo el PDF del SAT (2026-11-22)

Con el módulo ya en pruebas, Francisco juntó del histórico **siete documentos reales** que llegaron
para dar de alta un cliente. **Ninguno es el PDF del SAT con texto**, que era lo único que el lector
de `[ALC.1.1]` sabía leer. Con todos ellos el alta habría sido a mano. ⛔ Los documentos **no se versionan**:
traen RFC, CURP, domicilios y teléfonos de personas reales.

| Lo que llegó | Cuántos | Qué trae, y qué le falta |
|---|---:|---|
| Foto de una etiqueta o nota con los datos fiscales | 1 | RFC, nombre, CP, régimen, uso de CFDI y forma de pago escritos a mano o impresos; «tarjeta» sin decir si es de crédito o de débito |
| Captura de la ventana de Wincaja «Datos del cliente para facturación CFDI» | 2 | RFC (a veces el genérico), nombre, domicilio, correo, teléfono y la clave del cliente en Wincaja; sin régimen |
| Captura del «Catálogo de clientes» de otro sistema | 1 | razón social, RFC, régimen, uso de CFDI, forma y **método** de pago |
| Foto de páginas de una constancia | 2 | lo de la constancia, pero en foto, así que no hay texto que leer, y puede faltar una página |
| Captura de celular de un PDF de constancia | 1 | la constancia en imagen, recortada por la pantalla |

**Qué se construyó** (`[ALC.4.1]`–`[ALC.4.5]`):
- El alta recibe **de 1 a 4 archivos del mismo cliente** y los lee juntos. El PDF del SAT con texto
  se sigue leyendo **sin IA** (exacto y gratis). Lo demás va en **una sola llamada** a un modelo con
  visión (Claude, por el `AnthropicService` que la Suite ya usa en NP.7). La salida es estructurada:
  copia lo que ve, deja vacío lo que no está y nunca arma un RFC o una CURP a partir del nombre.
- **Lo que devuelve la IA se trata como la captura de un tercero.** RFC y CURP pasan por su dígito
  verificador. Si no cuadra, se proponen igual, para que la persona los corrija mirando la foto, pero
  con el aviso «La IA leyó «X», pero…», y la regla de la solicitud no deja guardarlos así. Régimen, uso
  de CFDI y forma de pago se buscan en los catálogos del SAT del ODS: si hay dos candidatos, no se
  elige ninguno. «Tarjeta», sin decir si es de crédito o de débito, no se adivina. Lo que la IA marcó como dudoso se dice junto a su casilla. Si entre los archivos viene
  la constancia en PDF, **la constancia gana** y la IA sólo llena los huecos.
- **Cada lectura queda guardada**: los archivos, el modelo, el costo y lo que se propuso. Al crear la
  solicitud se guarda también **qué corrigió la persona**. Así se puede medir si la IA ayuda, en vez de
  suponerlo.
- **Apagada por default** (`ALC_AI_ENABLED`): el código nace apagado y así queda en cualquier entorno
  nuevo. En **prod** está encendida desde el 2026-11-22, por la firma de D9 (§7).

⚠️ **NO MEDIDO: qué tan bien lee la IA los siete documentos reales.** Hasta el 2026-11-22 probarlo era
mandarlos al proveedor, que es justo lo que D9 decidía; firmada D9 y encendida la lectura, la medición
ya se puede hacer y sigue **pendiente**: `customer_onboarding_readings` tenía 0 filas al encenderla. Las pruebas usan documentos **sintéticos** con la forma
de los reales (RFC de prueba del SAT, CURP de ejemplo de RENAPO).

---

## 5. Reglas que no se discuten

- ⛔ **La constancia NO se exige.** Pedirla para facturar es infracción (CFF 83 fr. IX, 2026 —
  [`FASE_PDV`](FASE_PDV_PUNTO_DE_VENTA.md) §12 R6). La CSF **prellena**; la captura a mano de RFC,
  nombre, CP fiscal y régimen está siempre disponible y vale lo mismo.
- ⛔ **Sin importer y sin copia** (regla 1–2): el maestro de Kepler y los catálogos del SAT se **leen**
  del ODS. La solicitud de alta y la constancia son **datos propios** (HITL): eso sí es tabla.
- **Aviso de privacidad** (LFPDPPP 2025, PDV R9): la CSF trae CURP y domicilio; se guarda con acceso
  por permiso y con plazo de resguardo (D5).
- Un endpoint que escribe no está probado hasta ejercerlo contra base real con el payload de la
  pantalla (regla 13). Escribir en Kepler, además, **necesita firma propia** (D1-b).

---

## 6. Qué NO incluye

- Limpiar el maestro de Kepler (RFC genéricos, fichas que difieren entre sucursales, duplicados por
  RFC). La fase **evita duplicados nuevos**; los viejos se **declaran** al dar de alta («este RFC ya
  tiene la clave X en N sucursales»), no se fusionan.
- Fusionar dos fichas de la Suite (ya fuera de MCP.3.8).
- Prospectos del CRM (`kdudp`).
- Facturar: la fase deja la ficha lista para el CFDI; el timbrado sigue en Kepler / Fiscal.
- Portal B2B: que el cliente se dé de alta solo (otra fase si se pide).
- Quitar el bloqueo `[VK.4]` (alta en rutas gobernadas por Kepler): depende de `[VK.7]`.
- Validar contra el SAT en línea, salvo que D4 lo pida.

---

## 7. Decisiones

| # | Decisión | Opciones | Recomendación · ✅ firma |
|---|---|---|---|
| **D1** | ¿Quién escribe la ficha en Kepler? | **a)** la Suite arma la ficha en el orden de la forma y la persona la captura en Kepler con un «copiar» por casilla; la Suite **encuentra sola** la clave nueva en el ODS (mismo RFC o nombre) y la liga · **b)** la Suite escribe `kdud` en Kepler, detrás de `kepler_push_switch` tipo `cliente`, canario 1/día | **a) primero, b) después.** (a) no pide firma de escritura y ya quita la doble captura de datos fiscales. (b) es el **tercer documento** que la Suite escribiría en Kepler (ADR-092 firmó uno; COT.7 pidió su firma aparte), y antes hay que medir cómo propaga el concentrador (§4.1): escribir en una sucursal puede no llegar a las otras 8, o pisar una clave local (el aviso de la propia forma). ✅ **Francisco, 2026-11-04: D1-a ahora; D1-b lo hace Edgar** · ✅ **Francisco, 2026-11-07:** *«preparamos todo para que nuestra escritura directa a cada una de las bases de Kepler llegue bien y Edgar sólo tenga que hacer la configuración final»* → D1-b construida y **apagada** (`[ALC.2.7]`/`[ALC.2.8]`); a Edgar le queda §13 |
| **D2** | ¿Quién asigna la clave? | Kepler (con D1-a) · la Suite, siguiente libre revisando las 9 · la Suite, en un rango reservado | Con D1-a, **Kepler** (✅ sale de D1). ✅ **Francisco, 2026-11-07, con D1-b:** el consecutivo de la serie de la zona (§4.1: `1xxxx`/`2xxxx`/`3xxxx` contado; crédito `CR1###`/`CR2###`/`CR3###`, Francisco 2026-11-08). La Suite toma el siguiente contando en las **10 bases vivas** —también las claves locales— más las que ya reservó, lo **reserva** antes de escribir (índice único) y escribe el concentrador primero; un choque con un alta simultánea en Kepler lo rebota la llave primaria y se reintenta con la siguiente |
| **D6** | ¿`kdfedir` se escribe sólo donde se da el alta, como hace Kepler, o en las 10? | Una base · las 10 | **Las 10** (decisión de Claude, 2026-11-07): Kepler la deja donde se abrió `FE33Dir` (1,157 clientes la tienen en una sola base), y una sucursal sin ella factura sin régimen ni uso de CFDI. Escribirla en todas no cambia lo que Kepler ya hace en esa base. Si Edgar prefiere copiar a Kepler, es una línea en el adaptador |
| **D7** | ¿Quién pulsa «Dar de alta en Kepler»? | Quien captura · Crédito y Cobranza · otra área | **Crédito y Cobranza** (rol `credito_cobranza`) + `superadmin`, en la llave nueva `COMMERCIAL_ALTA_CLIENTES_KEPLER`: Francisco, 2026-11-07: *«ahora no permitimos que todos los usuarios den de alta clientes»*. Capturar la solicitud sigue abierto a los 12 roles de D3. ⚠️ **A quién va es propuesta de Claude: falta que Francisco lo confirme** |
| **D8** | La clave de crédito | `C1xxx` · `CR1###` | ✅ **Francisco, 2026-11-08:** *«CR1001: CR = crédito, 1 = zona La Piedad, (123) el consecutivo del cliente con crédito»*. ⚠️ Medido después: 9 de las 10 `CR` que ya existen son el mismo cliente que la `C` de su número, y la forma `C` sigue en uso (`C1120`, 2026-11-07). Para que un número nuevo no repita el de otro cliente de crédito, **el consecutivo cuenta las dos formas** (decisión de Claude): hoy la siguiente sería `CR1121`, `CR2121` y `CR3112` (medido en el ODS); contando sólo las `CR` sería `CR1067`, número que ya es de `C1067`. Si Francisco quiere el consecutivo sólo de las `CR`, es una línea (`cuenta` en `serieDe`) |
| **D3** | ¿Quién da de alta y quién aprueba el crédito? | Alta: caja / encargado de sucursal · vendedor · telemarketing · crédito y cobranza. Crédito, plazo, descuento y comisión: ¿quién firma? | ✅ **Francisco, 2026-11-04:** da de alta *«cajero, encargado, auxiliar, vendedor (todos), gerente, dirección»*; aprueba **Crédito y Cobranza** y, en su ausencia, la **Gerencia Administrativa y Financiera** y **Dirección General**. En roles de prod (medido): alta → `cajero`, `encargado_tienda`, `encargado_bodega`, `auxiliar_tienda`, `vendedor_ruta`, `vendedor_telemarketing`, `telemarketing`, `supervisor_ventas`, `promotor_ruta` y `facturacion` (✅ Francisco, segunda respuesta), `gerente_compras`, `direccion`. ✅ Segunda respuesta: *«la persona que autoriza es Perla de Crédito y Cobranza, Paulina es gestora»* → crédito **por persona** a `perla_garcia` (su rol `finanzas_operativo` lo comparten 8) y, en su ausencia, roles `finanzas` (puesto `jefe_finanzas`) y `direccion`. El rol `credito_cobranza` (Paula Alanis y Gloria Vera) **no** autoriza. ⚠️ Inferido: «Paulina» = Paula Lissett Alanis (no hay ninguna Paulina en Crédito y Cobranza). Fuera: `auxiliar_compras` (5), `piso_tienda` (7) |
| **D3b** | ¿Quién **ve** la bandeja sin capturar ni aprobar? | Darles la llave de captura · una llave nueva de sólo consulta | ✅ **Francisco, 2026-11-06:** *«Paulina y Gloria ven solicitudes de alta, también las gerencias de zona y Dirección General»*. Se construyó la de **sólo consulta** (`COMMERCIAL_ALTA_CLIENTES_VER`, `[ALC.0.6]`): «ven» no es «capturan, ligan y cancelan». Va al rol `credito_cobranza` (3 personas, medido: Paula Alanis, Gloria Vera y, como rol secundario, Jesús Carrillo, que ya veía por `finanzas`/`direccion`). Gerencia de Zona (puesto `jefe_zona`: 3 personas, todas `superadmin`; su rol por defecto `supervisor_ventas` también tiene la de captura) y Dirección General (`direccion`: 2) **ya la veían**: nada que repartir. ✅ **Francisco, misma fecha: *«maria de la paz no»*** — `maria_gutierrez` (Jefe de Tesorería) aprobaba crédito sin que nadie la nombrara, por su rol secundario `finanzas`: se le **niega por persona** (`[ALC.0.7]`). ⚠️ Los `superadmin` (Sistemas, los 3 gerentes de zona y Viviana Flores) también pueden aprobar: el modo god entra a todo y una negación por persona no lo detiene |
| **D4** | ¿Se valida contra el SAT en línea? | No (formato, dígito verificador, catálogos del ODS) · servicio del PAC · página del QR (`idCIF`) | **No en esta fase.** Lo fuera de línea atrapa los errores de captura; lo en línea es un servicio externo (ADR-040: integrar) que se decide aparte |
| **D5** | ¿Se guarda la constancia y por cuánto? | No guardar · guardar en el almacén de objetos con permiso y plazo | **Guardar**, con el `object-storage` que ya existe en `libs/platform-core`, visible sólo con el permiso del módulo, con fecha de emisión a la vista (una CSF vieja puede tener otro domicilio). Construido así (carpeta `alta-clientes/`, liga de 10 min). ⚠️ **Plazo de resguardo: sin firmar, lo fija Dirección** |
| **D9** | ¿Se mandan a un proveedor de IA los documentos del cliente que no son el PDF del SAT (fotos, capturas; §4.2)? | No: esos se capturan a mano, como hoy · Sí, a Anthropic (Claude), con el aviso de privacidad al día y un tope diario | **Sí, con tres condiciones** (propuesta de Claude). (1) El aviso de privacidad (LFPDPPP, §5) dice que los datos fiscales se mandan a un **encargado** que los procesa por cuenta de la empresa. (2) Tope diario: `ALC_AI_DAILY_CAP`, 60 por default. (3) Antes de quitar la revisión humana, medir con las correcciones guardadas. Costo **estimado** con `claude-opus-5-5` y 4 fotos: unos 12,000 tokens de entrada y 2,000–3,000 de salida, **≈ US$0.10 por lectura** y **≤ US$6 al día** con el tope. El costo **medido** queda en `cost_usd` de cada lectura. La pantalla avisa que «la IA puede equivocarse», y nada entra a la solicitud sin que la persona lo revise. Interruptores: `ALC_AI_ENABLED=true` la enciende; `ALC_AI_MODEL`, `ALC_AI_EFFORT` y `ALC_AI_DAILY_CAP` la ajustan; la llave es la `ANTHROPIC_API_KEY` que ya lee `AnthropicService` (**medida el 2026-11-22: está en el secreto `prod-env`**). ✅ **Firmada por Edgar el 2026-11-22 («enciende la IA de clientes»): `ALC_AI_ENABLED=true` en el `api` de prod, tope de 60 al día y `claude-opus-5-5` por default.** Queda con Dirección lo que no es código: que el aviso de privacidad (§5) diga que los datos fiscales se mandan a un encargado que los procesa por cuenta de la empresa |

Lo que **no** depende de ninguna decisión: el lector de la CSF y las validaciones (C1) se pueden
construir con cualquier respuesta.

---

## 8. El orden

| Orden | Frente | Por qué ahí |
|---|---|---|
| 1 | **C0.3** — dónde guarda Kepler régimen y CP fiscal del receptor | Sin eso, «lista para Kepler» miente: la ficha quedaría sin el dato que el CFDI 4.0 exige |
| 2 | **C1** — lector de la CSF + validaciones + armado de la ficha | No depende de D1–D5; es lo que quita los errores de tecleo |
| 3 | **C2/C3 con D1-a** — solicitud, aprobación, bandeja, liga automática | Reusa la bandeja de MCP.3.8 (ADR-056: no otra bandeja) |
| 4 | **D1-b** — escribir `kdud` en Kepler | Sólo con firma y con la propagación del concentrador medida — ✅ medida (§4.1) y construida apagada el 2026-11-07; falta §13 |
| 5 | **ALC.4** — leer con IA lo que no es el PDF del SAT (§4.2) | Pedido de Francisco con el módulo ya en pruebas (2026-11-22): 7 de 7 documentos del histórico eran fotos o capturas. Construido apagado; encenderlo es D9 |

⚠️ **Cómo se hizo de verdad (2026-11-04):** 2 y 3 se construyeron **antes** que 1, a pedido de
Francisco. Mientras ALC.0.3 no se cierre, la Suite guarda el régimen y el CP fiscal en su propia ficha
(`commercial.customers`), pero **no sabe si Kepler los tiene** para timbrar: la pantalla no lo afirma.

Prioridad con la regla de Edgar: **dinero Bajo–Medio** (beneficio sobre todo indirecto: facturación
correcta, crédito con firma; directo, los $88,221.82 de pedidos de clientes sin clave) × **esfuerzo L**
(2–4 semanas para 1–3, estimado) → **prioridad 3–4**. El frente 2 solo es **M** y es el que más
fricción quita en caja.

---

## 9. Las capas

### C0 · Dato
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| ALC.0.1 | Duplicados y liga leídos **directo de `kepler_ods.kdud`** (RFC `c10`, nombre `c3`, crédito `c15`/`c16`/`c17`). Cambió: **no** se toca `analytics.v_customer_master` (la usan otras pantallas; `vk_cartera_datos_kepler` ya hizo lo mismo) | 🧪 | Prueba con base real (fichas ficticias en la transacción) |
| ALC.0.2 | Catálogos del SAT leídos del ODS, sin copia: régimen `kdfe33satrf` (19 claves en prod; `c3` = física, `c4` = moral, `c6` = fin de vigencia), CP `kdfe33satcp` (95,748). `app_runtime` los lee (medido) | 🧪 | La CSF de prueba de persona física da 612 y 605; la de moral, 601 |
| ALC.0.3 | **Decodificar dónde guarda Kepler el régimen y el CP fiscal del receptor** | 🧪 | Cerrado por `[ALC.0.8]`: `kdfedir`. ⚠️ El contraste contra el XML de un CFDI timbrado **no se hizo**: el testigo es la bitácora de Kepler (`kdlogmov` nombra las columnas 18, 16 y 14 de `KDFEDIR` al capturar 612, G01 y 28) |
| ALC.0.4 | `commercial.customer_onboarding_requests` (mig `20261104235236`): dato propio con `tenant_id`, auditoría, RLS `FORCE`, sin `DELETE` para `app_runtime`, `CHECK` de estados y montos, **un RFC propio con una sola solicitud abierta** (índice parcial). La ficha de la Suite sigue en `commercial.customers`: al ligar se llenan `rfc`, `legal_name`, `regimen_fiscal`, `billing_address.zip` (columnas que ya existían; **ningún `NOT NULL` nuevo**) | 🧪 | `up()` **NO EJECUTADO** aquí (sin base de pruebas): lo corre el CI al levantar la base (`dev-bootstrap-empty-db.js`) y la prueba de base real. ⚠️ Antes de prod, aplicarla una por una |
| ALC.0.5 | Las dos llaves repartidas en la misma migración (D3): `COMMERCIAL_ALTA_CLIENTES` a 10 roles y `COMMERCIAL_ALTA_CLIENTES_CREDITO` a 3 (+ `superadmin`). Falla si ninguna queda repartida (regla 20) | 🧪 | Se verifica en prod al aplicarla: el log dice qué roles quedaron en `true` |
| ALC.0.6 | Llave de **sólo consulta** `COMMERCIAL_ALTA_CLIENTES_VER` (D3b) al rol `credito_cobranza` (mig `20261106181031`, sólo `UPDATE`): abre bandeja, detalle, PDF de la constancia y catálogos; ninguna escritura. La pantalla no le ofrece «Ligar» ni le pide ligar | 🧪 | `customer-onboarding.controller.spec.ts` recorre los 10 endpoints con la regla de `RolesGuard`; prueba negativa: abrir `link` a `_VER` la pone roja. En prod: el log de la migración nombra a quién llegó; luego re-login |
| ALC.0.7 | `COMMERCIAL_ALTA_CLIENTES_CREDITO` **negada por persona** a `maria_gutierrez` en `identity.user_permissions` (misma mig `20261106181031`): le llegaba por su rol secundario `finanzas`, que no se le quita porque le da el resto de Finanzas. La persona gana sobre el rol en los dos sentidos (`[ID.21]`) | 🧪 | Medido antes: sin fila previa para esa llave. `up()` NO MEDIDO en el CI (la base desde cero no tiene a la persona). En prod: el log dice `NEGADA a maria_gutierrez`; después, ella ya no ve el módulo |
| ALC.0.8 | **Lo fiscal del receptor vive en `kdfedir`** (`c1=3`, `c2`=clave, `c3='1'`): `c18` régimen, `c16` uso de CFDI, `c14` forma de pago, `c13` CP fiscal, `c19` nombre fiscal (§4.1). Cierra ALC.0.3. Catálogos del SAT en el ODS: `kdfe33satuso` (`c7` = regímenes que admiten cada uso) y `kdfe33satfopg`; `app_runtime` los lee (medido) | 🧪 | Testigo: la bitácora `kdlogmov` del alta 21054 nombra las tres columnas con los valores capturados. NO MEDIDO contra el XML de un CFDI timbrado |
| ALC.0.9 | **Cómo se propaga un alta**: la librería del cliente `pv_sc_lib` repite en las 9 sucursales lo que se guarda en el concentrador; la base no replica, y `kdfedir` no se propaga (§4.1) | 🧪 | El código de `md_cat_cli.kpl` y la fila 21054: `kdud` idéntica en 9 bases, `kdfedir` sólo en la 08. ⚠️ `pv_sc_lib.kpl` no estaba en el recurso compartido: se leyó quién la llama, no su código |
| ALC.0.10 | **La nomenclatura de claves** (Francisco, 2026-11-07 y 11-08): contado `1xxxx`/`2xxxx`/`3xxxx` y crédito `CR1###`/`CR2###`/`CR3###` por zona, con un consecutivo que también cuenta las `C1xxx` viejas (D8); `O…` y `TI…` no son altas de este módulo (§4.1) | 🧪 | Contrastada con las fichas de Kepler. Siguiente de crédito hoy: `CR1121`, `CR2121`, `CR3112` (ODS, 9 sucursales). Negativa: contando sólo las `CR` sale `CR1067`, número de otro cliente → 2 rojas |

### C1 · Dominio
| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| ALC.1.1 | **Lector de la CSF** en `libs/platform-core/src/lib/sat/` (compartido: Fiscal, Compras y RH también reciben constancias). `pdf-texto.ts` lee el texto con su posición usando `pdf-lib`, **sin dependencia nueva** (la constancia la genera Oracle XML Publisher con Helvetica estándar en WinAnsi: medido); `constancia-situacion-fiscal.ts` lee por rótulo, une la segunda línea de un valor largo y la de un régimen largo, y separa el recuadro de emisión del de la cédula. Sin texto → `sin_texto`; fuente compuesta → `fuente_no_soportada`; nunca un campo inventado | 🧪 | 12 pruebas con constancias **sintéticas** (física con 3 regímenes y uno vencido, «Y Calle» en la página 2; moral con razón social en dos líneas y régimen largo; no-PDF, sin texto, no-constancia, sin RFC, estatus SUSPENDIDO). Las **dos constancias reales** se leyeron completas fuera del repo. Negativa: el umbral de segunda línea roto → rojo verificado |
| ALC.1.2 | `identidad-fiscal.ts`: RFC (forma, fecha, **dígito verificador**), CURP (forma, fecha, entidad, dígito), RFC↔CURP. Reglas de la solicitud en `alta-clientes.rules.ts` (régimen compatible con el tipo de persona, CP en el catálogo, catálogos de Kepler, montos, correo, «SA de CV» pegado al nombre) | 🧪 | 10 pruebas de identidad con anclas públicas (RFC de prueba del SAT, CURP de ejemplo de RENAPO) + 11 de reglas. **Testigo independiente:** de 760 RFC bien formados del maestro de Kepler, 736 (96.8 %) cuadran con el verificador; los 24 que no son capturas con un carácter cambiado. Negativa: la regla del RFC de la ficha rota → rojo verificado |
| ALC.1.3 | `ficha-kepler.ts`: la constancia → la forma de Kepler con la convención **medida** del maestro (estado corto `MICHOACAN`, razón social sin régimen de capital, `AV.`, `INT 6`). Lo que no cabe se reporta, no se corta | 🧪 | La constancia de prueba da exactamente la ficha de la captura de pantalla (`AV. FRANCISCO I MADERO PONIENTE 3600` · `VICENTE GUERRERO MORELIA` · `MICHOACAN`). ⚠️ La captura real dice `AV` sin punto: la convención mayoritaria del maestro es `AV.` (45 contra 9) |
| ALC.1.4 | Duplicados: RFC propio en cualquiera de las 9 → la clave y sus sucursales; RFC genérico → nombre parecido con el motor de MCP.3.8 | 🧪 | Prueba con base real |
| ALC.1.5 | `diferenciaDeCredito`: al ligar, si Kepler tiene otro límite, plazo o descuento que lo aprobado, queda escrito en la solicitud (Kepler manda; la Suite no lo corrige) | 🧪 | 3 pruebas |
| ALC.1.6 | `kepler-cliente.armador.ts` (puro): la solicitud → la fila de `kdud` (30 columnas) y la de `kdfedir` (19), o por qué no. Serie y siguiente clave por zona y crédito (no se desborda a otra zona); texto como lo escribe Kepler (mayúsculas, sin acentos salvo la Ñ, sin comillas ni control, teléfono sólo dígitos); estado del CP del SAT; grupo de otra zona **bloquea**, vendedor de otra zona avisa; lo que no cabe **bloquea** (no se corta); uso de CFDI compatible con el régimen; forma y uso de costumbre | 🧪 | 16 pruebas. **Testigo:** con los datos que se le dieron a Kepler reproduce la fila real 21054, **30/30 en `kdud` y 19/19 en `kdfedir`** (corrido fuera del repo). Negativa: la regla de grupo y zona rota → rojo verificado |

### C2 · API (`/commercial/customer-onboarding`)
| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| ALC.2.1 | `POST constancia` → lectura + prellenado + hallazgos + duplicados + `regimenes_vigentes`; guarda el PDF (D5). `GET :id/constancia` → liga de 10 min | 🧪 | sí (almacén) | ⚠️ **NO MEDIDO** el almacén (la prueba lo simula apagado) |
| ALC.2.2 | `POST validate` (sin guardar) y `POST` (crear). Al crear, la lectura que se guarda es la del **PDF guardado**, no la que manda el navegador, y su RFC debe ser el capturado | 🧪 | sí | `test-newdb-alc-alta-clientes.js` — **corre en `pruebas-db`; aquí NO MEDIDO** |
| ALC.2.3 | `GET catalogs?branch=`: sucursales del alcance, vendedores `kduv`, grupos `kduj`, zonas `kduk`, regímenes | 🧪 | no | — |
| ALC.2.4 | `POST :id/credit` (sólo con la llave de crédito, motivo obligatorio; queda quién, con qué rol y cuándo) | 🧪 | sí | ídem |
| ALC.2.5 | `POST :id/link`: la clave debe existir en Kepler (su sucursal) y traer el **mismo RFC**; tres casos — ya hay ficha en la Suite (ancla de VK.4) · completa un `V-` (la liga es la de MCP.3.8, reusada) · ficha nueva `K<sucursal>-<clave>`. La bandeja muestra la ficha de Kepler con el mismo RFC para ligar en un clic, **sin ligar sola** (un GET no escribe) | 🧪 | sí | ídem; ⚠️ el caso `V-` NO se ejerce en la prueba |
| ALC.2.6 | `POST :id/cancel` con motivo | 🧪 | sí | ídem |
| ALC.2.7 | *(D1-b)* `KeplerClienteSinkAdapter`: `kdud` + `kdfedir` + un renglón `ALTA` en `kdlogmov` (usuario `SUITE`, con el folio) en las **10 bases**, el concentrador primero, cada una en su transacción. Sin plantilla: las columnas van todas explícitas. Idempotente: misma clave y mismo RFC = `ya_estaba`; otro cliente = `rechazada` sin tocar; un rechazo del concentrador detiene el resto. Conexión del concentrador: `KEPLER_PUSH_URL_SC` en `platform-core` (sin comodín) | 🧪 | **en Kepler** | 5 pruebas de «apagado por default» (sin las 10 conexiones no se conecta a ninguna; la de oficinas no sirve de comodín). ⛔ **El ensayo contra las 10 bases (ROLLBACK) NO SE CORRIÓ**: desde esta PC no hay acceso a Kepler; lo corre Edgar desde `md` (§13) |
| ALC.2.8 | `GET :id/kepler` (lo que se escribiría y por qué no, para cualquiera que vea la bandeja; sin escribir) y `POST :id/kepler` (llave nueva `COMMERCIAL_ALTA_CLIENTES_KEPLER`): marca «escribiendo» → clave contra las 10 bases vivas → **reserva** en la Suite (índice único) → escribe → resultado de cada base. Un reintento usa la misma clave; lo escrito no se cancela; ligar toma la clave sin teclearla. Mig `20261107181223`: 7 columnas **nullable**, CHECK «escrita ⇒ con clave», índice único de la clave, interruptor `cliente` **apagado** en las 9 sucursales (tope 1/día) y la llave a `credito_cobranza` | 🧪 | sí | `test-newdb-alc-alta-clientes.js` **55 ✓ / 0 ✗** contra una base armada como la del CI (`dev-bootstrap-empty-db.js` en un Postgres desechable, 2026-11-07), con un doble de Kepler. Negativas: sin la llave 403; apagado 409 sin consultar Kepler; dos solicitudes con la misma clave 409; escribir dos veces 409. Sin el paso de reservar, 4 rojas (mutación verificada). Migración: `up()` real ×2, `down()`, CHECK, índice y regla 20, **16 ✓** |

### C3 · UI (`/comercial/alta-clientes`, menú «Venta y clientes»)
| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| ALC.3.1 | Alta en `p-dialog`: «Subir su constancia» o «Capturar a mano» (lado a lado: la constancia no se exige) → datos fiscales · ficha de Kepler en su orden con contador de caracteres · sucursal y cartera · crédito. Hallazgo junto a su casilla; RFC/CURP/CP de la ficha siguen a los fiscales; cancelar con algo capturado pregunta | 🧪 | pantalla nueva → **0 fallas, cumple las 10 reglas** |
| ALC.3.2 | Bandeja: lo pendiente contado arriba (crédito por aprobar · por capturar en Kepler, cuántas ya tienen su clave allá · ligadas), filtro segmentado con conteos, búsqueda por nombre/RFC/folio, `p-table`; detalle en `app-side-peek` con la ficha **para copiar casilla por casilla**, la decisión de crédito, ligar y cancelar (separado y en rojo). Frescura del maestro de Kepler desde `kepler_ods._sync_status` | 🧪 | ídem |
| ALC.3.3 | **«Con RFC / Sin RFC»** junto al RFC (Francisco, 2026-11-06: *«para automatizar el avance»*). «Sin RFC» llena el genérico del SAT `XAXX010101000` (también en la ficha), fija persona física y el régimen **616** «Sin obligaciones fiscales» (el único que el SAT admite con ese RFC; sólo si está en el catálogo). Teclear el genérico a mano equivale a elegirlo. El CP fiscal **no** se llena: no tenemos el de cada sucursal (medido: `commercial.warehouses` sin dirección fiscal). Medido: **15,160 de 22,558 fichas de Kepler (67 %) son sin RFC**, el caso mayoritario. Cinco preguntas: (1) ve primero si tiene RFC; (2) en «Sin RFC» deja de ver tipo de persona y régimen, que ya están dados; (3) un clic junto al campo; (4) es el mismo dato que Kepler ya usa; (5) sí, es la captura del alta | 🧪 | `alta-cliente-form.sin-rfc.spec.ts` (5), con prueba negativa (sin fijar el 616, 2 rojas). Sin validación visual |
| ALC.3.4 | **El CP llena el estado y sugiere la colonia** (Francisco: *«para llenar menos a mano»*). `GET postal-code/:cp` (llave de captura): el estado sale del catálogo del SAT del ODS (`kdfe33satcp` → `kdfe33satedo`, **1 estado por CP, 0 ambiguos** medido) escrito como Kepler (`MICHOACAN`); el renglón 2 (colonia, municipio) sale como **sugerencia** de cómo lo escriben las fichas de `kdud` con ese CP (21,386 fichas, 486 CP; para 59300, «CENTRO, LA PIEDAD» 510 veces). ⛔ No hay catálogo de colonias ni municipios en el ODS: la colonia **se elige, no se adivina**, y no se agrega un importer. El estado no pisa lo que la persona escribió | 🧪 | Las dos consultas corridas en prod (sólo lectura): 59300 y 58000 → `Michoacán`, 00000 → nulo; `app_runtime` lee las 3 tablas. Spec (4) con prueba negativa (pisar el estado escrito, 1 roja). Sin validación visual |
| ALC.3.5 | **Ubicación del cliente, opcional** (Francisco: *«podemos agregar la info de geolocalización»*, y *«sí, hazlo»* a los dos botones). «Ubicar en el mapa» busca el domicilio capturado con el geocodificador que ya usa Reparto (`/reports/geocode`, Mapbox: **se paga por llamada**, por eso es un clic y sólo si hay calle); «Usar mi ubicación» toma el GPS del teléfono, con su precisión, para el vendedor parado en la tienda. Un clic en el mapa corrige el punto. Mig `20261106232506`: 4 columnas **nullable** en la solicitud + CHECK (las dos coordenadas juntas, rango, origen). Al ligar, el punto pasa a `commercial.customers.latitude/longitude` **sólo si estaba vacío** (628 de 1,903 clientes lo tienen hoy). Kepler no lo recibe (D1-a). Opcional por decisión de Claude: sin señal o sin dirección encontrable, el alta no se traba | 🧪 | Prueba con base real extendida: guarda el punto del GPS con su precisión, sin ubicación se da de alta igual, latitud 120 → 400 (negativa) y al ligar pasa a la ficha (corre en `pruebas-db`; aquí NO MEDIDO). Regla: imposible bloquea, fuera de México avisa (negativa: sin el bloqueo, 1 roja). Pantalla: 3 pruebas (sin calle no se gasta una llamada; no encontrada no inventa punto; GPS → mapa → quitar). Sin validación visual |
| ALC.3.6 | **El módulo asiste** (Francisco, 2026-11-07: *«que este módulo asista demasiado al usuario»*): la sucursal pone la zona, su grupo de piso y el vendedor de ese grupo; grupos y vendedores se filtran por la zona; sólo zonas de clientes; uso de CFDI (sólo los que el SAT admite con el régimen) y forma de pago con el de costumbre; al guardar, la ficha queda como la escribe Kepler y el **estado sale del CP** («Michocan» → `MICHOACAN`, y se dice) | 🧪 | `alta-cliente-form.cartera.spec.ts` (6; negativa: sin el filtro de zona, 2 rojas) + 2 de reglas (uso/forma del catálogo; negativa G01 con 616) + la prueba con base real. Sin validación visual |
| ALC.3.7 | **«En Kepler»** en el detalle de una solicitud lista: la clave que le tocará (grande), «Dar de alta en Kepler» con confirmación, o por qué todavía no se puede en una línea; el resultado de cada una de las 10 bases con su motivo; las casillas de `kdud` y de «Dirección fiscal» con su rótulo y «copiar» (la guía exacta mientras la escritura está apagada); escrita, se liga sin teclear la clave | 🧪 | `check:pantalla` 0 fallas; `ngc` sin errores de tipo en las plantillas. **Sin validación visual** |

Las cinco preguntas de `diseno` §0b se contestaron antes de la plantilla y viven en el encabezado de
`comercial-alta-clientes.component.ts`. ⚠️ **Sin validación visual**: la pantalla no se ha visto en un
navegador. ⚠️ La revisión de diseño independiente (`auditoria-diseno` §9) **no se hizo**: queda como
deuda antes de soltar.

### ALC.4 · Leer con IA lo que no es el PDF del SAT (§4.2, D9)
| # | Capa | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|---|
| ALC.4.1 | C0 | `commercial.customer_onboarding_readings` (mig `20261122115947`): una fila por lectura, sea leída o fallida (archivos, fuente `pdf_texto`/`ia`/`mixta`, modelo, uso y `cost_usd`, propuesta y correcciones). `tenant_id`, auditoría, RLS `FORCE`, sin `DELETE`. CHECK: «leída ⇒ con propuesta» y «no leída ⇒ con motivo». La solicitud gana `reading_id` (**nullable**, índice único: una lectura, una solicitud) y el origen `documento` | 🧪 | `up()` real ×2, `down()`, `up()` otra vez y 3 negativas del CHECK: **7 ✓** en un Postgres armado como el del CI |
| ALC.4.2 | C1 | `ia/lectura-documento.*` (puro): esquema de salida estructurada **sin uniones** (el tope es 16), instrucciones (copiar, no inventar, del CFDI sólo el **receptor**), y la propuesta revisada por código: dígitos verificadores, catálogos del SAT, dudosos en su casilla, rellenos como vacío. La constancia oficial gana sobre la IA. Correcciones: «corregido» si la máquina propuso y la persona cambió, «completado» si venía vacío | 🧪 | `lectura-documento.spec.ts`: **14 pruebas**, una por cada tipo de documento de §4.2 con datos sintéticos, y 4 negativas. Mutación: sin la regla de «tarjeta», rojo verificado |
| ALC.4.3 | C2 | `POST documentos` (llave de captura): 1–4 archivos (PDF, JPEG, PNG o WebP, ≤10 MB). El PDF con texto se lee sin IA; lo demás va a la IA sólo si está encendida y queda tope diario. Las fotos pasan por `prepararFoto` de NP.7. Los archivos se guardan **sólo si hubo lectura**. `GET :id/documentos` (llave de consulta): ligas de 10 min. Al crear con `lectura_id`, el servidor decide el origen, exige que el RFC sea el de la constancia si la hubo, y la lectura no se reusa (409). Límite de JSON propio de esa ruta: 24 MB | 🧪 | `test-newdb-alc-alta-clientes.js` §9: **68 ✓ / 0 ✗** en total (13 de ALC.4), con un doble del lector y del almacén. Negativas: con la IA apagada la foto no se lee y el modelo **no se llama**; pasado el tope del día, tampoco; una lectura no sirve a dos solicitudes (409); una que no existe (400); un rechazo del modelo no se vuelve datos y la lectura fallida queda con su costo. ⚠️ **No se ejerce** el RFC distinto al de la constancia en una lectura mixta: el código lo rechaza, pero ninguna prueba lo pasa. `controller.spec`: quien sólo consulta o aprueba crédito no llega a `leerDocumentos` |
| ALC.4.4 | C3 | El alta: «Subir sus documentos» (hasta 4, varios a la vez) y, en pantalla táctil, «Tomar foto». Con la IA apagada sólo acepta PDF y lo dice. Miniaturas de lo que se subió, aviso «la IA puede equivocarse» junto a lo que llenó, y el uso de CFDI, la forma de pago y el comentario prellenados. La foto se reduce en el navegador a ≤2000 px | 🧪 | `check:pantalla` 0 fallas; `ngc` sin errores de tipo en las plantillas. **Sin validación visual** |
| ALC.4.5 | C3 | El detalle: el renglón «Constancia» pasa a «Documentos» (de dónde salió: PDF del SAT, IA o mixta; cuántos archivos; cuántas casillas corrigió la persona) con «Ver archivos» | 🧪 | ídem |
| ALC.9b | — | Deuda ADR-056: el compresor de fotos de ALC.4.4 es el **tercero** del front (Compras `imagenes-a-pdf.ts`, Finanzas `camera-shot`). Hay que unificarlos en `shared/` | ⬜ | — |

Las cinco preguntas de `diseno` §0b, para ALC.4.4–4.5:
1. **Qué ve primero:** las dos maneras de empezar, lado a lado: «Subir sus documentos» o «Capturar a
   mano». Después de leer, lo prellenado, con el aviso de la IA arriba de lo que llenó.
2. **Qué no ve:** el modelo, los tokens ni el costo, que quedan en la lectura guardada. «Tomar foto» no
   aparece en escritorio, y con la IA apagada no se ofrecen las fotos.
3. **Accesibilidad:** un clic para subir; los avisos van junto a su casilla; las miniaturas sirven para
   comparar sin salir del diálogo.
4. **A qué proceso está ligada:** la lectura queda ligada a la solicitud (`reading_id`), y desde el
   detalle se abren los archivos de los que salió.
5. **Si le toca a esta pantalla:** sí; es la misma alta, con otra entrada.

---

## 10. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| ~~Se construyó por encima del cupo~~ **CERRADO 2026-12-04** | — | **El cupo dejó de existir el 2026-11-27** (Edgar): el tope de 4 fases 🔨 se retiró porque no limitaba — medido ese día, en 90 días entraron 12 fases a 🔨 y salieron CERO, con el tope saltado ocho veces. Ya no hay permiso que pedir. Lo que SÍ sigue abierto para esta fase es dueño y fecha de cierre (`caducidad.js` la marca «sin tarjeta en el tablero») | Nada: no requiere firma |
| Encender D1-b | Edgar | Construida y apagada; falta la configuración que no es de código (conexiones, `GRANT`, ensayo) | §13, en su orden |
| Conexión al concentrador | Edgar | El concentrador no está en el ODS y `pv_suc_ip` no publica su dirección: no sabemos dónde está su Postgres | `KEPLER_PUSH_URL_SC` en el secreto `kepler-push` |
| D7 (quién pulsa) | Francisco | Personas | §7 |
| D4 (SAT en línea) y plazo de resguardo de D5 | Edgar (D4) · Dirección (D5) | Servicio externo · dato personal | §7 |
| ~~Encender la lectura con IA (ALC.4)~~ | — | ✅ Edgar firmó D9 el 2026-11-22; migración aplicada y `ALC_AI_ENABLED=true` en prod (§7) | — |
| Aviso de privacidad al día (condición 1 de D9) | Dirección | La lectura YA está encendida: los datos fiscales salen hacia un encargado externo y el aviso tiene que decirlo | Que Dirección publique el aviso con esa cláusula |
| ~~Régimen del receptor en Kepler sin ubicar~~ | — | ✅ Está en `kdfedir` (§4.1, `[ALC.0.8]`) | — |
| ~~Propagación del concentrador sin medir~~ | — | ✅ Medida: `pv_sc_lib`, del lado del cliente (§4.1, `[ALC.0.9]`) | — |
| ~~Constancia de persona moral para pruebas~~ | — | ✅ Francisco la dio el 2026-11-04; se usó para armar la sintética y no se versiona | — |

---

## 11. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida**, antes/después publicado — después de soltar
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056) — falta ALC.0.3
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla — escrita
      (`test-newdb-alc-alta-clientes.js`), falta verla verde en `pruebas-db`; el caso `V-` y el almacén, NO MEDIDOS
- [x] 4. Toda prueba nueva **rota a propósito una vez**, rojo verificado (lector y regla, 2026-11-04)
- [x] 5. El lector de la CSF y las validaciones de RFC/CURP en `libs/platform-core` (compartido) — las
      cinco regex sueltas de RFC que ya había quedan como deuda: `[ALC.9]`
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + roadmap de `CLAUDE.md` al día — tracker y roadmap sí
- [ ] 7. **En prod**, o escrito por qué no y qué falta — falta aplicar la migración y soltar

---

## 12. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-11-04 | Plan escrito con prod medido en sólo lectura. Queda ⬜: sin cupo | Francisco + Claude |
| 2026-11-04 | Francisco firma D1-a, D3 y da la constancia de persona moral; pide construir ya. C0–C3 en código: 39 pruebas unitarias en verde, prueba con base real escrita (corre en CI), `check:pantalla` 0 fallas. Sin commit: había una fusión ajena a medias en el árbol compartido | Francisco + Claude |
| 2026-11-06 | PR #493 sobre `main` @ `fe1810cd9`. El CI cazó dos defectos que lo local no veía: (1) la plantilla pasaba `$event.data` de `onRowSelect` (en PrimeNG 22 puede ser una fila, una lista o nada) a un parámetro `SolicitudAlta` → TS2345 en el build; `tsc` no revisa plantillas y el `ngc` local no llegaba a ellas por las marcas de conflicto de la fusión ajena. (2) la FK de la migración apuntaba a `public.tenants`, que es una **vista** (también en prod: la migración habría fallado al aplicarla) → `identity.tenants`. La prueba con base real quedó NO MEDIDA en esa corrida porque la migración no aplicó | Francisco + Claude |
| 2026-11-06 | #493 fusionado y su migración aplicada en prod (16:08 UTC, medido en `knex_migrations`). Francisco firma D3b: las gestoras de Crédito y Cobranza **ven** la bandeja. Medido en prod: ellas no la veían; Gerencia de Zona y Dirección General sí. Se agrega la llave de sólo consulta `[ALC.0.6]` en vez de darles la de captura. Al medir quién aprueba crédito apareció María de la Paz Gutiérrez (Tesorería, por su rol secundario `finanzas`); Francisco: *«maria de la paz no»* → negada por persona `[ALC.0.7]`. Revisión adversarial (4 lentes + escéptico por hallazgo): 1 defecto confirmado y corregido (el texto para quien sólo consulta daba por hecho que la ficha con el mismo RFC era la buena) | Francisco + Claude |
| 2026-11-06 | Francisco pide llenar menos a mano: «Sin RFC» llena el genérico del SAT (`[ALC.3.3]`) y el CP llena el estado y sugiere la colonia (`[ALC.3.4]`). Medido antes: 67 % de las fichas de Kepler son sin RFC; el ODS da el estado por CP pero NO trae colonias ni municipios. Geolocalización: hay geocodificador (Mapbox, `/reports/geocode`) y `commercial.customers` tiene `latitude`/`longitude`; falta decidir cómo se captura | Francisco + Claude |
| 2026-11-06 | Francisco: *«sí, hazlo»* → `[ALC.3.5]` ubicación opcional con dos botones (domicilio en el mapa · GPS del teléfono). Edgar trajo `main` a la rama de #501 (`c3d70a6b5`); ALC.3.5 va encima, en el mismo PR | Francisco + Claude |
| 2026-11-07 | #501 fusionado con dos defectos míos que cazó `pruebas-db` (informativa, no bloquea): el INSERT de la solicitud traía **30 `?` para 29 valores** (crear daba 500) y la migración `20261106232506` **no agregaba `longitude`** (reusaba un `knex.schema` para varios `hasColumn`). Al probar el arreglo con un Postgres desechable apareció un tercero: el CHECK dejaba entrar latitud sin longitud (un CHECK que da NULL pasa). Arreglado en `[ALC.3.5.1]`, con el `up()` real corrido dos veces, el `down()` y la versión vieja fallando. Prod no se tocó: seguía en `b852ba8ba` | Francisco + Claude |
| 2026-11-07 | En prod (`aee639d73`, con #503 y sus 2 migraciones). Francisco da de alta un cliente en Kepler desde el concentrador y pide revisar qué cambió para diseñar la escritura directa, con la nomenclatura de claves y *«que este módulo asista demasiado al usuario»*. Medido (§4.1): la ficha llegó a las 9 bases y lo fiscal sólo a una; la propagación es del cliente de Kepler (`pv_sc_lib`), no de la base; lo fiscal del receptor vive en `kdfedir` (cierra ALC.0.3). Construido apagado: armador (reproduce la fila real 30/30 y 19/19), adaptador a las 10 bases, plan y escritura en la API, asistencia en la captura y el panel «En Kepler». Al armar la base como el CI apareció que la regla 20 hacía que el arranque **saltara** la migración (columnas incluidas): ahora se exige sólo si el rol existe | Francisco + Claude |
| 2026-11-08 | Francisco: *«CR1001: CR = crédito, 1 = zona La Piedad, (123) el consecutivo del cliente con crédito»*. La serie de crédito pasa a `CR` + zona + 3. Medido antes de cambiarla: 9 de las 10 `CR` que ya existen son el mismo cliente que la `C` de su número, y la forma `C` sigue en uso; el consecutivo cuenta las dos (D8): la siguiente sería `CR1121`, no `CR1067` (que ya es `C1067`) | Francisco + Claude |
| 2026-11-22 | Con el módulo en pruebas, Francisco trae 7 documentos reales del histórico y pide que la digitalización los alcance «privilegiando la transformación digital a través de la IA». Ninguno era el PDF del SAT con texto (§4.2). Construido apagado `[ALC.4.1]`–`[ALC.4.5]`: 1–4 archivos leídos juntos, la IA sólo copia, el código decide (verificadores, catálogos, «tarjeta» no se adivina), cada lectura guardada con su costo y con lo que corrigió la persona. Corregido antes de enviar: los archivos se guardaban aunque no se leyera nada (IA apagada); ahora sólo con lectura, y la prueba lo vigila. Prueba con base real 68/0 y migración 7/7 en un Postgres armado como el del CI. **NO MEDIDO** cómo lee la IA los 7 reales: mandarlos al proveedor es D9 | Francisco + Claude |
| 2026-11-22 | **Edgar: «enciende la IA de clientes»** → D9 firmada. Medido antes de tocar nada: la `ANTHROPIC_API_KEY` ya estaba en el secreto `prod-env` (58 llaves). Se agregó `ALC_AI_ENABLED=true` con `kubectl patch` (59 llaves, ninguna perdida) y se reinició el `deploy/api`; los dos pods nuevos lo leen. Tope diario en su default de 60 y modelo `claude-opus-5-5`. La tabla `commercial.customer_onboarding_readings` arranca en 0 filas: la primera lectura real es la medición pendiente. Queda con Dirección el aviso de privacidad. |

---

## 13. Para encender D1-b (Edgar)

Todo lo que es código está hecho y **apagado**. Lo que falta no es código, y va en este orden:

1. **Aplicar la migración** `20261107181223_alc_escritura_directa_kepler.js` antes de soltar
   (`sh ops/prod/aplicar-migracion.sh …`): agrega columnas que el servicio ya usa. El log dice cuántos
   renglones `cliente` quedaron (deben ser 9, ninguno encendido) y a qué rol llegó la llave. Quien la
   recibe vuelve a entrar.
2. **La conexión al concentrador**: `KEPLER_PUSH_URL_SC` en el secreto `kepler-push`. Las de las
   sucursales (`KEPLER_PUSH_URL_00`…`_08`) deberían existir ya: la compra está encendida en las
   nueve (medido en `kepler_push_switch`; el secreto no se leyó). Sin las 10, la escritura no se
   intenta en ninguna.
3. **Los permisos en las 10 bases de Kepler** para el usuario de esas conexiones:
   `SELECT, INSERT` en `md.kdud` y `md.kdfedir`, e `INSERT` en `md.kdlogmov`.
4. **El ensayo** desde `md` (escribe y hace ROLLBACK: no deja nada):
   `KEPLER_ENSAYO=1 npx vitest run --config vitest.config.ts src/lib/customer-onboarding/kepler-cliente-sink.ensayo.spec.ts`
   en `libs/commercial`. Verde = las 10 contestaron, la clave siguiente salió y las tres tablas
   aceptaron la fila con sus tipos de verdad.
5. **Encender una sola sucursal** como canario: el renglón (`<sucursal>`, `cliente`) de
   `commercial.kepler_push_switch` en `encendida = true`, con su tope de 1 por día. La primera alta
   real se revisa en la pantalla de Kepler (ficha y «Dirección fiscal») en dos sucursales distintas
   y en el concentrador.
6. Después, quitar el tope o encender las demás.

⚠️ Lo que el código decidió y Edgar puede cambiar: `kdfedir` se escribe en las 10 bases (D6); la
bitácora de Kepler recibe un renglón `ALTA` con el usuario `SUITE` y el folio `ALC-…` por base.
