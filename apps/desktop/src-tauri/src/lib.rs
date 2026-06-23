use tauri::{Emitter, Manager};
#[cfg(any(target_os = "windows", target_os = "linux"))]
use tauri_plugin_decorum::WebviewWindowExt;

/// Top-level paths inside a backup ZIP that this app version no longer reads.
/// Older backups may still carry them; we silently drop them on extract so a
/// restore never resurrects an obsolete surface on disk. Kept in sync with
/// `RETIRED_DATA_SCHEMA_KEYS` / the removed entries in `lib/data-versions.ts`.
const RETIRED_BACKUP_PATHS: &[&str] = &["ai-projects/", "embeddings.db"];

/// True if a ZIP entry belongs to a retired surface and must not be restored.
fn is_retired_entry(name: &str) -> bool {
    RETIRED_BACKUP_PATHS
        .iter()
        .any(|p| name == *p || name.starts_with(p))
}

/// Reject the restore if the backup manifest declares any data-schema version
/// newer than what this running app supports. The JS layer performs the same
/// check before closing the DB, but `import_backup` is the actual destructive
/// operation, so it re-validates here (defense in depth) using the supported
/// versions the caller passes in — the TS `DATA_SCHEMA_VERSIONS` map stays the
/// single source of truth instead of being duplicated in Rust.
///
/// `supported_versions` maps surface key → highest version this app reads.
/// `retired_keys` are surface keys the app has dropped: present in old manifests
/// but tolerated (skipped) rather than rejected.
fn validate_manifest_compat(
    archive: &mut zip::ZipArchive<std::fs::File>,
    supported_versions: &std::collections::HashMap<String, u32>,
    retired_keys: &std::collections::HashSet<String>,
) -> Result<(), String> {
    use std::io::Read;

    let mut manifest_json = String::new();
    {
        let mut entry = match archive.by_name("manifest.json") {
            Ok(e) => e,
            // No manifest → legacy backup from before manifest support. The JS
            // layer already allows these; mirror that here.
            Err(_) => return Ok(()),
        };
        entry
            .read_to_string(&mut manifest_json)
            .map_err(|e| format!("Cannot read manifest.json: {e}"))?;
    }

    let manifest: serde_json::Value = serde_json::from_str(&manifest_json)
        .map_err(|_| {
            "Backup manifest is corrupt. Refusing to restore.".to_string()
        })?;

    let versions = match manifest.get("dataSchemaVersions") {
        Some(serde_json::Value::Object(map)) => map,
        // Missing/!object → nothing to gate on; let it through (JS already did).
        _ => return Ok(()),
    };

    for (key, value) in versions {
        if retired_keys.contains(key) {
            continue;
        }
        let backup_ver = match value.as_u64() {
            Some(v) => v as u32,
            None => continue,
        };
        match supported_versions.get(key) {
            None => {
                return Err(format!(
                    "This backup contains data type \"{key}\" (v{backup_ver}) that this version of the app doesn't recognise. Please update the app before restoring this backup."
                ));
            }
            Some(&current_ver) if backup_ver > current_ver => {
                return Err(format!(
                    "This backup requires {key} schema v{backup_ver} but you are running v{current_ver}. Please update the app before restoring this backup."
                ));
            }
            _ => {}
        }
    }

    Ok(())
}

#[tauri::command]
async fn import_backup(
    app: tauri::AppHandle,
    zip_path: String,
    supported_versions: std::collections::HashMap<String, u32>,
    retired_keys: Vec<String>,
) -> Result<(), String> {
    use std::io::Read;

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;

    let file =
        std::fs::File::open(&zip_path).map_err(|e| format!("Cannot open ZIP: {e}"))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("Invalid ZIP: {e}"))?;

    // Reject incompatible backups BEFORE writing anything to disk.
    let retired_set: std::collections::HashSet<String> =
        retired_keys.into_iter().collect();
    validate_manifest_compat(&mut archive, &supported_versions, &retired_set)?;

    let total = archive.len();
    let mut extracted = 0usize;

    for i in 0..total {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();

        // Skip directories and files whose handles are permanently open on the
        // Rust side — they will be recreated cleanly on the next launch. Also
        // skip retired surfaces so an old backup never writes obsolete data
        // (ai-projects/, embeddings.db) back onto disk.
        if entry.is_dir()
            || name.ends_with(".db-shm")
            || name.ends_with(".db-wal")
            || is_retired_entry(&name)
        {
            continue;
        }

        let out_path = app_data_dir.join(&name);
        if let Some(parent) = out_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }

        let mut buf = Vec::with_capacity(entry.size() as usize);
        entry
            .read_to_end(&mut buf)
            .map_err(|e| format!("Read entry {name}: {e}"))?;
        std::fs::write(&out_path, &buf)
            .map_err(|e| format!("Write {name}: {e}"))?;

        extracted += 1;
        let pct = (extracted * 100 / total.max(1)) as u8;
        let _ = app.emit(
            "import-progress",
            serde_json::json!({ "pct": pct, "name": name }),
        );
    }

    // Remove any stale WAL/SHM files that were NOT in the backup so SQLite
    // doesn't try to apply pages from the old database to the restored one.
    for fname in &["gallery.db-wal", "gallery.db-shm"] {
        let stale = app_data_dir.join(fname);
        if stale.exists() {
            let _ = std::fs::remove_file(&stale);
        }
    }

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_decorum::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_deep_link::init())
        .setup(|app| {
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            {
                let main_window = app.get_webview_window("main").unwrap();
                main_window.create_overlay_titlebar().unwrap();
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![import_backup])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
