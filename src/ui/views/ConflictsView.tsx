import { useState } from 'react';
import type { LocalConflict } from '../../core';
import { useApp } from '../state/AppContext';
import styles from './ConflictsView.module.css';

export interface ConflictsViewProps {
  languageFilter?: string;
}

function ConflictCard({ conflict }: { conflict: LocalConflict }) {
  const { resolveConflict } = useApp();
  const [merging, setMerging] = useState(false);
  const [mergedExplanation, setMergedExplanation] = useState(conflict.existingExplanation);
  const [mergedDetails, setMergedDetails] = useState(
    conflict.existingDetails ?? conflict.incomingDetails ?? '',
  );

  return (
    <article className={styles.card}>
      <div className={styles.cardHeader}>
        <span className={styles.headword}>
          {conflict.displayHeadword}{' '}
          <span style={{ fontFamily: 'var(--font-ui)', fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
            ({conflict.language})
          </span>
        </span>
        <span className={styles.meta}>
          Source: {conflict.sourceLabel} · {new Date(conflict.detectedAt).toLocaleString()}
        </span>
      </div>

      {!merging ? (
        <div className={styles.compare}>
          <div className={styles.side}>
            <div className={styles.sideLabel}>Current Explanation</div>
            <p className={styles.sideText}>{conflict.existingExplanation}</p>
            {conflict.existingDetails && (
              <p className={styles.sideDetails}>
                <strong>Details:</strong> {conflict.existingDetails}
              </p>
            )}
          </div>
          <div className={styles.side}>
            <div className={styles.sideLabel}>Incoming Explanation</div>
            <p className={styles.sideText}>{conflict.incomingExplanation}</p>
            {conflict.incomingDetails && (
              <p className={styles.sideDetails}>
                <strong>Details:</strong> {conflict.incomingDetails}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className={styles.mergeForm}>
          <div>
            <div className={styles.sideLabel}>Merged Explanation</div>
            <textarea
              className={styles.textarea}
              aria-label="Merged Explanation"
              value={mergedExplanation}
              onChange={(e) => setMergedExplanation(e.target.value)}
            />
          </div>
          <div>
            <div className={styles.sideLabel}>Merged Details</div>
            <textarea
              className={styles.textarea}
              aria-label="Merged Details"
              value={mergedDetails}
              onChange={(e) => setMergedDetails(e.target.value)}
            />
          </div>
        </div>
      )}

      <div className={styles.actions}>
        {!merging ? (
          <>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => void resolveConflict(conflict.id, { action: 'keep_current' })}
            >
              Keep current
            </button>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => void resolveConflict(conflict.id, { action: 'use_incoming' })}
            >
              Use incoming
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => setMerging(true)}
            >
              Merge manually
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() =>
                void resolveConflict(conflict.id, {
                  action: 'manual_merge',
                  explanation: mergedExplanation,
                  details: mergedDetails,
                })
              }
            >
              Save merge
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => setMerging(false)}
            >
              Cancel
            </button>
          </>
        )}
      </div>
    </article>
  );
}

export function ConflictsView({ languageFilter }: ConflictsViewProps) {
  const { conflicts } = useApp();
  const visible =
    languageFilter && languageFilter !== 'all'
      ? conflicts.filter((c) => c.language === languageFilter)
      : conflicts;

  return (
    <div>
      <div className={styles.banner}>
        <strong>Local only:</strong> Import conflicts are stored on this device only and are{' '}
        <strong>never synced to WebDAV</strong>. Existing Personal Dictionary entries are never
        overwritten automatically.
      </div>

      {visible.length === 0 ? (
        <div className={styles.empty}>No unresolved import conflicts.</div>
      ) : (
        <div className={styles.list}>
          {visible.map((conflict) => (
            <ConflictCard key={conflict.id} conflict={conflict} />
          ))}
        </div>
      )}
    </div>
  );
}
