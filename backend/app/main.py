import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.api import alerts, auth, devices, discovery, monitoring, settings as settings_api
from app.core.config import get_settings
from app.core.logging_config import configure_logging
from app.db.session import engine
from app.services.monitoring_engine import monitoring_engine
from app.services.ws_manager import ws_manager
from db.init_db import init_database

configure_logging()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    cfg = get_settings()
    try:
        init_database()
    except Exception as exc:
        logger.error("Database initialization failed: %s", exc)
        raise

    if cfg.MONITORING_AUTO_START:
        await monitoring_engine.start()

    yield

    await monitoring_engine.stop()


def create_app() -> FastAPI:
    cfg = get_settings()
    app = FastAPI(
        title=cfg.APP_NAME,
        version="1.0.0",
        description="Agentless Industrial Device & Tool Monitoring System",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origin_list if cfg.ENVIRONMENT == "production" else ["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth.router)
    app.include_router(devices.router)
    app.include_router(discovery.router)
    app.include_router(monitoring.router)
    app.include_router(alerts.router)
    app.include_router(settings_api.router)

    @app.get("/api/health")
    def health():
        return {
            "status": "ok",
            "app": cfg.APP_NAME,
            "database_dialect": engine.dialect.name,
            "monitoring_running": monitoring_engine.is_running,
            "websocket_clients": ws_manager.client_count,
        }

    @app.websocket("/ws/monitoring")
    async def websocket_monitoring(websocket: WebSocket):
        await ws_manager.connect(websocket)
        try:
            await websocket.send_json(
                {
                    "type": "connected",
                    "data": {
                        "monitoring_running": monitoring_engine.is_running,
                        "last_cycle_at": (
                            monitoring_engine.last_cycle_at.isoformat()
                            if monitoring_engine.last_cycle_at
                            else None
                        ),
                    },
                }
            )
            while True:
                # Keep socket open and allow client heartbeat pings
                msg = await websocket.receive_text()
                if msg.strip().lower() == "ping":
                    await websocket.send_json({"type": "pong", "data": {}})
        except WebSocketDisconnect:
            await ws_manager.disconnect(websocket)
        except Exception:
            await ws_manager.disconnect(websocket)

    return app


app = create_app()
