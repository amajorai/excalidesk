use tauri::{Emitter, Manager};
#[cfg(any(target_os = "windows", target_os = "linux"))]
use tauri_plugin_decorum::WebviewWindowExt;

#[tauri::command]
async fn import_backup(app: tauri::AppHandle, zip_path: String) -> Result<(), String> {
    use std::io::Read;

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;

    let file =
        std::fs::File::open(&zip_path).map_err(|e| format!("Cannot open ZIP: {e}"))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("Invalid ZIP: {e}"))?;

    let total = archive.len();
    let mut extracted = 0usize;

    for i in 0..total {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();

        // Skip directories and files whose handles are permanently open on the
        // Rust side — they will be recreated cleanly on the next launch.
        if entry.is_dir() || name.ends_with(".db-shm") || name.ends_with(".db-wal") {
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
