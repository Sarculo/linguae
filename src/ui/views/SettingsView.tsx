import { useEffect, useState } from 'react';
import { useApp } from '../state/AppContext';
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
    stardictPacks,
    syncStatus,
    syncReport,
    syncError,
    saveSettings,
    testWebDavConnection,
    syncNow,
    listRemoteStarDictPacks,
    downloadStarDict,
    removeStarDict,
  } = useApp();

  const [form, setForm] = useState(settings);
  const [password, setPassword] = useState(webdavPassword);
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

  const handleSave = async () => {
    await saveSettings(form, password);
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
            WebDAV server URL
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
              Root folder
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
              StarDict folder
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
              Password / app token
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
            Save settings
          </button>
          <button type="button" className={styles.secondaryBtn} onClick={() => void handleTest()}>
            Test connection
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={syncStatus === 'syncing'}
            onClick={() => void (async () => { await saveSettings(form, password); await syncNow(); })()}
          >
            {syncStatus === 'syncing' ? 'Syncing…' : 'Sync now'}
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
            {syncReport.dictionariesMerged} merged).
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
            Discover StarDict packs on WebDAV
          </button>
        </div>

        {packMsg && <div className={styles.statusOk}>{packMsg}</div>}
        {packErr && <div className={styles.statusErr}>{packErr}</div>}

        {remotePacks.length > 0 && (
          <div style={{ marginTop: '0.75rem' }}>
            <div className={styles.label}>Remote StarDict folders</div>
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
                    {busyPack === name ? 'Downloading…' : 'Cache locally'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: '0.9rem' }}>
          <div className={styles.label}>Cached offline StarDict packs</div>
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
                  Remove cache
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
            Reading font size (px)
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

        <button type="button" className={styles.primaryBtn} onClick={() => void handleSave()}>
          Save preferences
        </button>
      </div>
    </section>
  );
}
