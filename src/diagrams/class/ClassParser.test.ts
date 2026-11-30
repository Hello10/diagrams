import { parse, toPlaintext } from "../../api.ts";
import { assertOk } from "../../testUtils.ts";
import { ClassDiagram } from "./ClassDiagram.ts";
import type {
	ClassDiagramAST,
	ClassMarker,
	ClassRelationship,
} from "./classTypes.ts";

/** The AST of a diagram body, which must parse with no diagnostics. */
function ast(body: string): ClassDiagramAST {
	const result = parse<ClassDiagramAST>(`classDiagram\n${body}`);
	if (result.ok) expect(result.warnings ?? []).toEqual([]);
	return assertOk<ClassDiagramAST>(result);
}

/** A diagram body's diagnostics, as `severity line:col message`. */
function diagnostics(body: string): string[] {
	const result = parse<ClassDiagramAST>(`classDiagram\n${body}`);
	const list = result.ok ? (result.warnings ?? []) : result.errors;
	return list.map((d) => `${d.severity} ${d.line}:${d.col} ${d.message}`);
}

const cls = (diagram: ClassDiagramAST, id: string) => {
	const node = diagram.classes.find((c) => c.id === id);
	if (!node) throw new Error(`no class ${id}`);
	return node;
};
const ids = (diagram: ClassDiagramAST) => diagram.classes.map((c) => c.id);
const relationship = (
	from: string,
	fromMarker: ClassMarker,
	line: ClassRelationship["line"],
	toMarker: ClassMarker,
	to: string,
	rest: Partial<ClassRelationship> = {},
): ClassRelationship => ({ from, to, fromMarker, toMarker, line, ...rest });

describe("header", () => {
	test("classDiagram and classDiagram-v2 are class diagrams", () => {
		for (const head of ["classDiagram", "classDiagram-v2"]) {
			const result = parse<ClassDiagramAST>(`${head}\n  class Foo`);
			expect(assertOk<ClassDiagramAST>(result).type).toBe("classDiagram");
			expect(ids(assertOk<ClassDiagramAST>(result))).toEqual(["Foo"]);
		}
	});

	test("the header is as Mermaid writes it: no short form, no other case", () => {
		const diagram = new ClassDiagram();
		expect(diagram.detect("classDiagram")).toBe(true);
		expect(diagram.detect("  classDiagram-v2  ")).toBe(true);
		expect(diagram.detect("class")).toBe(false);
		expect(diagram.detect("ClassDiagram")).toBe(false);
		expect(diagram.detect("classdiagram")).toBe(false);
	});

	test("a statement on the header line is an error", () => {
		const result = parse("classDiagram class A");
		expect(result.ok).toBe(false);
	});

	test("front matter gives the title, and its config is passed over", () => {
		const diagram = assertOk<ClassDiagramAST>(
			parse(
				"---\ntitle: Animal example\nconfig:\n  class:\n    hideEmptyMembersBox: true\n---\nclassDiagram\n  class Duck",
			),
		);
		expect(diagram.title).toBe("Animal example");
		expect(ids(diagram)).toEqual(["Duck"]);
		// Read directly, without the API stripping the block first.
		const direct = new ClassDiagram().parse(
			[],
			"---\ntitle: Direct\n---\nclassDiagram\nclass Duck",
		);
		expect(assertOk<ClassDiagramAST>(direct).title).toBe("Direct");
	});

	test("an empty diagram has every list, empty", () => {
		expect(ast("")).toEqual({
			type: "classDiagram",
			direction: "TB",
			classes: [],
			relationships: [],
			interfaces: [],
			notes: [],
			namespaces: [],
			classDefs: {},
		});
	});
});

describe("class statements", () => {
	test("a bare class", () => {
		expect(ast("class Animal").classes).toEqual([
			{
				id: "Animal",
				annotations: [],
				members: [],
				cssClasses: [],
				styles: [],
			},
		]);
	});

	test("a label is not part of the name", () => {
		const diagram = ast(
			'class Animal["Animal with a label"]\nclass Car["Car with *! symbols"]\nAnimal --> Car',
		);
		expect(ids(diagram)).toEqual(["Animal", "Car"]);
		expect(cls(diagram, "Animal").label).toBe("Animal with a label");
		expect(cls(diagram, "Car").label).toBe("Car with *! symbols");
	});

	test("backticks name a class anything", () => {
		const diagram = ast(
			"class `Animal Class!`\nclass `Car Class`\n`Animal Class!` --> `Car Class`\n`Car Class` : +int wheels",
		);
		expect(ids(diagram)).toEqual(["Animal Class!", "Car Class"]);
		expect(diagram.relationships[0]).toMatchObject({
			from: "Animal Class!",
			to: "Car Class",
		});
		expect(cls(diagram, "Car Class").members).toHaveLength(1);
	});

	test("names may hold dashes, dots, digits, underscores, and any letters", () => {
		const diagram = ast(
			'class Ca-r\nCa-r "1" --> "*" Wheel_1\nGröße : +int wert\nclass com.acme.User',
		);
		expect(ids(diagram)).toEqual(["Ca-r", "Wheel_1", "Größe", "com.acme.User"]);
		expect(diagram.relationships[0]).toEqual(
			relationship("Ca-r", "none", "solid", "arrow", "Wheel_1", {
				fromCardinality: "1",
				toCardinality: "*",
			}),
		);
	});

	test("a generic is the class's type parameter, and the id stays bare", () => {
		const diagram = ast(
			"class Square~Shape~{\n  int id\n}\nclass `Car`~T~\nClass1~T~ <|-- Class02\nSquare~Other~ --> Class02",
		);
		expect(cls(diagram, "Square").typeParam).toBe("Shape");
		expect(cls(diagram, "Car").typeParam).toBe("T");
		// A class first named in a relationship takes the generic it has there.
		expect(cls(diagram, "Class1").typeParam).toBe("T");
		expect(ids(diagram)).toEqual(["Square", "Car", "Class1", "Class02"]);
	});

	test(":::name gives a style class, with or without a body", () => {
		const diagram = ast(
			'class Animal:::someclass\nclass Plant:::green {\n  -grow()\n}\nclass C1["Class 1"]:::styleClass\nclass C2~T~:::styleClass',
		);
		expect(cls(diagram, "Animal").cssClasses).toEqual(["someclass"]);
		expect(cls(diagram, "Plant").cssClasses).toEqual(["green"]);
		expect(cls(diagram, "Plant").members).toHaveLength(1);
		expect(cls(diagram, "C1")).toMatchObject({
			label: "Class 1",
			cssClasses: ["styleClass"],
		});
		expect(cls(diagram, "C2")).toMatchObject({
			typeParam: "T",
			cssClasses: ["styleClass"],
		});
	});

	test("annotations: beside the name, on their own line, in the body, after a colon", () => {
		const diagram = ast(
			"class A <<interface>>\nclass B <<service>> {\n  run()\n}\nclass C\n<<enumeration>> C\nclass D {\n  +x\n  << aggregate root >>\n}\nE : <<abstract>>\nE : draw()",
		);
		expect(cls(diagram, "A").annotations).toEqual(["interface"]);
		expect(cls(diagram, "B").annotations).toEqual(["service"]);
		expect(cls(diagram, "B").members).toHaveLength(1);
		expect(cls(diagram, "C").annotations).toEqual(["enumeration"]);
		expect(cls(diagram, "D").annotations).toEqual(["aggregate root"]);
		expect(cls(diagram, "D").members).toHaveLength(1);
		expect(cls(diagram, "E").annotations).toEqual(["abstract"]);
		expect(cls(diagram, "E").members).toHaveLength(1);
	});

	test("every annotation is kept, in order", () => {
		const diagram = ast("class A <<interface>> {\n  <<service>>\n}");
		expect(cls(diagram, "A").annotations).toEqual(["interface", "service"]);
	});

	test("bodies: empty, on one line, and with a space before the brace", () => {
		const diagram = ast(
			"class Empty {}\nclass Open{\n}\nclass Foo { +int bar }\nclass Duck {\n  +swim()\n}",
		);
		expect(cls(diagram, "Empty").members).toEqual([]);
		expect(cls(diagram, "Open").members).toEqual([]);
		expect(cls(diagram, "Foo").members).toEqual([
			{ kind: "attribute", visibility: "public", text: "int bar" },
		]);
		expect(cls(diagram, "Duck").members).toHaveLength(1);
	});

	test("a word that starts a statement elsewhere is a class name here", () => {
		const diagram = ast(
			"Title <|-- Subtitle\ntitle : +String text\nClass --> Object\nDirection --> Compass\nNamespace --> Scope\nnote --> Pad\nstyle : +String css\nlink ..> click",
		);
		expect(ids(diagram)).toEqual([
			"Title",
			"Subtitle",
			"title",
			"Class",
			"Object",
			"Direction",
			"Compass",
			"Namespace",
			"Scope",
			"note",
			"Pad",
			"style",
			"link",
			"click",
		]);
		expect(diagram.title).toBeUndefined();
		expect(diagram.relationships).toHaveLength(6);
		expect(diagram.notes).toEqual([]);
	});
});

describe("members", () => {
	test("visibility markers", () => {
		const diagram = ast(
			"class A {\n  +pub\n  -priv\n  #prot\n  ~pkg\n  none\n  ~m()\n}",
		);
		expect(cls(diagram, "A").members.map((m) => m.visibility)).toEqual([
			"public",
			"private",
			"protected",
			"package",
			"none",
			"package",
		]);
	});

	test("an attribute keeps its text; a method is its name, parameters, and return type", () => {
		const diagram = ast(
			"class A {\n  +String owner\n  -idCard : IdCard\n  +deposit(amount) bool\n  +login(username: String, password: String)\n  getObjects() Object[]\n  +name() : String\n}",
		);
		expect(cls(diagram, "A").members).toEqual([
			{ kind: "attribute", visibility: "public", text: "String owner" },
			{ kind: "attribute", visibility: "private", text: "idCard : IdCard" },
			{
				kind: "method",
				visibility: "public",
				name: "deposit",
				parameters: "amount",
				returnType: "bool",
			},
			{
				kind: "method",
				visibility: "public",
				name: "login",
				parameters: "username: String, password: String",
			},
			{
				kind: "method",
				visibility: "none",
				name: "getObjects",
				parameters: "",
				returnType: "Object[]",
			},
			{
				kind: "method",
				visibility: "public",
				name: "name",
				parameters: "",
				returnType: "String",
			},
		]);
	});

	test("* is abstract and $ is static, and neither stays in the text", () => {
		const diagram = ast(
			"class A {\n  someAbstractMethod()*\n  other() int*\n  someStaticMethod()$\n  count() String$\n  early()$ int\n  String someField$\n}",
		);
		expect(cls(diagram, "A").members).toEqual([
			{
				kind: "method",
				visibility: "none",
				name: "someAbstractMethod",
				parameters: "",
				classifier: "abstract",
			},
			{
				kind: "method",
				visibility: "none",
				name: "other",
				parameters: "",
				returnType: "int",
				classifier: "abstract",
			},
			{
				kind: "method",
				visibility: "none",
				name: "someStaticMethod",
				parameters: "",
				classifier: "static",
			},
			{
				kind: "method",
				visibility: "none",
				name: "count",
				parameters: "",
				returnType: "String",
				classifier: "static",
			},
			{
				kind: "method",
				visibility: "none",
				name: "early",
				parameters: "",
				returnType: "int",
				classifier: "static",
			},
			{
				kind: "attribute",
				visibility: "none",
				text: "String someField",
				classifier: "static",
			},
		]);
	});

	test("Name : member adds to a class, creating it if need be", () => {
		const diagram = ast(
			"class BankAccount\nBankAccount : +String owner\nBankAccount: +deposit(amount)\nOther : +x;",
		);
		expect(cls(diagram, "BankAccount").members.map((m) => m.kind)).toEqual([
			"attribute",
			"method",
		]);
		expect(cls(diagram, "Other").members).toEqual([
			{ kind: "attribute", visibility: "public", text: "x" },
		]);
	});

	test("generics stay as written in the AST", () => {
		const diagram = ast(
			"Square : +getDistanceMatrix() List~List~int~~\nSquare : Map~string, List~int~~ lookup",
		);
		expect(cls(diagram, "Square").members).toEqual([
			{
				kind: "method",
				visibility: "public",
				name: "getDistanceMatrix",
				parameters: "",
				returnType: "List~List~int~~",
			},
			{
				kind: "attribute",
				visibility: "none",
				text: "Map~string, List~int~~ lookup",
			},
		]);
	});

	test("body lines Mermaid only reads past are plain members", () => {
		const diagram = ast(
			"class Foo1 {\n  You can use\n  ..\n  ==\n  __\n  --\n}",
		);
		expect(cls(diagram, "Foo1").members).toHaveLength(5);
	});
});

describe("relationships", () => {
	const FROM: Array<[string, ClassMarker]> = [
		["", "none"],
		["<|", "triangle"],
		["*", "diamond-filled"],
		["o", "diamond-hollow"],
		["<", "arrow"],
		["()", "lollipop"],
	];
	const TO: Array<[string, ClassMarker]> = [
		["", "none"],
		["|>", "triangle"],
		["*", "diamond-filled"],
		["o", "diamond-hollow"],
		[">", "arrow"],
		["()", "lollipop"],
	];

	test("every arrow: a marker or none on each end of a solid or dashed line", () => {
		for (const [lineText, line] of [
			["--", "solid"],
			["..", "dashed"],
		] as const) {
			for (const [fromText, fromMarker] of FROM) {
				for (const [toText, toMarker] of TO) {
					const arrow = `${fromText}${lineText}${toText}`;
					const diagram = ast(`A ${arrow} B`);
					expect(diagram.relationships, arrow).toHaveLength(1);
					expect(diagram.relationships[0], arrow).toMatchObject({
						fromMarker,
						toMarker,
						line,
					});
				}
			}
		}
	});

	test("from and to are the classes in the order written, whichever way the arrow points", () => {
		const diagram = ast("Animal <|-- Duck\nDuck --|> Animal\nStudent --o Bike");
		expect(diagram.relationships).toEqual([
			relationship("Animal", "triangle", "solid", "none", "Duck"),
			relationship("Duck", "none", "solid", "triangle", "Animal"),
			relationship("Student", "none", "solid", "diamond-hollow", "Bike"),
		]);
		expect(ids(diagram)).toEqual(["Animal", "Duck", "Student", "Bike"]);
	});

	test("cardinalities stay beside their class, and a label follows the colon", () => {
		const diagram = ast(
			'Customer "1" --> "*" Ticket\nGalaxy --> "many" Star : Contains\nSun "1" --> Planet\nA "0..1" -- "0..n" B: both',
		);
		expect(diagram.relationships).toEqual([
			relationship("Customer", "none", "solid", "arrow", "Ticket", {
				fromCardinality: "1",
				toCardinality: "*",
			}),
			relationship("Galaxy", "none", "solid", "arrow", "Star", {
				toCardinality: "many",
				label: "Contains",
			}),
			relationship("Sun", "none", "solid", "arrow", "Planet", {
				fromCardinality: "1",
			}),
			relationship("A", "none", "solid", "none", "B", {
				fromCardinality: "0..1",
				toCardinality: "0..n",
				label: "both",
			}),
		]);
	});

	test("arrow characters in a label are text", () => {
		const diagram = ast(
			"Driver -- Car : drives >\nCar -- Person : < owns\nA -- B : see x --> y",
		);
		expect(ids(diagram)).toEqual(["Driver", "Car", "Person", "A", "B"]);
		expect(diagram.relationships.map((r) => r.label)).toEqual([
			"drives >",
			"< owns",
			"see x --> y",
		]);
	});

	test("an arrow needs no spaces around it", () => {
		const diagram = ast("A<|--B\nC-->D : uses\nE..>F\nG *--o H");
		expect(diagram.relationships).toEqual([
			relationship("A", "triangle", "solid", "none", "B"),
			relationship("C", "none", "solid", "arrow", "D", { label: "uses" }),
			relationship("E", "none", "dashed", "arrow", "F"),
			relationship("G", "diamond-filled", "solid", "diamond-hollow", "H"),
		]);
	});

	test("o is a marker only beside a line, not the start of a name", () => {
		const diagram = ast("A --o B\nA -- order\nowner o-- B");
		expect(diagram.relationships).toEqual([
			relationship("A", "none", "solid", "diamond-hollow", "B"),
			relationship("A", "none", "solid", "none", "order"),
			relationship("owner", "diamond-hollow", "solid", "none", "B"),
		]);
	});

	test("a lollipop with nothing on its other end is an interface, not a class", () => {
		const diagram = ast("bar ()-- foo\nfoo --() bar\nClass02 ..() baz");
		expect(ids(diagram)).toEqual(["foo", "Class02"]);
		expect(diagram.interfaces).toEqual([
			{ id: "interface0", label: "bar", class: "foo" },
			{ id: "interface1", label: "bar", class: "foo" },
			{ id: "interface2", label: "baz", class: "Class02" },
		]);
		expect(diagram.relationships).toEqual([
			relationship("interface0", "lollipop", "solid", "none", "foo"),
			relationship("foo", "none", "solid", "lollipop", "interface1"),
			relationship("Class02", "none", "dashed", "lollipop", "interface2"),
		]);
	});

	test("a lollipop opposite another marker joins two classes", () => {
		const diagram = ast("A ()--> B");
		expect(ids(diagram)).toEqual(["A", "B"]);
		expect(diagram.interfaces).toEqual([]);
	});

	test("a class may relate to itself", () => {
		expect(ast("A --> A : next").relationships).toEqual([
			relationship("A", "none", "solid", "arrow", "A", { label: "next" }),
		]);
	});
});

describe("namespaces", () => {
	test("a namespace holds the classes declared in it", () => {
		const diagram = ast(
			"namespace BaseShapes {\n  class Triangle\n  class Rectangle {\n    double width\n  }\n}\nclass Outside",
		);
		expect(diagram.namespaces).toEqual([
			{
				id: "BaseShapes",
				label: "BaseShapes",
				classes: ["Triangle", "Rectangle"],
			},
		]);
		expect(ids(diagram)).toEqual(["Triangle", "Rectangle", "Outside"]);
	});

	test("a label is the text between its quotes", () => {
		const diagram = ast(
			'namespace Auth["Authentication Service"] {\n  class UserService\n}',
		);
		expect(diagram.namespaces[0]).toMatchObject({
			id: "Auth",
			label: "Authentication Service",
		});
	});

	test("a dotted name is a namespace inside namespaces", () => {
		const diagram = ast(
			"namespace Company.Engineering.Backend {\n  class Developer\n}\nnamespace Company.Engineering.Frontend {\n  class Designer\n}\nnamespace Company.Engineering {\n  class TechLead\n}",
		);
		expect(diagram.namespaces).toEqual([
			{ id: "Company", label: "Company", classes: [] },
			{
				id: "Company.Engineering",
				label: "Engineering",
				parent: "Company",
				classes: ["TechLead"],
			},
			{
				id: "Company.Engineering.Backend",
				label: "Backend",
				parent: "Company.Engineering",
				classes: ["Developer"],
			},
			{
				id: "Company.Engineering.Frontend",
				label: "Frontend",
				parent: "Company.Engineering",
				classes: ["Designer"],
			},
		]);
	});

	test("a namespace inside another's braces gets the qualified name", () => {
		const diagram = ast(
			"namespace Platform {\n  namespace Auth {\n    class UserService\n  }\n  namespace Data {\n    class Repository\n  }\n  class Gateway\n}\nGateway --> UserService : delegates",
		);
		expect(diagram.namespaces).toEqual([
			{ id: "Platform", label: "Platform", classes: ["Gateway"] },
			{
				id: "Platform.Auth",
				label: "Auth",
				parent: "Platform",
				classes: ["UserService"],
			},
			{
				id: "Platform.Data",
				label: "Data",
				parent: "Platform",
				classes: ["Repository"],
			},
		]);
	});

	test("a namespace on one line closes where its brace does", () => {
		const diagram = ast(
			"namespace Namespace1 { class Class1 }\nclass Outside\nnamespace A { namespace B { class C } }",
		);
		expect(diagram.namespaces.map((ns) => [ns.id, ns.classes])).toEqual([
			["Namespace1", ["Class1"]],
			["A", []],
			["A.B", ["C"]],
		]);
	});

	test("a backtick name, and a note written inside", () => {
		const diagram = ast(
			'namespace `A::B` {\n  class `IPC::Sender`\n  note for `IPC::Sender` "inside"\n  note "general"\n}',
		);
		expect(diagram.namespaces).toEqual([
			{ id: "A::B", label: "A::B", classes: ["IPC::Sender"] },
		]);
		expect(diagram.notes).toEqual([
			{ text: "inside", target: "IPC::Sender", namespace: "A::B" },
			{ text: "general", namespace: "A::B" },
		]);
	});

	test("a class named before its namespace, and one declared in two", () => {
		const diagram = ast(
			"A1 --> B1\nnamespace A {\n  class A1\n  class Shared\n}\nnamespace B {\n  class B1\n  class Shared\n}",
		);
		expect(diagram.namespaces.map((ns) => [ns.id, ns.classes])).toEqual([
			["A", ["A1"]],
			["B", ["B1", "Shared"]],
		]);
		expect(ids(diagram)).toEqual(["A1", "B1", "Shared"]);
	});
});

describe("notes", () => {
	test("a general note and a note for a class", () => {
		const diagram = ast(
			'note "This is a general note"\nnote for MyClass "This is a note for a class"\nclass MyClass{\n}\nnote for `My Class` "hello"',
		);
		expect(diagram.notes).toEqual([
			{ text: "This is a general note" },
			{ text: "This is a note for a class", target: "MyClass" },
			{ text: "hello", target: "My Class" },
		]);
	});

	test("<br>, \\n, and a line break in the source each break the line", () => {
		const diagram = ast(
			'note "line1\\nline2"\nnote for Duck "can fly<br>can swim<br/>can dive"\nnote "first\n    second"',
		);
		expect(diagram.notes.map((n) => n.text)).toEqual([
			"line1\nline2",
			"can fly\ncan swim\ncan dive",
			"first\nsecond",
		]);
	});

	test("syntax inside a note's text is text", () => {
		const diagram = ast(
			'note "This is a keyword: -->. It truly is {} class <|-- x"\nclass A',
		);
		expect(diagram.notes[0]?.text).toBe(
			"This is a keyword: -->. It truly is {} class <|-- x",
		);
		expect(ids(diagram)).toEqual(["A"]);
		expect(diagram.relationships).toEqual([]);
	});
});

describe("styling", () => {
	test("style gives a class its own declarations", () => {
		const diagram = ast(
			"class Animal\nstyle Animal fill:#f9f,stroke:#333,stroke-width:4px\nstyle Animal stroke-dasharray: 5 5",
		);
		expect(cls(diagram, "Animal").styles).toEqual([
			"fill:#f9f",
			"stroke:#333",
			"stroke-width:4px",
			"stroke-dasharray: 5 5",
		]);
	});

	test("classDef: several names, a closing semicolon, default, and more for a name", () => {
		const diagram = ast(
			"class Animal\nclassDef first,second font-size:12pt;\nclassDef default fill:#f96,color:red\nclassDef first fill:#fff",
		);
		expect(diagram.classDefs).toEqual({
			first: ["font-size:12pt", "fill:#fff"],
			second: ["font-size:12pt"],
			default: ["fill:#f96", "color:red"],
		});
	});

	test("cssClass adds a style class to each class it names, declared or not yet", () => {
		const diagram = ast(
			'cssClass "Animal" late\nclass Animal:::early\nclass Mineral\ncssClass "Animal,Mineral" both;',
		);
		expect(cls(diagram, "Animal").cssClasses).toEqual([
			"early",
			"late",
			"both",
		]);
		expect(cls(diagram, "Mineral").cssClasses).toEqual(["both"]);
	});
});

describe("interaction", () => {
	test("link and click href: a link, a tooltip, a target", () => {
		const diagram = ast(
			'class A\nclass B\nclass C\nlink A "https://www.github.com" "This is a tooltip for a link"\nclick B href "https://example.com" "tip" _blank\nlink C "https://example.org" _self',
		);
		expect(cls(diagram, "A")).toMatchObject({
			link: { href: "https://www.github.com" },
			tooltip: "This is a tooltip for a link",
		});
		expect(cls(diagram, "B")).toMatchObject({
			link: { href: "https://example.com", target: "_blank" },
			tooltip: "tip",
		});
		expect(cls(diagram, "C").link).toEqual({
			href: "https://example.org",
			target: "_self",
		});
		expect(cls(diagram, "C").tooltip).toBeUndefined();
	});

	test("callback and click call: a function, its arguments, a tooltip", () => {
		const diagram = ast(
			'class A\nclass B\nclass C\ncallback A "callbackFunction" "This is a tooltip for a callback"\nclick B call callbackFunction() "tip"\nclick C call functionCall(test, test1, test2)',
		);
		expect(cls(diagram, "A")).toMatchObject({
			callback: { name: "callbackFunction" },
			tooltip: "This is a tooltip for a callback",
		});
		expect(cls(diagram, "B")).toMatchObject({
			callback: { name: "callbackFunction" },
			tooltip: "tip",
		});
		expect(cls(diagram, "C").callback).toEqual({
			name: "functionCall",
			args: "test, test1, test2",
		});
	});
});

describe("direction, accessibility, comments", () => {
	test("direction is stored; TD is TB", () => {
		expect(ast("class A").direction).toBe("TB");
		for (const [word, direction] of [
			["TB", "TB"],
			["TD", "TB"],
			["BT", "BT"],
			["LR", "LR"],
			["RL", "RL"],
		]) {
			expect(ast(`direction ${word}\nA --> B`).direction).toBe(direction);
		}
	});

	test("accTitle and accDescr, on a line or in a block", () => {
		const diagram = ast(
			"accTitle: My Title\naccDescr {\n  This is my multi\n  line description\n  Note: with a colon\n}\nclass A",
		);
		expect(diagram.accTitle).toBe("My Title");
		expect(diagram.accDescr).toBe(
			"This is my multi\nline description\nNote: with a colon",
		);
		expect(ids(diagram)).toEqual(["A"]);
		expect(ast("accDescr: One line\nclass A").accDescr).toBe("One line");
	});

	test("%% comments: whole lines anywhere, and after a statement", () => {
		const diagram = assertOk<ClassDiagramAST>(
			parse(
				"%% before\nclassDiagram\n%% a comment classDiagram class Shape <<interface>>\nclass Shape{\n%% Class1 <|-- Class02\n  draw()\n}\nA --> B %% after\n%%{init: {}}%%\n%% end",
			),
		);
		expect(ids(diagram)).toEqual(["Shape", "A", "B"]);
		expect(cls(diagram, "Shape").members).toHaveLength(1);
		expect(diagram.relationships).toHaveLength(1);
	});
});

describe("what is not class diagram syntax is an error", () => {
	const cases: Array<[string, string, string]> = [
		["a second word", "Foo Bar --> Baz", '2:5 Unexpected "Bar" after Foo.'],
		[
			"text after a class",
			"class Foo Bar",
			'2:11 Unexpected "Bar" after class Foo.',
		],
		[
			"an arrow to nothing",
			"A -->",
			"2:6 A relationship needs a class after -->.",
		],
		["a flowchart arrow", "A -> B", '2:3 Unexpected "->" after A.'],
		[
			"text after a relationship",
			"A --> B extra",
			'2:9 Unexpected "extra" after B.',
		],
		[
			"another diagram's statement",
			"subgraph X",
			'2:10 Unexpected "X" after subgraph.',
		],
		["a keyword with nothing after it", "class", "2:1 class needs a name."],
		[
			"a namespace with no brace",
			"namespace N\n  class A",
			"2:12 namespace N needs a { on the same line.",
		],
		[
			"a relationship inside a namespace",
			"namespace N {\n  A --> B\n}",
			"3:3 Only class, note and namespace statements can go inside a namespace.",
		],
		[
			"an empty namespace",
			"namespace N {\n}",
			"2:1 namespace N is empty: it needs a class, a note, or a namespace inside it.",
		],
		[
			"an unclosed namespace",
			"namespace N {\n  class A",
			"3:10 namespace N has no closing }.",
		],
		[
			"an unclosed class body",
			"class A {\n  +x",
			"2:9 class A { has no closing }.",
		],
		[
			"a brace in a class body",
			"class A { +a { b } }",
			"2:14 { cannot be used inside a class body.",
		],
		["a stray brace", "A --> B\n}", "3:1 } with nothing to close."],
		[
			"an unknown direction",
			"direction XY",
			'2:11 Unknown direction "XY": use TB, BT, LR or RL.',
		],
		[
			"a style with no properties",
			"style A",
			"2:1 style needs a class and at least one property:value.",
		],
		[
			"a style that is not one",
			"style A red",
			'2:9 "red" is not a property:value.',
		],
		[
			"a classDef with no properties",
			"classDef x",
			"2:1 classDef needs a name and at least one property:value.",
		],
		[
			"cssClass without quotes",
			"cssClass A hot",
			'2:1 cssClass needs class names in "quotes" and a style class.',
		],
		[
			"a click with neither form",
			"click A foo",
			'2:9 click A needs href "url" or call function().',
		],
		["a link with no address", "link A", '2:7 A link is written "in quotes".'],
		[
			"a note with no quotes",
			"note Some text",
			'2:6 A note\'s text goes in "quotes".',
		],
		["an unclosed string", 'A "1 --> B', '2:3 " has no closing ".'],
		["an unclosed label", 'class A["label', '2:9 " has no closing ".'],
		[
			"an unclosed annotation",
			"<<interface",
			"2:12 An annotation on its own line is one word, then the class: <<interface>> Shape.",
		],
		[
			"two words in an annotation beside a name",
			"class A <<aggregate root>>",
			"2:21 An annotation beside a class name is one word: <<interface>>.",
		],
		[
			"a style class and an annotation together",
			"class A:::x <<y>>",
			'2:13 Unexpected "<<y>>" after class A.',
		],
		[
			"a missing style class",
			"class A:::",
			"2:11 ::: needs a style class name.",
		],
		["half a generic", "class A~T", '2:8 Unexpected "~T" after class A.'],
		[
			"a colon in a label",
			"A --> B : one: two",
			'2:14 A relationship\'s label cannot have a ":" in it.',
		],
		[
			"a colon in a colon member",
			"A : +login(name: String)",
			'2:16 A member written after a colon cannot have a ":" in it.',
		],
		[
			"a semicolon mid-statement",
			"A --> B : one; two",
			'2:14 A relationship\'s label cannot have a ";" in it.',
		],
		[
			"the old title statement",
			"title My diagram",
			'2:7 Unexpected "My" after title.',
		],
		["a name with a dollar sign", "class $Foo", "2:7 class needs a name."],
	];
	for (const [name, source, message] of cases) {
		test(name, () => {
			const result = parse(`classDiagram\n${source}`);
			expect(result.ok).toBe(false);
			expect(diagnostics(source)).toContain(`error ${message}`);
		});
	}

	test("an error leaves the statements around it in the partial AST", () => {
		const result = parse<ClassDiagramAST>(
			"classDiagram\nclass A\nA -> B\nclass C",
		);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.map((e) => e.line)).toEqual([3]);
		expect(result.partialAst?.classes.map((c) => c.id)).toEqual(["A", "C"]);
	});
});

describe("what Mermaid reads and ignores is a warning", () => {
	test("a name on its own", () => {
		expect(diagnostics("Foo")).toEqual([
			"warning 2:1 Foo on its own does nothing: write class Foo.",
		]);
	});

	test("a style, style class, or link for a class that is never declared", () => {
		expect(
			diagnostics(
				'class A\nstyle Missing fill:red\ncssClass "Nope" hot\nlink Gone "https://example.org"',
			),
		).toEqual([
			"warning 3:1 style names Missing, which is not a class.",
			"warning 4:1 cssClass names Nope, which is not a class.",
			"warning 5:1 The link names Gone, which is not a class.",
		]);
	});
});

describe("toPlaintext writes source that reads back the same", () => {
	const again = (diagram: ClassDiagramAST) =>
		assertOk<ClassDiagramAST>(parse(toPlaintext(diagram)));
	const sources: Record<string, string> = {
		"labels, backticks, generics, style classes, annotations": `class Animal["Animal with a label"]:::warm {
  <<abstract>>
  +int age
  +eat()*
  +count() int$
  String name$
}
class \`Car Class\`~T~
class Shape <<interface>>
class Both:::cool {
  <<service>>
}
class \`o\`
\`o\` -- \`class\``,
		"every kind of arrow": `Animal <|--|> Zebra : both
Animal "1" *..o "2" Parts
A<|--B
C ..> D : uses
E --o F
bar ()-- foo
foo --() baz~T~
G ()--() H
A -- B : see x --> y`,
		"namespaces nested, dotted, labelled, and with notes": `namespace Company.Engineering.Backend {
  class Developer
}
namespace Company.Engineering {
  class TechLead
}
namespace Platform["Platform services"] {
  namespace Auth["Sign in"] {
    class UserService
    note for UserService "inside<br>two lines"
  }
  class Gateway
}
namespace \`A::B\` { class \`IPC::Sender\` }
class Outside
note "outside"`,
		"classes first named out of order": `Late --> Early
namespace N {
  class Early
}
class Root
namespace M {
  class Late
}`,
		"namespaces opened out of nesting order": `namespace A.B {
  class X
}
namespace C {
  class Y
}
namespace A.D["Dee"] {
  class Z
  note "in D"
}
note for X "root"`,
		"styles, links, callbacks": `class A
class B
class C
class D
style A fill:#f9f,stroke:#333,stroke-width:4px
classDef hot,cold fill:#f96
classDef default stroke:#555
cssClass "A,B" hot
cssClass "A" cold
link A "https://example.org" "tip" _blank
callback A "both"
click B href "https://example.org/b"
callback C "fn" "tip c"
click D call run(1, 2) "tip d"`,
		"a member a body cannot hold, notes with quotes and breaks": `class A {
  +first
}
A : +weird{}
A : +last()
note "say #quot;hi#quot;<br>twice"`,
		"direction and accessibility": `direction RL
accTitle: The title
accDescr {
  Line one
  Line two
}
class A`,
	};
	for (const [name, source] of Object.entries(sources)) {
		test(name, () => {
			const diagram = ast(source);
			expect(again(diagram)).toEqual(diagram);
		});
	}

	test("a title goes back into front matter", () => {
		const diagram = assertOk<ClassDiagramAST>(
			parse("---\ntitle: Animal example\n---\nclassDiagram\nclass Duck"),
		);
		expect(toPlaintext(diagram)).toBe(
			"---\ntitle: Animal example\n---\nclassDiagram\n  class Duck",
		);
		expect(again(diagram)).toEqual(diagram);
	});

	test("namespaces are written nested, with their classes inside", () => {
		const diagram = ast(
			"namespace Platform.Auth {\n  class UserService {\n    +login()\n  }\n}\nnamespace Platform {\n  class Gateway\n}\nGateway --> UserService",
		);
		expect(toPlaintext(diagram)).toBe(
			[
				"classDiagram",
				"  namespace Platform {",
				"    namespace Auth {",
				"      class UserService {",
				"        +login()",
				"      }",
				"    }",
				"    class Gateway",
				"  }",
				"  Gateway --> UserService",
			].join("\n"),
		);
	});

	test("an arrow is written the way round it was", () => {
		const diagram = ast('Animal "1" <|-- "*" Duck : is a\nbar ()-- foo');
		expect(toPlaintext(diagram)).toBe(
			[
				"classDiagram",
				"  class Animal",
				"  class Duck",
				"  class foo",
				'  Animal "1" <|-- "*" Duck : is a',
				"  bar ()-- foo",
			].join("\n"),
		);
	});
});
