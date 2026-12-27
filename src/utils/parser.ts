/**
 * Lonelog Notation Parser
 * Extracts structured data from Lonelog notation in markdown files
 */

import {
	applyTagOperations,
	applyThreadOperations,
	parseTagForReading,
} from "./tag-syntax";
import { parseProgressTag } from "./progress-syntax";
import {
	applyInventoryTag,
	getInventoryCategoryValue,
	getInventoryCharges,
	hasInventoryProperty,
	parseInventoryTag,
} from "./inventory-syntax";
import { parseWealthTags } from "./wealth-syntax";


/**
 * Optional parser behavior overrides driven by user settings.
 */
export interface ParserOptions {
	enableGlobalNotation?: boolean;
	enableCustomSessionSceneRules?: boolean;
	customSessionPattern?: string;
	customScenePattern?: string;
	parseSceneDates?: boolean;
	enableNpcArchiving?: boolean;
	npcArchiveTags?: string;
}

export interface ParsedEntity {
	name: string;
	tags: string[];
	mentions: number[];
	firstMention: number;
	lastMention: number;
	archived?: boolean;
}

export interface ParsedEventDeclaration {
	name: string;
	line: number;
	references: {
		line: number;
		sceneNumber?: string;
	}[];
	sessionNumber?: number;
	sceneNumber?: string;
	sceneContext?: string;
}

/**
 * Partition an entity map into active and archived arrays while preserving insertion order.
 */
export function partitionArchivedEntities(
	entities: Map<string, ParsedEntity>
): { active: ParsedEntity[]; archived: ParsedEntity[] } {
	const active: ParsedEntity[] = [];
	const archived: ParsedEntity[] = [];
	entities.forEach((entity) => {
		if (entity.archived) {
			archived.push(entity);
		} else {
			active.push(entity);
		}
	});
	return { active, archived };
}

export interface ParsedThread {
	name: string;
	state: string;
	mentions: number[];
	firstMention: number;
	lastMention: number;
}

export interface ParsedProgress {
	type: "clock" | "track" | "timer";
	name: string;
	current: number;
	max?: number;
	line: number;
}

export interface ParsedRoom {
	id: string;
	status: string[];
	description?: string;
	exits: string[];
	mentions: number[];
	firstMention: number;
	lastMention: number;
}

export interface ParsedScene {
	number: string;
	context: string;
	line: number;
	date?: string;
}

export interface ParsedSessionHeader {
	number?: number;
	title: string;
	date?: string;
}

export interface ParsedSceneHeader {
	number?: string;
	context: string;
	date?: string;
}

const ISO_DATE_RE = /\b(\d{4}-\d{2}-\d{2})\b/;
const STANDARD_SCENE_ID_SOURCE = "(?:T\\d+-S\\d+(?:\\.\\d+|[a-z]+)?|S\\d+(?:\\.\\d+|[a-z]+)?|[A-Z\\d][A-Z\\d.-]*)";

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function splitMarkerTokens(raw: string | undefined, fallback: string): { keywords: string[]; hashtags: string[] } {
	const parsed = (raw ?? "")
		.split(",")
		.map((token) => token.trim())
		.filter((token) => token.length > 0);
	const tokens = parsed.length > 0 ? parsed : [fallback];
	const keywords: string[] = [];
	const hashtags: string[] = [];

	for (const token of tokens) {
		if (token.startsWith("#")) {
			hashtags.push(token);
		} else {
			keywords.push(token);
		}
	}

	return { keywords, hashtags };
}

function stripDateFromText(text: string): { cleaned: string; date?: string } {
	const dateMatch = text.match(ISO_DATE_RE);
	if (!dateMatch || !dateMatch[1]) {
		return { cleaned: text.trim() };
	}

	const date = dateMatch[1];
	const cleaned = text
		.replace(new RegExp(`\\(\\s*${escapeRegExp(date)}\\s*\\)`, "g"), " ")
		.replace(new RegExp(`\\b${escapeRegExp(date)}\\b`, "g"), " ")
		.replace(/\s+/g, " ")
		.trim();
	return { cleaned, date };
}

function extractSceneContextAndDate(
	rawRemainder: string,
	parseSceneDates: boolean
): { context: string; date?: string } {
	let working = rawRemainder.trim();
	let date: string | undefined;

	if (parseSceneDates) {
		const stripped = stripDateFromText(working);
		working = stripped.cleaned;
		date = stripped.date;
	}

	const italicMatch = working.match(/\*([^*]*)\*/);
	if (italicMatch) {
		const context = italicMatch[1]?.trim() || "Scene";
		return { context, date };
	}

	const cleanedContext = working.replace(/^[—:-]+\s*/, "").trim();
	return {
		context: cleanedContext || "Scene",
		date,
	};
}

/**
 * Match a session heading line against standard or custom user-configured rules.
 */
export function parseSessionHeaderLine(
	line: string,
	options?: ParserOptions
): ParsedSessionHeader | null {
	const trimmed = line.trim();
	if (!options?.enableCustomSessionSceneRules) {
		const sessionMatch = trimmed.match(/^##\s+Session\s+(\d+)(.*)$/);
		if (!sessionMatch || !sessionMatch[1]) return null;
		const sessionNum = parseInt(sessionMatch[1], 10);
		const sessionExtra = sessionMatch[2] || "";
		return {
			number: sessionNum,
			title: sessionExtra.trim() || `Session ${sessionNum}`,
		};
	}

	const { keywords, hashtags } = splitMarkerTokens(options.customSessionPattern, "Session");

	for (const kw of keywords) {
		const kwRe = new RegExp(
			`^##\\s+${escapeRegExp(kw)}(?=$|\\s|[—:-])(?:\\s+(\\d+))?(?:\\s*[—:-]?\\s*(.*))?$`,
			"i"
		);
		const match = trimmed.match(kwRe);
		if (match) {
			const parsedNum = match[1] ? parseInt(match[1], 10) : undefined;
			const extra = match[2] ?? "";
			const { cleaned, date } = stripDateFromText(extra);
			const cleanTitle = cleaned || (parsedNum !== undefined ? `${kw} ${parsedNum}` : kw);
			return {
				number: parsedNum,
				title: cleanTitle,
				date,
			};
		}
	}

	for (const ht of hashtags) {
		const escapedTag = escapeRegExp(ht);
		const headingTagRe = new RegExp(`^##\\s+(?:(.*?)\\s+)?${escapedTag}(?=\\s|$)(.*)$`, "i");
		const lineTagRe = new RegExp(`^${escapedTag}(?=\\s|$)(.*)$`, "i");
		const match = trimmed.match(headingTagRe) ?? trimmed.match(lineTagRe);
		if (match) {
			const combinedExtra = `${match[1] ?? ""} ${match[2] ?? ""}`.trim();
			const { cleaned, date } = stripDateFromText(combinedExtra);
			const numMatch = cleaned.match(/^(?:Session\s+)?(\d+)\b(.*)$/i);
			const parsedNum = numMatch && numMatch[1] ? parseInt(numMatch[1], 10) : undefined;
			const titleText = (numMatch ? numMatch[2] : cleaned)?.trim() || date || ht;
			return {
				number: parsedNum,
				title: titleText,
				date,
			};
		}
	}

	return null;
}

/**
 * Match a scene heading line against standard or custom user-configured rules.
 */
export function parseSceneHeaderLine(
	line: string,
	options?: ParserOptions
): ParsedSceneHeader | null {
	const trimmed = line.trim();
	const parseDates = Boolean(options?.parseSceneDates);

	const richRe = new RegExp(`^###\\s+(${STANDARD_SCENE_ID_SOURCE})\\s*\\*([^*]*)\\*(.*)$`);
	const richMatch = trimmed.match(richRe);
	if (richMatch && richMatch[1]) {
		const contextRaw = richMatch[2] ?? "";
		const trailing = richMatch[3] ?? "";
		let date: string | undefined;
		let context = contextRaw.trim();

		if (parseDates) {
			const trailingDate = stripDateFromText(trailing).date;
			if (trailingDate) {
				date = trailingDate;
			} else {
				const contextStripped = stripDateFromText(context);
				if (contextStripped.date) {
					date = contextStripped.date;
					context = contextStripped.cleaned;
				}
			}
		}

		return {
			number: richMatch[1],
			context: context || "Scene",
			date,
		};
	}

	const simpleRe = new RegExp(`^###\\s+(${STANDARD_SCENE_ID_SOURCE})(?:\\s+(.*))?$`);
	const simpleMatch = trimmed.match(simpleRe);
	if (simpleMatch && simpleMatch[1]) {
		const { context, date } = extractSceneContextAndDate(simpleMatch[2] ?? "", parseDates);
		return {
			number: simpleMatch[1],
			context,
			date,
		};
	}

	if (!options?.enableCustomSessionSceneRules) {
		return null;
	}

	const { keywords, hashtags } = splitMarkerTokens(options.customScenePattern, "Scene");

	for (const kw of keywords) {
		const kwRe = new RegExp(`^###\\s+${escapeRegExp(kw)}(?=\\s|$)(.*)$`, "i");
		const match = trimmed.match(kwRe);
		if (match) {
			let remainder = (match[1] ?? "").trim();
			let sceneNumber: string | undefined;

			const idMatch = remainder.match(/^([A-Za-z]*\d+(?:\.\d+|[a-z]+)?)(?=\s|$)(.*)$/);
			if (idMatch && idMatch[1] && !ISO_DATE_RE.test(idMatch[1])) {
				const idToken = idMatch[1];
				sceneNumber = /^(?:T\d+-)?S\d+/i.test(idToken) ? idToken : `${kw} ${idToken}`;
				remainder = (idMatch[2] ?? "").trim();
			}

			const { context, date } = extractSceneContextAndDate(remainder, parseDates);
			return {
				number: sceneNumber,
				context,
				date,
			};
		}
	}

	for (const ht of hashtags) {
		const escapedTag = escapeRegExp(ht);
		const headingTagRe = new RegExp(`^###\\s+(?:(.*?)\\s+)?${escapedTag}(?=\\s|$)(.*)$`, "i");
		const lineTagRe = new RegExp(`^${escapedTag}(?=\\s|$)(.*)$`, "i");
		const match = trimmed.match(headingTagRe) ?? trimmed.match(lineTagRe);
		if (match) {
			let remainder = `${match[1] ?? ""} ${match[2] ?? ""}`.trim();
			let sceneNumber: string | undefined;
			const idMatch = remainder.match(new RegExp(`^(${STANDARD_SCENE_ID_SOURCE})(?=\\s|$)(.*)$`));
			if (idMatch && idMatch[1] && !ISO_DATE_RE.test(idMatch[1])) {
				sceneNumber = idMatch[1];
				remainder = (idMatch[2] ?? "").trim();
			}
			const { context, date } = extractSceneContextAndDate(remainder, parseDates);
			return {
				number: sceneNumber,
				context,
				date,
			};
		}
	}

	return null;
}

export interface ParsedItem {
	name: string;
	quantity: string;
	properties: string[];
	mentions: number[];
	firstMention: number;
	lastMention: number;
	slotParent?: string;
	isContainer: boolean;
	slotNumber?: number;
	slotState?: "empty" | "occupied" | "item";
	owner?: string;
	where?: string;
	depleted?: boolean;
	charges?: {
		current: number;
		max: number;
	};
}

export interface ParsedWealth {
	currencies: Map<string, string>; // name -> quantity (e.g., "Gold" -> "45")
	line: number;
}

export interface ParsedSession {
	number: number;
	title: string;
	line: number;
	date?: string;
	scenes: ParsedScene[];
}

export interface ParsedCombatant {
	name: string;
	type: "pc" | "foe" | "ally";
	stats: string[];
	line: number;
}

export interface ParsedCombatEncounter {
	id: string; // encounter start line
	startLine: number;
	endLine?: number;
	currentRound: number;
	combatants: Map<string, ParsedCombatant>;
	isClosed: boolean;
}

export interface ParsedElements {
	npcs: Map<string, ParsedEntity>;
	locations: Map<string, ParsedEntity>;
	threads: Map<string, ParsedThread>;
	pcs: Map<string, ParsedEntity>;
	rooms: Map<string, ParsedRoom>;
	inventory: Map<string, ParsedItem>;
	wealth: Map<string, string>; // Legacy flattened/current wealth state
	wealthByOwner: Map<string, Map<string, string>>; // Owner -> currency -> amount ("" = legacy ownerless)
	progress: ParsedProgress[];
	events: ParsedEventDeclaration[];
	sessions: ParsedSession[];
	combat: ParsedCombatEncounter[];
}

/**
 * Blank out lines outside ```lonelog / ```partylog fences while preserving line
 * numbers for editor navigation. Used when global notation is disabled.
 */
function scopeContentToLonelogBlocks(content: string): string {
	const lines = content.split("\n");
	let inBlock = false;

	return lines.map((line) => {
		const trimmed = line.trimStart();
		if (!inBlock && /^`{3,}(?:lonelog|partylog)(?:\s|$)/.test(trimmed)) {
			inBlock = true;
			return "";
		}
		if (inBlock && /^`{3,}\s*$/.test(trimmed)) {
			inBlock = false;
			return "";
		}
		return inBlock ? line : "";
	}).join("\n");
}

export class NotationParser {
	private static cache: {
		content: string;
		optionsKey: string;
		result: ParsedElements;
	} | null = null;

	/**
	 * Build a deterministic cache key for parser options so calls with
	 * different settings never reuse each other's cached results.
	 */
	private static getOptionsCacheKey(options?: ParserOptions): string {
		if (!options) return "";
		const customSessionScene = Boolean(options.enableCustomSessionSceneRules);
		const parseSceneDates = Boolean(options.parseSceneDates);
		const npcArchiving = Boolean(options.enableNpcArchiving);
		const globalNotation = options.enableGlobalNotation;

		if (!customSessionScene && !parseSceneDates && !npcArchiving && globalNotation === undefined) {
			return "";
		}

		return JSON.stringify([
			customSessionScene,
			customSessionScene ? (options.customSessionPattern ?? "") : "",
			customSessionScene ? (options.customScenePattern ?? "") : "",
			parseSceneDates,
			npcArchiving,
			npcArchiving ? (options.npcArchiveTags ?? "") : "",
			globalNotation ?? null,
		]);
	}

	/**
	 * Parse all Lonelog notation elements from content
	 * Results are cached based on content hash and parser options
	 */
	static parse(content: string, options?: ParserOptions): ParsedElements {
		const optionsKey = this.getOptionsCacheKey(options);

		// Check cache
		if (this.cache && this.cache.content === content && this.cache.optionsKey === optionsKey) {
			return this.cache.result;
		}

		const scopedContent = options?.enableGlobalNotation === false
			? scopeContentToLonelogBlocks(content)
			: content;

		const npcs = this.parseNPCs(scopedContent, options);
		const locations = this.parseLocations(scopedContent);
		const sessions = this.parseSessions(scopedContent, options);
		const events = this.parseEvents(scopedContent, sessions);
		const threads = this.parseThreads(scopedContent);
		const pcs = this.parsePCs(scopedContent);
		const rooms = this.parseRooms(scopedContent);
		const progress = this.parseProgress(scopedContent);
		const combat = this.parseCombatEncounters(scopedContent);
		const inventory = this.parseInventory(scopedContent);
		const parsedWealth = parseWealthTags(scopedContent);
		const wealth = parsedWealth.wealth;
		const wealthByOwner = parsedWealth.wealthByOwner;

		const result: ParsedElements = {
			npcs, locations, events, threads, pcs, rooms, progress, sessions, combat, inventory, wealth, wealthByOwner
		};

		// Update cache
		this.cache = { content, optionsKey, result };

		return result;
	}

	/**
	 * Clear the parser cache (call when document changes)
	 */
	static clearCache(): void {
		this.cache = null;
	}

	/**
	 * Find the combat encounter enclosing a given 0-based editor line, if any.
	 */
	static getCombatEncounterAtLine(
		encounters: ParsedCombatEncounter[],
		line: number
	): ParsedCombatEncounter | null {
		for (const encounter of encounters) {
			if (
				line >= encounter.startLine &&
				(encounter.endLine === undefined || line <= encounter.endLine)
			) {
				return encounter;
			}
		}
		return null;
	}

	/**
	 * Parse NPC tags: [N:Name|tag1|tag2]
	 */
	private static parseNPCs(
		content: string,
		options?: ParserOptions
	): Map<string, ParsedEntity> {
		const npcRegex = /\[#?N:([^\]|]+)(\|([^\]]*))?\]/g;
		const npcs = new Map<string, ParsedEntity>();

		let match;
		while ((match = npcRegex.exec(content)) !== null) {
			if (!match[1]) continue;
			if (match[0]?.startsWith("[#")) continue;
			this.parseEntity(match, content, npcs);
		}

		if (options?.enableNpcArchiving) {
			const archiveTags = this.parseArchiveTagSet(options.npcArchiveTags);
			npcs.forEach((npc) => {
				if (this.isEntityArchived(npc.tags, archiveTags)) {
					npc.archived = true;
				}
			});
		}

		return npcs;
	}

	private static parseArchiveTagSet(rawTags?: string): Set<string> {
		const parsed = (rawTags ?? "")
			.split(",")
			.map((tag) => tag.trim().toLowerCase())
			.filter((tag) => tag.length > 0);
		if (parsed.length > 0) {
			return new Set(parsed);
		}
		return new Set(["dead", "archived", "retired"]);
	}

	private static isEntityArchived(tags: string[], archiveTags: Set<string>): boolean {
		return tags.some((tag) => {
			const normalized = tag.trim().toLowerCase();
			return archiveTags.has(normalized) || archiveTags.has(this.getEntityTagKey(tag));
		});
	}

	/**
	 * Parse location tags: [L:Name|tag1|tag2]
	 */
	private static parseLocations(
		content: string
	): Map<string, ParsedEntity> {
		const locationRegex = /\[#?L:([^\]|]+)(\|([^\]]*))?\]/g;
		const locations = new Map<string, ParsedEntity>();

		let match;
		while ((match = locationRegex.exec(content)) !== null) {
			if (!match[1]) continue;
			if (match[0]?.startsWith("[#")) continue;
			this.parseEntity(match, content, locations);
		}

		return locations;
	}

	/**
	 * Parse event declarations [E:Name] and resolve references [#E:Name].
	 * Each declaration is independent. References resolve to the nearest
	 * preceding declaration with the same name. Legacy event clocks
	 * [E:Name X/Y] remain progress elements, not events.
	 */
	private static parseEvents(
		content: string,
		sessions: ParsedSession[]
	): ParsedEventDeclaration[] {
		const lines = content.split("\n");
		const events: ParsedEventDeclaration[] = [];
		const latestDeclarations = new Map<string, ParsedEventDeclaration>();
		const eventRegex = /\[#?E:[^\]]+\]/g;

		let sessionIndex = 0;
		let sceneIndex = 0;
		let currentSession: ParsedSession | undefined;
		let currentScene: ParsedScene | undefined;

		lines.forEach((line, lineIndex) => {
			while (true) {
				const nextSession = sessions[sessionIndex];
				if (!nextSession || nextSession.line > lineIndex) break;
				currentSession = nextSession;
				currentScene = undefined;
				sceneIndex = 0;
				sessionIndex++;
			}

			if (currentSession) {
				while (true) {
					const nextScene = currentSession.scenes[sceneIndex];
					if (!nextScene || nextScene.line > lineIndex) break;
					currentScene = nextScene;
					sceneIndex++;
				}
			}

			let match: RegExpExecArray | null;
			while ((match = eventRegex.exec(line)) !== null) {
				const rawTag = match[0];
				if (parseProgressTag(rawTag)) continue;

				let expression;
				try {
					expression = parseTagForReading(rawTag);
				} catch {
					continue;
				}

				const name = expression.name;
				if (!name) continue;

				if (expression.reference) {
					const declaration = latestDeclarations.get(name);
					if (declaration) {
						declaration.references.push({
							line: lineIndex,
							sceneNumber: currentScene?.number,
						});
					}
					continue;
				}

				const declaration: ParsedEventDeclaration = {
					name,
					line: lineIndex,
					references: [],
					sessionNumber: currentSession?.number,
					sceneNumber: currentScene?.number,
					sceneContext: currentScene?.context,
				};
				events.push(declaration);
				latestDeclarations.set(name, declaration);
			}
			eventRegex.lastIndex = 0;
		});

		return events;
	}

	/**
	 * Parse thread tags: [Thread:Name|state]
	 */
	private static parseThreads(content: string): Map<string, ParsedThread> {
		const threadRegex = /\[#?Thread:([^\]|]+)(\|([^\]]*))?\]/g;
		const threads = new Map<string, ParsedThread>();

		let match;
		while ((match = threadRegex.exec(content)) !== null) {
			if (!match[1]) continue;

			let expression;
			try {
				expression = parseTagForReading(match[0]);
			} catch {
				continue;
			}

			const name = expression.name;
			const lineNum = this.getLineNumber(content, match.index);

			if (expression.reference) {
				const existing = threads.get(name);
				if (existing) {
					existing.mentions.push(lineNum);
					existing.lastMention = lineNum;
				}
				continue;
			}

			if (threads.has(name)) {
				const existing = threads.get(name)!;
				existing.mentions.push(lineNum);
				existing.lastMention = lineNum;
				existing.state = applyThreadOperations(
					existing.state,
					expression.operations
				);
			} else {
				threads.set(name, {
					name,
					state: applyThreadOperations("", expression.operations),
					mentions: [lineNum],
					firstMention: lineNum,
					lastMention: lineNum,
				});
			}
		}

		return threads;
	}

	/**
	 * Parse Room tags: [R:ID|status|desc|exits] or [#R:ID]
	 */
	private static parseRooms(content: string): Map<string, ParsedRoom> {
		const roomRegex = /\[#?R:([^\]|]+)(\|([^\]]*))?\]/g;
		const rooms = new Map<string, ParsedRoom>();

		let match;
		while ((match = roomRegex.exec(content)) !== null) {
			if (!match[1]) continue;
			if (match[0]?.startsWith("[#")) continue;
			const id = match[1].trim();
			const partsStr = match[3] || "";
			const parts = partsStr.split("|").map(p => p.trim());

			const statusPart = parts[0] || "";
			const description = parts[1] || undefined;
			const exitsStr = parts[2] || "";

			// Handle status (including +prefix for adding)
			let newStatuses = statusPart.split(",").map(s => s.trim()).filter(s => s);

			const lineNum = this.getLineNumber(content, match.index);

			if (rooms.has(id)) {
				const existing = rooms.get(id)!;
				existing.mentions.push(lineNum);
				existing.lastMention = lineNum;

				// Update status
				if (statusPart.startsWith("+")) {
					// Additive status
					const toAdd = statusPart.substring(1).split(",").map(s => s.trim()).filter(s => s);
					toAdd.forEach(s => {
						if (!existing.status.includes(s)) existing.status.push(s);
					});
				} else if (newStatuses.length > 0) {
					// Replace status
					existing.status = newStatuses;
				}

				if (description) existing.description = description;

				// Handle exits
				if (exitsStr.startsWith("exits ")) {
					const exits = exitsStr.replace("exits ", "").split(",").map(e => e.trim()).filter(e => e);
					exits.forEach(e => {
						if (!existing.exits.includes(e)) existing.exits.push(e);
					});
				}
			} else {
				// Create new room
				const exits = exitsStr.startsWith("exits ")
					? exitsStr.replace("exits ", "").split(",").map(e => e.trim()).filter(e => e)
					: [];

				rooms.set(id, {
					id,
					status: newStatuses,
					description,
					exits,
					mentions: [lineNum],
					firstMention: lineNum,
					lastMention: lineNum
				});
			}
		}

		return rooms;
	}

	/**
	 * Parse PC tags: [PC:Name|tag1|tag2]
	 */
	private static parsePCs(content: string): Map<string, ParsedEntity> {
		const pcRegex = /\[#?PC:([^\]|]+)(\|([^\]]*))?\]/g;
		const pcs = new Map<string, ParsedEntity>();

		let match;
		while ((match = pcRegex.exec(content)) !== null) {
			if (!match[1]) continue;
			if (match[0]?.startsWith("[#")) continue;
			this.parseEntity(match, content, pcs);

		}

		return pcs;
	}

	/**
	 * Parse progress elements: clocks, tracks, timers
	 */
	private static parseProgress(content: string): ParsedProgress[] {
		const progress = new Map<string, ParsedProgress>();
		const progressRegex = /\[(#?)(?:E|Clock|Track|Timer):([^\]]+)\]/g;
		let match: RegExpExecArray | null;

		while ((match = progressRegex.exec(content)) !== null) {
			const parsed = parseProgressTag(match[0]);
			if (!parsed) continue;

			const key = `${parsed.type}:${parsed.name}`;
			const previous = progress.get(key);
			const line = this.getLineNumber(content, match.index);

			if (parsed.operation.kind === "delta") {
				if (!previous) continue;

				let current = previous.current + parsed.operation.amount;
				if (parsed.type === "timer") current = Math.max(0, current);

				progress.set(key, {
					...previous,
					current,
					line,
				});
				continue;
			}

			const max = parsed.operation.max
				?? (parsed.type === "track" ? previous?.max : undefined);

			progress.set(key, {
				type: parsed.type,
				name: parsed.name,
				current: parsed.operation.current,
				max,
				line,
			});
		}

		return Array.from(progress.values());
	}

	/**
	 * Parse Inventory tags: [Inv:Item|×count|props].
	 * Legacy forms ([Inv:Torch-1], positional quantities) are normalized for
	 * reading only; canonical values are classified by shape.
	 */
	private static parseInventory(content: string): Map<string, ParsedItem> {
		const invRegex = /\[#?Inv:[^\]]*\]/g;
		const inventory = new Map<string, ParsedItem>();

		let match;
		while ((match = invRegex.exec(content)) !== null) {
			const rawTag = match[0];
			if (!rawTag || rawTag.startsWith("[#")) continue;

			const lineNum = this.getLineNumber(content, match.index);
			const innerMatch = /^\[Inv:([\s\S]*)\]$/.exec(rawTag);
			if (!innerMatch?.[1]) continue;
			const payload = innerMatch[1];
			const firstPipe = payload.indexOf("|");
			const rawName = (firstPipe === -1 ? payload : payload.slice(0, firstPipe)).trim();
			const detailsPart = firstPipe === -1 ? "" : payload.slice(firstPipe + 1);
			const parts = detailsPart.split("|").map((part) => part.trim());

			const firstPart = parts[0]?.trim() ?? "";
			const startsWithCanonicalCount = /^(?:×|x)\s*(?:\d+|[+-]\d+)$/i.test(firstPart)
				|| /^(?:×|x)?\d+\s*(?:>|→)\s*(?:×|x)?\d+$/.test(firstPart);

			// Preserve historical slot/container behavior for old logs, but never
			// intercept canonical tags whose first value is a count.
			if (!startsWithCanonicalCount && this.parseInventorySlot(inventory, rawName, parts, lineNum)) continue;

			const reading = parseInventoryTag(rawTag);
			if (!reading || reading.reference) continue;
			const name = reading.name;

			let existing = inventory.get(name);
			if (!existing) {
				existing = {
					name,
					quantity: "",
					properties: [],
					mentions: [],
					firstMention: lineNum,
					lastMention: lineNum,
					isContainer: false,
				};
				inventory.set(name, existing);
			}

			const state = {
				quantity: existing.quantity,
				properties: existing.properties,
			};
			if (!applyInventoryTag(state, reading)) continue;

			existing.quantity = state.quantity;
			existing.properties = state.properties;
			existing.mentions.push(lineNum);
			existing.lastMention = lineNum;
			this.syncInventoryDerivedFields(existing);
		}

		this.reconcileSlotStates(inventory);
		return inventory;
	}

	private static syncInventoryDerivedFields(item: ParsedItem): void {
		const owner = getInventoryCategoryValue(item.properties, "owner");
		const where = getInventoryCategoryValue(item.properties, "where");
		item.owner = owner;
		item.where = where;
		item.depleted = hasInventoryProperty(item.properties, "depleted");
		item.charges = getInventoryCharges(item.properties);
		if (item.slotParent && item.slotParent !== where) {
			delete item.slotParent;
		}
	}

	private static reconcileSlotStates(inventory: Map<string, ParsedItem>): void {
		const childrenByContainer = new Map<string, Set<string>>();
		inventory.forEach((item) => {
			if (item.isContainer) return;
			const targets = new Set<string>();
			if (item.slotParent) targets.add(item.slotParent);
			if (item.where) targets.add(item.where);
			targets.forEach((target) => {
				if (target === item.name) return;
				const children = childrenByContainer.get(target) ?? new Set<string>();
				children.add(item.name);
				childrenByContainer.set(target, children);
			});
		});

		inventory.forEach((item) => {
			if (!item.isContainer) return;
			const childCount = childrenByContainer.get(item.name)?.size ?? 0;
			if (childCount > 0) {
				item.slotState = "item";
			} else if (item.slotState === "item") {
				item.slotState = "empty";
			}
		});
	}

	/**
	 * Handle slot-based inventory notation.
	 * Returns true if the tag was handled as a slot, false otherwise.
	 *
	 * Supports freeform slot/container names ending in a number or range:
	 *   [Inv:Hueco 1|Short Sword]        — freeform slot with a unique item
	 *   [Inv:Hueco 2|Shield|cracked]     — slot item with properties
	 *   [Inv:Hueco 3|Torch×3]            — slot item with legacy inline count
	 *   [Inv:Hueco 4|Potion|×2|d4]       — slot item with canonical count
	 *   [Inv:Hueco 5|Rope 50ft]          — descriptive item name
	 *   [Inv:Hueco 6|empty]              — explicit empty slot
	 *   [Inv:Hueco 7|occupied]           — explicitly occupied slot
	 *   [Inv:Hueco 6-10|empty]           — expanded empty slot range
	 *   [Inv:Backpack 1|Torch×6]         — legacy container with sub-items
	 *   [Inv:Backpack 1|+Pickaxe]        — legacy add item to container
	 *   [Inv:Backpack 1|-Pickaxe]        — legacy remove item from container
	 *   [Inv:Backpack 1|Pickaxe->Shovel] — legacy replace item in container
	 */
	private static parseInventorySlot(
		inventory: Map<string, ParsedItem>,
		name: string,
		parts: string[],
		lineNum: number
	): boolean {
		const slotRange = this.parseSlotName(name);
		if (!slotRange || !parts[0]) return false;

		const firstPart = parts[0].trim();
		const lowerFirst = firstPart.toLowerCase();
		const slotState: "empty" | "occupied" | "item" | null =
			lowerFirst === "empty" || lowerFirst === "depleted"
				? "empty"
				: lowerFirst === "occupied"
					? "occupied"
					: null;

		if (slotRange.end > slotRange.start) {
			// Ranges are only expanded for slot states (empty/occupied).
			if (!slotState) return false;
			for (let n = slotRange.start; n <= slotRange.end; n++) {
				this.upsertSlotContainer(
					inventory,
					`${slotRange.prefix} ${n}`,
					[],
					lineNum,
					slotState,
					n
				);
			}
			return true;
		}

		const slotName = `${slotRange.prefix} ${slotRange.start}`;
		const slotNumber = slotRange.start;

		if (slotState) {
			this.upsertSlotContainer(inventory, slotName, [], lineNum, slotState, slotNumber);
			return true;
		}

		const slotMultiplierRe = /^[A-Za-z].+?\s*×\s*\d+/;
		const isSlotMultiplier = slotMultiplierRe.test(firstPart);

		const isSlotUnique =
			!isSlotMultiplier &&
			!firstPart.match(/^\d/) &&
			!firstPart.startsWith("+") &&
			!firstPart.startsWith("-") &&
			!firstPart.includes("->") &&
			!firstPart.includes("→");

		const isSlotMutation =
			!isSlotMultiplier &&
			!isSlotUnique &&
			!firstPart.match(/^\d/) &&
			slotState === null;

		if (isSlotMultiplier) {
			this.upsertSlotContainer(inventory, slotName, parts.slice(1), lineNum, "item", slotNumber);
			const subItemRe = /([^,×]+?)\s*×\s*(\d+)/g;
			let sub;
			while ((sub = subItemRe.exec(firstPart)) !== null) {
				if (!sub[1] || !sub[2]) continue;
				const subName = sub[1].trim();
				const subQty = sub[2];
				if (inventory.has(subName)) {
					const existing = inventory.get(subName)!;
					existing.mentions.push(lineNum);
					existing.lastMention = lineNum;
					existing.quantity = subQty;
					this.linkItemToSlot(existing, slotName);
				} else {
					const item: ParsedItem = {
						name: subName,
						quantity: subQty,
						properties: parts.slice(1).filter(p => p),
						mentions: [lineNum],
						firstMention: lineNum,
						lastMention: lineNum,
						slotParent: slotName,
						isContainer: false,
					};
					this.linkItemToSlot(item, slotName);
					inventory.set(subName, item);
					this.syncInventoryDerivedFields(item);
				}
			}
			return true;
		}

		if (isSlotUnique) {
			this.upsertSlotContainer(inventory, slotName, [], lineNum, "item", slotNumber);
			const itemName = firstPart;
			const itemProps = parts.slice(1).filter(p => p);
			let explicitQuantity: string | undefined;
			if (itemProps.length > 0 && itemProps[0]) {
				const countMatch = /^(?:×|x)\s*(\d+)$/i.exec(itemProps[0].trim());
				if (countMatch?.[1] !== undefined) {
					explicitQuantity = countMatch[1];
					itemProps.shift();
				}
			}

			if (!inventory.has(itemName)) {
				const item: ParsedItem = {
					name: itemName,
					quantity: explicitQuantity ?? "1",
					properties: itemProps,
					mentions: [lineNum],
					firstMention: lineNum,
					lastMention: lineNum,
					slotParent: slotName,
					isContainer: false,
				};
				this.linkItemToSlot(item, slotName);
				inventory.set(itemName, item);
				this.syncInventoryDerivedFields(item);
			} else {
				const existing = inventory.get(itemName)!;
				existing.mentions.push(lineNum);
				existing.lastMention = lineNum;
				if (explicitQuantity !== undefined) existing.quantity = explicitQuantity;
				this.linkItemToSlot(existing, slotName);
				this.syncInventoryDerivedFields(existing);
			}
			return true;
		}

		if (isSlotMutation) {
			const mutation = firstPart;
			if (mutation.startsWith("+")) {
				const itemName = mutation.slice(1).trim();
				if (!inventory.has(itemName)) {
					const item: ParsedItem = {
						name: itemName,
						quantity: "1",
						properties: parts.slice(1).filter(p => p),
						mentions: [lineNum],
						firstMention: lineNum,
						lastMention: lineNum,
						slotParent: slotName,
						isContainer: false,
					};
					this.linkItemToSlot(item, slotName);
					inventory.set(itemName, item);
					this.syncInventoryDerivedFields(item);
				}
			} else if (mutation.startsWith("-")) {
				const itemName = mutation.slice(1).trim();
				inventory.delete(itemName);
			} else if (mutation.includes("->") || mutation.includes("→")) {
				const [from, to] = mutation.replace(/→/g, "->").split("->").map(s => s.trim());
				if (from && to && inventory.has(from)) {
					const existing = inventory.get(from)!;
					inventory.delete(from);
					const nextItem: ParsedItem = {
						...existing,
						name: to,
						mentions: [...existing.mentions, lineNum],
						lastMention: lineNum,
					};
					this.linkItemToSlot(nextItem, slotName);
					inventory.set(to, nextItem);
					this.syncInventoryDerivedFields(nextItem);
				}
			}
			return true;
		}

		return false;
	}

	private static parseSlotName(name: string): { prefix: string; start: number; end: number } | null {
		const match = /^(.+?)\s+(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(name.trim());
		if (!match?.[1] || match[2] === undefined) return null;

		const start = parseInt(match[2], 10);
		const end = match[3] !== undefined ? parseInt(match[3], 10) : start;
		if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;

		return { prefix: match[1].trim(), start, end };
	}

	private static linkItemToSlot(item: ParsedItem, slotName: string): void {
		item.slotParent = slotName;
		item.properties = applyTagOperations(item.properties, [
			{ kind: "category-set", category: "where", values: [slotName] },
		]);
		item.where = slotName;
	}

	private static upsertSlotContainer(
		inventory: Map<string, ParsedItem>,
		name: string,
		properties: string[],
		lineNum: number,
		slotState?: "empty" | "occupied" | "item",
		slotNumber?: number
	): void {
		if (!inventory.has(name)) {
			const slot: ParsedItem = {
				name,
				quantity: "",
				properties,
				mentions: [lineNum],
				firstMention: lineNum,
				lastMention: lineNum,
				isContainer: true,
				slotState,
				slotNumber,
			};
			inventory.set(name, slot);
		} else {
			const existing = inventory.get(name)!;
			existing.mentions.push(lineNum);
			existing.lastMention = lineNum;
			existing.isContainer = true;
			if (slotState !== undefined) existing.slotState = slotState;
			if (slotNumber !== undefined) existing.slotNumber = slotNumber;
			this.syncInventoryDerivedFields(existing);
		}
	}

	/**
	 * Parse sessions and scenes: ## Session X, ### S1 (plus optional custom rules)
	 */
	private static parseSessions(content: string, options?: ParserOptions): ParsedSession[] {
		const lines = content.split("\n");
		const sessions: ParsedSession[] = [];
		let currentSession: ParsedSession | null = null;
		let maxSessionNumber = 0;

		lines.forEach((line, index) => {
			const sessionHeader = parseSessionHeaderLine(line, options);
			if (sessionHeader) {
				if (currentSession) {
					sessions.push(currentSession);
				}

				const sessionNumber = sessionHeader.number ?? maxSessionNumber + 1;
				maxSessionNumber = Math.max(maxSessionNumber, sessionNumber);

				currentSession = {
					number: sessionNumber,
					title: sessionHeader.title,
					line: index,
					date: sessionHeader.date,
					scenes: [],
				};

				// Extract date from following metadata line(s) if not already found inline
				if (!currentSession.date && index + 1 < lines.length) {
					const maxLookahead = options?.enableCustomSessionSceneRules ? Math.min(index + 4, lines.length) : index + 2;
					for (let look = index + 1; look < maxLookahead; look++) {
						const metaLine = lines[look];
						if (!metaLine || metaLine.trim() === "" || metaLine.trim().startsWith("#")) {
							break;
						}
						const explicitDate = metaLine.match(/Date:\s*(\d{4}-\d{2}-\d{2})/i);
						if (explicitDate && explicitDate[1]) {
							currentSession.date = explicitDate[1];
							break;
						}
						if (options?.enableCustomSessionSceneRules) {
							const isoMatch = metaLine.match(ISO_DATE_RE);
							if (isoMatch && isoMatch[1]) {
								currentSession.date = isoMatch[1];
								break;
							}
						}
					}
				}
				return;
			}

			if (!currentSession) return;

			const sceneHeader = parseSceneHeaderLine(line, options);
			if (sceneHeader) {
				const sceneNumber = sceneHeader.number ?? `S${currentSession.scenes.length + 1}`;
				currentSession.scenes.push({
					number: sceneNumber,
					context: sceneHeader.context,
					line: index,
					date: sceneHeader.date,
				});
			}
		});

		// Don't forget the last session
		if (currentSession) {
			sessions.push(currentSession);
		}

		return sessions;
	}

	/**
	 * Parse combat encounters: [COMBAT], [/COMBAT], Rd#, [F:], [PC:]
	 */
	private static parseCombatEncounters(content: string): ParsedCombatEncounter[] {
		const lines = content.split("\n");
		const encounters: ParsedCombatEncounter[] = [];
		let currentEncounter: ParsedCombatEncounter | null = null;

		lines.forEach((line, index) => {

			// Detect Combat start or block start
			// Supports both [COMBAT] on its own or ### scene header [COMBAT]
			const combatStartMatch = line.match(/\[COMBAT\]/i);
			if (combatStartMatch) {
				// If already in an encounter, close the previous one
				if (currentEncounter) {
					currentEncounter.endLine = index - 1;
					currentEncounter.isClosed = true;
					encounters.push(currentEncounter);
				}

				currentEncounter = {
					id: `combat-${index}`,
					startLine: index,
					currentRound: 1,
					combatants: new Map<string, ParsedCombatant>(),
					isClosed: false,
				};
				return;
			}

			// Detect Combat end
			if (line.match(/\[\/COMBAT\]/i) && currentEncounter) {
				currentEncounter.endLine = index;
				currentEncounter.isClosed = true;
				encounters.push(currentEncounter);
				currentEncounter = null;
				return;
			}

			// If in a combat block, parse rounds and combatants
			if (currentEncounter) {
				// Round markers: Rd1, Rd2
				const roundMatch = line.match(/^\s*Rd(\d+)\b/i);
				if (roundMatch && roundMatch[1]) {
					currentEncounter.currentRound = parseInt(roundMatch[1]);
				}

				// Combatant tags: [F:...] and [PC:...]
				// We'll scan the whole line for multiple tags
				const tagRegex = /\[(PC|N|F):([^\]|]+)(?:\|([^\]]*))?\]/gi;
				let m;
				while ((m = tagRegex.exec(line)) !== null) {
					if (!m[1] || !m[2]) continue;
					const tag = m[1].toUpperCase();
					const type: "pc" | "foe" | "ally" = tag === "PC" ? "pc" : tag === "N" ? "ally" : "foe";
					const name = m[2].trim();
					const statsStr = m[3] || "";
					const stats = statsStr.split("|").map(s => s.trim()).filter(s => s);

					// In combat, we care about the LATEST stats for a name in this encounter
					currentEncounter.combatants.set(name, {
						name,
						type,
						stats,
						line: index
					});
				}

				// Also detect if a new scene/session starts, which closes header-level combat
				if (line.match(/^#{2,3}\s+/) && currentEncounter.startLine !== index) {
					currentEncounter.endLine = index - 1;
					currentEncounter.isClosed = true;
					encounters.push(currentEncounter);
					currentEncounter = null;
				}
			}
		});

		if (currentEncounter) {
			encounters.push(currentEncounter);
		}

		return encounters;
	}

	private static parseEntity(match: RegExpExecArray, content: string, entity: Map<string, ParsedEntity>) {
		if (!match[1]) return;

		let expression;
		try {
			expression = parseTagForReading(match[0]);
		} catch {
			return;
		}
		if (expression.reference) return;

		const name = expression.name;

		// Find line number
		const lineNum = this.getLineNumber(content, match.index);

		if (entity.has(name)) {
			// Update existing entry
			const existing = entity.get(name)!;
			existing.mentions.push(lineNum);
			existing.lastMention = lineNum;
			existing.tags = applyTagOperations(
				existing.tags,
				expression.operations
			);
		} else {
			// Create new entry
			entity.set(name, {
				name,
				tags: applyTagOperations([], expression.operations),
				mentions: [lineNum],
				firstMention: lineNum,
				lastMention: lineNum,
			});
		}
	}

	private static getEntityTagKey(tag: string): string {
		const trimmedTag = tag.trim();
		const colonIndex = trimmedTag.indexOf(":");
		if (colonIndex !== -1) {
			return trimmedTag.slice(0, colonIndex).trim().toLowerCase();
		}

		const withoutTrailingValue = trimmedTag.replace(
			/\s+[-+]?\d+(?:\.\d+)?(?:\s*\/\s*[-+]?\d+(?:\.\d+)?)?$/,
			""
		).trim();

		return (withoutTrailingValue || trimmedTag).toLowerCase();
	}

	/**
	 * Get line number from character index
	 */
	private static getLineNumber(content: string, index: number): number {
		const upToIndex = content.substring(0, index);
		return upToIndex.split("\n").length - 1;
	}

	/**
	 * Get all entity names for auto-completion
	 */
	static getAllNames(
		parsedElements: ParsedElements,
		type: "npc" | "location" | "thread" | "pc"
	): string[] {
		switch (type) {
			case "npc":
				return Array.from(parsedElements.npcs.keys());
			case "location":
				return Array.from(parsedElements.locations.keys());
			case "thread":
				return Array.from(parsedElements.threads.keys());
			case "pc":
				return Array.from(parsedElements.pcs.keys());
			default:
				return [];
		}
	}

	/**
	 * Get suggestions for a specific entity name
	 */
	static getSuggestions(
		parsedElements: ParsedElements,
		type: "npc" | "location" | "thread" | "pc",
		query: string
	): string[] {
		const names = this.getAllNames(parsedElements, type);
		const lowerQuery = query.toLowerCase();

		// Filter by query and sort by relevance
		return names
			.filter((name) => name.toLowerCase().includes(lowerQuery))
			.sort((a, b) => {
				// Exact matches first
				const aExact = a.toLowerCase() === lowerQuery;
				const bExact = b.toLowerCase() === lowerQuery;
				if (aExact && !bExact) return -1;
				if (!aExact && bExact) return 1;

				// Starts with query next
				const aStarts = a.toLowerCase().startsWith(lowerQuery);
				const bStarts = b.toLowerCase().startsWith(lowerQuery);
				if (aStarts && !bStarts) return -1;
				if (!aStarts && bStarts) return 1;

				// Alphabetical
				return a.localeCompare(b);
			});
	}
}
