# Fase UB — Todas las decisiones que esperan, en una sola hoja

> **Fecha:** 2026-12-17 · **Fase:** [UB — Ubicaciones](FASE_UB_UBICACIONES.md) · **Para firmar:** Edgar
>
> **Por qué existe esta hoja.** Las decisiones de esta fase estaban repartidas en **cinco anexos**, y los
> números **se repiten entre ellos**: hay cuatro «D1», cuatro «D3», tres «D7» y tres «D8», cada una
> preguntando algo distinto. Pedir «firmá la D3» no quiere decir nada. Acá cada una tiene un nombre único
> (`UB-01`, `UB-02`…), dice de qué anexo viene, y está en el bloque que corresponde a **quién puede
> contestarla**.
>
> Las de los bloques A y B **esperan a Edgar**. Las del bloque C ya tienen recomendación y **se toman así
> salvo que digas lo contrario**, cada una anunciada en su commit. Las del bloque D ya las contestó una
> medición: se cierran, no se firman.

---

## Bloque A · Sólo las puede contestar quien conoce la tienda

⛔ **Estas seis bloquean el plano, y con el plano, el recorrido en 3D.** No son de programación: ningún
dato del sistema las tiene, y no se inventan desde la oficina. Medido el 2026-12-17: de las **22 piezas**
del croquis de toda la empresa, **una** tiene lugar en el piso.

| | La pregunta | De dónde viene | Qué se destraba |
|---|---|---|---|
| **UB-01** | **¿Dónde está parada cada cabecera, y el pasillo I, en Padre Hidalgo?** Son 21 piezas sin lugar; el plano de papel las ubica, el sistema no. | modelo espacial · croquis del almacén | El croquis deja de ser una propuesta. Es lo único que separa a Padre Hidalgo de estar completo |
| **UB-02** | **¿Qué son «zona B» y «zona T» físicamente, y cómo se ubican una respecto de la otra?** Hoy se dibujan como dos bloques sueltos, por falta de dato. | modelo espacial D8 · cómo debe verse D8 | Que el croquis sea un local y no dos tableros |
| **UB-03** | **¿Dónde está la puerta de armado, o sea dónde empieza el recorrido de cada almacén?** | modelo espacial D3 · cómo debe verse D3 · croquis D3 | Sin ella no se puede decir «esto está lejos», que es la mitad del valor de ordenar el surtido |
| **UB-04** | **¿Hay sucursales con entrepiso?** | modelo espacial D9 | Decide si el modelo necesita plantas desde el día uno. Si se descubre después, se rehace |
| **UB-05** | **J y K: ¿son de verdad cabeceras de 9 racks?** Las dos declaran 9 y el máximo del tipo es 4. | planograma D7 | La recomendación escrita es **dejarlas y declarar la excepción hasta que alguien las vea en el piso**: partirlas cambia códigos ya impresos. Lo que falta es que alguien las mire |
| **UB-06** | **¿Dónde están la caja, el mostrador y las islas de Padre Hidalgo?** Esos tres tipos existen en el sistema y tienen **cero piezas** dadas de alta en toda la empresa. | recorrido 3D D5 | Mientras no existan, ninguna pantalla puede parecerse a una tienda: se ve como una bodega. Es captura de una tarde, no desarrollo |

⭐ **Las seis se pueden contestar en una sola visita**, con alguien del piso y el croquis impreso al lado.

---

## Bloque B · Son de Edgar: personas, permisos, prioridad o lo irreversible

| | La pregunta | De dónde viene | Recomendación |
|---|---|---|---|
| **UB-07** | **¿Quién acomoda el croquis de cada sucursal?** | modelo espacial D10 | **El encargado del almacén**, con el editor de mover y partir pasillos. No la oficina: quien lo acomoda tiene que poder caminarlo |
| **UB-08** | **¿Quién puede dar de baja un nivel, un rack o un pasillo entero?** Hoy el permiso de gestionar lo tienen **25 personas**, 12 de ellas surtidores. | el nivel se ve y se deshace D2 | **Partirlo**: la baja de un nivel con el permiso de hoy; la de un rack o un pasillo, sólo encargado y supervisor. Dar de baja un pasillo entero no es acomodar |
| **UB-09** | **¿Se retira la columna `commercial.stock.aisle_id`?** Medido el 2026-12-17: **0 de 59,270 filas** la tienen puesta. | el nivel se ve y se deshace D8 | **Retirarla, pero sólo con tu firma**: borrar una columna en prod no se hace sin ella. Si preferís, se deja y se documenta como muerta |
| **UB-10** | **Dueño y fecha de cierre** de los tres bloques abiertos: el croquis en volumen, el nivel que se ve y se deshace, y el recorrido 3D. | croquis D10 · nivel D5 · recorrido D6 | — No la inventa el PM. Sin dueño y fecha, cada bloque cae a pausa solo |
| **UB-11** | **¿Por dónde se empieza?** | recorrido 3D D3 · croquis D2 | **La Piedad Abastos** para lo visual (354 de sus 370 ubicaciones tienen producto: el dibujo se llena y se nota si miente) y **Padre Hidalgo** para el recorrido, que es donde está el croquis |
| **UB-12** | **¿Quién escribe cuánta mercancía hay en cada ubicación?** Hoy esa tabla tiene **una fila en toda la empresa**. | recorrido 3D D1 | **El acomodo con escáner, en celular, parado frente al hueco.** Es el único momento en que alguien ve el producto y el lugar a la vez. ⛔ Ni importer ni tarea nocturna: las dos están prohibidas, y las dos inventarían el número |

---

## Bloque C · Ya tienen recomendación: se toman así salvo que digas lo contrario

Cada una se anuncia en el commit que la aplica. Si alguna te parece mal, decilo y se revierte antes de
construir sobre ella.

> **Recorridas una por una el 2026-12-17**, contra el código y el tracker, después de que Edgar dijera
> «ya empiecen las que no necesitan mi respuesta». ⭐ **Seis de las once ya estaban hechas y nadie las
> había cerrado acá**, una era un hallazgo (UB-14) y cuatro son principios que no se construyen: se
> cumplen al construir otra cosa. La columna **Hoy** dice qué pasó con cada una.

| | Qué se va a hacer | Hoy | Por qué |
|---|---|---|---|
| **UB-13** | **Mover un mueble no cambia ningún código ni reimprime etiquetas.** El código del rack vive al lado del lugar, no dentro de él | **Vigente, no se construye sola**: la cumple `[UB.PL.26]`, el plano libre, que ya está en código | El formato del código lo exigen la base, el escáner y las etiquetas ya pegadas |
| **UB-14** | **Se borra la lista «Pasillo A…K»** que duplica el croquis | ⚠️ **Empezada, y no se puede cerrar como estaba escrita** — ver abajo | 62 de 160 racks se dibujan dos veces. Dos dibujos del mismo hecho se contradicen el día que uno se actualice y el otro no |
| **UB-15** | **El recorrido en 3D sólo mira**: no asigna. El botón lleva a Asignación con el nivel ya puesto | **Vigente**; se aplica en R4, que todavía no empieza | Dejarlo escribir duplica el acto que Asignación ya cierra |
| **UB-16** | **No se declara capacidad por hueco todavía** | **Vigente**: es un «no», no hay nada que construir | Con cero mediciones de mercancía, una capacidad es un número inventado. «¿Dónde hay lugar?» se contesta mejor con «este hueco no tiene nada asignado», que sí es dato |
| **UB-17** | **La orientación que falta se declara propuesta y se dibuja igual**, rotulada como propuesta | ✅ **Ya estaba hecha** el 2026-12-14 (`[UB.CR.5.3]`, commit `4a965eb2a`), con prueba negativa de las dos direcciones | Pedirle a tres sucursales que acomoden sus muebles antes de ver nada es como murió el croquis la primera vez |
| **UB-18** | **El volumen convive con el plano**, como dos opciones del mismo interruptor | ✅ **Ya estaba hecha** el 2026-12-14 (`[UB.CR.5.2]`, mismo commit): es una opción más del interruptor, sin petición nueva | El plano es el que ya se usa y el que cumple el teclado; el volumen se gana su lugar midiéndose contra él |
| **UB-19** | **Baja suave, nunca borrado duro** | ✅ **Ya es el comportamiento**: las asignaciones salen con `deleted_at` + `deleted_by` firmados, nunca con un borrado duro (`[UB.VN.3]`, commit `33a362ab8`) | Una ubicación que tuvo mercancía es historia del inventario |
| **UB-20** | **No se da de baja algo que tiene existencia acomodada**; el error nombra los productos | ✅ **Ya es el comportamiento**: se niega con existencia, con los nombres, **y también si la existencia no se pudo leer** (`[UB.VN.3]`) — no medido no es cero | Primero se mueve la mercancía |
| **UB-21** | **Se retira `DELETE /commercial/inventory/bins/:id` de este flujo** | ✅ **Ya estaba hecha** (`[UB.VN.9]`, commit `f31177aec`): hoy **ningún** lugar de la Suite lo llama. ⚠️ Lo que sigue abierto es otra cosa: `[UB.VN.6]`, arreglar o retirar el endpoint en sí | Deja dos caminos con dos permisos para el mismo acto |
| **UB-22** | **Se retira la superficie muerta de pasillos** (ruta, componente, controlador, servicio) | ✅ **Ya estaba hecha casi entera** (commit `58c74753e`): no quedan ni la ruta, ni el componente, ni el controlador, ni `warehouse-aisles.service.ts`. ⚠️ **Quedan tres cosas** — ver abajo | Queda un borrado de pasillo que funciona y no gobierna nada: una trampa con el nombre correcto |
| **UB-23** | **El croquis diagnostica, no propone reacomodos todavía** | **Vigente**: es un «no», no hay nada que construir | Proponer dónde debería ir cada cosa es el frente siguiente, y necesita la capacidad que todavía no existe |

### UB-14 — por qué la lista todavía no se puede borrar

**Lo que se midió en el código el 2026-12-17**, antes de tocar nada: las dos vistas **no dibujan el mismo
universo**, así que no son dos dibujos del mismo hecho.

| | El croquis | La lista «Pasillo A…K» |
|---|---|---|
| Qué dibuja | las **piezas** acomodadas (o la propuesta) | **todas** las ubicaciones, cuelguen o no de una pieza |
| Las ubicaciones que no cuelgan de ninguna pieza | **no las dibuja** (sólo las cuenta en un aviso) | sí |
| Teclado | **no tenía** | sí: flechas, Inicio y Fin |

Borrarla hoy habría hecho dos cosas que la pantalla no puede permitirse: **dejar el Mapa sin teclado** —el
croquis era de mouse, y así estaba escrito en el propio código desde el 7 de diciembre— y **esconder las
ubicaciones que todavía no están en ninguna pieza**, que es justo lo que el croquis no sabe dibujar.

**Lo que se hizo hoy, que es el primer paso y no pierde nada:** el croquis ya se recorre con las flechas,
Inicio y Fin, con su propio orden —el del dibujo, no el alfabético de la rejilla— y entrando una sola vez
con el tabulador. Era una **deuda con nombre** desde `[UB.CR.3.11]`, anotada ahí mismo como atada a esta
decisión. La cuenta se probó aparte de la pantalla, con dos pruebas negativas que dieron rojo al romperla a
propósito.

**Lo que se vio en prod el 2026-12-17**, ya con el teclado desplegado, recorriendo el croquis de **La
Piedad Abastos** en `megadulcessuite.com` con un navegador dirigido paso a paso:

- **El teclado hace lo que promete.** El tabulador entra al croquis en una sola parada; los **14**
  movimientos de flecha, Inicio y Fin coinciden con la posición real de cada rack —se contrastó el orden
  del foco contra las **coordenadas** de cada botón en la pantalla, no contra el orden del DOM, que es
  justo lo que podría estar mal sin que se note—; `Enter` abre el rack y hace **lo mismo que el clic** en
  las dos caras probadas; y `PageDown`, que no debe mover, no mueve.
- **El croquis dibuja muchos menos racks que la lista.** Medido en los **9 almacenes del selector y las
  dos zonas**: quedan fuera **126 de 272 racks, el 46 %**.

| Almacén | Zona | Croquis | Lista | Sin dibujar |
|---|---|---:|---:|---:|
| La Piedad Abastos | Tienda | 12 | 80 | **68** (85 %) |
| La Piedad Abastos | Bodega | 8 | 36 | **28** (78 %) |
| Padre Hidalgo | Tienda | 66 | 90 | **24** (27 %) |
| Padre Hidalgo | Bodega | 0 | 2 | **2** (100 %) |
| Yurécuaro | Tienda | 46 | 50 | **4** (8 %) |
| CEDIS y los otros 4 | ambas | — | — | 0 (no tienen ubicaciones) |
| **Total** | | | **272** | **126 (46 %)** |

**La causa, leída de la respuesta de la API y no deducida:** el croquis dibuja **piezas** (muebles), y esas
piezas no existen. La Piedad Abastos devuelve **una sola** —el anaquel del pasillo A— mientras sus
ubicaciones viven en los pasillos A a G. **El croquis dibuja todo lo que tiene.** Y conviene decirlo con
todas las letras: **la lista no duplica al croquis, lo contiene.**

⭐ **Padre Hidalgo, el único acomodado a mano, también tiene el hueco** (24 de 90), y por una segunda
causa: muebles que **existen pero se quedaron cortos** —el pasillo C dice 18 racks y las ubicaciones
llegan al 22; tres cabeceras dicen 2 y llegan a 9, 4 y 6—. O sea que no se arregla acomodando.

⚠️ **Lo que esa medición no dice, y no se pinta como cierto:**

1. Se recorrió como `superoot` (**SUPERADMIN**), no con el rol de un almacenista.
2. ✅ **Resuelto el mismo día:** el «croquis pasó de 12 racks a 8 sin tocar nada» que quedó declarado y sin
   explicar **no era inestabilidad**: eran **dos zonas distintas** del mismo almacén —Tienda dibuja 12 y
   Bodega 8—, y al recargar, la pantalla elige sola la zona que tiene ubicaciones. ⭐ **Una cifra de esta
   pantalla sin decir su zona no significa nada**, y la primera versión de este renglón la publicó sin
   decirla.
3. La cifra que este ítem traía —«160 dibujados, 98 distintos ⇒ 62 dos veces»— **no se reemplaza**: puede
   estar contando otro almacén u otro universo (celdas contra racks). Las dos se arbitran contando los dos
   universos **en el mismo almacén y en el mismo instante**, y eso es lo primero del paso 2.

⛔⛔ **Y una afirmación mía que resultó FALSA, retirada antes de que nadie construyera sobre ella.** Al
medir dije que *«la pantalla tampoco dice que no está dibujando 68 de sus 80 racks»* y que *«el botón para
arreglarlo sólo aparece cuando la zona no tiene ninguna pieza, así que no hay forma de apretarlo»*. **Las
dos cosas son falsas desde `[UB.PL.13]`** (`b56ffe1e4`), que ya está en prod. La pantalla **sí** lo declara
y **sí** ofrece la acción, medido el 2026-12-17 en La Piedad Abastos:

| Zona | Lo que dice la pantalla | Acción que ofrece |
|---|---|---|
| Bodega | «**65** ubicaciones de A, B, C, D, E y F no están en ninguna pieza: el croquis no las dibuja.» | **Recoger las que faltan** |
| Tienda | «**252** ubicaciones de A, B, C, D, E, F y G no están en ninguna pieza: el croquis no las dibuja.» | **Recoger las que faltan** |

⭐ **Por qué lo afirmé mal, que es lo que hay que no repetir:** medí con la ventana a **768 px de alto** y
el aviso vive **debajo del croquis**. El recorte del instrumento decidió la respuesta — y «no lo dice» se
publicó como un hecho cuando lo único cierto era «no lo vi». Un croquis que no entra en la ventana no es
una pantalla que calla. *(Y la cuenta de la pantalla está en **ubicaciones**, la de arriba en **racks**:
dos unidades del mismo hueco, ninguna equivocada.)*

**Entonces el paso 2 ya no tiene trabajo de código, y queda una sola cosa, que no es de quien construye:**
apretar **«Recoger las que faltan»** —o `derivar()`, `[UB.PL.2]`, que es lo mismo por la API— en los
almacenes donde falta. Crea una pieza por zona y pasillo leyendo las ubicaciones que ya existen, **no crea
ni borra ninguna ubicación**, no toca asignaciones, es idempotente y además pone al día el mueble que se
quedó corto (`[UB.PL.13]`). Escribe en almacenes vivos y cuelga el `fixture_id` que el inventario lee:
**cuándo, en cuáles y con qué ensayo lo decide Edgar.**

**Lo que falta para poder borrar la lista**, que es otra cosa y sigue abierta: que no quede ninguna
ubicación sin pieza —o sea, que alguien apriete ese botón donde haga falta— o que el croquis las dibuje
igual. Hasta entonces la lista se queda, y el ítem `[UB.PL.23]` lo dice con su métrica de cierre.

### UB-22 — lo que queda de la superficie de pasillos

1. **`bin-location.service.ts` todavía consulta `commercial.warehouse_aisles`** para validar el pasillo al
   dar de alta una ubicación. Es la última lectura viva del catálogo muerto.
2. **Un comentario que miente** en las pestañas de almacén: dice que la ruta de Pasillos «sigue para quien
   la tenga guardada», y la ruta ya no existe.
3. **La tabla en la base**: ⚠️ **NO MEDIDO**. No se pudo consultar producción en esta sesión.

⛔ **Y una advertencia que cambia el alcance:** `aisle_id` significa **dos cosas distintas** en el código.
Una es el pasillo del catálogo muerto; la otra es **el anaquel del conteo de inventario**, que está vivo y
lo usan el reparto de anaqueles, el mapa del folio y el cierre de rack. Retirar «lo de pasillos» por el
nombre de la columna rompería el inventario. Por eso esto **no se tocó hoy**: toca el 13+13, que es lo más
delicado del repo, y cualquier cambio ahí va con su propia rebanada y fuera de veda.

---

## Bloque D · Ya contestadas por una medición: se cierran, no se firman

| La pregunta que estaba abierta | Lo que midió la respuesta |
|---|---|
| **¿Par e impar son los dos lados del mismo pasillo?** (modelo espacial D7 · cómo debe verse D7) | **Sí.** Medido el 2026-12-17: de las 35 caras del croquis, **13 dicen «nones», 13 dicen «pares» y 9 dicen «todos»** (las cabeceras, que tienen una sola cara). Nones y pares son las dos caras del mismo rack, espalda con espalda. Ya está en el dato: no hay nada que capturar del lado de los racks |
| **¿Se abre el frente del croquis, con dueño y fecha?** (croquis D1) | **Ya está abierto.** Medido el 2026-12-16: 140 items `[UB.*]` en el tracker y 96 commits en 60 días. Lo que falta no es abrirlo: es el dueño y la fecha, que es **UB-10** |

---

## Cómo se firma

Contestá **UB-01 a UB-12** (las doce de los bloques A y B). Con eso se destraba:

- **UB-01 a UB-06** → se puede colocar el plano, y con el plano empieza el recorrido en 3D.
- **UB-07 a UB-12** → se pueden construir las tres rebanadas que no dependen del plano, y los diez items
  del planograma que están escritos desde el 2026-11-28 sin empezar.

El bloque C **no necesita respuesta**: avanza salvo que lo frenes. Recorrido entero el 2026-12-17; lo que
quedó abierto de él son **dos** cosas, las dos con su trabajo nombrado arriba: que el croquis dibuje las
ubicaciones que no cuelgan de una pieza (UB-14) y la última lectura del catálogo muerto de pasillos
(UB-22). Ninguna de las dos espera una firma tuya.

---

## De dónde vino cada una

| Anexo | Decisiones que aportó |
|---|---|
| [`FASE_UB_ANEXO_MODELO_ESPACIAL_2026-12-07.md`](FASE_UB_ANEXO_MODELO_ESPACIAL_2026-12-07.md) | UB-02, UB-03, UB-04, UB-07, y la cerrada de par/impar |
| [`FASE_UB_ANEXO_CROQUIS_COMO_DEBE_VERSE_2026-12-07.md`](FASE_UB_ANEXO_CROQUIS_COMO_DEBE_VERSE_2026-12-07.md) | repite UB-02 y UB-03, y la cerrada de par/impar |
| [`FASE_UB_ANEXO_CROQUIS_DEL_ALMACEN_2026-12-07.md`](FASE_UB_ANEXO_CROQUIS_DEL_ALMACEN_2026-12-07.md) | UB-10, UB-11, UB-17, UB-18, UB-23, y la cerrada del frente abierto |
| [`FASE_UB_ANEXO_EL_NIVEL_SE_VE_Y_SE_DESHACE_2026-12-07.md`](FASE_UB_ANEXO_EL_NIVEL_SE_VE_Y_SE_DESHACE_2026-12-07.md) | UB-08, UB-09, UB-10, UB-19, UB-20, UB-21, UB-22 |
| [`FASE_UB_ANEXO_PLANOGRAMA.md`](FASE_UB_ANEXO_PLANOGRAMA.md) | UB-05, UB-13, UB-14 |
| [`FASE_UB_ANEXO_RECORRIDO_3D_2026-12-16.md`](FASE_UB_ANEXO_RECORRIDO_3D_2026-12-16.md) | UB-06, UB-10, UB-11, UB-12, UB-15, UB-16 |

⚠️ **Los anexos conservan su numeración original**: esta hoja no los reescribe, los indexa. Cuando una
decisión se firme, se anota acá y en su anexo, con la fecha y lo que se decidió.
