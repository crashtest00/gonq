/** Vitest setup for the Nextcloud host: the shared jest-dom matchers and jsdom Range stubs from @gonq/editor, and a clean localStorage per test. */
import { afterEach } from 'vitest';
import '@gonq/editor/setupTests';

afterEach(() => localStorage.clear());

// JSDOM provides the element without the browser's dialog methods.
HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
HTMLDialogElement.prototype.close ??= function () { this.open = false; };
