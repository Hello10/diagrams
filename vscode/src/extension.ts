import { basename } from "node:path/posix";

import * as vscode from "vscode";

import {
	type HighlightKind,
	highlight,
	type ParseError,
} from "../../src/index.ts";
import { read } from "../../src/reading.ts";
import {
	extendMarkdownIt,
	markdownHighlight,
	markdownProblems,
} from "./markdown.ts";
import { previewPage } from "./previewPage.ts";

const LANGUAGE = "dgrm";
/** A Markdown document holds diagrams in fenced blocks. */
const MARKDOWN = "markdown";

/** The editor's name for each kind of span. Color themes style these names. */
const TOKEN_TYPES: Record<HighlightKind, string> = {
	comment: "comment",
	directive: "macro",
	keyword: "keyword",
	type: "type",
	string: "string",
	label: "string",
	operator: "operator",
	property: "property",
	data: "variable",
	handle: "parameter",
	mode: "enumMember",
	event: "event",
	operation: "function",
};

const legend = new vscode.SemanticTokensLegend([
	...new Set(Object.values(TOKEN_TYPES)),
]);

function diagnostic(
	document: vscode.TextDocument,
	problem: ParseError,
): vscode.Diagnostic {
	const at = document.validatePosition(
		new vscode.Position(problem.line - 1, problem.col - 1),
	);
	const marked = new vscode.Diagnostic(
		document.getWordRangeAtPosition(at, /\S+/) ?? new vscode.Range(at, at),
		problem.message,
		problem.severity === "error"
			? vscode.DiagnosticSeverity.Error
			: vscode.DiagnosticSeverity.Warning,
	);
	marked.source = "diagrams";
	return marked;
}

const colors: vscode.DocumentSemanticTokensProvider = {
	provideDocumentSemanticTokens(document) {
		const builder = new vscode.SemanticTokensBuilder(legend);
		const text = document.getText();
		const spans =
			document.languageId === MARKDOWN
				? markdownHighlight(text)
				: highlight(text);
		for (const span of spans) {
			const line = span.line - 1;
			// A span may reach the carriage return the editor leaves off the line.
			const end = Math.min(span.endCol - 1, document.lineAt(line).text.length);
			if (end <= span.col - 1) continue;
			builder.push(
				new vscode.Range(line, span.col - 1, line, end),
				TOKEN_TYPES[span.kind],
			);
		}
		return builder.build();
	},
};

export function activate(context: vscode.ExtensionContext): {
	extendMarkdownIt: typeof extendMarkdownIt;
} {
	const diagnostics = vscode.languages.createDiagnosticCollection(LANGUAGE);
	/** The open previews, by the address of the document each one draws. */
	const previews = new Map<string, vscode.WebviewPanel>();

	const mark = (document: vscode.TextDocument, problems: ParseError[]) => {
		diagnostics.set(
			document.uri,
			problems.map((problem) => diagnostic(document, problem)),
		);
	};

	const refresh = (document: vscode.TextDocument) => {
		if (document.languageId === MARKDOWN) {
			mark(document, markdownProblems(document.getText()));
			return;
		}
		if (document.languageId !== LANGUAGE) return;
		const reading = read(document.getText());
		mark(document, reading.problems);
		void previews.get(document.uri.toString())?.webview.postMessage(reading);
	};

	/** Read a document afresh, wherever its text now is: an editor or the disk. */
	const reread = async (uri: vscode.Uri) => {
		refresh(await vscode.workspace.openTextDocument(uri));
	};

	const showPreview = () => {
		const document = vscode.window.activeTextEditor?.document;
		if (document?.languageId !== LANGUAGE) return;
		const key = document.uri.toString();
		const open = previews.get(key);
		if (open) {
			open.reveal(undefined, true);
			return;
		}
		const panel = vscode.window.createWebviewPanel(
			"diagrams.preview",
			`Preview ${basename(document.uri.path)}`,
			{ viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
			{ enableScripts: true },
		);
		previews.set(key, panel);
		panel.onDidDispose(() => previews.delete(key));
		// The page asks for its drawing each time it loads, which it does
		// again whenever its tab comes back into view.
		panel.webview.onDidReceiveMessage(() => void reread(document.uri));
		panel.webview.html = previewPage(panel.webview.cspSource);
	};

	// A change on disk reaches a preview whose document has no editor open.
	const files = vscode.workspace.createFileSystemWatcher(
		"**/*.{dgrm,dgrm.txt}",
	);
	files.onDidChange((uri) => {
		if (previews.has(uri.toString())) void reread(uri);
	});

	context.subscriptions.push(
		diagnostics,
		files,
		vscode.languages.registerDocumentSemanticTokensProvider(
			[{ language: LANGUAGE }, { language: MARKDOWN }],
			colors,
			legend,
		),
		vscode.commands.registerCommand("diagrams.showPreview", showPreview),
		vscode.workspace.onDidOpenTextDocument(refresh),
		vscode.workspace.onDidChangeTextDocument((event) =>
			refresh(event.document),
		),
		vscode.workspace.onDidCloseTextDocument((document) =>
			diagnostics.delete(document.uri),
		),
	);
	vscode.workspace.textDocuments.forEach(refresh);
	// The editor's Markdown preview takes this to draw fenced diagrams.
	return { extendMarkdownIt };
}
