# ICR · Anexo — Qué debe ver el supervisor de un inventario

> Pedido por Edgar el **2026-12-01**, durante la segunda simulación: *«la vista del supervisor no
> está bien del todo planteada… necesito que tú también me digas qué debe ver el supervisor (un
> análisis profundo de qué debe ver en pantalla)»*.
>
> Todas las cifras de este documento se midieron **ese día contra producción, en sólo lectura**,
> sobre el folio vivo `1e688403` (Yurécuaro). Lo que no se pudo medir se dice.

---

## 0. El resumen, para quien no va a leer el resto

La pantalla del supervisor hoy no está mal *decorada*: está **contestando la pregunta
equivocada**. Muestra el folio como un expediente —fase, equipo, jornadas, interrupciones,
renglones— cuando lo que el supervisor necesita durante el conteo es una sola cosa:

> **¿Puedo cerrar el folio? Y si no, qué falta, dónde está y quién lo está deteniendo.**

De los cuatro puntos que Edgar levantó, **tres se confirmaron midiendo y uno resultó peor de lo
que parecía**:

| Lo que dijo Edgar | Lo que se midió |
|---|---|
| «el equipo ya no se debería poder editar» | **La edición de equipos está rota desde que existe**: lee `commercial.warehouse_aisles`, que tiene **4 filas en toda la base y 0 en Yurécuaro**. Nunca funcionó en esta sucursal |
| «las discrepancias deberían calcular automáticamente» | Cierto. El cálculo es un botón (`POST :id/compute`), es idempotente y por renglón: **no hay razón para que sea manual** |
| «el botón de cancelar folio está muy a la mano» | Cierto, y se nota en los datos: **11 de los 13 folios que existen están cancelados** |
| «el equipo se debe dividir automáticamente» | **Ya se divide solo** — pero por otro mecanismo (la cola de anaqueles, `[ICR.M8b]`). Hay **dos** repartidores de trabajo y el que se ve en pantalla es el muerto |

---

## 1. El propósito, en una frase

La prueba de la frase (`diseno` §3a): si hace falta un «y», la pantalla contesta dos preguntas.

- **Durante el conteo** — *«¿va a tiempo, y hay alguien detenido?»*
- **Al terminar cada vuelta** — *«¿puedo avanzar de fase, y si no, qué falta?»*
- **Al final** — *«¿qué no cuadra, cuánto vale, y qué decido con cada diferencia?»*

Son tres actos distintos **del mismo folio en tres momentos**, no tres pantallas. Hoy la pantalla
muestra las piezas de los tres a la vez, todo el tiempo, con el mismo peso visual.

---

## 2. El estado real, medido hoy

Folio `1e688403` · Yurécuaro · ciego de doble vuelta · fase 1 · 250 renglones.

| Hecho | Cifra |
|---|---|
| Renglones con primera vuelta | **192 de 250** |
| Renglones con segunda vuelta | **0** |
| Renglones sin contar | **58** |
| Anaqueles cerrados / tomados / libres | **6 / 3 / 13** |
| Renglones contados que difieren del teórico | **163 de 192** |
| Discrepancias entre vuelta 1 y vuelta 2 | **0 — todavía no existen: falta la segunda vuelta** |
| Folios cancelados, histórico | **11 de 13** |
| Pasillos en `warehouse_aisles` (lo que lee «Equipos») | **4 en toda la base · 0 en Yurécuaro** |
| Anaqueles reales en `v_warehouse_racks` (lo que usa la cola) | **56 en Yurécuaro** |

⭐ **Dos de esas cifras, juntas, son el hallazgo:** la pantalla ofrece «Equipos por pasillo» sobre
un catálogo de **0 filas** mientras el trabajo real se reparte por **56 anaqueles** que el
supervisor no ve en ningún lado.

⛔ **Y una advertencia sobre el 163 de 192:** ésa **no** es la lista de diferencias del inventario.
Es la primera vuelta de un conteo ciego; la diferencia sólo existe cuando las dos vueltas
coinciden entre sí y discrepan del teórico. Publicar ese número hoy, en cualquier pantalla,
sería publicar un faltante que todavía no se sabe si existe.

---

## 3. Qué debe ver el supervisor, en orden

### Nivel 0 — lo que define el estado, sin un clic

Cuatro cosas, y en este orden:

1. **El veredicto de la fase.** No «Fase 1 · 76 % cubierto», sino la frase que decide:
   *«Fase 1: faltan 58 productos en 3 anaqueles. No se puede avanzar.»* El porcentaje es el
   dato; la frase es la respuesta (regla Q.1 y Q.2 de `DESIGN.md`).
2. **Dónde está lo que falta**, por anaquel, con el nombre del anaquel y cuántos le faltan.
   Hoy el supervisor ve un total global y tiene que adivinar dónde buscar. El servidor ya lo
   sabe: la cola de anaqueles tiene el estado de los 56.
3. **Quién está contando y quién se detuvo.** Tres personas, el anaquel que tiene cada una y
   **hace cuánto que no captura**. Un contador parado 20 minutos es el problema más caro de un
   inventario y hoy no se ve: hay una sección de «interrupciones», pero cuenta salidas de la
   app, no silencios.
4. **El ritmo contra lo que falta.** Capturas por hora de la última media hora, y a ese ritmo
   cuánto falta para terminar la fase. Es la única cifra que permite decidir *«mando a alguien
   más»* antes de que sea tarde.

### Nivel 1 — a un clic, desde el número que lo denuncia

- El anaquel → sus productos sin contar (`Q.4`: el número lleva a su lugar de arreglo).
- La persona → sus capturas, su ritmo, sus silencios.
- La fase → los renglones que la bloquean.

### Nivel 2 — sólo cuando el folio está en reconciliación

Las discrepancias, con su valor en dinero, ordenadas por **cuánto cuesta cada una** y no por SKU.
Antes de ese momento **no se muestran**, porque antes de ese momento no existen.

---

## 4. Qué NO debe estar en la pantalla principal

| Pieza de hoy | Decisión | Por qué |
|---|---|---|
| **Editar el equipo** (asignar contadores/supervisores) | **Sale.** Se decide al abrir el folio | Durante el conteo es una decisión que ya se tomó, y editarla a media vuelta cambia quién puede ver qué |
| **«Equipos por pasillo»** | **Se retira el mecanismo entero** | Lee un catálogo de 0 filas; su trabajo lo hace la cola de anaqueles. Dos repartidores para un reparto (ADR-056) |
| **«Calcular discrepancias»** (botón) | **Sale el botón**, queda el resultado | Un cálculo idempotente que el sistema puede hacer solo no es una decisión de nadie |
| **«Cancelar folio»** | **Sale de la barra principal** | 11 de 13 folios cancelados. Vive en un menú de «…» con confirmación escribiendo el folio |
| **Jornadas del personal** (tabla) | A nivel 1, detrás de la persona | Es historia; durante el conteo no decide nada |
| **Línea de tiempo de interrupciones** | A nivel 1 | Lo que decide es «quién está detenido AHORA», no la lista de salidas |
| **«Reconciliar»** | Sólo visible cuando el folio puede reconciliarse | Hoy se ve verde y prominente durante el conteo: es la acción irreversible compitiendo con la de todos los días |

Medido: la pantalla tiene **14 botones** y **nueve regiones** con cabecera propia. El trabajo
—qué falta y quién está detenido— no es ninguna de las nueve.

---

## 5. Lo que debe pasar solo (y hoy no pasa)

> Edgar, 2026-12-01: *«todo trabajo posible que se optimice se pueda hacer de esta forma»*.

1. **El reparto del trabajo.** Ya es automático por anaquel (`[ICR.M8b]`): la persona entra y el
   sistema le entrega el siguiente anaquel libre en orden de recorrido, bloqueado para ella. Lo
   que falta no es repartir: es **que el supervisor lo vea**. El tablero de la cola existe
   (`GET :id/rack/board`) y la pantalla del supervisor no lo usa.
2. **El reparto entre supervisores.** Cuando hay más de un supervisor, los 56 anaqueles se
   reparten por tramos de recorrido, uno por supervisor, al abrir el folio. Es la misma regla de
   la cola, aplicada un nivel arriba. Hoy no existe.
3. **Las discrepancias.** El estado de un renglón (`counted` / `discrepancy` / `resolved`) se
   decide con tres números que ya están en la fila. Se calcula **cuando entra la captura que lo
   completa**, no cuando alguien aprieta un botón. El botón queda como «recalcular todo», o
   desaparece.
4. **El avance de fase.** Cuando la cobertura de la vuelta llega al 100 %, el sistema lo
   **propone** con un aviso grande. No lo hace solo —abrir la segunda vuelta es una decisión de
   operación, hay gente en piso— pero tampoco espera a que alguien se dé cuenta.

---

## 6. Lo que la interfaz NO puede resolver

- **El teórico de los renglones nacidos como sobrante.** Se corrigió en `[ICR.M45]`, pero los
  renglones del folio vivo que nacieron antes **siguen con teórico falso**. Ninguna pantalla
  puede arreglar eso: es una corrección de datos, y hay que decidir si se corre sobre el folio
  en curso o se asume para este inventario.
- **Que un conteo ciego valga.** Depende de que quien cuenta no vea el esperado. Eso se cerró
  por el lado del servidor (`[ICR.M52]`), no por el de la pantalla.
- **Cuántas personas hacen falta.** 2,118 productos en un día con tres personas es una decisión
  de operación. La pantalla puede decir el ritmo; no puede decidir el equipo.

---

## 7. El orden propuesto

| # | Qué | Por qué primero |
|---|---|---|
| 1 | Discrepancias automáticas al capturar | Quita un botón y una pregunta; es la más barata |
| 2 | «Cancelar folio» fuera de la barra, con confirmación por folio | 11 de 13 cancelados |
| 3 | El tablero de anaqueles en la pantalla del supervisor | Es el trabajo, y ya existe el endpoint |
| 4 | Quién está detenido (silencio, no salidas de la app) | El problema más caro, hoy invisible |
| 5 | Retirar «Equipos por pasillo» y su servicio | Código vivo sobre una tabla muerta |
| 6 | Reparto de anaqueles entre supervisores | Sólo tiene sentido con 3 y 4 hechos |

---

*Las decisiones de alcance (qué entra a este inventario y qué queda para el siguiente) son de
Edgar. Este documento dice qué se midió y qué se propone, no qué se aprobó.*
