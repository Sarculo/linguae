use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AppKind {
    TauriDesktop,
    StandaloneTui,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ReleaseAsset {
    pub name: String,
    pub url: String,
    pub browser_download_url: String,
    pub size: u64,
    pub digest: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct GithubRelease {
    tag_name: String,
    #[serde(default)]
    body: String,
    html_url: String,
    #[serde(default)]
    assets: Vec<ReleaseAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub tag_name: String,
    pub update_available: bool,
    pub release_notes: String,
    pub html_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_api_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_download_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstallUpdateResult {
    pub downloaded_path: String,
    pub asset_name: String,
    pub sha256_verified: bool,
    pub action_taken: String,
    pub should_exit_app: bool,
}

pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let cleaned = raw.trim().trim_start_matches(['v', 'V']);
    let core = cleaned.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver(current), parse_semver(latest)) {
        (Some(c), Some(l)) => l > c,
        _ => false,
    }
}

pub fn compute_sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

pub fn parse_sha256sums(text: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let Some(hash) = parts.next() else {
            continue;
        };
        let Some(filename) = parts.next() else {
            continue;
        };
        if hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit()) {
            let clean_name = filename.trim_start_matches('*');
            map.insert(clean_name.to_string(), hash.to_lowercase());
        }
    }
    map
}

pub fn select_asset_for_platform<'a>(
    assets: &'a [ReleaseAsset],
    os: &str,
    _arch: &str,
    kind: AppKind,
) -> Option<&'a ReleaseAsset> {
    match (kind, os) {
        (AppKind::TauriDesktop, "windows") => assets
            .iter()
            .find(|a| {
                let lower = a.name.to_lowercase();
                lower.starts_with("linguae_") && lower.ends_with(".msi")
            })
            .or_else(|| {
                assets.iter().find(|a| {
                    let lower = a.name.to_lowercase();
                    lower.starts_with("linguae_") && lower.ends_with("-setup.exe")
                })
            }),
        (AppKind::TauriDesktop, "macos") => assets.iter().find(|a| {
            let lower = a.name.to_lowercase();
            lower.starts_with("linguae_") && lower.ends_with(".dmg")
        }),
        (AppKind::TauriDesktop, "linux") => assets
            .iter()
            .find(|a| {
                let lower = a.name.to_lowercase();
                lower.starts_with("linguae_") && lower.ends_with(".appimage")
            })
            .or_else(|| {
                assets.iter().find(|a| {
                    let lower = a.name.to_lowercase();
                    lower.starts_with("linguae_") && lower.ends_with(".deb")
                })
            }),
        (AppKind::StandaloneTui, "windows") => assets
            .iter()
            .find(|a| a.name == "linguae-tui-windows-x86_64.exe"),
        (AppKind::StandaloneTui, "macos") => assets
            .iter()
            .find(|a| a.name == "linguae-tui-macos-arm64"),
        (AppKind::StandaloneTui, "linux") => assets
            .iter()
            .find(|a| a.name == "linguae-tui-linux-x86_64"),
        _ => None,
    }
}

fn build_client(user_agent_ver: &str) -> Result<Client, String> {
    Client::builder()
        .user_agent(format!("linguae/{user_agent_ver}"))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))
}

fn extract_digest_sha256(digest: Option<&str>) -> Option<String> {
    let raw = digest?.trim();
    let hex = raw.strip_prefix("sha256:")?;
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(hex.to_lowercase())
    } else {
        None
    }
}

pub fn check_for_update(
    repo: &str,
    current_version: &str,
    kind: AppKind,
    github_token: &str,
) -> Result<UpdateCheckResult, String> {
    let clean_repo = repo.trim().trim_matches('/');
    if !clean_repo.contains('/') {
        return Err("GitHub repository must be in the format \"owner/repo\".".to_string());
    }

    let client = build_client(current_version)?;
    let url = format!("https://api.github.com/repos/{clean_repo}/releases/latest");
    let mut rb = client
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");

    let token = github_token.trim();
    if !token.is_empty() {
        rb = rb.bearer_auth(token);
    }

    let res = rb.send().map_err(|e| format!("Update check failed: {e}"))?;
    let status = res.status().as_u16();
    if status == 404 && token.is_empty() {
        return Err(
            "Release not found (HTTP 404). If the repository is private, enter a read-only GitHub token in Settings."
                .to_string(),
        );
    }
    if status == 401 || status == 403 {
        return Err(format!(
            "GitHub authentication failed (HTTP {status}). Check your GitHub token in Settings."
        ));
    }
    if !res.status().is_success() {
        return Err(format!("GitHub API returned HTTP {status}."));
    }

    let release: GithubRelease = res
        .json()
        .map_err(|e| format!("Failed to parse GitHub release metadata: {e}"))?;
    let latest_version = release
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();
    let update_available = is_newer_version(current_version, &latest_version);

    let chosen = select_asset_for_platform(
        &release.assets,
        std::env::consts::OS,
        std::env::consts::ARCH,
        kind,
    );

    let mut asset_sha256 = chosen.and_then(|a| extract_digest_sha256(a.digest.as_deref()));

    // Fallback to SHA256SUMS.txt asset when GitHub does not attach a digest
    if asset_sha256.is_none() {
        if let (Some(asset), Some(sums_asset)) = (
            chosen,
            release.assets.iter().find(|a| a.name == "SHA256SUMS.txt"),
        ) {
            let mut srb = client
                .get(&sums_asset.url)
                .header("Accept", "application/octet-stream");
            if !token.is_empty() {
                srb = srb.bearer_auth(token);
            }
            if let Ok(resp) = srb.send() {
                if resp.status().is_success() {
                    if let Ok(text) = resp.text() {
                        let sums = parse_sha256sums(&text);
                        asset_sha256 = sums.get(&asset.name).cloned();
                    }
                }
            }
        }
    }

    Ok(UpdateCheckResult {
        current_version: current_version.to_string(),
        latest_version,
        tag_name: release.tag_name,
        update_available,
        release_notes: release.body,
        html_url: release.html_url,
        asset_name: chosen.map(|a| a.name.clone()),
        asset_api_url: chosen.map(|a| a.url.clone()),
        asset_download_url: chosen.map(|a| a.browser_download_url.clone()),
        asset_size: chosen.map(|a| a.size),
        asset_sha256,
    })
}

pub fn download_release_asset(
    check: &UpdateCheckResult,
    github_token: &str,
    dest_dir: &Path,
) -> Result<(PathBuf, bool), String> {
    let asset_name = check
        .asset_name
        .as_deref()
        .ok_or("No matching release installer found for this platform.")?;
    let download_url = check
        .asset_api_url
        .as_deref()
        .or(check.asset_download_url.as_deref())
        .ok_or("Release asset URL is missing.")?;

    fs::create_dir_all(dest_dir).map_err(|e| format!("Failed to create download folder: {e}"))?;
    let client = build_client(&check.current_version)?;
    let mut rb = client
        .get(download_url)
        .header("Accept", "application/octet-stream");
    let token = github_token.trim();
    if !token.is_empty() {
        rb = rb.bearer_auth(token);
    }

    let res = rb
        .send()
        .map_err(|e| format!("Failed to download update: {e}"))?;
    if !res.status().is_success() {
        return Err(format!(
            "Failed to download update (HTTP {}).",
            res.status().as_u16()
        ));
    }

    let bytes = res
        .bytes()
        .map_err(|e| format!("Failed reading update download: {e}"))?;

    let mut verified = false;
    if let Some(expected) = check.asset_sha256.as_deref() {
        let actual = compute_sha256_hex(&bytes);
        if actual != expected.to_lowercase() {
            return Err(format!(
                "SHA-256 verification failed for {asset_name} (expected {expected}, got {actual}). Update aborted."
            ));
        }
        verified = true;
    }

    let dest_path = dest_dir.join(asset_name);
    fs::write(&dest_path, &bytes)
        .map_err(|e| format!("Failed to write update to {}: {e}", dest_path.display()))?;

    Ok((dest_path, verified))
}

pub fn launch_desktop_installer(path: &Path) -> Result<(String, bool), String> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();

    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        if ext == "msi" {
            Command::new("msiexec")
                .arg("/i")
                .arg(path)
                .spawn()
                .map_err(|e| format!("Failed to launch MSI installer: {e}"))?;
        } else {
            Command::new(path)
                .spawn()
                .map_err(|e| format!("Failed to launch installer: {e}"))?;
        }
        return Ok(("Launched Windows installer.".to_string(), true));
    }

    #[cfg(target_os = "macos")]
    {
        use std::process::Command;
        Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("Failed to open installer: {e}"))?;
        return Ok(("Opened macOS installer disk image.".to_string(), false));
    }

    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;
        if ext == "appimage" {
            let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o755));
            return Ok((
                format!(
                    "Downloaded executable AppImage to {}. Replace your existing AppImage with it.",
                    path.display()
                ),
                false,
            ));
        }
        return Ok((
            format!("Downloaded package to {}. Install it with your package manager.", path.display()),
            false,
        ));
    }

    #[allow(unreachable_code)]
    {
        let _ = ext;
        Ok((format!("Downloaded update to {}.", path.display()), false))
    }
}

pub fn self_replace_tui_binary(new_path: &Path) -> Result<String, String> {
    let current_exe =
        std::env::current_exe().map_err(|e| format!("Cannot locate running binary: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(new_path, fs::Permissions::from_mode(0o755))
            .map_err(|e| format!("Failed to mark binary executable: {e}"))?;
        let parent = current_exe.parent().unwrap_or_else(|| Path::new("."));
        let staged = parent.join(".linguae-update-new");
        fs::copy(new_path, &staged).map_err(|e| format!("Failed to stage binary: {e}"))?;
        fs::set_permissions(&staged, fs::Permissions::from_mode(0o755))
            .map_err(|e| format!("Failed to chmod staged binary: {e}"))?;
        fs::rename(&staged, &current_exe)
            .map_err(|e| format!("Failed to replace binary {}: {e}", current_exe.display()))?;
        return Ok(format!("Updated {} successfully.", current_exe.display()));
    }

    #[cfg(windows)]
    {
        let old_exe = current_exe.with_extension("exe.old");
        let _ = fs::remove_file(&old_exe);
        fs::rename(&current_exe, &old_exe)
            .map_err(|e| format!("Failed to move running binary aside: {e}"))?;
        if let Err(err) = fs::copy(new_path, &current_exe) {
            let _ = fs::rename(&old_exe, &current_exe);
            return Err(format!("Failed to install new binary: {err}"));
        }
        return Ok(format!(
            "Updated {} successfully. Restart Linguae to run the new version.",
            current_exe.display()
        ));
    }

    #[allow(unreachable_code)]
    Ok(format!("Downloaded update to {}.", new_path.display()))
}

/// Remove any leftover `.exe.old` file created during a previous Windows self-update.
pub fn cleanup_old_binary() {
    if let Ok(exe) = std::env::current_exe() {
        let old = exe.with_extension("exe.old");
        if old.exists() {
            let _ = fs::remove_file(old);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_versions_accurately() {
        assert!(is_newer_version("1.0.0", "1.0.1"));
        assert!(is_newer_version("1.0.0", "v1.2.0"));
        assert!(is_newer_version("v1.0.9", "2.0.0"));
        assert!(!is_newer_version("1.0.1", "1.0.1"));
        assert!(!is_newer_version("1.2.0", "1.1.9"));
    }

    #[test]
    fn computes_and_parses_sha256_sums() {
        let digest = compute_sha256_hex(b"linguae");
        assert_eq!(digest.len(), 64);
        let sums = format!("{digest}  linguae_1.0.1_x64_en-US.msi\n");
        let parsed = parse_sha256sums(&sums);
        assert_eq!(
            parsed.get("linguae_1.0.1_x64_en-US.msi").map(|s| s.as_str()),
            Some(digest.as_str())
        );
    }

    #[test]
    fn selects_expected_assets_per_platform_and_kind() {
        let make = |name: &str| ReleaseAsset {
            name: name.to_string(),
            url: format!("https://api.github.com/assets/{name}"),
            browser_download_url: format!("https://github.com/{name}"),
            size: 100,
            digest: None,
        };
        let assets = vec![
            make("Linguae_1.0.2_x64_en-US.msi"),
            make("Linguae_1.0.2_x64-setup.exe"),
            make("Linguae_1.0.2_aarch64.dmg"),
            make("Linguae_1.0.2_amd64.AppImage"),
            make("linguae-tui-windows-x86_64.exe"),
            make("linguae-tui-macos-arm64"),
            make("linguae-tui-linux-x86_64"),
        ];

        assert_eq!(
            select_asset_for_platform(&assets, "windows", "x86_64", AppKind::TauriDesktop)
                .map(|a| a.name.as_str()),
            Some("Linguae_1.0.2_x64_en-US.msi")
        );
        assert_eq!(
            select_asset_for_platform(&assets, "windows", "x86_64", AppKind::StandaloneTui)
                .map(|a| a.name.as_str()),
            Some("linguae-tui-windows-x86_64.exe")
        );
        assert_eq!(
            select_asset_for_platform(&assets, "macos", "aarch64", AppKind::TauriDesktop)
                .map(|a| a.name.as_str()),
            Some("Linguae_1.0.2_aarch64.dmg")
        );
        assert_eq!(
            select_asset_for_platform(&assets, "linux", "x86_64", AppKind::StandaloneTui)
                .map(|a| a.name.as_str()),
            Some("linguae-tui-linux-x86_64")
        );

        let legacy_assets = vec![
            make("linguae_1.0.1_x64_en-US.msi"),
            make("linguae_1.0.1_amd64.AppImage"),
        ];
        assert_eq!(
            select_asset_for_platform(&legacy_assets, "windows", "x86_64", AppKind::TauriDesktop)
                .map(|a| a.name.as_str()),
            Some("linguae_1.0.1_x64_en-US.msi")
        );
        assert_eq!(
            select_asset_for_platform(&legacy_assets, "linux", "x86_64", AppKind::TauriDesktop)
                .map(|a| a.name.as_str()),
            Some("linguae_1.0.1_amd64.AppImage")
        );
    }
}
