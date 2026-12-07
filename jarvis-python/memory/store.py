import sqlite3
import json
from typing import Optional
from datetime import datetime, timezone
from config import MEMORY_DB_PATH


def get_connection():
    conn = sqlite3.connect(str(MEMORY_DB_PATH))
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_connection()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS preferences (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS app_websites (
            app TEXT PRIMARY KEY,
            url TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS conversations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            timestamp TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS reminders (
            id TEXT PRIMARY KEY,
            message TEXT NOT NULL,
            trigger_time TEXT,
            cron_expr TEXT,
            active INTEGER DEFAULT 1,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS episodic_memory (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            event_type TEXT NOT NULL,
            query TEXT NOT NULL,
            action TEXT NOT NULL,
            reason TEXT
        );
    """)
    conn.commit()
    conn.close()


def get_app_website(app: str) -> str:
    conn = get_connection()
    try:
        row = conn.execute("SELECT url FROM app_websites WHERE app = ?", (app,)).fetchone()
        return row["url"] if row else ""
    finally:
        conn.close()


def save_app_website(app: str, url: str):
    conn = get_connection()
    try:
        with conn:
            conn.execute("INSERT OR REPLACE INTO app_websites (app, url) VALUES (?, ?)", (app, url))
    finally:
        conn.close()


def load_memory() -> dict:
    conn = get_connection()
    rows = conn.execute("SELECT key, value FROM preferences").fetchall()
    conn.close()
    return {row["key"]: row["value"] for row in rows}


def save_memory(key: str, value: str):
    conn = get_connection()
    conn.execute(
        "INSERT OR REPLACE INTO preferences (key, value, updated_at) VALUES (?, ?, ?)",
        (key, value, datetime.now(timezone.utc).isoformat()),
    )
    conn.commit()
    conn.close()


def save_conversation(role: str, content: str):
    conn = get_connection()
    conn.execute(
        "INSERT INTO conversations (role, content, timestamp) VALUES (?, ?, ?)",
        (role, content, datetime.now(timezone.utc).isoformat()),
    )
    conn.commit()
    conn.close()


def get_recent_history(limit: int = 10) -> list:
    conn = get_connection()
    rows = conn.execute(
        "SELECT role, content FROM conversations ORDER BY id DESC LIMIT ?",
        (limit,),
    ).fetchall()
    conn.close()
    return [{"sender": r["role"], "text": r["content"]} for r in reversed(rows)]


def save_reminder(id: str, message: str, trigger_time: Optional[str], cron_expr: Optional[str], active: int = 1):
    conn = get_connection()
    conn.execute(
        "INSERT OR REPLACE INTO reminders (id, message, trigger_time, cron_expr, active, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        (id, message, trigger_time, cron_expr, active, datetime.now(timezone.utc).isoformat()),
    )
    conn.commit()
    conn.close()


def load_active_reminders() -> list:
    conn = get_connection()
    rows = conn.execute("SELECT id, message, trigger_time, cron_expr FROM reminders WHERE active = 1").fetchall()
    conn.close()
    return [dict(row) for row in rows]


def delete_reminder(id: str):
    conn = get_connection()
    conn.execute("UPDATE reminders SET active = 0 WHERE id = ?", (id,))
    conn.commit()
    conn.close()


def save_episodic_event(event_type: str, query: str, action: str, reason: str = ""):
    conn = get_connection()
    conn.execute(
        "INSERT INTO episodic_memory (timestamp, event_type, query, action, reason) VALUES (?, ?, ?, ?, ?)",
        (datetime.now(timezone.utc).isoformat(), event_type, query, action, reason),
    )
    conn.commit()
    conn.close()


def search_episodic_memory(search_term: str, limit: int = 10) -> list:
    conn = get_connection()
    # Search across event_type, query, action, and reason
    pattern = f"%{search_term}%"
    rows = conn.execute(
        """
        SELECT timestamp, event_type, query, action, reason 
        FROM episodic_memory 
        WHERE event_type LIKE ? OR query LIKE ? OR action LIKE ? OR reason LIKE ? 
        ORDER BY id DESC LIMIT ?
        """,
        (pattern, pattern, pattern, pattern, limit)
    ).fetchall()
    conn.close()
    return [dict(row) for row in rows]
