/** The value scale of an XY chart: round ticks, and how they are written. */

/** The round step (1, 2, or 5 times a power of ten) nearest to `rough`. */
function niceStep(rough: number): number {
	const power = 10 ** Math.floor(Math.log10(rough));
	const fraction = rough / power;
	const round =
		fraction < 1.5 ? 1 : fraction < 3.5 ? 2 : fraction < 7.5 ? 5 : 10;
	return round * power;
}

/** The multiples of a round step from `low` to `high`, about `count` steps
 * apart and no closer than `minStep`. With `cover`, the first is at or
 * below `low` and the last at or above `high`; without, all lie between. */
export function roundTicks(
	low: number,
	high: number,
	count: number,
	{ cover = false, minStep = 0 } = {},
): number[] {
	if (high <= low) return [low];
	const step = Math.max(niceStep((high - low) / Math.max(1, count)), minStep);
	// A hair of slack, so 0.3 / 0.1 counts as 3.
	const slack = 1e-9;
	const first = cover
		? Math.floor(low / step + slack)
		: Math.ceil(low / step - slack);
	const last = cover
		? Math.ceil(high / step - slack)
		: Math.floor(high / step + slack);
	const decimals = Math.max(0, -Math.floor(Math.log10(step)));
	const ticks: number[] = [];
	for (let i = first; i <= last; i++) {
		ticks.push(Number((i * step).toFixed(decimals)));
	}
	return ticks;
}

const UNITS: Array<[size: number, suffix: string]> = [
	[1e12, "T"],
	[1e9, "B"],
	[1e6, "M"],
	[1e3, "K"],
];

/** Evenly spaced ticks as text, all in one style: in full with thousands
 * separators on an axis that stays under 10,000, and in thousands,
 * millions, or more (`10K`, `1.5M`) on one that reaches it. A negative
 * value has a minus sign, not a hyphen. */
export function tickLabels(ticks: number[]): string[] {
	const reach = Math.max(0, ...ticks.map(Math.abs));
	const [size, suffix] = (reach >= 10_000 &&
		UNITS.find(([unit]) => reach >= unit)) || [1, ""];
	const step = Math.abs((ticks[1] ?? 0) - (ticks[0] ?? 0)) || 1;
	const decimals = Math.min(
		20,
		Math.max(0, Math.ceil(-Math.log10(step / size) - 1e-9)),
	);
	return ticks.map((tick) => {
		if (tick === 0) return "0";
		const [whole = "", fraction] = (tick / size).toFixed(decimals).split(".");
		const grouped = whole
			.replace(/\B(?=(\d{3})+$)/g, ",")
			.replace("-", "\u2212");
		return `${grouped}${fraction ? `.${fraction}` : ""}${suffix}`;
	});
}
