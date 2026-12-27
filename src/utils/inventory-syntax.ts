/**
 * Lonelog 1.7.0 Resource Tracking inventory tag helpers.
 *
 * Inventory tags use the common tag engine for values and categories, while
 * counts and item state are projected here. Legacy forms from Appendix E.3
 * are normalized only for reading and are never emitted.
 */

import {
	applyTagOperations,
	parseTagForReading,
	TagOperation,
} from "./tag-syntax";

export interface InventoryTagState {
	quantity: string;
	properties: string[];
}

export interface InventoryTagReading {
	name: string;
	reference: boolean;
	operations: TagOperation[];
}

const COUNT_VALUE_RE = /^(?:×|x)\s*(\d+)$/i;
const COUNT_TRANSITION_RE = /^[×x]?\s*(\d+)\s*(?:>|→)\s*[×x]?\s*(\d+)$/i;
const LEGACY_NUMERIC_RE = /^\d+$/;

function normalizeLegacyInventoryArithmetic(rawTag: string): string {
	const match = /^\[(#?)Inv:([\s\S]*)\]$/.exec(rawTag.trim());
	if (!match || match[1] === "#") return rawTag;

	const payload = match[2] ?? "";
	const firstPipe = payload.indexOf("|");
	const head = firstPipe === -1 ? payload : payload.slice(0, firstPipe);
	const values = firstPipe === -1 ? "" : payload.slice(firstPipe + 1);

	const deltaMatch = /^(.+?)\s*([+-]\d+)$/.exec(head);
	if (!deltaMatch?.[1] || !deltaMatch[2]) return rawTag;

	const countOperation = `×${deltaMatch[2]}`;
	const suffix = values ? `|${countOperation}|${values}` : `|${countOperation}`;
	return `[Inv:${deltaMatch[1].trim()}${suffix}]`;
}

export function parseInventoryTag(rawTag: string): InventoryTagReading | null {
	try {
		const normalized = normalizeLegacyInventoryArithmetic(rawTag);
		const expression = parseTagForReading(normalized);
		if (expression.type.toLowerCase() !== "inv") return null;
		return {
			name: expression.name,
			reference: expression.reference,
			operations: expression.operations,
		};
	} catch {
		return null;
	}
}

function countFromQuantity(quantity: string): number | undefined {
	if (!LEGACY_NUMERIC_RE.test(quantity.trim())) return undefined;
	const parsed = parseInt(quantity, 10);
	return Number.isFinite(parsed) ? parsed : undefined;
}

function countLikeValue(value: string): number | undefined {
	const trimmed = value.trim();
	const match = COUNT_VALUE_RE.exec(trimmed) ?? /^(\d+)$/.exec(trimmed);
	if (!match?.[1]) return undefined;
	const parsed = parseInt(match[1], 10);
	return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Apply one canonical (or already normalized legacy) inventory tag to a
 * mutable item state. Returns false when the tag is a reference or invalid.
 */
export function applyInventoryTag(
	state: InventoryTagState,
	reading: InventoryTagReading
): boolean {
	if (reading.reference) return false;

	let count = countFromQuantity(state.quantity);
	let properties = [...state.properties];
	let sawExplicitCount = false;
	let firstOperation = true;

	for (const operation of reading.operations) {
		if (operation.kind === "count-set") {
			count = operation.value;
			sawExplicitCount = true;
		} else if (operation.kind === "count-adjust") {
			count = Math.max(0, (count ?? 0) + operation.delta);
			sawExplicitCount = true;
		} else if (operation.kind === "replace" && isCountTransition(operation.from, operation.to)) {
			const target = countLikeValue(operation.to);
			if (target !== undefined) count = target;
			sawExplicitCount = true;
		} else if (
			operation.kind === "add"
			&& firstOperation
			&& !sawExplicitCount
			&& LEGACY_NUMERIC_RE.test(operation.value.trim())
		) {
			// Legacy plugin form: [Inv:Torch|3] treated the first value as quantity.
			const legacyCount = parseInt(operation.value.trim(), 10);
			if (Number.isFinite(legacyCount)) {
				count = legacyCount;
				sawExplicitCount = true;
			}
		} else {
			properties = applyTagOperations(properties, [operation]);
		}
		firstOperation = false;
	}

	state.quantity = count !== undefined ? String(count) : "";
	state.properties = properties;
	return true;
}

function isCountTransition(from: string, to: string): boolean {
	const fromValue = countLikeValue(from);
	const toValue = countLikeValue(to);
	if (fromValue === undefined || toValue === undefined) return false;
	return COUNT_TRANSITION_RE.test(`${from.trim()}>${to.trim()}`);
}

export function getInventoryCategoryValues(
	properties: string[],
	category: string
): string[] {
	const key = category.trim().toLowerCase();
	for (const property of properties) {
		const colonIndex = property.indexOf(":");
		if (colonIndex <= 0) continue;
		if (property.slice(0, colonIndex).trim().toLowerCase() !== key) continue;
		return property
			.slice(colonIndex + 1)
			.split(",")
			.map((part) => part.trim())
			.filter(Boolean);
	}
	return [];
}

export function getInventoryCategoryValue(
	properties: string[],
	category: string
): string | undefined {
	return getInventoryCategoryValues(properties, category)[0];
}

export interface InventoryCharges {
	current: number;
	max: number;
}

export function getInventoryCharges(properties: string[]): InventoryCharges | undefined {
	for (const property of properties) {
		const match = /^charges\s+(\d+)\s*\/\s*(\d+)$/i.exec(property.trim());
		if (!match?.[1] || !match[2]) continue;
		return {
			current: parseInt(match[1], 10),
			max: parseInt(match[2], 10),
		};
	}
	return undefined;
}

export function hasInventoryProperty(properties: string[], property: string): boolean {
	const key = property.trim().toLowerCase();
	return properties.some((value) => value.trim().toLowerCase() === key);
}
