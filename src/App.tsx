import { useState } from 'react';
import styles from './App.module.css';
import { AppProvider, useApp } from './ui/state/AppContext';
import { DictionaryView } from './ui/views/DictionaryView';
import { ImportView } from './ui/views/ImportView';
import { LibraryView } from './ui/views/LibraryView';
import { NotesView } from './ui/views/NotesView';
import { ReaderView } from './ui/views/ReaderView';
import { SettingsView } from './ui/views/SettingsView';
import { TextEditorView } from './ui/views/TextEditorView';
import type { PlatformHttp, PlatformStorage } from './platform';

type Route =
  | { view: 'library' }
  | { view: 'reader'; textId: string }
  | { view: 'edit-text'; textId: string }
  | { view: 'dictionary'; subTab: 'entries' | 'conflicts' }
  | { view: 'notes' }
  | { view: 'import' }
  | { view: 'settings' };

function AppShell() {
  const { ready, texts, conflicts, syncStatus, updateInfo } = useApp();
  const [route, setRoute] = useState<Route>({ view: 'library' });

  if (!ready) {
    return <div className={styles.loading}>Loading Linguae…</div>;
  }

  const activeText =
    route.view === 'reader' || route.view === 'edit-text'
      ? texts.find((t) => t.id === route.textId)
      : undefined;

  return (
    <div className={styles.shell}>
      <nav className={styles.nav} aria-label="Primary navigation">
        <span className={styles.brand}>Linguae</span>
        <div className={styles.navTabs}>
          <button
            type="button"
            className={`${styles.navBtn} ${
              route.view === 'library' || route.view === 'reader' || route.view === 'edit-text'
                ? styles.navBtnActive
                : ''
            }`}
            onClick={() => setRoute({ view: 'library' })}
          >
            Texts
          </button>
          <button
            type="button"
            className={`${styles.navBtn} ${route.view === 'dictionary' ? styles.navBtnActive : ''}`}
            onClick={() => setRoute({ view: 'dictionary', subTab: 'entries' })}
          >
            Personal Dictionary
            {conflicts.length > 0 && <span className={styles.badge}>{conflicts.length}</span>}
          </button>
          <button
            type="button"
            className={`${styles.navBtn} ${route.view === 'notes' ? styles.navBtnActive : ''}`}
            onClick={() => setRoute({ view: 'notes' })}
          >
            Notes
          </button>
          <button
            type="button"
            className={`${styles.navBtn} ${route.view === 'import' ? styles.navBtnActive : ''}`}
            onClick={() => setRoute({ view: 'import' })}
          >
            Import
          </button>
          <button
            type="button"
            className={`${styles.navBtn} ${route.view === 'settings' ? styles.navBtnActive : ''}`}
            onClick={() => setRoute({ view: 'settings' })}
          >
            Settings{syncStatus === 'syncing' ? ' •' : ''}
            {updateInfo?.updateAvailable && (
              <span className={styles.updateDot} title={`Update v${updateInfo.latestVersion} available`}>
                ↑
              </span>
            )}
          </button>
          {updateInfo?.updateAvailable && (
            <button
              type="button"
              className={styles.updatePill}
              onClick={() => setRoute({ view: 'settings' })}
            >
              Update v{updateInfo.latestVersion}
            </button>
          )}
        </div>
      </nav>

      <main className={styles.main}>
        {route.view === 'library' && (
          <LibraryView
            onOpenText={(id) => setRoute({ view: 'reader', textId: id })}
            onGoImport={() => setRoute({ view: 'import' })}
          />
        )}

        {route.view === 'reader' && activeText && (
          <ReaderView
            document={activeText}
            onBack={() => setRoute({ view: 'library' })}
            onEditText={() => setRoute({ view: 'edit-text', textId: activeText.id })}
            onJumpToConflicts={() => setRoute({ view: 'dictionary', subTab: 'conflicts' })}
          />
        )}

        {route.view === 'reader' && !activeText && (
          <LibraryView
            onOpenText={(id) => setRoute({ view: 'reader', textId: id })}
            onGoImport={() => setRoute({ view: 'import' })}
          />
        )}

        {route.view === 'edit-text' && activeText && (
          <TextEditorView
            document={activeText}
            onCancel={() => setRoute({ view: 'reader', textId: activeText.id })}
            onSaved={() => setRoute({ view: 'reader', textId: activeText.id })}
          />
        )}

        {route.view === 'dictionary' && <DictionaryView initialSubTab={route.subTab} />}

        {route.view === 'notes' && <NotesView />}

        {route.view === 'import' && (
          <ImportView
            onOpenText={(id) => setRoute({ view: 'reader', textId: id })}
            onOpenConflicts={() => setRoute({ view: 'dictionary', subTab: 'conflicts' })}
          />
        )}

        {route.view === 'settings' && <SettingsView />}
      </main>
    </div>
  );
}

export interface AppProps {
  storage?: PlatformStorage;
  http?: PlatformHttp;
}

export function App({ storage, http }: AppProps) {
  return (
    <AppProvider storage={storage} http={http}>
      <AppShell />
    </AppProvider>
  );
}
