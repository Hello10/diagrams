import { highlight } from "../../api.ts";

/** The spans of each line of a class diagram body, as `kind:text`. */
function lines(body: string): string[][] {
	const source = `class\n${body}`;
	const out: string[][] = body.split("\n").map(() => []);
	for (const span of highlight(source)) {
		out[span.line - 2]?.push(
			`${span.kind}:${source.slice(span.from, span.to)}`,
		);
	}
	return out;
}
const line = (text: string) => lines(text)[0];

describe("class diagram highlighting comes from the parse", () => {
	test("the header", () => {
		expect(highlight("class\nclass A")[0]).toMatchObject({
			kind: "keyword",
			from: 0,
			to: 5,
		});
		expect(highlight("classDiagram-v2\nclass A")[0]).toMatchObject({
			kind: "keyword",
			from: 0,
			to: 15,
		});
	});

	test("class statements", () => {
		expect(line('class Animal["Animal with a label"]:::warm {')).toEqual([
			"keyword:class",
			"type:Animal",
			'string:"Animal with a label"',
			"type:warm",
		]);
		expect(line("class `Car Class`~T~ <<interface>>")).toEqual([
			"keyword:class",
			"type:`Car Class`~T~",
			"keyword:<<interface>>",
		]);
		expect(
			lines("class A {\n  +int age\n  <<abstract>>\n  +eat()*\n}"),
		).toEqual([
			["keyword:class", "type:A"],
			["property:+int age"],
			["keyword:<<abstract>>"],
			["property:+eat()*"],
			[],
		]);
		expect(line("class Foo { +int bar }")).toEqual([
			"keyword:class",
			"type:Foo",
			"property:+int bar",
		]);
	});

	test("relationships and members after a colon", () => {
		expect(line('Animal "1" <|--|> "many" Zebra : both ways')).toEqual([
			"type:Animal",
			'string:"1"',
			"operator:<|--|>",
			'string:"many"',
			"type:Zebra",
			"label:both ways",
		]);
		expect(line("bar ()-- foo")).toEqual([
			"type:bar",
			"operator:()--",
			"type:foo",
		]);
		expect(line("A<|..B")).toEqual(["type:A", "operator:<|..", "type:B"]);
		expect(line("`Car Class` : +int wheels")).toEqual([
			"type:`Car Class`",
			"property:+int wheels",
		]);
		expect(line("Shape : <<interface>>")).toEqual([
			"type:Shape",
			"keyword:<<interface>>",
		]);
	});

	test("a word that is a keyword elsewhere is a class name in a relationship", () => {
		expect(line("note --> Pad")).toEqual([
			"type:note",
			"operator:-->",
			"type:Pad",
		]);
		expect(line("Title <|-- Subtitle")).toEqual([
			"type:Title",
			"operator:<|--",
			"type:Subtitle",
		]);
	});

	test("namespaces, notes, annotations", () => {
		expect(
			lines('namespace Company.Engineering["Eng"] {\n  class Dev\n}'),
		).toEqual([
			["keyword:namespace", "type:Company.Engineering", 'string:"Eng"'],
			["keyword:class", "type:Dev"],
			[],
		]);
		expect(line('note for `Car Class` "hello<br>there"')).toEqual([
			"keyword:note",
			"keyword:for",
			"type:`Car Class`",
			'string:"hello<br>there"',
		]);
		expect(line("<<interface>> Shape")).toEqual([
			"keyword:<<interface>>",
			"type:Shape",
		]);
	});

	test("direction and accessibility", () => {
		expect(line("direction LR")).toEqual(["keyword:direction", "keyword:LR"]);
		expect(lines("accTitle: A title\naccDescr {\n  Some words\n}")).toEqual([
			["keyword:accTitle", "label:A title"],
			["keyword:accDescr"],
			["label:Some words"],
			[],
		]);
	});

	test("styling and interaction", () => {
		expect(line("style Animal fill:#f9f,stroke:#333")).toEqual([
			"keyword:style",
			"type:Animal",
			"data:fill:#f9f,stroke:#333",
		]);
		expect(line("classDef hot,cold fill:#f96;")).toEqual([
			"keyword:classDef",
			"type:hot,cold",
			"data:fill:#f96",
		]);
		expect(line('cssClass "Animal,Zebra" hot')).toEqual([
			"keyword:cssClass",
			'string:"Animal,Zebra"',
			"type:hot",
		]);
		expect(line('link Animal "https://example.org" "tip" _blank')).toEqual([
			"keyword:link",
			"type:Animal",
			'string:"https://example.org"',
			'string:"tip"',
			"keyword:_blank",
		]);
		expect(line('click Zebra call run(1, 2) "tip"')).toEqual([
			"keyword:click",
			"type:Zebra",
			"keyword:call",
			"data:run(1, 2)",
			'string:"tip"',
		]);
		expect(line('click Zebra href "https://example.org"')).toEqual([
			"keyword:click",
			"type:Zebra",
			"keyword:href",
			'string:"https://example.org"',
		]);
	});

	test("comments, whole-line and trailing", () => {
		expect(lines("%% a note\nA --> B %% after")).toEqual([
			["comment:%% a note"],
			["type:A", "operator:-->", "type:B", "comment:%% after"],
		]);
	});

	test("a line that does not parse keeps what was read before the error", () => {
		expect(line("class Foo Bar")).toEqual(["keyword:class", "type:Foo"]);
		expect(line("A --> ")).toEqual(["type:A", "operator:-->"]);
		expect(line('note "unclosed')).toEqual([
			"keyword:note",
			'string:"unclosed',
		]);
	});
});
