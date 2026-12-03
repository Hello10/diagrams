/** How a drawing and its problems look, in the preview of a diagram and in
 * the preview of a Markdown document. A drawing has no background of its own:
 * the page it sits on paints one. */
export const DRAWING_STYLE = `
.dgrm { background: #fff; color: #1f2328; padding: 16px; margin: 0 0 16px; }
.dgrm-problems { list-style: none; margin: 0 0 12px; padding: 0; font-family: var(--vscode-editor-font-family); font-size: 12px; }
.dgrm-problems:empty { display: none; }
.dgrm-problems .error { color: #b42318; }
.dgrm-problems .warning { color: #9a6700; }
.dgrm-drawing svg { max-width: 100%; height: auto; }
.dgrm-drawing.stale { opacity: 0.4; }
`;
