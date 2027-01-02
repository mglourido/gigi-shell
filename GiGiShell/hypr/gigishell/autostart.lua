-- Arranque escalonado de Hyprland. Tiempos, motivos y excepciones:
-- docs/hyprland-modulos/config-lua/README.md#arranque-escalonado.
-- Mantén los retardos aquí: los interruptores de AGS relanzan algunos scripts en caliente.
-- Usa `sleep`, no `hl.timer`: un `hyprctl reload` cancela los timers pendientes.

local util = require("gigishell.util")

hl.on("hyprland.start", function()

  -- ── t=0 · lo que se ve, o lo que no puede perder eventos ───────────────────

  hl.exec_cmd("gsettings set org.gnome.desktop.interface color-scheme 'prefer-dark'")
  hl.exec_cmd("gsettings set org.gnome.desktop.interface icon-theme 'Tela-circle-grey'")

  -- El fondo predeterminado queda bajo la transición de inicio; conserva la caché
  -- de awww para que reconectar un monitor reponga el fondo.
  hl.exec_cmd("awww clear-cache; exec awww-daemon")
  hl.exec_cmd(util.script_hypr("wallpaper.sh"))

  -- `ags quit` puede quedarse esperando IPC; `timeout` lo acota. Si AGS sigue vivo,
  -- `pkill` lo retira antes de ejecutar el cliente `ags run`. Solo espera tras una señal.
  -- Compila primero la hoja de caché y fija MALLOC_ARENA_MAX antes de crear AGS.
  local arenas = tonumber(util.prefs().limiteArenasMemoria) or 9
  local tope = arenas >= 1 and arenas < 9 and ("MALLOC_ARENA_MAX=%d "):format(math.floor(arenas)) or ""
  hl.exec_cmd(util.en_xdg("ags/scripts/compilar-css.sh")
    .. [[; timeout 2 ags quit 2>/dev/null; pkill -f "ags\.js$" 2>/dev/null && sleep 0.3; ]]
    .. util.en_xdg("inicializador/desactivar-ahorro.sh") .. "; " .. tope
    .. "bash " .. util.en_xdg("ags/scripts/arrancar.sh"))

  hl.exec_cmd(util.script_hypr("hypridle.sh"))
  -- El inhibidor debe instalarse antes de que logind pueda actuar sobre la tapa.
  hl.exec_cmd(util.script_hypr("tapa-inhibidor.sh"))
  hl.exec_cmd(util.en_xdg("inicializador/init.sh"))
  hl.exec_cmd("/usr/lib/hyprpolkitagent/hyprpolkitagent")
  -- Limpia antes de iniciar la persistencia, para que no vuelva a guardar estado heredado.
  hl.exec_cmd(util.script_hypr("limpiar-portapapeles.sh") .. " al-iniciar; "
    .. util.script_hypr("clipboard-history.sh") .. " persistir; "
    .. util.script_hypr("clipboard-history.sh") .. " start")
  hl.exec_cmd("~/.local/bin/gigishell-eventd")
  hl.exec_cmd("sleep 0.5 && " .. util.script_hypr("updates-monitor.sh"))

  -- ── t=1..3,5 · monitores dirigidos por eventos ────────────────────────────
  hl.exec_cmd("sleep 1 && " .. util.script_hypr("bt-monitor.sh"))
  hl.exec_cmd("sleep 1.5 && " .. util.script_hypr("usb-monitor.sh"))
  hl.exec_cmd("sleep 2 && " .. util.script_hypr("wifi-monitor.sh"))
  hl.exec_cmd("sleep 2.5 && " .. util.script_hypr("screencast-monitor.sh"))
  hl.exec_cmd("sleep 3 && " .. util.script_hypr("camara-monitor.sh"))

  hl.exec_cmd("sleep 3.5 && " .. util.en_xdg("inicializador/apps-inicio.sh"))

  -- ── t=4..5,5 · sondeos de estado del PC ───────────────────────────────────
  hl.exec_cmd("sleep 4 && " .. util.script_hypr("ram-monitor.sh"))
  hl.exec_cmd("sleep 4.5 && " .. util.script_hypr("temp-monitor.sh"))
  hl.exec_cmd("sleep 4.8 && " .. util.script_hypr("battery-monitor.sh"))
  hl.exec_cmd("sleep 5.5 && " .. util.script_hypr("disk-monitor.sh"))

  -- ── t=3..8 · lo caro ───────────────────────────────────────────────────────
  hl.exec_cmd(util.script_hypr("esperar-arranque.sh") .. " 3 8; " .. util.script_hypr("boot-healthcheck.sh"))

  hl.exec_cmd("sleep 10 && " .. util.script_hypr("actualizar-firmas.sh") .. " --auto")

  -- ── t=15 · autolimpieza de disco ──────────────────────────────────────────
  hl.exec_cmd("sleep 15 && " .. util.script_hypr("limpieza-arranque.sh"))

end)
