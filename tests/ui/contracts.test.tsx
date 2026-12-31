// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
      within(dialog).getByRole('button', { name: 'Import Explanation From…' }),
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

    // Resolve via Use Incoming
    await user.click(screen.getByRole('button', { name: 'Use Incoming' }));
    expect(screen.getByText(/No unresolved import conflicts/i)).toBeInTheDocument();
    expect((await storage.getDictionary('de'))?.entries.gehen?.explanation).toBe(
      'to walk; to leave',
    );
  });

  it('opens dedicated Edit Text mode from Reader', async () => {
    const user = userEvent.setup();
    const storage = await seedSampleApp();
    render(<App storage={storage} http={noopHttp} />);

    await user.click(await screen.findByRole('button', { name: 'Read' }));
    await user.click(screen.getByRole('button', { name: 'Edit Text' }));

    expect(screen.getByRole('heading', { name: 'Edit Text' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Body Markup/i)).toHaveValue(
      (await storage.getText('sample-1'))?.bodyMarkup,
    );
  });

  it('supports dragging the reading FloatingPopover by its header', async () => {
    const user = userEvent.setup();
    const storage = await seedSampleApp();
    render(<App storage={storage} http={noopHttp} />);

    await user.click(await screen.findByRole('button', { name: 'Read' }));
    await user.click(screen.getByText('ging'));

    const dialog = await screen.findByRole('dialog');
    const handle = within(dialog).getByTestId('popover-drag-handle');

    const downEvent = new Event('pointerdown', { bubbles: true, cancelable: true });
    Object.assign(downEvent, { clientX: 100, clientY: 100, button: 0, pointerType: 'mouse' });
    fireEvent(handle, downEvent);

    const moveEvent = new Event('pointermove', { bubbles: true, cancelable: true });
    Object.assign(moveEvent, { clientX: 260, clientY: 220, pointerType: 'mouse' });
    fireEvent(window, moveEvent);

    const upEvent = new Event('pointerup', { bubbles: true, cancelable: true });
    Object.assign(upEvent, { clientX: 260, clientY: 220, pointerType: 'mouse' });
    fireEvent(window, upEvent);

    expect(dialog.style.left).toBe('160px');
    expect(dialog.style.top).toBe('120px');
  });

  it('supports multi-file import accumulation, single-file preview, removal, and separate Paste Contents', async () => {
    const user = userEvent.setup();
    const storage = new MemoryStorage();
    render(<App storage={storage} http={noopHttp} />);

    const nav = await screen.findByRole('navigation', { name: 'Primary navigation' });
    await user.click(within(nav).getByRole('button', { name: 'Import' }));

    // Removed "(Optional)" and "Source Label"; custom English Select Files button exists
    expect(screen.getByText('Choose Files')).toBeInTheDocument();
    expect(screen.queryByText(/Optional/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Source Label/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select Files' })).toBeInTheDocument();
    expect(screen.getByLabelText('Paste Contents')).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/\b(default|contextual)\b/i);

    const fileInput = screen.getByLabelText('Upload Files') as HTMLInputElement;
    const file1 = new File(
      [
        '---\ntitle: Text One\nlanguage: de\n---\n\nHallo {{Welt|1}}.\n\n---annotations---\n1:\n  lemma: Welt\n  explanation: world\n',
      ],
      'one.linguae.md',
      { type: 'text/markdown', lastModified: 1 },
    );
    const file2 = new File(
      [
        '---\ntitle: Text Two\nlanguage: fr\n---\n\nBonjour {{monde|1}}.\n\n---annotations---\n1:\n  lemma: monde\n  explanation: world\n',
      ],
      'two.linguae.md',
      { type: 'text/markdown', lastModified: 2 },
    );
    const file3 = new File(['---\ntitle: Remove Me\nlanguage: en\n---\n\nSkip.\n'], 'three.linguae.md', {
      type: 'text/markdown',
      lastModified: 3,
    });

    // First selection adds file1
    await user.upload(fileInput, [file1]);
    expect(await screen.findByText('one.linguae.md')).toBeInTheDocument();
    // No content preview shown automatically
    expect(screen.queryByRole('region', { name: 'Contents' })).not.toBeInTheDocument();

    // Second selection appends file2 & file3 without overwriting file1
    await user.upload(fileInput, [file2, file3]);
    expect(await screen.findByText('one.linguae.md')).toBeInTheDocument();
    expect(screen.getByText('two.linguae.md')).toBeInTheDocument();
    expect(screen.getByText('three.linguae.md')).toBeInTheDocument();

    // Clicking a file shows ONLY that file's content under Contents
    await user.click(screen.getByRole('button', { name: 'one.linguae.md' }));
    const preview = screen.getByRole('region', { name: 'Contents' });
    expect(within(preview).getByText(/Text One/)).toBeInTheDocument();
    expect(within(preview).queryByText(/Text Two/)).not.toBeInTheDocument();

    // Switching to another file replaces preview
    await user.click(screen.getByRole('button', { name: 'two.linguae.md' }));
    expect(within(screen.getByRole('region', { name: 'Contents' })).getByText(/Text Two/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Contents' })).queryByText(/Text One/)).not.toBeInTheDocument();

    // Remove file3 via × button
    await user.click(screen.getByRole('button', { name: 'Remove three.linguae.md' }));
    expect(screen.queryByText('three.linguae.md')).not.toBeInTheDocument();

    // Import remaining 2 files in one batch
    await user.click(screen.getByRole('button', { name: 'Import Files' }));
    expect(await screen.findByText('Import Completed')).toBeInTheDocument();
    expect(screen.getByText(/2 succeeded, 0 failed/i)).toBeInTheDocument();

    const texts = await storage.listTexts();
    expect(texts.map((t) => t.title).sort()).toEqual(['Text One', 'Text Two']);

    // Personal Dictionary tab also has Choose Files + Paste Contents without Source Label
    await user.click(screen.getByRole('button', { name: 'Personal Dictionary Batch (.yaml / .json)' }));
    expect(screen.getByText('Choose Files')).toBeInTheDocument();
    expect(screen.queryByText(/Source Label/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Paste Contents')).toBeInTheDocument();
  });

  it('renders App Updates settings cleanly with formal Title Case labels and zero forbidden words', async () => {
    const user = userEvent.setup();
    const storage = new MemoryStorage();
    render(<App storage={storage} http={noopHttp} />);

    const nav = await screen.findByRole('navigation', { name: 'Primary navigation' });
    expect(within(nav).getByText('Linguae')).toBeInTheDocument();
    expect(within(nav).queryByText('linguae')).not.toBeInTheDocument();
    await user.click(within(nav).getByRole('button', { name: 'Settings' }));

    expect(screen.getByRole('heading', { name: 'App Updates' })).toBeInTheDocument();
    expect(screen.getByLabelText('GitHub Repository')).toHaveValue('Sarculo/linguae');
    expect(screen.getByLabelText('GitHub Token (Private Repo Only)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check for Updates' })).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/\b(default|contextual)\b/i);
  });

  it('opens unannotated word directly into Add Note with Headword default, no placeholders, and triangle-button dropdowns', async () => {
    const user = userEvent.setup();
    const storage = await seedSampleApp();
    render(<App storage={storage} http={noopHttp} />);

    await user.click(await screen.findByRole('button', { name: 'Read' }));

    // Click an unannotated word NOT in Personal Dictionary ("Wetter")
    await user.click(screen.getByText('Wetter'));
    const dialog = await screen.findByRole('dialog');

    // 2a: No "Not annotated yet" line
    expect(within(dialog).queryByText(/Not annotated yet/i)).not.toBeInTheDocument();

    // 2b: Label is "Headword", not "Headword (Lemma)"
    const headwordInput = within(dialog).getByLabelText('Headword') as HTMLInputElement;
    expect(within(dialog).queryByText(/Headword \(Lemma\)/i)).not.toBeInTheDocument();
    expect(headwordInput).not.toHaveAttribute('list');
    expect(headwordInput).toHaveAttribute('autocomplete', 'off');

    // 2e: No placeholders on Explanation or Here:
    const expInput = within(dialog).getByLabelText('Explanation');
    const hereInput = within(dialog).getByLabelText('Here:');
    expect(expInput).not.toHaveAttribute('placeholder');
    expect(hereInput).not.toHaveAttribute('placeholder');

    // 2c: Link Existing Headword is present at the bottom of the Add Note form
    const pickerInput = within(dialog).getByLabelText('Link Existing Headword');
    expect(pickerInput).toHaveAttribute('autocomplete', 'off');
    expect(
      expInput.compareDocumentPosition(pickerInput) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // 2f: Clicking textboxes does NOT pop up dropdown lists; triangle buttons do
    await user.click(headwordInput);
    expect(within(dialog).queryByText('gehen')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Toggle Headword List' }));
    expect(within(dialog).getByText('gehen')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Toggle Headword List' }));
    expect(within(dialog).queryByText('gehen')).not.toBeInTheDocument();

    await user.click(pickerInput);
    expect(within(dialog).queryByText('anfangen')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Toggle Personal Dictionary List' }));
    expect(within(dialog).getByText('anfangen')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Toggle Personal Dictionary List' }));

    // 2d: Save with empty Headword + non-empty Explanation defaults headword to "Wetter"
    await user.type(expInput, 'weather');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    const savedDict = await storage.getDictionary('de');
    expect(savedDict?.entries.wetter?.headword).toBe('Wetter');
    expect(savedDict?.entries.wetter?.explanation).toBe('weather');

    // Re-click "Wetter" and confirm explanation is preserved & visible
    await user.click(screen.getByText('Wetter'));
    const reopen = await screen.findByRole('dialog');
    expect(within(reopen).getByText('weather')).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/\b(default|contextual)\b/i);
  });

  it('supports Notes view CRUD and position-based footnote * citations in Reader', async () => {
    const user = userEvent.setup();
    const storage = await seedSampleApp();
    render(<App storage={storage} http={noopHttp} />);

    // Create a note in the Notes tab
    const nav = await screen.findByRole('navigation', { name: 'Primary navigation' });
    await user.click(within(nav).getByRole('button', { name: 'Notes' }));
    await user.click(screen.getByRole('button', { name: 'New Note' }));
    await user.type(screen.getByLabelText('Header'), 'Verb Position Rule');
    await user.type(screen.getByLabelText('Content'), 'In main clauses the conjugated verb is second.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('heading', { name: 'Verb Position Rule' })).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/\b(default|contextual)\b/i);

    // Go to Reader and insert a footnote citation after "ging" via fixed * Note button
    await user.click(within(nav).getByRole('button', { name: 'Texts' }));
    await user.click(await screen.findByRole('button', { name: 'Read' }));

    await user.click(screen.getByRole('button', { name: '* Note' }));
    expect(screen.getByText('Click a word to place *')).toBeInTheDocument();
    await user.click(screen.getByText('ging'));

    // Auto-opened Note Citation menu offers New Note / Attach Existing Note
    const noteDialog = await screen.findByRole('dialog', { name: 'Note Citation' });
    expect(within(noteDialog).getByRole('button', { name: 'New Note' })).toBeInTheDocument();
    expect(within(noteDialog).getByRole('button', { name: 'Attach Existing Note' })).toBeInTheDocument();

    // Citation marker is placed right after {{ging|1}} in bodyMarkup (outside the word span!)
    const updatedDoc = await storage.getText('sample-1');
    expect(updatedDoc?.bodyMarkup).toContain('{{ging|1}}[^n1]');

    // Attach existing note using triangle button (never auto-pops on focus)
    await user.click(within(noteDialog).getByRole('button', { name: 'Attach Existing Note' }));
    const searchInput = within(noteDialog).getByLabelText('Search Notes');
    await user.click(searchInput);
    expect(within(noteDialog).queryByText('Verb Position Rule')).not.toBeInTheDocument();
    await user.click(within(noteDialog).getByRole('button', { name: 'Toggle Notes List' }));
    expect(within(noteDialog).getByText('Verb Position Rule')).toBeInTheDocument();
    await user.click(within(noteDialog).getByRole('button', { name: 'Attach' }));

    expect(await within(noteDialog).findByText('In main clauses the conjugated verb is second.')).toBeInTheDocument();
    await user.click(within(noteDialog).getByRole('button', { name: 'Close' }));

    // Re-open via superscript * button
    await user.click(screen.getByRole('button', { name: 'Note: Verb Position Rule' }));
    const reopened = await screen.findByRole('dialog', { name: 'Verb Position Rule' });
    expect(within(reopened).getByText('In main clauses the conjugated verb is second.')).toBeInTheDocument();

    // Remove citation
    await user.click(within(reopened).getByRole('button', { name: 'Remove Citation' }));
    const afterRemove = await storage.getText('sample-1');
    expect(afterRemove?.bodyMarkup).not.toContain('[^n1]');
    expect(document.body.textContent ?? '').not.toMatch(/\b(default|contextual)\b/i);
  });

  it('shows independent floating shortcut hint for phrase selection and allows configuring the shortcut in Settings', async () => {
    const user = userEvent.setup();
    const storage = await seedSampleApp();
    render(<App storage={storage} http={noopHttp} />);

    // Open Reader and select a multi-word phrase inside a plain text span
    await user.click(await screen.findByRole('button', { name: 'Read' }));
    const plainWord = screen.getByText('schneller');
    const plainContainer = plainWord.parentElement as HTMLElement;
    const textNode = plainWord.firstChild as Text;

    const origGetSelection = window.getSelection;
    const mockRange = {
      startContainer: textNode,
      startOffset: 0,
      endContainer: textNode,
      endOffset: textNode.length,
      getBoundingClientRect: () => ({ top: 10, left: 10, bottom: 28, right: 90 }),
    };
    window.getSelection = (() => ({
      isCollapsed: false,
      rangeCount: 1,
      toString: () => 'schneller zu',
      getRangeAt: () => mockRange,
      removeAllRanges: () => {},
    })) as unknown as typeof window.getSelection;

    try {
      // Expand text node temporarily so selection length fits within bounds
      const origVal = textNode.nodeValue;
      textNode.nodeValue = 'schneller zu';
      fireEvent.mouseUp(plainContainer);
      expect(screen.queryByText(/Selected “/i)).not.toBeInTheDocument();
      const status = await screen.findByRole('status');
      expect(status).toHaveTextContent('Press Enter to annotate');

      // Pressing Enter opens the Add Note popover for the selected phrase
      fireEvent.keyDown(window, { key: 'Enter' });
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByLabelText('Headword')).toBeInTheDocument();
      expect(within(dialog).getByText('schneller zu')).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Close' }));
      textNode.nodeValue = origVal;
    } finally {
      window.getSelection = origGetSelection;
    }

    // Configure custom shortcut in Settings -> Reading Preferences
    const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
    await user.click(within(nav).getByRole('button', { name: 'Settings' }));
    const shortcutInput = screen.getByLabelText('Annotate Selected Phrase Shortcut') as HTMLInputElement;
    expect(shortcutInput).toHaveValue('Enter');
    expect(document.body.textContent ?? '').not.toMatch(/\b(default|contextual)\b/i);

    fireEvent.keyDown(shortcutInput, { key: 'e', ctrlKey: true });
    expect(shortcutInput).toHaveValue('Ctrl+E');
    await user.click(screen.getByRole('button', { name: 'Save Preferences' }));
    expect((await storage.getSettings()).annotatePhraseShortcut).toBe('Ctrl+E');

    // Reset back to Enter
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(shortcutInput).toHaveValue('Enter');
    await user.click(screen.getByRole('button', { name: 'Save Preferences' }));
    expect((await storage.getSettings()).annotatePhraseShortcut).toBe('Enter');
  });

  it('imports inline ---notes--- in .linguae.md and standalone Notes batches via ImportView', async () => {
    const user = userEvent.setup();
    const storage = new MemoryStorage();
    render(<App storage={storage} http={noopHttp} />);

    const nav = await screen.findByRole('navigation', { name: 'Primary navigation' });
    await user.click(within(nav).getByRole('button', { name: 'Import' }));

    // Import .linguae.md with ---notes---
    const mdWithNote = `---
title: Note Import Story
language: de
---

Er {{ging|1}}[^n1] los.

---annotations---
1:
  lemma: gehen
  explanation: to go

---notes---
n1:
  header: V2 Rule
  content: Verb stands second in main clauses.
`;
    const pasteBox = screen.getByLabelText('Paste Contents');
    fireEvent.change(pasteBox, { target: { value: mdWithNote } });
    await user.click(screen.getByRole('button', { name: 'Import Pasted' }));

    expect(await screen.findByText('Import Completed')).toBeInTheDocument();
    expect(screen.getByText(/New Notes added: 1/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open Text' }));

    // Clicking the imported superscript * displays the linked note
    await user.click(await screen.findByRole('button', { name: 'Note: V2 Rule' }));
    const noteDialog = await screen.findByRole('dialog', { name: 'V2 Rule' });
    expect(within(noteDialog).getByText('Verb stands second in main clauses.')).toBeInTheDocument();
    await user.click(within(noteDialog).getByRole('button', { name: 'Close' }));

    // Import standalone Notes batch via the Notes Batch tab
    await user.click(within(nav).getByRole('button', { name: 'Import' }));
    await user.click(screen.getByRole('button', { name: 'Notes Batch (.yaml / .json)' }));
    const notesBatch = `notes:
  - header: Cultural Context
    content: Informal greetings in southern Germany.
  - header: V2 Rule
    content: Verb stands second in main clauses.
`;
    fireEvent.change(screen.getByLabelText('Paste Contents'), { target: { value: notesBatch } });
    await user.click(screen.getByRole('button', { name: 'Import Pasted' }));

    expect(await screen.findByText(/New Notes added: 1/i)).toBeInTheDocument();
    expect(screen.getByText(/Unchanged existing Notes: 1/i)).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/\b(default|contextual)\b/i);

    await user.click(within(nav).getByRole('button', { name: 'Notes' }));
    expect(await screen.findByRole('heading', { name: 'Cultural Context' })).toBeInTheDocument();
    expect(screen.getByText('V2 Rule')).toBeInTheDocument();
  });
});
