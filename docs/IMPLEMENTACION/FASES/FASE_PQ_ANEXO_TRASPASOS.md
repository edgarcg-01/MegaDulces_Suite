<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — está en `docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_TRASPASOS.INDICE.md`, que NO se versiona.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Si falta, generalo con `npm run docs:indices`.

<!-- INDICE-AUTO:FIN -->
# Fase PQ · Anexo T — Una sola puerta para los traspasos

> Anexo de [`FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md`](FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md). Agrega **PQ.115–PQ.121**,
> **PQ.134–PQ.143** (§7, §9) y **PQ.187–PQ.193** (§10, la recepción desde la Suite).
> Método: [`METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md). Las decisiones de este anexo se
> numeran **DT1–DT30** para no confundirlas con las D*n* del plan base.

```
OBJETIVO: que un traspaso se vea y se trabaje en UN lugar, por su folio, de que se pide a que se
          recibe, y que la palabra «traspaso» lleve ahí.
MÉTRICA:  HOY (2026-11-09, prod, 30 días):
          · pantallas que muestran traspasos: ~16, en 5 módulos; la única cuyo menú dice
            «Traspasos» (reporte mensual de Logística) tuvo 0 visitas;
          · clics desde la portada: aprobar 6 (4 por «Mi trabajo»), recibir 5, ver lo que viene
            en camino: 4 lugares distintos con lo mismo;
          · un folio de traspaso NO se puede seguir de punta a punta en ninguna pantalla;
          · requisiciones de traspaso de la Suite ligadas a su pedido de Kepler: 0 de 1,228.
          → META: una pantalla; ver la etapa de cualquier folio y actuar sobre él a ≤ 2 clics desde
          la portada; «traspaso» en Ctrl+K desde cualquier pantalla la encuentra.
CAPA TOPE: C3
ÁREA:      Almacén (sucursales y CEDIS) · Compras · Dirección
ESTADO:    🔨 C0 (PQ.115) — pedido por Edgar el 2026-11-09 («sí, hagámoslo»)
```

## 1. El pedido, literal

> «Siento que es complicado el acceder a traspasos. Analiza toda la interfaz a profundidad.»
> — y, sobre la propuesta: «sí, hagámoslo».

## 2. Lo medido (2026-11-09, `pg-prod` `system_identifier` 7688376744939610156, sólo lectura)

### 2.1 Dónde vive hoy cada acto

| Acto | Pantalla | Nombre en el menú | Clics desde la portada |
|---|---|---|---|
| Pedir (sucursal) | `/almacen/autoabasto` | «Abasto» | 2 (4 para enviar) |
| Proponer (Compras) | `/compras/pedido`, al abrir un producto | «Pedido» | 3–4 |
| Aprobar | `/compras/requisiciones` | «Seguimiento de compra» › «Requisiciones (consulta)» | 6 (4 desde «Mi trabajo») |
| Surtir | `/almacen/surtir`, `/almacen/pedidos` | «Surtir», «Pedidos» (Origen «Sucursal») | 3 |
| Embarcar | `/logistica/shipments` | «Embarques» | 3 |
| Recibir | `/almacen/anden` | «Andén» (la palabra «traspaso» aparece al 4º clic) | 5 |
| Diferencias | Movimientos, Incidencias, Reclamos, Cuadre de Finanzas | cuatro nombres | 2–5 |
| Consultar | `/logistica/traspasos` | «Traspasos» — **el único** | 2 |

- **Lo mismo, varias veces.** Lo que viene en camino está en 4 lugares: Autoabasto «Lo que te va
  a llegar», Pendientes de sucursal, el grupo «Traspasos» del Andén y Llegadas. Lo que espera
  aprobación también está en 4: «Lo pedido», dos pestañas de Requisiciones y la tarea de «Mi
  trabajo».
- **Ctrl+K** sólo funciona en `/projects`. Si se escribe «traspaso», encuentra únicamente el
  reporte de Logística. El Andén no tiene módulo en `AUTHZ_TREE`, así que no se encuentra buscando.
- **«Llegadas al andén»** (`ALMACEN_LLEGADAS_VER`) no está repartida a ningún puesto.
- `/almacen/anden` está declarada **dos veces** en `app.routes.ts` (líneas 1722 y 1751).
- `NIVELACION_GESTIONAR` («Gestionar traspasos») está en el árbol de permisos, pero no tiene ruta
  ni pantalla.

Uso en 30 días (visitas con métrica de pantalla; cuentan de menos, pero sirven para comparar):
Pedido 416 · Surtir 158 · Movimientos 68 · Requisiciones 68 · Pedidos de almacén 39 · Pendientes
de sucursal 20 · Autoabasto 20 · Incidencias 16 · Andén 10 · Embarques 9 · Llegadas 1 ·
Logística › Traspasos **0**.

### 2.2 La cadena en Kepler: completa y sana

Versión propia de cada documento (`c1 = sucursal`), 30 días por `c68`, 9 sucursales:

| Documento | De qué sale (`c36-c37`) | Docs |
|---|---|---:|
| `U-D-40` pedido de traspaso | — | 3,257 (de ellos con `c27 = SUCURSAL`, versión vigente: 1,719) |
| `U-D-41` embarque | `D-40` (nombra al pedido: `c38` serie, `c39` folio) | 2,783 |
| `U-A-50` recepción en la sucursal destino | `D-41` (nombra al embarque) | 1,292 |
| `U-D-6` salida de traspaso de sucursal | — (**suelta, sin pedido**) | 249 |

Embudo de los 1,719 pedidos de sucursal:

- **1,499** con embarque, el mismo día en la mediana.
- De esos embarques, 1,221 tienen un destino que se traduce a sucursal
  (`analytics.v_erp_branch_catalog`). **1,155 (95 %) ya se recibieron**: 1 día en la mediana y 3
  en el percentil 90. Sólo **10** llevan más de 3 días sin recibirse.
- **278** embarques tienen un destino que no se traduce a sucursal: NO MEDIDO a dónde van (PQ.121).
- **74** pedidos dicen `EMBARCADO` pero no se les encontró embarque `U-D-41` vivo: NO MEDIDO por qué (PQ.121).
- De las 249 `U-D-6` sueltas, la recepción que les corresponde **no se encontró** en el ODS
  (`N-A-6` no aparece): NO MEDIDO (PQ.121).

⛔ **La recepción se liga con el ORIGEN, no sólo con el folio.** En 90 días, 62 folios de
embarque se repiten entre sucursales de origen. `U-A-50` nombra al origen en `c10`, con su código
`TI…`. Buscar la recepción sólo por serie y folio da por recibido un embarque que sigue en camino,
porque otro origen recibió el suyo con el mismo folio. Hoy le pasa a «Lo que te va a llegar» de
Autoabasto (`VIENE_DOCS_SQL`, AB.45); en la ventana de 90 días son 3 pedidos. Es el mismo choque
que MX.2.7 resolvió para Movimientos.

⭐ **La lectura:** el traspaso real se pide, se surte, se embarca y se recibe en Kepler, y la
cadena se puede seguir por folio. La dificultad no está en el dato: está en que la Suite lo
reparte en 16 pantallas con otros nombres.

### 2.3 La Suite no llega a Kepler en traspasos

Requisiciones `source_type = 'branch'` de los últimos 30 días: **1,228**, y **ninguna** tiene
`kepler_folio` ni `oc_folio`.

| Estado | Requisiciones | Con error de Kepler |
|---|---:|---:|
| `cancelled` | 813 | 192 |
| `approved` | 359 (todas de la semana del 2-nov) | 355 |
| `ordered` | 55 | 49 |
| `pending_approval` | 2 | 0 |

Los errores dicen dos cosas: «La escritura a Kepler de la sucursal 00 / 01 / 08 (traspaso) está
apagada desde la Suite» y, en las de octubre, «KEPLER_PUSH_URL sin configurar».

O sea: **se aprueba en la Suite y el traspaso se vuelve a capturar a mano en Kepler**, y nada liga
el uno con el otro. Es doble trabajo, y es la decisión **DT3**.

**¿Se capturaron a mano? Medido el 2026-11-09, renglón por renglón.** Un renglón de la Suite cuenta
como «hecho» si aparece en un `U-D-40` de la misma pareja origen→destino, el mismo SKU y **la misma
cantidad**, entre 1 día antes y 7 después de la requisición. **Control (placebo):** la misma pareja y
el mismo SKU, pero en una ventana de 9 días **anterior** a la requisición, cuando todavía no existía.
Por SKU solo no hay señal: la Suite y Kepler piden los mismos productos de siempre, y el placebo
iguala al real (18 % contra 20 % en las aprobadas). Con la cantidad, sí la hay:

| Requisiciones | Renglones que casan con cantidad | Placebo | Requisición entera hecha |
|---|---:|---:|---:|
| `approved` del 2 y 3 de noviembre | 24 % | 4 % | — |
| `approved` del 4 al 9 de noviembre | ~1 % | ~5 % | — |
| `approved`, total | 9 % | 5 % | 16 de 371 (326 sin ningún renglón) |
| `cancelled` (auto-canceladas a los 7 días por «no salió a Kepler») | 16 % | 5 % | 63 de 831 |

Lectura:
- **Desde el 4 de noviembre, lo aprobado en la Suite no se ejecuta.** Kepler siguió armando traspasos
  todos los días en CEDIS, Padre Hidalgo, Canindo y Morelia Abastos (el ODS trae hasta hoy), pero sin la cantidad de la Suite.
- **Hasta el 3 de noviembre sí se recapturaba una parte**: en algunos días de octubre, entre 40 % y
  65 % de los renglones.
- **La auto-cancelación de 7 días afirma algo falso** en una parte de los casos: dice «no salió a
  Kepler» de requisiciones que sí se capturaron a mano. Esto lo resuelve PQ.120, ligando por la
  cantidad.

NO MEDIDO: la cantidad se compara en la unidad del renglón de Kepler (`c51`). En los cruces por SKU, el
cociente más frecuente es exactamente 1 (811 cruces), pero quedan múltiplos ×2, ×10 y ×12 que pueden ser cajas
contra piezas, así que «hecho» puede estar subcontado.

## 3. Decisiones

| | Decisión | Estado |
|---|---|---|
| **DT1** | Dónde entra el trabajo: **anexo de PQ**, no se reabre AB (pausada por cupo el 2026-11-06). PQ ya es el carril de «del pedido al ERP» y un traspaso es un pedido con origen sucursal | Decidida por Claude, firmada por Edgar el 2026-11-09 |
| **DT2** | La lista incluye **los traspasos capturados directo en Kepler**, no sólo los que nacen en la Suite. Se sigue el traspaso real | Edgar, 2026-11-09: sí |
| **DT3** | Mientras la escritura de traspasos a Kepler esté apagada (00, 01, 08), ¿se sigue pidiendo aprobar en la Suite algo que luego se captura a mano? **Recomendación:** que la fila lo diga («aprobada en la Suite · sin pedido en Kepler») y que se decida aparte, por sucursal, si se enciende la escritura. Encenderla escribe en Kepler: es de Edgar | ⚠️ Abierta, de Edgar |
| **DT4** | La pantalla nueva **reemplaza** a «Abasto» de Almacén (se llama «Traspasos») y absorbe los cuatro lugares de «lo que viene» y «Llegadas al andén». No se suma una pantalla: se quitan cuatro duplicados y una muerta | Decidida por Claude (regla «una sola interfaz por flujo») |

## 4. Las cinco preguntas, antes de dibujar (`diseno` §0b)

1. **¿Qué ve al entrar, y en qué orden?** Los traspasos de su alcance que **esperan algo de él**,
   los más atorados primero (más días en su etapa). Después, los que van en camino. Cada fila:
   origen → destino (por nombre), etapa, días en la etapa y el folio de cada documento.
2. **¿Qué NO ve?** Los renglones por producto quedan a un clic, en el panel de la fila. El reporte
   mensual de Logística queda como botón en la barra. Fuera los KPIs de marco: el conteo por etapa
   va en el filtro, no en tarjetas.
3. **¿Qué accesibilidad necesita?** Que cualquier folio (requisición, pedido, embarque o recepción)
   encuentre su fila. Sucursal por nombre, nunca «01». Etapa como filtro con su conteo. Ctrl+K
   «traspaso» desde toda la Suite. Teclado: flechas por fila y Enter abre el panel.
4. **¿Está ligada a otro proceso?** Sí, a todos: requisición de la Suite → `U-D-40` → `U-D-41` →
   `U-A-50` → incidencia o reclamo si hubo diferencia. Cada folio se ve en la fila y se abre.
   Surtir sigue en `/almacen/surtir` y recibir en el Andén: **la fila lleva al acto con el folio ya
   puesto**, no lo duplica.
5. **¿A quién le toca?** A la sucursal destino (lo que le llega y recibir), al origen o CEDIS (lo
   que tiene que surtir y embarcar), a Compras (aprobar) y a Dirección (todo). Es la misma lista
   recortada por alcance, y el botón del siguiente paso sólo aparece para quien le toca.

## 5. Items

| Item | Capa | Qué | Árbitro / prueba |
|---|---|---|---|
| **PQ.115** | C0 | Vista `derive-no-copy` de la cadena: una fila por pedido `U-D-40` (`c27 = SUCURSAL`, versión vigente) con su embarque `U-D-41` y su recepción `U-A-50`, más las `U-D-6` sueltas como su propio tipo. **Se extrae de `VIENE_DOCS_SQL` (AB.23/AB.45), no se escribe otra** (ADR-056); Autoabasto pasa a leer la vista | Conteos contra los documentos de Kepler del mismo periodo (§2.2). Control: la recepción contada = `U-A-50` con `c37 = 41`. Debajo de 500 ms por sucursal |
| **PQ.116** | C1–C2 | `GET /commercial/traspasos`: alcance por sucursal, búsqueda por cualquier folio, filtro por etapa con conteo, sin tope silencioso (`has_more`) | Prueba contra base real; un folio de otra sucursal da vacío |
| **PQ.117** | C3 | La pantalla «Traspasos» reemplaza a «Abasto» en Almacén (§4). La fila lleva al acto (surtir, recibir, aprobar) con el folio puesto | `check:pantalla` antes y después; las cinco preguntas re-contestadas con la pantalla terminada |
| **PQ.118** | C3 | Ctrl+K en toda la Suite (no sólo en `/projects`), y «traspaso» como sinónimo de la pantalla | Prueba: «traspaso» desde `/compras/pedido` abre la pantalla |
| **PQ.119** | C3 | Retirar los duplicados cuando PQ.117 esté verificado: Llegadas, «Lo que te va a llegar», el grupo de traspasos del Andén y las colas de Pendientes (que pasan a ligar a la pantalla). Quitar la ruta doble de `/almacen/anden` | Medir los roles que abrían cada una antes de quitarla |
| **PQ.120** | C0–C2 | Liga requisición de la Suite ↔ `U-D-40` (hoy 0 de 1,228). Depende de DT3 | — |
| **PQ.121** | C0 | Lo NO MEDIDO de §2.2: los 278 embarques sin destino traducible, los 74 «EMBARCADO» sin `U-D-41` vivo y la recepción de las `U-D-6` | Cada uno con su explicación o declarado en la pantalla |

## 6. Bitácora

| Fecha | Qué |
|---|---|
| 2026-11-09 | Análisis de la interfaz de traspasos (16 superficies, uso, cadena de Kepler, liga con la Suite). Anexo creado; PQ.115 a 🔨 |
| 2026-11-09 | **PQ.115 en código**: migración `20261109140626_pq115_v_traspasos_ciclo.js` (`analytics.v_traspasos_ciclo`) y prueba `test-newdb-pq115-traspasos-ciclo.js` (escenario sintético con ROLLBACK, control negativo sin origen en la llave). El SQL exacto de la migración, como vista temporal en prod: 3,767 filas = 3,767 pedidos de Kepler, 0 duplicados, 0 sin tenant, 140–240 ms. Dos lecciones: (1) con `LEFT JOIN` el planificador estimaba ~1 fila por pieza y tardaba 6.2 s (> 2 min sin `MATERIALIZED`; esa consulta se canceló en prod); apilar y agrupar por llave es lineal. (2) La recepción se liga por origen (`c10`). **NO MEDIDO:** la prueba no corrió en local (sin Docker); corre en `pruebas-db` del CI. **Falta:** aplicar la migración (lo hace el carril de despliegue) y, ya aplicada, que Autoabasto lea la vista (corrige AB.45) |
| 2026-11-22 | **Edgar: «el bloqueo funcional es que el informe no tiene a dónde llegar»**. Decisiones D1–D4 y **ADR-127** (deroga las decisiones 1 y 2 de ADR-100): el pedido de sucursal lo decide la sucursal y la Suite lo escribe como `U-D-40` en el Kepler del origen; el de proveedor sigue como requisición. Medición de la operación real (4,213 pedidos a mano en 90 días, red, cadencia, ventana horaria) y de las piezas: el sink de traspaso **ya existe y está en prod**, apagado en 9 de 9. Items **PQ.134–PQ.142** en §7.4. ⚠️ D1 (`CREADO`) queda abierta otra vez: 0 de 5,621 pedidos de sucursal de 365 días nacieron así, y donde el estado existe se pudre (§7.2) |
| 2026-11-22 | **PQ.135, PQ.136 y PQ.137 en código.** PQ.136/137: «Lo que te va a llegar» dejaba de pintar un pedido **cancelado** —de 170 documentos a 61 en las 9 sucursales, 109 eran cancelados; Morelia Madero 111 → 29— y `CREADO` entra en la lista de abiertos; la regla vive en `libs/contracts` y las tres consultas la comparten (ADR-056). PQ.135: el renglón del traspaso se escribe completo (`c51`, `c28`) y el estado inicial pasa a ser un parámetro validado (`[DT5]`). De paso, el ensayo contra el Kepler vivo estaba roto desde PQ.19 (mandaba las líneas sin factor de caja) y se saltaba en silencio por falta de plantilla. Nueve mutantes muertos |
| 2026-11-22 | **[PQ.143] dos actos, dos botones** (pedido de Edgar). «Pedir a <la sucursal, por nombre>» como acción diaria —que desde PQ.138 escribe en el ERP— y «Enviar a Compras» como secundaria, que va con el calendario de compras. Cada uno manda SOLO lo suyo, con su conteo en el boton y su motivo cuando esta apagado. Deroga el «un solo boton primario» de AB.29, que era limpieza visual y nunca se midio contra la operacion; Von Restorff sigue (una sola primaria). Lo que lo decide: en el pedido real de Morelia Madero los TRES proveedores estaban bajo su minimo de compra, asi que un boton unico obligaba a mandar compras que el proveedor rechazaria. Las cinco preguntas, en §9.2 |
| 2026-11-22 | **[PQ.139] el origen se puede cambiar, y lo valida el servidor**: `origen_code` opcional — ausente, manda el que propone el motor y el default no cuesta una consulta. La lista blanca (activo · no camión · con `kepler_code` · distinto del destino) vive en el servicio, no en la pantalla, y rechaza diciendo cuál falló. Elegir origen funde los renglones de sucursal en UN pedido y no toca los de proveedor. 18/18 con 7 mutantes muertos. **Falta el selector en la pantalla (C3)**, y la lista de almacenes que hoy devuelve el backend no trae `kepler_code` ni `active`: ofrecería orígenes que el servidor rechazaría |
| 2026-11-22 | **[PQ.138] el pedido de sucursal sale al ERP al enviarlo**, no al aprobarlo: `soltarPedidoDeSucursal` aprueba y empuja, en serie, fuera de transacción y sin lanzar; cada pedido vuelve con su folio de Kepler o con el motivo. La compra a proveedor NO se suelta (4 mutantes muertos). ⭐ Al medirlo apareció **por qué nunca llegó nada**: las 360 requisiciones de traspaso aprobadas fallaron TODAS en el interruptor, apagado desde el 28-oct por una razón ya resuelta (§8.8) — no por la plantilla ni por el código. Y el item se corrigió en dos puntos: **no hace falta migración** (las columnas `kepler_*` y la idempotencia ya existen en `purchase_requisitions`; duplicarlas violaría ADR-056) y **el borrador no se cierra** (contradice a `[DT8]`: el pedido se manda parcial varias veces al día) |
| 2026-11-22 | **D1 cerrada por Edgar: `AUTORIZADO`** — *«seguimos el modelo de Kepler»*. El documento nace donde caen los 4,182 capturados a mano y la revisión del origen se muda al **borrador de la Suite**. En el código: `estadosIniciales` pasa de dos opciones a **una puerta** (`CREADO` entre los rechazados, 5 mutantes muertos); `WAREHOUSE_ORDER_ABIERTOS` conserva `CREADO` pero **por tolerancia de lectura**, declarado en cero; caen la condición de PQ.136 (nombrar quién autoriza) y el «cierra D1» de PQ.140. Los dos hallazgos de §8.4 quedan **anotados, no abiertos** (§8.7) — y el del sugerido trae su razón: *«nunca se hizo la configuración del sugerido, y es donde nace la necesidad del módulo de Autoabasto»* |
| 2026-11-22 | **El PM recorrió el carril entero a mano**, con un faltante deliberado, y lo cerró con un `U-D-90`. **§8**. Confirma `c10`, `c24` y `limpiar`; **corrige** dos cifras propias (`c28` **no** sigue al encabezado: guarda el estado de nacimiento, 81,482 renglones lo prueban; `c51` está en la **presentación**, no en unidad base) y **cierra D1** con evidencia: 0 de 4,182 pedidos de sucursal nacen `CREADO`, el estado es del carril de telemarketing y el menú del pedido de sucursal no tiene paso de autorización. Destapa dos cosas nuevas: el faltante **en tránsito** no lo ve nadie (35 embarques de 90 días llevan más de 11 días sin recepción) y Kepler **ya tiene una columna «Cant. Sug»** vacía donde cabría el sugerido de Autoabasto |
| 2026-12-13 | **Anexo T.5 (§10), pedido del dev en turno: la recepción del traspaso desde la Suite.** Ficha GRANDE (escribe en Kepler, en dos servidores), C0 medido en sólo lectura y cómo guarda Kepler una recepción: dos escrituras en dos servidores, y la segunda —el descuento en el embarque del origen— falla sin reintento (125 embarques de 90 días recibidos con el origen sin descontar). Decisiones DT9–DT16, items PQ.187–PQ.192. Sin código hasta el «sí» de Edgar |
| 2026-12-13 | **Edgar valida DT9–DT16** en su tarjeta, tras discutirlas en persona con el dev en turno. Equipo: celular, tableta o PC; se recibe rastrillando caja por caja contra el código de barras, que es el modo de escaneo que el Andén ya tiene (ADR-044). Sigue PQ.187, que necesita una copia de Kepler |
| 2026-12-13 | **No hay copia de Kepler** (dev en turno): la Suite avanza hasta que Edgar sólo pone la clave y corre el primer canario. **§10.7**. El testigo de la alta pasa a ser la captura de red de una recepción real; el descuento en el origen, la bandeja y su interruptor (apagado en la 07) quedan en código y probados, con su GRANT y su ensayo con ROLLBACK para la 08. Se mide la regla R/F y la unidad del pendiente sobre las recepciones parciales reales, y se destapan dos cosas para PQ.190: el escaneo suma 1 por lectura contra un esperado en unidad base, y el vale del Andén nunca ha cerrado un traspaso |
| 2026-12-13 | **Escaneo con factor (PQ.193), ficha.** **§10.8**. Medido: el 80 % de los renglones de traspaso se embarca en empaque, y la ficha del origen trae esa presentación con el mismo factor y con código en el 99.2 %; los 148 que discrepan son sobre todo otra unidad base. Se reusa la pieza del checado (`kdii-codigo.ts`). DT17 y DT21 técnicas; DT18–DT20 y DT22 las decide el dev en turno (cuenta el embarque, caja sin factor se cuenta a mano, sólo traspasos, cada lectura se guarda con «deshacer»). Sin código hasta el «sí» de Edgar |
| 2026-12-13 | **R2 en código** (§10.8): la tabla de lecturas, la vista del embarque con su presentación, el `scan()` del vale de traspaso y «deshacer». Al construirlo se halló que ninguna pantalla llama al `scan()` del servidor: el Andén cuenta al fechar con `setLine`. Contar caja por caja es un modo nuevo de la pantalla (PQ.190); por eso R3 va con ella |
| 2026-12-13 | **Edgar valida DT17–DT22** en su tarjeta, sin condiciones. **R1 en código** (§10.8): `factorDeLaLectura`, pura, con 20 pruebas sobre fichas reales de la 08 y 8 mutantes rojos. Medido además: el mismo SKU viene en dos renglones de 29 embarques (misma unidad, otra presentación), y una caja con factor 1 en la ficha es «no capturado», así que no suma: va a mano (DT19) |
| 2026-12-15 | **PQ.193 R1 y R2 EN PROD** (PR #772, migración `20261213120456` en el lote 1450; `/api/health` sirve un commit que lo contiene). **Ficha de la pantalla PQ.190, §10.9:** al medir quién y cómo recibe la 07 se halló que el 95 % de las recepciones 08→07 se captura en tandas de dos o más embarques, así que se propone contar la carga completa y que el servidor reparta (DT23). Seis decisiones, DT23–DT28. Sin código hasta el «sí» de Edgar |
| 2026-12-15 | **El dev en turno acepta DT23–DT27** con la recomendación y la tarjeta queda lista para Edgar (DT23–DT28). Faltan dos datos de Madero: si los embarques bajan revueltos del camión y quiénes reciben |
| 2026-12-16 | **Edgar valida DT23–DT28** (2026-12-15, sin comentarios) y **R1, la carga, queda en código local** (§10.9): regla pura, endpoints `commercial/receiving/loads` y migración `20261215234400`. Al simular la regla contra cargas reales se halló que la medición del 15-dic metía 11 recepciones del CEDIS; las cifras de §10.9 quedan corregidas y ninguna decisión cambia |
| 2026-12-16 | **El dev en turno contesta los dos datos de Madero:** un camión trae varios embarques y la persona elige los que vienen (**DT29**); reciben encargado, auxiliar, almacenista donde hay y un cajero de apoyo (**DT30**). Las dos esperan a Edgar |
| 2026-12-16 | **Edgar valida DT29** en su tarjeta, con la recomendación: al abrir la carga, todos los embarques pendientes del origen vienen marcados, por folio y día, sin productos ni importes, y quien recibe desmarca el que no vino. Va con R2. **DT30 sigue esperando a Edgar.** R1 (PR #803) fusionado y su migración `20261215234400` aplicada en prod (lote 1473) |
| 2026-12-16 | **Edgar valida DT30** con la recomendación: el permiso de recibir va a nombre de cuatro personas de la 07 (encargada, auxiliar encargado y las dos cajeras; no hay almacenista) y se da **al arrancar el piloto** (PQ.191), cuando R2 ya esté en prod. Con esto no queda ninguna decisión del anexo T esperando a Edgar |
| 2026-12-16 | **R2, contar, en código local** (§10.9, «R2, lo construido»): elegir los embarques del camión (DT29) y contar caja por caja en el Andén. Una revisión independiente halló 17 cosas antes de enviarla, dos graves (con señal lenta, «Varias iguales» sumaba doble; un código leído en el campo de la cantidad entraba como miles de cajas); quedan corregidas con su prueba, y cuatro límites declarados |
| 2026-12-16 | **R3, diferencias y cierre, en código local** (§10.9, «R3, lo construido»), por pedido de Francisco en el mismo PR que R2. Migración `20261216125445` (quién destapó lo embarcado y cuándo), que va antes que el código. Cierra el límite 2 de R1 (el faltante que se escondía en el total). Sus propias pruebas hallaron un defecto antes de enviarla: al traer diferencias nuevas, la confirmación de cerrar se quedaba abierta para las anteriores |

---

## 7. Anexo T.2 — El pedido de Autoabasto sale como pedido de sucursal (2026-11-22)

```
OBJETIVO: que el pedido sugerido de /almacen/autoabasto deje de no tener a dónde llegar y salga
          escrito en Kepler como pedido de sucursal (U-D-40) en la base del almacén que surte,
          dejando el pedido a proveedor como el otro proceso (requisición → X-A-30).
MÉTRICA:  HOY (2026-11-22, pg-prod, sólo lectura):
          · requisiciones de traspaso con folio de Kepler: 0 de 2,314 (toda la historia);
          · requisiciones creadas por un almacenista o encargado: 0 de 3,211;
          · eventos `enviar` en commercial.autoabasto_huella: 0 — el camino NUNCA corrió;
          · eventos `ajustar` de un usuario real: 0 (los 6 que hay son de la cuenta de prueba);
          · interruptor 'traspaso' de kepler_push_switch: apagado en 9 de 9;
          · pedidos U-D-40 c27='SUCURSAL' capturados a mano: 4,213 en 90 días.
          → META (pareja 08→07): que ≥1 pedido por día hábil de Morelia Madero nazca en la Suite y
          exista en Kepler con su folio, y que el renglón enviado deje de proponerse al día
          siguiente. Antes/después del volumen capturado a mano en esa pareja.
CAPA TOPE: C3
ÁREA:      Almacén (sucursales) · Compras (ve, ya no decide el traspaso) · Sistemas (plantilla)
ESTADO:    🔨 C0 — decisiones D1–D4 de Edgar del 2026-11-22; ADR-127 escrito
```

### 7.1 Lo que decidió el PM (2026-11-22)

| | Decisión | Estado |
|---|---|---|
| **D1** | El documento nace en **`CREADO`** | ⚠️ **Abierta otra vez**: la medición posterior no la respalda, ver §7.2 |
| **D2** | La Suite sugiere el almacén principal y el usuario **puede cambiar el origen** | Firme — ADR-127 §3 |
| **D3** | Piloto en **Morelia Abastos (08) → Morelia Madero (07)** | Firme |
| **D4** | Se **deroga ADR-100**: la sucursal vuelve a decidir su pedido | Firme — ADR-127, ADR-100 marcada |

### 7.2 ⚠️ Lo que la medición le discute a D1

`CREADO` **no existe en este carril**: 0 de 5,621 pedidos `U-D-40` con `c27='SUCURSAL'` de 365 días
está en ese estado — ni vigentes, ni cancelados, ni en versiones viejas (0 de 4,213 filas de 90
días, contra 303 de 4,073 en `TELEMARK`). Y donde sí existe, se pudre: **290 documentos `CREADO` de
TELEMARK en 90 días, el 100 % con más de 3 días**; la curva por antigüedad va de 0 % a 1–2 días a
**10.9 % a 31–60 días**. Dos de los que escribió la propia Suite llevan 5 y 11 días sin moverse.

A favor de `CREADO`: **6 de los 8 `U-D-40` que la Suite escribió nacieron `CREADO` y hoy están
`AUTORIZADO`**, movidos por personas dentro de Kepler. El mecanismo existe; lo que no existe es un
dueño nombrado para el pedido de sucursal.

⛔ Y dentro de la Suite, hoy `CREADO` es invisible para el propio módulo: cuatro lecturas filtran
`estado IN ('AUTORIZADO','SURTIDO','CHECADO')` — `ya-pedido-sucursal.ts:91-92` (lo que se **resta**
del sugerido: sin esto, **la sucursal volvería a pedir lo mismo al día siguiente**),
`autoabasto-pedido.service.ts:98` («Lo que te va a llegar»), `kepler-origen.ts:231` (pool de
surtido) y `picking.service.ts:1650` (que lo rechaza con 409).

**Las dos salidas, y lo que cuesta cada una:**

| | Qué implica | Costo |
|---|---|---|
| **(a) Nace `AUTORIZADO`** | Igual que los 4,213 reales; el circuito cierra solo y no hay nada que esperar | Ya es lo que escribe `kepler-doctipo.ts:81`. **Pierde** el paso de revisión del origen |
| **(b) Nace `CREADO`** (D1) | El origen revisa antes de surtir | Exige: nombrar quién autoriza en Morelia Abastos, agregar `CREADO` a las cuatro lecturas (PQ.136), fijar el estado explícitamente en el sink, y una alarma con plazo — sin eso el bloqueo se **muda** de la requisición al `CREADO` |

**✅ RESUELTA el 2026-11-22 — (a): nace `AUTORIZADO`.** El recorrido del carril a mano (§8) mostró
que el paso de revisión **no existe en este carril de Kepler**: el almacenista da de alta y el
documento nace `AUTORIZADO` sin preguntar; el menú va de «Alta de pedido» a «Estatus Surtido».
Edgar: *«AUTORIZADO, seguimos el modelo de Kepler»*. La revisión del origen que (b) buscaba vive en
el **borrador de la Suite** — «Enviar» es el acto que lo convierte en documento. ⛔ Cae con ella la
condición de PQ.136 sobre nombrar a quien autoriza, y PQ.140 deja de tener que cerrar D1.

### 7.3 Decisiones nuevas de este anexo

| | Decisión | Estado |
|---|---|---|
| **DT5** | El **estado inicial** del documento viaja en la entrada del sink, no en la constante compartida. Nació para que (a) y (b) fueran un parámetro y no un `sed`; cerrada D1 en `AUTORIZADO`, **se queda como puerta**: el sink rechaza, antes de abrir la conexión, cualquier estado que el tipo no declare — hoy sólo `AUTORIZADO`, y `CREADO` entre los rechazados. *Un `c11` inventado no falla al escribir: deja el documento fuera de todos los filtros* | Decidida por Claude · alcance ajustado por D1 (2026-11-22) |
| **DT6** | El trabajo vive en **este anexo** (DT1, firmada por Edgar el 2026-11-09), aunque `FASE_PQ §7` diga que Autoabasto queda fuera: gana la firma más nueva. Se corrige esa línea de PQ al cerrar PQ.134 — **hecho el 2026-12-13** | Decidida por Claude |
| **DT7** | La **plantilla** del traspaso se valida **antes de cada escritura** (viva, sin `c43='C'`, con ≥1 renglón), no una vez al configurarla. *Cifra: las dos candidatas que el repo arrastra para la 08 —`1/0000847` y `0000028`— están canceladas y con 0 renglones* | Decidida por Claude |
| **DT8** | El pedido se envía **parcial y varias veces al día**, como se opera hoy. ⛔ No se vuelca el sugerido entero: para Morelia Madero serían **1,244 renglones / $1.41 M** contra una mediana real de **7 renglones / $18,423** | Decidida por Claude |

### 7.4 Items

| Item | Capa | Qué | Árbitro / prueba |
|---|---|---|---|
| **PQ.134** | C0 | ✅ **2026-12-13** (#749: el sink comprueba el molde y, si está muerto, copia el sano más reciente; DT7). Primer traspaso de la Suite en Kepler surtido, recibido y saldado. — **Plantilla viva de la 08.** Elegir a mano un `U-D-40` sano del servidor 08 (candidata medida: `1/0001574`), fijarlo en `KEPLER_PED_TEMPLATE_FOLIO_08` / `_SERIE_08`, y agregar al sink la comprobación de que el molde está vivo y con renglones antes de clonar | Prueba negativa: con el folio cancelado `1/0000847` la escritura se **rechaza con motivo**, no clona en vacío |
| **PQ.135** | C1 | **El sink de Autoabasto escribe el renglón completo**: `c51` (= `c56`) y `c28` siguiendo al encabezado, como ya lo hace el sink de telemarketing. Hoy el de requisición no los toca y el renglón los **hereda del molde** — con D1 eso dejaría el encabezado en `CREADO` y el renglón en `AUTORIZADO` | Ensayo con `ROLLBACK` contra el Kepler vivo de 08: `c51 = c56` y `c28` = estado del encabezado en el 100 % de los renglones. *Medido: en los pedidos reales de 08, `c51` lleno en 145 de 145 y `c51 = c56` en 145 de 145; `c28='CREADO'` en 1,405 de 1,405 renglones de encabezados `CREADO`* |
| **PQ.136** | C1 | **`CREADO` deja de ser invisible** (sólo si D1 queda en (b)): las cuatro lecturas lo aceptan y la pantalla lo muestra como «pedido, esperando autorización» — se resta del sugerido y aparece en «Lo que te va a llegar» | Prueba negativa: un pedido `CREADO` sembrado se resta del sugerido; sin el cambio, el renglón se vuelve a proponer |
| **PQ.137** | C0–C1 | **Un cancelado de Kepler no se pinta como vivo.** `VIENE_DOCS_SQL` usa `ESTATUS_VIGENTE_SQL` (`kepler-origen.ts`) en el tramo del pedido, no sólo en el del embarque. *Cifra: de 111 documentos que «Lo que te va a llegar» pintaría hoy para Morelia Madero, **82 están cancelados** (74 %)* | Conteo antes/después contra `kdm1` con `c43='C'` del mismo periodo |
| **PQ.138** | C1–C2 | **`enviar()` escribe en Kepler** cuando el grupo es de origen sucursal: migración que agrega `kepler_sucursal / kepler_serie / kepler_folio / kepler_error / kepler_pushed_at / kepler_pushed_by` a `commercial.autoabasto_pedidos`, cierre del borrador (`estado='enviado'`, el CHECK ya lo admite) y huella `enviar`. ⛔ La idempotencia lee **la fila propia**, no el ODS: el último empuje de `kdm1` medido llevaba **288 min** de atraso | Prueba contra base real con el payload de la pantalla (regla del repo); enviar dos veces el mismo renglón escribe **un** documento |
| **PQ.139** | C2–C3 | **Elegir el origen** (D2): `origen_clave` en `AutoabastoEnviarRequest` y en el diálogo de envío, default = almacén principal, validado en el servidor contra la lista blanca (activo, `kind <> 'truck'`, con `kepler_code`, distinto del destino). El interruptor y el servidor de escritura se resuelven por el **origen elegido** (ya resuelto en `commercial-replenishment.service.ts:5952`). La existencia del origen se muestra como dato, nunca como compuerta (ADR-127 §4) | Prueba negativa: origen `truck` o igual al destino → 400; origen con push apagado → mensaje claro, no silencio. *Respaldo: segundo origen real en las 8 sucursales, 27.7 %–58.6 % de los pedidos* |
| **PQ.140** | C0 | **Encender el piloto 08→07**: interruptor `traspaso` de la 08 (con su `tope_dia`; ⚠️ el contador del tope es **compartido con las requisiciones de compra** de esa sucursal, `kepler-requisition-sink.adapter.ts:341-345`) y medir una semana: documentos escritos, mediana `CREADO→AUTORIZADO`, renglones recapturados a mano | Antes/después contra los 129 pedidos/mes de la pareja. **Cierra D1** |
| **PQ.141** | C0 | **Quién opera el piloto.** Medido: en 07 y 08 hay **cero almacenistas con almacén asignado**; en 07 el único con permiso y alcance propio es 1 encargado de tienda. Asignar `warehouse_id` o declarar por escrito que el piloto lo opera el encargado | `identity.users` de 07 y 08 con su alcance, antes de encender |
| **PQ.142** | C1 | **Cancelar lo que la Suite escribió**: hoy no hay camino en la Suite para cancelar un `U-D-40` y el interruptor `cancela_requisicion` está apagado en 9 de 9. Declarar el camino (cancelar en Kepler) y que la pantalla lo refleje. *Contexto: la pareja piloto cancela 1 de cada 3 pedidos, y 90 de 124 se cancelan **ya surtidas**, por la misma gente del origen que las capturó: no es arrepentimiento de quien pide* | La pantalla muestra `CANCELADO` dentro del día siguiente a una cancelación hecha a mano |

### 7.5 Lo NO medido

- Quién es cada capturista de Kepler (`0LMM`, `30AP`, `40LAHC`…): el ODS no trae el catálogo de
  usuarios del ERP, así que **no está probado** que quien captura el pedido sea del destino. Lo que
  sí se midió: 4 capturistas trabajan en varias sucursales a la vez (uno en 00, 01, 03 y 06, con 304
  documentos en 90 días), consistente con que la sucursal que pide se conecte a la que surte.
- Si Kepler **prohíbe** `CREADO` para un pedido de sucursal o simplemente nadie lo usa: el ODS es
  espejo, no reglamento.
- El tamaño exacto del sugerido: los 1,244 renglones de Morelia Madero salen de
  `analytics.replenishment_plan`, no de la fórmula completa del motor.
- Si `c16` del `U-D-40` es costo o precio de venta: no se usó esa cifra para ninguna conclusión.

---

## 8. Anexo T.3 — El carril completo, recorrido a mano (2026-11-22)

El PM capturó de punta a punta un pedido real de **Morelia Abastos → Morelia Madero**, con dos
renglones y **un faltante deliberado de 1 PAQ**, y lo cerró. Es el documento más valioso de este
anexo: no es una hipótesis sobre cómo opera el carril, es el carril ocurriendo. Todo lo de abajo se
contrastó después contra el ODS en sólo lectura — el documento ya estaba replicado el mismo día.

### 8.1 Los seis documentos, y quién escribe cada uno

| # | Acto (menú de Kepler) | Documento | Se captura en | Cómo liga al anterior |
|---|---|---|---|---|
| 1 | Control de Pedidos › Pedido de Sucursal › **Alta de pedido** | `U-D-40-1` | servidor del **origen** | `c10 = TI###` del **destino** · nace **`AUTORIZADO`** |
| 2 | **Estatus Surtido** | el mismo | origen | llena `c100` (responsable surtido) y las cantidades `c52` |
| 3 | **Estatus Checado** | el mismo | origen | llena `c102` y `c53` |
| 4 | **Estatus Embarque** | el mismo → `EMBARCADO` | origen | llena `c103` y `c54` |
| 5 | **Asignación de Transporte** | el mismo | origen | ruta, chofer y guía (`c83`, `c84`, `c86`) |
| 6 | **Salida por Embarque** | `U-D-41-2` | origen | `c36='D' c37=40 c38=1 c39=`folio del pedido |
| 7 | Traspaso de Sucursal › **Recepción Traspaso Suc** | `U-A-50-1` | ⭐ servidor del **destino** | `c36='D' c37=41 c38=2 c39=`folio del embarque · `c10 = TI###` del **origen** |
| 8 | **Saldar Embarque › Alta saldar documento** | `U-D-90-1` | origen | `c37=41 c38=2 c39=`folio del embarque · sólo la **diferencia** |

⭐ **La recepción vive en la base de la sucursal que recibe, no en la que surte.** Por eso el carril
no se puede auditar desde un solo servidor: hay que cruzar dos, y el ODS es el único lugar donde
ambos están juntos.

### 8.2 Lo que CONFIRMA del diseño ya construido

- **`c10 = TI###` del destino**, y el código es **el mismo en los dos sentidos**: la sucursal que
  surte aparece como «proveedor» en la recepción con su propio `TI###` del mismo catálogo
  (`analytics.v_erp_branch_catalog.dest_code`). No hay dos padrones que conciliar.
- **`c24` (Anotaciones) es la marca correcta** (`DOCTIPOS.traspaso.marca`): el texto que el PM
  escribió en el pedido **viajó solo** al embarque, a la pantalla de transporte («Observaciones
  Pedido»), a la recepción y al documento de saldo. Un pedido escrito por la Suite será reconocible
  en los cinco documentos siguientes sin tocar nada más.
- **`limpiar: ['c100','c102','c103']` es correcto**: los tres responsables se llenan en los pasos
  2, 3 y 4. Un documento recién nacido los tiene vacíos.
- **El renglón del pedido de sucursal** usa `c51` pedida · `c52` surtida · `c53` checada · `c54`
  embarcada, y `c59`/`c60`/`c61` para las ubicaciones de surtido, checado y embarque.

### 8.3 Lo que CORRIGE de lo que ya estaba escrito

| | Lo que decía | Lo medido el 2026-11-22 | Qué cambia |
|---|---|---|---|
| **`c28`** | «sigue al encabezado» | **NO lo sigue**: guarda el estado de **nacimiento** y ahí se queda — 81,482 renglones de documentos ya `EMBARCADO` siguen diciendo `AUTORIZADO`, y sólo 498 dicen `EMBARCADO` (de 85,436 renglones en 90 días) | La regla de PQ.135 **se refuerza**: no es que heredarlo del molde sea inocuo mientras los estados coincidan — es que **nadie lo corrige después**. La cifra vieja salía de mirar sólo documentos que no habían avanzado |
| **`c51`** | «vale lo mismo que `c56`» | Cierto, y ahora se sabe **por qué importa**: `c51` está en la **presentación capturada**, no en unidad base. Entre los renglones con factor de caja > 1, 35,533 de 38,372 tienen `c51 = c56` y **uno solo** `c51 = c9` | El sink ya escribe `c51 = c56` por construcción ✅. Queda **declarado** para que nadie lo «arregle» poniendo la unidad base |
| **D1** (nace `CREADO`) | «no tiene precedente en este carril» | **0 de 4,182** pedidos de sucursal de 90 días, y ninguno en toda la historia del ODS. `CREADO` vive **sólo** en el carril de telemarketing (818 documentos desde marzo de 2026) | Ver §8.6 |

### 8.4 Lo que DESTAPA — y no estaba en el plan

**a) El faltante no se ve en el pedido.** En esta prueba el pedido y el embarque dicen 2 PAQ; la
**recepción** dice 1. `c51 − c54` del pedido —lo que Autoabasto lee hoy como «negado»— da **cero**.
Son dos faltantes distintos y sólo uno está medido:

| Faltante | Dónde se ve | ¿Autoabasto lo lee? |
|---|---|---|
| El origen no surtió todo | en el propio pedido, `c51 ≠ c54` | **Sí** (1,023 documentos en 90 días) |
| Salió y no llegó | sólo cruzando el embarque con la recepción | **No** |

**b) Los embarques que nunca se reciben.** De 2,948 embarques de traspaso en 90 días, **35 llevan
más de 11 días sin su `U-A-50`** — y el desfase normal tiene mediana 1 día y p90 4. Casi todos son
de agosto y septiembre, concentrados en dos parejas de sucursales. En cambio, la diferencia **de
cantidad** entre lo embarcado y lo recibido es marginal: 94 recepciones por debajo, casi todas por
centavos. ⛔ **El agujero no es la merma, es la recepción que no se captura.**

**c) El documento que cierra la diferencia casi no se usa.** El `U-D-90` «Saldar documento» existe y
funciona —lo acaba de ejercer el PM—, pero en toda la historia del ODS hay **dos**, y uno es el de
esta prueba.

**d) ⭐⭐ Kepler ya tiene una columna para el SUGERIDO — y nunca se configuró.** La pantalla de
pedido de sucursal muestra **«Cant. Sug»** justo antes de «Cant. Ped», y está **vacía** en el
documento del PM. No es un descuido de esta captura: está vacía en los 85,436 renglones de 90 días.

⭐ **Esto explica por qué existe Autoabasto.** Edgar, el 2026-11-22: *«nunca se hizo la
configuración del sugerido, y es donde nace la necesidad del módulo de Autoabasto»*. El ERP previó
que alguien le dijera a la sucursal cuánto pedir, esa parte nunca se llenó, y el hueco se cubrió
durante años a criterio del almacenista. **Autoabasto no está inventando un concepto: está
ocupando un lugar que el ERP dejó vacío.** Por eso el módulo no tenía a dónde llegar — lo que le
faltaba no era el cálculo, era el documento.

Si algún día Autoabasto escribiera su sugerido en esa columna y en `c51` lo que la sucursal
confirmó, **el lazo se cerraría dentro del propio ERP**: cuánto de lo propuesto se vuelve pedido
quedaría medible sin ninguna tabla nuestra, y en la pantalla que el almacenista ya usa. ⚠️ **Qué
columna es, no está arbitrado** (§8.5), y el PM lo dejó **anotado, no abierto** (§8.7).

### 8.5 Lo NO medido de este recorrido

- **Qué columna de `kdm2` es «Cant. Sug».** La hipótesis natural es `c50` (el renglón usa `c51`–`c54`
  para las otras cuatro cantidades, en el mismo orden de la pantalla), y `c50` está **en cero en los
  85,436 renglones** de 90 días — consistente con la hipótesis y también con que sea otra columna.
  Se arbitra como se arbitró el resto: capturando un valor a mano en ese campo, en el servidor vivo,
  y viendo cuál cambia. **Hasta entonces no se escribe.**
- **Si los 35 embarques sin recepción son captura faltante o mercancía que no llegó.** El ODS no
  distingue las dos cosas; hace falta preguntarle a las dos sucursales involucradas.
- **Si el pedido de sucursal puede salir de `CREADO` dentro de Kepler.** El menú de «Pedido de
  Sucursal» va de «Alta de pedido» a «Estatus Surtido» sin un paso de autorización — eso es lo que
  la pantalla **ofrece**, no lo que la base **prohíbe**.
- **`c62` no es la hora de captura.** En este documento `c62 = 07:10` («Hora Ticket» en la pantalla)
  y la captura real fue a las 21:01 (`c69`). No se usó `c62` para ninguna conclusión.

### 8.6 Lo que esto le pide al PM — D1 otra vez

La intención de D1 es buena y está clara: **que el origen revise el pedido antes de surtirlo.** Lo
que el recorrido muestra es que **ese paso no existe en este carril de Kepler**: el almacenista da
de alta el pedido y el documento nace `AUTORIZADO` sin preguntar; el siguiente acto del menú es
surtirlo. `CREADO` es un estado del carril de **telemarketing**, que sí tiene autorización.

**✅ DECIDIDO el 2026-11-22 por Edgar: «AUTORIZADO, seguimos el modelo de Kepler».** La Suite
escribe el documento donde caen los 4,182, y **la revisión del origen vive en la Suite**, no en el
estado del ERP: el borrador de Autoabasto ya es ese lugar — el pedido se arma, el origen lo mira y
«Enviar» es el acto que lo convierte en documento. No se inventa un estado que ninguna pantalla
medida sabe mover, y no se pierde la revisión que D1 quería.

**Qué cambió en el código al cerrarla** (mismo día, sin cambio de comportamiento del default):

| | Antes | Ahora |
|---|---|---|
| `DOCTIPOS.traspaso.estadosIniciales` | `['CREADO','AUTORIZADO']` — dos opciones | `['AUTORIZADO']` — una **puerta**: todo lo demás se rechaza antes de abrir la conexión, `CREADO` incluido |
| `WAREHOUSE_ORDER_ABIERTOS` | incluye `CREADO` *porque el pedido nacería así* | lo sigue incluyendo, pero **por tolerancia de lectura**: hoy no hay ninguno (0 de 5,621) y está declarado. Escribir es estricto; leer, tolerante |
| PQ.136 | exigía nombrar quién autoriza en el origen | esa condición **cae** |
| PQ.140 | «cierra D1» | el piloto ya no decide nada de esto |

⭐ El mecanismo de `[DT5]` **no se tira**: deja de ser una opción y pasa a ser la compuerta que
impide escribir un `c11` que el carril no usa. Escribirlo no falla —por eso hacía falta la
puerta—, deja el documento fuera de todos los filtros del ERP y de la Suite. Probado con **5
mutantes muertos**: al devolver `CREADO` a la lista, cinco pruebas se ponen rojas.

### 8.8 ⭐ El camino al ERP ya estaba completo: lo frenaba el interruptor

Al construir `[PQ.138]` se midió por qué ninguna requisición de traspaso llegó nunca a Kepler. La
respuesta no estaba en el código:

| | |
|---|---|
| Requisiciones de traspaso **aprobadas** que intentaron salir | 360 |
| De ellas, con documento en Kepler | **0** |
| Motivo, en las 360 | *«la escritura a Kepler de la sucursal NN (traspaso) está apagada desde la Suite»* |
| Reparto | 174 de la 00 · 93 de la 01 · **72 de la 08** · 21 de la 06 |
| Requisiciones de traspaso canceladas | 1,891 |
| Pedidos creados desde Autoabasto (`requested_by_branch`) | **0** — `enviar()` nunca corrió en prod |

El interruptor está apagado desde el 28-oct con la nota *«hasta desplegar PQ.19 (unidad base)»*, y
PQ.19 está desplegado. **No falló la plantilla, ni las unidades, ni el código: falló una palanca que
quedó abajo por una razón ya resuelta.**

⚠️ **Y por eso el camino no se ha visto pasar completo:** el interruptor frena **antes** que la
plantilla, así que encenderlo sin `[PQ.134]` cambiaría un error por otro. El orden es plantilla →
ensayo con `ROLLBACK` → interruptor.

**Lo que esto le ahorró a PQ.138:** la escritura, su idempotencia, sus frenos y su reintento **ya
existen** (`pushToKepler`, columnas `kepler_*` de `purchase_requisitions`, mig `20261013140000`).
Lo que faltaba era el **disparador**: hoy sólo se empuja al *aprobar*, y el pedido de la sucursal no
pasa por esa bandeja. El item pedía una migración y cerrar el borrador; **ninguna de las dos hacía
falta** y la segunda contradecía a `[DT8]` — ver su fila en el tracker.

### 8.7 Anotado, no abierto (decisión del PM, 2026-11-22)

Los dos hallazgos de §8.4 quedan **con nombre y con su medición**, sin item y sin ocupar cupo. No
son deuda olvidada: son trabajo que espera su turno, y acá está lo que haría falta para retomarlo.

| | Qué es | Qué costaría empezarlo | Por qué no ahora |
|---|---|---|---|
| **La recepción que no se captura** | 35 embarques de traspaso de 90 días llevan más de 11 días sin su `U-A-50`, con un desfase normal de 1 día y p90 de 4. El faltante **en tránsito** no lo ve ninguna pantalla: sólo se ve cruzando el embarque con la recepción, y el documento que lo cierra (`U-D-90`) tiene **dos** usos en toda la historia | Una medición por pareja de sucursales y preguntarle a las dos qué pasó con cada embarque: el ODS no distingue «no se capturó» de «no llegó» | Es un frente propio (toca almacén y contraloría, no Autoabasto) y PQ ya está en curso |
| **El sugerido dentro de Kepler** | La columna «Cant. Sug» del renglón, vacía en los 85,436 renglones de 90 días. **Nunca se configuró, y de ahí nace Autoabasto** (§8.4d) | Arbitrar qué columna de `kdm2` es, capturando un valor a mano en el servidor vivo y viendo cuál cambia. Hasta entonces **no se escribe** | El módulo primero tiene que llegar al documento (PQ.138); escribir el sugerido en el ERP es el paso siguiente, no el primero |

---

## 9. Anexo T.4 — Dos actos, dos botones (`[PQ.143]`, 2026-11-22)

**Lo que lo abre, de Edgar:** *«operacionalmente suceden en momentos muy distintos el pedido a la
sucursal principal y los pedidos a los proveedores; esos van más ligados al calendario de compras.
Dividir el botón operacionalmente es necesario»*.

### 9.1 Por qué un solo botón dejó de servir

Hasta hoy `/almacen/autoabasto` tenía **un** botón, «Enviar a Compras», y mandaba todo junto. Esa
decisión (`[AB.29]`) venía de unificar dos pantallas que mostraban la misma cuenta, y su razón era
de **limpieza visual**: una sola acción primaria, sin «Aceptar grupo» ni PDF por grupo. Nunca se
midió contra la **operación**.

Tres cosas la desmienten, y la tercera es la que decide:

1. **Ya no es verdad lo que dice.** Desde ADR-127 el pedido a otra sucursal no va a Compras: sale
   al ERP. En el pedido real de Morelia Madero del 2026-11-22, **555 de 596 renglones** (93 %) y
   **$597 K de $680 K** (88 %) son traspaso. El botón nombraba el destino del 7 %.
2. **Los dos actos tienen ritmos distintos.** Medido en 90 días: **2,291 pedidos a sucursal**
   (44.9 por día activo) contra **721 a proveedor** (14.7). Y la compra tiene su propio carril de
   planeación, `commercial.v_purchase_calendar_proposal`.
3. ⭐ **El que decide: hoy no se puede mandar uno sin el otro, y la compra casi nunca está lista.**
   En ese mismo pedido, los **tres** proveedores estaban por debajo de su mínimo de compra — uno
   con el 13 % de lo que el proveedor exige, otro con el 22 %, otro con el 14 %. El traspaso, en
   cambio, estaba listo. Con un botón único, pedirle a Morelia Abastos obliga a mandar tres
   compras que el proveedor va a rechazar, **o** a esperar el traspaso hasta que la compra junte.
   *(Esto se midió sobre una captura de la pantalla viva, no sobre un censo: 3 de 3 proveedores de
   ese pedido. Que la pantalla ya traiga construido el aviso «el proveedor pide un mínimo de $X»
   dice que el caso es conocido y frecuente, pero **cuántos pedidos están así no está medido**.)*

⛔ Lo que esto **deroga**: la parte de `[AB.29]` que exige *un solo botón primario en toda la
pantalla*. La regla de Von Restorff (`DESIGN.md` §10.5) sigue viva y por eso **sólo uno de los dos
es primario**; el otro es secundario. Lo que cae es la idea de que haya una sola acción, porque
**no hay un solo acto**.

### 9.2 Las cinco preguntas, por escrito (`diseno` §0b)

| # | Pregunta | Respuesta |
|---|---|---|
| **1** | **¿Qué ve al entrar, y en qué orden?** | Lo mismo que hoy —cuánto falta y a quién se le pide—, y ahora **dos acciones separadas**: primero *pedir a la sucursal que surte* (el acto diario, 93 % del pedido), después *enviar a Compras* (el acto del calendario). El orden es el de la frecuencia, no el del código |
| **2** | **¿Qué NO ve?** | Nada nuevo se agrega a la vista. Se **parte** una acción que ya estaba; el conteo de cada botón sustituye al único de hoy. Un botón sin renglones **no se esconde**: se apaga con su motivo, para que no parezca que el camino no existe |
| **3** | **¿Qué accesibilidad necesita?** | El destino se dice **por nombre de sucursal**, nunca por código (`| sucursal`). Cada botón lleva su conteo visible, no sólo en el tooltip. El resultado del envío trae el **folio del documento de Kepler** o el motivo, y el motivo no vive sólo en un `title` |
| **4** | **¿Está ligada a otro proceso?** | Sí, a dos distintos, y es justo el punto. El traspaso liga al **pedido `U-D-40`** del ERP (su folio vuelve en la respuesta y se muestra). La compra liga a la **requisición** y al **calendario de compras**. Hoy la pantalla no distinguía las ligas porque no distinguía los actos |
| **5** | **¿Este proceso la debe ver?** | Sí las dos: la sucursal decide ambas cosas desde su mesa. Lo que cambia es **quién recibe** cada una — la sucursal que surte, o Compras |

**La prueba de la frase:** *¿qué le pido hoy a cada quien para que a mi almacén no le falte?* — la
pregunta ya era plural («a cada quien»); lo que faltaba era que la **acción** también lo fuera.

**Jerarquía (`DESIGN.md` §Q.5), sin cambios:** primario = cuántos productos faltan y cuánto vale lo
que se pide · secundario = el pedido por origen con «A pedir» · terciario = mínimo, reorden, máximo.

### 9.3 Lo que se construye

| Pieza | Qué dice | Cuándo se apaga, y con qué motivo |
|---|---|---|
| **Botón primario** | «Pedir a **Morelia Abastos**» + conteo. Con más de un origen: «Pedir a 2 sucursales» | sin renglones de traspaso · con cambios sin guardar |
| **Botón secundario** (outlined) | «Enviar a Compras» + conteo | sin renglones de proveedor · con cambios sin guardar |
| **Diálogo del traspaso** | lo que sale y a qué sucursal, y que **queda hecho** allá al confirmar (no hay aprobación de por medio) | — |
| **Diálogo de Compras** | las requisiciones, una por proveedor, y que **le llegan a Compras** para aprobarlas | — |
| **Resultado** | por grupo: el folio del pedido en Kepler, o el motivo por el que no salió | — |

⚠️ **Lo que NO se toca:** la cuenta del renglón, el motor, «¿Hasta dónde pides?», los grupos y el
PDF. Esto parte una acción; no cambia ningún número.

---

## 10. Anexo T.5 — La recepción del traspaso, desde la Suite (2026-12-13)

**Lo que lo abre, del dev en turno (2026-12-13):** *«vamos a comenzar con el módulo que se conecta [con]
Autoabasto, que es Recepción Traspaso Sucursal, para llevarlo desde la Suite y se escriba en Kepler»*. Llega
al día siguiente de que la Suite escribiera su primer traspaso en Kepler (`[PQ.134]`): el pedido ya sale de
la Suite y la recepción se sigue capturando en Kepler. Toma la primera fila de §8.7 («la recepción que no se
captura»).

```
FICHA: Recepción de traspaso desde la Suite
1. Acto:       que la sucursal que recibe un traspaso registre en la Suite lo que llegó, con su
               recepción escrita en Kepler.
2. Quién:      quien recibe en el almacén de la sucursal destino (lo opera) · el almacén de origen (ve
               el pendiente y lo salda). Equipo: celular, tableta o PC, los tres; se recibe rastrillando
               caja por caja contra el código de barras (dev en turno con Edgar, 2026-12-13). ⚠️ SIN
               MEDIR: cuántas personas por sucursal; PQ.141 midió cero almacenistas con almacén
               asignado en 07 y 08.
3. Cuándo:     diario, con cada camión de traspaso; no es un evento con gente a la vez. Fecha del
               piloto: por fijar con Edgar, no antes de que PQ.187 tenga su copia de Kepler.
4. Tamaño:     GRANDE. A.5: dos papeles, sí · cantidades, sí · cambia un dato que otros leen, sí
               (Autoabasto y el Andén leen el pendiente del embarque) · escribe en Kepler, sí → grande ·
               evento con gente, no.
5. Datos:      lo embarcado, del ODS (`U-D-41` del origen, renglones de `kdm2`), en la unidad del
               renglón. Se escribe el `U-A-50` en el servidor del destino, y el pendiente por renglón
               más el estado del embarque en el servidor del origen (§10.2). Testigo: la recepción real
               `U-A-50 07/1/0000484` (9 de 10 recibidas) y su saldo `U-D-90 08/1/0000002`.
6. Heredado:   el vale de traspaso del Andén (`receiving_sessions`, `erp_transfer`, WMS-REC.17), que ya
               escanea caja por caja contra lo esperado (ADR-044) y no escribe en Kepler; `VIENE_DOCS_SQL` y `v_traspasos_ciclo` (PQ.115), que leen el `U-A-50`;
               el sink de traspaso de PQ.134 y el cliente de Kepler de CC.40. Nadie escribe hoy
               `U-A-50` ni `U-D-90`, ni escribe en dos servidores para un mismo acto (§10.3).
7. Decisiones: DT9–DT16 (§10.4), validadas por Edgar el 2026-12-13.
8. Rebanadas:  R0 testigo del alta (PQ.187) → R1 recibir completo (PQ.188) → R2 recibir con faltante
               y descontar en el origen sin perderlo (PQ.189) → la pantalla (PQ.190) → piloto 08→07 y
               una sucursal a la vez (PQ.191).
9. Pruebas:    en una copia de Kepler, nunca en la viva: la Suite reproduce el testigo columna por
               columna · repetir no duplica · interruptor apagado no escribe · origen caído → el
               descuento espera y sale solo · cuadre embarcado = recibido + pendiente, por renglón y en
               el kardex. Simulacro con quien recibe en Madero: fecha por fijar con Edgar.
```

### 10.1 Lo medido (2026-12-13, ODS de `pg-prod`, `system_identifier` 7688376744939610156, sólo lectura)

| | |
|---|---|
| `U-A-50` de 90 días | 3,441 en las 9 sucursales, de 4 a 11 por día según la sucursal. Todas serie 1, todas nacen `c43 = 'N'` y todas apuntan a un `U-D-41` (`c37 = 41`) |
| Renglones por recepción | mediana 4 · p90 23 · máximo 178 |
| Huella en el kardex (`kdij`), en el testigo | el embarque deja **S** de 10 en la 08; la recepción, **E** de 9 en la 07, con su origen `D-41`. El pedido `U-D-40` y el saldo `U-D-90` **no** dejan kardex |
| Forma del encabezado, contra su embarque | 18 columnas iguales y 37 distintas: `c10` pasa al `TI` del origen, la dirección a la del origen, `c37–c39` apuntan al embarque, `c42 = c16`, `c43 = 'N'`; responsables y transporte (`c80–c87`, `c100–c103`) vacíos |
| Embarques a sucursal de 90 días, ligados por la pareja de sucursales | 3,253 recibidos y saldados en el origen · **125 recibidos con el origen sin descontar** (casi todos de sep–oct) · 159 sin recepción · 7 cancelados · 3 en otros estados |

⭐ **Los 125 son el hueco que la Suite tiene que cerrar, no repetir** (§10.2): la recepción quedó en el
destino y el embarque del origen sigue diciendo que todo está pendiente. Antes de ligar por la pareja de
sucursales (sólo por serie y folio) la cifra salía 353: el cruce correcto la bajó.

### 10.2 Cómo guarda hoy Kepler una recepción

Leído del programa de la pantalla «Recepción Traspaso Suc» que guarda el cliente de Kepler (sólo lectura).
Aceptar hace **dos escrituras en dos servidores**:

1. En el **destino**, le pide al servidor el alta del documento (`k_opeIns`) y actualiza los folios. Lo que
   el servidor escribe dentro de esa llamada —encabezado, renglones, kardex, saldos— **no está medido**
   (PQ.187).
2. Si el alta salió bien, escribe los renglones en el destino y después **se conecta desde la PC al
   servidor del origen** para escribirle al embarque `U-D-41` el pendiente de cada renglón (lo embarcado
   menos lo recibido) y el estado del encabezado: `c43 = 'R'` si quedó pendiente, `'F'` si no.

Si la conexión al origen falla, la pantalla avisa «No se Saldó el Embarque» **con la recepción ya
guardada**, y no hay reintento. Es el origen probable de los 125 de §10.1 (inferido: el ODS no guarda el
aviso).

⛔ **Hay un hallazgo de seguridad abierto sobre esta pantalla.** El detalle va en la tarjeta privada de
Edgar, no aquí: el repo es público.

### 10.3 Lo que la Suite ya tiene

| Pieza | Qué hace hoy | Qué le falta |
|---|---|---|
| Vale de traspaso del Andén (`receiving-transfer.ts`, WMS-REC.17) | abre la recepción **desde el embarque** (`source_ref = 'UD41/…'`); su modo de escaneo (ADR-044) compara caja por caja contra lo esperado; al cerrarla escribe `stock_movements` y deja reclamar el faltante | no escribe en Kepler. Uso medido: 1 vale de traspaso |
| `VIENE_DOCS_SQL` y `v_traspasos_ciclo` (PQ.115) | leen el `U-A-50` por `c37 = 41` | nada: un `U-A-50` escrito por la Suite es un documento de Kepler y lo ven solas |
| Sink de traspaso (PQ.134) y cliente de Kepler (CC.40) | escriben un documento en **un** servidor, con interruptor por tipo y sucursal y tope diario | escribir en dos servidores para un acto, y una bandeja de salida con reintento: **no existen** |

### 10.4 Decisiones

> Propuestas por Claude el 2026-12-13. **Edgar validó las ocho el mismo día**, en su tarjeta, después de
> discutirlas en persona con el dev en turno.

| | Decisión | Estado |
|---|---|---|
| **DT9** | **Kepler hace su propia alta.** La Suite pide el `U-A-50` por el mismo camino que la pantalla (`k_opeIns`, por el protocolo del cliente que ya usa CC.40) y no copia filas de un molde: copiar obligaría a recalcular existencias con la regla de periodos de `kdil`/`kdik`, que no está medida (anexo R §3g). Si PQ.187 muestra que no se puede, se vuelve a decidir | Técnica; validada por Edgar el 2026-12-13. La confirma PQ.187 |
| **DT10** | **Se recibe en el vale de traspaso del Andén**, como ya dice DT4 (§4.4: «recibir en el Andén»), no en una pantalla nueva | ✅ Validada por Edgar el 2026-12-13 (ley 9) |
| **DT11** | **Conteo a ciegas**: quien recibe no ve lo embarcado; al terminar, la Suite le muestra las diferencias para recontar o confirmar. Con la cantidad a la vista la recepción deja de ser un control (ley 4). Cuesta poco: la mitad de las recepciones trae 4 renglones o menos. **Cómo** (dev en turno con Edgar, 2026-12-13): rastrillando caja por caja contra el código de barras, en celular, tableta o PC | ✅ Validada por Edgar el 2026-12-13 |
| **DT12** | **El faltante lo salda el origen en Kepler, como hoy**: el embarque queda en `R` con su pendiente y el origen lo cierra con su `U-D-90`. Que la Suite escriba también el `U-D-90` es otra escritura que toca inventario: va aparte, después | ✅ Validada por Edgar el 2026-12-13 |
| **DT13** | **No se recibe más de lo embarcado**: la Suite lo frena y el sobrante se reporta aparte | ✅ Validada por Edgar el 2026-12-13 |
| **DT14** | **Piloto: Morelia Madero (07) recibiendo de Morelia Abastos (08)**, la pareja de PQ.134, con interruptor por sucursal y tope diario. La pantalla de Kepler sigue viva en paralelo | ✅ Validada por Edgar el 2026-12-13; encender el interruptor sigue siendo suyo |
| **DT15** | **Las dos escrituras salen por una bandeja**: cerrar el vale las encola en la misma transacción; la del origen sale sólo cuando la del destino ya salió, con reintento hasta lograrlo y una lista de lo atorado (ley 6). Una recepción nunca se queda sin su descuento en silencio. Antes de crear la bandeja se busca si alguna existente sirve (ley 9) | ✅ Validada por Edgar el 2026-12-13 |
| **DT16** | **Los 125 embarques viejos no se tocan desde la Suite** (`CLAUDE.md`, «Nunca» 11: no se interviene por fuera del sistema): la lista por pareja de sucursales va a los almacenes, que deciden si los saldan en Kepler | ✅ Validada por Edgar el 2026-12-13 |

**Contestado el 2026-12-13 (dev en turno con Edgar):** se recibe en celular, tableta o PC —los tres— y
rastrillando caja por caja contra el código de barras. Falta saber cuántas personas reciben en cada sucursal.

### 10.5 Items

| Item | Capa | Qué | Árbitro / prueba |
|---|---|---|---|
| **PQ.187** | C0 | **Testigo del alta de la recepción**: qué manda la pantalla a `k_opeIns`, qué escribe el servidor dentro de esa llamada (`kdm1`, `kdm2`, `kdij`, `kdil`/`kdik`, `sqliov`) y qué escribe el cliente después (renglones en el destino; pendiente y estado en el origen). ~~Prerrequisito: una copia de Kepler~~ No hay copia (§10.7): el testigo es la **captura de red de una recepción real** hecha en la pantalla de Kepler | Lo que manda `k_opeIns`, campo por campo, desde la captura; el armador de la Suite reproduce ese mensaje byte por byte con el mismo embarque; y el canario (§10.7) sale igual, columna por columna, que una recepción de la pantalla (las 37 que cambian contra su embarque) |
| **PQ.188** | C1–C2 | **Recibir completo**: cerrar un vale de traspaso escribe el `U-A-50` en el destino, detrás de un interruptor por sucursal con tope, con llave de idempotencia (embarque + vale) | Contra base real, con el rol de la app: repetir no duplica; interruptor apagado no escribe; `VIENE_DOCS_SQL` y `v_traspasos_ciclo` lo ven sin cambiarlas |
| **PQ.189** | C1–C2 | **Recibir con faltante y descontar en el origen** (DT12, DT15): pendiente por renglón y estado del embarque en el origen, por la bandeja, con reintento y lista de atorados | Cuadre de tres: embarcado = recibido + pendiente, por renglón · kardex E del destino = S del origen − pendiente · el pendiente aparece en «Saldar documento» de Kepler. Conexión al origen cortada en la prueba de la pasada → la recepción queda y el descuento sale al volver. **🔨 en código (§10.7)** |
| **PQ.190** | C3 | **La pantalla**: el vale de traspaso del Andén en su modo de escaneo (ADR-044): rastrillar caja por caja contra el código de barras sin ver lo embarcado (DT11), diferencias al terminar y el freno de DT13; primero lo que espera recibirse. En celular, tableta y PC. Cinco preguntas por escrito | `check:pantalla`; prueba visual en los tres perfiles, con el lector de quien recibe |
| **PQ.191** | C4 | **Piloto 08→07 y una sucursal a la vez** (DT14): ~~ensayo en la copia~~ el ensayo del descuento con ROLLBACK en la 08 y el canario de la alta con tope 1 (§10.7), simulacro con quien recibe en Madero, encender el interruptor de la 07 y medir una semana contra la pantalla de Kepler | Recepciones de la 07 hechas desde la Suite sobre el total; embarques recibidos sin descontar en el origen = 0 |
| **PQ.192** | C0 | **Los 125 embarques recibidos sin descontar** (DT16): la lista por pareja de sucursales, a los almacenes | Cada uno saldado en Kepler o explicado; la Suite no escribe nada |
| **PQ.193** | C0–C2 | **Escaneo con factor** (§10.8, DT17–DT22): cada lectura suma lo que trae lo escaneado en la unidad del renglón, con la ficha del origen y el embarque como testigo, y cada lectura guardada con «deshacer» | Pruebas con los testigos de §10.8, contra Postgres real con el rol de la app; el vale de compras sin cambio |

### 10.6 Lo NO medido

- Qué escribe el servidor de Kepler dentro de `k_opeIns`: si mueve el kardex y los saldos él solo o si
  los mueve otra pieza (PQ.187).
- Si los 125 de §10.1 son fallas del paso al origen o capturas hechas de otra forma: el ODS no guarda el
  aviso de la pantalla.
- ~~Qué columna de `kdm2` del embarque guarda el pendiente por renglón~~ **Medido el 2026-12-13 (§10.7):**
  `c24`, en unidad base, y en Kepler es `double precision`.
- ~~Si existe una copia de Kepler para probar~~ **No existe** (dev en turno, 2026-12-13): ver §10.7.
- Cuántas personas reciben en cada sucursal.
- ~~Si el código de barras de cada caja se traduce bien a la unidad del renglón~~ **Medido el 2026-12-13:** no
  se traduce. El escaneo del Andén suma 1 por lectura (o lo que mande la pantalla) y el renglón espera unidad
  base (`c9`): una caja de 24 contaría 1 contra 24. PQ.190 tiene que sumar el factor de la presentación del
  código leído (`KDII_CASILLAS_POR_PRESENTACION`, VAC.COD.1). Sigue sin medir cuántos códigos de caja del
  catálogo caen en una presentación conocida.
- El Kepler REAL de la 08 con el descuento: tipos, permisos y `rowCount` sólo los dice el ensayo de §10.7.

### 10.7 Sin copia: hasta dónde llega la Suite y qué hace Edgar (2026-12-13)

No hay copia de Kepler. Lo que se puede probar sin escribir en Kepler se construye y se prueba en el CI; lo que
no, se deja listo para que Edgar sólo ponga la clave y corra el primer canario, como en PQ.134.

**Lo medido (ODS de `pg-prod`, sólo lectura, antes del código):**

- **El pendiente baja en unidad base.** En los 10 embarques TI que Kepler dejó en `R` (recibidos a medias),
  203 de 203 renglones cumplen `c9 − c24` = lo que recibieron sus `U-A-50` en `c9`, incluidos los 121 con
  factor ≠ 1 y los 4 recibidos a medias.
- **La regla del estado.** Los 10 `R` tienen `c42 = 1` y conservan algún renglón con pendiente; los 4,465 `F`
  tienen `c42 = 0`. En los `N`, `c42` trae otro valor (un importe): el descuento lo pisa con 1 o 0, como la
  pantalla. La Suite marca `R` si algún renglón del embarque conserva pendiente después del descuento; la
  pantalla usa además «hay más renglones que en la recepción» (`npar_ori > N`), que en los 10 `R` da lo mismo.
- **Recibir de más existe en Kepler:** 5 renglones de embarques `F` quedaron con pendiente negativo. DT13 lo
  frena en la Suite.
- **Los tipos** (de la réplica): `kdm2.c24` y `c9` son `double precision`; `kdm1.c42`, `c4`, `c5` y `kdm2.c7`,
  numeric; `c6` y `c43`, texto.
- **El vale del Andén nunca ha cerrado un traspaso:** 1 abierto desde el 2-dic y 0 cerrados; de compra, 10
  cerrados en total, el último el 7-oct.

**Lo que ya está en código y probado (sin escribir en Kepler, nadie lo llama todavía):**

| Pieza | Dónde | Prueba |
|---|---|---|
| El descuento en el origen, en dos tiempos. **Antes de la alta, la foto** (sólo lectura): el pendiente vivo de cada renglón, con DT13 comprobado ahí, antes de escribir nada en el destino. **Después, el descuento contra la foto**: bloquea renglones y luego encabezado (el orden de la pantalla de Kepler, con tope de espera de 5 s), exige `N`/`R` y que su `c10` sea el TI del destino (`md.pv_suc_ip`, como PQ.134), escribe cada `c24` y el estado; no hace COMMIT. **Repetirlo no descuenta dos veces**: si el pendiente ya es foto − recibido, contesta «ya aplicado» sin escribir | `libs/commercial/.../kepler-descuento-embarque.ts` | 43 pruebas, 5 mutantes muertos (entre ellos, descontar contra lo vivo en vez de la foto) |
| La bandeja: un renglón por vale cerrado con lo recibido por renglón del embarque en unidad base, el sobrante aparte (DT13), la foto, la llave del embarque única y el orden en CHECK (sin foto no hay recepción, sin recepción no hay descuento); el interruptor `recepcion_traspaso` apagado en la 07 con tope 1 | migración `pq189_recepcion_traspaso_bandeja_e_interruptor` | `up()` real dos veces, `down()`, 12 negativas cada una por su restricción, RLS y sin DELETE para la app |
| Las reglas de la pasada: repartir lo recibido por clave entre los renglones (el vale no guarda el `c7`), no encolar si nada va a Kepler, qué toma, qué paso sigue (foto, alta, descuento; una fila en duda **busca su `U-A-50` antes de repetir la alta**) y qué estado deja cada paso, con intentos propios para cada escritura | `libs/commercial/.../recepcion-traspaso-kepler.pasada.ts` | 29 pruebas, 4 mutantes muertos |
| El GRANT del descuento en la 08 y el ensayo con ROLLBACK: foto, descuento y el descuento **repetido**, que tiene que dar «ya aplicado» sin UPDATE | `ops/prod/kepler-grants/pq189_descuento_embarque.sql`, `ops/prod/ensayo-descuento-embarque-kepler/` | contra un Postgres con los tipos de Kepler, con ese GRANT y ese paquete: 15 de 15 |

**Lo que falta de la Suite, en orden:**

1. **Escaneo con factor** (PQ.193, §10.8): cada lectura suma lo que trae lo escaneado, en la unidad del renglón.
2. **Encolar al cerrar el vale** (C2): en la misma transacción del cierre, si el interruptor de la sucursal que
   recibe está encendido y algo de lo recibido va a Kepler (`seEncola`). Lo que Kepler ya recibió desde la pantalla lo
   frena la foto (DT13), antes de escribir en el destino.
3. **La pasada del worker** (C2): reclamar, tomar la foto, escribir y guardar con las reglas ya probadas; buscar la
   `U-A-50` de la Suite en el destino antes de repetir una alta en duda; y la conexión al origen cortada como prueba.
4. **La alta `U-A-50`** (PQ.188), **con la captura**: el comando `sp` en el cliente de CC.40, el armador del
   formulario de `k_opeIns` desde el embarque, comparado byte por byte contra lo capturado.
5. **La pantalla** (PQ.190, C3): el vale a ciegas en los tres perfiles.

**Lo de Francisco:** capturar una recepción real hecha en la pantalla de Kepler desde su equipo (la próxima
08→07). La captura lleva la contraseña de Kepler en claro: se decodifica fuera del repo, se tacha y se borra.

**Lo de Edgar, y nada más:**

1. La clave: el usuario de Kepler con que la Suite recibe en la 07 (va al secreto, nunca al repo).
2. `pq189_descuento_embarque.sql` en la 08 y el ensayo del descuento con ROLLBACK (`ops/prod/ensayo-descuento-embarque-kepler/README.md`).
3. Encender `recepcion_traspaso` en la 07 con tope 1 y correr el primer canario: un embarque 08→07 recibido desde
   la Suite, comparado contra una recepción de la pantalla.

### 10.8 Escaneo con factor: cada lectura suma lo que trae (`[PQ.193]`, ficha, 2026-12-13)

**Acto:** rastrillar un traspaso caja por caja en el vale del Andén (DT10, DT11) y que cada lectura sume lo que
trae lo escaneado, **en la unidad de lo esperado** (`kdm2.c9`, unidad `c11`). **Quién:** quien recibe en la
sucursal destino, en celular, tableta o PC; el supervisor ve las diferencias al terminar. **Cuándo:** al llegar el
camión; el piloto es 08→07 (DT14). **Tamaño** (método §A.5): mediano por sí mismo (maneja cantidades con unidad y
cambia la regla del escaneo que lee el vale) y parte de T.5, que es grande. Las decisiones se firman antes de la
rebanada que las usa. **Edgar validó DT17–DT22 el 2026-12-13** en su tarjeta; R1 está en código.

**Lo medido** (2026-12-13, ODS de `pg-prod`, `system_identifier` 7688376744939610156, sólo lectura; embarques TI de
90 días, sin cancelados):

- **El 80 % se embarca en empaque.** 24,132 de 30,060 renglones (3,476 SKUs) tienen `c58` > 1, casi todos `CJA`
  sobre `PAQ` (factor medio 22) o sobre `PZA` (61). La identidad `c9 = c56 × c58` se cumple en el 100 %. El
  `scan()` del servidor suma 1 por lectura (4 de cada 5 renglones saldrían mal), pero **ninguna pantalla lo llama**
  (corregido el 2026-12-13 al construir R2): el Andén cuenta al fechar («fechar es contar»), con la cantidad que la
  persona escribe por renglón (`setLine`). Contar caja por caja es un modo nuevo de la pantalla (PQ.190).
- **La ficha del origen (`kdii`) trae esa presentación con el mismo factor** en 23,933 de esos 24,132 (99.2 %), y
  con código en 23,926. El factor de cada presentación es igual en todas las sucursales: 0 SKUs distintos en la
  presentación dos (1,447) y en la tres (2,048).
- **Los 148 donde embarque y ficha dan otro factor para la misma unidad son, sobre todo, otra base.** El caso
  mayor es `CJA` 96 en el embarque contra 12 en la ficha (41 renglones, 13 SKUs): el renglón va en `PZA` y la ficha
  cuenta la base en `PAQ` (96 = 12 × 8). Cuadra con los 206 renglones (0.7 %) cuya unidad `c11` no es la base de
  la ficha (`c11` de `kdii`). El factor del embarque está en la unidad de lo esperado; el de la ficha, no siempre.
- **Sin factor:** 36 SKUs tienen código en la presentación dos sin factor > 1; 49 renglones van en una unidad que
  la ficha no tiene; 222 SKUs sólo tienen código en la base (ahí escanear la pieza ya suma bien).
- **Códigos en dos productos:** 10 de 91,198 en el mismo servidor.
- **`catalog.product_barcodes` no sirve para cajas:** de 548 códigos `CJA` de esos SKUs, 26 traen factor.
- **El mismo SKU en dos renglones del embarque:** 41 de 30,019 pares (29 embarques), siempre con la misma `c11` y
  otra presentación (la caja en uno y la pieza en otro). Por eso la regla busca la presentación en todos los
  renglones del SKU.
- **Factor 1 en una presentación que no es la base = «no capturado»** (`ERP_KEPLER.md` §5, regla de oro 5): en la
  08 hay cajas `CJA` con factor 1 sobre `PAQ`. Sumar 1 por una caja así cuadraría mal en silencio, así que la
  ficha sólo cuenta con factor > 1, salvo la presentación que se llama igual que la base. Una ficha usa el mismo
  nombre en la base y en la dos con factor > 1 (1 SKU, ningún traspaso en 90 días): va a mano.

**Lo heredado (ley 9):** `libs/commercial/src/lib/shared/kdii-codigo.ts` (`[GP.4]`, código → producto, unidad y
factor; desempata con lo que va en el documento) y `kdii-lectura.ts` (`kdiiPorCodigo`), que ya usa el checado de
pedidos; el registro de cada lectura del checado (`commercial.check_scans`: código, unidad, factor, unidades y
base) es el molde de las lecturas del vale.

**La regla, siempre en la unidad del renglón:** la presentación con que se embarcó el renglón (`c55`) vale su
`c58`; la unidad del renglón (`c11`) vale 1; otra presentación vale el factor de la ficha sólo si la base de la
ficha es la del renglón; cualquier otro caso no suma y se cuenta a mano.

| # | Decisión | Estado |
|---|---|---|
| **DT17** | **El factor sale de la ficha de Kepler del origen** por la ODS (`kepler_ods.kdii`, ley 1) con la pieza del checado (`kdii-codigo.ts`), no de `catalog.product_barcodes` | Técnica; **validada por Edgar**, 2026-12-13 |
| **DT18** | **Si embarque y ficha discrepan para la caja con que se embarcó, cuenta el embarque** (`c58`), como en la pantalla de Kepler: el descuento en el origen cuadra con lo embarcado. El renglón queda marcado para que el supervisor lo vea | Dev en turno; **validada por Edgar**, 2026-12-13 |
| **DT19** | **Una caja sin factor** (o una unidad que no se puede convertir) **no suma**: la pantalla pide la cantidad de ese producto en la unidad del renglón y lo marca para corregir la ficha | Dev en turno; **validada por Edgar**, 2026-12-13 |
| **DT20** | **Sólo el vale de traspaso** (`erp_transfer`). El de compras sigue como hoy: lo rediseña PQ.112.4 («el vale primero», anexo R §8) y adopta la misma pieza | Dev en turno; **validada por Edgar**, 2026-12-13 |
| **DT21** | **Un código en dos productos:** gana el que viene en el embarque; si aun así son dos, no suma y pide escanear otra etiqueta (la regla del checado) | Técnica; **validada por Edgar**, 2026-12-13 |
| **DT22** | **Cada lectura se guarda** (código, unidad, factor, de dónde salió, cantidad y equivalente en la unidad del renglón), con «deshacer la última», como el checado. El total del renglón es la suma de sus lecturas vivas (ley 12) | Dev en turno; **validada por Edgar**, 2026-12-13 |

**Rebanadas, cada una por las capas:**

1. **R1, la regla** (C1) — **en código, 2026-12-13**: `factorDeLaLectura` pura en
   `commercial-receiving/escaneo-con-factor.ts`, sobre `peldanoDelCodigo` de `kdii-codigo.ts`. 20 pruebas con fichas
   reales de la 08: la caja de 40 sobre `PAQ`, la de 216 sobre `PZA` con su `PAQ` de 9, el renglón en `PAQ` con la
   ficha en `PZA` (otra base), la caja con factor 1, el código `45300` de dos productos, y `20025`/`020025` (paquete y
   pieza salvo ceros). 8 mutantes, todos rojos.
2. **R2, escribir** (C0 y C2) — **en código, 2026-12-13**: mig `20261213120456` (la vista del embarque gana
   `presentacion` y `factor_presentacion` al final; `commercial.receiving_scans` con tenant, auditoría, RLS forzada,
   sin DELETE para la app, llave única por reintento y los CHECK de q × f y «a mano con factor 1»). `scan()` del vale
   de traspaso guarda la lectura y deja el renglón en la suma de sus vivas (`receiving-transfer-scan.ts`); lo que no
   suma contesta `codigo_desconocido` (404), `codigo_ambiguo` o `contar_a_mano` (409) sin escribir, y la cantidad a
   mano llega como `line_qty`. `POST …/scans/:scanId/undo` deshace por id, como el checado. Un `setLine` sobre un
   renglón que ya se cuenta por lecturas se frena (ley 13). Probado: migración real en una base desechable (25/25,
   11 negativas, `down()` y `up()`); el servicio contra Postgres real como `app_runtime` (11/11, con la negativa de
   DT20: el vale de compras suma como hoy y no guarda lecturas); 6 mutantes rojos.
3. **R3, lo que ve quien recibe** (C3, con PQ.190): «+1 CJA = 22 PAQ» en cada lectura, sin mostrar lo esperado
   (DT11), y la captura a mano cuando DT19 aplica.

**Cierre:** una recepción 08→07 rastrillada en el equipo de quien recibe, donde lo sumado por renglón cuadra con
lo que dice el embarque en `c9`.

### 10.9 La pantalla: contar la carga a ciegas (`[PQ.190]`, ficha, 2026-12-15)

**Acto:** contar lo que bajó del camión sin ver lo embarcado, resolver las diferencias y cerrar (DT10, DT11, DT13).
**Quién:** quien recibe en la sucursal destino, en celular, tableta o PC. **Cuándo:** al llegar la carga; el piloto es
08→07 (DT14). **Tamaño** (método §A.5): **grande**, como T.5: pantalla nueva, regla nueva (repartir lo contado entre
embarques) y una excepción a una decisión firmada (CE, D3). **Edgar validó DT23–DT28 el 2026-12-15**, sin comentarios.

**Lo medido** (2026-12-15, `pg-prod`, `system_identifier` 7688376744939610156, sólo lectura; recepciones 08→07 de 60
días cuyo `U-D-41` se comprobó en la 08 con destino la 07: 241, en 49 tandas). Una **tanda** son las recepciones
capturadas en Kepler con 30 minutos o menos entre una y otra. ⚠️ **Corregido el mismo día:** la primera cuenta (252 en
50) casaba el embarque sólo por serie y folio y metía 11 recepciones que venían del CEDIS. Se exige además que el origen
de la recepción sea la 08 y que no sea anterior al embarque. La tarjeta de Edgar lleva las cifras viejas; ninguna
decisión cambia con las nuevas.

- ⭐ **Casi nunca se recibe un embarque solo.** 227 de 241 (94 %) se capturan en tandas de dos o más; 141 (59 %), en
  tandas de siete o más, con máximo de 23. Una tanda trae 38 renglones y unas 290 lecturas de empaque en la mediana,
  106 y 753 en el p90.
- ⭐ **El sistema puede saber de qué embarque es cada caja:** sólo 12 de 2,501 productos (0.5 %) vienen en dos
  embarques de la misma tanda, en 9 de las 49.
- **Sin «varias iguales» no se usa:** el 64.3 % de las lecturas está en el 8.7 % de los renglones, los de más de 20
  cajas iguales (traspasos de 90 días, todas las sucursales).
- **La recepción se captura 6.4 h después del embarque** en la mediana (p90, 26.2 h).
- **Nadie puede recibir hoy en la 07 desde la Suite.** `COMMERCIAL_INVENTORY_RECIBIR` está en `almacenista` y
  `supervisor`, y la 07 no tiene a nadie con esos roles. En Kepler, dos personas capturan el 92 % de sus recepciones.
- **El origen no manda fechas:** 1 de 1,337 renglones 08→07 de 30 días tiene lote con fecha en la 08. Y la lista «Por
  fechar» está detenida: 16 renglones, el más viejo del 26-ago; la última fecha capturada en la Suite es de octubre.

**Confirmado por el dev en turno** (2026-12-16): un camión trae varios embarques y se revisan en conjunto.
**No medido:** cuánto se usa el Andén en celular (en 60 días sólo hay visitas desde computadora).

**Lo que choca con el Andén de hoy,** y por eso es un modo aparte y no un retoque:

1. El Andén abre **un** vale. Con siete embarques revueltos, la persona tendría que adivinar de cuál es cada caja.
2. Fechar termina en `setLine`, que desde PQ.193 contesta 409 en un renglón contado por lecturas. Y al leerlo, el
   renglón deja de estar `pending`: `faltaFechar` da 0, la pantalla diría «Todo fechado» y el cierre contestaría
   `expiry_missing`.
3. Todo el vale pinta `expected_qty`, y la lista de traspasos, los renglones y el importe de cada embarque.
4. Frenar al pasar de lo embarcado (DT13) **mientras se cuenta** revelaría cuánto venía: el freno va en las diferencias.

**Las cinco preguntas** (`diseno` §0b), pantalla de tipo `piso`:

| # | | |
|---|---|---|
| 1 | **Ve, en orden** | de dónde viene la carga · el campo de escaneo con el foco · la respuesta grande a la última lectura, con «Deshacer» y «Varias iguales» · lo contado, lo último arriba · «Terminé de contar» |
| 2 | **No ve** | lo embarcado, cuántos productos trae, importes, ni de qué embarque es cada caja, hasta que termina |
| 3 | **Alcance** | contar sin tocar la pantalla (lector o cámara); deshacer, a un toque; en las diferencias, recontar un producto, a un toque |
| 4 | **Ligas** | viene de los embarques del origen (folios en las diferencias); va a la existencia, al reclamo del faltante y a la bandeja que lo escribe en Kepler (PQ.189) |
| 5 | **¿Le toca?** | sí, dentro del Andén (DT10). Fechar sale de aquí (DT26) y vive en «Por fechar» |

**La maqueta** (390 px):

```
 1 · CONTAR                        2 · DIFERENCIAS                  3 · CIERRE
┌──────────────────────────┐     ┌──────────────────────────┐     ┌──────────────────────────┐
│ ← De Morelia Abastos     │     │ ← 3 diferencias          │     │ ✓ 6 embarques recibidos  │
│ [ Escanea una caja    ⌗ ]│     │ Faltan                   │     │                          │
│ ┌──────────────────────┐ │     │  Paleta X     2 de 5 cj  │     │ 1 no llegó               │
│ │  +1 caja             │ │     │  [Recontar]              │     │  0001870 sigue pendiente │
│ │  = 22 paquetes       │ │     │ Sobran                   │     │                          │
│ │  Paleta X            │ │     │  Chicle Y     1 cj de más│     │ 1 por reportar           │
│ │ [Deshacer] [Varias ▾]│ │     │  [Recontar]              │     │  Chicle Y · 1 cj de más  │
│ └──────────────────────┘ │     │ No llegó                 │     │                          │
│ Contado                  │     │  Embarque 0001870        │     │                          │
│  Paleta X          3 cj  │     │                          │     │                          │
│  Chicle Y         12 cj  │     │                          │     │                          │
│ [   Terminé de contar   ]│     │ [   Cerrar recepción    ]│     │ [   Siguiente carga     ]│
└──────────────────────────┘     └──────────────────────────┘     └──────────────────────────┘
```

| # | Decisión | Recomendación y por qué | Estado |
|---|---|---|---|
| **DT23** | **¿Se cuenta embarque por embarque o la carga completa?** | **La carga completa:** todo lo pendiente de ese origen se abre junto y el servidor pone cada caja en su embarque. Si un producto viene en dos, llena primero el más viejo. Cada embarque conserva su vale, su cierre y su recepción en Kepler. *94 % llega en tandas* | **Validada por Edgar**, 2026-12-15 (antes, el dev en turno) |
| **DT24** | **«Varias iguales»** | **Sí:** se escanea una y se dice cuántas (+5, +10 o el número). Se guarda como **una** lectura con su cantidad, que se deshace entera. *64 % de las lecturas* | **Validada por Edgar**, 2026-12-15 (antes, el dev en turno) |
| **DT25** | **¿Qué pasa al terminar?** | Por producto: **recontar** (borra lo contado de ese producto y empieza de cero) o aceptar al cerrar. Un embarque **sin ninguna lectura no se cierra**: queda como «no llegó» y sigue pendiente, en vez de nacer con todo faltante. Lo que sobra se reporta y no va a Kepler (DT13) | **Validada por Edgar**, 2026-12-15 (antes, el dev en turno) |
| **DT26** | **¿Se piden las fechas de caducidad al recibir un traspaso?** | **No durante el piloto:** el vale de traspaso cierra y lo no fechado queda en «Por fechar» a nombre de quien recibió. Es una **excepción a CE D3** (firmada por Edgar el 2026-11-11, ADR-116), que hoy exige la fecha o el motivo de un supervisor. Kepler tampoco la pide, y serían unos 40 productos por carga. *Costo: «Por fechar» hoy nadie la trabaja; se mide en el piloto y se decide con eso* | **Validada por Edgar**, 2026-12-15 (antes, el dev en turno) |
| **DT27** | **¿Y sin señal?** | Cada lectura se guarda en el equipo («guardada, se suma al volver la señal») y sube sola, sin duplicarse. Para ver diferencias y cerrar sí hace falta señal, y **no se puede terminar con lecturas sin subir o sin resolver** | **Validada por Edgar**, 2026-12-15 (antes, el dev en turno) |
| **DT28** | **¿Quién recibe en la 07?** | Las dos personas que hoy capturan esas recepciones en Kepler, con alcance a su sucursal. Sin esto el piloto no arranca (ley 8) | **Validada por Edgar**, 2026-12-15; el dev en turno contestó por puesto, no por nombre: DT30 |
| **DT29** | **¿Se abre todo lo pendiente del origen o se eligen los embarques que vienen?** | **Se eligen** (dev en turno, 2026-12-16): un camión trae varios embarques, la persona marca cuáles vienen y se revisan juntos. Recomendación: todos marcados de entrada, por folio y día, sin productos ni importes (DT11), y se desmarca el que no vino; así no nacen vales de lo que sigue en camino. Precisa DT23. Es un dato más al abrir la carga, y va con R2 | **Validada por Edgar**, 2026-12-16, con la recomendación (antes, el dev en turno) |
| **DT30** | **¿A quién se le da el permiso en la 07?** | Reciben el **encargado** de la sucursal, el **auxiliar** y, donde hay, el **almacenista**; si no hay, un **cajero** apoya en el checado. Anaquelistas, repartidor y chofer hacen la maniobra y no cuentan (dev en turno, 2026-12-16). ⚠️ `COMMERCIAL_INVENTORY_RECIBIR` abre además la recepción de compras y las ubicaciones, y darlo a un puesto vale para **todas** las sucursales. Recomendación: durante el piloto, a nombre de esas personas de la 07; el reparto por puesto se decide con lo que salga | **Validada por Edgar**, 2026-12-16, con la recomendación: **cuatro personas de la 07**, a su nombre (`identity.user_permissions`, en Usuarios › Permisos): la encargada, el auxiliar encargado y las **dos** cajeras; en la 07 no hay almacenista. **Se da al arrancar el piloto (PQ.191), no antes**: hasta entonces R2 no existe y el permiso sólo les abriría la recepción de compras y las ubicaciones. Medido el 2026-12-16: ninguna de las cuatro lo tiene hoy; el rol del auxiliar lo trae en `false`, y el permiso puesto a la persona gana sobre el rol |

**Rebanadas,** cada una por las capas:

1. **R1, la carga** (C0–C2) · 🚀 **en prod** (PR #803, 2026-12-16; abajo, «R1, lo construido»): regla pura «a qué
   embarque va esta lectura», que parte una lectura si rebasa lo pendiente del primero; leer contra varios vales en una
   transacción; lo contado **sin lo esperado en la respuesta**; recontar un producto; las diferencias; y el cierre de
   DT26. La carga **no es tabla nueva**: son los vales de traspaso abiertos del mismo origen y destino.
2. **R2, contar** (C3) · 🔨 **en código local** (2026-12-16; abajo, «R2, lo construido»): componente propio del Andén, con
   las piezas de Checar (señal sonora y vibración, aviso grande, «Deshacer», «Varias iguales»).
3. **R3, diferencias y cierre** (C0–C3) · 🔨 **en código local** (2026-12-16; abajo, «R3, lo construido»): «Terminé de contar»,
   lo que falta y lo que sobra, y un cierre por vale que dice cuántos sí y cuántos no. Sale con R2, en un solo PR.
4. **R4, sin señal** (C3), sobre la cola que el Andén ya tiene (`anden-offline`).
5. **Simulacro** con quien recibe, antes de PQ.191.

**Pruebas:** el reparto contra los 12 productos repetidos medidos · Postgres real con el rol de la app y lo que manda la
pantalla · la misma lectura dos veces suma una · dos personas contando a la vez · ninguna respuesta trae lo esperado
antes de terminar · mutantes · visual en los tres perfiles con el lector.
**Cierre:** una carga 08→07 real contada en el equipo de quien recibe, donde contado = embarcado + sobrante − faltante
por renglón, contra `c9`.

#### R1, lo construido (2026-12-16)

| Pieza | Qué hace |
|---|---|
| `receiving-load.ts` | La regla pura: de qué embarque es cada caja, cuáles llegaron y las diferencias |
| `receiving-load.service.ts` · `.controller.ts` | `commercial/receiving/loads`: la lista, `open`, `counted`, `scan`, `undo`, `recount`, `finish`, `close`. Permiso del Andén y alcance por sucursal, comprobado en cada llamada |
| `anden-carga.contract.ts` | El contrato. Lo embarcado sólo existe en la respuesta de `finish` y de `close` |
| Migración `20261215234400` | `receiving_scans.part`: una lectura puede quedar en varios embarques. **Va antes que el código** |

Lo que se decidió al construir, dentro de lo firmado:

- **El reparto se hace al terminar, con todo contado, no lectura por lectura.** Mientras se cuenta, cada lectura queda en
  un vale provisional. Así el resultado no depende del orden en que se escaneó ni de quién contó, y terminar otra vez no
  mueve nada.
- **Un embarque llegó si se leyó algo que sólo él trae.** Es lo que impide que uno que no llegó «reciba» cajas por
  compartir un producto con otro que sí. Contra las 49 cargas reales reparte bien las 49; quitando un embarque a la vez,
  acierta cuál faltó en 227 de 227.
- **Cerrar pide la `revision` de las diferencias que se vieron.** Si alguien contó algo después, no cierra nada. Cada
  vale cierra en su transacción: uno que falla no detiene a los demás, y repetir termina lo que faltó.
- **Cerrar sin fechas (DT26) vale sólo en las sucursales con renglón en el interruptor `recepcion_traspaso`:** hoy, la 07.
  Las demás siguen como CE D3.
- **La carga deja fuera** lo que Kepler ya recibió y los vales abiertos que nadie contó y cuyo embarque ya salió de la
  ventana. Lo ya contado se queda, aunque alguien lo reciba en Kepler a medio conteo.
- `close()` y el alta del vale del Andén pasan por los mismos métodos que la carga.

**Lo que corrigió una revisión independiente antes del PR** (2026-12-16), todo en la convivencia con el vale que el Andén
ya abre y captura hoy:

- **Leer una caja borraba lo recibido a mano en ese renglón** (ya pasaba desde PQ.193: el renglón vale la suma de sus
  lecturas, y lo escrito no era una). Ahora lo escrito entra primero como una lectura a mano, fija en su vale: no cambia
  de embarque al terminar.
- **Abrir un embarque en el Andén y abrir su carga a la vez dejaba dos vales.** Ahora hacen fila.
- **Cerrar un vale mientras entraba una lectura** la dejaba en el renglón y fuera de la existencia. Cerrar y cancelar
  toman el vale en exclusivo; leer, deshacer y escribir esperan.
- **Un vale con cajas contadas no se cancela** (409): mientras se cuenta la carga puede tener cajas de otro embarque.
  Hoy ninguna pantalla cancela vales; la salida es «Recontar», que llega con R2.
- **Repetir una lectura que sí entró contesta que entró**, aunque ya se haya cerrado la carga.

**Dos límites que R1 deja abiertos:**

1. **La ceguera sólo existe en `/loads`.** El detalle del vale (`GET receiving/sessions/:id`), con el mismo permiso,
   trae lo esperado, y el Andén de hoy lo enseña. Y `finish` se puede pedir con una caja leída, sin que quede escrito
   que se destapó. Lo cierra R2/R3: la pantalla del piloto no enseña ese detalle y el primer «Terminé» queda registrado.
   Hasta entonces DT11 **no** se cumple contra quien llame a la API.
2. **Un producto en dos embarques puede esconder un faltante.** Las diferencias suman por producto; si una caja sobra en
   un vale y falta la misma cantidad en otro, la pantalla dirá que cuadra y el cierre levantará el reclamo del que faltó.
   Pide un producto repetido en la carga (0.5 % medido) y que la caja leída no quepa entera. R3 lo enseña.

**Probado, con las correcciones dentro:** 26 pruebas de la regla y 14 mutantes rojos · la regla contra las cargas reales de 60 días, sólo lectura ·
la migración con `up` dos veces, `down` y cinco negativas · el servicio contra Postgres real, como `app_runtime` y con la
existencia y los reclamos de verdad, de abrir a cerrar y junto al Andén: 34 pruebas y 42 mutantes rojos (⚠️ el CI la
salta: pide una base con el esquema completo) · el vale del Andén y el escaneo de PQ.193, sin cambio (11 de 11).
**En prod** desde el 2026-12-16 (`/api/health`), con la migración aplicada antes. La pantalla que la llama es R2.

#### R2, lo construido (2026-12-16)

**Se entra por tres caminos** y los tres llevan a la carga, nunca a un vale suyo: la sucursal (un renglón por origen, sin
folios ni importes), «Incompletos» (una carga es un renglón) y el folio a mano. Sólo donde la sucursal tiene su renglón en
el interruptor `recepcion_traspaso`: hoy la 07. Las demás siguen con su Andén de siempre.

| Pieza | Qué hace |
|---|---|
| `anden/carga/anden-carga.component.ts` | DT29: los embarques del origen por folio y día, todos marcados. Si alguien ya cuenta, marcados los suyos. Doble toque abre una vez |
| `anden/carga/anden-contar.component.ts` | El campo del lector, la última lectura en grande con «Deshacer» y «Varias iguales», lo que quedó por resolver y lo contado |
| `anden/carga/carga-en-curso.service.ts` | La cola: cada lectura se guarda en el equipo con su llave **antes** de mandarse, sube de a una y en orden, y sobrevive a recargar (DT27) |
| `anden/carga/conteo-de-carga.ts` | Lo puro: sumar, restar, leer una cantidad escrita a mano, qué decir de lo que no sumó |
| `GET receiving/loads/shipments` y `open` con `shipments` | Los embarques por elegir, y abrir sólo los elegidos: si uno ya no está, no abre ninguno y lo dice |
| `by_load` y `load` en el menú y en los vales | Con qué sabe el Andén que un traspaso se recibe por carga. El detalle de esos vales no se baja al equipo: dice lo embarcado |

**Lo que se decidió al construir:**

- **La última lectura es la última que hizo la persona, conteste o no el servidor.** Si se queda la anterior mientras
  llega la respuesta, «Deshacer» y «Varias iguales» caen sobre otra caja.
- **Lo que no suma no se pierde:** queda en «Por resolver» hasta que se resuelve o se quita, y «Incompletos» lo dice.
- **Una cantidad a mano tiene hasta cuatro cifras y no empieza con cero:** lo demás es un código que cayó en ese campo.
- **El lector siempre escribe en su campo:** si el foco quedó en otro lado, la primera tecla lo trae de vuelta.
- «Ese código no está registrado» ofrece escribir **C y la clave**, que el servidor ya acepta para toda caja.

**Lo que R2 NO resuelve, y quién lo cierra:**

1. **No hay «Terminé de contar».** R2 sola deja el conteo abierto: es la mitad de una recepción. La otra mitad es R3 (hecha).
2. **Salir al menú sin señal** deja la carga fuera de «Incompletos» hasta que vuelve la red (no se pierde nada). Con lo
   demás de «sin señal», es R4: hoy la cola de la carga sólo sube con la Suite abierta.
3. **Dos pestañas o dos equipos con el mismo usuario** comparten lo guardado o la última lectura. «Deshacer» puede tocar
   la del otro. Con un usuario por persona no pasa; se revisa en el simulacro.
4. **La cámara lee una caja por toque.** Es el respaldo del lector. Dejarla leyendo seguido puede contar dos veces la misma
   caja, así que no se hizo: se mide en el simulacro si alguien cuenta sólo con cámara. Para eso ahora también lee ITF.
5. Los límites 1 y 2 de R1 siguen: la pantalla de la 07 ya no enseña lo embarcado, pero la API del vale sí lo contesta.
   R3 cierra el 2 y deja escrito el primer «Terminé»; lo que queda del 1 se dice ahí.

**Probado:** 1,741 pruebas del módulo de almacén · el servicio contra Postgres real como `app_runtime`, 40 de 40 · 52
mutantes rojos · la pantalla contra ese mismo servicio, en celular, plegable y escritorio, claro y oscuro: 523
comprobaciones (lo que se toca mide 44 px o más, contraste AA, nada se corta ni se desborda, señal lenta, sin señal y
recargar a media cuenta). **No probado:** con un lector físico ni con quien recibe; eso es el simulacro.

#### R3, lo construido (2026-12-16)

| Pieza | Qué hace |
|---|---|
| Migración `20261216125445` | `receiving_sessions` gana quién y cuándo vio por primera vez lo embarcado. **Va antes que el código** |
| `receiving-load.ts`, `crucesDeCarga` | La regla pura del producto que le sobra a un embarque y le falta a otro: en total cuadra, y el cierre reclama |
| `finish` · `close` · `counted` | `finish` escribe el primer «Terminé», sólo en los que llegaron; `close` dice qué quedó reclamado y qué se recibió sin entrar a la existencia, leído de lo guardado |
| `anden/carga/anden-contar.component.ts` | «Terminé de contar», siempre a la vista. La primera vez pregunta antes de enseñar lo que venía |
| `anden/carga/anden-diferencias.component.ts` | Faltan, sobran, no cuadran por embarque y no llegó, en las cajas en que se embarcó. El lector sigue listo para la caja que aparezca |
| `anden/carga/anden-cierre.component.ts` | Cuántos embarques se recibieron, cuál no cerró y por qué, y lo que todavía pide algo de alguien |

**Lo que se decidió al construir:**

- **No se termina con una lectura por resolver, por mandar o sin señal** (DT27). El botón se queda, apagado, y dice qué
  falta.
- **De las diferencias se sale contando o cerrando.** Escanear una caja ahí la suma y regresa a contar: lo que se estaba
  viendo ya no es lo de esa carga. «Contar de cero» regresa y dice qué producto toca.
- **Cerrar se confirma con lo que va a pasar** (cuántos se reciben, a quién se le reclama) **y con esas diferencias.** Si
  alguien contó después, no cierra; al traer las nuevas se vuelve a preguntar.
- **El cierre a medias no se pierde:** dice cuál no cerró y «Reintentar» sólo termina ése.
- **El resumen sale de lo que quedó en la base**, no de lo que se iba a hacer.

**Los dos límites de R1, hoy:**

1. **La ceguera.** La pantalla no enseña lo embarcado hasta el primer «Terminé», y queda escrito quién lo pidió y cuándo. La
   API del detalle del vale lo sigue contestando con el mismo permiso: DT11 se cumple en la pantalla, no contra quien llame
   a la API.
2. **El faltante escondido: cerrado.** El producto repartido distinto sale en «No cuadran por embarque» antes de cerrar.

**Lo que R3 NO resuelve, y quién lo cierra:**

1. **Cuántos productos de los traspasos 08→07 no están en el catálogo de la Suite: NO MEDIDO.** Se reciben y se reclaman,
   pero no entran a la existencia. El cierre los nombra uno por uno; se mide antes del canario (PQ.191).
2. **Nada llega a Kepler.** El cierre mueve la existencia de la Suite; el `U-A-50` es PQ.188, detrás del interruptor apagado.
3. **Lo de más se ve al cerrar y no queda en una bandeja.** Cerrada la pantalla, hay que buscarlo en el vale.
4. **Sin señal no se termina ni se cierra.** Contar sí. Es R4.

**Probado, sobre `main` del día con R2 y R3 juntas:** 1,822 pruebas del módulo de almacén · el servicio contra Postgres real
como `app_runtime`, 78 de 78 (⚠️ el CI las salta: piden una base con el esquema completo) · 108 mutantes rojos, 52 de R2 y
56 de R3 · la pantalla contra ese mismo servicio, en celular, plegable y escritorio, claro y oscuro: 751 comprobaciones de
R3 y otra vez las 523 de R2, sin fallas · tipos de la API y de la vista, sin errores. **No probado:** con un lector físico ni
con quien recibe; eso es el simulacro.

## 11. Anexo T.6 — El traspaso sale en la unidad en que se levantó (`[PQ.197]`, ficha, 2026-12-16)

**Estado: R1 en prod desde el 2026-12-17** (#813, `c125c9213`; visto en `/api/health` a las 14:40). DT31–DT35 contestadas por
Francisco y firmadas por Edgar el 2026-12-16. El ensayo contra Kepler real pasó: lo dijo Edgar a Francisco, la salida no quedó
aquí. Falta mirar el primer traspaso real y el recorrido 07→08 con gente. R2 (kilos con dos decimales en la captura) no ha empezado. Lo construido, en §11.5.

```
FICHA: el traspaso sale en la unidad en que se levantó
1. Acto:       quien surte lee en el pedido lo que le pidieron, en la unidad en que se lo pidieron
2. Quién:      surtidor, checador y embarcador de la sucursal que surte (Kepler o «Surtir» de la Suite); quien
               recibe en la que pidió. Lo levantan la sucursal (Autoabasto) y Compras (la mesa)
3. Cuándo:     ya está en uso: la Suite escribe traspasos desde el 2026-12-13. No es un evento
4. Tamaño:     grande: escribe en Kepler, lleva migración y toca los tres lugares donde se levanta
5. Datos:      la unidad, de lo que capturó la persona; su rótulo, de la ficha (md.kdii) de la que surte.
               Testigo: los U-D-40 tecleados a mano
6. Heredado:   [PQ.19] D24, [PQ.112.7] (la caja aparte, en la compra), [PQ.135] (c51 = c56), [PQ.147]
7. Decisiones: DT31–DT35, abajo
8. Rebanadas:  R1 guarda y escribe la unidad (C0 → C3) y cierra la queja; R2 kilos con decimales
9. Pruebas:    CI sin Kepler, ensayo desde md en 00, 01, 06 y 08, y el recorrido 07→08 con gente
```

### 11.1 Lo que pasa, medido (2026-12-16 22:05, `pg-prod`, `system_identifier` 7688376744939610156, sólo lectura)

Queja de Morelia Abastos: Morelia Madero pidió cajas y el pedido a surtir llegó en paquetes. Se confirmó y es general.

| Qué | Medido |
|---|---|
| Traspasos escritos por la Suite | 62, en al menos 13 rutas; surten 00, 01, 06 y 08 |
| Renglones de caja completa con caja de más de una pieza, en los 200 más recientes | 167, y los 167 con `c58 = 1` |
| Renglones de cajas enteras cuya cantidad en unidad base es la pedida | 414 de 415; el otro trae `CJA × 45`, que la Suite no escribe: lo cambió alguien después |
| **Testigo:** renglones tecleados a mano con su caja (`c58 > 1`), 60 días | 17,760 de 21,847 (81 %); `c56 × c58 = c9` en los 17,760 |
| Renglones con fracción de caja | 2 de 417 |
| **23:35** · renglones de caja completa de todos los de la Suite | 393: 389 en unidad suelta y 4 que alguien pasó a caja en Kepler |
| Nombre de la caja en la ficha de quien surte | en los 225 casos (producto × sucursal que surte): CJA 209, BTO 16 |
| **Testigo:** `c52`–`c54` de los tecleados a mano y todavía AUTORIZADO, 30 días | `''` en los 554; ninguno nulo |
| `c24` (pendiente) en esos mismos, con caja | = `c9` en los 527 |
| Retrabajo | `RQ-2026-04843` (08) se canceló y sus 5 productos se teclearon a mano en caja el mismo día |

Ejemplo real, `RQ-2026-04852` (`U-D-40` 08/0002217): el 47005 se pidió en 9 cajas de 24 y llegó como 216 PAQ.

**La causa.** D24 (`[PQ.19]`) midió `c11`, la unidad de la cantidad, que sí va en base en el 99.2 %, y mandó «el traspaso
entero en unidad base». La presentación (`c55`/`c56`/`c58`), que es lo que lee quien surte, no se midió, y el adaptador la
escribe igual a la base. `[PQ.112.7]` corrigió esto mismo en la compra el 2026-12-02 y dejó fuera el traspaso.

**Un segundo defecto, en la misma escritura.** El renglón se clona de un pedido molde y la cantidad surtida (`c52`) no se
limpia: los pedidos que surte la 00 nacen con `c52 = c53 = c54 = 2` (124 de 138 renglones vivos) y los de la 06 con 25 (42 de 42). El encabezado
sí limpia lo que llena el proceso (`limpiar`: `c100`, `c102`, `c103`); el renglón, no.

**Tercera medición (2026-12-16 23:51, `pg-prod`, sólo lectura):**

| Qué | Medido |
|---|---|
| Pedidos con folio `RQ-…` en Kepler | 56, ninguno doble y ninguno sin folio en la Suite |
| Escritos por la Suite que no se encuentran por esa marca | 6 de 62. Sin causa medida |
| **Testigo de DT32:** renglones a mano que no son en kilos, 60 días | 21,556; **ninguno** con fracción |
| Renglones a mano en KG | 267: 204 con decimales en `c56`, y nunca más de dos |
| Traspasos aprobados en la Suite que no han salido, desde el 13-dic | 118: 115 por el tope diario de 5 por sucursal que surte y 3 porque la caja no coincide con la ficha |

### 11.2 La forma que se propone

El renglón sale en la unidad en que se levantó (DT31). 9 cajas de 24 → 9 CJA; 24 paquetes, aunque completen la caja → 24
PAQ; 4 piezas → 4 PZA; 2.5 kilos → 2.5 KG; 2.5 cajas no se aceptan (DT32).

| Columna | Hoy (47005, 9 cajas de 24) | Propuesto |
|---|---|---|
| `c9` · `c11` · `c12` · `c13` | 216 · PAQ · costo por paquete · importe | igual |
| `c55` | PAQ | el rótulo de la ficha de quien surte (CJA) |
| `c56` · `c51` | 216 · 216 | 9 · 9 |
| `c57` · `c58` | costo de un paquete · 1 | costo de esa presentación · 24 |
| `c52` · `c53` · `c54` | las del molde | `''` |

Lo que suma o calcula (motor, existencias, costo, descuento del embarque, negado) lee `c9`/`c11` y no cambia. Lo que enseña
(Surtir, Checar, «Lo que te va a llegar») lee `c55`/`c56`/`c51`. La recepción (`[PQ.193]`) usa el `c58` del embarque.

**Reglas, después de una crítica independiente del plan contra el código (Codex, sólo lectura, 2026-12-16):**

1. **La Suite hoy no guarda la unidad**: `purchase_requisition_lines.final_qty` está en cajas. Tres columnas nuevas que
   aceptan nulo (cantidad, unidad y factor), con un CHECK de las tres o ninguna escrito con `IS NOT NULL`. `final_qty` sigue
   mandando para costo, importe y motor.
2. **`c9` sale de cantidad × factor**, no de `final_qty`: 32 piezas de una caja de 96 se guardan como 0.333 y darían 31.968.
   El cuadre entre las dos se hace en cajas, a 3 decimales (`[PQ.147]`).
3. **La unidad viaja desde donde se capturó**, sin reconstruirla: `enviar`, `enviarMano` (que ya la tienen) y la mesa, que
   captura el mismo traspaso en dos controles con unidades distintas y hoy sólo guarda cajas. En un traspaso nuevo es obligatoria.
4. **La ficha se busca por rótulo y se contrasta el factor**; si el rótulo es otro y el factor es el de la caja, se usa el de la
   ficha. Si no la tiene, el renglón se aparta al pedir con su motivo, y el sink lo rechaza si aun así llega. Nunca se cambia
   a unidad base en silencio.
5. **Mismo producto en dos unidades = dos renglones**: `consolidar` sólo junta los de la misma unidad.
6. **`c57` = costo por unidad base × factor**: hoy usa el costo de la caja entera, falso en un paquete intermedio.
7. **El entero se exige en la unidad capturada**: 1 BTO de 19.75 KG vale; 1.5 BTO no; 2.5 KG sí.
8. **`textoKepler` corta a dos decimales**: Kepler tampoco lleva más de dos en kilos (medido): los kilos se aceptan con hasta dos
   decimales y el formateador no cambia.
9. **El borrador a mano se borra comparando también la unidad**: hoy 1 caja de 24 y 24 paquetes son «lo mismo».
10. Una requisición sin unidad guardada (anterior al cambio) sale como hoy.

### 11.3 Decisiones

| # | Qué se decide | Propuesta | Francisco | Edgar |
|---|---|---|---|---|
| DT31 | ¿En qué unidad se escribe el renglón? Precisa D24: cantidad en base, unidad pedida aparte | En la que se levantó. Incluye cambiar `kepler-requisition-sink.ensayo.spec.ts`, que hoy exige `c58 = 1` (ley 16) | «en la unidad levantada es en la que se escribe» (2026-12-16) | Firmó (2026-12-16) |
| DT32 | ¿Y una fracción (2.5 cajas)? | No se acepta en caja, paquete ni pieza; sólo los kilos llevan decimales | «no puede escribir fracciones, sólo en la medida kg» (2026-12-16) | Firmó (2026-12-16) |
| DT33 | ¿El renglón nace sin cantidades surtidas, checadas ni embarcadas? | Sí, en el mismo cambio | Sí (2026-12-16) | Firmó (2026-12-16) |
| DT34 | ¿Cómo sale? | Las cuatro que surten a la vez, tras el ensayo; se apaga con el interruptor `traspaso` de cada una. Los pedidos ya escritos no se tocan (ley 11) | Sí (2026-12-16) | Firmó (2026-12-16) |
| DT35 | ¿Se evita el pedido doble? Si se pierde la respuesta del `COMMIT` o dos personas mandan a la vez, el segundo intento crea otro `U-D-40` (ley 6) | Sí, en R1: con el contador ya bloqueado se busca el folio `RQ-…` en `c24` antes de escribir, como `kepler-pedido-tlmk-sink.adapter.ts` | Sí (2026-12-16) | Firmó (2026-12-16) |

### 11.4 Lo NO medido

1. ~~Por qué 6 de los 62 pedidos no se encuentran en Kepler por la marca `c24`.~~ Medido el 2026-12-17 (ya son 7): los siete
   están terminados (`c43 = F`) y la marca quedó vacía (3, Padre Hidalgo) o con una nota de quien surtió (4, Canindo). Se pierde
   al surtir, así que la búsqueda de DT35 cubre el reenvío inmediato, no el de un pedido ya surtido.
2. `RQ-2026-04848`: ninguno de sus 11 renglones en Kepler es de los pedidos en la Suite. Causa sin medir.
3. El ensayo contra Kepler real: pide las claves de `md`, lo corre Edgar. Termina en `ROLLBACK`, así que la primera escritura
   de verdad se mira renglón por renglón en el recorrido con gente, hasta la presentación que Kepler pone en el embarque.
   El caso de **compra** de ese mismo ensayo exige `CJA` con `c58 = 1`, que dejó de ser cierto con `[PQ.112.7]`: por
   lectura del código saldrá rojo, y no es de R1.
4. En cuántos productos la caja con que la mesa arma la bajada de una compra (la mayor de la red) no es la de la sucursal que
   pide. Donde no lo sea y se haya levantado en paquetes o piezas, el servidor no guarda y dice por qué («no cuadra»).

**Fuera de esta ficha → `[PQ.198]`:** el reintento automático sólo toma compras (`source_type = 'supplier'`), aunque el
comentario de `soltarPedidoDeSucursal` diga que recoge los traspasos. Lo que topa un día no sale al siguiente. No se sube el
tope ni se reintentan antes de PQ.197: saldrían en paquetes, y no se ha medido cuáles ya se teclearon a mano. Ficha: §12.

### 11.5 R1, lo construido (2026-12-17)

| Capa | Qué |
|---|---|
| C0 | `purchase_requisition_lines.order_qty` · `order_uom` · `order_uom_factor` (nulas, con `CHECK` de las tres o ninguna). La compra las deja vacías |
| C1 | `unidad-levantada.contract.ts`: cuándo vale una unidad levantada (entero salvo KG, hasta dos decimales, y que cuadre con las cajas). `presentacionEnFicha`: cómo se llama en la ficha de quien surte |
| C2 | Autoabasto y el lote de la mesa la guardan (obligatoria en un traspaso nuevo); el adaptador la escribe en `c55`–`c58`, deja `c52`–`c54` vacías y busca el folio en `c24` antes de escribir y otra vez con el contador tomado |
| C3 | Mesa de Compras: cada traspaso sale en la unidad que la pantalla muestra. «Revisa lo que se va a generar» dice cuántos renglones van en cada unidad y no deja generar si uno trae fracción |

**Regla de la mesa.** El mismo traspaso se captura en dos tablas. Sale en la unidad del último control donde se tecleó; si no se
tecleó, en la del renglón; el sugerido que nadie tocó, en cajas. La bajada de una compra consolidada, en la unidad de «Pedir».

**Probado.** Postgres local con las tablas de Kepler y los tipos de columna que trae el ODS: 3 cajas, 24 paquetes, 2 exhibidores
y 12.25 kilos quedaron cada uno en su unidad; la media caja no se escribió; el reenvío y dos envíos a la vez dejaron un solo
pedido. Es una copia de la forma, no de los datos: no sustituye al ensayo desde `md`.

**Qué cambia el ensayo (`kepler-requisition-sink.ensayo.spec.ts`, autorizado en DT31).** En el traspaso exige `c56 × c58 = c9`,
`c51 = c56` y `c52`–`c54` vacías, en vez de `c58 = 1`; se agrega el caso levantado en cajas, con su negativa. El caso sin unidad
guardada sigue exigiendo unidad base. La caja de la muestra sale de la ficha: se tomaba del último renglón, y con uno en piezas
el ensayo rebotaba solo.

**Límites.** La ficha de la requisición en la Suite sigue en cajas (la unidad va en su nota). Una mesa abierta desde antes del
despliegue recibe «recárgala y vuelve a generarlo».

## 12. Anexo T.7 — El traspaso aprobado que no sale (`[PQ.198]`, ficha, 2026-12-17)

**Estado: R1, el motor (envío 1) en prod: PR #818 fusionado (`2d079439f`) y su migración aplicada (la ficha de prod ya trae las tres columnas, 2026-12-17). Los avisos (envío 2) van en su PR, ya mirados en pantalla (§12.7).** Francisco pidió empezar por aquí el 2026-12-17, antes que la R2
de §11, y ese día aceptó DT36–DT39; Edgar las firmó el mismo día. Lo hecho y lo que cambió contra el plan, en §12.6.

```
FICHA: un traspaso aprobado sale, o dice por qué no
1. Acto:       lo que Compras o la sucursal aprueban llega a quien surte el mismo día; lo que no, se sabe y se vuelve a pedir
2. Quién:      Compras (la mesa y Requisiciones), la sucursal que pide (Autoabasto), quien surte (recibe más pedidos)
3. Cuándo:     ya está pasando. Los detenidos se cierran solos entre el 19 y el 24 de diciembre
4. Tamaño:     grande: escribe en Kepler, cambia una regla firmada (D29) y lleva una migración chica
5. Datos:      la requisición de la Suite. Testigo: los U-D-40 de Kepler, los de la Suite (c24 = RQ-…) y los tecleados a mano
6. Heredado:   D29 (cierre a los 7 días), [PQ.26] (reintento de compras), [AB.24] y D14 (lo aprobado no se resta), [PQ.197]
7. Decisiones: DT36–DT39, abajo
8. Rebanadas:  R0 sin código (mirar, tope, volver a generar); R1 reintento, freno, cierre y avisos (C0 → C3)
9. Pruebas:    CI sin Kepler y con Postgres real; el primer día se comparan los de la Suite contra los de Kepler
```

### 12.1 Lo medido (2026-12-17 15:38, `pg-prod`, sólo lectura)

| Qué | Medido |
|---|---|
| Traspasos aprobados del 14 al 17-dic contra los que salieron | 230 aprobados, 79 salieron (34 %) |
| Detenidos desde el 12-dic | 159: 148 por el tope de 5 al día, 8 por la plantilla vacía del 12-dic (arreglada en `[PQ.134]`) y 3 porque la caja no coincide |
| Quién los surte | CEDIS 64, Padre Hidalgo 57, Morelia Abastos 36, Canindo 2. Los pidió la propia sucursal: 5 |
| Cerrados solos del 1 al 17-dic | 942: 772 con la escritura apagada, 13 por el tope, 157 por otra causa o sin intento |
| Renglones detenidos que alguien ya tecleó a mano en Kepler | 139 de 1,123 (12 %); con la misma cantidad, 33 de esos 139 |
| Ya salieron en otro pedido de la Suite · repetidos en otro detenido más nuevo | 33 · 102 |
| **Nadie los ha pedido en Kepler** | **849 (76 %)**. A 591 de ellos la existencia de la sucursal no les llega a 7 días (428 están en cero) |
| Detenidos sin unidad guardada (anteriores a `[PQ.197]`) | 1,116 de 1,123; 831 son cajas enteras que saldrían en paquetes |

**Cuántos pedidos al día serían sin el tope**, contra los que esa sucursal ya surte tecleados a mano:

| Surte | Aprobados por día, promedio · máximo (14 al 17-dic) | Salen hoy, a lo más | A mano por día, promedio · máximo (30 días) |
|---|---|---|---|
| CEDIS | 21 · 32 | 5 | 29 · 53 |
| Padre Hidalgo | 20 · 28 | 5 | 7 · 14 |
| Morelia Abastos | 12 · 14 | 5 | 14 · 36 |
| Canindo | 5 · 7 | 5 | 4 · 11 |

### 12.2 Lo que pasa hoy con un traspaso detenido (leído en `origin/main`)

1. **No se reintenta.** `reintentarKepler` sólo toma compras. Lo que topó el lunes sigue ahí el jueves aunque ya haya cupo.
2. **A la sucursal se lo quita de su pedido.** En Autoabasto ese producto dice «Compras ya lo planeó» y queda fuera del
   sugerido durante 7 días (`bloqueoDelRenglon`), aunque nadie lo vaya a mandar. Le queda el pedido a mano, o teclearlo en Kepler.
3. **La mesa de Compras sí lo vuelve a sugerir** (no se resta, D14), y de ahí salen los repetidos.
4. **El aviso dice otra cosa.** Al generar, Compras lee «N aprobadas y en camino a Kepler»: sólo descuenta las de escritura
   apagada, no las que toparon. Y el cierre a los 7 días explica que «la escritura de traspasos está apagada», que ya no es cierto.
5. **Lo que pidió una sucursal no se cierra nunca** y le sigue diciendo «Ya lo pediste a Compras» hasta cumplir 7 días.

### 12.3 La forma que se propone

**R0, sin código.** Mañana salen los primeros cinco de cada sucursal con la unidad correcta y se miran contra Kepler. Si están
bien, Edgar sube el tope en «Escritura a Kepler» y Compras vuelve a generar lo que falte, con la cantidad de ese día.

**R1.** La primera versión de este plan no llevaba migración y tenía un hueco grave. Una crítica en sólo lectura (Codex, 2026-12-17)
lo encontró y se comprobó en el código: `pushToKepler` lee la requisición, suelta la transacción y habla con Kepler; si en ese
rato corre el cierre, queda un pedido real en Kepler con la requisición cancelada. Así queda:

1. **Apartar antes de escribir.** Tres columnas nulas en `purchase_requisitions`: estado del envío, intentos y hora del último. Es la
   forma de la solicitud de gasto (`[PGP.122.6]`) y de la orden de entrada (`[PQ.112.6]`). La apartan todos los caminos que escriben:
   el reintento, el botón de la ficha, `enviar`, `enviarMano` y el lote. Lo apartado no se cierra ni se captura a mano.
2. **Nada se cierra sin preguntarle a Kepler por su folio** (`yaEscrito`, por `c24`). Si está, se liga; si no contesta, queda «por
   confirmar» y no se cierra. Un fallo al confirmar hoy vuelve como «rechazada»: cuenta como dudoso.
3. **El freno contra lo tecleado a mano se lee en el Kepler de quien surte**, no en la copia: es el mismo servidor donde se va a
   escribir y no tiene retraso. Busca los `U-D-40` de ese destino, vivos, capturados después de la aprobación (`c68` + `c69`) y con
   alguno de esos productos. El propio folio se busca antes, para no confundirlo con uno a mano. Aplica del segundo intento en
   adelante: una sucursal puede pedir dos veces el mismo día. `push-kepler-forzado` se extiende al traspaso.
4. **Lo dispara una tarea del worker cada 30 minutos**, una corrida a la vez (`cron-single-flight`). Hoy el reintento y el cierre sólo
   corren si alguien abre Requisiciones, y la hora del último intento vive en la memoria de cada una de las dos réplicas de la API.
   Toma también lo aprobado que se quedó sin folio y sin motivo, porque el proceso se cayó entre aprobar y mandar.
5. **El tope se vuelve a contar con el contador tomado**, para que dos envíos a la vez no se pasen.
6. **El cierre lleva su propio plazo.** `VENTANA_YA_PEDIDO_DIAS` también decide qué se resta en Autoabasto y en la mesa, y cuánto se ve
   un rechazo: sigue en 7. El corte es la medianoche de México que termina el día siguiente a la aprobación.
7. **Avisos.** Al generar, «se están mandando a Kepler»: el lote contesta antes de terminar de mandar. En «Lo pedido», cuántos no
   salieron y por qué. En Autoabasto, `compras_lo_planeo` mezcla lo que falta aprobar con lo aprobado: se separan. Lo que se cierra
   solo no dice «RECHAZADA».

Sólo se reintenta lo que guarda su unidad, así que los viejos quedan fuera por esa misma regla.

**Pruebas de R1, con Postgres real y su negativa:** cierre durante un envío, respuesta perdida, dos corridas a la vez, tope con dos
envíos a la vez, tecleado a mano antes y después de la aprobación, y Kepler sin contestar.

### 12.4 Decisiones

| # | Qué se decide | Propuesta | Francisco | Edgar |
|---|---|---|---|---|
| DT36 | ¿Qué tope lleva cada sucursal que surte? | CEDIS 40, Padre Hidalgo 35, Morelia Abastos 20, Canindo 10; las demás siguen en 5. Arriba del día más alto: frena una falla, no el trabajo. Se sube después de mirar los primeros | Sí (2026-12-17) | Firmo (2026-12-17) |
| DT37 | ¿Qué se hace con los 159 detenidos? | No se mandan: 274 renglones ya están pedidos o repetidos, y casi todos saldrían en paquetes. Se dejan cerrar y Compras vuelve a generar lo que falte | Sí (2026-12-17) | Firmo (2026-12-17) |
| DT38 | ¿Se reintenta lo que no salió? | Sí, hasta el final del día siguiente, y nunca si alguno de sus productos ya se tecleó en Kepler | Sí (2026-12-17) | Firmo (2026-12-17) |
| DT39 | ¿Cuándo se cierra lo que no salió? Cambia D29 (7 días) | Al terminar el día siguiente, con su motivo, también lo que pidió la sucursal. Si Kepler no contesta, espera a confirmarlo. Incluye cambiar las pruebas que hoy fijan los 7 días y el texto (ley 16) | Sí (2026-12-17) | Firmo (2026-12-17) |

### 12.5 Lo NO medido

1. Si quien surte tiene existencia para lo que se le pide. Va en la consulta del 18-dic; si no la tiene, subir el tope sólo
   cambia «no salió» por «no te lo surtieron».
2. Si el almacén de Padre Hidalgo puede con la carga: pasaría de unos 12 pedidos al día (7 a mano y 5 de la Suite) a unos 27.
3. Cuántos de los 428 renglones en cero son mercancía que esa sucursal no maneja: 276 los surte Morelia Abastos, y un solo día
   hacia Morelia Madero trajo 327 renglones en 5 pedidos.
4. Cuántas veces una sucursal quiso pedir algo y la detuvo «Compras ya lo planeó».

**Fuera de esta ficha.** Juntar en un solo pedido los que van de la misma sucursal a la misma el mismo día (hay rutas con 8).

### 12.6 R1, envío 1: el motor (2026-12-17, local, sin PR)

R1 va en dos envíos. Éste lleva el motor; el segundo, los avisos de «Lo pedido», la separación en Autoabasto y el botón «Mandar de
todos modos» en la pantalla (la ruta ya lo acepta).

| Pieza | Dónde |
|---|---|
| Tres columnas nulas, con su CHECK: estado del envío (`sending` / `unconfirmed`), intentos y hora | mig `20261217173320` |
| Apartar antes de escribir y soltar al terminar, en `pushToKepler`, el único punto por el que pasan todos los caminos | `commercial-replenishment.service.ts` |
| Lo apartado no se captura a mano (`markOrdered` contesta que se está mandando) | ídem, `setEstado` |
| Freno contra lo ya pedido, desde el segundo intento, en el Kepler de quien surte; «Mandar de todos modos» lo salta en un traspaso | `traspaso-repetido.ts`, adapter, `pushToKeplerForzado` |
| El tope se vuelve a contar con el contador tomado | adapter |
| Un fallo al confirmar es «no se sabe», no «rechazada», y el traspaso queda por confirmar | adapter y servicio |
| La tarea del worker, cada 30 min (minutos 7 y 37): cierra lo vencido preguntándole a Kepler y reintenta hasta 20 por corrida | `traspaso-reintento.service.ts` |
| El cierre: plazo de DT39, también lo que pidió la sucursal; Kepler lo tiene → se liga; cancelado o no lo tiene → se cierra con su motivo; no contesta → por confirmar | `traspaso-no-ejecutado.ts` |
| Lo que cerró el sistema dice «No salió» en Autoabasto, con su motivo, y no «Rechazada» | `autoabasto-pedido.service.ts` y la pantalla |

**Lo que cambió contra el plan de §12.3:**

1. **No usa `cron-single-flight`.** Ese candado es de transacción y se suelta al terminar la suya; la corrida habla con Kepler fuera
   de toda transacción. Una corrida a la vez la garantizan el worker único (`replicas: 1`) y la bandera `corriendo`; lo que de verdad
   impide escribir dos veces es el apartado por requisición, que respetan también el botón y el envío al aprobar.
2. **El motivo de un Kepler sin respuesta no promete el reintento solo en un traspaso.** No todos se reintentan (sólo los que guardan
   su unidad, en plazo y con la migración puesta): prometerlo sería falso para los demás. Sigue diciendo «reintenta desde la ficha».
3. **El cierre ya no corre al leer Requisiciones.** Sólo en el worker. Con la migración ausente, no cierra ni reintenta.

**Pruebas.** Unidad (vitest): 63 casos nuevos en cinco archivos. Postgres real: `test-newdb-traspaso-no-ejecutado.js` reescrita por
DT39, 36 de 36 contra una copia local con las dos migraciones aplicadas; incluye dos conexiones que mandan la misma requisición a la vez.
La migración se aplicó, se repitió, se deshizo y se volvió a aplicar en esa copia. Negativas vistas en rojo: sin soltar, sin el motivo
anterior como reintento, sin saltar la sucursal que topó, cerrando lo que no contestó, sin recontar el tope, sin el «no se sabe», sin el
freno de lo repetido, el plazo a un día y sin respetar el envío en curso. Cambió por DT39 una prueba que ya existía: la de `[PQ.50]`
en `requisicion-oc.spec.ts`.

**Hallazgo, sin cambiar.** Si el pedido de la Suite ya está en Kepler pero cancelado, `yaEscrito` lo da por entregado (DT35, para no
revivirlo): la requisición queda aprobada con ese folio y el cierre ya no la ve. El cierre, en cambio, la cancela diciendo el folio.
Si importa que digan lo mismo, se decide en R2.

**Falta:** mirar la primera corrida del worker contra lo que dice Kepler. El PR (#818) y la migración ya están en prod; el envío 2, en §12.7.

### 12.7 R1, envío 2: los avisos (2026-12-17)

Es el punto 7 de §12.3. No lleva migración ni permisos nuevos, y no cambia qué se manda ni cuándo: cambia lo que se lee.

| Pieza | Dónde |
|---|---|
| Los motivos fijos del motor (repetido, no salió, tope, no se sabe) viven en un solo lugar, y de ahí se lee la causa | `traspaso-sin-salir.contract.ts` (nuevo); el motor importa de ahí |
| Al generar o aprobar: «se están mandando a Kepler», no «en camino» | Pedido y «Lo pedido» |
| «Lo pedido» abre una sección con los traspasos aprobados sin salir: cuántos por causa, los folios de lo que pide decisión, el reparto por quien surte de lo que espera solo, y un enlace a Requisiciones ya filtrada | `lo-pedido.component.ts`; Requisiciones lee `?kepler=sin_documento` |
| En las filas, un traspaso que espera solo (tope, sin conexión, por confirmar) ya no va en rojo; lo repetido y el error, sí | ídem |
| La ficha de un traspaso detenido dice por qué, con el nombre de quien surte y el día en que se cierra solo; lo frenado por lo ya pedido ofrece «Mandar de todos modos» (`push-kepler-forzado`) en lugar de «Reintentar» | `requisicion-en-kepler.ts`, `compras-requisicion-detalle.component.ts` |
| Lo que cerró el sistema dice «No salió» en la ficha, en «Lo pedido» y en Autoabasto, no «Rechazada» ni «Cancelada» | ídem y `cerradoPorNoSalir` |
| En Autoabasto, lo que Compras planeó y todavía no aprueba va aparte de lo aprobado: su propio aviso, «Compras lo tiene por aprobar» en el renglón y su propio texto en el «por qué» | servidor: `planeado_por_aprobar` y el plan `POR APROBAR`; pantalla: `almacen-autoabasto.component.ts`, `porques.util.ts` |

**Lo que cambió contra el plan.** Nada de fondo. Una prueba nueva encontró un hueco que ya existía: si en «Lo pedido» no había nada
por aprobar ni reciente, la ventana decía «Todavía no hay nada pedido» y escondía la sección nueva; ya cuenta los detenidos.

**Pruebas.** Unidad (vitest): 48 casos nuevos en seis archivos, contracts 2,889 de 2,889, Compras y Almacén 3,580 de 3,580, y en
`commercial-replenishment` sólo falla `[RQ.15]` de `requisicion-oc.spec.ts`, que es la heredada que `c21b7716b` arregla en `main`.
Negativas vistas en rojo: «por aprobar» siempre falso, «por aprobar» con una parte ya aprobada, el día del cierre en UTC en lugar
de México, la ficha sin «Mandar de todos modos» y el tope pintado en rojo. Cambió una prueba que ya existía, por el punto 7 de
§12.3: `textoAprobadas` en `compras-pedido-real.component.spec.ts`, que fijaba «en camino»; ahora además exige que no lo diga.
Las demás pruebas que fijan textos tocados siguen igual: «sale cuando se encienda su escritura a Kepler» en «Lo pedido», el error
de una compra en la ficha y «Compras ya lo planeó» cuando no llega el dato nuevo.

**Prueba visual (2026-12-17).** La vista del commit se compiló aparte y se miró contra los datos de prod, sólo leyendo (toda
escritura se cortaba), en escritorio 1440×900, Fold 7 abierto 750×832 y celular 390×844, los dos últimos táctiles.

- «Lo pedido» dice «Traspasos aprobados sin salir · 65»: 2 con error, en rojo y con sus folios, y 63 que esperan el tope, con el
  reparto por quien surte. La API da lo mismo (63 + 2). «Ver los 65» abre Requisiciones con el filtro puesto y 65 en total.
- Las fichas dicen por qué no salió y el día en que se cierran. Lo que cerró el sistema dice «No salió». Sin desplazamiento lateral en
  ningún perfil.
- El caso «Ya se pidió en Kepler» no existía ese día en prod: se **simuló** en el navegador sobre un traspaso real, para ver «Mandar de
  todos modos» y su diálogo a 390 px. Sin confirmar nada.
- Autoabasto no se pudo mirar con lo nuevo: prod todavía no manda `planeado_por_aprobar`, que nace en este envío, y lee como antes.

Lo que se arregló por la prueba: el aviso de error no ponía punto antes de «Si no sale…» (`cierraFrase`, con su prueba). Los enlaces
nuevos de «Lo pedido» medían 20 px de alto al dedo y ahora miden 44. A 390 px, el botón ancho dejaba el motivo de la ficha en una
columna de 17 renglones; ahora baja debajo del texto. En el diálogo, el motivo y la nota salían más grandes que el aviso; ahora van
en su tamaño.

**Falta:** el merge del PR, mirar Autoabasto ya con el servidor nuevo y, en prod, ver que la sección de «Lo pedido»
cuadre contra Requisiciones filtrada por «sin documento».

## 13. Anexo T.8 — La caja viaja con su etiqueta (`[PQ.199]`, ficha, 2026-12-17)

> ⚠️ **Para el dev de PQ.190 (Francisco):** esto toca la carga de traspaso. Se agrega por pedido de Edgar del 2026-12-17 y
> cambia **DT26**. Lo que cambia en tu código está en «Rebanadas»; cada rebanada sale en su propio commit `[PQ.199]`.

**El pedido, literal (Edgar, 2026-12-17):** *«por el momento enfoquémonos también en recibir traspasos de esta forma»* (como
«Recibir camión»: caja por caja, con su caducidad y su etiqueta), y sobre la etiqueta: *«cuando es traspaso, ¿es necesario volver
a generar la misma etiqueta? analiza o estructura adecuadamente cómo lo debemos hacer»*. Después: *«separemos entonces los
traspasos de las órdenes de entrada»* y *«sí, sepáralos así y comparte las piezas de caja»*.

```
FICHA: La caja viaja con su etiqueta
1. Acto:       que una caja se etiquete UNA vez en su vida, al entrar a la empresa, y que en un traspaso se reconozca
               por su etiqueta en vez de volver a pedirle caducidad y volver a imprimirla.
2. Quién:      quien recibe la carga de traspaso en la sucursal destino; la PC del andén imprime.
3. Cuándo:     con cada carga de traspaso. Piloto: Padre Hidalgo (01), además de la 07 de DT14.
4. Tamaño:     GRANDE. A.5: un papel · cantidades, sí · cambia un dato que otros leen (la caja y dónde está), sí ·
               no escribe en Kepler · evento con gente, no.
5. Datos:      la caja (`commercial.receiving_boxes`, PQ.112.12) y sus eventos; las lecturas de la carga
               (`commercial.receiving_scans`, PQ.193). Nada nuevo del ODS.
6. Heredado:   `ReceivingBoxesService.registrarEn` (numera las cajas dentro de la transacción de quien llama), la
               etiqueta horizontal y el envío a la PC del andén (`recepcion-etiquetas.gateway.ts`), de PQ.112.13.
7. Decisiones: DT40–DT43, abajo. Edgar aprobó la regla y la separación el 2026-12-17.
8. Rebanadas:  R1 la caja etiquetada se cuenta por su etiqueta → R2 la caja sin etiqueta se etiqueta una vez con su
               caducidad → R3 la pantalla de la carga → piloto en Padre Hidalgo.
9. Pruebas:    contra Postgres real con el rol de la app: una caja no se cuenta dos veces (ni en dos cargas), deshacer la
               libera, una caja de otra sucursal se rechaza, cerrar deja el evento de traspaso; repetir la etiquetación no
               duplica cajas.
```

**Lo medido** (2026-12-17, `pg-prod`, sólo lectura):

- **Las cajas viajan enteras.** De CEDIS a Padre Hidalgo, en 30 días: 1,003 de 1,003 renglones con presentación de caja
  traen cajas completas (cantidad múltiplo del factor). Control con el factor alterado: 29 de 1,003; con la cantidad
  alterada: 0. Esos renglones son el 94 % de los de CEDIS (1,051).
- **Hoy sólo Padre Hidalgo etiqueta:** 143 cajas desde el 2026-12-16, todas por la recepción contra la OC. CEDIS no etiqueta,
  y de CEDIS sale más de la mitad de lo que llega a Padre Hidalgo (171 de unos 330 embarques en 30 días). Hoy, todo lo que
  llega por traspaso a Padre Hidalgo viene **sin** etiqueta de la Suite.
- **El número de caja no se confunde con un código de producto:** de 361,616 códigos de `kdii` (las nueve casillas que lee
  `kdiiPorCodigo`), ninguno tiene la forma `4` + 9 dígitos; 207 tienen 10 dígitos (control del patrón).

**Compras y traspasos, separados** (Edgar, 2026-12-17). Son dos actos: la compra trae a un proveedor, nace una deuda y se
escribe la `X-A-40` en una base; el traspaso es nuestro, no mueve dinero y escribe `U-A-50` en el destino y el descuento en el
origen. Compras se recibe en «Recibir camión»; traspasos, en la carga de traspaso del Andén (DT10). **Lo que se comparte es la
caja**: su número, su caducidad, su etiqueta, la PC que la imprime y reconocerla al escanearla.

| | Decisión | Estado |
|---|---|---|
| **DT40** | **Una caja, una etiqueta, toda su vida.** La etiqueta nace en la primera entrada a la empresa. En un traspaso, la caja etiquetada se **escanea**: el sistema sabe qué producto es, su caducidad y de dónde viene; no se pide caducidad ni se imprime. Si la etiqueta se rompió, se reimprime **la misma** (mismo número) | ✅ Edgar, 2026-12-17 |
| **DT41** | **La caja que llega sin etiqueta se etiqueta una vez en el destino**, con su caducidad, y desde ahí la acompaña. **Cambia DT26**: en la carga de traspaso sí se pide la caducidad de lo que se cuenta por código de producto | ✅ Edgar, 2026-12-17 |
| **DT42** | **Lo que no es caja** (piezas sueltas, un producto sin caja en la ficha) no lleva etiqueta de caja; su caducidad sigue en «Por fechar», como decía DT26 | Técnica (Claude), se anuncia |
| **DT43** | **Dónde está una caja lo dice su último evento** `traspasada` (`despues.sucursal`), no una columna nueva: la caja sigue diciendo dónde se recibió y cada traspaso deja quién, cuándo y a dónde (ley 3) | Técnica (Claude), se anuncia |

**Rebanadas:**

- **R1 — La caja etiquetada se cuenta por su etiqueta** (C0–C2). Una migración: `receiving_scans.box_id` (nulo, con índice
  único mientras la lectura esté viva: una caja no se cuenta dos veces) y el evento `traspasada` en las cajas. La lectura de
  una caja guarda como código `C` + su clave, para que el reparto entre embarques la resuelva igual que una caja leída por
  código. En `leer`, un código `4` + 9 dígitos que es una caja vigente **de la sucursal que embarca** se
  vuelve una lectura de UNA caja de su producto, con su factor (`uxc`); «Varias iguales» no aplica (cada caja tiene su
  número). Una caja de otra sucursal, anulada o ya contada se rechaza con su motivo. `deshacer` la libera. `cerrar` deja el
  evento `traspasada` con el destino y el embarque.
- **R2 — La caja sin etiqueta se etiqueta una vez** (C1–C2). Después de «Terminé de contar», por producto contado por código:
  la caducidad, y el servidor numera esas cajas con `registrarEn` (sucursal destino, embarque en la etiqueta) y las manda a la
  PC. Cerrar exige la caducidad de esos productos, o «No trae».
- **R3 — La pantalla** (C3). La caducidad de las cajas sin etiqueta va en «Diferencias», antes de «Cerrar recepción»; al
  cerrar se dice cuántas etiquetas salieron y dónde. Cinco preguntas por escrito antes de dibujarla.
- **Piloto:** Padre Hidalgo, con sus dos encargados de recibir, que ya tienen el permiso de recibir con alcance a la 01.

**Construido** (2026-12-17, `[PQ.199]`, sin soltar todavía):

| | Decisión | Estado |
|---|---|---|
| **DT44** | **R2 se enciende por sucursal** con el interruptor `etiqueta_traspaso` de `commercial.kepler_push_switch` (ley 15). Sin él, pedir la caducidad al cerrar le habría pegado al piloto de Morelia Madero (DT14), que hoy cierra sin fechas (DT26) desde una pantalla que todavía no la pide. Nace sólo para Padre Hidalgo y **apagado**; sin renglón, la sucursal cierra como hoy | Técnica (Claude), se anuncia |
| **DT45** | **Un cierre repetido no vuelve a pedir la caducidad**: lo que ya se etiquetó con su llave (`pq199:<vale>:<clave>`) sale de «por etiquetar», y repetirlo devuelve las mismas cajas con sus mismas fechas. Desde el teléfono sin PC abierta, «Mandar otra vez» repite el cierre y vuelve a mandar las etiquetas | Técnica (Claude), se anuncia |
| **DT46** | **La ficha de la caja nueva es la de la sucursal que recibe** (`v_kepler_unit_ladder` de la 01). Si el producto no está en su ficha o no hay color de rollo del mes, ese embarque **no cierra** y dice por qué: un vale cerrado sin las etiquetas de sus cajas no tendría cómo imprimirlas después (ley 6) | Técnica (Claude), se anuncia |

- **Probado:** el servidor tipa sin errores nuevos y pasan sus pruebas (335); las nuevas cubren lo que se etiqueta, las
  caducidades pedidas y lo ya etiquetado (con prueba negativa). El frente tipa con `ngc` y pasan las 354 del Andén, con las
  de la carga sin tocar. La prueba contra Postgres real (`receiving-load.caja.it.spec.ts`) corre en el CI: aquí, NO MEDIDO.
- **Antes de encender en Padre Hidalgo:** el renglón `recepcion_traspaso` de la 01 (que la 01 reciba por carga) y
  `etiqueta_traspaso` encendido; una carga de prueba con sus dos encargados, mirada en el teléfono y en la PC del andén con
  la TSC. Sin eso, la pantalla queda **sin validación visual**.
- ⚠️ **La prueba de la carga contra base real de Francisco** (`receiving-load.servicio-real.spec.ts`, que el CI no corre)
  cierra sin caducidades: con el interruptor apagado en su sucursal de prueba sigue igual; no se tocó.
