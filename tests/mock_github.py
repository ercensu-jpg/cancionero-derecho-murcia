"""Simula GET /user de GitHub para las pruebas del Worker: token 'ghtok_admin_*' = dueño; resto, 401."""
import http.server, json, sys
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        a = self.headers.get("Authorization", "")
        if self.path == "/user" and (a.startswith("Bearer ghtok_admin_") or a.startswith("Bearer github_pat_admin_")):
            b = json.dumps({"login": "ercensu-jpg"}).encode(); self.send_response(200)
        elif self.path == "/user" and a.startswith("Bearer ghtok_other_"):
            b = json.dumps({"login": "otro"}).encode(); self.send_response(200)
        else:
            b = b'{"message":"Bad credentials"}'; self.send_response(401)
        self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(b)
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 8790), H).serve_forever()
