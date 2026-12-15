mod host;

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use tauri::Manager;

fn vault_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir)
}

fn vault_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(vault_dir(app)?.join("vault.qrv"))
}

fn backup_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(vault_dir(app)?.join("vault.qrv.bak"))
}

fn read_base64(path: &Path) -> Result<Option<String>, String> {
    if !path.exists() {
        return Ok(None);
    }
    let bytes = fs::read(path).map_err(|error| error.to_string())?;
    Ok(Some(STANDARD.encode(bytes)))
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("no parent directory")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let temp = path.with_extension("qrv.tmp");
    {
        let mut file = fs::File::create(&temp).map_err(|error| error.to_string())?;
        file.write_all(bytes).map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
    }

    if path.exists() {
        let backup = PathBuf::from(format!("{}.bak", path.display()));
        let _ = fs::copy(path, backup);
    }

    fs::rename(&temp, path).map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn load_vault(app: tauri::AppHandle) -> Result<Option<String>, String> {
    read_base64(&vault_file(&app)?)
}

#[tauri::command]
fn save_vault(app: tauri::AppHandle, data: String) -> Result<(), String> {
    let bytes = STANDARD.decode(data).map_err(|error| error.to_string())?;
    atomic_write(&vault_file(&app)?, &bytes)
}

#[tauri::command]
fn load_backup(app: tauri::AppHandle) -> Result<Option<String>, String> {
    read_base64(&backup_file(&app)?)
}

#[tauri::command]
fn save_backup(app: tauri::AppHandle, data: String) -> Result<(), String> {
    let bytes = STANDARD.decode(data).map_err(|error| error.to_string())?;
    atomic_write(&backup_file(&app)?, &bytes)
}

#[tauri::command]
fn delete_vault(app: tauri::AppHandle) -> Result<(), String> {
    let vault = vault_file(&app)?;
    let backup = backup_file(&app)?;
    for path in [vault.clone(), backup] {
        if path.exists() {
            fs::remove_file(path).map_err(|error| error.to_string())?;
        }
    }
    let temp = vault.with_extension("qrv.tmp");
    if temp.exists() {
        let _ = fs::remove_file(temp);
    }
    Ok(())
}

#[tauri::command]
fn vault_path(app: tauri::AppHandle) -> Result<String, String> {
    Ok(vault_file(&app)?.display().to_string())
}

pub struct HostController(pub Mutex<Option<Arc<host::HostState>>>);

#[tauri::command]
fn host_info(controller: tauri::State<'_, HostController>) -> Result<host::HostInfo, String> {
    let guard = controller.0.lock().map_err(|error| error.to_string())?;
    guard
        .as_ref()
        .map(|state| host::host_info(state.as_ref()))
        .ok_or_else(|| "local server is stopped".to_string())
}

#[tauri::command]
async fn stop_host_server(controller: tauri::State<'_, HostController>) -> Result<(), String> {
    let state = {
        let mut guard = controller.0.lock().map_err(|error| error.to_string())?;
        guard.take()
    };
    if let Some(state) = state {
        host::stop_host_and_wait(state.as_ref()).await;
    }
    Ok(())
}

#[tauri::command]
fn start_host_server(
    app: tauri::AppHandle,
    controller: tauri::State<'_, HostController>,
) -> Result<host::HostInfo, String> {
    let state = host::start_host(&app)?;
    let info = host::host_info(state.as_ref());
    let mut guard = controller.0.lock().map_err(|error| error.to_string())?;
    if let Some(previous) = guard.replace(state) {
        host::stop_host(previous.as_ref());
    }
    Ok(info)
}

#[tauri::command]
async fn save_export_file(suggested_name: String, data: String) -> Result<Option<String>, String> {
    let bytes = STANDARD.decode(data).map_err(|error| error.to_string())?;
    let path = tauri::async_runtime::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_file_name(&suggested_name)
            .save_file()
    })
    .await
    .map_err(|error| error.to_string())?;

    match path {
        Some(path) => {
            fs::write(&path, bytes).map_err(|error| error.to_string())?;
            Ok(Some(path.display().to_string()))
        }
        None => Ok(None),
    }
}

#[derive(serde::Serialize)]
struct PickedFile {
    name: String,
    data: String,
}

#[tauri::command]
async fn open_import_file() -> Result<Option<PickedFile>, String> {
    let path = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("qr-vault", &["qrv", "qrvs"])
            .pick_file()
    })
    .await
    .map_err(|error| error.to_string())?;

    let Some(path) = path else {
        return Ok(None);
    };

    let bytes = fs::read(&path).map_err(|error| error.to_string())?;
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("vault.qrv")
        .to_string();

    Ok(Some(PickedFile {
        name,
        data: STANDARD.encode(bytes),
    }))
}

fn cleanup_legacy_webview_cache(identifier: &str) {
    #[cfg(target_os = "windows")]
    {
        let Ok(local) = std::env::var("LOCALAPPDATA") else {
            return;
        };
        let Ok(appdata) = std::env::var("APPDATA") else {
            return;
        };
        let marker_dir = PathBuf::from(&appdata).join(identifier);
        let marker = marker_dir.join("sw-cleanup-v1");
        if marker.exists() {
            return;
        }

        // The old Tauri build registered the PWA service worker inside the
        // WebView. Its cache-first handler kept serving the old index.html
        // forever. Remove only the SW/cache directories, never IndexedDB
        // (which may still hold the pre-Rust vault for recovery).
        let webview = PathBuf::from(&local)
            .join(identifier)
            .join("EBWebView")
            .join("Default");
        for name in ["Service Worker", "Cache", "Code Cache"] {
            let path = webview.join(name);
            if path.exists() {
                let _ = fs::remove_dir_all(path);
            }
        }
        let _ = fs::create_dir_all(&marker_dir);
        let _ = fs::write(marker, "1");
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = identifier;
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    cleanup_legacy_webview_cache(&context.config().identifier);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![
            load_vault,
            save_vault,
            load_backup,
            save_backup,
            delete_vault,
            vault_path,
            host_info,
            start_host_server,
            stop_host_server,
            save_export_file,
            open_import_file
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            app.manage(HostController(Mutex::new(None)));

            match host::start_host(app.handle()) {
                Ok(state) => {
                    if let Ok(mut guard) = app.state::<HostController>().0.lock() {
                        *guard = Some(state);
                    }
                }
                Err(error) => {
                    log::error!("local host server did not start: {error}");
                }
            }

            Ok(())
        })
        .build(context)
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(controller) = app_handle.try_state::<HostController>() {
                if let Ok(mut guard) = controller.0.lock() {
                    if let Some(state) = guard.take() {
                        host::stop_host(state.as_ref());
                    }
                }
            }
        }
    });
}
