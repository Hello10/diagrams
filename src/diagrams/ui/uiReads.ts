import type {
	UiAction,
	UiArgs,
	UiAST,
	UiComponent,
	UiContent,
	UiData,
	UiHandler,
	UiHandleRef,
	UiNode,
	UiOverride,
	UiValue,
} from "./uiTypes.ts";

/**
 * Which of a component's parameters its body reads into. `{item.name}`
 * reads into `item`: whoever uses the component must give `item` something
 * that has a `name`, which data has and text, a number, or a Name does not.
 * `{item}` and `$pick(item)` use the parameter whole and take any value.
 *
 * A parameter passed whole to another component is read into when that
 * component reads into what it is passed as: with `Inner(x=item)`, where
 * `Inner` reads `x.name`, the outer component reads `item.name`.
 */

/** A parameter → a path the body reads into it, as the component would
 * write it: `item` → `["item", "name"]`. */
export type UiReads = Map<string, string[]>;

/** The document a module string names, as seen from `from`. */
export type UiDocumentOf = (module: string, from: UiAST) => UiAST | undefined;

/** Can a path be read into the value: is it data, or what is read of an
 * instance? */
export function canBeReadInto(value: UiValue): value is UiData | UiHandleRef {
	return value.kind === "data" || value.kind === "handle";
}

/** The component an instance node uses, and the document it is declared
 * in. Undefined for an element, and for a component of a document out of
 * reach. */
export function componentUsed(
	node: UiNode,
	doc: UiAST,
	documentOf: UiDocumentOf,
): { component: UiComponent; doc: UiAST } | undefined {
	if (node.kind !== "instance") return undefined;
	// A document that has not been checked has no refs; its own
	// declarations still resolve by name.
	const ref = node.ref ?? { kind: "component", name: node.name ?? "" };
	if (ref.kind !== "component") return undefined;
	const home = ref.module === undefined ? doc : documentOf(ref.module, doc);
	const component = home?.components[ref.name];
	return component && home ? { component, doc: home } : undefined;
}

/** The parameters `component` reads into, each with one path that does. */
export function readsInto(
	component: UiComponent,
	doc: UiAST,
	documentOf: UiDocumentOf,
	open: Set<UiComponent> = new Set(),
): UiReads {
	const reads: UiReads = new Map();
	// A component met again inside itself adds nothing it has not said.
	if (open.has(component)) return reads;
	open.add(component);
	const params = new Set(component.params);
	const note = (param: string, path: string[]) => {
		if (params.has(param) && !reads.has(param)) reads.set(param, path);
	};
	for (const data of dataIn(component)) {
		const [head = "", ...rest] = data.path;
		if (rest.length > 0) note(head, data.path);
	}
	for (const node of instancesIn(component)) {
		const used = componentUsed(node, doc, documentOf);
		if (!used) continue;
		const inner = readsInto(used.component, used.doc, documentOf, open);
		for (const [name, value] of Object.entries(node.args)) {
			const path = inner.get(name);
			// Passed whole, `Inner(x=item)`: what is read of `x` is read of `item`.
			if (!path || value.kind !== "data" || value.path.length !== 1) continue;
			const [param = ""] = value.path;
			note(param, [param, ...path.slice(1)]);
		}
	}
	open.delete(component);
	return reads;
}

/** Every tree line of a component that is an instance, wherever it sits. */
export function instancesIn(component: UiComponent): UiNode[] {
	const out: UiNode[] = [];
	const visit = (node: UiNode) => {
		if (node.kind === "instance") out.push(node);
		for (const kase of node.cases ?? []) kase.nodes.forEach(visit);
		node.children.forEach(visit);
	};
	component.tree.forEach(visit);
	return out;
}

/** Every data path a component's body holds: in its io, its tree, and its
 * component-level `when` blocks. */
function dataIn(component: UiComponent): UiData[] {
	const out: UiData[] = [];
	const value = (v: UiValue | undefined) => {
		if (v?.kind === "data") out.push(v);
		if (v?.kind === "call") args(v.args);
	};
	const args = (a: UiArgs) => {
		for (const v of Object.values(a)) value(v);
	};
	const content = (c: UiContent | undefined) => {
		for (const part of c ?? []) if (part.kind === "data") out.push(part);
	};
	const action = (a: UiAction) => {
		if (a.kind === "go") args(a.args);
		else if (a.kind !== "io") value(a.value);
	};
	const handlers = (hs: UiHandler[]) => {
		for (const h of hs) action(h.action);
	};
	const override = (o: UiOverride) => {
		content(o.content);
		args(o.attributes);
		value(o.mode?.value);
		handlers(o.handlers);
	};
	const node = (n: UiNode) => {
		content(n.content);
		// Before its name resolves a line's pairs are not yet attributes.
		args(n.pairs);
		args(n.attributes);
		args(n.args);
		value(n.data);
		value(n.subject);
		handlers(n.handlers);
		for (const kase of n.cases ?? []) {
			value(kase.condition.kind === "data" ? kase.condition : undefined);
			kase.nodes.forEach(node);
			kase.overrides.forEach(override);
		}
		n.children.forEach(node);
	};
	for (const io of component.io) {
		args(io.args);
		for (const outcome of io.outcomes) action(outcome.action);
	}
	component.tree.forEach(node);
	component.whens.forEach(node);
	return out;
}
