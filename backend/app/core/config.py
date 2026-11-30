from functools import lru_cache
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables and .env file."""

    APP_NAME: str = "TitanGrid Industrial Monitor"
    ENVIRONMENT: str = "development"
    API_HOST: str = "0.0.0.0"
    API_PORT: int = 8000
    CORS_ORIGINS: str = (
        "http://localhost:5173,http://127.0.0.1:5173,capacitor://localhost,http://localhost"
    )

    DATABASE_URL: str = (
        "postgresql+psycopg2://postgres:postgres@localhost:5432/industrial_monitor"
    )

    JWT_SECRET_KEY: str = "dev-only-change-before-production-32chars-key"
    JWT_EXPIRE_MINUTES: int = 720
    ENCRYPTION_KEY: str = ""

    REQUIRE_AUTH: bool = False
    DEFAULT_ADMIN_USERNAME: str = "admin"
    DEFAULT_ADMIN_PASSWORD: str = ""

    MONITORING_AUTO_START: bool = True
    MONITORING_INTERVAL_SECONDS: int = 5
    PING_TIMEOUT_SECONDS: float = 2.0
    WARNING_LATENCY_MS: float = 150.0
    HISTORY_SAMPLE_INTERVAL_SECONDS: int = 30

    AUTHORIZED_SUBNETS: str = (
        "192.168.0.0/24,192.168.1.0/24,10.0.0.0/24,172.16.0.0/24"
    )
    MAX_DISCOVERY_PREFIX_HOSTS: int = 1024
    ENABLE_WMI_DISCOVERY: bool = False

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def authorized_subnet_list(self) -> List[str]:
        return [s.strip() for s in self.AUTHORIZED_SUBNETS.split(",") if s.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
