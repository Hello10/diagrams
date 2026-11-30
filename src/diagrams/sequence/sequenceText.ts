import { FONT_SIZE_LABEL } from "../../style.ts";
import { estimateTextWidth } from "../../svg.ts";
import { decodeText } from "../flowchart/FlowchartParser.ts";

/**
 * Text handling shared by the sequence parser and renderer: how source text
 * becomes display text and back, and which words are colours.
 */

/** Source text as it displays: `<br>` in any spelling is a line break and
 * entity codes (`#9829;`, `#infin;`) are their characters. A backslash-n
 * stays as written: Mermaid sequence text breaks on `<br>` only. */
export function decodeLabel(raw: string): string {
	const KEEP = "";
	return decodeText(raw.replace(/\\n/g, KEEP)).replaceAll(KEEP, "\\n");
}

/** Display text as source: the inverse of `decodeLabel`. `#` would start a
 * comment and `;` would end the statement, so both go out as entity codes. */
export function encodeLabel(text: string): string {
	return text
		.replace(/#/g, "")
		.replace(/;/g, "#59;")
		.replaceAll("", "#35;")
		.replace(/\n/g, "<br/>");
}

/** Display text on one line: for places that draw a single line. */
export function oneLine(text: string): string {
	return text
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean)
		.join(" ");
}

/** Break `text` so that no line is wider than `maxWidth`, at spaces. Lines
 * already broken stay broken; a word wider than the limit keeps its line. */
export function wrapText(
	text: string,
	maxWidth: number,
	fontSize: number = FONT_SIZE_LABEL,
): string {
	const out: string[] = [];
	for (const line of text.split("\n")) {
		let current = "";
		for (const word of line.split(/\s+/).filter(Boolean)) {
			const next = current ? `${current} ${word}` : word;
			if (current && estimateTextWidth(next, fontSize) > maxWidth) {
				out.push(current);
				current = word;
			} else {
				current = next;
			}
		}
		out.push(current);
	}
	return out.join("\n");
}

/** A CSS colour safe to write into an attribute: a colour function or a
 * bare name. Anything else is not a colour. */
export function isColorValue(value: string): boolean {
	const v = value.trim();
	return (
		/^(rgba?|hsla?)\(\s*[-\d.%,/\s a-z]*\)$/i.test(v) ||
		/^#[0-9a-f]{3,8}$/i.test(v) ||
		isColorName(v)
	);
}

export function isColorName(word: string): boolean {
	return COLOR_NAMES.has(word.toLowerCase());
}

/** The CSS named colours, with `transparent` and `currentcolor`. */
const COLOR_NAMES = new Set(
	(
		"aliceblue antiquewhite aqua aquamarine azure beige bisque black " +
		"blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse " +
		"chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan " +
		"darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta " +
		"darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen " +
		"darkslateblue darkslategray darkslategrey darkturquoise darkviolet " +
		"deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite " +
		"forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green " +
		"greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender " +
		"lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan " +
		"lightgoldenrodyellow lightgray lightgreen lightgrey lightpink " +
		"lightsalmon lightseagreen lightskyblue lightslategray lightslategrey " +
		"lightsteelblue lightyellow lime limegreen linen magenta maroon " +
		"mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen " +
		"mediumslateblue mediumspringgreen mediumturquoise mediumvioletred " +
		"midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive " +
		"olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise " +
		"palevioletred papayawhip peachpuff peru pink plum powderblue purple " +
		"rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
		"seagreen seashell sienna silver skyblue slateblue slategray slategrey " +
		"snow springgreen steelblue tan teal thistle tomato turquoise violet " +
		"wheat white whitesmoke yellow yellowgreen transparent currentcolor"
	).split(" "),
);
