import {
	CardRoller,
} from "../src/utils/card-roller";
import {
	describeCard,
	drawStandardCard,
	drawTarotCard,
	extractCardRequests,
	findCardIdentitySpans,
	parseCardIdentity,
	processCardLine,
} from "../src/utils/card-notation";
import { parseDeckTags, serializeDeckTag } from "../src/utils/deck-syntax";
import { createLonelogApi } from "../src/api";
import { NotationParser } from "../src/utils/parser";
import { tokenizeLine } from "../src/utils/lonelog-tokenizer";

describe("Card Notation Add-on v1.1.0", () => {
	beforeEach(() => {
		NotationParser.clearCache();
	});

	test("parses standard card identities, jokers and color", () => {
		expect(parseCardIdentity("Ah")).toMatchObject({
			kind: "standard",
			rank: "A",
			suit: "h",
			name: "Ace of Hearts",
		});
		expect(parseCardIdentity("10d")?.name).toBe("Ten of Diamonds");
		expect(parseCardIdentity("4d")?.kind).toBe("standard");
		expect(parseCardIdentity("Jkr")?.name).toBe("Joker");
		expect(parseCardIdentity("RJkr")?.name).toBe("Red Joker");
		expect(parseCardIdentity("BJkr")?.name).toBe("Black Joker");
		expect(parseCardIdentity("R")?.name).toBe("Red card");
		expect(parseCardIdentity("B")?.name).toBe("Black card");

		expect(parseCardIdentity("4d6")).toBeNull();
		expect(parseCardIdentity("4D")).toBeNull();
		expect(parseCardIdentity("ah")).toBeNull();
	});

	test("parses tarot major and minor arcana with reversed orientation", () => {
		expect(parseCardIdentity("M0")?.name).toBe("The Fool");
		expect(parseCardIdentity("M16r")).toMatchObject({
			kind: "tarot-major",
			number: 16,
			reversed: true,
			name: "The Tower reversed",
		});
		expect(parseCardIdentity("M21")?.name).toBe("The World");
		expect(parseCardIdentity("M22")).toBeNull();
		expect(parseCardIdentity("M01")).toBeNull();

		expect(parseCardIdentity("ACu")?.name).toBe("Ace of Cups");
		expect(parseCardIdentity("7Wa")?.name).toBe("Seven of Wands");
		expect(parseCardIdentity("PgSw")).toMatchObject({
			kind: "tarot-minor",
			rank: "Pg",
			suit: "Sw",
			reversed: false,
			name: "Page of Swords",
		});
		expect(parseCardIdentity("5Swr")?.name).toBe("Five of Swords reversed");
		expect(parseCardIdentity("7War")?.name).toBe("Seven of Wands reversed");
		expect(parseCardIdentity("M12r")?.name).toBe("The Hanged Man reversed");
		expect(describeCard("KnPe")).toBe("Knight of Pentacles");
	});

	test("generates standard cards deterministically including jokers", () => {
		expect(drawStandardCard(false, () => 0)).toBe("Ah");
		expect(drawStandardCard(true, () => 0)).toBe("Ah // Ace of Hearts");
		expect(drawStandardCard(false, () => 52 / 54)).toBe("RJkr");
		expect(drawStandardCard(false, () => 53 / 54)).toBe("BJkr");
		expect(drawStandardCard(false, () => 52 / 54)).not.toContain("//");
		expect(drawStandardCard(false, () => (53.9) / 54)).toBe("BJkr");
	});

	test("generates tarot cards and reversed orientation deterministically", () => {
		const sequence = (values: number[]) => {
			let index = 0;
			return () => values[Math.min(index++, values.length - 1)] ?? 0;
		};

		expect(drawTarotCard(false, sequence([0, 12 / 22, 0.9]))).toBe("M12");
		expect(drawTarotCard(true, sequence([0, 16 / 22, 0]))).toBe("M16r // The Tower reversed");
		expect(drawTarotCard(false, sequence([0.5, 14 / 56, 0.9]))).toBe("ACu");
		expect(drawTarotCard(false, sequence([0.5, 15 / 56, 0.9]))).toBe("2Cu");
	});

	test("extracts only unresolved card placeholders and ignores oracle results", () => {
		expect(extractCardRequests("tbl: draw").map((r) => r.key)).toEqual(["draw"]);
		expect(extractCardRequests("d: draw").map((r) => r.prefix)).toEqual(["draw"]);
		expect(extractCardRequests("tbl: Past=tarot, Present=tarot")).toHaveLength(2);
		expect(extractCardRequests("gen: draw")).toHaveLength(1);
		expect(extractCardRequests("tbl: draw // Crow's Eye=The Lantern")).toEqual([]);
		expect(extractCardRequests("tbl: draw=Qs")).toEqual([]);
		expect(extractCardRequests("? draw")).toEqual([]);
	});

	test("processes lines canonically and preserves outcomes", () => {
		const random = () => 0;
		expect(processCardLine("tbl: draw", true, random)).toBe("tbl: draw=Ah // Ace of Hearts");
		expect(processCardLine("tbl: draw", false, random)).toBe("tbl: draw=Ah");
		expect(processCardLine("d: draw", false, random)).toBe("d: draw=Ah");
		expect(processCardLine("tbl: draw -> Dark omen", false, random)).toBe("tbl: draw=Ah -> Dark omen");
		expect(processCardLine("gen: draw", false, random)).toBe("tbl: draw=Ah");
		expect(processCardLine("  tbl: draw", false, random)).toBe("  tbl: draw=Ah");
		expect(processCardLine("? draw", false, random)).toBeNull();
		expect(processCardLine("tbl: draw // Crow's Eye=The Lantern", true, random)).toBeNull();
		expect(processCardLine("tbl: draw // Mythic Fate=Exceptional Yes -> Yes, and...", true, random)).toBeNull();
	});

	test("does not interleave inline descriptions in single-line spreads", () => {
		const random = () => 0;
		const result = processCardLine("tbl: Past=tarot, Present=tarot, Future=tarot", true, random);
		expect(result).not.toBeNull();
		expect(result).toContain("tbl:");
		expect(result).not.toContain("//");
		expect(result?.match(/tarot/g)).toBeNull();
		expect(result?.split(", ")).toHaveLength(3);
	});

	test("keeps CardRoller facade compatible", () => {
		const requests = CardRoller.extractCardRequests("tbl: draw");
		expect(requests).toHaveLength(1);
		expect(requests[0]?.original).toBe("draw");
		expect(CardRoller.processLine("tbl: draw", false, () => 0)).toBe("tbl: draw=Ah");
	});

	test("finds card identity spans for highlighting", () => {
		expect(findCardIdentitySpans("tbl: draw=Qs -> Dark omen").map((s) => s.value)).toEqual(["Qs"]);
		expect(findCardIdentitySpans("tbl: draw=M16r // The Tower").map((s) => s.value)).toEqual(["M16r"]);
		expect(findCardIdentitySpans("tbl: Past=8Cu, Present=KWa, Future=ACu").map((s) => s.value))
			.toEqual(["8Cu", "KWa", "ACu"]);
		expect(findCardIdentitySpans("d: draw=Qh vs red -> Yes").map((s) => s.value)).toEqual(["Qh"]);
		expect(findCardIdentitySpans("tbl: draw // Crow's Eye=The Lantern")).toEqual([]);
		expect(findCardIdentitySpans("? draw=8c")).toEqual([]);
	});

	test("tokenizes card identities and Deck tags", () => {
		const cardTokens = tokenizeLine("tbl: draw=M16r -> Collapse");
		expect(cardTokens.some((t) => t.type === "card" && t.text === "M16r")).toBe(true);
		expect(cardTokens.some((t) => t.type === "result")).toBe(true);

		const spreadTokens = tokenizeLine("tbl: Past=8Cu, Present=KWa, Future=ACu");
		expect(spreadTokens.filter((t) => t.type === "card").map((t) => t.text))
			.toEqual(["8Cu", "KWa", "ACu"]);

		const deckTokens = tokenizeLine("[Deck:Main|×52]");
		expect(deckTokens.some((t) => t.type === "deck" && t.text === "[Deck:Main|×52]")).toBe(true);

		const referenceTokens = tokenizeLine("[#Deck:Main]");
		expect(referenceTokens.some((t) => t.type === "deck")).toBe(true);
	});

	test("parses deck state with counts, out list, reset and references", () => {
		const content = [
			"[Deck:Main|×52]",
			"[Deck:Main|×-1|out:+Qs]",
			"[Deck:Main|×-1|out:+M16]",
			"[Deck:Main|×52|out:none]",
			"[Deck:Encounters|×20]",
			"[Deck:Fate|×22]",
			"[#Deck:Main|×0|out:+Ah]",
		].join("\n");
		const decks = parseDeckTags(content);

		expect(decks.get("Main")).toMatchObject({
			count: 52,
			out: [],
			tags: ["×52"],
			firstMention: 0,
			lastMention: 3,
		});
		expect(decks.get("Encounters")?.count).toBe(20);
		expect(decks.get("Fate")?.count).toBe(22);
		expect(decks.has("Unknown")).toBe(false);

		const incremental = parseDeckTags("[Deck:Main|×52]\n[Deck:Main|×-1|out:+Qs]\n[Deck:Main|×-1|out:+M16]");
		expect(incremental.get("Main")?.count).toBe(50);
		expect(incremental.get("Main")?.out).toEqual(["Qs", "M16"]);
	});

	test("hand category on PCs supports set, add, remove and immutable references", () => {
		const content = [
			"[PC:Kael|hand:Ah, Kd, 7c]",
			"[PC:Kael|hand:+Qs]",
			"[PC:Kael|hand:-Ah]",
			"[#PC:Kael|hand:-Kd]",
		].join("\n");
		const result = NotationParser.parse(content);

		expect(result.pcs.get("Kael")?.tags).toContain("hand:Kd, 7c, Qs");
	});

	test("NotationParser exposes deck state and ignores deck references", () => {
		const content = [
			"[Deck:Main|×52|out:Qs]",
			"[#Deck:Main|×0|out:+Ah]",
			"[Deck:Side|×10]",
		].join("\n");
		const result = NotationParser.parse(content);

		expect(result.decks.get("Main")?.count).toBe(52);
		expect(result.decks.get("Main")?.out).toEqual(["Qs"]);
		expect(result.decks.get("Side")?.count).toBe(10);
		expect(serializeDeckTag({ name: "Main", count: 52, out: [] })).toBe("[Deck:Main|×52|out:none]");
	});

	test("public API exposes deck state and canonical mutations", () => {
		const api = createLonelogApi({
			app: {
				vault: { read: jest.fn() },
				metadataCache: { getFileCache: jest.fn() },
			} as never,
			settings: { enableCardAddon: true } as never,
			activateView: jest.fn().mockResolvedValue(undefined),
			showViewSelectorMenu: jest.fn(),
		}).api;

		expect(api.cards.isEnabled()).toBe(true);
		expect(api.cards.serialize.deckTag({ name: "Main", count: 51, out: ["Qs", "M16"] }))
			.toBe("[Deck:Main|×51|out:Qs, M16]");
		expect(api.cards.serialize.cardName("M16r")).toBe("The Tower reversed");
		expect(api.cards.serialize.cardName("not-a-card")).toBeNull();

		const content = "[Deck:Main|×52]\n[Deck:Other|×5]";
		expect(api.cards.getDeck(content, "Main")?.count).toBe(52);
		expect(api.cards.listDecks(content)).toHaveLength(2);
		expect(api.json.lonelog.content("[Deck:Main|×52]").decks[0]?.name).toBe("Main");

		const updated = api.cards.mutate.upsertDeckInContent(content, {
			name: "Main",
			count: 51,
			out: ["Qs"],
		});
		expect(updated.updated).toBe(true);
		expect(updated.content).toContain("[Deck:Main|×51|out:Qs]");
		expect(updated.content).toContain("[Deck:Other|×5]");

		const inserted = api.cards.mutate.upsertDeckInContent(content, { name: "Fate", count: 22 });
		expect(inserted.inserted).toBe(true);
		expect(inserted.content.endsWith("[Deck:Fate|×22]")).toBe(true);
	});

	test("public API opens the deck view", async () => {
		const activateView = jest.fn().mockResolvedValue(undefined);
		const api = createLonelogApi({
			app: {
				vault: { read: jest.fn() },
				metadataCache: { getFileCache: jest.fn() },
			} as never,
			settings: { enableCardAddon: true } as never,
			activateView,
			showViewSelectorMenu: jest.fn(),
		}).api;

		await api.cards.openView();
		await api.views.openDecks();
		expect(activateView).toHaveBeenCalledWith("lonelog-deck-view");
	});
});
