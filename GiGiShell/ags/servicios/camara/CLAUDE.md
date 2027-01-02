# CLAUDE.md — Cámara

Parte de la guía de `ags/` (mapa de áreas en [`ags/CLAUDE.md`](../../CLAUDE.md)). Aquí: controles V4L2, uso de la cámara y bloqueo.

- `servicios/camara/` + `modulos/ajustes-rapidos` (tile y `QsCamaraMenu`), `modulos/ajustes/camara/` y
  `modulos/barra/indicadores/sistema/Camara.tsx` — **la cámara**. Toda la parte de sistema vive en el
  servicio; las vistas delegan en él enumeración, controles y persistencia. El contrato de
  V4L2, detección de uso y killswitch está en la sección «Cámara» de
  [`docs/hyprland-modulos/camara/README.md`](../../../docs/hyprland-modulos/camara/README.md).

**`v4l2-ctl --set-ctrl` es todo o nada ante un nombre desconocido:** filtra los controles por los nombres que publica el aparato antes de restaurar.
