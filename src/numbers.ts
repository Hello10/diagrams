/** Number helpers shared by the layout, the router and the renderers. */

/** `value`, kept between `low` and `high`. */
export function clamp(value: number, low: number, high: number): number {
	return Math.max(low, Math.min(high, value));
}

/** A coordinate as path data writes it: one decimal, no float noise. */
export function tenths(value: number): string {
	return String(Math.round(value * 10) / 10);
}
