-- display.json (Ajustes > Pantalla) convertido en reglas de monitor.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function reglas(json)
  local m = T.nuevo()
  if json then m.gigi("display.json", json) end
  m.cargar("pantalla")
  table.sort(m.monitores_cfg, function(a, b) return a.output < b.output end)
  return m.monitores_cfg
end

T.caso("un monitor completo: sin la Hz, por descripción y sin vrr", function()
  T.igual(reglas([[{"monitors":{"Acme Visor 1":{"mode":"2560x1440@143.97Hz","position":"0x0",
    "scale":1.25,"transform":0,"bitdepth":10,"cm":"srgb","sdrBrightness":1.1,"sdrSaturation":1.05,
    "mirrorOf":"none","vrr":1}}}]]), { {
    output = "desc:Acme Visor 1", mode = "2560x1440@143.97", position = "0x0", scale = "1.25",
    transform = 0, bitdepth = 10, cm = "srgb", sdrbrightness = 1.1, sdrsaturation = 1.05 } })
end)

T.caso("campos ausentes o de otro tipo se quedan en automático", function()
  T.igual(reglas([[{"monitors":{"Acme A":{},"Acme B":{"mode":5,"position":"","scale":"2",
    "transform":"1","bitdepth":null,"cm":"","mirrorOf":""},"Acme C":{"scale":1.0,"mirrorOf":"DP-1"}}}]]), {
    { output = "desc:Acme A", mode = "preferred", position = "auto", scale = "auto" },
    { output = "desc:Acme B", mode = "preferred", position = "auto", scale = "auto" },
    { output = "desc:Acme C", mode = "preferred", position = "auto", scale = "1", mirror = "DP-1" },
  })
end)

T.caso("desactivado solo manda disabled; entradas que no son de monitor se saltan", function()
  T.igual(reglas('{"monitors":{"Acme":{"enabled":false,"mode":"1x1@1Hz"},"":{},"Otra":7}}'),
    { { output = "desc:Acme", disabled = true } })
end)

T.caso("sin fichero, corrupto o sin monitores no se añade ninguna regla", function()
  for _, json in ipairs({ false, "{", "{}", '{"monitors":null}', '{"monitors":"x"}' }) do
    T.igual(reglas(json or nil), {}, tostring(json))
  end
end)

T.fin()
