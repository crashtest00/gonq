/** Covers per-message editing in the desktop comments sidebar: every message has its own Edit control, the current author's opens the editor at once, another author's asks first (Cancel does nothing, confirm opens it), and Save changes only that message's text in the file; "Edit thread" is gone. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import App from '../App';
import type { FileAccess } from '@gonq/editor/platform/files';

vi.setConfig({ testTimeout: 30000 });

const A = 'c20260910143022a3f9c1';
const DOC = `Para one [💬](#md-thread-${A}) here.\n\n<!--\n@thread ${A}\n@status open\n\n[User | 2026-09-10T14:30:22+02:00]\nFirst?\n\n[bot | 2026-09-10T14:31:00+02:00]\nAnswer.\n\n[User | 2026-09-10T14:32:00+02:00]\nThanks.\n-->\n`;

async function setup() {
  const saved: string[] = [];
  const files: FileAccess = {
    pickDocument: async () => ({ name: 'a.md', path: '/d/a.md', text: DOC }),
    saveDocument: async (d) => {
      saved.push(d.text);
      return { name: d.name, path: d.path };
    },
    saveDocumentAs: async (d) => ({ name: d.name, path: null }),
  };
  const user = userEvent.setup();
  render(<App files={files} />);
  await user.click(screen.getByRole('menuitem', { name: 'File' }));
  await user.click(await screen.findByRole('menuitem', { name: /^Open…/ }));
  await screen.findByTestId('editor');
  await user.click(screen.getByRole('button', { name: 'Comments' }));
  await user.click(await screen.findByRole('button', { name: /First\?/ }));
  const save = async () => {
    await user.click(screen.getByRole('menuitem', { name: 'File' }));
    await user.click(await screen.findByRole('menuitem', { name: /^Save(?! As)/ }));
    return saved[saved.length - 1];
  };
  return { user, save };
}
const sidebar = () => within(screen.getByRole('complementary', { name: 'Comments' }));

test('every message has an edit control and the old Edit thread label is gone', async () => {
  await setup();
  for (const n of [1, 2, 3]) expect(sidebar().getByRole('button', { name: `Edit message ${n}` })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Edit thread' })).toBeNull();
});

test("editing the current author's reply opens the editor without asking and changes only that reply", async () => {
  const { user, save } = await setup();
  await user.click(sidebar().getByRole('button', { name: 'Edit message 3' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  const box = screen.getByRole('textbox', { name: 'Edit comment' }) as HTMLTextAreaElement;
  expect(box.value).toBe('Thanks.');
  await user.clear(box);
  await user.type(box, 'Thanks a lot.');
  await user.click(sidebar().getByRole('button', { name: 'Save' }));
  const text = await save();
  expect(text).toBe(DOC.replace('Thanks.', 'Thanks a lot.'));
  expect(text).not.toMatch(/edited/i);
});

test("another author's message asks first: Cancel changes nothing, confirm opens the editor", async () => {
  const { user, save } = await setup();
  await user.click(sidebar().getByRole('button', { name: 'Edit message 2' }));
  const ask = screen.getByRole('alertdialog');
  expect(ask).toHaveTextContent('bot');
  await user.click(within(ask).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Edit comment' })).toBeNull();

  await user.click(sidebar().getByRole('button', { name: 'Edit message 2' }));
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Edit message' }));
  const box = screen.getByRole('textbox', { name: 'Edit comment' });
  await user.clear(box);
  await user.type(box, 'Fixed.');
  await user.click(sidebar().getByRole('button', { name: 'Save' }));
  expect(await save()).toBe(DOC.replace('Answer.', 'Fixed.'));
});
