/** Covers the mobile app showing a refused or failed openLink in the error banner, naming the link. */
import { act, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { openLink } from '@gonq/editor/editor/openLink';
import { renderMobileApp } from '../testing/renderMobileApp';

it('shows a refused link in the banner', async () => {
  await renderMobileApp();
  act(() => openLink('http://example.com/a'));
  expect(await screen.findByText(/Could not open http:\/\/example\.com\/a/)).toBeTruthy();
});
