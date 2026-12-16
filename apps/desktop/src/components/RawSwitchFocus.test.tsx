/** The desktop Raw Markdown switch uses the shared focus ring and keeps focus when toggled with Space. */
import { screen } from '@testing-library/react';
import { openDocument, renderApp, testDoc } from '../testing/renderApp';

test('the Raw Markdown switch supports keyboard focus in both modes', async () => {
  const { user } = renderApp({ docs: testDoc('# Heading\n') });
  await openDocument(user);
  const editor = screen.getByRole('textbox');
  await user.click(editor);
  await user.tab();

  const rawSwitch = screen.getByRole('switch', { name: 'Raw Markdown' });
  expect(rawSwitch).toHaveFocus();
  expect(rawSwitch).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-ring');
  expect(rawSwitch).not.toBeChecked();

  await user.keyboard(' ');
  expect(rawSwitch).toBeChecked();
  expect(rawSwitch).toHaveFocus();

  await user.tab({ shift: true });
  expect(editor).toHaveFocus();

  await user.tab();
  expect(rawSwitch).toHaveFocus();
  await user.keyboard(' ');
  expect(rawSwitch).not.toBeChecked();
  expect(rawSwitch).toHaveFocus();
});
