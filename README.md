# API Proxy Queue

FIFO-constrained HTTP proxy that forwards requests to a target API server and streams responses back (including SSE).

## Usage

```bash
bun i
TARGET_URL=http://localhost:8000 MAX_CONCURRENT=1 PORT=3000 bun start
```

Send requests to `http://localhost:3000` and they will be proxied to the target server.

## Config

- `TARGET_URL` (required): Base URL of the upstream API server
- `MAX_CONCURRENT` (optional, default `1`): Maximum in-flight requests allowed
- `PORT` (optional, default `3000`): Port to listen on

## Health

`GET /health` returns:

```json
{"status":"ok","inFlight":0,"queued":0}
```
