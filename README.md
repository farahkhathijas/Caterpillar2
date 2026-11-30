# TitanGrid Industrial Device & Tool Monitoring System (IDMS)

A real-time, agentless industrial device and tool monitoring web application inspired by heavy-equipment control room aesthetics (dark obsidian `#101010` + safety yellow `#FFCC00`). Built with **FastAPI**, **PostgreSQL**, **WebSockets**, **React + TypeScript + Tailwind CSS**, and prepared for **Capacitor Android APK** export.

> **Operational Safety Notice:** ICMP echo reachability confirms network layer connectivity only; it does not certify that an industrial machine, PLC, or tool is mechanically operational or safe.

---

## Key Capabilities

- **Agentless Network Discovery:** Operator-authorized subnet scanning via ARP table correlation, concurrent ICMP sweep, IEEE OUI MAC vendor lookup, reverse DNS hostname resolution, **SNMPv3** (USM auth/priv) metadata retrieval, and optional Windows WMI discovery. Unavailable hardware details are reported honestly as `Not Available`.
- **Live ICMP Monitoring Engine:** Server-side background monitoring loop (default 5s interval, configurable) measuring response latency in milliseconds, separating confirmed device outages from monitoring engine errors, and streaming updates over WebSockets (`/ws/monitoring`).
- **Deduplicated Alerting:** Raises single active alerts for continuous outages (`device_offline`), high latency, SNMPv3 failures, discovery failures, and reconnection (`device_reconnected`) with operator acknowledgement tracking.
- **Device Inventory & Audit History:** Full CRUD registration with IP/MAC/Asset ID duplicate prevention, encrypted SNMPv3 passphrases at rest (Fernet AES), and filterable event/latency history.
- **Android APK Readiness:** Responsive mobile drawer & bottom tab navigation, touch-friendly device cards, configurable backend Server URL in **Settings**, and `@capacitor/android` integration.

---

## Project Structure

```
caterpillar 2/
├── .env.example                    # Environment configuration template
├── README.md
├── backend/
│   ├── requirements.txt
│   ├── db/
│   │   ├── init.sql                # PostgreSQL DDL, foreign keys, and indexes
│   │   └── init_db.py              # SQLAlchemy schema & initial defaults seeder
│   ├── app/
│   │   ├── main.py                 # FastAPI entrypoint, CORS, lifespan, WebSocket
│   │   ├── core/
│   │   │   ├── config.py           # Pydantic settings
│   │   │   ├── security.py         # Fernet credential encryption, bcrypt, JWT
│   │   │   └── logging_config.py
│   │   ├── db/
│   │   │   ├── session.py          # SQLAlchemy engine & session factory
│   │   │   └── models.py           # devices, device_status, device_history, alerts, discovery_logs, users, system_settings
│   │   ├── schemas/                # Pydantic request/response models
│   │   ├── services/
│   │   │   ├── oui_lookup.py       # IEEE OUI vendor lookup
│   │   │   ├── ping_service.py     # Async ICMP ping + Windows ping fallback
│   │   │   ├── snmp_service.py     # SNMPv3 MIB-II / Entity-MIB query engine
│   │   │   ├── arp_wmi_service.py  # ARP cache, reverse DNS, local subnets, optional WMI
│   │   │   ├── discovery_engine.py # Authorized subnet discovery orchestrator
│   │   │   ├── monitoring_engine.py# Configurable live ICMP loop & alert deduplication
│   │   │   └── ws_manager.py       # WebSocket broadcast manager
│   │   └── api/                    # REST routers (auth, devices, discovery, monitoring, alerts, settings)
│   └── tests/                      # Pytest automated test suite
└── frontend/
    ├── package.json
    ├── capacitor.config.ts         # Capacitor Android configuration
    ├── tailwind.config.js          # Industrial #101010 / #FFCC00 design tokens
    ├── vite.config.ts
    └── src/
        ├── config/apiConfig.ts     # Dynamic Server URL & WebSocket URL (Web + Android APK)
        ├── services/               # REST client & auto-reconnecting WebSocket client
        ├── context/                # Live monitoring state provider
        ├── components/             # Layout shell, Sidebar, TopBar, DeviceForm, badges
        └── pages/                  # Dashboard, Inventory, Add Device, Discovery, Live Monitoring, Device Details, Alerts, History, Settings
```

---

## Setup Instructions (Windows 11)

### 1. Prerequisites
- **Python 3.11+**
- **Node.js 20+** and **npm**
- **PostgreSQL 15+** running locally or on a reachable host

### 2. Configure Environment
Copy `.env.example` to `.env` in the project root and set strong values for `DATABASE_URL`, `JWT_SECRET_KEY`, `ENCRYPTION_KEY`, and `DEFAULT_ADMIN_PASSWORD`:

```powershell
Copy-Item .env.example .env
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

### 3. Initialize PostgreSQL Database
Create the database and apply the schema:

```powershell
psql -U postgres -c "CREATE DATABASE industrial_monitor;"
psql -U postgres -d industrial_monitor -f backend\db\init.sql
```

Then install Python dependencies and seed initial settings / optional admin user:

```powershell
cd backend
python -m pip install -r requirements.txt
python db\init_db.py
```

### 4. Install Frontend Dependencies

```powershell
cd ..\frontend
npm install
```

---

## Running the Application

### Start Backend (FastAPI + Live ICMP Engine + WebSockets)
From `backend/`:

```powershell
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### Start Frontend (React + Vite)
From `frontend/`:

```powershell
npm run dev
```

Open `http://localhost:5173` in your browser.

### Run Backend Automated Tests

```powershell
python -m pytest backend/tests -v
```

---

## Android APK Packaging (Capacitor)

> **Architecture Note:** Packaging the React frontend into an Android APK does **not** bundle or run the Python FastAPI monitoring engine inside the phone. Keep the FastAPI backend running on a reachable Windows/Linux server on your industrial LAN, then configure the Server URL (e.g., `http://192.168.0.102:8000`) inside the app's **Settings** page.

1. Build the production web bundle and initialize Capacitor Android (first time):

```powershell
cd frontend
npm run build
npx cap add android
```

2. Sync future frontend updates to Android:

```powershell
npm run cap:sync
```

3. Open in Android Studio to build or run an APK:

```powershell
npm run cap:android
```
