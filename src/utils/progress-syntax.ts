/**
 * Lonelog 1.7.0 progress tags: Clock, Track and Timer.
 *
 * Progress counters live after the tag name rather than in | fields, so this
 * module reads that syntax and leaves state accumulation to the parser.
 */

export type ProgressTagType = "clock" | "track" | "timer";

export type ProgressTagOperation =
	| { kind: "set"; current: number; max?: number }
	| { kind: "delta"; amount: number };

export interface ParsedProgressTag {
	type: ProgressTagType;
	name: string;
	operation: ProgressTagOperation;
}

export function parseProgressTag(rawTag: string): ParsedProgressTag | null {
	const trimmed = rawTag.trim();
	if (trimmed.startsWith("[#")) return null;

	const tagMatch = /^\[(E|Clock|Track|Timer):([\s\S]+)\]$/.exec(trimmed);
	if (!tagMatch?.[1] || !tagMatch[2]) return null;

	const rawType = tagMatch[1];
	const body = tagMatch[2].trim();
	if (!body) return null;

	if (rawType === "E") {
		// Legacy event clocks use the old E type; bare E events are not progress.
		return parseClockLike(body, "clock");
	}
	if (rawType === "Clock") return parseClockLike(body, "clock");
	if (rawType === "Track") return parseTrack(body);
	return parseTimer(body);
}

function parseClockLike(body: string, type: "clock"): ParsedProgressTag | null {
	const inline = splitInlineLegacyUpdate(body);
	if (inline) {
		const left = parseClockDeclaration(inline.left);
		if (!left) return null;
		const current = parseSingleNumber(inline.right);
		if (current === null) return null;
		return {
			type,
			name: left.name,
			operation: {
				kind: "set",
				current,
				max: left.max,
			},
		};
	}

	const declaration = parseClockDeclaration(body);
	if (declaration) {
		return {
			type,
			name: declaration.name,
			operation: {
				kind: "set",
				current: declaration.current,
				max: declaration.max,
			},
		};
	}

	const delta = parseDelta(body, false);
	if (delta) {
		return {
			type,
			name: delta.name,
			operation: { kind: "delta", amount: delta.amount },
		};
	}

	return null;
}

function parseClockDeclaration(
	body: string
): { name: string; current: number; max: number } | null {
	const match = /^(.+?)\s+(\d+)\s*\/\s*(\d+)$/.exec(body);
	if (!match?.[1] || match[2] === undefined || match[3] === undefined) {
		return null;
	}

	return {
		name: match[1].trim(),
		current: parseInt(match[2], 10),
		max: parseInt(match[3], 10),
	};
}

function parseTrack(body: string): ParsedProgressTag | null {
	const inline = splitInlineLegacyUpdate(body);
	if (inline) {
		const left = parseTrackDeclaration(inline.left);
		if (!left) return null;
		const right = parseTrackDeclaration(`Temporary ${inline.right}`, false);
		if (!right) return null;
		return {
			type: "track",
			name: left.name,
			operation: {
				kind: "set",
				current: right.current,
				max: right.max ?? left.max,
			},
		};
	}

	const declaration = parseTrackDeclaration(body);
	if (declaration) {
		return {
			type: "track",
			name: declaration.name,
			operation: {
				kind: "set",
				current: declaration.current,
				max: declaration.max,
			},
		};
	}

	const delta = parseDelta(body, true);
	if (delta) {
		return {
			type: "track",
			name: delta.name,
			operation: { kind: "delta", amount: delta.amount },
		};
	}

	return null;
}

function parseTrackDeclaration(
	body: string,
	requireMax = true
): { name: string; current: number; max?: number } | null {
	const match =
		/^(.+?)\s+(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?$/.exec(body);
	if (!match?.[1] || match[2] === undefined) return null;
	if (requireMax && match[3] === undefined) return null;

	return {
		name: match[1].trim(),
		current: parseFloat(match[2]),
		max: match[3] !== undefined ? parseFloat(match[3]) : undefined,
	};
}

function parseTimer(body: string): ParsedProgressTag | null {
	const inline = splitInlineLegacyUpdate(body);
	if (inline) {
		const left = /^(.+?)\s+(\d+)$/.exec(inline.left);
		if (!left?.[1]) return null;
		const current = parseSingleNumber(inline.right);
		if (current === null) return null;
		return {
			type: "timer",
			name: left[1].trim(),
			operation: { kind: "set", current },
		};
	}

	const declaration = /^(.+?)\s+(\d+)$/.exec(body);
	if (declaration?.[1] && declaration[2] !== undefined) {
		return {
			type: "timer",
			name: declaration[1].trim(),
			operation: { kind: "set", current: parseInt(declaration[2], 10) },
		};
	}

	const delta = parseDelta(body, false);
	if (delta) {
		return {
			type: "timer",
			name: delta.name,
			operation: { kind: "delta", amount: delta.amount },
		};
	}

	return null;
}

function parseDelta(
	body: string,
	allowFractions: boolean
): { name: string; amount: number } | null {
	const number = allowFractions ? "\\d+(?:\\.\\d+)?" : "\\d+";
	const match = new RegExp(`^(.+?)\\s*([+-])\\s*(${number})$`).exec(body);
	if (!match?.[1] || !match[3] || (match[2] !== "+" && match[2] !== "-")) {
		return null;
	}

	const amount = parseFloat(match[3]);
	return {
		name: match[1].trim(),
		amount: match[2] === "+" ? amount : -amount,
	};
}

function splitInlineLegacyUpdate(
	body: string
): { left: string; right: string } | null {
	const match = /^([\s\S]+?)\s*->\s*([\s\S]+)$/.exec(body);
	if (!match?.[1] || !match[2]) return null;

	return { left: match[1].trim(), right: match[2].trim() };
}

function parseSingleNumber(value: string): number | null {
	const currentPart = value.split("/")[0]?.trim();
	if (currentPart === undefined || currentPart === "") return null;
	const parsed = Number(currentPart);
	return Number.isFinite(parsed) ? parsed : null;
}
