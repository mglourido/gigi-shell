-- Reparte ventanas nuevas si el corte natural de dwindle las dejaría demasiado pequeñas.
-- Criterios, límites y arrastres: docs/hyprland-modulos/ventanas/reparto.md.

local util = require("gigishell.util")

-- smart_split y force_split son de gigishell/ventanas.lua, que los presta. Sin
-- él, en un escritorio que no se ve sencillamente no se interviene.
local retener_smart_split, force_split
do
  local ok, ventanas = pcall(require, "gigishell.ventanas")
  if ok and type(ventanas) == "table" and type(ventanas.retener_smart_split) == "function" then
    retener_smart_split, force_split = ventanas.retener_smart_split, ventanas.dwindle.force_split
  end
end

local ANCHO_MIN_DEFECTO = 480
local ALTO_MIN_DEFECTO  = 320
local ESPERA_LIMPIEZA   = 2000   -- ms; red por si `window.open` no llega nunca
local ESPERA_DROP       = 80     -- ms; que dwindle acabe de reinsertar tras soltar
local TOLERANCIA_DROP   = 16     -- px; por debajo de esto "no se ha movido" (ver abajo)

-- Intervención en curso, a la espera de su `window.open`. Solo puede haber una:
-- `preselect` es estado global del compositor, así que una segunda ventana que
-- se abra antes de que la primera se mapee ya le ha pisado el eje de todas
-- formas. Se descarta la vieja sin restaurar su foco, que lo estamos
-- reescribiendo justo ahora; smart_split sí se devuelve (`soltar`).
local pendiente = nil

local function descartar()
  if pendiente and pendiente.soltar then pendiente.soltar() end
  pendiente = nil
end

--- Ventanas en mosaico de un escritorio (ni flotantes ni ocultas), excluyendo
--- una address. Mismo recuento que gigishell/limite-ventanas.lua y que
--- `_hueco_en()` de scripts/anclaje.py: si cambias el criterio, cámbialo en los
--- tres o vuelven a tirar en direcciones distintas.
local function mosaico(ws_id, excluir)
  local out = {}
  local ok, lista = pcall(hl.get_workspace_windows, ws_id)
  if not ok or not lista then return out end
  for _, v in ipairs(lista) do
    if not v.floating and not v.hidden and v.address ~= excluir then
      out[#out + 1] = v
    end
  end
  return out
end

-- OJO: `at` y `size` son tablas {x=, y=}, NO arrays. Un v.size[1] devuelve nil
-- en silencio, el área sale 0 y toda comparación de tamaño pasa a ser cierta
-- (fue el primer fallo real al escribir esto: el módulo creía que todo cabía).
local function area(v) return (v.size.x or 0) * (v.size.y or 0) end

--- La peor mitad de `v`: partirlo por su lado CORTO, que deja la más achatada
--- de las dos formas posibles. Ver "cuándo se interviene" en la cabecera.
local function peor_mitad(v)
  local an, al = v.size.x or 0, v.size.y or 0
  if an <= al then return an / 2, al end
  return an, al / 2
end

--- La mitad que saldría de verdad si este módulo parte `v`: por su lado LARGO,
--- que es lo que deja las dos mitades lo más cuadradas posible.
local function mitad_larga(v)
  local an, al = v.size.x or 0, v.size.y or 0
  if an >= al then return an / 2, al end
  return an, al / 2
end

--- Distancia del cursor al rectángulo de `v`, AL CUADRADO (solo se compara, así
--- que la raíz sobra). 0 si el cursor está dentro.
local function distancia(v, cur)
  local x1, y1 = v.at.x or 0, v.at.y or 0
  local x2, y2 = x1 + (v.size.x or 0), y1 + (v.size.y or 0)
  local dx = math.max(x1 - cur.x, 0, cur.x - x2)
  local dy = math.max(y1 - cur.y, 0, cur.y - y2)
  return dx * dx + dy * dy
end

--- Dirección de `preselect`: el EJE sale del lado largo de `v` (para no dejar
--- tiras) y el LADO, de en qué mitad de `v` está el ratón — `preselect <dir>`
--- coloca la ventana nueva en ese lado, así que con el ratón a la izquierda la
--- nueva nace a la izquierda. Sin cursor legible se cae al lado por defecto de
--- dwindle (derecha / abajo).
local function direccion(v, cur)
  local an, al = v.size.x or 0, v.size.y or 0
  if an >= al then
    if not cur then return "right" end
    return cur.x < (v.at.x or 0) + an / 2 and "left" or "right"
  end
  if not cur then return "down" end
  return cur.y < (v.at.y or 0) + al / 2 and "up" or "down"
end

--- Deshace lo que quede pendiente: limpia el override de `preselect` y devuelve
--- el foco si la ventana nueva no se lo llevó. Un `preselect` sin consumir NO es
--- inocuo: se lo comería la SIGUIENTE ventana que abrieras (ver keybinds.lua).
local function cerrar(p)
  if p.soltar then return p.soltar() end
  pcall(function()
    hl.dispatch(hl.dsp.layout("preselect none"))
    if not p.enfocada or not p.previo then return end
    local activa = hl.get_active_window()
    -- Solo se restaura si el foco se quedó donde LO DEJAMOS nosotros: si la
    -- ventana nueva (o cualquier otra cosa) se lo llevó, devolverlo sería
    -- robárselo a quien toca.
    if not activa or activa.address ~= p.objetivo then return end
    local previo = hl.get_window("address:" .. p.previo)
    if previo then hl.dispatch(hl.dsp.focus({ window = previo })) end
  end)
end

--- Deja `p` a la espera de su `window.open`, con red por si la ventana no llega a
--- mapearse: lo que quede puesto lo heredaría la siguiente.
local function esperar(p)
  pendiente = p
  hl.timer(function()
    if pendiente == p then
      pendiente = nil
      cerrar(p)
    end
  end, { timeout = ESPERA_LIMPIEZA, type = "oneshot" })
end

--- Lo que hace de `preselect right` donde `preselect` no llega (ver la cabecera).
--- Devuelve cómo deshacerlo.
local function al_lado_sin_preselect()
  local soltar_smart = retener_smart_split()
  pcall(hl.config, { dwindle = { force_split = 2 } })
  return function()
    pcall(hl.config, { dwindle = { force_split = force_split } })
    soltar_smart()
  end
end

hl.on("window.open_early", function(ventana)
  -- `open_early` llega ANTES de colocar la ventana: es el único momento en el que
  -- aún se puede elegir el sitio sin cirugía.
  local ok, err = pcall(function()
    -- Lo apagado para una ventana no puede alcanzar a esta.
    if pendiente and pendiente.soltar then descartar() end
    if not ventana or ventana.floating then return end

    local ws = ventana.workspace
    if not ws or ws.special or ws.id <= 0 then return end

    local lista = mosaico(ws.id, ventana.address)
    if #lista == 0 then return end   -- primera del escritorio: no hay nada que partir

    -- SEGUNDA VENTANA: AL LADO, NUNCA DEBAJO. Ver la sección de la cabecera.
    -- Va ANTES del listón de los mínimos porque con una sola ventana el listón
    -- siempre lo aprueba y el eje acabaría saliendo del cuadrante del cursor; y
    -- antes también de `repartoVentanas`, porque no es reparto: apagar la
    -- prevención de ventanas estrujadas no tiene por qué devolverte las dos
    -- franjas horizontales.
    if #lista == 1 and util.prefs().segundaVentanaAlLado ~= false then
      descartar()
      local activo = hl.get_active_workspace()
      -- Sin palanca 1: solo hay un objetivo posible, así que no hay que enfocar
      -- nada (ni arrastrar la vista). `preselect` solo llega al escritorio activo
      -- del monitor con foco.
      if not activo or activo.id == ws.id then
        hl.dispatch(hl.dsp.layout("preselect right"))
        esperar({ addr = ventana.address, enfocada = false })
      elseif retener_smart_split then
        esperar({ addr = ventana.address, soltar = al_lado_sin_preselect() })
      end
      return
    end

    if util.prefs().repartoVentanas == false then return end
    -- Escritorio que no se ve: nada. Ver "límites conocidos" — sin poder
    -- enfocar (arrastraría la vista) el arreglo a medias empeora el resultado.
    if not ws.visible then return end

    local ancho_min = tonumber(util.prefs().anchoMinimoVentana) or ANCHO_MIN_DEFECTO
    local alto_min  = tonumber(util.prefs().altoMinimoVentana)  or ALTO_MIN_DEFECTO
    if ancho_min <= 0 and alto_min <= 0 then return end

    -- Objetivo natural de dwindle: la última enfocada de ESE escritorio.
    local natural = ws.last_window
    if natural and (natural.address == ventana.address or natural.floating or natural.hidden
                    or not natural.workspace or natural.workspace.id ~= ws.id) then
      natural = nil
    end
    if natural then
      local an, al = peor_mitad(natural)
      if an >= ancho_min and al >= alto_min then return end   -- el sitio natural ya vale
    end
    -- Sin `natural` (la última enfocada de ese escritorio ya no está, o flota) no
    -- hay nada que predecir, y ante la duda se interviene: el coste de hacerlo de
    -- más es pisar el cuadrante del cursor una vez; el de no hacerlo, una ventana
    -- estrujada. Es el caso raro — `last_window` casi siempre está y es de mosaico.

    -- Mejor sitio: la MÁS CERCANA AL RATÓN de entre las que aún dan una mitad
    -- decente. No la mayor a secas — eso repartía bien pero mandaba la ventana
    -- a donde tocara, y abrir algo con el ratón a la izquierda para que aparezca
    -- a la derecha desorienta. El listón (`mitad_larga` contra los mínimos) es
    -- lo que impide que "cerca del ratón" acabe siendo "en la rendija de 250 px
    -- que tengo debajo": una ventana que no da la talla no es candidata, por
    -- pegada al cursor que esté.
    local cur = hl.get_cursor_pos()
    local aptas = {}
    for _, v in ipairs(lista) do
      local an, al = mitad_larga(v)
      if an >= ancho_min and al >= alto_min then aptas[#aptas + 1] = v end
    end

    local mejor
    if cur and #aptas > 0 then
      mejor = aptas[1]
      local dm = distancia(mejor, cur)
      for _, v in ipairs(aptas) do
        local d = distancia(v, cur)
        -- A igual distancia (típico: el cursor DENTRO de una, d=0 en ambas solo
        -- si se tocan) gana la más grande.
        if d < dm or (d == dm and area(v) > area(mejor)) then mejor, dm = v, d end
      end
    else
      -- Sin cursor legible, o con el escritorio tan lleno que ninguna da la
      -- talla: la mayor, que es la menos mala. Aquí ya no se puede "acercar al
      -- ratón" sin estrujar, y no estrujar manda.
      mejor = lista[1]
      for _, v in ipairs(lista) do
        if area(v) > area(mejor) then mejor = v end
      end
    end

    descartar()

    -- Palanca 1: redirigir el corte. Innecesario si el objetivo natural YA es
    -- la mayor: ahí solo hace falta arreglar el eje.
    local enfocada, previo = false, nil
    if not natural or natural.address ~= mejor.address then
      local activa = hl.get_active_window()
      if activa and activa.address ~= mejor.address then previo = activa.address end
      hl.dispatch(hl.dsp.focus({ window = mejor }))
      enfocada = true
    end

    -- Palanca 2: el eje. Si no se pudo redirigir, al menos que el objetivo
    -- natural se parta por su lado largo en vez de por donde caiga el cursor.
    local objetivo = enfocada and mejor or (natural or mejor)
    hl.dispatch(hl.dsp.layout("preselect " .. direccion(objetivo, cur)))

    esperar({ addr = ventana.address, objetivo = mejor.address, previo = previo, enfocada = enfocada })
  end)
  if not ok then
    util.notificar("reparto-ventanas: " .. tostring(err):sub(1, 200))
  end
end)

hl.on("window.open", function(ventana)
  -- Aquí la ventana ya está colocada y con sus reglas aplicadas: el override ya
  -- se consumió (o no, si acabó flotando) y toca dejar el estado limpio.
  if not pendiente or not ventana or ventana.address ~= pendiente.addr then return end
  local p = pendiente
  pendiente = nil
  cerrar(p)
end)

-- ── SOLTAR UNA VENTANA ARRASTRADA ───────────────────────────────────────────
--
-- Lo de arriba cubre el nacimiento; esto cubre el otro momento en el que un
-- tamaño se decide de golpe sin que tú lo pidas: SUPER + arrastrar y soltar
-- (`bindm` de gigishell/keybinds.lua). Al soltar, dwindle reinserta la ventana
-- partiendo el destino en dos, así que soltarla sobre una ventana ya pequeña la
-- deja en la mitad de poco. Aquí no se puede elegir el destino —lo has elegido
-- tú con el ratón— así que la palanca es la otra: **quitarles sitio a los
-- vecinos**. `resizeactive exact` mueve las proporciones del árbol, o sea que
-- el hueco sale de encoger al vecino (y al vecino del vecino si hace falta), no
-- de tapar a nadie.
--
-- SOLO se pide el MÍNIMO, nunca más: el sitio se lo estamos quitando a otro, y
-- pasarse de lo justo sería resolver un estrujón creando otro. Si dwindle no
-- puede dar tanto (topa con su límite de proporción, el vecino ya está en su
-- suelo) da lo que pueda y ahí se queda — mejor algo que nada.
--
-- LA DETECCIÓN DEL SOLTAR SON DOS BINDS MÁS sobre la misma combinación que el
-- `bindm`, uno normal y otro con `{ release = true }`. Hyprland ejecuta todos
-- los binds de una combinación, así que conviven con el arrastre nativo —
-- verificado con un ratón virtual (uinput) haciendo el arrastre de verdad: se
-- registran PRESS y RELEASE y la ventana se mueve igual. Ojo: esto es
-- `release`, NO el `drag` de la advertencia de la cabecera de keybinds.lua, que
-- sí se come el primer arrastre de cada sesión.
--
-- EL PRESS NO SOBRA: guarda la geometría de partida para poder distinguir un
-- arrastre de un SUPER+clic que no movió nada. Sin esa comparación, un clic con
-- SUPER encima de una ventana pequeña la ensancharía sola, que es un efecto
-- secundario que nadie ha pedido y que además nadie relacionaría con el clic.
--
-- Se espera `ESPERA_DROP` antes de mirar porque al llegar el release dwindle
-- todavía está reinsertando: leer ahí da la geometría de antes.
--
-- `resize` sin `window = ...` redimensiona la ventana ACTIVA, así que se
-- comprueba que la activa siga siendo la que soltaste antes de tocar nada; si el
-- foco ya se fue a otra (el ratón pasando por encima, con follow_mouse), se deja
-- estar. Agrandar la ventana equivocada sería mucho peor que no agrandar ninguna.
-- Historia: en una versión anterior `hl.dsp.window.resize` IGNORABA `window =`
-- (pidiendo agrandar tst3 se agrandó tst2, la activa) y de ahí este diseño. En
-- 0.57.1 SÍ lo respeta, también en un escritorio oculto y con otra activa
-- (medido con `relative = true`). Con eso se podría dirigir el resize por
-- dirección y quitar la comprobación, pero no está medido con `exact = true`.
local arrastre = nil

--- SUPER + botón izq, al pulsar: foto de la ventana que se va a arrastrar.
---
--- AQUÍ NO SE VALIDA NADA, y no es dejadez. Cuando llega esta pulsación el
--- `bindm` nativo ya se ha ejecutado y la ventana está **flotando**: así dibuja
--- Hyprland el arrastre (la saca del mosaico y la vuelve a meter al soltar).
--- Descartar lo flotante aquí —que es lo primero que uno escribe— hacía que la
--- foto no se tomara NUNCA y que todo esto no hiciera nada, sin un solo error
--- por ningún lado. La geometría sí es todavía la del mosaico, que es la que
--- interesa. Las comprobaciones van al soltar, donde el estado ya es el bueno;
--- una ventana que YA flotaba antes del arrastre sigue flotando allí y se
--- descarta entonces.
function GiGiShell.reparto_arrastre_inicio()
  arrastre = nil
  pcall(function()
    if util.prefs().repartoVentanas == false then return end
    local v = hl.get_active_window()
    if not v then return end
    arrastre = { addr = v.address, x = v.at.x, y = v.at.y, an = v.size.x, al = v.size.y }
  end)
end

--- SUPER + botón izq, al soltar: si cayó en un sitio demasiado justo, se le
--- hace hueco a costa de los vecinos.
function GiGiShell.reparto_arrastre_fin()
  local a = arrastre
  arrastre = nil
  if not a then return end

  hl.timer(function()
    local ok, err = pcall(function()
      local v = hl.get_window("address:" .. a.addr)
      if not v or v.floating or v.hidden then return end
      local ws = v.workspace
      if not ws or ws.special or ws.id <= 0 then return end

      -- Un SUPER+clic que no arrastró nada no es un drop: fuera. Con TOLERANCIA
      -- y no con una igualdad exacta, porque un clic sin mover TAMPOCO deja la
      -- geometría intacta: Hyprland saca la ventana del mosaico y la vuelve a
      -- meter igual, y al reinsertarla las proporciones bailan unos píxeles
      -- (medido: 223 -> 220 con un clic de cero desplazamiento). Con `==` eso
      -- contaba como movimiento y el clic podía acabar ensanchando la ventana.
      -- Un drop de verdad cae en otra casilla, así que se pasa de largo estos
      -- 16 px sin despeinarse.
      if math.abs(v.at.x - a.x) < TOLERANCIA_DROP and math.abs(v.at.y - a.y) < TOLERANCIA_DROP
         and math.abs(v.size.x - a.an) < TOLERANCIA_DROP and math.abs(v.size.y - a.al) < TOLERANCIA_DROP then
        return
      end

      local ancho_min = tonumber(util.prefs().anchoMinimoVentana) or ANCHO_MIN_DEFECTO
      local alto_min  = tonumber(util.prefs().altoMinimoVentana)  or ALTO_MIN_DEFECTO
      local an, al = v.size.x or 0, v.size.y or 0
      if an >= ancho_min and al >= alto_min then return end   -- cayó bien, nada que hacer

      -- Ver arriba: este `resize` no lleva `window`, así que va a la ACTIVA.
      local activa = hl.get_active_window()
      if not activa or activa.address ~= a.addr then return end

      hl.dispatch(hl.dsp.window.resize({
        exact = true,
        x = math.max(an, ancho_min),
        y = math.max(al, alto_min),
      }))
    end)
    if not ok then
      util.notificar("reparto-ventanas (drop): " .. tostring(err):sub(1, 200))
    end
  end, { timeout = ESPERA_DROP, type = "oneshot" })
end
