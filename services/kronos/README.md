# SID ALGO Kronos K-Line Inference Sidecar

Integrates [`shiyu-coder/Kronos`](https://github.com/shiyu-coder/Kronos) (MIT License) into **SID ALGO** as an isolated Python FastAPI inference worker.

## Why an Isolated Worker?
`Kronos` uses PyTorch (`>=2.2.0`), `einops`, `safetensors`, and Hugging Face Hub weights (`NeoQuasar/Kronos-mini`, `NeoQuasar/Kronos-small`, `NeoQuasar/Kronos-base`). Keeping it in `services/kronos/`:
- Keeps the Node.js container (`render.yaml`, 512 MB Free tier) fast and lightweight.
- Runs locally on CPU (`NeoQuasar/Kronos-mini`, 4.1M parameters) or remotely via `KRONOS_SERVICE_URL`.
- Preserves SID ALGO's zero-fabrication rule: if this worker is not reachable, `/api/ai/kronos/status` reports `WORKER_OFFLINE` explicitly rather than generating simulated candles.

## Local Setup (Windows / Linux / macOS)

```bash
cd services/kronos
uv venv .venv --python 3.12
# Windows PowerShell:
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe server.py
```

When `.venv` exists locally and `KRONOS_SERVICE_URL` is unset, SID ALGO's `KronosService` can automatically launch and supervise `server.py` on `http://127.0.0.1:8787` (disable with `KRONOS_AUTO_START=false`).

## Environment Variables

- `KRONOS_SERVICE_URL`: External worker URL (e.g. `https://your-kronos-worker.example.com`)
- `KRONOS_HOST` / `KRONOS_PORT`: Default `127.0.0.1:8787`
- `KRONOS_DEFAULT_MODEL`: `kronos-mini` (default), `kronos-small`, or `kronos-base`
- `KRONOS_AUTO_START`: `true` by default in non-production when `.venv` exists locally
