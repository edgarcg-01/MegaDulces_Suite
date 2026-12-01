# Inventario físico — el flujo completo, fase por fase

> **Para quién es esto:** quien va a operar un inventario (supervisor o contador), quien lo va a
> auditar, y la próxima sesión que toque el módulo. Escrito el **2026-12-01** leyendo el código
> que corre en producción, no de memoria. Cada regla que no es obvia lleva la cifra que la
> justifica.
>
> **La idea en una línea:** el inventario se organiza por **recorrido** —anaqueles, no listas de
> SKU—, se cuenta **dos veces a ciegas**, y el dinero sólo se mueve al final, en un solo acto que
> una persona con llave firma.

---

## 0. Los dos oficios

| | **Contador** | **Supervisor** |
|---|---|---|
| Qué hace | Captura lo que hay en el anaquel que el sistema le entrega | Abre el folio, vigila el avance, resuelve diferencias y cierra |
| Qué ve | El producto y su propia captura | Todo el folio **menos** lo que rompa la ceguera |
| Qué **nunca** ve | **La existencia teórica, la varianza y lo que contó otro** | — |
| Permiso | `COMMERCIAL_INVENTORY_CONTAR` (o estar asignado al folio) | `SUPERVISAR`, y `RECONCILIAR` para cerrar |

⛔ **Las dos cosas no se hacen en el mismo folio a la vez.** Quien está asignado como contador de
un folio ciego tiene cerradas las pantallas de supervisión **de ese folio** —no de los demás—,
tenga el rol que tenga, incluido `superadmin`. Si de verdad necesita supervisarlo, se quita del
equipo de contadores primero.

---

## Fase 0 · Abrir el folio — **supervisor**

Abrir no es apretar un botón: son **cinco decisiones**, y el sistema no deja saltarse ninguna.

| Decisión | Qué significa | Por defecto |
|---|---|---|
| **Almacén** | Qué sucursal se cuenta | — |
| **Tipo y ritmo** | `full` (todo) o `cycle` (acotado); ritmo `diario`, `mensual`, `trimestral` o `adhoc` | La llave de un folio vivo es **(almacén, ritmo)**: dos ritmos distintos pueden convivir |
| **Conteo ciego de doble vuelta** | Dos pasadas independientes; quien contó la primera no puede contar la segunda del mismo producto | Recomendado: es lo que vuelve confiable el número |
| **Umbral de recuento (%)** | Si las dos vueltas coinciden pero la diferencia contra el teórico se pasa de este %, el renglón **no** se auto-resuelve: pide tercer conteo | **Obligatorio.** `0` = red apagada, y entonces hay que confirmarlo aparte: un cero decidido no es lo mismo que un cero por omisión del formulario |
| **Congelar movimientos** | Si el almacén deja de mover mercancía mientras se cuenta | — |

**Qué hace el sistema al abrir:** fotografía la existencia teórica de cada producto —ése es el
`expected_qty`, y queda congelado— y arma la cola de anaqueles.

⭐ **El universo del folio no son «los productos con existencia».** Entran también los que tienen
**ubicación asignada aunque el ERP diga cero**. Es la diferencia entre encontrar un sobrante y
no poder capturarlo: en la primera simulación, **108 de 160 renglones fueron productos que
estaban en el estante y el teórico no esperaba**.

**Después de abrir: el equipo.** Se asignan contadores y supervisores. Si no se asigna ningún
contador, cualquiera con permiso puede contar ese folio.

⛔ **El equipo se decide aquí y no se edita mientras se cuenta.** No es sólo enfoque: quien está
asignado como contador no puede ver el teórico, así que cambiar el equipo a media vuelta cambia
quién ve qué.

---

## Fase 1 · Primer conteo — **contador**

### Lo que hace la persona, gesto por gesto

1. **Entra y elige su folio.** Ve sólo los folios donde está asignada (o los que no tienen equipo).
2. **Arranca su jornada.** Queda registrada: a qué hora entró, en qué fase.
3. **El sistema le entrega un anaquel.** No lo elige: la cola le da el siguiente libre en orden de
   recorrido y **se lo bloquea** para que nadie más lo tome. *Hoy hay 56 anaqueles reales en
   Yurécuaro.*
4. **Escanea o teclea.** El campo acepta, en este orden: código de barras · código normalizado
   (el cero que agrega el lector) · SKU · **descripción**. La descripción busca **por palabras
   sueltas, en cualquier orden**, con las abreviaturas del catálogo (`paleta`→`PAL`,
   `chocolate`→`CHOC`) y tolerancia a errores de dedo.
   - Si coincide **un** producto, lo muestra.
   - Si coinciden **varios**, pregunta cuál, ahí mismo, antes de contar.
5. **Teclea la cantidad y su unidad.** El selector sale siempre y sirve para declarar **la unidad**:
   si son cajas, se declara en cajas; si son piezas, en piezas. ⛔ **Nunca se le pide a quien cuenta
   cuántas piezas trae la caja** — esa equivalencia es del catálogo, no de quien está parado frente
   al anaquel.

   El sistema la resuelve solo, y dice de dónde la sacó: del código del producto, del ERP
   (`display_box_factor`, la misma fila de la que salió el teórico) o del catálogo de productos.
   *Control medido el 2026-12-01: donde el catálogo y el ERP declaran los dos, coinciden 17 de 17.*
   Si después de todo eso **no se sabe**, la captura se guarda **tal como se declaró** —«10 CJA» son
   10 CJA, sin convertir—, el renglón queda marcado y el supervisor declara la equivalencia antes de
   cerrar. A quien cuenta no se le detiene nunca.
6. **Confirma.** La captura se guarda **primero en el teléfono** y después se sube. Sin señal no
   se pierde nada.
7. **«Terminé».** Cierra el anaquel y, en la misma respuesta, le llega el siguiente.
8. Cuando ya no hay anaqueles libres, **cierra su jornada**.

### Las reglas que no son obvias

- **La identidad de una captura es (anaquel, persona).** Volver a capturar el mismo producto en
  el **mismo** anaquel **reemplaza** —eso es corregir—; en **otro** anaquel **suma** —el producto
  vive en dos lados—. En la pantalla queda un solo renglón por producto y anaquel, con la hora en
  que se corrigió; cada captura, igual, queda en la bitácora del servidor.
- **Se puede borrar y corregir** lo que uno acaba de contar. Borrar es capturar cero, y queda
  registrado: no se evapora.
- **El tope de cantidad se verifica después de convertir.** Un millón de cajas por 18 piezas son
  18 millones de piezas, y ése es el número que tiene que caber.
- **Sin conexión**: el catálogo del folio se descarga al empezar la jornada (con señal). Después
  se puede contar sin red; las capturas se suben solas al reconectar. Lo que **no** sube solo es
  lo que quedó ambiguo —dos productos con el mismo código—: eso espera a que la persona diga cuál
  contó, y la pantalla lo dice con esas palabras y no como «sin subir».
- **Una captura escaneada en una fase llega a esa fase**, aunque el folio ya haya avanzado
  mientras el teléfono estaba sin señal.

---

## Fase 2 · Segundo conteo, a ciegas — **contador**

El supervisor avanza de fase; el folio sigue en `counting`, ahora en la vuelta 2.

- **Mismo recorrido, de cero.** La persona no ve lo que se contó la primera vez.
- ⛔ **Nadie cuenta dos veces el mismo producto.** Quien capturó un SKU en la vuelta 1 no puede
  capturarlo en la vuelta 2: si lo intenta, el sistema lo rechaza con ese motivo. Es lo que hace
  que la segunda vuelta sea un **testigo** y no una copia.

### Cómo se avanza de fase, y qué pasa si falta gente

Para avanzar hay que tener la vuelta completa. Si falta, el sistema **no dice sólo «faltan 12»**:
lista **cuáles y en qué anaquel**, ordenados por recorrido.

⭐ Y se puede **avanzar igual**, a propósito y con el motivo registrado. Eso mueve la **fase**,
nunca el dinero: los renglones sin contar quedan declarados como tales y siguen bloqueando el
cierre hasta que alguien los resuelva uno por uno.

---

## Fase 3 · Revisión — **supervisor**

Al cerrar la vuelta 2 el folio pasa a `review`, y aquí el supervisor hace el único trabajo de
criterio del proceso.

### Qué calcula el sistema solo

Para cada renglón, con las dos vueltas:

| Caso | Resultado |
|---|---|
| Vuelta 1 **=** vuelta 2 | Cantidad final confirmada → `resolved` |
| Coinciden, pero la diferencia contra el teórico se pasa del umbral | `discrepancy` — pide recuento (count-back) |
| Vuelta 1 **≠** vuelta 2 | `discrepancy` |
| Hay tercer conteo y coincide con una de las dos | Gana el tercero |

⭐ **Esto ya no es un botón:** se calcula cuando entra la captura que completa el renglón. El
botón «Calcular discrepancias» queda sólo como recálculo completo — y **no se ofrece mientras se
cuenta**, porque ese cálculo manda el folio a `review` y no hay camino de vuelta.

### Qué decide la persona

1. **Mandar un tercer conteo** del renglón que no cuadra. El desempate lo hace alguien que **no**
   contó ese SKU antes.
2. **Resolver a mano**: fijar la cantidad final con un **motivo** de una lista cerrada (merma,
   robo, error de captura, mal acomodo…). El motivo no es decoración: es lo que después explica
   el dinero.

### Qué ve mientras tanto

- **Anaqueles**: quién tiene cada uno, cuántos productos lleva y **hace cuánto que no captura**.
  Los que llevan más tiempo callados van primero; arriba de 15 minutos se marca como detenido.
- **Avance de la fase** y qué falta para cerrarla.
- **En vivo**: las capturas conforme entran, con quién y a qué hora — **sin la cantidad**, porque
  el conteo es ciego.
- **Bloqueos**: la lista de lo que impide cerrar, en el mismo orden en que el cierre los evalúa.

---

## Fase 4 · Reconciliar — **supervisor con llave de cierre**

Es **el** acto del proceso: hasta aquí nada tocó la existencia.

**No deja cerrar si queda:**

1. algún renglón **sin contar**;
2. alguna **discrepancia sin resolver**;
3. algún SKU cuyo saldo resultante quedaría **por debajo de lo reservado** por pedidos — ahí dice
   cuáles y hay que liberar las reservas primero.

**Lo que hace cuando sí cierra**, por cada renglón con diferencia:

- ajusta la existencia;
- escribe un **movimiento de ajuste** con su referencia al folio, su motivo y su nota — la
  trazabilidad de cada pieza;
- **valúa** la diferencia al costo unitario del ERP, congelado en ese momento.

**Lo que devuelve:** renglones ajustados, delta neto en piezas, valor neto de la variación y
—explícito— **cuántos renglones no se pudieron valuar** porque ninguna fuente da costo. Esto
último importa: sin ese número, una merma de $0 se lee como «no hubo merma» en vez de «no se pudo
medir».

El folio queda en `reconciled` y ya no admite capturas.

---

## Fase 5 · El reporte final y el ERP

### El reporte

Se genera del folio ya reconciliado, y trae **una línea por renglón con diferencia**:

- SKU, descripción y unidad;
- teórico, contado final y **diferencia**;
- costo unitario y **valor** de la diferencia;
- el **documento de Kepler** que le corresponde: faltante = **salida `N-D-30`**, sobrante =
  **entrada `N-A-30`**;
- la **sucursal de Kepler** del almacén.

Y el resumen: **total de líneas, valor de la merma, valor del sobrante y neto**.

⛔ **La Suite no escribe en el ERP.** El archivo se captura allá a mano, con los tres documentos
reales del inventario físico de Kepler: `N-A-45` (captura, no afecta inventario), `N-A-30`
(entrada) y `N-D-30` (salida).

### El acuse — sin esto el ciclo no cierra

Cuando el archivo ya se capturó en Kepler, alguien lo **confirma** en la Suite: con qué folio de
Kepler, quién y cuándo.

⭐ **Por qué importa:** mientras no se capture, el ERP sigue con su saldo viejo, y **el siguiente
inventario vuelve a encontrar exactamente la misma diferencia** — y se lee como un problema nuevo.
El estado del archivo (sin emitir / exportado / capturado) se consulta en cualquier momento.

### Después: la exactitud

El indicador **IRA** (exactitud del registro de inventario) se calcula sobre los folios cerrados,
por almacén y periodo, con su tolerancia. Es la medida de si el inventario está mejorando.

---

## Lo que puede salir mal, y qué hace el sistema

| Situación | Qué pasa |
|---|---|
| Un código apunta a **dos productos** | No se adivina: se pregunta cuál, y la captura espera esa respuesta sin perderse |
| El producto **no está en el folio** | Se cuenta igual: entra como renglón nuevo con su teórico real, no con cero |
| Se cuenta en **caja** y nadie sabe cuántas piezas trae | Se guarda en cajas, sin convertir, y el renglón queda marcado. Reconciliar está bloqueado hasta que se declare la equivalencia. *Medido: de 42 códigos de caja del folio, sólo 3 la traían en el catálogo; el ERP la tiene para los 42* |
| El teléfono se queda **sin señal** | Se sigue contando; sube al reconectar |
| El teléfono **se cierra** | Lo capturado está en el equipo, no en memoria: al volver a entrar sigue ahí y se sube solo |
| Alguien **cuenta el mismo producto en dos anaqueles** | Se suman, y se avisa dónde fue la otra captura — sin decir cuánto |
| Un contador **se detiene** | El supervisor lo ve por el silencio del anaquel, no por el tiempo que lleva tomado |
| Un folio queda **abandonado** (7 días sin un solo escaneo) | Se puede cancelar sin la llave de cierre. Un folio con gente contando **no** |
| Alguien quiere **cancelar** | El botón no está junto a «Reconciliar»: queda detrás de «Más acciones» y nombra el folio. *11 de 13 folios históricos están cancelados* |

---

## Las tres reglas que sostienen todo

1. **La ceguera es del folio, no del rol.** Se niega por omisión: una ruta nueva del módulo nace
   cerrada para quien está contando, y hay que abrirla a propósito.
2. **El teórico se congela al abrir.** Lo que se compara al final es contra la foto del inicio, no
   contra una existencia que se movió mientras se contaba.
3. **El dinero se mueve una sola vez.** Ni la captura, ni el avance de fase, ni el cálculo de
   discrepancias tocan la existencia. Sólo reconciliar.
