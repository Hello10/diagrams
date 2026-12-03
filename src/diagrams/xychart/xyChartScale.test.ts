import { roundTicks, tickLabels } from "./xyChartScale.ts";

describe("roundTicks", () => {
	test("covering ticks start at or below the low end and end at or above the high", () => {
		expect(roundTicks(0, 11000, 5, { cover: true })).toEqual([
			0, 2000, 4000, 6000, 8000, 10000, 12000,
		]);
		expect(roundTicks(0, 198.2, 5, { cover: true })).toEqual([
			0, 50, 100, 150, 200,
		]);
		expect(roundTicks(-15.25, 12.5, 5, { cover: true })).toEqual([
			-20, -15, -10, -5, 0, 5, 10, 15,
		]);
	});

	test("steps under one have no float noise", () => {
		expect(roundTicks(-0.34, 2.4, 5, { cover: true })).toEqual([
			-0.5, 0, 0.5, 1, 1.5, 2, 2.5,
		]);
		expect(roundTicks(0.1, 0.3, 2, { cover: true })).toEqual([0.1, 0.2, 0.3]);
	});

	test("without cover, every tick lies inside the range", () => {
		expect(roundTicks(1, 12, 12)).toEqual([
			1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
		]);
		expect(roundTicks(3, 47, 5)).toEqual([10, 20, 30, 40]);
	});

	test("minStep keeps the ticks of a count whole", () => {
		expect(roundTicks(1, 3, 10, { minStep: 1 })).toEqual([1, 2, 3]);
		expect(roundTicks(1, 3, 10)).toEqual([
			1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4, 2.6, 2.8, 3,
		]);
	});

	test("a range of no length has one tick", () => {
		expect(roundTicks(1, 1, 5)).toEqual([1]);
	});
});

describe("tickLabels", () => {
	test("in full, with thousands separators, on an axis under 10,000", () => {
		expect(tickLabels([0, 2000, 4000, 8000])).toEqual([
			"0",
			"2,000",
			"4,000",
			"8,000",
		]);
	});

	test("in thousands or millions on an axis that reaches 10,000", () => {
		expect(tickLabels([0, 5000, 10000, 15000])).toEqual([
			"0",
			"5K",
			"10K",
			"15K",
		]);
		expect(tickLabels([1_200_000, 1_400_000, 1_600_000])).toEqual([
			"1.2M",
			"1.4M",
			"1.6M",
		]);
	});

	test("every tick has the decimals the step needs", () => {
		expect(tickLabels([0, 0.5, 1, 1.5])).toEqual(["0", "0.5", "1.0", "1.5"]);
	});

	test("a negative value has a minus sign", () => {
		expect(tickLabels([-10, -5, 0, 5])).toEqual(["−10", "−5", "0", "5"]);
	});
});
