/**
 * Lonelog 1.7.0 tag syntax and mutation operations.
 *
 * This module is intentionally independent from the document parser and from
 * domain entities. It knows how to parse one tag, classify its operations and
 * apply those operations to a collection of tag values.
 */

export type TagOperation =
	| { kind: "add"; value: string }
	| { kind: "remove"; value: string }
	| { kind: "replace"; from: string; to: string }
	| { kind: "category-set"; category: string; values: string[] }
	| { kind: "category-add"; category: string; values: string[] }
	| { kind: "category-remove"; category: string; values: string[] }
	| { kind: "number-set"; name: string; value: number }
	| { kind: "number-adjust"; name: string; delta: number }
	| { kind: "count-set"; value: number }
	| { kind: "count-adjust"; delta: number };

export interface TagExpression {
	type: string;
	name: string;
	reference: boolean;
	operations: TagOperation[];
}

export class TagSyntaxError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "TagSyntaxError";
	}
}

/**
 * Parse a canonical 1.7.0 tag. Legacy arrows inside tags are rejected here;
 * use parseTagForReading() for logs that may contain E.3 deprecated forms.
 */
export function parseCanonicalTag(rawTag: string): TagExpression {
	const bracketMatch = /^\[([\s\S]*)\]$/.exec(rawTag.trim());
	if (!bracketMatch?.[1]) {
		throw new TagSyntaxError("A tag must be enclosed in brackets");
	}

	const body = bracketMatch[1];
	const colonIndex = body.indexOf(":");
	if (colonIndex <= 0) {
		throw new TagSyntaxError("A tag must have a type and a name");
	}

	const withoutHash = body.startsWith("#") ? body.slice(1) : body;
	const type = withoutHash.slice(0, withoutHash.indexOf(":")).trim();
	const reference = body.startsWith("#");
	const payload = body.slice(colonIndex + 1);
	const firstPipe = payload.indexOf("|");
	const name = (firstPipe === -1 ? payload : payload.slice(0, firstPipe)).trim();

	if (!type || !name) {
		throw new TagSyntaxError("A tag must have a type and a name");
	}

	if (/\s*[×x][+-]?\d+$/i.test(name)) {
		throw new TagSyntaxError("Counts must be written as a value like |×N or |xN, not as part of the name");
	}

	if (body.includes("->")) {
		throw new TagSyntaxError("Use '>' or '→' as a tag replacement operator, not '->'");
	}

	const operationText = firstPipe === -1 ? "" : payload.slice(firstPipe + 1);
	const operations = (reference ? [] : splitOperations(operationText)).map(parseOperation);

	return { type, name, reference, operations };
}

/**
 * Normalize the documented legacy tag forms that are safe to translate
 * without guessing intent. Exported for the legacy reader and tests.
 */
export function normalizeLegacyTag(rawTag: string): string {
	const match = /^\[([\s\S]*)\]$/.exec(rawTag.trim());
	if (!match?.[1]) return rawTag;

	const body = match[1];
	const firstPipe = body.indexOf("|");
	const head = firstPipe === -1 ? body : body.slice(0, firstPipe);
	const values = (firstPipe === -1 ? "" : body.slice(firstPipe + 1)).replace(/->/g, ">");

	let normalizedHead = head;
	let countOperation = "";
	const colonIndex = head.indexOf(":");
	if (colonIndex > 0) {
		const typePart = head.slice(0, colonIndex);
		const namePart = head.slice(colonIndex + 1);
		const countMatch = /^(.*?)\s*[×x]([+-]?\d+)\s*$/i.exec(namePart);
		if (countMatch?.[1]?.trim() && countMatch[2] !== undefined) {
			normalizedHead = `${typePart}:${countMatch[1].trim()}`;
			countOperation = `×${countMatch[2]}`;
		}
	}

	const operationParts = [countOperation, values].filter(Boolean);
	const suffix = operationParts.length > 0 ? `|${operationParts.join("|")}` : "";
	return `[${normalizedHead}${suffix}]`;
}

/**
 * Read a tag from a user log. Documented E.3 legacy syntax is normalized in
 * memory before the strict canonical parser runs; the source file is untouched.
 */
export function parseTagForReading(rawTag: string): TagExpression {
	return parseCanonicalTag(normalizeLegacyTag(rawTag));
}

export function serializeTagExpression(expression: TagExpression): string {
	const prefix = expression.reference ? "#" : "";
	if (expression.reference) {
		return `[${prefix}${expression.type}:${expression.name}]`;
	}

	const values = expression.operations.map(serializeOperation);
	const suffix = values.length > 0 ? `|${values.join("|")}` : "";
	return `[${prefix}${expression.type}:${expression.name}${suffix}]`;
}

function splitOperations(text: string): string[] {
	if (!text.trim()) return [];

	return text
		.split("|")
		.map((part) => part.trim())
		.filter((part) => part.length > 0);
}

function parseOperation(raw: string): TagOperation {
	const value = raw.trim();

	const countMatch = /^(?:×|x)(?:([+-])(\d+)|(\d+))$/i.exec(value);
	if (countMatch) {
		if (countMatch[1] && countMatch[2] !== undefined) {
			const amount = parseInt(countMatch[2], 10);
			return {
				kind: "count-adjust",
				delta: countMatch[1] === "+" ? amount : -amount,
			};
		}
		if (countMatch[3] !== undefined) {
			return { kind: "count-set", value: parseInt(countMatch[3], 10) };
		}
	}

	const arrowIndex = findReplacementArrow(value);
	if (arrowIndex >= 0) {
		const from = value.slice(0, arrowIndex).trim();
		const to = value.slice(arrowIndex + 1).trim();
		if (!from || !to) {
			throw new TagSyntaxError("A replacement tag value needs both sides");
		}
		return { kind: "replace", from, to };
	}

	const colonIndex = value.indexOf(":");
	if (colonIndex > 0) {
		const category = value.slice(0, colonIndex).trim();
		const categoryValue = value.slice(colonIndex + 1).trim();

		if (!category || !categoryValue) {
			throw new TagSyntaxError("A category needs a name and a value");
		}

		if (categoryValue.startsWith("+") || categoryValue.startsWith("-")) {
			const kind = categoryValue.startsWith("+") ? "category-add" : "category-remove";
			const values = categoryValue
				.slice(1)
				.split(",")
				.map((part) => part.trim())
				.filter(Boolean);
			return { kind, category, values };
		}

		const values = categoryValue
			.split(",")
			.map((part) => part.trim())
			.filter(Boolean);
		return { kind: "category-set", category, values };
	}

	const adjustmentMatch = /^(.+?)\s*([+-])\s*(\d+(?:\.\d+)?)$/.exec(value);
	if (adjustmentMatch?.[1] && adjustmentMatch[2] && adjustmentMatch[3]) {
		const amount = Number(adjustmentMatch[3]);
		return {
			kind: "number-adjust",
			name: adjustmentMatch[1].trim(),
			delta: adjustmentMatch[2] === "+" ? amount : -amount,
		};
	}

	const numberSetMatch = /^(.+?)\s+(-?\d+(?:\.\d+)?)$/.exec(value);
	if (numberSetMatch?.[1] && numberSetMatch[2] !== undefined) {
		return {
			kind: "number-set",
			name: numberSetMatch[1].trim(),
			value: Number(numberSetMatch[2]),
		};
	}

	if (value.startsWith("-")) {
		const removed = value.slice(1).trim();
		if (removed) return { kind: "remove", value: removed };
	}
	if (value.startsWith("+")) {
		const added = value.slice(1).trim();
		if (added) return { kind: "add", value: added };
	}

	return { kind: "add", value };
}

function findReplacementArrow(value: string): number {
	const unicodeArrow = value.indexOf("→");
	if (unicodeArrow >= 0) return unicodeArrow;
	return value.indexOf(">");
}

function serializeOperation(operation: TagOperation): string {
	switch (operation.kind) {
		case "add":
			return operation.value;
		case "remove":
			return `-${operation.value}`;
		case "replace":
			return `${operation.from}>${operation.to}`;
		case "category-set":
			return `${operation.category}:${operation.values.join(", ")}`;
		case "category-add":
			return `${operation.category}:+${operation.values.join(",")}`;
		case "category-remove":
			return `${operation.category}:-${operation.values.join(",")}`;
		case "number-set":
			return `${operation.name} ${operation.value}`;
		case "number-adjust":
			return `${operation.name}${operation.delta >= 0 ? "+" : ""}${operation.delta}`;
		case "count-set":
			return `×${operation.value}`;
		case "count-adjust":
			return `×${operation.delta >= 0 ? "+" : ""}${operation.delta}`;
	}
}

/**
 * Apply operations to a collection of tag values used by persistent entities.
 * The existing array is not mutated.
 */
export function applyTagOperations(
	existingTags: string[],
	operations: TagOperation[]
): string[] {
	const result = [...existingTags];

	for (const operation of operations) {
		switch (operation.kind) {
			case "add":
				upsertTag(result, operation.value);
				break;
			case "remove":
				removeTag(result, operation.value);
				break;
			case "replace":
				replaceTag(result, operation.from, operation.to);
				break;
			case "category-set":
				setCategory(result, operation.category, operation.values);
				break;
			case "category-add":
				updateCategory(result, operation.category, operation.values, true);
				break;
			case "category-remove":
				updateCategory(result, operation.category, operation.values, false);
				break;
			case "number-set":
				setNumber(result, operation.name, operation.value);
				break;
			case "number-adjust":
				adjustNumber(result, operation.name, operation.delta);
				break;
			case "count-set":
				setCount(result, operation.value);
				break;
			case "count-adjust":
				adjustCount(result, operation.delta);
				break;
		}
	}

	return result;
}

/**
 * Threads have exactly one state. Legacy restatements (E.3) replace that
 * state, while canonical transitions also resolve to the replacement value.
 */
export function applyThreadOperations(
	currentState: string,
	operations: TagOperation[]
): string {
	let state = currentState;

	for (const operation of operations) {
		switch (operation.kind) {
			case "add":
				state = operation.value;
				break;
			case "remove":
				if (state === operation.value) state = "";
				break;
			case "replace":
				state = operation.to;
				break;
			case "category-set":
			case "category-add":
			case "category-remove":
				state = `${operation.category}:${
					operation.kind === "category-set" ? operation.values.join(", ") : operation.values.join(",")
				}`;
				break;
			case "number-set":
				state = `${operation.name} ${operation.value}`;
				break;
			case "number-adjust":
				state = `${operation.name}${operation.delta >= 0 ? "+" : ""}${operation.delta}`;
				break;
			case "count-set":
				state = `×${operation.value}`;
				break;
			case "count-adjust":
				state = `×${operation.delta >= 0 ? "+" : ""}${operation.delta}`;
				break;
		}
	}

	return state;
}

function tagKey(tag: string): string {
	const trimmed = tag.trim();
	const colonIndex = trimmed.indexOf(":");
	if (colonIndex > 0) {
		return trimmed.slice(0, colonIndex).trim().toLowerCase();
	}

	const withoutNumericValue = trimmed
		.replace(/\s+[-+]?\d+(?:\.\d+)?(?:\s*\/\s*[-+]?\d+(?:\.\d+)?)?$/, "")
		.trim();

	return (withoutNumericValue || trimmed).toLowerCase();
}

function upsertTag(tags: string[], value: string): void {
	const trimmed = value.trim();
	if (!trimmed) return;

	const key = tagKey(trimmed);
	const existingIndex = tags.findIndex((tag) => tagKey(tag) === key);
	if (existingIndex >= 0) {
		tags[existingIndex] = trimmed;
		return;
	}

	tags.push(trimmed);
}

function removeTag(tags: string[], value: string): void {
	const trimmed = value.trim();
	if (!trimmed) return;

	const exactIndex = tags.findIndex((tag) => tag.trim() === trimmed);
	if (exactIndex >= 0) {
		tags.splice(exactIndex, 1);
		return;
	}

	const key = tagKey(trimmed);
	const keyIndex = tags.findIndex((tag) => tagKey(tag) === key);
	if (keyIndex >= 0) tags.splice(keyIndex, 1);
}

function replaceTag(tags: string[], from: string, to: string): void {
	const fromTrimmed = from.trim();
	const toTrimmed = to.trim();
	if (!toTrimmed) return;

	if (fromTrimmed.includes(":") && replaceCategoryEntry(tags, fromTrimmed, toTrimmed)) {
		return;
	}

	const index = tags.findIndex((tag) => tag.trim() === fromTrimmed);
	if (index >= 0) {
		tags[index] = preserveTrailingValue(fromTrimmed, toTrimmed) ?? toTrimmed;
		return;
	}

	const replacedNumber = replaceNumberValue(tags, fromTrimmed, toTrimmed);
	if (replacedNumber) return;

	if (replaceCategoryEntry(tags, fromTrimmed, toTrimmed)) return;

	upsertTag(tags, toTrimmed);
}

function preserveTrailingValue(from: string, to: string): string | undefined {
	const toTrimmed = to.trim();
	if (/\s/.test(toTrimmed)) return undefined;
	const match = /^(.+?)\s+(\S+)$/.exec(from.trim());
	if (!match?.[1] || !match[2]) return undefined;

	const trailing = match[2];
	const diceRe = /^d(?:\d+|%|F(?:\.1|\.2)?)$/i;
	const numberRe = /^[+-]?\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?$/;
	const sameKind = (diceRe.test(trailing) && diceRe.test(toTrimmed))
		|| (numberRe.test(trailing) && numberRe.test(toTrimmed));
	if (!sameKind) return undefined;

	return `${match[1]} ${toTrimmed}`;
}

function replaceNumberValue(tags: string[], from: string, to: string): boolean {
	const fromInfo = parseTagNumber(from);
	if (!fromInfo) return false;

	const index = tags.findIndex((tag) => {
		const info = numberInfo(tag);
		return info !== null
			&& info.name.toLowerCase() === fromInfo.name.toLowerCase()
			&& info.value === fromInfo.value;
	});
	if (index < 0) return false;

	const existing = numberInfo(tags[index] ?? "");
	if (!existing) return false;

	const toInfo = parseTagNumber(to);
	const standaloneNumber = parseStandaloneNumber(to);
	const nextValue = toInfo?.value ?? standaloneNumber;
	if (nextValue === undefined) return false;

	const nextMax = toInfo?.max ?? existing.max;
	tags[index] = formatNumberTag(
		existing.name,
		existing.spacing,
		nextValue,
		nextMax
	);
	return true;
}

function parseTagNumber(value: string): { name: string; value: number; max?: number } | null {
	const match = /^(.+?)(\s+)(-?\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?$/.exec(value.trim());
	if (!match?.[1] || !match[3]) return null;

	const max = match[4] !== undefined ? Number(match[4]) : undefined;
	if (max !== undefined && !Number.isFinite(max)) return null;

	return {
		name: match[1].trim(),
		value: Number(match[3]),
		max,
	};
}

function parseStandaloneNumber(value: string): number | undefined {
	const trimmed = value.trim().replace(/^[×x]/, "");
	if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return undefined;
	const parsed = Number(trimmed);
	return Number.isFinite(parsed) ? parsed : undefined;
}

function replaceCategoryEntry(tags: string[], from: string, to: string): boolean {
	const fromColon = from.indexOf(":");
	if (fromColon <= 0) return false;

	const category = from.slice(0, fromColon).trim();
	const oldValue = from.slice(fromColon + 1).trim();
	if (!category || !oldValue) return false;

	const indices = categoryIndices(tags, category);
	if (indices.length === 0) return false;

	const values = indices.flatMap((index) => {
		const tag = tags[index];
		if (tag === undefined) return [];
		const colonIndex = tag.indexOf(":");
		return tag
			.slice(colonIndex + 1)
			.split(",")
			.map((part) => part.trim())
			.filter(Boolean);
	});
	const entryIndex = values.findIndex((value) => value === oldValue);
	if (entryIndex < 0) return false;

	const toColon = to.indexOf(":");
	if (toColon > 0) {
		const nextCategory = to.slice(0, toColon).trim();
		const nextValue = to.slice(toColon + 1).trim();
		if (nextCategory && nextCategory.toLowerCase() !== category.toLowerCase()) {
			values.splice(entryIndex, 1);
			setCategory(tags, category, values);
			updateCategory(tags, nextCategory, [nextValue], true);
			return true;
		}
		const sameCategoryValue = to.slice(toColon + 1).trim();
		if (sameCategoryValue) values[entryIndex] = sameCategoryValue;
	} else {
		values[entryIndex] = to;
	}

	setCategory(tags, category, values);
	return true;
}

function categoryIndices(tags: string[], category: string): number[] {
	const key = category.trim().toLowerCase();
	return tags.reduce<number[]>((indices, tag, index) => {
		const colonIndex = tag.indexOf(":");
		if (colonIndex > 0 && tag.slice(0, colonIndex).trim().toLowerCase() === key) {
			indices.push(index);
		}
		return indices;
	}, []);
}

function setCategory(tags: string[], category: string, values: string[]): void {
	const indices = categoryIndices(tags, category);
	const next = values.map((v) => v.trim()).filter(Boolean);

	if (next.length === 0) {
		for (let i = indices.length - 1; i >= 0; i--) {
			const index = indices[i];
			if (index !== undefined) tags.splice(index, 1);
		}
		return;
	}

	const rendered = `${category}:${next.join(", ")}`;
	if (indices.length === 0) {
		tags.push(rendered);
		return;
	}

	const firstIndex = indices[0];
	if (firstIndex !== undefined) tags[firstIndex] = rendered;
	for (let i = indices.length - 1; i > 0; i--) {
		const index = indices[i];
		if (index !== undefined) tags.splice(index, 1);
	}
}

function updateCategory(
	tags: string[],
	category: string,
	values: string[],
	add: boolean
): void {
	const indices = categoryIndices(tags, category);
	const current = indices.flatMap((index) => {
		const tag = tags[index];
		if (tag === undefined) return [];
		const colonIndex = tag.indexOf(":");
		return tag
			.slice(colonIndex + 1)
			.split(",")
			.map((part) => part.trim())
			.filter(Boolean);
	});

	for (const value of values) {
		const trimmed = value.trim();
		if (!trimmed) continue;
		const index = current.indexOf(trimmed);
		if (add) {
			if (index === -1) current.push(trimmed);
		} else if (index >= 0) {
			current.splice(index, 1);
		}
	}

	setCategory(tags, category, current);
}

interface NumberTagInfo {
	name: string;
	value: number;
	max?: number;
	prefix: string;
	spacing: string;
}

function numberInfo(tag: string): NumberTagInfo | null {
	const match = /^(.+?)(\s+)(-?\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?$/.exec(tag.trim());
	if (!match?.[1] || !match[3]) return null;

	const max = match[4] !== undefined ? Number(match[4]) : undefined;
	if (max !== undefined && !Number.isFinite(max)) return null;

	return {
		name: match[1].trim(),
		value: Number(match[3]),
		max,
		prefix: match[1],
		spacing: match[2] ?? " ",
	};
}

function formatNumberTag(
	prefix: string,
	spacing: string,
	value: number,
	max: number | undefined
): string {
	const renderedValue = max !== undefined
		? `${Math.max(0, Math.min(max, value))}/${max}`
		: `${value}`;
	return `${prefix}${spacing}${renderedValue}`;
}

function findNumberIndex(tags: string[], name: string): number {
	const key = name.trim().toLowerCase();
	return tags.findIndex((tag) => numberInfo(tag)?.name.toLowerCase() === key);
}

function setNumber(tags: string[], name: string, value: number): void {
	const index = findNumberIndex(tags, name);
	if (index >= 0) {
		const info = numberInfo(tags[index] ?? "");
		if (info) {
			tags[index] = formatNumberTag(info.prefix, info.spacing, value, info.max);
			return;
		}
	}
	tags.push(`${name} ${value}`);
}

function adjustNumber(tags: string[], name: string, delta: number): void {
	const index = findNumberIndex(tags, name);
	if (index >= 0) {
		const info = numberInfo(tags[index] ?? "");
		if (info) {
			tags[index] = formatNumberTag(
				info.prefix,
				info.spacing,
				info.value + delta,
				info.max
			);
			return;
		}
	}
	tags.push(`${name} ${delta}`);
}

function countIndex(tags: string[]): number {
	return tags.findIndex((tag) => /^(?:×|x)(?:[+-]?\d+)$/i.test(tag.trim()));
}

function setCount(tags: string[], value: number): void {
	const index = countIndex(tags);
	const rendered = `×${value}`;
	if (index >= 0) {
		tags[index] = rendered;
	} else {
		tags.push(rendered);
	}
}

function adjustCount(tags: string[], delta: number): void {
	const index = countIndex(tags);
	let current = 0;
	if (index >= 0) {
		const match = /^(?:×|x)([+-]?\d+)$/i.exec((tags[index] ?? "").trim());
		if (match?.[1]) current = parseInt(match[1], 10);
	}
	setCount(tags, Math.max(0, current + delta));
}
