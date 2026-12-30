// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../../src/App';
import { MemoryStorage, type PlatformHttp } from '../../src/platform';
import { SAMPLE_GERMAN_LINGUAE_MD } from '../../src/ui/state/sampleData';
import { createEmptyDictionaryFile, parseAnnotatedTextFile } from '../../src/core';

afterEach(() => {
  cleanup();
});

const noopHttp: PlatformHttp = {
  async request() {
    return {
      status: 404,
      ok: false,
      headers: {},
      text: async () => '',
      arrayBuffer: async () => new ArrayBuffer(0),
    };
  },
};

async function seedSampleApp() {
  const storage = new MemoryStorage();
  const parsed = parseAnnotatedTextFile(SAMPLE_GERMAN_LINGUAE_MD, {
    now: '2026-12-30T10:00:00.000Z',
    generateId: () => 'sample-1',
  });
  if (!parsed.document) {
    throw new Error('Sample fixture failed to parse');
  }
  await storage.putText(parsed.document, { markDirty: false });
  const dict = createEmptyDictionaryFile('de', '2026-12-30T10:00:00.000Z');
  dict.entries.gehen = {
    headword: 'gehen',
    explanation: 'to go; to walk',
    details: 'Irregular verb: gehen – ging – ist gegangen.',
    createdAt: '2026-12-30T10:00:00.000Z',
    updatedAt: '2026-12-30T10:00:00.000Z',
    deletedAt: null,
  };
  dict.entries.anfangen = {
    headword: 'anfangen',
    explanation: 'to begin; to start',
    details: 'Separable prefix: an-. Past participle: angefangen.',
    createdAt: '2026-12-30T10:00:00.000Z',
    updatedAt: '2026-12-30T10:00:00.000Z',
    deletedAt: null,
  };
  // Unannotated word that exists in Personal Dictionary (must NOT auto-attach!)
  dict.entries.freund = {
    headword: 'Freund',
    explanation: 'friend',
    details: 'Noun (m.), plural: die Freunde.',
    createdAt: '2026-12-30T10:00:00.000Z',
    updatedAt: '2026-12-30T10:00:00.000Z',
    deletedAt: null,
  };
  await storage.putDictionary(dict, { markDirty: false });
  return storage;
}

describe('UI contracts (AGENTS.md invariants)', () => {
  it('enforces pure clean reading, read-only popover, exact labels, and zero forbidden words', async () => {
    const user = userEvent.setup();
    const storage = await seedSampleApp();
    render(<App storage={storage} http={noopHttp} />);

    // Open sample text
    await user.click(await screen.findByRole('button', { name: 'Read' }));

    // Highlight toggle MUST default to OFF (DEC-009)
    const toggle = screen.getByRole('checkbox', { name: /highlight annotated spans/i });
    expect(toggle).not.toBeChecked();
    expect(document.querySelector('[data-highlights="off"]')).toBeInTheDocument();

    // Forbidden terminology must never appear
    expect(document.body.textContent ?? '').not.toMatch(/\b(default|contextual)\b/i);

    // Click annotated word "ging" -> opens read-only FloatingPopover (DEC-010)
    await user.click(screen.getByText('ging'));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText('Explanation')).toBeInTheDocument();
    expect(within(dialog).getByText('to go; to walk')).toBeInTheDocument();
    expect(within(dialog).getByText('Here:')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Import explanation from…' }),
    ).toBeInTheDocument();

    // Popover must be read-only (no textboxes yet) and Details collapsed until clicked
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Irregular verb: gehen/)).not.toBeInTheDocument();

    // Expand Details
    await user.click(within(dialog).getByRole('button', { name: /Details/i }));
    expect(within(dialog).getByText(/Irregular verb: gehen/)).toBeInTheDocument();

    // Still zero forbidden words in popover
    expect(document.body.textContent ?? '').not.toMatch(/\b(default|contextual)\b/i);

    // Click Edit to reveal inputs
    await user.click(within(dialog).getByRole('button', { name: 'Edit' }));
    expect(within(dialog).getByLabelText('Explanation')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Here:')).toBeInTheDocument();
  });

  it('never auto-attaches existing Personal Dictionary words until user clicks Attach (DEC-005)', async () => {
    const user = userEvent.setup();
    const storage = await seedSampleApp();
    render(<App storage={storage} http={noopHttp} />);

    await user.click(await screen.findByRole('button', { name: 'Read' }));

    // "Freund" is in dictionary, NOT annotated in text
    const beforeDoc = await storage.getText('sample-1');
    expect(beforeDoc?.bodyMarkup).not.toContain('{{Freund|');

    await user.click(screen.getByText('Freund'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('friend')).toBeInTheDocument();

    // Clicking without Attach must leave bodyMarkup untouched
    const stillDoc = await storage.getText('sample-1');
    expect(stillDoc?.bodyMarkup).not.toContain('{{Freund|');

    await user.click(within(dialog).getByRole('button', { name: 'Attach' }));
    const afterDoc = await storage.getText('sample-1');
    expect(afterDoc?.bodyMarkup).toContain('{{Freund|');
  });

  it('shows Explanation and Details directly in Personal Dictionary and resolves local-only conflicts', async () => {
    const user = userEvent.setup();
    const storage = await seedSampleApp();
    await storage.addConflicts([
      {
        id: 'c-1',
        language: 'de',
        normalizedHeadword: 'gehen',
        displayHeadword: 'gehen',
        existingExplanation: 'to go; to walk',
        incomingExplanation: 'to walk; to leave',
        sourceLabel: 'second.linguae.md',
        detectedAt: '2026-12-30T11:00:00.000Z',
      },
    ]);

    render(<App storage={storage} http={noopHttp} />);
    await user.click(await screen.findByRole('button', { name: /Personal Dictionary/i }));

    // Directly shows Explanation and Details together (appears in list snippet + detail panel)
    expect(screen.getByText('Explanation')).toBeInTheDocument();
    expect(screen.getByText('Details')).toBeInTheDocument();
    expect(screen.getAllByText('to begin; to start').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Separable prefix: an-/)).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/\b(default|contextual)\b/i);

    // Switch to Conflicts tab
    await user.click(screen.getByRole('button', { name: /Conflicts/i }));
    expect(screen.getByText(/never synced to WebDAV/i)).toBeInTheDocument();
    expect(screen.getByText('to walk; to leave')).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/\b(default|contextual)\b/i);

    // Resolve via Use incoming
    await user.click(screen.getByRole('button', { name: 'Use incoming' }));
    expect(screen.getByText(/No unresolved import conflicts/i)).toBeInTheDocument();
    expect((await storage.getDictionary('de'))?.entries.gehen?.explanation).toBe(
      'to walk; to leave',
    );
  });

  it('opens dedicated Edit text mode from Reader', async () => {
    const user = userEvent.setup();
    const storage = await seedSampleApp();
    render(<App storage={storage} http={noopHttp} />);

    await user.click(await screen.findByRole('button', { name: 'Read' }));
    await user.click(screen.getByRole('button', { name: 'Edit text' }));

    expect(screen.getByRole('heading', { name: 'Edit text' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Body markup/i)).toHaveValue(
      (await storage.getText('sample-1'))?.bodyMarkup,
    );
  });
});
