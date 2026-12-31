import { useEffect, useState } from 'react';
import { useApp } from '../state/AppContext';
import {
  DEFAULT_ANNOTATE_PHRASE_SHORTCUT,
  shortcutFromKeyboardEvent,
} from '../utils/shortcut';
import styles from './SettingsView.module.css';

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SettingsView() {
  const {
    settings,
    webdavPassword,
    githubToken,
    appVersion,
    canSelfUpdate,
    updateInfo,
    updateStatus,
    updateMessage,
    updateError,
    stardictPacks,
    syncStatus,
    syncReport,
    syncError,
    saveSettings,
    testWebDavConnection,
    syncNow,
    checkForUpdates,
    installUpdate,
    listRemoteStarDictPacks,
    downloadStarDict,
    removeStarDict,
  } = useApp();

  const [form, setForm] = useState(settings);
  const [password, setPassword] = useState(webdavPassword);
  const [ghToken, setGhToken] = useState(githubToken);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [connResult, setConnResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [remotePacks, setRemotePacks] = useState<string[]>([]);
  const [packLangs, setPackLangs] = useState<Record<string, string>>({});
  const [packMsg, setPackMsg] = useState<string | null>(null);
  const [packErr, setPackErr] = useState<string | null>(null);
  const [busyPack, setBusyPack] = useState<string | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    setPassword(webdavPassword);
  }, [webdavPassword]);

  useEffect(() => {
    setGhToken(githubToken);
  }, [githubToken]);

  const handleSave = async () => {
    await saveSettings(form, password, ghToken);
    setSavedMsg('Settings saved locally.');
    setTimeout(() => setSavedMsg(null), 2500);
  };

  const handleTest = async () => {
    setConnResult(null);
    const res = await testWebDavConnection(form, password);
    setConnResult({ ok: res.ok, message: res.message });
  };

  const handleDiscoverPacks = async () => {
    setPackErr(null);
    setPackMsg(null);
    try {
      await saveSettings(form, password);
      const names = await listRemoteStarDictPacks();
      setRemotePacks(names);
      if (names.length === 0) {
        setPackMsg('No subdirectories found in your configured StarDict WebDAV folder.');
      }
    } catch (err) {
      setPackErr(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadPack = async (packName: string) => {
    setBusyPack(packName);
    setPackErr(null);
    setPackMsg(null);
    try {
      const lang = packLangs[packName]?.trim() || undefined;
      await downloadStarDict(packName, lang);
      setPackMsg(`Cached StarDict dictionary "${packName}" locally for offline lookup.`);
    } catch (err) {
      setPackErr(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyPack(null);
    }
  };

  return (
    <section className={styles.container}>
      <h1 className={styles.title}>Settings</h1>

      {/* WebDAV Sync */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>WebDAV Sync</h2>
        <p className={styles.note}>
          Syncs Texts and Personal Dictionaries with your own WebDAV server.{' '}
          <strong>Unresolved import conflicts and credentials are local-only and never synced.</strong>
        </p>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="set-url">
            WebDAV Server URL
          </label>
          <input
            id="set-url"
            type="url"
            className={styles.input}
            value={form.webdavUrl}
            onChange={(e) => setForm({ ...form, webdavUrl: e.target.value })}
            placeholder="https://your-server.example/webdav"
          />
        </div>

        <div className={styles.grid}>
          <div>
            <label className={styles.label} htmlFor="set-root">
              Root Folder
            </label>
            <input
              id="set-root"
              type="text"
              className={styles.input}
              value={form.webdavRoot}
              onChange={(e) => setForm({ ...form, webdavRoot: e.target.value })}
              placeholder="/linguae/"
            />
          </div>
          <div>
            <label className={styles.label} htmlFor="set-stardict-folder">
              StarDict Folder
            </label>
            <input
              id="set-stardict-folder"
              type="text"
              className={styles.input}
              value={form.stardictFolder}
              onChange={(e) => setForm({ ...form, stardictFolder: e.target.value })}
              placeholder="/linguae/stardict/"
            />
          </div>
        </div>

        <div className={styles.grid}>
          <div>
            <label className={styles.label} htmlFor="set-user">
              Username
            </label>
            <input
              id="set-user"
              type="text"
              className={styles.input}
              value={form.webdavUsername}
              onChange={(e) => setForm({ ...form, webdavUsername: e.target.value })}
              autoComplete="username"
            />
          </div>
          <div>
            <label className={styles.label} htmlFor="set-pass">
              Password / App Token
            </label>
            <input
              id="set-pass"
              type="password"
              className={styles.input}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </div>
        </div>

        <div className={styles.actions}>
          <button type="button" className={styles.primaryBtn} onClick={() => void handleSave()}>
            Save Settings
          </button>
          <button type="button" className={styles.secondaryBtn} onClick={() => void handleTest()}>
            Test Connection
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={syncStatus === 'syncing'}
            onClick={() => void (async () => { await saveSettings(form, password); await syncNow(); })()}
          >
            {syncStatus === 'syncing' ? 'Syncing…' : 'Sync Now'}
          </button>
        </div>

        {savedMsg && <div className={styles.statusOk}>{savedMsg}</div>}
        {connResult && (
          <div className={connResult.ok ? styles.statusOk : styles.statusErr}>
            {connResult.message}
          </div>
        )}
        {syncError && <div className={styles.statusErr}>{syncError}</div>}
        {syncReport && !syncError && (
          <div className={styles.statusOk}>
            Synced at {new Date(syncReport.syncedAt).toLocaleString()} — Texts: ↓
            {syncReport.textsPulled} ↑{syncReport.textsPushed}
            {syncReport.textConflictCopies > 0
              ? ` (${syncReport.textConflictCopies} conflict copy saved)`
              : ''}{' '}
            · Dictionaries: ↓{syncReport.dictionariesPulled} ↑{syncReport.dictionariesPushed} (
            {syncReport.dictionariesMerged} merged) · Notes: ↓{syncReport.notesPulled} ↑
            {syncReport.notesPushed}
            {syncReport.noteConflictCopies > 0
              ? ` (${syncReport.noteConflictCopies} conflict copy saved)`
              : ''}
            .
          </div>
        )}
        {settings.lastSyncedAt && !syncReport && (
          <p className={styles.note} style={{ marginTop: '0.65rem', marginBottom: 0 }}>
            Last sync: {new Date(settings.lastSyncedAt).toLocaleString()}
          </p>
        )}
      </div>

      {/* Dictionary Supplements */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Dictionary Supplements</h2>
        <label className={styles.checkLabel}>
          <input
            type="checkbox"
            checked={form.wiktionaryEnabled}
            onChange={(e) => setForm({ ...form, wiktionaryEnabled: e.target.checked })}
          />
          Enable Wiktionary online API
        </label>

        <div className={styles.actions} style={{ marginBottom: '0.75rem' }}>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => void handleDiscoverPacks()}
          >
            Discover StarDict Packs on WebDAV
          </button>
        </div>

        {packMsg && <div className={styles.statusOk}>{packMsg}</div>}
        {packErr && <div className={styles.statusErr}>{packErr}</div>}

        {remotePacks.length > 0 && (
          <div style={{ marginTop: '0.75rem' }}>
            <div className={styles.label}>Remote StarDict Folders</div>
            {remotePacks.map((name) => (
              <div key={name} className={styles.packRow}>
                <strong>{name}</strong>
                <div className={styles.actions}>
                  <input
                    type="text"
                    className={styles.input}
                    style={{ width: '90px' }}
                    placeholder="lang (opt)"
                    value={packLangs[name] ?? ''}
                    onChange={(e) => setPackLangs({ ...packLangs, [name]: e.target.value })}
                  />
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={busyPack === name}
                    onClick={() => void handleDownloadPack(name)}
                  >
                    {busyPack === name ? 'Downloading…' : 'Cache Locally'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: '0.9rem' }}>
          <div className={styles.label}>Cached Offline StarDict Packs</div>
          {stardictPacks.length === 0 ? (
            <p className={styles.note} style={{ marginBottom: 0 }}>
              No StarDict packs cached on this device.
            </p>
          ) : (
            stardictPacks.map((pack) => (
              <div key={pack.name} className={styles.packRow}>
                <div>
                  <strong>{pack.bookname}</strong>{' '}
                  <span className={styles.packMeta}>
                    ({pack.name}
                    {pack.language ? `, ${pack.language}` : ''} · {formatBytes(pack.byteSize)})
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => void removeStarDict(pack.name)}
                >
                  Remove Cache
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Reading Preferences */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>Reading Preferences</h2>
        <label className={styles.checkLabel}>
          <input
            type="checkbox"
            checked={form.showHighlightsByDefault}
            onChange={(e) => setForm({ ...form, showHighlightsByDefault: e.target.checked })}
          />
          Highlight annotated spans when opening a text (leave unchecked for pure clean reading)
        </label>

        <div className={styles.field} style={{ maxWidth: '180px' }}>
          <label className={styles.label} htmlFor="set-font">
            Reading Font Size (px)
          </label>
          <input
            id="set-font"
            type="number"
            min={14}
            max={30}
            className={styles.input}
            value={form.fontSizePx}
            onChange={(e) =>
              setForm({
                ...form,
                fontSizePx: Math.min(30, Math.max(14, Number(e.target.value) || 19)),
              })
            }
          />
        </div>

        <div className={styles.field} style={{ maxWidth: '340px' }}>
          <label className={styles.label} htmlFor="set-annotate-shortcut">
            Annotate Selected Phrase Shortcut
          </label>
          <div className={styles.actions} style={{ marginTop: 0 }}>
            <input
              id="set-annotate-shortcut"
              type="text"
              readOnly
              className={styles.input}
              style={{ flex: 1, minWidth: '140px' }}
              value={form.annotatePhraseShortcut}
              onKeyDown={(e) => {
                const captured = shortcutFromKeyboardEvent(e.nativeEvent);
                if (!captured) {
                  return;
                }
                e.preventDefault();
                setForm({ ...form, annotatePhraseShortcut: captured });
              }}
            />
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() =>
                setForm({
                  ...form,
                  annotatePhraseShortcut: DEFAULT_ANNOTATE_PHRASE_SHORTCUT,
                })
              }
            >
              Reset
            </button>
          </div>
          <p className={styles.note} style={{ marginTop: '0.35rem', marginBottom: 0 }}>
            Click the box and press a key or combination, then save preferences.
          </p>
        </div>

        <button type="button" className={styles.primaryBtn} onClick={() => void handleSave()}>
          Save Preferences
        </button>
      </div>

      {/* App Updates */}
      <div className={styles.section}>
        <h2 className={styles.sectionTitle}>App Updates</h2>
        <p className={styles.note}>
          Current version: <strong>v{appVersion}</strong>.{' '}
          {canSelfUpdate
            ? 'Checks GitHub Releases and verifies SHA-256 checksums before installing. Credentials stay local-only and are never synced.'
            : 'In the browser/PWA version, updates arrive automatically via the Service Worker. Self-update runs natively in the desktop app.'}
        </p>

        <div className={styles.grid}>
          <div>
            <label className={styles.label} htmlFor="set-update-repo">
              GitHub Repository
            </label>
            <input
              id="set-update-repo"
              type="text"
              className={styles.input}
              value={form.updateRepo}
              onChange={(e) => setForm({ ...form, updateRepo: e.target.value })}
              placeholder="owner/repo"
            />
          </div>
          <div>
            <label className={styles.label} htmlFor="set-gh-token">
              GitHub Token (Private Repo Only)
            </label>
            <input
              id="set-gh-token"
              type="password"
              className={styles.input}
              value={ghToken}
              onChange={(e) => setGhToken(e.target.value)}
              placeholder="Read-only Contents token"
              autoComplete="off"
            />
          </div>
        </div>

        <label className={styles.checkLabel}>
          <input
            type="checkbox"
            checked={form.autoCheckUpdates}
            onChange={(e) => setForm({ ...form, autoCheckUpdates: e.target.checked })}
          />
          Check for updates automatically on startup
        </label>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => void handleSave()}
          >
            Save Update Settings
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={updateStatus === 'checking' || updateStatus === 'installing'}
            onClick={() =>
              void (async () => {
                await saveSettings(form, password, ghToken);
                await checkForUpdates();
              })()
            }
          >
            {updateStatus === 'checking' ? 'Checking…' : 'Check for Updates'}
          </button>
          {updateInfo?.updateAvailable && canSelfUpdate && (
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={updateStatus === 'installing'}
              onClick={() => void installUpdate()}
            >
              {updateStatus === 'installing'
                ? 'Installing…'
                : `Download & Install v${updateInfo.latestVersion}`}
            </button>
          )}
        </div>

        {updateMessage && <div className={styles.statusOk}>{updateMessage}</div>}
        {updateError && <div className={styles.statusErr}>{updateError}</div>}
      </div>
    </section>
  );
}
