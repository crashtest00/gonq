/**
 * "Open in Gonq" action for Markdown files in the Nextcloud Files app. Registers itself the way
 * @nextcloud/files 4 registerFileAction does for the Files app of Nextcloud 33+ (the fileActions Map in
 * window._nc_files_scope.v4_0, plus its register:action event), so no build step and no bundled dependency is needed.
 * The legacy window._nc_fileactions array is also filled for older Files apps. Opens /apps/gonq/f/<fileId> in a new tab, served by PageController.
 */
(function () {
	'use strict';
	var EXTENSIONS = /\.(md|markdown|mdown|mkd)$/i;
	var ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M5 3h9l5 5v13H5zm8 1.5V9h4.5zM8 12v6h1.5v-3.5l1.5 2 1.5-2V18H14v-6h-1.5L11 14l-1.5-2z"/></svg>';

	function isMarkdown(node) {
		return node && node.type === 'file' && (node.mime === 'text/markdown' || EXTENSIONS.test(node.basename || node.path || ''));
	}

	var action = {
		id: 'gonq-open',
		displayName: function () { return 'Open in Gonq'; },
		iconSvgInline: function () { return ICON; },
		order: -5,
		enabled: function (context) {
			var nodes = Array.isArray(context) ? context : (context && context.nodes) || [];
			return nodes.length === 1 && isMarkdown(nodes[0]);
		},
		exec: function (context) {
			var node = context && context.nodes ? context.nodes[0] : context;
			var url = (window.OC && window.OC.generateUrl ? window.OC.generateUrl('/apps/gonq/f/{id}', { id: node.fileid }) : '/index.php/apps/gonq/f/' + node.fileid);
			// a new tab keeps the editor already open in this one; the opened page's own Web Lock guard refuses a second tab on the same file
			window.open(url, '_blank', 'noopener');
			return Promise.resolve(null);
		},
	};

	function register(a) {
		window._nc_files_scope = window._nc_files_scope || {};
		var scope = window._nc_files_scope.v4_0 = window._nc_files_scope.v4_0 || {};
		if (!(scope.fileActions instanceof Map)) scope.fileActions = new Map();
		if (!scope.fileActions.has(a.id)) {
			scope.fileActions.set(a.id, a);
			if (scope.registry && typeof scope.registry.dispatchEvent === 'function') {
				scope.registry.dispatchEvent(new CustomEvent('register:action', { detail: a }));
			}
		}
		if (typeof window._nc_fileactions === 'undefined') window._nc_fileactions = [];
		if (!window._nc_fileactions.some(function (x) { return x.id === a.id; })) window._nc_fileactions.push(a);
	}

	register(action);
})();
