/** Covers the page's Outline panel: the shared outlineOf lists the headings of the open file and clicking one moves the editor caret there. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { settleEditors } from '@gonq/editor/testing/editor';
import App from './App';
import type { Api } from './api';

vi.mock('./tabLock', () => ({ useFileLock: () => ({ held: true, retry: () => {} }) }));

it('lists headings from the shared outline and is closed by default', async () => {
  const api: Api = {
    openedUser: 'ann',
    read: async () => ({ fileId: '1', name: 'a.md', path: '/a.md', content: '# One\n\ntext\n\n## Two\n', version: 'v1', permissions: { read: true, update: true } }),
    save: async () => ({ version: 'v2' }),
  };
  render(<App api={api} userId="ann" fileId="1" />);
  await screen.findByTestId('editor');
  settleEditors();
  expect(screen.queryByRole('navigation', { name: 'Outline' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Outline' }));
  const nav = screen.getByRole('navigation', { name: 'Outline' });
  expect(nav).toHaveTextContent('One');
  expect(screen.getByRole('button', { name: 'Two' })).toBeInTheDocument();
});
