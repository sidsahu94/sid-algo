"""
SID ALGO - Kronos Foundation Model Inference Worker
Wraps shiyu-coder/Kronos (MIT License) as an isolated FastAPI HTTP sidecar.
Zero-mock invariant: returns explicit HTTP 503 if weights or dependencies are unavailable.
"""

import asyncio
import os
import time
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
import torch
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from model import Kronos, KronosPredictor, KronosTokenizer

AVAILABLE_MODELS: Dict[str, Dict[str, Any]] = {
    "kronos-mini": {
        "name": "Kronos-mini",
        "model_id": "NeoQuasar/Kronos-mini",
        "tokenizer_id": "NeoQuasar/Kronos-Tokenizer-2k",
        "model_max_context": 2048,
        "cpu_max_context": 512,
        "params": "4.1M",
        "description": "Lightweight foundation model for fast CPU K-line continuation forecasting",
    },
    "kronos-small": {
        "name": "Kronos-small",
        "model_id": "NeoQuasar/Kronos-small",
        "tokenizer_id": "NeoQuasar/Kronos-Tokenizer-base",
        "model_max_context": 512,
        "cpu_max_context": 512,
        "params": "24.7M",
        "description": "Balanced K-line transformer with 512-bar context window",
    },
    "kronos-base": {
        "name": "Kronos-base",
        "model_id": "NeoQuasar/Kronos-base",
        "tokenizer_id": "NeoQuasar/Kronos-Tokenizer-base",
        "model_max_context": 512,
        "cpu_max_context": 512,
        "params": "102.3M",
        "description": "Higher-capacity 102.3M parameter K-line transformer (best on GPU)",
    },
}

TIMEFRAME_SECONDS: Dict[str, int] = {
    "1m": 60,
    "3m": 180,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "1H": 3600,
    "4H": 14400,
    "1D": 86400,
    "1W": 604800,
}

DEFAULT_MODEL_KEY = os.environ.get("KRONOS_DEFAULT_MODEL", "kronos-mini")
if DEFAULT_MODEL_KEY not in AVAILABLE_MODELS:
    DEFAULT_MODEL_KEY = "kronos-mini"

DEVICE = "cuda:0" if torch.cuda.is_available() else "cpu"
torch.set_num_threads(max(1, min(4, os.cpu_count() or 2)))


class CandleInput(BaseModel):
    timestamp: int
    open: float
    high: float
    low: float
    close: float
    volume: Optional[float] = 0.0


class ForecastRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=24)
    timeframe: str = Field(default="5m")
    candles: List[CandleInput] = Field(..., min_length=32, max_length=512)
    predLen: int = Field(default=16, ge=1, le=48)
    modelKey: str = Field(default=DEFAULT_MODEL_KEY)
    temperature: float = Field(default=0.8, ge=0.2, le=1.5)
    topP: float = Field(default=0.9, ge=0.1, le=1.0)
    sampleCount: int = Field(default=1, ge=1, le=3)


class KronosRuntimeState:
    def __init__(self) -> None:
        self.lock = asyncio.Lock()
        self.predictors: Dict[str, KronosPredictor] = {}
        self.active_model_key: Optional[str] = None
        self.last_error: Optional[str] = None
        self.last_load_ms: Optional[float] = None

    def get_or_load_sync(self, model_key: str) -> KronosPredictor:
        if model_key not in AVAILABLE_MODELS:
            raise ValueError(f"Unsupported Kronos modelKey: {model_key}")
        if model_key in self.predictors:
            self.active_model_key = model_key
            return self.predictors[model_key]

        cfg = AVAILABLE_MODELS[model_key]
        t0 = time.perf_counter()
        try:
            tokenizer = KronosTokenizer.from_pretrained(cfg["tokenizer_id"])
            model = Kronos.from_pretrained(cfg["model_id"])
            model.eval()
            tokenizer.eval()
            max_ctx = cfg["model_max_context"] if DEVICE != "cpu" else cfg["cpu_max_context"]
            predictor = KronosPredictor(
                model,
                tokenizer,
                device=DEVICE,
                max_context=max_ctx,
            )
            # Keep single active model in memory on constrained hosts
            if len(self.predictors) >= 1:
                self.predictors.clear()
            self.predictors[model_key] = predictor
            self.active_model_key = model_key
            self.last_error = None
            self.last_load_ms = round((time.perf_counter() - t0) * 1000.0, 1)
            return predictor
        except Exception as exc:
            self.last_error = str(exc)
            raise


state = KronosRuntimeState()
app = FastAPI(title="SID ALGO Kronos K-Line Inference Sidecar", version="1.0.0")


@app.get("/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "READY" if state.active_model_key else "STANDBY",
        "available": True,
        "device": DEVICE,
        "torchVersion": torch.__version__,
        "defaultModel": DEFAULT_MODEL_KEY,
        "loadedModel": state.active_model_key,
        "lastLoadMs": state.last_load_ms,
        "lastError": state.last_error,
        "models": [
            {
                "key": k,
                "name": v["name"],
                "modelId": v["model_id"],
                "tokenizerId": v["tokenizer_id"],
                "params": v["params"],
                "maxContext": v["model_max_context"] if DEVICE != "cpu" else v["cpu_max_context"],
                "description": v["description"],
            }
            for k, v in AVAILABLE_MODELS.items()
        ],
    }


def _run_predict_sync(req: ForecastRequest) -> Dict[str, Any]:
    tf_sec = TIMEFRAME_SECONDS.get(req.timeframe)
    if not tf_sec:
        raise ValueError(f"Unsupported timeframe: {req.timeframe}")

    rows = []
    prev_ts = -1
    for c in req.candles:
        vals = [c.open, c.high, c.low, c.close]
        if not all(np.isfinite(v) and v > 0 for v in vals):
            raise ValueError("Invalid non-positive or non-finite OHLC price in input candles")
        if c.timestamp <= prev_ts:
            continue
        prev_ts = c.timestamp
        vol = float(c.volume) if (c.volume is not None and np.isfinite(c.volume) and c.volume >= 0) else 0.0
        rows.append({
            "timestamp": int(c.timestamp),
            "open": float(c.open),
            "high": float(max(c.high, c.open, c.close)),
            "low": float(min(c.low, c.open, c.close)),
            "close": float(c.close),
            "volume": vol,
        })

    if len(rows) < 32:
        raise ValueError(f"At least 32 ordered candles required (got {len(rows)})")

    df = pd.DataFrame(rows)
    x_ts = pd.Series(pd.to_datetime(df["timestamp"], unit="ms", utc=True))
    last_ts_ms = int(rows[-1]["timestamp"])
    step_ms = tf_sec * 1000
    future_ms = [last_ts_ms + (i + 1) * step_ms for i in range(req.predLen)]
    y_ts = pd.Series(pd.to_datetime(future_ms, unit="ms", utc=True))

    predictor = state.get_or_load_sync(req.modelKey)
    cfg = AVAILABLE_MODELS[req.modelKey]
    t0 = time.perf_counter()
    pred_df = predictor.predict(
        df=df[["open", "high", "low", "close", "volume"]],
        x_timestamp=x_ts,
        y_timestamp=y_ts,
        pred_len=req.predLen,
        T=req.temperature,
        top_k=0,
        top_p=req.topP,
        sample_count=req.sampleCount,
        verbose=False,
    )
    latency_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    forecast: List[Dict[str, Any]] = []
    for idx, (_, row) in enumerate(pred_df.iterrows()):
        o = float(row["open"])
        c_val = float(row["close"])
        h_raw = float(row["high"])
        l_raw = float(row["low"])
        v_raw = float(row["volume"]) if "volume" in row else 0.0
        if not all(np.isfinite(x) and x > 0 for x in [o, c_val, h_raw, l_raw]):
            raise RuntimeError("Kronos inference produced non-finite or non-positive prices")
        h = max(h_raw, o, c_val)
        low_v = min(l_raw, o, c_val)
        forecast.append({
            "timestamp": future_ms[idx],
            "open": o,
            "high": h,
            "low": low_v,
            "close": c_val,
            "volume": max(0.0, v_raw) if np.isfinite(v_raw) else 0.0,
        })

    anchor_close = float(rows[-1]["close"])
    end_close = float(forecast[-1]["close"])
    expected_return_pct = ((end_close - anchor_close) / anchor_close) * 100.0
    max_high = max(bar["high"] for bar in forecast)
    min_low = min(bar["low"] for bar in forecast)

    return {
        "symbol": req.symbol,
        "timeframe": req.timeframe,
        "modelKey": req.modelKey,
        "modelName": cfg["name"],
        "modelId": cfg["model_id"],
        "tokenizerId": cfg["tokenizer_id"],
        "params": cfg["params"],
        "device": DEVICE,
        "inputBars": len(rows),
        "predLen": len(forecast),
        "anchorTimestamp": last_ts_ms,
        "anchorClose": anchor_close,
        "forecastCloseEnd": end_close,
        "expectedReturnPct": round(expected_return_pct, 4),
        "projectedHigh": max_high,
        "projectedLow": min_low,
        "latencyMs": latency_ms,
        "forecast": forecast,
    }


@app.post("/forecast")
async def forecast(req: ForecastRequest) -> Dict[str, Any]:
    async with state.lock:
        try:
            result = await asyncio.to_thread(_run_predict_sync, req)
            return {"data": result}
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=503, detail=f"Kronos inference unavailable: {exc}") from exc


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("KRONOS_PORT") or os.environ.get("PORT") or "8787")
    default_host = "0.0.0.0" if os.environ.get("PORT") else "127.0.0.1"
    host = os.environ.get("KRONOS_HOST", default_host)
    uvicorn.run(app, host=host, port=port, log_level="info")
