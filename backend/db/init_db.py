"""Database initialization script for creating schema and seeding default settings/admin."""
import logging
import sys
from pathlib import Path

# Allow running directly via `python backend/db/init_db.py`
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings
from app.core.security import hash_password
from app.db.models import SystemSetting, User
from app.db.session import Base, SessionLocal, engine

logger = logging.getLogger(__name__)


def init_database() -> None:
    """Create all relational tables and ensure default settings and admin user exist."""
    Base.metadata.create_all(bind=engine)
    settings = get_settings()

    db = SessionLocal()
    try:
        defaults = {
            "monitoring_interval_seconds": str(settings.MONITORING_INTERVAL_SECONDS),
            "ping_timeout_seconds": str(settings.PING_TIMEOUT_SECONDS),
            "warning_latency_ms": str(settings.WARNING_LATENCY_MS),
            "authorized_subnets": settings.AUTHORIZED_SUBNETS,
            "enable_wmi_discovery": "true" if settings.ENABLE_WMI_DISCOVERY else "false",
            "demo_mode_enabled": "false",
        }
        for key, value in defaults.items():
            existing = db.get(SystemSetting, key)
            if not existing:
                db.add(SystemSetting(key=key, value=value))

        admin_username = settings.DEFAULT_ADMIN_USERNAME.strip()
        admin_password = settings.DEFAULT_ADMIN_PASSWORD.strip()
        if admin_username and admin_password:
            existing_user = (
                db.query(User).filter(User.username == admin_username).first()
            )
            if not existing_user:
                db.add(
                    User(
                        username=admin_username,
                        full_name="Control Room Administrator",
                        email=None,
                        role="admin",
                        password_hash=hash_password(admin_password),
                        is_active=True,
                    )
                )
        db.commit()
        logger.info("Database schema and defaults initialized successfully.")
    finally:
        db.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    init_database()
