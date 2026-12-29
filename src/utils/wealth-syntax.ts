/**
 * Lonelog 1.7.0 Resource Tracking wealth tag helpers.
 *
 * Canonical form is `[Wealth:Owner|Currency N]`; legacy ownerless forms such
 * as `[Wealth:Gold 45]` are read under an empty owner key and never emitted.
 */

import { parseTagForReading, TagOperation } from "./tag-syntax";

export interface WealthTagReading {
	owner: string;
	operations: TagOperation[];
}

export interface ParsedWealthDocument {
	wealth: Map<string, string>;
	wealthByOwner: Map<string, Map<string, string>>;
}

function looksLikeCurrencySegment(value: string): boolean {
	const trimmed = value.trim();
	return /^(.+?)\s*[+-]\d+(?:\.\d+)?[A-Za-z]*$/.test(trimmed)
		|| /^(.+?)\s+-?\d+(?:\.\d+)?[A-Za-z]*$/.test(trimmed)
		|| /[>→]/.test(trimmed);
}

export function parseWealthTag(rawTag: string): WealthTagReading | null {
	const match = /^\[(#?)Wealth:([\s\S]*)\]$/.exec(rawTag.trim());
	if (!match || match[1] === "#") return null;

	const payload = match[2] ?? "";
	if (!payload.trim()) return null;

	const firstPipe = payload.indexOf("|");
	const firstSegment = (firstPipe === -1 ? payload : payload.slice(0, firstPipe)).trim();
	const hasOwner = firstPipe !== -1 && !looksLikeCurrencySegment(firstSegment);

	if (hasOwner) {
		try {
			const expression = parseTagForReading(rawTag);
			if (expression.type.toLowerCase() !== "wealth" || expression.reference) return null;
			return { owner: expression.name, operations: expression.operations };
		} catch {
			return null;
		}
	}

	try {
		const synthetic = parseTagForReading(`[Wealth:Legacy|${payload}]`);
		if (synthetic.reference) return null;
		return { owner: "", operations: synthetic.operations };
	} catch {
		return null;
	}
}

export function parseWealthTags(content: string): ParsedWealthDocument {
	const wealthRegex = /\[#?Wealth:[^\]]+\]/g;
	const wealth = new Map<string, string>();
	const wealthByOwner = new Map<string, Map<string, string>>();

	let match;
	while ((match = wealthRegex.exec(content)) !== null) {
		const rawTag = match[0];
		if (!rawTag || rawTag.startsWith("[#")) continue;

		const reading = parseWealthTag(rawTag);
		if (!reading) continue;

		let currencies = wealthByOwner.get(reading.owner);
		if (!currencies) {
			currencies = new Map<string, string>();
			wealthByOwner.set(reading.owner, currencies);
		}

		const touched = applyWealthOperations(currencies, reading.operations);
		for (const currency of touched) {
			const value = currencies.get(currency);
			if (value !== undefined) wealth.set(currency, value);
		}
	}

	return { wealth, wealthByOwner };
}

function applyWealthOperations(
	currencies: Map<string, string>,
	operations: TagOperation[]
): string[] {
	const touched = new Set<string>();

	for (const operation of operations) {
		if (operation.kind === "number-set") {
			const currency = operation.name.trim();
			if (!currency) continue;
			currencies.set(currency, String(operation.value));
			touched.add(currency);
			continue;
		}

		if (operation.kind === "number-adjust") {
			const currency = operation.name.trim();
			if (!currency) continue;
			const current = currencies.get(currency) ?? "0";
			const delta = `${operation.delta >= 0 ? "+" : ""}${operation.delta}`;
			currencies.set(currency, addSignedDecimalStrings(current, delta) ?? delta);
			touched.add(currency);
			continue;
		}

		if (operation.kind === "replace") {
			const fromMatch = /^(.+?)\s+(-?\d+(?:\.\d+)?)([A-Za-z]*)$/.exec(operation.from.trim());
			if (!fromMatch?.[1]) continue;
			const toMatch = /^(?:.*\s+)?(-?\d+(?:\.\d+)?)([A-Za-z]*)$/.exec(operation.to.trim());
			if (!toMatch?.[1]) continue;
			const currency = fromMatch[1].trim();
			const unit = toMatch[2] || fromMatch[3] || "";
			currencies.set(currency, `${toMatch[1]}${unit}`);
			touched.add(currency);
			continue;
		}

		if (operation.kind === "add") {
			const raw = operation.value.trim();
			if (!raw) continue;

			const signedDelta = /^(.+?)\s*([+-])(\d+(?:\.\d+)?)([A-Za-z]*)$/.exec(raw);
			if (signedDelta?.[1] && signedDelta[2] && signedDelta[3]) {
				const currency = signedDelta[1].trim();
				const delta = `${signedDelta[2]}${signedDelta[3]}`;
				const deltaUnit = signedDelta[4] || "";
				const current = currencies.get(currency) ?? "0";
				const currentMatch = /^([+-]?\d+(?:\.\d+)?)([A-Za-z]*)$/.exec(current.trim());
				const baseNumber = currentMatch?.[1] ?? current;
				const baseUnit = currentMatch?.[2] ?? "";
				const sum = addSignedDecimalStrings(baseNumber, delta);
				const unit = deltaUnit || baseUnit;
				currencies.set(currency, sum !== null ? `${sum}${unit}` : `${delta}${unit}`);
				touched.add(currency);
				continue;
			}

			const absolute = /^(.+?)\s+(-?\d+(?:\.\d+)?)([A-Za-z]*)$/.exec(raw);
			if (absolute?.[1] && absolute[2] !== undefined) {
				const currency = absolute[1].trim();
				currencies.set(currency, `${absolute[2]}${absolute[3] || ""}`);
				touched.add(currency);
			}
		}
	}

	return Array.from(touched);
}

function addSignedDecimalStrings(base: string, delta: string): string | null {
	const parsedBase = parseDecimalString(base);
	const parsedDelta = parseDecimalString(delta);

	if (!parsedBase || !parsedDelta) return null;

	const scale = Math.max(parsedBase.scale, parsedDelta.scale);
	const scaledBase = parsedBase.digits + "0".repeat(scale - parsedBase.scale);
	const scaledDelta = parsedDelta.digits + "0".repeat(scale - parsedDelta.scale);

	let negative = false;
	let digits = "0";

	if (parsedBase.negative === parsedDelta.negative) {
		negative = parsedBase.negative;
		digits = addIntegerStrings(scaledBase, scaledDelta);
	} else {
		const comparison = compareIntegerStrings(scaledBase, scaledDelta);
		if (comparison === 0) {
			return "0";
		}

		if (comparison > 0) {
			negative = parsedBase.negative;
			digits = subtractIntegerStrings(scaledBase, scaledDelta);
		} else {
			negative = parsedDelta.negative;
			digits = subtractIntegerStrings(scaledDelta, scaledBase);
		}
	}

	return formatScaledDecimal(negative, digits, scale);
}

function parseDecimalString(value: string): { negative: boolean; digits: string; scale: number } | null {
	const match = value.trim().match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
	if (!match || !match[2]) return null;

	const integerPart = match[2];
	const fractionalPart = match[3] || "";
	const digits = trimLeadingZeros(`${integerPart}${fractionalPart}` || "0");

	return {
		negative: match[1] === "-" && digits !== "0",
		digits,
		scale: fractionalPart.length,
	};
}

function formatScaledDecimal(negative: boolean, digits: string, scale: number): string {
	if (scale === 0) return `${negative ? "-" : ""}${digits}`;

	const paddedDigits = String(digits).padStart(scale + 1, "0");
	const sign = negative && digits !== "0" ? "-" : "";
	const integerPart = paddedDigits.slice(0, -scale) || "0";
	const fractionalPart = paddedDigits.slice(-scale).replace(/0+$/, "");

	return fractionalPart ? `${sign}${integerPart}.${fractionalPart}` : `${sign}${integerPart}`;
}

function addIntegerStrings(a: string, b: string): string {
	let carry = 0;
	let result = "";
	let i = a.length - 1;
	let j = b.length - 1;

	while (i >= 0 || j >= 0 || carry > 0) {
		const digitA = i >= 0 ? Number(a[i]) : 0;
		const digitB = j >= 0 ? Number(b[j]) : 0;
		const sum = digitA + digitB + carry;
		result = String(sum % 10) + result;
		carry = Math.floor(sum / 10);
		i--;
		j--;
	}

	return trimLeadingZeros(result);
}

function subtractIntegerStrings(a: string, b: string): string {
	let borrow = 0;
	let result = "";
	let i = a.length - 1;
	let j = b.length - 1;

	while (i >= 0) {
		let digitA = Number(a[i]) - borrow;
		const digitB = j >= 0 ? Number(b[j]) : 0;

		if (digitA < digitB) {
			digitA += 10;
			borrow = 1;
		} else {
			borrow = 0;
		}

		result = String(digitA - digitB) + result;
		i--;
		j--;
	}

	return trimLeadingZeros(result);
}

function compareIntegerStrings(a: string, b: string): number {
	const normalizedA = trimLeadingZeros(a);
	const normalizedB = trimLeadingZeros(b);

	if (normalizedA.length !== normalizedB.length) {
		return normalizedA.length > normalizedB.length ? 1 : -1;
	}

	if (normalizedA === normalizedB) return 0;
	return normalizedA > normalizedB ? 1 : -1;
}

function trimLeadingZeros(value: string): string {
	const trimmed = value.replace(/^0+/, "");
	return trimmed === "" ? "0" : trimmed;
}
