-- Las animaciones del escritorio: cargan enteras y respetan lo que otros dan por hecho de ellas.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function cargar()
  local m = T.nuevo()
  local curvas, hojas = { default = true }, {}
  m.hl.curve = function(nombre, t)
    T.igual({ t.type, #t.points, #t.points[1], #t.points[2] }, { "bezier", 2, 2, 2 }, "curva " .. nombre)
    for _, p in ipairs(t.points) do
      assert(p[1] >= 0 and p[1] <= 1, "curva " .. nombre .. ": la X fuera de 0..1 retrocede en el tiempo")
    end
    curvas[nombre] = true
  end
  m.hl.animation = function(t)
    assert(not hojas[t.leaf], "animación repetida: " .. t.leaf)
    assert(curvas[t.bezier], t.leaf .. " usa una curva que no está definida: " .. tostring(t.bezier))
    assert(t.speed > 0 and t.enabled ~= nil, t.leaf)
    hojas[t.leaf] = t
  end
  m.cargar("animaciones")
  return m, hojas
end

T.caso("están activadas y cada una usa una curva ya definida", function()
  local m, hojas = cargar()
  T.igual(m.opciones["animations.enabled"], true)
  for _, hoja in ipairs({ "global", "windows", "windowsIn", "windowsOut", "layers", "layersIn",
                          "layersOut", "fade", "workspaces" }) do
    assert(hojas[hoja], "falta " .. hoja)
  end
end)

T.caso("el blur fuerte no vuelve antes de que se desvanezca la capa que lo tapaba", function()
  local m, hojas = cargar()
  m.hl.config({ decoration = { blur = { size = 6, passes = 3 } } })
  m.cargar("blur-suave")
  GiGiShell.blur_suave("ajustes", true)
  GiGiShell.blur_suave("ajustes", false)
  local espera = assert(m.timers[#m.timers], "sin temporizador de reposición").timeout
  for _, hoja in ipairs({ "layersOut", "fadeLayersOut" }) do
    -- La velocidad de Hyprland son décimas de segundo.
    assert(espera >= hojas[hoja].speed * 100,
           hoja .. " dura " .. hojas[hoja].speed * 100 .. " ms y el blur vuelve a los " .. espera)
  end
end)

T.caso("la capa de las transiciones entre fondos no la anima Hyprland", function()
  local m = T.nuevo()
  m.cargar("reglas")
  local f = assert(io.open(T.RAIZ .. "/transicion-fondo/src/wayland.rs"))
  local espacio = assert(f:read("*a"):match('const ESPACIO: &str = "([^"]+)"'), "sin ESPACIO")
  f:close()
  local regla
  for _, r in ipairs(m.capas) do
    if r.match and r.match.namespace == espacio then regla = r end
  end
  assert(regla, "ninguna regla para " .. espacio)
  -- Con el fundido de Hyprland se vería un destello del fondo nuevo al empezar.
  T.igual(regla.animation, "none")
end)

T.fin()
