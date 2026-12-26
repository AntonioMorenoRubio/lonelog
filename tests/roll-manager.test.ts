import { AdvancedDiceRoller } from '../src/utils/advanced-dice-roller';
import { DiceRoller } from '../src/utils/dice-roller';
import { RollManager } from '../src/utils/roll-manager';
import { TableResolver } from '../src/utils/table-resolver';

describe('roll context and tables', () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	test('roll context before dice does not add modifiers', () => {
		const random = jest.spyOn(Math, 'random').mockReturnValue(0);

		const standard = DiceRoller.roll('Stealth +[cover] -[injured] d6');
		expect(standard?.modifier).toBe(0);
		expect(standard?.rolls).toEqual([1]);
		expect(standard?.total).toBe(1);

		const advanced = AdvancedDiceRoller.roll('+[cover] -[injured] 2d20kh1');
		expect(advanced).not.toBeNull();
		expect(advanced?.total).toBe(1);

		random.mockReturnValue(0.9999);
		const highRoll = AdvancedDiceRoller.roll('+[flanking] 2d20kh1');
		expect(highRoll?.total).toBeLessThanOrEqual(20);
	});

	test('reads both tbl: and legacy gen: table definitions', () => {
		const tables = TableResolver.parseTables(`
tbl: Weather [Clear, Fog]
gen: Forest (d6)
  1-2: Nothing
  3-6: Tracks
`);

		expect(tables.get('weather')?.entries.map((entry) => entry.text)).toEqual(['Clear', 'Fog']);
		expect(tables.get('forest')?.entries).toEqual([
			{ min: 1, max: 2, text: 'Nothing' },
			{ min: 3, max: 6, text: 'Tracks' },
		]);
	});

	test('resolves tbl: and legacy gen: results through the roll manager', () => {
		jest.spyOn(Math, 'random').mockReturnValue(0);
		const settings = {
			enableDiceNotationAddon: false,
			diceDetailMode: false,
			diceHighLabel: 'High',
			showDiceHigh: true,
			diceLowLabel: 'Low',
			showDiceLow: true,
		} as never;
		const tables = TableResolver.parseTables('tbl: Loot [Sword, Shield]');

		const canonical = RollManager.processLine('tbl: Loot d2 -> Shield', settings, tables);
		expect(canonical).toBe('tbl: Loot d2=1 -> Sword');

		const legacy = RollManager.processLine('gen: Loot d2 -> Shield', settings, tables);
		expect(legacy).toBe('gen: Loot d2=1 -> Sword');
	});

	test('preserves comparison target text after rolling', () => {
		jest.spyOn(Math, 'random').mockReturnValue(0);
		const settings = {
			enableDiceNotationAddon: false,
			diceDetailMode: false,
			diceHighLabel: 'High',
			showDiceHigh: true,
			diceLowLabel: 'Low',
			showDiceLow: true,
		} as never;
		const line = 'd: Stealth +[cover] -[injured] d6=3 vs TN 4 -> Fail';
		const result = RollManager.processLine(line, settings, new Map());
		expect(result).toBe('d: Stealth +[cover] -[injured] d6=1 vs TN 4 -> Fail');
	});

	test('keeps legacy after-dice context and its modifier', () => {
		jest.spyOn(Math, 'random').mockReturnValue(0.8);
		const settings = {
			enableDiceNotationAddon: false,
			diceDetailMode: false,
			diceHighLabel: 'High',
			showDiceHigh: true,
			diceLowLabel: 'Low',
			showDiceLow: true,
		} as never;
		const line = 'd: Stealth d6 [cover] -1 -> Success';
		const result = RollManager.processLine(line, settings, new Map());
		expect(result).toBe('d: Stealth d6 [cover] -1=4 -> Success');
	});

	test('does not treat advanced keep/drop markers as plain modifiers when the addon is disabled', () => {
		const settings = {
			enableDiceNotationAddon: false,
			diceDetailMode: false,
			diceHighLabel: 'High',
			showDiceHigh: true,
			diceLowLabel: 'Low',
			showDiceLow: true,
		} as never;
		const line = 'd: Attack +[flanking] 2d20kh1=25 -> Hit';
		expect(DiceRoller.roll('2d20kh1')).toBeNull();
		expect(RollManager.processLine(line, settings, new Map())).toBe(line);
	});

	test('rolls advanced keep/drop notation when the dice addon is enabled', () => {
		jest.spyOn(Math, 'random').mockReturnValue(0.9999);
		const settings = {
			enableDiceNotationAddon: true,
			diceDetailMode: false,
			diceHighLabel: 'High',
			showDiceHigh: true,
			diceLowLabel: 'Low',
			showDiceLow: true,
		} as never;
		const line = 'd: Attack +[flanking] 2d20kh1=20 -> Hit';
		const result = RollManager.processLine(line, settings, new Map());
		expect(result).toContain('2d20kh1=20');
		expect(result).toContain('-> Hit');
	});

	test('rolls a tbl: line with an explicit die even without an outcome arrow', () => {
		jest.spyOn(Math, 'random').mockReturnValue(0);
		const settings = {
			enableDiceNotationAddon: false,
			diceDetailMode: false,
			diceHighLabel: 'High',
			showDiceHigh: true,
			diceLowLabel: 'Low',
			showDiceLow: true,
		} as never;

		expect(RollManager.processLine('tbl: Loot 1d100', settings, new Map())).toBe(
			'tbl: Loot 1d100=1'
		);

		const tables = TableResolver.parseTables('tbl: Loot [Sword, Shield]');
		expect(RollManager.processLine('tbl: Loot 1d2', settings, tables)).toBe(
			'tbl: Loot 1d2=1 -> Sword'
		);
	});

	test('table and generator definitions are not rolled as results', () => {
		const settings = { enableDiceNotationAddon: false } as never;
		const table = 'tbl: Forest Encounter (d6)';
		const generator = 'gen: Random NPC';

		expect(RollManager.processLine(table, settings, new Map())).toBe(table);
		expect(RollManager.processLine(generator, settings, new Map())).toBe(generator);
		expect(RollManager.isGeneratorHeaderLine(generator)).toBe(true);
		expect(RollManager.isGeneratorHeaderLine('gen: Loot d2=1 -> Sword')).toBe(false);
		expect(RollManager.isGeneratorHeaderLine('gen: Loot [Sword, Shield]')).toBe(false);
	});

	test('leaves table results without a roll unchanged', () => {
		const settings = { enableDiceNotationAddon: false } as never;
		const line = 'tbl: Loot -> A broken sword';
		expect(RollManager.processLine(line, settings, new Map())).toBe(line);
	});
});
