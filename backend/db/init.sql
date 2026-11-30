-- ============================================================================
-- Industrial Device & Tool Monitoring System (IDMS)
-- PostgreSQL Database Initialization Script
-- ============================================================================
-- Run with:
--   psql -U postgres -c "CREATE DATABASE industrial_monitor;"
--   psql -U postgres -d industrial_monitor -f backend/db/init.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(80) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(160) UNIQUE,
    role VARCHAR(30) NOT NULL DEFAULT 'operator',
    password_hash VARCHAR(255) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_users_username ON users (username);

CREATE TABLE IF NOT EXISTS devices (
    id SERIAL PRIMARY KEY,
    device_name VARCHAR(120) NOT NULL,
    device_type VARCHAR(80) NOT NULL,
    asset_id VARCHAR(80) UNIQUE,
    manufacturer VARCHAR(120),
    model_number VARCHAR(120),
    serial_number VARCHAR(120),
    ip_address VARCHAR(45) NOT NULL UNIQUE,
    mac_address VARCHAR(17) UNIQUE,
    hostname VARCHAR(255),
    location VARCHAR(150),
    department VARCHAR(120),
    description TEXT,
    monitoring_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    discovery_source VARCHAR(40) NOT NULL DEFAULT 'manual',
    snmp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    snmp_port INTEGER NOT NULL DEFAULT 161,
    snmp_username VARCHAR(100),
    snmp_auth_protocol VARCHAR(20),
    snmp_auth_password_enc TEXT,
    snmp_priv_protocol VARCHAR(20),
    snmp_priv_password_enc TEXT,
    last_discovery_time TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_devices_name ON devices (device_name);
CREATE INDEX IF NOT EXISTS ix_devices_ip ON devices (ip_address);
CREATE INDEX IF NOT EXISTS ix_devices_mac ON devices (mac_address);
CREATE INDEX IF NOT EXISTS ix_devices_asset_id ON devices (asset_id);

CREATE TABLE IF NOT EXISTS device_status (
    id SERIAL PRIMARY KEY,
    device_id INTEGER NOT NULL UNIQUE REFERENCES devices(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'unknown',
    response_time_ms DOUBLE PRECISION,
    packet_loss_pct DOUBLE PRECISION,
    uptime_seconds BIGINT,
    sys_descr TEXT,
    sys_name VARCHAR(255),
    monitoring_error TEXT,
    snmp_error TEXT,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    last_seen TIMESTAMPTZ,
    last_checked TIMESTAMPTZ,
    last_status_change TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_device_status_device_id ON device_status (device_id);
CREATE INDEX IF NOT EXISTS ix_device_status_status ON device_status (status);

CREATE TABLE IF NOT EXISTS device_history (
    id SERIAL PRIMARY KEY,
    device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    event_type VARCHAR(40) NOT NULL,
    previous_status VARCHAR(20),
    new_status VARCHAR(20),
    response_time_ms DOUBLE PRECISION,
    details TEXT,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_device_history_device_id ON device_history (device_id);
CREATE INDEX IF NOT EXISTS ix_device_history_event_type ON device_history (event_type);
CREATE INDEX IF NOT EXISTS ix_device_history_recorded_at ON device_history (recorded_at DESC);

CREATE TABLE IF NOT EXISTS alerts (
    id SERIAL PRIMARY KEY,
    device_id INTEGER REFERENCES devices(id) ON DELETE CASCADE,
    alert_type VARCHAR(50) NOT NULL,
    severity VARCHAR(20) NOT NULL,
    title VARCHAR(160) NOT NULL,
    description TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
    acknowledged_by VARCHAR(100),
    acknowledged_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_alerts_device_id ON alerts (device_id);
CREATE INDEX IF NOT EXISTS ix_alerts_alert_type ON alerts (alert_type);
CREATE INDEX IF NOT EXISTS ix_alerts_severity ON alerts (severity);
CREATE INDEX IF NOT EXISTS ix_alerts_is_active ON alerts (is_active);
CREATE INDEX IF NOT EXISTS ix_alerts_created_at ON alerts (created_at DESC);

CREATE TABLE IF NOT EXISTS discovery_logs (
    id SERIAL PRIMARY KEY,
    scan_id VARCHAR(64) NOT NULL UNIQUE,
    target_cidr VARCHAR(64) NOT NULL,
    methods_used VARCHAR(120) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'running',
    hosts_scanned INTEGER NOT NULL DEFAULT 0,
    hosts_discovered INTEGER NOT NULL DEFAULT 0,
    newly_discovered_count INTEGER NOT NULL DEFAULT 0,
    results_json JSONB,
    error_message TEXT,
    initiated_by VARCHAR(100),
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS ix_discovery_logs_scan_id ON discovery_logs (scan_id);
CREATE INDEX IF NOT EXISTS ix_discovery_logs_started_at ON discovery_logs (started_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
    key VARCHAR(80) PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
