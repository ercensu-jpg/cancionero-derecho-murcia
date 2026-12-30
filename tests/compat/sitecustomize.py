"""Pruebas anteriores a la 2.6: la app pide el mote al entrar y la ventana taparía la pantalla. Aquí se deja en «Ahora no» en cada
dispositivo simulado, salvo con DM_MOTE=1 (test_v26). Se activa con PYTHONPATH=tests/compat."""
import os
if os.environ.get("DM_MOTE") != "1":
    try:
        from playwright.sync_api import Browser, BrowserType
        JS = "try{localStorage.setItem('derechoMurcia.moteLuego','9999999999999')}catch(e){}"
        def wrap(cls, name):
            f = getattr(cls, name)
            def g(self, *a, **k): c = f(self, *a, **k); c.add_init_script(JS); return c
            setattr(cls, name, g)
        wrap(Browser, "new_context"); wrap(Browser, "new_page"); wrap(BrowserType, "launch_persistent_context")
    except ImportError: pass
