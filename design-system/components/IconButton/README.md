Botones circulares de solo ícono y avatares: Icon button (44px), Back button (32px), Avatar (44px) y Member avatar (32px).

## Cuándo usarlo
- **Icon button**: acciones frecuentes sin texto (notificaciones, compartir). Fondo `surface-pill`, ícono `icon-default` de 24px.
- **Badge**: conteo sobre el icon button, `action-badge` con número en `micro-bold` y `text-inverse`.
- **Back button**: volver, siempre a la izquierda de la top bar. Fondo `surface-avatar`, flecha de 20px.
- **Avatar**: usuario actual en el header (`surface-pill`).
- **Member avatar**: miembros del hogar en filas y listas (`surface-member` con ícono `icon-inverse` de 16px).

## Lo que aporta quien lo usa
- El ícono (Lucide) y un `aria-label` que diga la acción.
- El número del badge; ocúltalo cuando sea 0.

## No hacer
- El Back button mide 32px, pero su zona táctil debe ser de 44 × 44.
