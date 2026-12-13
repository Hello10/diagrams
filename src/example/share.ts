/** A diagram's source as the fragment of a playground address, and back:
 * how an example in the docs opens in the playground. */

/** Where the playground is. */
export const PLAYGROUND = "https://diagrams.hello10.com/playground";

const KEY = "source=";

export function sourceHash(source: string): string {
	return `#${KEY}${encodeURIComponent(source)}`;
}

export function sourceFromHash(hash: string): string | undefined {
	if (!hash.startsWith(`#${KEY}`)) return undefined;
	try {
		return decodeURIComponent(hash.slice(KEY.length + 1));
	} catch {
		return undefined;
	}
}
