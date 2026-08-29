pub mod ai;
pub mod close_behavior;
pub mod commands;
pub mod db;
pub mod error;
pub mod formulas;
pub mod git;
pub mod markdown;
pub mod models;
pub mod path_safety;
pub mod question_bank;
pub mod state_machine;

use close_behavior::CloseBehaviorState;
use db::Database;
use models::CloseBehavior;
use question_bank::QuestionBankState;
use std::path::{Path, PathBuf};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};

const TRAY_SHOW_ID: &str = "tray-show";
const TRAY_QUIT_ID: &str = "tray-quit";

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub const WINDOWS_DEFAULT_NOTES_PATH: &str = "D:/work/ai-work/documents/cfa-notes";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RuntimePlatform {
    Windows,
    Macos,
    Other,
}

#[cfg(target_os = "windows")]
const CURRENT_PLATFORM: RuntimePlatform = RuntimePlatform::Windows;
#[cfg(target_os = "macos")]
const CURRENT_PLATFORM: RuntimePlatform = RuntimePlatform::Macos;
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
const CURRENT_PLATFORM: RuntimePlatform = RuntimePlatform::Other;

pub fn portable_root(executable: &Path) -> Option<PathBuf> {
    portable_root_for(executable, CURRENT_PLATFORM)
}

pub fn portable_root_for(executable: &Path, platform: RuntimePlatform) -> Option<PathBuf> {
    let candidate = match platform {
        RuntimePlatform::Macos => macos_bundle_root(executable)?,
        RuntimePlatform::Windows | RuntimePlatform::Other => executable.parent()?.to_path_buf(),
    };
    candidate
        .join("portable.flag")
        .is_file()
        .then_some(candidate)
}

fn macos_bundle_root(executable: &Path) -> Option<PathBuf> {
    let macos_dir = executable.parent()?;
    let contents_dir = macos_dir.parent()?;
    let app_dir = contents_dir.parent()?;
    if executable.file_name()? != "cfa-tool"
        || macos_dir.file_name()? != "MacOS"
        || contents_dir.file_name()? != "Contents"
        || app_dir.file_name()? != "CFA Tool.app"
    {
        return None;
    }
    app_dir.parent().map(Path::to_path_buf)
}

pub fn database_path_for(
    executable: &Path,
    app_data_dir: &Path,
    platform: RuntimePlatform,
) -> PathBuf {
    portable_root_for(executable, platform)
        .map(|root| root.join("data").join("cfa-tool.sqlite3"))
        .unwrap_or_else(|| app_data_dir.join("cfa-tool.sqlite3"))
}

pub fn database_path(executable: &Path, app_data_dir: &Path) -> PathBuf {
    database_path_for(executable, app_data_dir, CURRENT_PLATFORM)
}

pub fn default_notes_path_for(executable: &Path, platform: RuntimePlatform) -> String {
    match platform {
        RuntimePlatform::Windows => WINDOWS_DEFAULT_NOTES_PATH.to_string(),
        RuntimePlatform::Macos => portable_root_for(executable, platform)
            .map(|root| root.join("notes"))
            .filter(|notes| notes.is_dir())
            .map(|notes| notes.to_string_lossy().into_owned())
            .unwrap_or_default(),
        RuntimePlatform::Other => String::new(),
    }
}

pub fn default_notes_path(executable: &Path) -> String {
    default_notes_path_for(executable, CURRENT_PLATFORM)
}

pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let executable = std::env::current_exe()?;
            let app_data_dir = app.path().app_data_dir()?;
            let database_path = database_path(&executable, &app_data_dir);
            let database = Database::open(&database_path).map_err(|error| {
                std::io::Error::other(format!(
                    "could not open CFA Tool data at {}: {error}",
                    database_path.display()
                ))
            })?;
            app.manage(database);
            app.manage(CloseBehaviorState::default());
            app.manage(QuestionBankState::default());

            let show_item = MenuItem::with_id(app, TRAY_SHOW_ID, "显示主窗口", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, TRAY_QUIT_ID, "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;
            let icon = app
                .default_window_icon()
                .cloned()
                .ok_or_else(|| std::io::Error::other("default window icon is not configured"))?;
            TrayIconBuilder::with_id("main-tray")
                .icon(icon)
                .tooltip("CFA Tool")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .build(app)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id() == TRAY_SHOW_ID {
                show_main_window(app);
            } else if event.id() == TRAY_QUIT_ID {
                app.exit(0);
            }
        })
        .on_tray_icon_event(|app, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => show_main_window(app),
            _ => {}
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                match window.state::<CloseBehaviorState>().get() {
                    CloseBehavior::MinimizeToTray => {
                        let _ = window.hide();
                    }
                    CloseBehavior::Quit => window.app_handle().exit(0),
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::show_question_bank,
            commands::set_question_bank_bounds,
            commands::hide_question_bank,
            commands::close_question_bank,
            commands::capture_question_bank_login,
            commands::question_bank_credential_status,
            commands::save_question_bank_credential,
            commands::dismiss_question_bank_credential,
            commands::delete_question_bank_credential,
            commands::default_notes_path,
            commands::add_repository,
            commands::list_repositories,
            commands::remove_repository,
            commands::index_repository,
            commands::list_documents,
            commands::search_documents,
            commands::read_document,
            commands::list_highlights,
            commands::create_highlight,
            commands::update_highlight_color,
            commands::delete_highlight,
            commands::read_attachment,
            commands::parse_markdown,
            commands::git_status,
            commands::git_sync,
            commands::load_attachment,
            commands::create_correction,
            commands::transition_correction,
            commands::list_corrections,
            commands::save_api_key,
            commands::delete_api_key,
            commands::api_key_status,
            commands::close_behavior_status,
            commands::set_close_behavior,
            commands::generate_notes,
            commands::verify_answer,
            commands::test_ai_connection,
            commands::answer_question,
            commands::list_assistant_history,
            commands::generate_daily_focus,
            commands::list_daily_focus_history,
            commands::list_formulas,
            commands::enrich_formulas_ai,
        ])
        .build(tauri::generate_context!())
        .expect("error while building CFA Tool");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen {
            has_visible_windows,
            ..
        } = event
        {
            if !has_visible_windows {
                show_main_window(app_handle);
            }
        }

        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });
}
