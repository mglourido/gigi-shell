-- Trae al escritorio actual la ventana single-instance de Steam que se volvió a solicitar.
-- Reglas de activación: docs/hyprland-modulos/ventanas/traer-steam.md.

local M = {}

-- Margen tras pulsar en el menú de una app de la bandeja: lo que puede tardar en
-- responder. Se compara el objeto para que un timer viejo no corte uno nuevo.
local MARGEN_BANDEJA_MS = 5000
local pedido_bandeja = nil

--- Lo llama AGS (modulos/barra/bandeja/BotonElementoBandeja.tsx) con `hyprctl eval`.
function GiGiShell.traer_pedido_bandeja()
  local pedido = {}
  pedido_bandeja = pedido
  hl.timer(function()
    if pedido_bandeja == pedido then pedido_bandeja = nil end
  end, { timeout = MARGEN_BANDEJA_MS, type = "oneshot" })
end

--- Escritorio donde dejar la ventana: nil si no es un sitio válido.
--- Los especiales (id <= 0, el scratchpad) quedan fuera, mismo criterio que
--- gigishell/ancla-escritorio.lua y compactar.lua: no son una posición donde
--- plantarle una ventana al usuario.
local function destino()
  local ws = hl.get_active_workspace()
  if not ws or ws.special or (ws.id or 0) <= 0 then return nil end
  return ws.id
end

-- Todo en pcall y fail-open hacia "no hacer nada": si la API devuelve nil o el
-- evento trae algo inesperado, el peor caso es que la ventana se quede donde
-- estaba — exactamente el comportamiento de antes de este módulo. Lo contrario,
-- mover una ventana equivocada, sí molestaría de verdad.
--
-- OJO al hacer cambios aquí: los callbacks de la API Lua tienen timeout de
-- 100 ms (ver hypr/CLAUDE.md). Los dispatch son inmediatos; no
-- metas nada que espere.
hl.on("window.urgent", function(ventana)
  pcall(function()
    -- El argumento del evento es la vía normal; get_urgent_window() es el
    -- respaldo por si esta versión no lo pasa. Sin ninguno de los dos no hay
    -- nada que mover.
    local w = ventana or hl.get_urgent_window()
    if not w then return end

    -- Desde 0.57 (#16205) _NET_WM_STATE_DEMANDS_ATTENTION también llega como
    -- urgent en X11: un chat que pide atención ya no significa "lo he pedido".
    -- Un pedido sale de la UI de Steam, con Steam enfocado, o del menú de una app
    -- en la bandeja, que no le da el foco y por eso lo avisa AGS. Si no es ninguno,
    -- la ventana se queda donde está y sigue marcada.
    if not pedido_bandeja then
      local activa = hl.get_active_window()
      if w.class ~= "steam" or not activa or activa.class ~= "steam" then return end
    end

    local aqui = destino()
    if not aqui then return end

    -- Un pedido trae una sola ventana: lo que pida atención después se queda.
    pedido_bandeja = nil

    local sel = "address:" .. tostring(w.address)

    -- Enfocar y ELEVAR son dos cosas distintas, y hace falta decir las dos.
    -- Enfocar una flotante NO la sube en el z-order: si ya había otra flotante
    -- solapada, la ventana llega enfocada pero TAPADA, y el usuario ve
    -- exactamente el mismo "no ha pasado nada" que este módulo venía a arreglar.
    -- Medido con dos ventanas flotantes idénticamente colocadas y grim sobre la
    -- zona solapada: tras focus() el píxel seguía siendo el de la ventana de
    -- arriba; solo tras bring_to_top() pasó a ser el de la traída.
    --
    -- bring_to_top NO admite selector y actúa sobre la activa: desde 0.57 pasarle
    -- argumentos es un error de runtime que además sale en pantalla (el factory
    -- devuelve nil y el hl.dispatch siguiente también protesta). Por eso el orden
    -- focus -> bring_to_top no es opcional.
    local function traer_al_frente()
      hl.dispatch(hl.dsp.focus({ window = sel }))
      hl.dispatch(hl.dsp.window.bring_to_top())
    end

    -- Ya está donde estás: no hay nada que mover, pero sí que elevar — este es
    -- justo el caso en el que estaba tapada por otra flotante.
    if w.workspace and w.workspace.id == aqui then
      traer_al_frente()
      return
    end

    hl.dispatch(hl.dsp.window.move({ workspace = aqui, window = sel, follow = false }))

    -- El move ya la deja enfocada (observado), pero eso es un efecto colateral,
    -- no una garantía de la API. Se enfoca explícitamente: llegados aquí la
    -- ventana YA está en tu escritorio, así que este focus no puede provocar
    -- ningún salto de vista — no reintroduce el parpadeo.
    traer_al_frente()
  end)
end)

return M
