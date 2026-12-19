fn start_fixture(app: &mut tauri::App) -> std::result::Result<(), Box<dyn std::error::Error>> {
    let config = &app.config().app.windows[0];
    assert!(!config.visible && !config.create);
    let profile = std::env::current_dir()?.join("webview2");
    let window = tauri::WebviewWindowBuilder::from_config(app, config)?
        .data_directory(profile)
        .build()?;
    assert!(!window.is_visible()?);
    Ok(())
}

#[tauri::command]
fn fixture_port() -> Result<u16> {
    std::env::var("APIDESK_FIXTURE_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .filter(|&n| n > 1024)
        .ok_or("failed")
}

#[tauri::command]
fn fixture_complete(window: tauri::WebviewWindow, steps: Vec<String>, passed: bool) -> Result<()> {
    use std::io::Write;
    use tauri::Manager;
    if window.is_visible().map_err(|_| "failed")?
        || steps.len() > 32
        || steps
            .iter()
            .any(|n| n.len() > 80 || !n.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
    {
        return Err("failed");
    }
    let mut file = std::fs::File::create_new("checks.json").map_err(|_| "failed")?;
    let data = serde_json::json!({"steps":steps,"passed":passed,"visible":false});
    file.write_all(data.to_string().as_bytes())
        .map_err(|_| "failed")?;
    drop(file);
    window.app_handle().exit(if passed { 0 } else { 1 });
    Ok(())
}
