"""Run the installed panel for the lifetime of its Windows launcher."""
from pathlib import Path
import sys
from threading import Thread


def run():
    from init_pool import initialize
    from server import Panel, PanelServer

    root = Path(__file__).resolve().parents[1]
    initialize(root)
    # Keep the source launcher and the installed workspace on separate origins.
    try:
        server = PanelServer(("127.0.0.1", 38186), Panel)
    except OSError:
        server = PanelServer(("127.0.0.1", 0), Panel)
    with server:
        server.pool = root
        host = f"127.0.0.1:{server.server_port}"
        server.allowed_hosts = {host}
        server.service_actions()
        worker = Thread(target=server.serve_forever)
        worker.start()
        try:
            print(f"http://{host}/", flush=True)
            # EOF also handles an unexpected exit of the desktop process.
            sys.stdin.read()
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    try:
        run()
    except Exception as error:
        print(f"启动失败，{error}", flush=True)
        sys.exit(1)
