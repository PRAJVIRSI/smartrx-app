from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )
    app_name: str = "SmartRx API"
    app_version: str = "2.0.0"
    debug: bool = False
    api_prefix: str = "/api/v1"
    database_url: str = "sqlite:///./smartrx.db"
    jwt_secret_key: str = "change-me-in-production-use-strong-random-secret"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]


settings = Settings()