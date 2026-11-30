import type { DiagramAST, ParseResult } from "./types.ts";

/**
 * Asserts that an API-level ParseResult is ok, throwing a formatted error if not,
 * and narrows/returns the parsed AST diagram.
 */
export function assertOk<T extends DiagramAST>(
	result: ParseResult<T> | ParseResult<DiagramAST>,
): T {
	if (!result.ok) {
		throw new Error(
			`Parse failed: ${result.errors.map((e) => e.message).join("; ")}`,
		);
	}
	// Also assert through expect when a test runner provides it, so the check counts as an assertion
	if (typeof expect !== "undefined") {
		expect(result.ok).toBe(true);
	}
	return result.ast as T;
}
