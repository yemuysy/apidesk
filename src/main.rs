#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[cfg(target_os = "macos")]
mod settings_menu;

use apidesk::{Desk, Draft, Reply, Result};

#[tauri::command]
async fn request(
    window: tauri::WebviewWindow,
    id: u32,
    draft: Draft,
    desk: tauri::State<'_, Desk>,
) -> Result<Reply> {
    if window.label() != "main" {
        return Err("failed");
    }
    desk.send(id, draft).await
}
#[tauri::command]
fn cancel(window: tauri::WebviewWindow, id: u32, desk: tauri::State<'_, Desk>) -> Result<()> {
    if window.label() != "main" {
        return Err("failed");
    }
    desk.cancel(id)
}

fn main() {
    let builder = tauri::Builder::default().manage(Desk::default());
    #[cfg(not(target_os = "macos"))]
    let builder = builder.invoke_handler(tauri::generate_handler![request, cancel]);
    #[cfg(target_os = "macos")]
    let builder = builder
        .setup(|app| {
            settings_menu::install(app)?;
            Ok(())
        })
        .on_window_event(settings_menu::cleanup)
        .invoke_handler(tauri::generate_handler![
            request,
            cancel,
            settings_menu::settings_language,
            settings_menu::dismiss_settings,
        ]);
    builder
        .run(tauri::generate_context!())
        .expect("ApiDesk could not start / ApiDesk 无法启动");
}
