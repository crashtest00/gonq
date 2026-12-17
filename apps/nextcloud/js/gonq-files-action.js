/**
 * "Open in Gonq" action for Markdown files in the Nextcloud Files app. Registers itself on
 * window._nc_fileactions (the list the Files app reads, same shape @nextcloud/files registerFileAction uses),
 * so no build step and no bundled dependency is needed. Opens /apps/gonq/f/<fileId>, served by PageController.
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
			window.location.assign(url);
			return Promise.resolve(null);
		},
	};

	if (typeof window._nc_fileactions === 'undefined') window._nc_fileactions = [];
	if (!window._nc_fileactions.some(function (a) { return a.id === action.id; })) window._nc_fileactions.push(action);
})();
