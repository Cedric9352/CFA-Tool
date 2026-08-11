use crate::error::{AppError, AppResult, CommandError, CommandResult};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use tauri::ipc::CapabilityBuilder;
use tauri::{Manager, Webview};
use zeroize::Zeroizing;

pub const WEBVIEW_LABEL: &str = "question-bank";
const MAIN_WINDOW_LABEL: &str = "main";
const KEYRING_SERVICE: &str = "com.cfatool.desktop.question-bank";
const MAX_USERNAME_BYTES: usize = 512;
const MAX_PASSWORD_BYTES: usize = 4_096;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum QuestionBankCredentialPrompt {
    #[default]
    None,
    Save,
    Update,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct QuestionBankCredentialStatus {
    pub configured: bool,
    pub prompt: QuestionBankCredentialPrompt,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct QuestionBankUrlInput {
    pub url: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CaptureQuestionBankLoginInput {
    pub generation: u64,
    pub username: String,
    pub password: String,
}

struct Credential {
    username: Zeroizing<String>,
    password: Zeroizing<String>,
}

struct QuestionBankStateInner {
    origin: Option<String>,
    generation: u64,
    pending: Option<Credential>,
    prompt: QuestionBankCredentialPrompt,
    configured_origins: HashMap<String, bool>,
    capability_origins: HashSet<String>,
}

impl Default for QuestionBankStateInner {
    fn default() -> Self {
        Self {
            origin: None,
            generation: 0,
            pending: None,
            prompt: QuestionBankCredentialPrompt::None,
            configured_origins: HashMap::new(),
            capability_origins: HashSet::new(),
        }
    }
}

#[derive(Default)]
pub struct QuestionBankState {
    inner: Mutex<QuestionBankStateInner>,
}

impl QuestionBankState {
    pub fn configure_session(&self, origin: &str) -> u64 {
        let mut inner = self.lock();
        if inner.origin.as_deref() != Some(origin) || inner.generation == 0 {
            inner.generation = next_generation(inner.generation);
            inner.origin = Some(origin.to_string());
            inner.pending = None;
            inner.prompt = QuestionBankCredentialPrompt::None;
        }
        inner.generation
    }

    pub fn reset_session(&self) {
        let mut inner = self.lock();
        inner.generation = next_generation(inner.generation);
        inner.origin = None;
        inner.pending = None;
        inner.prompt = QuestionBankCredentialPrompt::None;
    }

    pub fn generation_for_origin(&self, origin: &str) -> Option<u64> {
        let inner = self.lock();
        (inner.origin.as_deref() == Some(origin)).then_some(inner.generation)
    }

    pub fn ensure_capture_capability(&self, app: &tauri::AppHandle, origin: &str) -> AppResult<()> {
        let mut inner = self.lock();
        if inner.capability_origins.contains(origin) {
            return Ok(());
        }

        let origin_hash = origin_hash(origin);
        app.add_capability(
            CapabilityBuilder::new(format!("question-bank-capture-{origin_hash}"))
                .local(false)
                .webview(WEBVIEW_LABEL)
                .remote(format!("{origin}/*"))
                .permission("allow-capture-question-bank-login"),
        )
        .map_err(|error| {
            AppError::ExternalService(format!(
                "could not register question bank capability: {error}"
            ))
        })?;
        inner.capability_origins.insert(origin.to_string());
        Ok(())
    }

    pub fn capture(
        &self,
        source_origin: &str,
        input: CaptureQuestionBankLoginInput,
    ) -> AppResult<QuestionBankCredentialStatus> {
        validate_capture_input(&input)?;
        {
            let inner = self.lock();
            if inner.origin.as_deref() != Some(source_origin)
                || inner.generation != input.generation
            {
                return Err(AppError::InvalidInput(
                    "question bank credential capture session is stale".into(),
                ));
            }
        }

        let stored = load_credential(source_origin)?;
        let configured = stored.is_some();
        let username = if input.username.trim().is_empty() {
            stored
                .as_ref()
                .map(|credential| credential.username.as_str())
                .ok_or_else(|| {
                    AppError::InvalidInput(
                        "a username is required before credentials can be saved".into(),
                    )
                })?
                .to_string()
        } else {
            input.username.trim().to_string()
        };
        let submitted = Credential {
            username: Zeroizing::new(username),
            password: Zeroizing::new(input.password),
        };

        let mut inner = self.lock();
        if inner.origin.as_deref() != Some(source_origin) || inner.generation != input.generation {
            return Err(AppError::InvalidInput(
                "question bank credential capture session is stale".into(),
            ));
        }

        inner
            .configured_origins
            .insert(source_origin.to_string(), configured);
        if stored.as_ref().is_some_and(|credential| {
            credential.username.as_str() == submitted.username.as_str()
                && credential.password.as_str() == submitted.password.as_str()
        }) {
            inner.pending = None;
            inner.prompt = QuestionBankCredentialPrompt::None;
        } else {
            inner.prompt = if stored.is_some() {
                QuestionBankCredentialPrompt::Update
            } else {
                QuestionBankCredentialPrompt::Save
            };
            inner.pending = Some(submitted);
        }

        Ok(status_from_inner(&inner, configured))
    }

    pub fn status(&self, origin: &str) -> AppResult<QuestionBankCredentialStatus> {
        let cached = {
            let inner = self.lock();
            inner.configured_origins.get(origin).copied()
        };
        if let Some(configured) = cached {
            let inner = self.lock();
            return Ok(status_from_inner_for_origin(&inner, origin, configured));
        }
        let configured = load_credential(origin)?.is_some();
        let mut inner = self.lock();
        inner
            .configured_origins
            .insert(origin.to_string(), configured);
        Ok(status_from_inner_for_origin(&inner, origin, configured))
    }

    pub fn save_pending(&self) -> AppResult<QuestionBankCredentialStatus> {
        let mut inner = self.lock();
        let origin = inner
            .origin
            .as_deref()
            .ok_or_else(|| AppError::NotFound("no active question bank session".into()))?
            .to_string();
        let pending = inner.pending.as_ref().ok_or_else(|| {
            AppError::NotFound("no pending question bank credential to save".into())
        })?;
        save_credential(&origin, pending)?;
        inner.configured_origins.insert(origin, true);
        inner.pending = None;
        inner.prompt = QuestionBankCredentialPrompt::None;
        Ok(status_from_inner(&inner, true))
    }

    pub fn dismiss_pending(&self) -> AppResult<QuestionBankCredentialStatus> {
        let (origin, cached) = {
            let inner = self.lock();
            let origin = inner.origin.clone();
            let cached = origin
                .as_deref()
                .and_then(|value| inner.configured_origins.get(value).copied());
            (origin, cached)
        };
        let configured = match (origin.as_deref(), cached) {
            (_, Some(configured)) => configured,
            (Some(origin), None) => load_credential(origin)?.is_some(),
            (None, None) => false,
        };
        let mut inner = self.lock();
        if let Some(origin) = origin {
            inner.configured_origins.insert(origin, configured);
        }
        inner.pending = None;
        inner.prompt = QuestionBankCredentialPrompt::None;
        Ok(status_from_inner(&inner, configured))
    }

    pub fn delete(&self, origin: &str) -> AppResult<QuestionBankCredentialStatus> {
        delete_credential(origin)?;
        let mut inner = self.lock();
        inner.configured_origins.insert(origin.to_string(), false);
        if inner.origin.as_deref() == Some(origin) {
            inner.pending = None;
            inner.prompt = QuestionBankCredentialPrompt::None;
        }
        Ok(status_from_inner_for_origin(&inner, origin, false))
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, QuestionBankStateInner> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

pub fn validate_url(value: &str) -> AppResult<tauri::Url> {
    let url = tauri::Url::parse(value.trim())
        .map_err(|error| AppError::InvalidInput(format!("invalid question bank URL: {error}")))?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.origin().ascii_serialization() == "null"
    {
        return Err(AppError::InvalidInput(
            "question bank URL must be HTTPS, include a host, and omit credentials".into(),
        ));
    }
    Ok(url)
}

pub fn canonical_origin(url: &tauri::Url) -> String {
    url.origin().ascii_serialization()
}

pub fn matches_origin(url: &tauri::Url, origin: &str) -> bool {
    url.scheme() == "https"
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none()
        && canonical_origin(url) == origin
}

pub fn capture_script(origin: &str, generation: u64) -> AppResult<String> {
    let origin = serde_json::to_string(origin)?;
    Ok(CAPTURE_SCRIPT_TEMPLATE
        .replace("__CFA_ORIGIN__", &origin)
        .replace("__CFA_GENERATION__", &generation.to_string()))
}

pub fn autofill(webview: &Webview, state: &QuestionBankState) -> AppResult<()> {
    let current_url = webview.url().map_err(|error| {
        AppError::ExternalService(format!("could not read question bank URL: {error}"))
    })?;
    let origin = canonical_origin(&current_url);
    if !matches_origin(&current_url, &origin) || state.generation_for_origin(&origin).is_none() {
        return Ok(());
    }
    let credential = load_credential(&origin)?;
    state
        .lock()
        .configured_origins
        .insert(origin.clone(), credential.is_some());
    let Some(credential) = credential else {
        return Ok(());
    };

    let username = Zeroizing::new(serde_json::to_string(credential.username.as_str())?);
    let password = Zeroizing::new(serde_json::to_string(credential.password.as_str())?);
    let expected_origin = serde_json::to_string(&origin)?;
    let script = AUTOFILL_SCRIPT_TEMPLATE
        .replace("__CFA_ORIGIN__", &expected_origin)
        .replace("__CFA_USERNAME__", username.as_str())
        .replace("__CFA_PASSWORD__", password.as_str());
    webview.eval(script).map_err(|error| {
        AppError::ExternalService(format!("could not autofill question bank login: {error}"))
    })?;
    Ok(())
}

pub fn authorize_capture_caller(webview: &Webview, generation: u64) -> CommandResult<String> {
    if webview.label() != WEBVIEW_LABEL || webview.window().label() != MAIN_WINDOW_LABEL {
        return Err(unauthorized_error());
    }
    let url = webview.url().map_err(|_| unauthorized_error())?;
    let origin = canonical_origin(&url);
    if !matches_origin(&url, &origin) {
        return Err(unauthorized_error());
    }
    let state = webview.state::<QuestionBankState>();
    if state.generation_for_origin(&origin) != Some(generation) {
        return Err(unauthorized_error());
    }
    Ok(origin)
}

fn validate_capture_input(input: &CaptureQuestionBankLoginInput) -> AppResult<()> {
    if input.generation == 0 {
        return Err(AppError::InvalidInput(
            "question bank credential capture generation is invalid".into(),
        ));
    }
    if input.username.len() > MAX_USERNAME_BYTES {
        return Err(AppError::InvalidInput(
            "question bank username is too long".into(),
        ));
    }
    if input.password.is_empty() || input.password.len() > MAX_PASSWORD_BYTES {
        return Err(AppError::InvalidInput(
            "question bank password is empty or too long".into(),
        ));
    }
    Ok(())
}

fn next_generation(current: u64) -> u64 {
    current.wrapping_add(1).max(1)
}

fn status_from_inner(
    inner: &QuestionBankStateInner,
    configured: bool,
) -> QuestionBankCredentialStatus {
    QuestionBankCredentialStatus {
        configured,
        prompt: inner.prompt,
    }
}

fn status_from_inner_for_origin(
    inner: &QuestionBankStateInner,
    origin: &str,
    configured: bool,
) -> QuestionBankCredentialStatus {
    QuestionBankCredentialStatus {
        configured,
        prompt: if inner.origin.as_deref() == Some(origin) {
            inner.prompt
        } else {
            QuestionBankCredentialPrompt::None
        },
    }
}

fn origin_hash(origin: &str) -> String {
    let digest = Sha256::digest(origin.as_bytes());
    format!("{digest:x}")
}

fn credential_entry(origin: &str, suffix: &str) -> AppResult<keyring::Entry> {
    Ok(keyring::Entry::new(
        KEYRING_SERVICE,
        &format!("{}:{suffix}", origin_hash(origin)),
    )?)
}

fn load_entry(entry: &keyring::Entry) -> AppResult<Option<Zeroizing<String>>> {
    match entry.get_password() {
        Ok(value) if !value.is_empty() => Ok(Some(Zeroizing::new(value))),
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.into()),
    }
}

fn load_credential(origin: &str) -> AppResult<Option<Credential>> {
    let username = load_entry(&credential_entry(origin, "username")?)?;
    let password = load_entry(&credential_entry(origin, "password")?)?;
    match (username, password) {
        (Some(username), Some(password)) => Ok(Some(Credential { username, password })),
        _ => Ok(None),
    }
}

fn save_credential(origin: &str, credential: &Credential) -> AppResult<()> {
    let username_entry = credential_entry(origin, "username")?;
    let password_entry = credential_entry(origin, "password")?;
    let previous_username = load_entry(&username_entry)?;

    username_entry.set_password(credential.username.as_str())?;
    if let Err(error) = password_entry.set_password(credential.password.as_str()) {
        restore_entry(
            &username_entry,
            previous_username.as_deref().map(String::as_str),
        );
        return Err(error.into());
    }
    Ok(())
}

fn restore_entry(entry: &keyring::Entry, value: Option<&str>) {
    match value {
        Some(value) => {
            let _ = entry.set_password(value);
        }
        None => {
            let _ = entry.delete_credential();
        }
    }
}

fn delete_credential(origin: &str) -> AppResult<()> {
    delete_entry(&credential_entry(origin, "username")?)?;
    delete_entry(&credential_entry(origin, "password")?)?;
    Ok(())
}

fn delete_entry(entry: &keyring::Entry) -> AppResult<()> {
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.into()),
    }
}

fn unauthorized_error() -> CommandError {
    CommandError {
        code: "unauthorized",
        message: "question bank credential capture is not authorized".into(),
    }
}

const CAPTURE_SCRIPT_TEMPLATE: &str = r#"
(() => {
  'use strict';
  if (window.top !== window || window.location.origin !== __CFA_ORIGIN__) return;
  const generation = __CFA_GENERATION__;
  const command = 'capture_question_bank_login';
  const autocomplete = (input) => (input.getAttribute('autocomplete') || '').toLowerCase();
  const usable = (input) => !input.disabled && !input.readOnly && input.value;
  const findUsername = (form) => {
    const inputs = Array.from(form.querySelectorAll('input'));
    return inputs.find((input) => autocomplete(input) === 'username')
      || inputs.find((input) => input.type === 'email')
      || inputs.find((input) => /user|email|login|account/i.test(`${input.name} ${input.id}`))
      || null;
  };
  const capture = (form) => {
    if (!(form instanceof HTMLFormElement)) return;
    const passwords = Array.from(form.querySelectorAll('input[type="password"]')).filter(usable);
    if (!passwords.length) return;
    const newPassword = passwords.find((input) => autocomplete(input) === 'new-password');
    const currentPassword = passwords.find((input) => autocomplete(input) === 'current-password');
    const passwordInput = newPassword || currentPassword || passwords[passwords.length - 1];
    const usernameInput = findUsername(form);
    const username = usernameInput && usable(usernameInput) ? usernameInput.value : '';
    const password = passwordInput.value;
    if (!password || username.length > 512 || password.length > 4096) return;
    const internals = window.__TAURI_INTERNALS__;
    if (!internals || typeof internals.invoke !== 'function') return;
    void internals.invoke(command, { input: { generation, username, password } }).catch(() => {});
  };
  document.addEventListener('submit', (event) => capture(event.target), true);
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('button, input[type="submit"]') : null;
    if (!target) return;
    const form = target.form || target.closest('form');
    if (form) queueMicrotask(() => capture(form));
  }, true);
})();
"#;

const AUTOFILL_SCRIPT_TEMPLATE: &str = r#"
(() => {
  'use strict';
  if (window.top !== window || window.location.origin !== __CFA_ORIGIN__) return;
  let username = __CFA_USERNAME__;
  let password = __CFA_PASSWORD__;
  const autocomplete = (input) => (input.getAttribute('autocomplete') || '').toLowerCase();
  const setValue = (input, value) => {
    if (!input || input.disabled || input.readOnly || input.value || !value) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const fill = () => {
    for (const form of document.querySelectorAll('form')) {
      const passwords = Array.from(form.querySelectorAll('input[type="password"]'));
      const currentPassword = passwords.find((input) => autocomplete(input) === 'current-password')
        || (passwords.length === 1 && autocomplete(passwords[0]) !== 'new-password' ? passwords[0] : null);
      if (!currentPassword) continue;
      const inputs = Array.from(form.querySelectorAll('input'));
      const usernameInput = inputs.find((input) => autocomplete(input) === 'username')
        || inputs.find((input) => input.type === 'email')
        || inputs.find((input) => /user|email|login|account/i.test(`${input.name} ${input.id}`))
        || null;
      setValue(usernameInput, username);
      setValue(currentPassword, password);
    }
  };
  fill();
  const observer = new MutationObserver(fill);
  if (document.documentElement) observer.observe(document.documentElement, { childList: true, subtree: true });
  window.setTimeout(() => {
    observer.disconnect();
    username = '';
    password = '';
  }, 15000);
})();
"#;

#[cfg(test)]
mod tests {
    use super::{canonical_origin, capture_script, matches_origin, validate_url};

    #[test]
    fn canonicalizes_and_matches_exact_https_origins() {
        let configured = validate_url("https://Practice.Example.com:443/login").unwrap();
        let origin = canonical_origin(&configured);
        assert_eq!(origin, "https://practice.example.com");
        assert!(matches_origin(
            &validate_url("https://practice.example.com/questions").unwrap(),
            &origin
        ));
        assert!(!matches_origin(
            &validate_url("https://auth.practice.example.com/login").unwrap(),
            &origin
        ));
        assert!(!matches_origin(
            &validate_url("https://practice.example.com:8443/login").unwrap(),
            &origin
        ));
    }

    #[test]
    fn capture_script_is_origin_and_generation_scoped() {
        let script = capture_script("https://practice.example.com", 7).unwrap();
        assert!(script.contains("window.location.origin !== \"https://practice.example.com\""));
        assert!(script.contains("const generation = 7"));
        assert!(script.contains("capture_question_bank_login"));
        assert!(!script.contains("console."));
    }

    #[test]
    fn remote_capture_permission_is_isolated_from_main_commands() {
        let permissions = include_str!("../permissions/question-bank.toml");
        let capture = permissions
            .split("[[permission]]")
            .find(|section| section.contains("allow-capture-question-bank-login"))
            .unwrap();
        assert!(capture.contains("commands.allow = [\"capture_question_bank_login\"]"));
        assert!(!capture.contains("list_repositories"));
        assert!(!capture.contains("save_api_key"));
        assert!(!capture.contains("core:default"));

        let main_commands = permissions
            .split("[[permission]]")
            .find(|section| section.contains("allow-main-commands"))
            .unwrap();
        assert!(main_commands.contains("list_formulas"));
        assert!(main_commands.contains("enrich_formulas_ai"));
        assert!(!main_commands.contains("remove_formula"));
        assert!(!main_commands.contains("scan_formulas_ai"));

        let default_capability = include_str!("../capabilities/default.json");
        assert!(default_capability.contains("allow-main-commands"));
        assert!(!default_capability.contains("allow-capture-question-bank-login"));
    }
}
