-- Contrato entre el config y quien le habla por `hyprctl eval`/`dispatch` (AGS, scripts, logind):
-- cada `GiGiShell.x()` que se llama desde fuera tiene que existir al cargar hyprland.lua. Si se
-- renombra, la llamada falla dentro del compositor y el botón o el script no hacen nada.
local LS = io.popen -- el de verdad: T.nuevo() lo sustituye
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function llamadas()
  local nombres, total = {}, 0
  local raiz = "'" .. T.RAIZ
  local f = assert(LS("grep -rHoE --exclude=*.md --exclude-dir=node_modules --exclude-dir=@girs "
    .. "--exclude-dir=__pycache__ "
    .. "'GiGiShell\\.[a-z_]+|([vV]istaEnVivo)\\([\"`][a-z_]+' " .. raiz .. "/ags' " .. raiz .. "/hypr/scripts' "
    .. raiz .. "/system' " .. raiz .. "/inicializador' " .. raiz .. "/hypr/hypridle.conf'"))
  for linea in f:lines() do
    local fichero, resto = linea:match("^(.-):(.*)$")
    local nombre = resto:match("GiGiShell%.([%w_]+)") or resto:match("%([\"`]([%w_]+)")
    if nombre and not nombres[nombre] then nombres[nombre], total = fichero, total + 1 end
  end
  f:close()
  return nombres, total
end

T.caso("todo lo que se llama desde fuera existe", function()
  local nombres, total = llamadas()
  assert(total >= 15, "solo se han encontrado " .. total .. " llamadas")
  for _, seguro in ipairs({ "boton_apagado", "vista_en_vivo", "vista_en_vivo_limpiar", "anclar_pid" }) do
    assert(nombres[seguro], "la búsqueda ya no ve " .. seguro)
  end
  local m = T.nuevo()
  m.gigi("gpu-perfil", "integrada\n")
  dofile(T.RAIZ .. "/hypr/hyprland.lua")
  local faltan = {}
  for nombre, fichero in pairs(nombres) do
    if type(GiGiShell[nombre]) ~= "function" then faltan[#faltan + 1] = nombre .. " (" .. fichero .. ")" end
  end
  table.sort(faltan)
  T.igual(table.concat(faltan, ", "), "", "GiGiShell.x inexistentes")
end)

T.fin()
