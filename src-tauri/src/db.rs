use crate::models::{AppSettings, DownloadItem};
use parking_lot::Mutex;
use rusqlite::{params, Connection};
use std::collections::HashMap;
use std::path::PathBuf;

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open() -> Result<Self, String> {
        let mut dir = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
        dir.push("VoltDM");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let db_path = dir.join("voltdm.db");

        let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA temp_store = MEMORY;
            PRAGMA busy_timeout = 5000;

            CREATE TABLE IF NOT EXISTS downloads (
                id TEXT PRIMARY KEY,
                payload TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                payload TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS domain_limits (
                domain TEXT PRIMARY KEY,
                max_connections INTEGER NOT NULL
            );
            ",
        )
        .map_err(|e| e.to_string())?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn load_downloads(&self) -> Vec<DownloadItem> {
        let conn = self.conn.lock();
        let mut stmt = match conn.prepare("SELECT payload FROM downloads ORDER BY created_at DESC") {
            Ok(s) => s,
            Err(_) => return vec![],
        };

        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .ok();

        let mut items = Vec::new();
        if let Some(iter) = rows {
            for r in iter.flatten() {
                if let Ok(mut item) = serde_json::from_str::<DownloadItem>(&r) {
                    if item.status == "downloading" {
                        item.status = "paused".into();
                        item.speed = 0;
                        for seg in &mut item.segments {
                            seg.active = false;
                            seg.speed = 0;
                        }
                    }
                    if item.status == "completed" {
                        item.file_missing = !std::path::Path::new(&item.save_path).exists();
                    }
                    items.push(item);
                }
            }
        }
        items
    }

    pub fn save_download(&self, item: &DownloadItem) {
        if let Ok(json) = serde_json::to_string(item) {
            let conn = self.conn.lock();
            let _ = conn.execute(
                "INSERT OR REPLACE INTO downloads (id, payload, created_at) VALUES (?1, ?2, ?3)",
                params![item.id, json, item.created_at],
            );
        }
    }

    pub fn delete_download(&self, id: &str) {
        let conn = self.conn.lock();
        let _ = conn.execute("DELETE FROM downloads WHERE id = ?1", params![id]);
    }

    pub fn load_settings(&self) -> AppSettings {
        let conn = self.conn.lock();
        let res: Result<String, _> = conn.query_row(
            "SELECT payload FROM settings WHERE id = 1",
            [],
            |row| row.get(0),
        );
        match res {
            Ok(json) => serde_json::from_str(&json).unwrap_or_default(),
            Err(_) => AppSettings::default(),
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) {
        if let Ok(json) = serde_json::to_string(settings) {
            let conn = self.conn.lock();
            let _ = conn.execute(
                "INSERT OR REPLACE INTO settings (id, payload) VALUES (1, ?1)",
                params![json],
            );
        }
    }

    pub fn load_domain_limits(&self) -> HashMap<String, usize> {
        let conn = self.conn.lock();
        let mut map = HashMap::new();
        if let Ok(mut stmt) = conn.prepare("SELECT domain, max_connections FROM domain_limits") {
            if let Ok(rows) = stmt.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
            }) {
                for (domain, limit) in rows.flatten() {
                    if limit >= 1 {
                        map.insert(domain, (limit as usize).clamp(1, 32));
                    }
                }
            }
        }
        map
    }

    pub fn save_domain_limit(&self, domain: &str, max_connections: usize) {
        let conn = self.conn.lock();
        let _ = conn.execute(
            "INSERT OR REPLACE INTO domain_limits (domain, max_connections) VALUES (?1, ?2)",
            params![domain, max_connections as i64],
        );
    }
}
