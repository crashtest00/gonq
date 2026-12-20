/** Nextcloud regression coverage for localized controls, keyboard access and thread focus return. */
import { register, unregister } from '@nextcloud/l10n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { settleEditors } from '@gonq/editor/testing/editor';
import App from './App';
import { createHost } from './host/boundary';

it('uses the Nextcloud catalog and returns keyboard focus to the thread marker', async () => {
  const id = 'c20260910143000a3f9c1';
  const content = `Anchor [💬](#md-thread-${id})\n\n<!--\n@thread ${id}\n@status open\n\n[Ann | 2026-09-10]\nOriginal\n-->\n`;
  register('gonq', { Save: 'Speichern', 'Open comment thread': 'Offener Kommentarverlauf' });
  try {
    const host = createHost({
      openedUser: 'ann',
      read: async () => ({
        fileId: '42', name: 'notes.md', path: '/notes.md', content, version: 'v1',
        permissions: { read: true, update: true },
      }),
      save: async () => ({ version: 'v2' }),
    });
    render(<App host={host} fileId="42" />);
    settleEditors(await screen.findByTestId('editor'));
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();
    const marker = await screen.findByRole('button', { name: 'Offener Kommentarverlauf' });
    expect(marker.tabIndex).toBe(0);
    marker.focus();
    fireEvent.keyDown(marker, { key: 'Enter' });
    const dialog = screen.getByRole('dialog', { name: 'Comment thread' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(marker).toHaveFocus());
  } finally {
    unregister('gonq');
  }
});
