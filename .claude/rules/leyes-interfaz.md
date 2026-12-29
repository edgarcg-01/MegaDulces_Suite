---
paths:
  - "apps/view/src/**"
  - "apps/portal/src/**"
  - "apps/vendor/src/**"
  - "libs/ui-web/**"
  - "libs/design-tokens/**"
  - "libs/*/src/**/*.component.ts"
  - "libs/*/src/**/*.component.html"
---

> Se carga sola al tocar una interfaz, junto con [`diseno`](diseno.md). Vivían en `CLAUDE.md` hasta el 2026-12-24
> (ADR-138). ⛔ Los números no cambian y la cifra de una ley no se borra: es lo que impide racionalizarla.
> ✅ la frena un candado · ◐ en parte · ⬜ todavía es intención, se cumple a mano y se declara.

# Leyes 11 a 14 — interfaz

La ley de diseño es [`ESTANDAR_DE_INTERFACES.md`](../../docs/ESTANDAR_DE_INTERFACES.md).

11. **Cada pantalla es de un tipo y cierra un acto para un papel**: muestra primero lo que espera su decisión, con
    una sola acción primaria y la densidad de su equipo. — *El paso detenido de Pagos aparecía en tercer lugar.* ◐
12. **Toda cifra se recorre hasta su documento, y ningún rótulo dice algo distinto de lo que muestra.** Lo no medido
    se declara (`unknown`, `measured: false`, «NO MEDIDO»), nunca se pinta como cero ni como verde. — *Un libro
    decía 248 movimientos y pintaba 100.* ◐ `check:cifra`
13. **Ninguna acción pierde ni duplica trabajo**: se puede deshacer, lo irreversible se confirma, el doble clic no
    repite y lo que el sistema ya sabe no se pide. — *Pagos pedía 30 clics donde bastaban 6.* ⬜
14. **Toda pantalla se arma con las piezas del sistema**, que el agente consulta y el lint hace cumplir: cada tipo de
    pantalla es una plantilla con todos sus estados. — *203 pantallas no distinguían cargando, vacío y error.* ◐ `check:pantalla`

Antes de generar una pantalla: las cinco preguntas por escrito, [`REGLAS_DE_INTERFAZ.md`](../../docs/REGLAS_DE_INTERFAZ.md)
y [`VOCABULARIO_DE_PANTALLA.md`](../../docs/VOCABULARIO_DE_PANTALLA.md) enteras, y su tipo en
[`TIPOS_DE_PANTALLA.md`](../../docs/TIPOS_DE_PANTALLA.md).
