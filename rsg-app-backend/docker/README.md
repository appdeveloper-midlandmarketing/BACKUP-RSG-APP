# RSG Backend Docker Setup

This directory contains the self-contained Docker configuration for the RSG Backend API and its supporting services (MySQL 8 and phpMyAdmin).

---

## 🚀 Quick Start

From within the `backend/docker` directory:

```bash
docker compose up -d --build
```

Or from the `backend` parent directory:

```bash
docker compose -f docker/docker-compose.yml up -d --build
```

---

## 🔌 Port Mapping & Port Conflict Fix (3306 ➔ 3307)

If you have a local MySQL, MariaDB, or XAMPP service running on Windows, port `3306` is already occupied on your host machine.

To eliminate this conflict:
- **Host Port 3307** is mapped to the container's MySQL (`3307:3306`).
- **Internal Docker Network:** Inside the Docker network, MySQL runs on the standard port `3306` (`rsg-db:3306`), so the backend connects to `rsg-db:3306` seamlessly without any port conflicts.
- If you use an external tool (DBeaver, MySQL Workbench, etc.) on your host to connect to the Docker MySQL, use port **`3307`**.

---

## 🌐 Endpoints & Default Credentials

| Service | Host URL | Description | Default Credentials |
| :--- | :--- | :--- | :--- |
| **Backend API** | [http://localhost:4000](http://localhost:4000) | Express & Prisma API | Health: `GET /health` |
| **Swagger API Docs** | [http://localhost:4000/api-docs](http://localhost:4000/api-docs) | Interactive API Tester | Login: `admin@rsg.com` / `admin@rsg.com` |
| **phpMyAdmin** | [http://localhost:8080](http://localhost:8080) | MySQL Database GUI | User: `rsg_user` / Password: `rsg_pass_2026`<br>Database: `rsg_db` |

---

## 🛠️ Management Commands

```bash
# Check container status
docker compose ps

# View backend logs
docker compose logs -f rsg-backend

# Stop containers (preserves database data)
docker compose stop

# Stop and remove containers
docker compose down

# Complete database reset (wipe volume & re-create)
docker compose down -v
docker compose up -d --build
```
