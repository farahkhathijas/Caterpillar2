import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["MONITORING_AUTO_START"] = "false"
os.environ["REQUIRE_AUTH"] = "false"

import app.db.session as db_session_mod
import db.init_db as init_db_mod
from app.db.models import SystemSetting
from app.db.session import Base, get_db
from app.main import app


@pytest.fixture()
def db_session():
    test_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)

    # Point session module & init_db at the shared in-memory test engine
    db_session_mod.engine = test_engine
    db_session_mod.SessionLocal = TestingSession
    init_db_mod.engine = test_engine
    init_db_mod.SessionLocal = TestingSession

    Base.metadata.create_all(bind=test_engine)
    session = TestingSession()
    session.add(SystemSetting(key="authorized_subnets", value="192.168.0.0/24,10.0.0.0/24"))
    session.add(SystemSetting(key="monitoring_interval_seconds", value="5"))
    session.add(SystemSetting(key="ping_timeout_seconds", value="2.0"))
    session.add(SystemSetting(key="warning_latency_ms", value="150.0"))
    session.commit()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=test_engine)


@pytest.fixture()
def client(db_session):
    def _override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = _override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
