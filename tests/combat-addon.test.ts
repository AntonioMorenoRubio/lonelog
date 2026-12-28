import { NotationParser } from '../src/utils/parser';
import {
	applyCombatantTag,
	parseCombatantTag,
	parseCombatContent,
	parseCombatRoundLine,
	scanCombatTagLine,
} from '../src/utils/combat-syntax';
import { RollManager } from '../src/utils/roll-manager';

describe('Combat Add-on 1.2.0', () => {
	beforeEach(() => {
		NotationParser.clearCache();
	});

	test('parses standalone blocks, scene-header blocks and explicit closes', () => {
		const content = [
			'### S5 *Warehouse ambush* [COMBAT]',
			'[F:Thug A|HP 6|pos:Close]',
			'Rd1',
			'@ Strike',
			'd: Attack d20+4=16 vs AC 12 -> Hit',
			'[/COMBAT]',
			'',
			'[COMBAT]',
			'[F:Orc|HP 10]',
			'[/COMBAT]',
		].join('\n');

		const parsed = NotationParser.parse(content);
		expect(parsed.combat).toHaveLength(2);
		expect(parsed.combat[0]?.startLine).toBe(0);
		expect(parsed.combat[0]?.isClosed).toBe(true);
		expect(parsed.combat[0]?.combatants.get('Thug A')?.stats).toEqual(['HP 6', 'pos:Close']);
		expect(parsed.combat[1]?.isClosed).toBe(true);
		expect(parsed.combat[1]?.combatants.get('Orc')?.stats).toEqual(['HP 10']);
	});

	test('tolerates legacy unclosed blocks at a heading or a new combat marker', () => {
		const content = [
			'[COMBAT]',
			'[F:Goblin|HP 6]',
			'### S2 *Next scene*',
			'[COMBAT]',
			'[F:Orc|HP 8]',
		].join('\n');

		const parsed = NotationParser.parse(content);
		expect(parsed.combat).toHaveLength(2);
		expect(parsed.combat[0]?.isClosed).toBe(true);
		expect(parsed.combat[0]?.endLine).toBe(1);
		expect(parsed.combat[1]?.isClosed).toBe(false);
	});

	test('tracks rounds locally per encounter and parses indented markers and rosters', () => {
		const content = [
			'[COMBAT]',
			'[F:Thug A|HP 6|pos:Close]',
			'  Rd1',
			'    [F:Thug A|HP-5|staggered]',
			'  Rd2',
			'  Rd3 Roster: [PC:Alex|HP 3] [F:Thug A|HP 1|pos:Far]',
			'[/COMBAT]',
			'[COMBAT]',
			'Rd2',
			'[/COMBAT]',
		].join('\n');

		const parsed = NotationParser.parse(content);
		expect(parsed.combat[0]?.currentRound).toBe(3);
		expect(parsed.combat[0]?.combatants.get('Thug A')?.stats).toEqual(['HP 1', 'pos:Far', 'staggered']);
		expect(parsed.combat[0]?.combatants.get('Alex')?.type).toBe('pc');
		expect(parsed.combat[1]?.currentRound).toBe(2);
		expect(parseCombatRoundLine('Rd3 Roster: [PC:Alex|HP 3]')).toEqual({ round: 3, isRoster: true });
		expect(parseCombatRoundLine('Rd1 (init: Captain 18, Alex 15)')).toEqual({ round: 1, isRoster: false });
	});

	test('accumulates foe stats using the canonical tag engine', () => {
		const content = [
			'[COMBAT]',
			'[F:Thug A|HP 6|AC 12|pos:Close|armed]',
			'[F:Thug A|HP-5]',
			'[F:Thug A|-armed|pos:Far|staggered]',
			'[F:Thug A|staggered>wounded]',
			'[/COMBAT]',
		].join('\n');

		const parsed = NotationParser.parse(content);
		const thug = parsed.combat[0]?.combatants.get('Thug A');
		expect(thug?.stats).toEqual(['HP 1', 'AC 12', 'pos:Far', 'wounded']);
		expect(thug?.line).toBe(4);
	});

	test('supports counts, group stats and keeps entities at zero', () => {
		const content = [
			'[COMBAT]',
			'[F:Goblins|×4|HP 3 each|pos:Close]',
			'[F:Goblins|×-1]',
			'[F:Dock Rat|HP 2|dead]',
			'[F:Dock Rat|×0]',
			'[/COMBAT]',
		].join('\n');

		const parsed = NotationParser.parse(content);
		const goblins = parsed.combat[0]?.combatants.get('Goblins');
		expect(goblins?.stats).toEqual(['×3', 'HP 3 each', 'pos:Close']);
		const rat = parsed.combat[0]?.combatants.get('Dock Rat');
		expect(rat?.stats).toEqual(['HP 2', 'dead', '×0']);
		expect(parsed.combat[0]?.combatants.has('Dock Rat')).toBe(true);
	});

	test('reads multiline combatant tags and tags inside consequences', () => {
		const content = [
			'[COMBAT]',
			'[F:Thug A',
			'  | HP 6',
			'  | pos:Close',
			'  | armed',
			']',
			'=> The blade bites. [F:Thug A|HP-4|wounded]',
			'[/COMBAT]',
		].join('\n');

		const parsed = NotationParser.parse(content);
		expect(parsed.combat[0]?.combatants.get('Thug A')?.stats).toEqual(['HP 2', 'pos:Close', 'armed', 'wounded']);
	});

	test('reads legacy forms without emitting changes and ignores references', () => {
		const content = [
			'[COMBAT]',
			'[F:Bandits×6]',
			'[F:Bandits|HP 6]',
			'[F:Bandits|HP 6->4]',
			'[#F:Bandits]',
			'[/COMBAT]',
		].join('\n');

		const parsed = NotationParser.parse(content);
		const bandits = parsed.combat[0]?.combatants.get('Bandits');
		expect(bandits?.stats).toEqual(['×6', 'HP 4']);
		expect(parsed.combat[0]?.combatants.has('Unknown')).toBe(false);
	});

	test('maps PC and N tags inside combat to PC and ally combatants', () => {
		const content = [
			'[COMBAT]',
			'[PC:Alex|HP 12|pos:Engaged]',
			'[N:Jordan|ally|HP 8|pos:Close]',
			'[PC:Alex|HP-7|zone:Alley]',
			'[/COMBAT]',
		].join('\n');

		const parsed = NotationParser.parse(content);
		expect(parsed.combat[0]?.combatants.get('Alex')?.type).toBe('pc');
		expect(parsed.combat[0]?.combatants.get('Alex')?.stats).toEqual(['HP 5', 'pos:Engaged', 'zone:Alley']);
		expect(parsed.combat[0]?.combatants.get('Jordan')?.type).toBe('ally');
		expect(parsed.combat[0]?.combatants.get('Jordan')?.stats).toEqual(['ally', 'HP 8', 'pos:Close']);
	});

	test('movement brackets update the acting combatant position and roll context does not mutate state', () => {
		const content = [
			'[COMBAT]',
			'[F:Thug A|HP 6|pos:Close]',
			'[PC:Alex|HP 12|pos:Far]',
			'Rd1',
			'@(Thug A) Rushes in [Close>Engaged]',
			'@ Steps closer [Far→Close]',
			'@ Attack',
			'd: +[flanking, high ground] -[staggered] d20+5=18 vs AC 13 -> Hit',
			'd: Damage 1d8=5',
			'[/COMBAT]',
		].join('\n');

		const parsed = NotationParser.parse(content);
		expect(parsed.combat[0]?.combatants.get('Thug A')?.stats).toEqual(['HP 6', 'pos:Engaged']);
		expect(parsed.combat[0]?.combatants.get('Alex')?.stats).toEqual(['HP 12', 'pos:Close']);
		expect(parsed.combat[0]?.combatants.size).toBe(2);
	});

	test('movement updates only the helper in lead/assist and both in joint actions', () => {
		const content = [
			'[COMBAT]',
			'[PC:Alex|HP 12|pos:Far]',
			'[PC:Jordan|HP 8|pos:Far]',
			'[PC:Elara|HP 10|pos:Far]',
			'@(Alex > Jordan) Cover the advance [Far>Close]',
			'@(Jordan+Elara) Joint push [Far>Engaged]',
			'[/COMBAT]',
		].join('\n');

		const parsed = NotationParser.parse(content);
		expect(parsed.combat[0]?.combatants.get('Alex')?.stats).toEqual(['HP 12', 'pos:Close']);
		expect(parsed.combat[0]?.combatants.get('Jordan')?.stats).toEqual(['HP 8', 'pos:Engaged']);
		expect(parsed.combat[0]?.combatants.get('Elara')?.stats).toEqual(['HP 10', 'pos:Engaged']);
	});

	test('exposes combat tag and scanning helpers', () => {
		const reading = parseCombatantTag('[F:Thug A|HP 6|pos:Close]');
		expect(reading).not.toBeNull();
		expect(reading?.name).toBe('Thug A');
		expect(reading?.type).toBe('foe');
		expect(applyCombatantTag([], reading!)).toEqual(['HP 6', 'pos:Close']);

		const scan = scanCombatTagLine('=> [F:Thug A|HP-2] [N:Jordan|HP 8]', null, 4);
		expect(scan.tags).toHaveLength(2);
		expect(scan.state).toBeNull();

		const open = scanCombatTagLine('[F:Thug A', null, 2);
		expect(open.state).not.toBeNull();
		const close = scanCombatTagLine('  | HP 6', open.state, 3);
		expect(close.tags).toHaveLength(0);
		expect(close.state).not.toBeNull();

		const parsed = parseCombatContent('[COMBAT]\n[F:Orc|HP 8]\n[/COMBAT]');
		expect(parsed).toHaveLength(1);
	});

	test('rolls a standalone Damage d: line without requiring an outcome arrow', () => {
		jest.spyOn(Math, 'random').mockReturnValue(0);
		const settings = {
			enableDiceNotationAddon: false,
			diceDetailMode: false,
			diceHighLabel: 'High',
			showDiceHigh: true,
			diceLowLabel: 'Low',
			showDiceLow: true,
		} as never;

		const result = RollManager.processLine('d: Damage 1d8=5', settings, new Map());
		expect(result).toBe('d: Damage 1d8=1');

		const combat = NotationParser.parse(`[COMBAT]\n[F:Thug|HP 6]\n${result}\n[/COMBAT]`);
		expect(combat.combat[0]?.combatants.get('Thug')?.stats).toEqual(['HP 6']);
		jest.restoreAllMocks();
	});
});
