import { NotationParser } from "../src/utils/parser";
import { tokenizeLine } from "../src/utils/lonelog-tokenizer";
import { parseWargamingContent } from "../src/utils/wargaming-syntax";
import { createLonelogApi } from "../src/api";

describe("Solo Wargaming Add-on v1.1.0", () => {
	beforeEach(() => {
		NotationParser.clearCache();
	});

	test("tracks unit fields across updates using exact names", () => {
		const content = [
			"[Unit:Rifles|×12|Morale 8|status:Fresh|size:full|formation:Line]",
			"[Unit:Rifles|×10|status:Steady|formation:Square]",
			"[Unit:Rifles|Morale 7|size:half strength]",
		].join("\n");
		const result = NotationParser.parse(content);
		const unit = result.units.get("Rifles");

		expect(unit?.count).toBe(10);
		expect(unit?.status).toBe("Steady");
		expect(unit?.formation).toBe("Square");
		expect(unit?.size).toBe("half strength");
		expect(unit?.tags).toContain("Morale 7");
		expect(unit?.tags).toContain("×10");
		expect(unit?.mentions).toHaveLength(3);
	});

	test("keeps exact unit names without aliasing", () => {
		const content = [
			"[Unit:Summoner Prime|Armor CT22/RT18|status:Fresh]",
			"[Unit:Summoner|Heat+1]",
			"[Unit:Atlas AS7-D|×4|Morale 8]",
			"[Unit:Atlas|Heat 0]",
		].join("\n");
		const result = parseWargamingContent(content);

		expect(result.units.has("Summoner Prime")).toBe(true);
		expect(result.units.has("Summoner")).toBe(true);
		expect(result.units.get("Summoner Prime")?.armor).toBe("Armor CT22/RT18");
		expect(result.units.get("Summoner")?.tags).toContain("Heat 1");
		expect(result.units.get("Atlas AS7-D")?.count).toBe(4);
		expect(result.units.get("Atlas")?.tags).toContain("Heat 0");
	});

	test("parses free-form unit fields and preserves custom categories", () => {
		const content = [
			"[Unit:Orc Mob|size:depleted|Morale 5|status:broken|Pilot: Grukk (G3/P4)|damage:Critical|custom-field anything]",
			"[Unit:Swordsmen|×3|Exp 1|WS+1|status:Fresh]",
		].join("\n");
		const result = parseWargamingContent(content);
		const orc = result.units.get("Orc Mob");
		const swordsmen = result.units.get("Swordsmen");

		expect(orc?.size).toBe("depleted");
		expect(orc?.status).toBe("broken");
		expect(orc?.tags).toEqual(expect.arrayContaining([
			"size:depleted",
			"Pilot:Grukk (G3/P4)",
			"damage:Critical",
			"custom-field anything",
		]));
		expect(swordsmen?.tags).toEqual(expect.arrayContaining(["×3", "Exp 1", "WS 1", "status:Fresh"]));
	});

	test("updates location armor and scalar armor transitions", () => {
		const content = [
			"[Unit:Atlas AS7-D|Armor CT30/RT25/LT25|Heat 0|status:Fresh]",
			"[Unit:Atlas AS7-D|Armor CT30>22/RT25/LT25|Heat+7]",
			"[Unit:Atlas AS7-D|Armor CT22>10/RT25/LT25|Heat 0]",
			"[Unit:War Wagon|Armor 12|Move 4|status:Fresh]",
			"[Unit:War Wagon|Armor 12>8|status:Steady]",
		].join("\n");
		const result = parseWargamingContent(content);
		const atlas = result.units.get("Atlas AS7-D");
		const wagon = result.units.get("War Wagon");

		expect(atlas?.armor).toBe("Armor CT10/RT25/LT25");
		expect(atlas?.heat).toBe("Heat 0");
		expect(atlas?.tags.filter((tag) => /^Armor\b/i.test(tag))).toHaveLength(1);
		expect(wagon?.armor).toBe("Armor 8");
		expect(wagon?.status).toBe("Steady");
	});

	test("parses position, size, status and formation category transitions", () => {
		const content = [
			"[Unit:Rifles|pos:road|size:full|status:Fresh|formation:Line]",
			"[Unit:Rifles|pos:road>ridge|size:half>full|status:Fresh>Steady|formation:Line>Square]",
		].join("\n");
		const result = parseWargamingContent(content);
		const unit = result.units.get("Rifles");

		expect(unit?.position).toBe("ridge");
		expect(unit?.size).toBe("full");
		expect(unit?.status).toBe("Steady");
		expect(unit?.formation).toBe("Square");
	});

	test("parses forces with free-form categories and accumulates free tags", () => {
		const content = [
			"[Force:Reiklanders|leader:Captain Streng|units 3|goal:Hold the bridge|status:Active|XP 16]",
			"[Force:Reiklanders|leader:New Leader|status:Reduced|special:Stubborn]",
			"[Force:Jade Falcon|leader:Mechwarrior Roshak|mechs 4|goal:Intercept]",
		].join("\n");
		const result = parseWargamingContent(content);
		const force = result.forces.get("Reiklanders");

		expect(force?.leader).toBe("New Leader");
		expect(force?.status).toBe("Reduced");
		expect(force?.goal).toBe("Hold the bridge");
		expect(force?.strength).toBe("units 3");
		expect(force?.tags).toEqual(expect.arrayContaining(["XP 16", "special:Stubborn"]));
		expect(result.forces.get("Jade Falcon")?.strength).toBe("mechs 4");
	});

	test("parses scenarios with multiple rules and free-text turns", () => {
		const content = [
			"[BATTLE]",
			"[Scenario:Raid on the Mill|goal:Destroy the mill OR steal 2+ supply crates|turns 7|rule:Night fight: shooting -1 TN beyond 12\"|rule:Reinforcements, defender rolls d6 each turn, arrive on 6+]",
			"[Unit:Swordsmen|×3|Morale 7|status:Fresh]",
			"[/BATTLE]",
			"[BATTLE]",
			"[Scenario:The Library|goal:Retrieve 4 treasure tokens|turns unlimited|rule:Snow: -1 Move]",
			"[/BATTLE]",
		].join("\n");
		const result = NotationParser.parse(content);
		const first = result.battles[0]?.scenario;
		const second = result.battles[1]?.scenario;

		expect(first?.name).toBe("Raid on the Mill");
		expect(first?.goal).toBe("Destroy the mill OR steal 2+ supply crates");
		expect(first?.turns).toBe("7");
		expect(first?.rules).toHaveLength(2);
		expect(second?.turns).toBe("unlimited");
		expect(second?.rules).toEqual(["Snow: -1 Move"]);
	});

	test("parses battle turns, phases and turn ranges", () => {
		const content = [
			"[BATTLE]",
			"[Scenario:Skirmish|goal:Hold|turns 6]",
			"[Unit:Warband|×8|Morale 6|status:Fresh]",
			"Tn1",
			"@(Warband) Advance",
			"Tn3 Move:",
			"@(Warband) Move",
			"Tn3 Shoot:",
			"@(Warband) Shoot",
			"[/BATTLE]",
			"[BATTLE]",
			"[Unit:Warband|×8|Morale 6|status:Fresh]",
			"Tn4-6",
			"@ Hold position",
			"[/BATTLE]",
		].join("\n");
		const result = parseWargamingContent(content);
		const phased = result.battles[0];
		const ranged = result.battles[1];

		expect(phased?.currentTurn).toBe(3);
		expect(phased?.phase).toBe("Shoot");
		expect(phased?.turnEnd).toBeUndefined();
		expect(phased?.units.get("Warband")?.count).toBe(8);
		expect(ranged?.currentTurn).toBe(4);
		expect(ranged?.turnEnd).toBe(6);
		expect(ranged?.phase).toBeUndefined();
	});

	test("reads multiline tags and keeps battle and campaign snapshots", () => {
		const content = [
			"[CAMPAIGN]",
			"[Force:Reiklanders|leader:Captain Streng",
			"  | units 3",
			"  | status:Active",
			"]",
			"[Unit:Swordsmen",
			"  | ×3",
			"  | status: Fresh",
			"]",
			"[/CAMPAIGN]",
			"[BATTLE]",
			"[Scenario:Raid",
			"  | goal: Steal the idol",
			"  | turns 5",
			"  | rule: Night: -1 shooting",
			"]",
			"[Unit:Swordsmen|×3|status:Fresh]",
			"Tn1",
			"[/BATTLE]",
		].join("\n");
		const result = NotationParser.parse(content);

		expect(result.campaigns).toHaveLength(1);
		expect(result.campaigns[0]?.forces.get("Reiklanders")?.leader).toBe("Captain Streng");
		expect(result.campaigns[0]?.units.get("Swordsmen")?.count).toBe(3);
		expect(result.battles[0]?.scenario?.name).toBe("Raid");
		expect(result.battles[0]?.scenario?.rules).toEqual(["Night: -1 shooting"]);
		expect(result.battles[0]?.units.get("Swordsmen")?.status).toBe("Fresh");
	});

	test("allows nested personal combat inside a battle without closing it", () => {
		const content = [
			"[BATTLE]",
			"[Scenario:Wyrdstone Hunt|goal:Collect 3 shards|turns 6]",
			"[Unit:Swordsmen|×3|Morale 7|status:Fresh]",
			"[COMBAT]",
			"[F:Skaven Assassin|WS5|HP 4]",
			"Rd1",
			"@ Streng parries",
			"d: WS4 vs WS5 2d6=8 -> Hit",
			"=> [F:Skaven Assassin|HP-1]",
			"[/COMBAT]",
			"Tn3",
			"@ Swordsmen charge",
			"d: Charge 2d6+1=9 vs TN 7 -> Hit",
			"[/BATTLE]",
		].join("\n");
		const result = NotationParser.parse(content);
		const battle = result.battles[0];

		expect(battle?.isClosed).toBe(true);
		expect(battle?.currentTurn).toBe(3);
		expect(battle?.units.get("Swordsmen")?.count).toBe(3);
		expect(result.combat).toHaveLength(1);
		expect(result.combat[0]?.combatants.get("Skaven Assassin")?.stats).toContain("HP 3");
	});

	test("keeps unclosed battle and campaign blocks readable", () => {
		const content = [
			"[CAMPAIGN]",
			"[Force:Warband|leader:Hero|units 1]",
			"[BATTLE]",
			"[Unit:Rifles|×5|status:Fresh]",
		].join("\n");
		const result = parseWargamingContent(content);

		expect(result.campaigns).toHaveLength(1);
		expect(result.campaigns[0]?.isClosed).toBe(false);
		expect(result.battles).toHaveLength(1);
		expect(result.battles[0]?.isClosed).toBe(false);
	});

	test("references for Unit, Force and Scenario never create or mutate state", () => {
		const content = [
			"[Unit:Rifles|×12|status:Fresh]",
			"[Force:Reiklanders|leader:Captain Streng|units 3|status:Active]",
			"[BATTLE]",
			"[Scenario:Raid|goal:Hold|turns 5]",
			"[Unit:Rifles|×12|status:Fresh]",
			"[#Unit:Rifles|×0|status:dead]",
			"[#Force:Reiklanders|leader:Impostor|status:Broken]",
			"[#Force:Unknown|leader:Nobody]",
			"[#Scenario:Raid|goal:Changed|turns 99]",
			"[#Scenario:Unknown|goal:Nope]",
			"[/BATTLE]",
		].join("\n");
		const result = NotationParser.parse(content);

		expect(result.units.get("Rifles")?.count).toBe(12);
		expect(result.units.get("Rifles")?.status).toBe("Fresh");
		expect(result.forces.get("Reiklanders")?.leader).toBe("Captain Streng");
		expect(result.forces.has("Unknown")).toBe(false);
		expect(result.battles[0]?.scenario?.goal).toBe("Hold");
		expect(result.battles[0]?.scenario?.turns).toBe("5");
	});

	test("tokenizes wargaming blocks, turns and tags", () => {
		expect(tokenizeLine("[BATTLE]")[0]?.type).toBe("battle-block");
		expect(tokenizeLine("[/BATTLE]")[0]?.type).toBe("battle-block");
		expect(tokenizeLine("[CAMPAIGN]")[0]?.type).toBe("campaign-block");
		expect(tokenizeLine("Tn3 Move:")[0]?.type).toBe("turn");
		expect(tokenizeLine("Tn4-6")[0]?.type).toBe("turn");

		const unitTokens = tokenizeLine("=> [Unit:Rifles|×10|status:Steady]");
		expect(unitTokens.some((t) => t.type === "unit")).toBe(true);

		const forceTokens = tokenizeLine("[Force:Reiklanders|leader:Captain|units 3]");
		expect(forceTokens.some((t) => t.type === "force")).toBe(true);

		const scenarioTokens = tokenizeLine("[Scenario:Raid|goal:Hold|turns 5]");
		expect(scenarioTokens.some((t) => t.type === "scenario")).toBe(true);

		const refTokens = tokenizeLine("[#Unit:Rifles]");
		expect(refTokens.some((t) => t.type === "unit")).toBe(true);
	});

	test("public API exposes wargaming state and opens the view", async () => {
		const activateView = jest.fn().mockResolvedValue(undefined);
		const api = createLonelogApi({
			app: {
				vault: { read: jest.fn() },
				metadataCache: { getFileCache: jest.fn() },
			} as never,
			settings: { enableWargamingAddon: true } as never,
			activateView,
			showViewSelectorMenu: jest.fn(),
		}).api;

		const content = "[BATTLE]\n[Scenario:Raid|goal:Hold|turns 5]\n[Unit:Rifles|×8|status:Fresh]\nTn2\n[/BATTLE]";
		expect(api.wargaming.isEnabled()).toBe(true);
		expect(api.wargaming.listBattles(content)[0]?.currentTurn).toBe(2);
		expect(api.wargaming.listBattles(content)[0]?.scenario?.name).toBe("Raid");
		expect(api.wargaming.listBattles(content)[0]?.scenario?.turns).toBe("5");
		expect(api.wargaming.listUnits(content)[0]?.count).toBe(8);
		expect(api.wargaming.parseContent(content).units.get("Rifles")?.status).toBe("Fresh");

		await api.wargaming.openView();
		await api.views.openWargaming();
		expect(activateView).toHaveBeenCalledWith("lonelog-wargaming-view");
	});
});
