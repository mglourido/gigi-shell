-- Al terminar el arranque, sigue ventanas nuevas y lleva al escritorio de las apps abiertas.
-- Ventana de observación y compactación: docs/hyprland-modulos/inicio/escaner-apps.md.

local util = require("gigishell.util")

local function destinos(nuevas)
  -- Escritorios (normales, únicos, ordenados) de las apuntadas que SIGUEN
  -- abiertas. Se re-resuelve tras compactar porque la compactación renumera:
  -- un id leído antes ya no valdría.
  local apuntadas = {}
  for _, addr in ipairs(nuevas) do apuntadas[addr] = true end
  local vistos, ids = {}, {}
  for _, v in ipairs(hl.get_windows()) do
    local ws = v.workspace
    if apuntadas[v.address] and ws and ws.id > 0 and not vistos[ws.id] then
      vistos[ws.id] = true
      ids[#ids + 1] = ws.id
    end
  end
  table.sort(ids)
  return ids
end

local function decidir(nuevas)
  if #nuevas == 0 then return end
  local ws = destinos(nuevas)
  if #ws == 0 then return end

  if #ws > 1 then
    -- compactar() es síncrono (Lua nativo): la re-resolución va justo después,
    -- sin timers de por medio.
    if GiGiShell.compactar then GiGiShell.compactar() end
    ws = destinos(nuevas)
    if #ws == 0 then return end
  end

  local activo = hl.get_active_workspace()
  if not activo then return end

  -- El más cercano al activo; a igual distancia gana el id menor (la lista va
  -- ordenada y solo se cambia con una mejora estricta).
  local destino = ws[1]
  local mejor = math.abs(destino - activo.id)
  for _, id in ipairs(ws) do
    local d = math.abs(id - activo.id)
    if d < mejor then
      mejor, destino = d, id
    end
  end

  if destino ~= activo.id then
    hl.dispatch(hl.dsp.focus({ workspace = destino }))
  end
end

hl.on("hyprland.start", function()
  local sub
  local ok, err = pcall(function()
    -- Preferencia: comparación estricta con true — ausente = desactivado.
    if util.prefs().escanerAppsInicio ~= true then return end

    local segs = tonumber(os.getenv("GIGISHELL_ESCANER_SEGS") or "") or 30

    -- Línea base: lo que ya está abierto en el arranque no cuenta.
    local conocidas = {}
    for _, v in ipairs(hl.get_windows()) do
      conocidas[v.address] = true
    end

    local nuevas = {}
    sub = hl.on("window.open", function(ventana)
      -- Callback verificado en la anidada: recibe la HL.Window recién abierta.
      local addr = ventana and ventana.address
      if addr and not conocidas[addr] then
        conocidas[addr] = true
        nuevas[#nuevas + 1] = addr
      end
    end)

    hl.timer(function()
      -- El .sh moría a los 30 s; el equivalente aquí es dejar de escuchar.
      pcall(function() sub:remove() end)
      local ok_decidir, err_decidir = pcall(decidir, nuevas)
      if not ok_decidir then
        pcall(util.notificar, "escaner-apps: " .. tostring(err_decidir):sub(1, 200))
      end
    end, { timeout = segs * 1000, type = "oneshot" })
  end)

  if not ok then
    if sub then pcall(function() sub:remove() end) end
    -- La preferencia, los clientes o la creación del temporizador pueden fallar
    -- durante el arranque de Hyprland; el fallo no debe tumbar los otros módulos.
    pcall(util.notificar, "escaner-apps: " .. tostring(err):sub(1, 200))
  end
end)
