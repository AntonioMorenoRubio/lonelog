import { isLonelogFenceLine, tokenizeLine, tokenizeLines } from "../src/utils/lonelog-tokenizer";

describe("Tokenizer", () => {
	test("tokenizes compact notation with multiple elements in one line", () => {
		const tokens = tokenizeLine(
			"S1 @Sneak d:4<5 -> F => noise [Clock:Alert 1/6] ?Seen? ->Nb (3) => distracted"
		);
		const types = tokens.map((token) => token.type);

		expect(types).toContain("scene");
		expect(types).toContain("action");
		expect(types).toContain("dice");
		expect(types).toContain("consequence");
		expect(types).toContain("tag");
		expect(types).toContain("question");
		expect(types.filter((type) => type === "result")).toHaveLength(2);
	});

	test("does not treat arrows inside tags or prose as results", () => {
		const tagTokens = tokenizeLine("[N:Guard|alert->unconscious]");
		expect(tagTokens.every((token) => token.type === "tag")).toBe(true);

		const proseTokens = tokenizeLine("He moved -> quickly");
		expect(proseTokens.some((token) => token.type === "result")).toBe(false);
	});

	test("highlights a storyline POV declaration on the scene line", () => {
		const tokens = tokenizeLine("T1-S1 *City archives* @(Jordan)");
		expect(tokens[0]?.type).toBe("scene");
		expect(tokens.some((token) => token.type === "action" && token.text === "@(Jordan)")).toBe(true);

		const headingTokens = tokenizeLine("### T1-S1 *City archives* @(Jordan)");
		expect(headingTokens[0]?.type).toBe("scene");
		expect(headingTokens.some((token) => token.type === "action" && token.text === "@(Jordan)")).toBe(true);
	});

	test("does not treat non-persistent brackets as tags", () => {
		for (const line of ["[Label]", "[Threads]", "[cover]", "[flanking, high ground]"]) {
			expect(tokenizeLine(line).some((token) => token.type === "tag")).toBe(false);
		}
	});

	test("recognizes combat blocks in scene headers, rounds and foe tags", () => {
		const sceneTokens = tokenizeLine("### S5 *Warehouse ambush* [COMBAT]");
		expect(sceneTokens[0]?.type).toBe("scene");
		expect(sceneTokens.some((token) => token.type === "combat-block" && token.text === "[COMBAT]")).toBe(true);

		const rosterTokens = tokenizeLine("Rd3 Roster: [PC:Alex|HP 3] [F:Boss|HP 4]");
		expect(rosterTokens[0]?.type).toBe("round");
		expect(rosterTokens.some((token) => token.type === "foe" && token.text === "[F:Boss|HP 4]")).toBe(true);
	});

	test("recognizes only exact lonelog and partylog code fences", () => {
		expect(isLonelogFenceLine("```lonelog")).toBe(true);
		expect(isLonelogFenceLine("```partylog")).toBe(true);
		expect(isLonelogFenceLine("  ```lonelog ")).toBe(true);
		expect(isLonelogFenceLine("```lonelog-extra")).toBe(false);
		expect(isLonelogFenceLine("```partylog-custom")).toBe(false);
	});

	test("should tokenize Partylog world events", () => {
		const tokens = tokenizeLine("! The ceiling begins to crack");
		expect(tokens[0]?.type).toBe("world-event");
	});

    test("should tokenize table lines", () => {
        const tokens = tokenizeLine("tbl: d100=42 -> Result");
        expect(tokens[0]?.type).toBe("table");
        expect(tokens.some(t => t.type === "dice")).toBe(false); // dice is a subset of table line now
    });

    test("should tokenize generator lines", () => {
        const tokens = tokenizeLine("gen: UNE Motivation -> Power");
        expect(tokens[0]?.type).toBe("generator");
    });

    test("should tokenize meta notes", () => {
        const tokens = tokenizeLine("(note: testing phase 2)");
        expect(tokens[0]?.type).toBe("meta");
    });

    test("should tokenize narrative blocks", () => {
        expect(tokenizeLine("\\---")[0]?.type).toBe("narrative");
        expect(tokenizeLine("---")[0]?.type).toBe("narrative");
        expect(tokenizeLine("---\\\\")[0]?.type).toBe("narrative");
    });

    test("should tokenize dialogue", () => {
        const tokens = tokenizeLine('PC (Alex): "Hello there"');
        expect(tokens[0]?.type).toBe("dialogue");

        const npcTokens = tokenizeLine('N: "Who goes there?"');
        expect(npcTokens[0]?.type).toBe("dialogue");
    });

	test("should keep multiline PC tags highlighted across all lines", () => {
		const tokenLines = tokenizeLines([
			"[PC:Jonah",
			"| trait: friendly, curious",
			"| status: wounded",
			"| stat: HP 8, Stress 2",
			"]",
		]);

		expect(tokenLines).toHaveLength(5);
		expect(tokenLines[0]?.[0]?.type).toBe("tag");
		expect(tokenLines[1]?.[0]?.type).toBe("tag");
		expect(tokenLines[2]?.[0]?.type).toBe("tag");
		expect(tokenLines[3]?.[0]?.type).toBe("tag");
		expect(tokenLines[4]?.[0]?.type).toBe("tag");
		expect(tokenLines[4]?.[0]?.text).toBe("]");
	});

	test("recognizes room tags in scene headers, status blocks and multiline tags", () => {
		const sceneTokens = tokenizeLine("S5 [R:4|status:active] *Storage room*");
		expect(sceneTokens.some((token) => token.type === "room" && token.text === "[R:4|status:active]")).toBe(true);

		const blockTokens = tokenizeLines([
			"[DUNGEON STATUS]",
			"[R:1|status:cleared, looted|entry cave]",
			"[/DUNGEON STATUS]",
		]);
		expect(blockTokens[0]?.[0]?.type).toBe("dungeon-block");
		expect(blockTokens[1]?.some((token) => token.type === "room")).toBe(true);
		expect(blockTokens[2]?.[0]?.type).toBe("dungeon-block");

		const multilineTokens = tokenizeLines([
			"[R:4",
			"| status: active",
			"| storage room",
			"| exits: S R2, E R5",
			"]",
		]);
		for (const lineTokens of multilineTokens) {
			expect(lineTokens.some((token) => token.type === "room")).toBe(true);
		}
	});

	test("should preserve existing generator and consequence highlighting", () => {
		const tokenLines = tokenizeLines([
			"gen: NPC",
			"| Name: d%=48, 29 -> Hirsham Cortina",
			"| Role: d%=6 -> Bandit",
			"| Descriptor: d%=9 -> Clever",
			"| Goal: d%=50 -> Rebel against power",
			"=> [N:Hirsham Cortina|Clever bandit|Wants to invade Highwatch]",
		]);

		expect(tokenLines[0]?.[0]?.type).toBe("generator");
		expect(tokenLines[1]?.some((token) => token.type === "result")).toBe(true);
		expect(tokenLines[5]?.[0]?.type).toBe("consequence");
		expect(tokenLines[5]?.some((token) => token.type === "tag")).toBe(true);
	});

	test("should tokenize mixed Partylog lines inside a block-like sequence", () => {
		const tokenLines = tokenizeLines([
			"@(Kael) Sneak past the guard",
			"d(Kael): Stealth d20+5=8 vs DC 14 -> Fail",
			"=> Kicks a bottle. Guard turns!",
			"! Guard draws his blade and advances",
		]);

		expect(tokenLines[0]?.[0]?.type).toBe("action");
		expect(tokenLines[1]?.[0]?.type).toBe("dice");
		expect(tokenLines[1]?.some((token) => token.type === "result")).toBe(true);
		expect(tokenLines[2]?.[0]?.type).toBe("consequence");
		expect(tokenLines[3]?.[0]?.type).toBe("world-event");
	});

	test("should highlight Partylog-specific bracket tags", () => {
		const tokenLines = tokenizeLines([
			"[Party:Gold 150|Rations 10|Wagon:intact]",
			"[Faction:City Watch|tier:2|standing:neutral]",
			"[Goal:Escort the Prince to Northport|Active]",
			"[Quest:The Sunstone Conspiracy|Main]",
			"[Loot: Ancient Silver Ring | unassigned]",
			"[Advance:Kael|Rogue 6|+Expertise]",
			"[OOC: Break | 15 mins]",
		]);

		tokenLines.forEach((line) => {
			expect(line[0]?.type).toBe("tag");
		});
	});

	test("should tokenize custom session and scene markers when custom rules are enabled", () => {
		const lines = [
			"## 2026-12-01 #session",
			"### #scene *Multi-day scene*",
		];

		const defaultTokens = tokenizeLines(lines);
		expect(defaultTokens[0]?.[0]?.type).toBe("text");
		expect(defaultTokens[1]?.[0]?.type).toBe("text");

		const customTokens = tokenizeLines(lines, {
			enableCustomSessionSceneRules: true,
			customSessionPattern: "Session, #session",
			customScenePattern: "Scene, #scene",
		});
		expect(customTokens[0]?.[0]?.type).toBe("header");
		expect(customTokens[1]?.[0]?.type).toBe("scene");
	});
});
