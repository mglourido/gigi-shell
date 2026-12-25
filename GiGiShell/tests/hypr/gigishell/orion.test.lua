-- SUPER+ALT+Espacio: respeta el ajuste `orion` sin recargar y nunca queda mudo.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

T.caso("solo un false explícito lo apaga, leído en cada pulsación", function()
  local m = T.nuevo()
  m.cargar("orion")
  for _, paso in ipairs({ { nil, 1 }, { '{"orion":false}', 0 }, { '{"orion":true}', 1 },
                          { "{}", 1 }, { "{rota", 1 }, { "5", 1 } }) do
    if paso[1] then m.prefs(paso[1]) end
    m.olvidar()
    GiGiShell.toggle_orion()
    T.igual(#m.ordenes, paso[2], tostring(paso[1]))
  end
end)

T.fin()
