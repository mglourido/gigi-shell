"""Los widgets del shell de la jaula por accesibilidad (AT-SPI): el test encuentra cada botón por lo
que se lee en él y lo activa, como quien mira la pantalla y pulsa. No es un test.

Se usa la acción del widget y no el ratón: GTK 4 da unas coordenadas sin el relleno de los
contenedores y un clic calculado con ellas cae al lado."""

import time

from _jaula_hyprland import esperar

CAMPO = "text"


class Widgets:
    def __init__(self, ancla, escritorio):
        """`ancla`: un nombre que solo tiene la ventana que se quiere manejar."""
        import gi
        gi.require_version("Atspi", "2.0")
        from gi.repository import Atspi
        self.Atspi = Atspi
        self.ancla = ancla
        self.e = escritorio

    def _andar(self, nodo, prof=0):
        """(rol, nombre, nodo) de todo lo que se está enseñando."""
        if nodo is None or prof > 40:
            return
        try:
            if prof > 1 and not nodo.get_state_set().contains(self.Atspi.StateType.SHOWING):
                return
            rol, nombre = nodo.get_role_name(), nodo.get_name() or ""
            if rol == CAMPO:  # un campo se busca por lo que tiene escrito
                nombre = self.Atspi.Text.get_text(nodo, 0, -1)
            yield rol, nombre, nodo
            for i in range(nodo.get_child_count()):
                yield from self._andar(nodo.get_child_at_index(i), prof + 1)
        except Exception:  # el widget puede desaparecer mientras se recorre
            return

    def todos(self):
        escritorio = self.Atspi.get_desktop(0)
        escritorio.clear_cache()
        for i in range(escritorio.get_child_count()):
            app = escritorio.get_child_at_index(i)
            for j in range(app.get_child_count() if app else 0):
                lista = list(self._andar(app.get_child_at_index(j)))
                if any(nombre == self.ancla for _, nombre, _ in lista):
                    return lista
        return []

    def textos(self):
        return [nombre for _, nombre, _ in self.todos() if nombre]

    def hay(self, texto, limite=8):
        """¿Se llega a leer `texto` (o algo que lo contenga)?"""
        return esperar(lambda: any(texto in t for t in self.textos()), limite)

    def _medida(self, nodo):
        r = nodo.get_extents(self.Atspi.CoordType.WINDOW)
        return r.width, r.height

    def buscar(self, nombre=None, rol="button", medida=None):
        return [n for r, t, n in self.todos()
                if r == rol and (nombre is None or t == nombre) and (medida is None or self._medida(n) == medida)]

    def _uno(self, nombre, rol, cual, medida, limite):
        def hallado():
            lista = self.buscar(nombre, rol, medida)
            return lista if len(lista) > cual or (cual < 0 and lista) else None
        lista = esperar(hallado, limite)
        if not lista:
            raise AssertionError(f"no hay «{nombre}» ({rol} {cual} {medida or ''}); se lee: {sorted(set(self.textos()))}")
        return lista[cual]

    def pulsar(self, nombre=None, rol="button", cual=0, medida=None, limite=8):
        self.Atspi.Action.do_action(self._uno(nombre, rol, cual, medida, limite), 0)
        time.sleep(0.5)

    def enfocar(self, nodo):
        """Con Tab, como a mano, hasta que `nodo` tenga el foco."""
        for _ in range(80):
            nodo.clear_cache()
            if nodo.get_state_set().contains(self.Atspi.StateType.FOCUSED):
                return
            self.e.pulsar("Tab")
        raise AssertionError(f"con Tab no se llega a «{nodo.get_name()}» ({nodo.get_role_name()})")

    def escribir(self, actual, texto, cual=0, limite=8):
        """Enfoca el campo que ahora dice `actual`, lo selecciona, teclea e Intro."""
        self.enfocar(self._uno(actual, CAMPO, cual, None, limite))
        self.e.pulsar("CTRL+a")
        if not texto:
            self.e.pulsar("BackSpace")
        for letra in texto:
            tecla = {" ": "space", "/": "SHIFT+7"}.get(letra, letra.lower())  # el teclado es español
            self.e.pulsar(f"SHIFT+{tecla}" if letra.isupper() else tecla)
        self.e.pulsar("Return")
        time.sleep(0.5)
