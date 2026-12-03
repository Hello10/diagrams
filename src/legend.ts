/** Laying out a legend: the part every legend shares, whatever it draws
 * beside each name. */

/** `entries` in rows no wider than `width`, with `gap` between neighbours.
 * An entry wider than `width` gets a row of its own. */
export function legendRows<Entry extends { width: number }>(
	entries: Entry[],
	width: number,
	gap: number,
): Entry[][] {
	const rows: Entry[][] = [];
	for (const entry of entries) {
		const row = rows.at(-1);
		if (row && legendRowWidth(row, gap) + gap + entry.width <= width) {
			row.push(entry);
		} else {
			rows.push([entry]);
		}
	}
	return rows;
}

/** How wide a row is: its entries and the gaps between them. */
export function legendRowWidth(row: { width: number }[], gap: number): number {
	return (
		row.reduce((sum, entry) => sum + entry.width, 0) + (row.length - 1) * gap
	);
}
