import { NotationParser } from '../src/utils/parser';

describe('Resource Tracking 1.7.0 — inventory and supply', () => {
	beforeEach(() => {
		NotationParser.clearCache();
	});

	test('parses canonical inventory counts and deltas', () => {
		const result = NotationParser.parse(`
			[Inv:Torch|×3]
			[Inv:Torch|×-1]
			[Inv:Arrow|x12]
			[Inv:Arrow|x+3]
			[Inv:Rations|×5→2]
			[Inv:Potion|×1>0]
		`);

		expect(result.inventory.get('Torch')?.quantity).toBe('2');
		expect(result.inventory.get('Arrow')?.quantity).toBe('15');
		expect(result.inventory.get('Rations')?.quantity).toBe('2');
		expect(result.inventory.get('Potion')?.quantity).toBe('0');
		expect(result.inventory.has('Potion')).toBe(true);
	});

	test('updates standalone inventory properties without changing the count', () => {
		const result = NotationParser.parse(`
			[Inv:Short Sword|×1|rusty]
			[Inv:Short Sword|enchanted]
			[Inv:Short Sword|-rusty|sharpened]
			[Inv:Short Sword|sharpened>masterwork]
		`);

		const sword = result.inventory.get('Short Sword');
		expect(sword?.quantity).toBe('1');
		expect(sword?.properties).toEqual(['enchanted', 'masterwork']);
	});

	test('manages contains as a category with replace, add and remove operations', () => {
		const result = NotationParser.parse(`
			[Inv:Adventuring Kit|×1|contains: rope, pitons, torch×2]
			[Inv:Adventuring Kit|contains:+lantern]
			[Inv:Adventuring Kit|contains:-torch×2]
			[Inv:Adventuring Kit|contains: rope, lantern]
		`);

		const kit = result.inventory.get('Adventuring Kit');
		expect(kit?.quantity).toBe('1');
		expect(kit?.properties).toEqual(['contains:rope, lantern']);
	});

	test('tracks where and owner categories separately from count and contains', () => {
		const result = NotationParser.parse(`
			[Inv:Backpack|×1]
			[Inv:Torch|×3|where:Backpack|owner:Party]
			[Inv:Torch|×-1]
			[Inv:Torch|where:carried]
		`);

		const torch = result.inventory.get('Torch');
		expect(torch?.quantity).toBe('2');
		expect(torch?.where).toBe('carried');
		expect(torch?.owner).toBe('Party');
		expect(torch?.properties).toEqual(['where:carried', 'owner:Party']);
	});

	test('handles charges as a bounded N/M property and depleted as a state', () => {
		const result = NotationParser.parse(`
			[Inv:Wand|charges 2/5]
			[Inv:Wand|charges-1]
			[Inv:Oil Flask|depleted]
			[Inv:Flashlight|×1|battery d4]
			[Inv:Flashlight|battery d4→depleted]
		`);

		const wand = result.inventory.get('Wand');
		expect(wand?.charges).toEqual({ current: 1, max: 5 });
		expect(wand?.properties).toContain('charges 1/5');
		expect(wand?.quantity).toBe('');

		const oil = result.inventory.get('Oil Flask');
		expect(oil?.depleted).toBe(true);
		expect(oil?.quantity).toBe('');

		const flashlight = result.inventory.get('Flashlight');
		expect(flashlight?.properties).toEqual(['depleted']);
		expect(flashlight?.depleted).toBe(true);
	});

	test('keeps references immutable for inventory', () => {
		const result = NotationParser.parse(`
			[Inv:Bone Amulet|×1|unknown]
			[#Inv:Bone Amulet|×0|known]
			[#Inv:Unknown|×5]
		`);

		const amulet = result.inventory.get('Bone Amulet');
		expect(amulet?.quantity).toBe('1');
		expect(amulet?.properties).toEqual(['unknown']);
		expect(result.inventory.has('Unknown')).toBe(false);
	});

	test('reads legacy inventory forms without emitting them', () => {
		const result = NotationParser.parse(`
			[Inv:Torch-1]
			[Inv:Rope|2]
			[Inv:Arrow|3→2]
			[Inv:Map to the Ruins]
		`);

		expect(result.inventory.get('Torch')?.quantity).toBe('0');
		expect(result.inventory.get('Rope')?.quantity).toBe('2');
		expect(result.inventory.get('Arrow')?.quantity).toBe('2');
		expect(result.inventory.get('Map to the Ruins')?.quantity).toBe('');
	});

	test('keeps legacy positional quantity and property forms working', () => {
		const result = NotationParser.parse(`
			[Inv:Skeleton Key|3|unique]
			[Inv:Adventuring Kit|1|contains: rope]
		`);

		expect(result.inventory.get('Skeleton Key')?.quantity).toBe('3');
		expect(result.inventory.get('Skeleton Key')?.properties).toEqual(['unique']);
		expect(result.inventory.get('Adventuring Kit')?.quantity).toBe('1');
		expect(result.inventory.get('Adventuring Kit')?.properties).toEqual(['contains:rope']);
	});

	test('scopes state parsing to lonelog/partylog fences when global notation is disabled', () => {
		const content = [
			'[Wealth:Owner|Gold 0]',
			'```lonelog',
			'[Inv:Torch|×2]',
			'```',
			'[Wealth:Outside|Gold 5]',
			'```partylog',
			'[Inv:Rope|×1]',
			'```',
			'```json',
			'[Inv:Ghost|×1]',
			'```',
		].join('\n');

		const scoped = NotationParser.parse(content, { enableGlobalNotation: false });
		expect(scoped.inventory.has('Torch')).toBe(true);
		expect(scoped.inventory.has('Rope')).toBe(true);
		expect(scoped.inventory.has('Ghost')).toBe(false);
		expect(scoped.wealthByOwner.size).toBe(0);
		expect(scoped.inventory.get('Torch')?.lastMention).toBe(2);

		const global = NotationParser.parse(content, { enableGlobalNotation: true });
		expect(global.inventory.has('Torch')).toBe(true);
		expect(global.wealthByOwner.get('Owner')?.get('Gold')).toBe('0');
		expect(global.wealthByOwner.get('Outside')?.get('Gold')).toBe('5');
	});

	test('treats Backpack N with a canonical count as a normal item', () => {
		const content = `
			[Inv:Backpack 1|×1]
			[Inv:Rope|×1|50ft|where:Backpack 1]
			[Inv:Backpack 2|×1]
			[Inv:Rope|×1|50ft|where:Backpack 2]
		`;
		const result = NotationParser.parse(content);

		expect(result.inventory.has('×1')).toBe(false);
		expect(result.inventory.get('Backpack 1')?.quantity).toBe('1');
		expect(result.inventory.get('Backpack 1')?.isContainer).toBe(false);
		expect(result.inventory.get('Backpack 2')?.quantity).toBe('1');
		expect(result.inventory.get('Rope')?.quantity).toBe('1');
		expect(result.inventory.get('Rope')?.where).toBe('Backpack 2');
		expect(result.inventory.get('Rope')?.properties).toEqual(['50ft', 'where:Backpack 2']);
	});

	test('supports usage dice, supply tracks and qualitative supply categories', () => {
		const result = NotationParser.parse(`
			[PC:Kael|Supply 5/5]
			[PC:Kael|Supply 5→4]
			[PC:Kael|Supply+2]
			[PC:Kael|supplies:low]
			[PC:Kael|Torchlight d8]
			[PC:Kael|Torchlight d8→d6]
			[PC:Sable|Aspect:Well-Provisioned]
			[PC:Sable|Aspect:Well-Provisioned→Running Low]
		`);

		expect(result.pcs.get('Kael')?.tags).toEqual([
			'Supply 5/5',
			'supplies:low',
			'Torchlight d6',
		]);
		expect(result.pcs.get('Sable')?.tags).toEqual(['Aspect:Running Low']);
		expect(result.pcs.get('Kael')?.tags).not.toContain('Supply 6/5');
	});
});
