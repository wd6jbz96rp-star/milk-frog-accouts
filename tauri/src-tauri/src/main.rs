#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io::Write;
use std::path::PathBuf;
use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
use tauri::Manager;

fn state_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(dir) = std::env::var("DKA_DATA_DIR") {
        let dir = PathBuf::from(dir);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        return Ok(dir.join("ledger.json"));
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("ledger.json"))
}

#[tauri::command]
fn load_state(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = state_path(&app)?;
    match fs::read_to_string(&path) {
        Ok(data) => Ok(Some(data)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
fn save_state(app: tauri::AppHandle, data: String) -> Result<(), String> {
    if data.len() > 200 * 1024 * 1024 {
        return Err("数据文件过大".into());
    }
    let path = state_path(&app)?;
    let tmp = path.with_file_name("ledger.json.tmp");
    {
        let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
        file.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
    }
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(serde::Serialize)]
struct PickedFile {
    name: String,
    text: String,
}

#[tauri::command]
async fn pick_import_file(kind: String) -> Result<Option<PickedFile>, String> {
    let mut dialog = rfd::AsyncFileDialog::new();
    if kind == "csv" {
        dialog = dialog.add_filter("CSV 表格", &["csv"]);
    } else {
        dialog = dialog.add_filter("JSON 备份", &["json"]);
    }
    let handle = match dialog.pick_file().await {
        Some(file) => file,
        None => return Ok(None),
    };
    let bytes = fs::read(handle.path()).map_err(|e| e.to_string())?;
    let text = match String::from_utf8(bytes) {
        Ok(text) => text,
        Err(err) => {
            let (decoded, _, _) = encoding_rs::GBK.decode(err.as_bytes());
            decoded.into_owned()
        }
    };
    Ok(Some(PickedFile {
        name: handle.file_name(),
        text,
    }))
}

#[tauri::command]
async fn save_text_file(filename: String, content: String, mime: String) -> Result<bool, String> {
    let mut dialog = rfd::AsyncFileDialog::new().set_file_name(&filename);
    if mime.contains("json") {
        dialog = dialog.add_filter("JSON 备份", &["json"]);
    } else if mime.contains("csv") {
        dialog = dialog.add_filter("CSV 表格", &["csv"]);
    }
    match dialog.save_file().await {
        Some(handle) => {
            fs::write(handle.path(), content.as_bytes()).map_err(|e| e.to_string())?;
            Ok(true)
        }
        None => Ok(false),
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let app_menu = Submenu::with_items(
                app,
                "奶娃记账",
                true,
                &[
                    &PredefinedMenuItem::about(app, Some("关于奶娃记账"), None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::hide(app, Some("隐藏奶娃记账"))?,
                    &PredefinedMenuItem::hide_others(app, Some("隐藏其他"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::quit(app, Some("退出奶娃记账"))?,
                ],
            )?;
            let edit_menu = Submenu::with_items(
                app,
                "编辑",
                true,
                &[
                    &PredefinedMenuItem::undo(app, Some("撤销"))?,
                    &PredefinedMenuItem::redo(app, Some("重做"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::cut(app, Some("剪切"))?,
                    &PredefinedMenuItem::copy(app, Some("复制"))?,
                    &PredefinedMenuItem::paste(app, Some("粘贴"))?,
                    &PredefinedMenuItem::select_all(app, Some("全选"))?,
                ],
            )?;
            let window_menu = Submenu::with_items(
                app,
                "窗口",
                true,
                &[
                    &PredefinedMenuItem::minimize(app, Some("最小化"))?,
                    &PredefinedMenuItem::close_window(app, Some("关闭"))?,
                ],
            )?;
            let menu = Menu::with_items(app, &[&app_menu, &edit_menu, &window_menu])?;
            app.set_menu(menu)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_state,
            save_state,
            save_text_file,
            pick_import_file
        ])
        .run(tauri::generate_context!())
        .expect("启动奶娃记账失败");
}
