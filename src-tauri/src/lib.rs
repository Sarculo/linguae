use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use linguae_core::{
    check_for_update, download_release_asset, launch_desktop_installer, AppKind, AppSettings,
    DictionaryFile, DictionarySyncRecord, InstallUpdateResult, LocalConflict, LocalFileStorage,
    NoteItem, NoteSyncRecord, StarDictCachePackWire, TextDocument, TextSyncRecord,
    UpdateCheckResult, APP_VERSION,
};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tauri::{Manager, State};

struct AppState {
    storage: LocalFileStorage,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HttpRequestInput {
    method: String,
    url: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    body_base64: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpResponseOutput {
    status: u16,
    ok: bool,
    headers: HashMap<String, String>,
    body_base64: String,
}

/// Native zero-CORS HTTP proxy for WebDAV and Wiktionary requests.
#[tauri::command]
fn linguae_http_request(request: HttpRequestInput) -> Result<HttpResponseOutput, String> {
    let method = Method::from_bytes(request.method.as_bytes()).map_err(|e| e.to_string())?;
    let client = reqwest::blocking::Client::builder()
        .build()
        .map_err(|e| e.to_string())?;
    let mut rb = client.request(method, &request.url);
    for (k, v) in &request.headers {
        rb = rb.header(k.as_str(), v.as_str());
    }
    if let Some(b64) = &request.body_base64 {
        let bytes = BASE64.decode(b64).map_err(|e| e.to_string())?;
        rb = rb.body(bytes);
    }
    let res = rb.send().map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let ok = res.status().is_success();
    let mut headers = HashMap::new();
    for (k, v) in res.headers() {
        if let Ok(val) = v.to_str() {
            headers.insert(k.as_str().to_lowercase(), val.to_string());
        }
    }
    let body = res.bytes().map_err(|e| e.to_string())?;
    Ok(HttpResponseOutput {
        status,
        ok,
        headers,
        body_base64: BASE64.encode(&body),
    })
}

#[tauri::command]
fn linguae_storage_list_texts(
    state: State<'_, AppState>,
    include_deleted: bool,
) -> Result<Vec<TextDocument>, String> {
    state.storage.list_texts(include_deleted)
}

#[tauri::command]
fn linguae_storage_get_text(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<TextDocument>, String> {
    state.storage.get_text(&id)
}

#[tauri::command]
fn linguae_storage_put_text(
    state: State<'_, AppState>,
    doc: TextDocument,
    mark_dirty: bool,
) -> Result<(), String> {
    state.storage.put_text(&doc, mark_dirty)
}

#[tauri::command]
fn linguae_storage_delete_text(
    state: State<'_, AppState>,
    id: String,
    now: String,
) -> Result<(), String> {
    state.storage.delete_text(&id, Some(&now))
}

#[tauri::command]
fn linguae_storage_list_dictionaries(
    state: State<'_, AppState>,
) -> Result<Vec<DictionaryFile>, String> {
    state.storage.list_dictionaries()
}

#[tauri::command]
fn linguae_storage_get_dictionary(
    state: State<'_, AppState>,
    language: String,
) -> Result<Option<DictionaryFile>, String> {
    state.storage.get_dictionary(&language)
}

#[tauri::command]
fn linguae_storage_put_dictionary(
    state: State<'_, AppState>,
    file: DictionaryFile,
    mark_dirty: bool,
) -> Result<(), String> {
    state.storage.put_dictionary(&file, mark_dirty)
}

#[tauri::command]
fn linguae_storage_list_notes(
    state: State<'_, AppState>,
    include_deleted: bool,
) -> Result<Vec<NoteItem>, String> {
    state.storage.list_notes(include_deleted)
}

#[tauri::command]
fn linguae_storage_get_note(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<NoteItem>, String> {
    state.storage.get_note(&id)
}

#[tauri::command]
fn linguae_storage_put_note(
    state: State<'_, AppState>,
    note: NoteItem,
    mark_dirty: bool,
) -> Result<(), String> {
    state.storage.put_note(&note, mark_dirty)
}

#[tauri::command]
fn linguae_storage_delete_note(
    state: State<'_, AppState>,
    id: String,
    now: String,
) -> Result<(), String> {
    state.storage.delete_note(&id, Some(&now))
}

#[tauri::command]
fn linguae_storage_get_note_sync(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<NoteSyncRecord>, String> {
    state.storage.get_note_sync_record(&id)
}

#[tauri::command]
fn linguae_storage_list_note_sync(
    state: State<'_, AppState>,
) -> Result<Vec<NoteSyncRecord>, String> {
    state.storage.list_note_sync_records()
}

#[tauri::command]
fn linguae_storage_put_note_sync(
    state: State<'_, AppState>,
    record: NoteSyncRecord,
) -> Result<(), String> {
    state.storage.put_note_sync_record(&record)
}

#[tauri::command]
fn linguae_storage_list_conflicts(
    state: State<'_, AppState>,
) -> Result<Vec<LocalConflict>, String> {
    state.storage.list_conflicts()
}

#[tauri::command]
fn linguae_storage_add_conflicts(
    state: State<'_, AppState>,
    conflicts: Vec<LocalConflict>,
) -> Result<(), String> {
    state.storage.add_conflicts(&conflicts)
}

#[tauri::command]
fn linguae_storage_replace_conflicts(
    state: State<'_, AppState>,
    conflicts: Vec<LocalConflict>,
) -> Result<(), String> {
    state.storage.replace_conflicts(&conflicts)
}

#[tauri::command]
fn linguae_storage_get_text_sync(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<TextSyncRecord>, String> {
    state.storage.get_text_sync_record(&id)
}

#[tauri::command]
fn linguae_storage_list_text_sync(
    state: State<'_, AppState>,
) -> Result<Vec<TextSyncRecord>, String> {
    state.storage.list_text_sync_records()
}

#[tauri::command]
fn linguae_storage_put_text_sync(
    state: State<'_, AppState>,
    record: TextSyncRecord,
) -> Result<(), String> {
    state.storage.put_text_sync_record(&record)
}

#[tauri::command]
fn linguae_storage_get_dict_sync(
    state: State<'_, AppState>,
    language: String,
) -> Result<Option<DictionarySyncRecord>, String> {
    state.storage.get_dict_sync_record(&language)
}

#[tauri::command]
fn linguae_storage_list_dict_sync(
    state: State<'_, AppState>,
) -> Result<Vec<DictionarySyncRecord>, String> {
    state.storage.list_dict_sync_records()
}

#[tauri::command]
fn linguae_storage_put_dict_sync(
    state: State<'_, AppState>,
    record: DictionarySyncRecord,
) -> Result<(), String> {
    state.storage.put_dict_sync_record(&record)
}

#[tauri::command]
fn linguae_storage_stardict_list(
    state: State<'_, AppState>,
) -> Result<Vec<StarDictCachePackWire>, String> {
    state.storage.list_stardict_packs()
}

#[tauri::command]
fn linguae_storage_stardict_get(
    state: State<'_, AppState>,
    name: String,
) -> Result<Option<StarDictCachePackWire>, String> {
    state.storage.get_stardict_pack(&name)
}

#[tauri::command]
fn linguae_storage_stardict_put(
    state: State<'_, AppState>,
    pack: StarDictCachePackWire,
) -> Result<(), String> {
    state.storage.put_stardict_pack(&pack)
}

#[tauri::command]
fn linguae_storage_stardict_delete(
    state: State<'_, AppState>,
    name: String,
) -> Result<(), String> {
    state.storage.delete_stardict_pack(&name)
}

#[tauri::command]
fn linguae_storage_settings_get(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.storage.get_settings()
}

#[tauri::command]
fn linguae_storage_settings_put(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<(), String> {
    state.storage.put_settings(&settings)
}

#[tauri::command]
fn linguae_storage_password_get(state: State<'_, AppState>) -> Result<String, String> {
    state.storage.get_webdav_password()
}

#[tauri::command]
fn linguae_storage_password_set(
    state: State<'_, AppState>,
    password: String,
) -> Result<(), String> {
    state.storage.set_webdav_password(&password)
}

#[tauri::command]
fn linguae_storage_github_token_get(state: State<'_, AppState>) -> Result<String, String> {
    state.storage.get_github_token()
}

#[tauri::command]
fn linguae_storage_github_token_set(
    state: State<'_, AppState>,
    token: String,
) -> Result<(), String> {
    state.storage.set_github_token(&token)
}

#[tauri::command]
fn linguae_get_app_version() -> String {
    APP_VERSION.to_string()
}

#[tauri::command]
fn linguae_check_for_update(state: State<'_, AppState>) -> Result<UpdateCheckResult, String> {
    let settings = state.storage.get_settings()?;
    let token = state.storage.get_github_token()?;
    check_for_update(&settings.update_repo, APP_VERSION, AppKind::TauriDesktop, &token)
}

#[tauri::command]
fn linguae_download_and_install_update(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    check: UpdateCheckResult,
) -> Result<InstallUpdateResult, String> {
    let token = state.storage.get_github_token()?;
    let dl_dir = std::env::temp_dir().join("linguae-update");
    let (path, sha256_verified) = download_release_asset(&check, &token, &dl_dir)?;
    let asset_name = check.asset_name.clone().unwrap_or_default();
    let (action_taken, should_exit_app) = launch_desktop_installer(&path)?;

    if should_exit_app {
        let handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(800));
            handle.exit(0);
        });
    }

    Ok(InstallUpdateResult {
        downloaded_path: path.display().to_string(),
        asset_name,
        sha256_verified,
        action_taken,
        should_exit_app,
    })
}

const LEGACY_SW_CLEANUP_JS: &str = r#"(function(){
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.getRegistrations().then(async function(regs){
    if (!regs || regs.length === 0) return;
    await Promise.all(regs.map(function(r){ return r.unregister(); }));
    if (typeof caches !== 'undefined') {
      var keys = await caches.keys();
      await Promise.all(keys.map(function(k){ return caches.delete(k); }));
    }
    window.location.reload();
  }).catch(function(){});
})();"#;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                let _ = webview.eval(LEGACY_SW_CLEANUP_JS);
            }
        })
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| LocalFileStorage::default_data_dir());
            let storage = LocalFileStorage::open(data_dir)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            app.manage(AppState { storage });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            linguae_http_request,
            linguae_storage_list_texts,
            linguae_storage_get_text,
            linguae_storage_put_text,
            linguae_storage_delete_text,
            linguae_storage_list_dictionaries,
            linguae_storage_get_dictionary,
            linguae_storage_put_dictionary,
            linguae_storage_list_notes,
            linguae_storage_get_note,
            linguae_storage_put_note,
            linguae_storage_delete_note,
            linguae_storage_get_note_sync,
            linguae_storage_list_note_sync,
            linguae_storage_put_note_sync,
            linguae_storage_list_conflicts,
            linguae_storage_add_conflicts,
            linguae_storage_replace_conflicts,
            linguae_storage_get_text_sync,
            linguae_storage_list_text_sync,
            linguae_storage_put_text_sync,
            linguae_storage_get_dict_sync,
            linguae_storage_list_dict_sync,
            linguae_storage_put_dict_sync,
            linguae_storage_stardict_list,
            linguae_storage_stardict_get,
            linguae_storage_stardict_put,
            linguae_storage_stardict_delete,
            linguae_storage_settings_get,
            linguae_storage_settings_put,
            linguae_storage_password_get,
            linguae_storage_password_set,
            linguae_storage_github_token_get,
            linguae_storage_github_token_set,
            linguae_get_app_version,
            linguae_check_for_update,
            linguae_download_and_install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Linguae Tauri application");
}
