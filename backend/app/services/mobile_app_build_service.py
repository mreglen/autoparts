"""Удалённая сборка мобильного APK через EAS Build (async, detached).

Скрипт scripts/mobile/eas_build_apk.py сам пишет state-файл
backend/var/mobile-app-build-job.json (running -> ok/error) и лог.
"""

from __future__ import annotations

import json
import logging
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

logger = logging.getLogger(__name__)

REPO_ROOT = Path(__file__).resolve().parent.parent.parent.parent
BACKEND_ROOT = REPO_ROOT / "backend"
load_dotenv(BACKEND_ROOT / ".env")
SCRIPT_PATH = REPO_ROOT / "scripts" / "mobile" / "eas_build_apk.py"
PUBLIC_DOWNLOADS = REPO_ROOT / "frontend" / "my-autoparts" / "public" / "downloads"
WEB_ROOT = Path(os.environ.get("MOBILE_APK_WEB_ROOT", "/var/www/my-autoparts"))

APPS = {
    "autoservice": {
        "mobile_dir": REPO_ROOT / "mobile" / "app",
        "state": BACKEND_ROOT / "var" / "mobile-app-build-job.json",
        "log": BACKEND_ROOT / "var" / "mobile-app-build.log",
        "apk_prefix": "sg-autoservice",
    },
    "seller": {
        "mobile_dir": REPO_ROOT / "mobile" / "seller",
        "state": BACKEND_ROOT / "var" / "mobile-seller-app-build-job.json",
        "log": BACKEND_ROOT / "var" / "mobile-seller-app-build.log",
        "apk_prefix": "sg-seller",
    },
    "evacuator": {
        "mobile_dir": REPO_ROOT / "mobile" / "evacuator",
        "state": BACKEND_ROOT / "var" / "mobile-evak-app-build-job.json",
        "log": BACKEND_ROOT / "var" / "mobile-evak-app-build.log",
        "apk_prefix": "sg-evak",
    },
}

SITE_SETTINGS_PREFIX = {
    "autoservice": "mobile_",
    "seller": "mobile_seller_",
    "evacuator": "mobile_evak_",
}


def _app_cfg(app: str) -> dict[str, Any]:
    return APPS.get(app) or APPS["autoservice"]


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _read_state(app: str) -> dict[str, Any] | None:
    try:
        path = _app_cfg(app)["state"]
        if not path.is_file():
            return None
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        logger.exception("Failed to read mobile app build state")
        return None


def _tail_log(app: str, max_lines: int = 60) -> list[str]:
    try:
        path = _app_cfg(app)["log"]
        if not path.is_file():
            return []
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []
    return [ln for ln in lines if ln.strip()][-max_lines:]


def _pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return True


def is_build_running(app: str = "autoservice") -> bool:
    if os.name == "nt":
        return False
    state = _read_state(app)
    if not state or state.get("status") != "running":
        return False
    pid = state.get("pid")
    if isinstance(pid, int) and _pid_alive(pid):
        return True
    try:
        proc = subprocess.run(
            ["pgrep", "-f", "eas_build_apk.py"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        return proc.returncode == 0 and bool((proc.stdout or "").strip())
    except Exception:
        logger.debug("pgrep eas_build_apk failed", exc_info=True)
        return False


def _latest_published_apk(app: str) -> dict[str, Any] | None:
    prefix = _app_cfg(app)["apk_prefix"]
    best: Path | None = None
    for directory in (PUBLIC_DOWNLOADS, WEB_ROOT / "downloads"):
        try:
            for apk in directory.glob(f"{prefix}-*.apk"):
                if best is None or apk.stat().st_mtime > best.stat().st_mtime:
                    best = apk
        except OSError:
            continue
    if best is None:
        return None
    stat = best.stat()
    return {
        "name": best.name,
        "size_bytes": stat.st_size,
        "updated_at": datetime.fromtimestamp(stat.st_mtime, timezone.utc)
        .replace(microsecond=0)
        .isoformat(),
        "url": f"/downloads/{best.name}",
    }


def check_can_run(app: str = "autoservice") -> tuple[bool, str | None]:
    mobile_dir = _app_cfg(app)["mobile_dir"]
    if os.name == "nt":
        return False, "Сборка APK доступна только на Linux-сервере"
    if not SCRIPT_PATH.is_file():
        return False, f"Скрипт сборки не найден: {SCRIPT_PATH}"
    if not (mobile_dir / "app.json").is_file():
        return False, f"Каталог mobile/{mobile_dir.name} не найден на сервере — нужен деплой репозитория"
    if not (mobile_dir / "node_modules").is_dir():
        return False, f"В mobile/{mobile_dir.name} нет node_modules — запустите обновление на сервере"
    if not os.environ.get("EXPO_TOKEN", "").strip():
        return False, "EXPO_TOKEN не задан — добавьте его в backend/.env на сервере"
    try:
        proc = subprocess.run(
            ["bash", "-lc", "command -v npx"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return False, "npx недоступен на сервере"
    if proc.returncode != 0 or not (proc.stdout or "").strip():
        return False, "npx недоступен на сервере"
    return True, None


def get_build_status(app: str = "autoservice") -> dict[str, Any]:
    running = is_build_running(app)
    state = _read_state(app) or {}
    status = state.get("status") or "idle"
    if running and status != "running":
        status = "running"
    elif not running and status == "running":
        # Процесс завершился, но state не обновлён (например, сервер перезагружался)
        status = "unknown"
    can_run, reason = check_can_run(app)
    return {
        "status": status,
        "running": running,
        "can_run": can_run and not running,
        "reason": reason,
        "started_at": state.get("started_at"),
        "finished_at": state.get("finished_at"),
        "version": state.get("version"),
        "build_id": state.get("build_id"),
        "apk": state.get("apk") or _latest_published_apk(app),
        "error": state.get("error"),
        "log_tail": _tail_log(app),
    }


def start_build(
    *,
    user_id: int | None = None,
    notes: str | None = None,
    app: str = "autoservice",
) -> dict[str, Any]:
    if is_build_running(app):
        raise RuntimeError("Сборка APK уже выполняется")

    can_run, reason = check_can_run(app)
    if not can_run:
        raise RuntimeError(reason or "Сборка APK недоступна")

    cfg = _app_cfg(app)
    cfg["state"].parent.mkdir(parents=True, exist_ok=True)
    cfg["log"].parent.mkdir(parents=True, exist_ok=True)

    env = dict(os.environ)
    env.setdefault("EXPO_NO_TELEMETRY", "1")
    cmd = [sys.executable, str(SCRIPT_PATH), "--app", app]
    if notes:
        cmd += ["--notes", notes]

    with open(cfg["log"], "ab") as log:
        log.write(f"\n--- {' '.join(cmd)} @ {_utc_now_iso()} ---\n".encode())
        log.flush()
        proc = subprocess.Popen(
            cmd,
            cwd=str(REPO_ROOT),
            stdout=log,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            start_new_session=True,
            close_fds=True,
            env=env,
        )

    _write_started_state(app, user_id=user_id, pid=proc.pid)
    logger.warning("Mobile APK build started app=%s user_id=%s pid=%s", app, user_id, proc.pid)
    return get_build_status(app)


_VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")
_MIN_APK_BYTES = 1024 * 1024


def publish_local_apk(
    *,
    app: str,
    apk_bytes: bytes,
    filename: str,
    version: str | None = None,
    notes: str | None = None,
) -> dict[str, Any]:
    """Публикует локально собранный APK и прописывает его в site_settings."""
    cfg = APPS.get(app)
    if cfg is None:
        raise RuntimeError(f"Неизвестное приложение: {app}")
    prefix = cfg["apk_prefix"]
    version = (version or "").strip()
    if not version:
        m = re.search(r"-(\d+\.\d+\.\d+)\.apk$", filename or "")
        version = m.group(1) if m else ""
    if not _VERSION_RE.match(version):
        raise RuntimeError("Не удалось определить версию APK — укажите её явно (X.Y.Z)")
    if len(apk_bytes) < _MIN_APK_BYTES:
        raise RuntimeError("Файл слишком маленький — это не APK")
    if apk_bytes[:2] != b"PK":
        raise RuntimeError("Файл не похож на APK (нет ZIP-сигнатуры)")

    name = f"{prefix}-{version}.apk"
    PUBLIC_DOWNLOADS.mkdir(parents=True, exist_ok=True)
    targets = [PUBLIC_DOWNLOADS / name]
    web_dir = WEB_ROOT / "downloads"
    try:
        web_dir.mkdir(parents=True, exist_ok=True)
        targets.append(web_dir / name)
    except OSError as e:
        logger.warning("Cannot prepare %s: %s", web_dir, e)
    for target in targets:
        target.write_bytes(apk_bytes)

    from app.db.database import SessionLocal
    from app.utils.site_settings_db import get_or_create_site_settings

    db = SessionLocal()
    try:
        row = get_or_create_site_settings(db)
        settings_prefix = SITE_SETTINGS_PREFIX[app]
        setattr(row, f"{settings_prefix}apk_version", version)
        setattr(row, f"{settings_prefix}apk_url", f"/downloads/{name}")
        if notes:
            setattr(row, f"{settings_prefix}apk_notes", notes)
        db.commit()
    finally:
        db.close()

    logger.warning("Local APK published app=%s version=%s file=%s", app, version, name)
    return {"version": version, "url": f"/downloads/{name}", "name": name}


def _write_started_state(app: str, *, user_id: int | None, pid: int) -> None:
    state_path = _app_cfg(app)["state"]
    payload = {
        "status": "running",
        "started_at": _utc_now_iso(),
        "started_by_user_id": user_id,
        "pid": pid,
        "version": None,
        "build_id": None,
        "apk": None,
        "error": None,
    }
    tmp = state_path.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(state_path)
