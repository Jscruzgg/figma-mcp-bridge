Familia de filas de lista: Settings row, Member / Balance row, Expense row y Activity item.

## Variantes
- **Settings row**: sin fondo, padding vertical `space-3`, ícono 24 + label `body-lg` + valor `caption` en `text-secondary` + chevron 20 en `icon-muted`.
- **Member / Balance row**: tarjeta `surface-card`, `radius-xl`, padding 8 × 12; Member avatar + nombre `body-lg-medium` + monto `body-lg-bold` (`text-negative` si es deuda, `text-positive` si es a favor) o acciones circulares de 40px en `surface-avatar`.
- **Expense row**: tarjeta con un tile de 54px a la izquierda en el color `category-*` del gasto; título `body-lg-medium`, "Paid by" en `caption-medium`, monto `body-lg-bold`.
- **Activity item**: ícono en círculo de 36px (`surface-pill`), título `body-lg-medium`, descripción `caption` y hora `caption` en `text-tertiary`.

## Reglas
- Gap `space-3` entre elementos de la fila y entre filas.
- Nunca separes filas con líneas: usa el gap o tarjetas.
