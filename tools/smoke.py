"""Check the complete Compose stack including broker round trip and restart."""
import json
import subprocess
import time
from urllib.request import Request, urlopen
from urllib.error import URLError

def call(endpoint, data=None, method="GET"):
    headers={"Content-Type":"application/json","X-FleetLive":"dashboard"}
    req=Request("http://127.0.0.1:5080"+endpoint, data, headers, method=method)
    with urlopen(req,timeout=8) as response:
        return response.read()

def ready():
    for _ in range(40):
        try:
            if json.loads(call("/api/health"))["ok"]:
                return json.loads(call("/api/fleet"))
        except (URLError, ConnectionError, TimeoutError):
            pass
        time.sleep(1)
    raise RuntimeError("API did not become ready")

initial = ready()
assert len(initial["vehicles"]) == 200
assert b"FleetLive" in call("/")
assert b"<svg" in call("/sf.svg")
time.sleep(7)
assert ready()["at"] > initial["at"], "No new MQTT telemetry"
zone=json.loads(call("/api/zones", b'{"name":"CI depot","x":8200,"y":5200,"radius":500}', "POST"))
subprocess.run(["docker","compose","restart","app"],check=True)
assert zone in ready()["zones"], "PostgreSQL restore failed"
call("/api/zones/"+str(zone["id"]), method="DELETE")
print("FleetLive telemetry, API, assets and persistence passed")

