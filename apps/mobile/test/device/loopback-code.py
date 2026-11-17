"""Read a `sereus-join:1.…` node code on stdin; print it with a /ip4/127.0.0.1 WebSocket address first.

`cadre code` lists the machine's LAN addresses, which a phone on another network cannot reach.
Over USB (`adb reverse`) the phone reaches the node on its own loopback, so the code needs that too.
"""
import base64
import json
import sys

code = sys.stdin.read().strip()
if not code.startswith('sereus-join:1.'):
    sys.exit(f'not a node code: {code[:40]!r}')
payload = code.split('.', 1)[1]
data = json.loads(base64.urlsafe_b64decode(payload + '=' * (-len(payload) % 4)))
ws = next(a for a in data['multiaddrs'] if '/ws/' in a)
port = ws.split('/tcp/')[1].split('/')[0]
data['multiaddrs'] = [f"/ip4/127.0.0.1/tcp/{port}/ws/p2p/{data['peerId']}"] + data['multiaddrs']
encoded = base64.urlsafe_b64encode(json.dumps(data, separators=(',', ':')).encode()).decode().rstrip('=')
print('sereus-join:1.' + encoded)
