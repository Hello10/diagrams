import { ROOT_SCOPE } from "../../scope.ts";
import type { StateDiagramAST, StateNode, Transition } from "./stateTypes.ts";

/**
 * Where things live in a state diagram: each state in the top level, a
 * composite, or one region of a composite that has several; and each `[*]`
 * in the scope its transition was written in.
 */

export const STAR = "[*]";

/** A place: the top level when `composite` is unset. */
export type Home = { composite?: string; region?: number };

export interface StateIndex {
	byId: Map<string, StateNode>;
	home: Map<string, Home>;
}

export function indexStates(ast: StateDiagramAST): StateIndex {
	const index: StateIndex = { byId: new Map(), home: new Map() };
	const walk = (states: StateNode[], parent: StateNode | undefined): void => {
		for (const s of states) {
			if (index.byId.has(s.id)) continue;
			index.byId.set(s.id, s);
			index.home.set(
				s.id,
				parent
					? {
							composite: parent.id,
							region: parent.regions ? (s.region ?? 0) : undefined,
						}
					: {},
			);
			if (s.children) walk(s.children, s);
		}
	};
	walk(ast.states, undefined);
	return index;
}

/** True for a state drawn as a frame around others. */
export function isComposite(state: StateNode | undefined): boolean {
	return state?.children !== undefined;
}

/** The scope whose start or end marker a transition's `[*]` is. */
export function starHome(t: Transition, index: StateIndex): Home {
	const scope = t.scope === undefined ? undefined : index.byId.get(t.scope);
	if (!scope || !isComposite(scope)) return {};
	return {
		composite: scope.id,
		region: scope.regions ? (t.region ?? 0) : undefined,
	};
}

export function sameHome(a: Home, b: Home): boolean {
	return a.composite === b.composite && a.region === b.region;
}

/** The key of one region of a composite, as a scope. No id can hold the
 * separator: it is whitespace. */
export function regionKey(composite: string, region: number): string {
	return `${composite}\n${region}`;
}

export function isRegionKey(key: string): boolean {
	return key.includes("\n");
}

export function scopeKey(home: Home): string {
	if (home.composite === undefined) return ROOT_SCOPE;
	return home.region === undefined
		? home.composite
		: regionKey(home.composite, home.region);
}
