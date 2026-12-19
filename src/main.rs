#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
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
fn cancel(id: u32, desk: tauri::State<'_, Desk>) -> Result<()> {
    desk.cancel(id)
}

fn main() {
    tauri::Builder::default()
        .manage(Desk::default())
        .invoke_handler(tauri::generate_handler![request, cancel])
        .run(tauri::generate_context!())
        .expect("ApiDesk could not start / ApiDesk 无法启动");
}
