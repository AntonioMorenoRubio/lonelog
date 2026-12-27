/**
 * Lonelog 1.7.0 Dungeon Crawling room tag helpers.
 *
 * Canonical form is:
 *   [R:ID|status:state|description|exits:DIR ID, DIR ID]
 *
 * Legacy v1.1.0 tags use positional values such as:
 *   [R:ID|status|description|exits DIR:ID, DIR:ID]
 * The legacy reader identifies statuses by the manual vocabulary, exits by
 * their direction markers, and treats any remaining value as description.
 * Legacy input is only normalized for reading and is never emitted.
 */

import { parseTagForReading, TagOperation } from "./tag-syntax";

export interface RoomTagState {
	status: string[];
	description?: string;
	level?: string;
	exits: string[];
}

export interface RoomTagReading {
	id: string;
	reference: boolean;
	operations: TagOperation[];
}

const ROOM_STATUS_TERMS = new Set([
	"unexplored",
	"active",
	"cleared",
	"looted",
	"locked",
	"trapped",
	"safe",
	"collapsed",
]);

const CANONICAL_ROOM_CATEGORY_RE = /^(?:status|exits|level)\s*:/i;
const DIRECTIONAL_EXIT_RE = /^(NE|NW|SE|SW|N|S|E|W|U|D)\s*:\s*(.+)$/i;

function parseRawRoomTag(rawTag: string): {
	reference: boolean;
	id: string;
	segments: string[];
} | null {
	const match = /^\[(#?)R:([\s\S]*)\]$/i.exec(rawTag.trim());
	if (!match) return null;

	const reference = match[1] === "#";
	const payload = match[2] ?? "";
	const firstPipe = payload.indexOf("|");
	const id = (firstPipe === -1 ? payload : payload.slice(0, firstPipe)).trim();
	if (!id) return null;

	const segments = firstPipe === -1
		? []
		: payload
			.slice(firstPipe + 1)
			.split("|")
			.map((part) => part.trim())
			.filter(Boolean);

	return { reference, id, segments };
}

function normalizeRoomTarget(target: string): string {
	const trimmed = target.trim();
	if (/^R(?:[A-Za-z0-9]|-)/i.test(trimmed)) {
		return `R${trimmed.slice(1)}`;
	}
	const match = /^([A-Za-z0-9][\w-]*)([\s\S]*)$/.exec(trimmed);
	if (!match?.[1]) return trimmed;
	return `R${match[1]}${match[2] ?? ""}`;
}

/**
 * Normalize a directional exit value. `N:2` becomes `N R2`, while canonical
 * values such as `N R2`, `E R3 secret` or `R4` stay unchanged.
 */
export function normalizeRoomExit(value: string): string {
	const trimmed = value.trim();
	if (!trimmed) return "";
	const match = DIRECTIONAL_EXIT_RE.exec(trimmed);
	if (!match?.[1] || !match[2]) return trimmed;
	return `${match[1].toUpperCase()} ${normalizeRoomTarget(match[2])}`;
}

function splitExitValues(raw: string): string[] {
	return raw
		.split(",")
		.map((part) => normalizeRoomExit(part))
		.filter(Boolean);
}

function parseLegacyExitsSegment(segment: string): string[] | null {
	const labelled = /^exits(?:\s+|:)\s*(.*)$/i.exec(segment);
	if (labelled) {
		const raw = labelled[1]?.trim() ?? "";
		if (!raw) return null;
		return splitExitValues(raw);
	}

	const items = segment.split(",").map((part) => part.trim()).filter(Boolean);
	if (items.length > 0 && items.every((item) => DIRECTIONAL_EXIT_RE.test(item))) {
		return splitExitValues(segment);
	}
	return null;
}

function isLegacyStatusSegment(segment: string): string[] | null {
	const values = segment.split(",").map((part) => part.trim()).filter(Boolean);
	if (values.length === 0) return null;
	if (values.every((value) => ROOM_STATUS_TERMS.has(value.toLowerCase()))) {
		return values;
	}
	return null;
}

export function parseRoomTag(rawTag: string): RoomTagReading | null {
	const raw = parseRawRoomTag(rawTag);
	if (!raw) return null;

	if (raw.reference) {
		return { id: raw.id, reference: true, operations: [] };
	}

	const isCanonical = raw.segments.some((segment) => CANONICAL_ROOM_CATEGORY_RE.test(segment));
	if (isCanonical) {
		try {
			const expression = parseTagForReading(rawTag);
			if (expression.type.toLowerCase() !== "r" || expression.reference) return null;
			return {
				id: expression.name,
				reference: false,
				operations: expression.operations,
			};
		} catch {
			return null;
		}
	}

	const statuses: string[] = [];
	const exits: string[] = [];
	const descriptions: string[] = [];

	for (const segment of raw.segments) {
		const legacyExits = parseLegacyExitsSegment(segment);
		if (legacyExits) {
			exits.push(...legacyExits);
			continue;
		}

		const legacyStatus = isLegacyStatusSegment(segment);
		if (legacyStatus) {
			statuses.push(...legacyStatus);
			continue;
		}

		descriptions.push(segment);
	}

	const operations: TagOperation[] = [];
	if (statuses.length > 0) {
		operations.push({ kind: "category-set", category: "status", values: statuses });
	}
	if (exits.length > 0) {
		operations.push({ kind: "category-set", category: "exits", values: exits });
	}
	if (descriptions.length > 0) {
		operations.push({ kind: "add", value: descriptions.join(", ") });
	}

	return {
		id: raw.id,
		reference: false,
		operations,
	};
}

function setRoomStatus(state: RoomTagState, values: string[]): void {
	state.status = values.map((value) => value.trim()).filter(Boolean);
}

function addRoomStatus(state: RoomTagState, values: string[]): void {
	for (const value of values) {
		const trimmed = value.trim();
		if (trimmed && !state.status.includes(trimmed)) state.status.push(trimmed);
	}
}

function removeRoomStatus(state: RoomTagState, values: string[]): void {
	const removals = new Set(values.map((value) => value.trim()).filter(Boolean));
	state.status = state.status.filter((value) => !removals.has(value));
}

function setRoomExits(state: RoomTagState, values: string[]): void {
	state.exits = values.map((value) => normalizeRoomExit(value)).filter(Boolean);
}

function addRoomExits(state: RoomTagState, values: string[]): void {
	for (const value of values) {
		const normalized = normalizeRoomExit(value);
		if (normalized && !state.exits.includes(normalized)) state.exits.push(normalized);
	}
}

function removeRoomExits(state: RoomTagState, values: string[]): void {
	const removals = new Set(values.map((value) => normalizeRoomExit(value)).filter(Boolean));
	state.exits = state.exits.filter((value) => !removals.has(value));
}

function splitLevelValues(level?: string): string[] {
	return (level ?? "")
		.split(",")
		.map((part) => part.trim())
		.filter(Boolean);
}

function setRoomLevel(state: RoomTagState, values: string[]): void {
	const joined = values.map((value) => value.trim()).filter(Boolean).join(", ");
	state.level = joined || undefined;
}

function addRoomLevel(state: RoomTagState, values: string[]): void {
	const levels = splitLevelValues(state.level);
	for (const value of values) {
		const trimmed = value.trim();
		if (trimmed && !levels.includes(trimmed)) levels.push(trimmed);
	}
	state.level = levels.length > 0 ? levels.join(", ") : undefined;
}

function removeRoomLevel(state: RoomTagState, values: string[]): void {
	const removals = new Set(values.map((value) => value.trim()).filter(Boolean));
	const levels = splitLevelValues(state.level).filter((value) => !removals.has(value));
	state.level = levels.length > 0 ? levels.join(", ") : undefined;
}

function applyCategoryOperation(
	state: RoomTagState,
	operation: Extract<TagOperation, { kind: "category-set" | "category-add" | "category-remove" }>
): void {
	const category = operation.category.toLowerCase();
	if (category === "status") {
		if (operation.kind === "category-set") setRoomStatus(state, operation.values);
		else if (operation.kind === "category-add") addRoomStatus(state, operation.values);
		else removeRoomStatus(state, operation.values);
		return;
	}

	if (category === "exits") {
		if (operation.kind === "category-set") setRoomExits(state, operation.values);
		else if (operation.kind === "category-add") addRoomExits(state, operation.values);
		else removeRoomExits(state, operation.values);
		return;
	}

	if (category === "level") {
		if (operation.kind === "category-set") setRoomLevel(state, operation.values);
		else if (operation.kind === "category-add") addRoomLevel(state, operation.values);
		else removeRoomLevel(state, operation.values);
	}
}

function replaceRoomValue(state: RoomTagState, from: string, to: string): void {
	const normalizedFrom = normalizeRoomExit(from);
	const normalizedTo = normalizeRoomExit(to);

	if (state.status.includes(from)) {
		state.status = state.status.map((value) => value === from ? to : value);
		return;
	}
	if (state.exits.includes(normalizedFrom)) {
		state.exits = state.exits.map((value) => value === normalizedFrom ? normalizedTo : value);
		return;
	}
	if (state.description === from) {
		state.description = to;
		return;
	}
	if (state.level === from) {
		state.level = to;
	}
}

function removeRoomValue(state: RoomTagState, value: string): void {
	if (state.description === value) {
		state.description = undefined;
		return;
	}
	state.status = state.status.filter((entry) => entry !== value);
	const normalized = normalizeRoomExit(value);
	state.exits = state.exits.filter((entry) => entry !== normalized);
	if (state.level === value) state.level = undefined;
}

/**
 * Apply one canonical (or normalized legacy) room tag to a mutable state.
 * Returns false for references or no-op readings.
 */
export function applyRoomTag(state: RoomTagState, reading: RoomTagReading): boolean {
	if (reading.reference) return false;

	for (const operation of reading.operations) {
		switch (operation.kind) {
			case "category-set":
			case "category-add":
			case "category-remove":
				applyCategoryOperation(state, operation);
				break;
			case "add":
				state.description = operation.value;
				break;
			case "remove":
				removeRoomValue(state, operation.value);
				break;
			case "replace":
				replaceRoomValue(state, operation.from, operation.to);
				break;
			case "number-set":
			case "number-adjust":
			case "count-set":
			case "count-adjust":
				break;
		}
	}

	return true;
}

export interface RoomTagOutput {
	id: string;
	status?: string[];
	level?: string;
	description?: string;
	exits?: string[];
}

export function serializeRoomTag(input: RoomTagOutput): string {
	const parts: string[] = [`[R:${input.id}`];

	const status = (input.status ?? []).map((value) => value.trim()).filter(Boolean);
	if (status.length > 0) parts.push(`|status:${status.join(", ")}`);

	const level = input.level?.trim();
	if (level) parts.push(`|level:${level}`);

	const description = input.description?.trim();
	if (description) parts.push(`|${description}`);

	const exits = (input.exits ?? []).map((value) => normalizeRoomExit(value)).filter(Boolean);
	if (exits.length > 0) parts.push(`|exits:${exits.join(", ")}`);

	parts.push("]");
	return parts.join("");
}
