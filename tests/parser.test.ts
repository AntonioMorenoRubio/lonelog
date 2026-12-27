import { NotationParser, partitionArchivedEntities } from '../src/utils/parser';

describe('NotationParser', () => {
	beforeEach(() => {
		NotationParser.clearCache();
	});

	test('parses NPC tags correctly', () => {
		const content = '[N:Jonah|friendly|wounded]';
		const result = NotationParser.parse(content);
		expect(result.npcs.has('Jonah')).toBe(true);
		expect(result.npcs.get('Jonah')?.tags).toEqual(['friendly', 'wounded']);
	});

	test('handles multiple NPC mentions and merges tags', () => {
		const content = `
			[N:Jonah|friendly]
			Some text
			[N:Jonah|wounded]
		`;
		const result = NotationParser.parse(content);
		expect(result.npcs.get('Jonah')?.tags).toContain('friendly');
		expect(result.npcs.get('Jonah')?.tags).toContain('wounded');
		expect(result.npcs.get('Jonah')?.mentions).toHaveLength(2);
	});

	test('preserves existing PC stats when a later mention updates only one field', () => {
		const content = `
			[PC:Primus|HIT 3|GRIT 5|WILL 4]
			=> [PC:Primus|HIT 3|GRIT 5|WILL 4|Fichas Aventura 15]
			[PC:Primus|Fichas Aventura 15]
		`;
		const result = NotationParser.parse(content);
		expect(result.pcs.get('Primus')?.tags).toEqual([
			'HIT 3',
			'GRIT 5',
			'WILL 4',
			'Fichas Aventura 15',
		]);
	});

	test('updates matching PC stat keys without deleting unrelated values', () => {
		const content = `
			[PC:Primus|HIT 3|GRIT 5|WILL 4]
			[PC:Primus|HIT 0]
		`;
		const result = NotationParser.parse(content);
		expect(result.pcs.get('Primus')?.tags).toEqual([
			'HIT 0',
			'GRIT 5',
			'WILL 4',
		]);
	});

	test('parses location tags correctly', () => {
		const content = '[L:Lighthouse|ruined]';
		const result = NotationParser.parse(content);
		expect(result.locations.has('Lighthouse')).toBe(true);
		expect(result.locations.get('Lighthouse')?.tags).toEqual(['ruined']);
	});

	test('parses thread tags and updates state', () => {
		const content = `
			[Thread:Find Sister|Open]
			...
			[Thread:Find Sister|Closed]
		`;
		const result = NotationParser.parse(content);
		expect(result.threads.get('Find Sister')?.state).toBe('Closed');
	});

	test('ignores references when parsing entities and threads', () => {
		const content = `
			[N:Jonah|friendly]
			[#N:Jonah|hostile]
			[#N:Unknown|hostile]
			[Thread:Escape|Open>Closed]
			[#Thread:Escape]
			[#Thread:Unknown|Closed]
		`;
		const result = NotationParser.parse(content);

		expect(result.npcs.get('Jonah')?.tags).toEqual(['friendly']);
		expect(result.npcs.has('Unknown')).toBe(false);
		expect(result.threads.get('Escape')?.state).toBe('Closed');
		expect(result.threads.has('Unknown')).toBe(false);
	});

	test('reads legacy counts in names as count values, not as part of the name', () => {
		const content = `
			[N:Bandits×6]
			[N:Bandits×-2]
			[N:Mercenarios×4|friendly]
		`;
		const result = NotationParser.parse(content);

		expect(result.npcs.has('Bandits×6')).toBe(false);
		expect(result.npcs.get('Bandits')?.tags).toEqual(['×4']);
		expect(result.npcs.get('Mercenarios')?.tags).toEqual(['×4', 'friendly']);
	});

	test('accumulates and removes values on entities', () => {
		const content = `
			[N:Jonah|friendly|injured]
			[N:Jonah|captured|-injured]
			[N:Jonah|friendly>hostile]
		`;
		const result = NotationParser.parse(content);

		expect(result.npcs.get('Jonah')?.tags).toEqual(['hostile', 'captured']);
	});

	test('replaces categories without deleting unrelated tags', () => {
		const content = `
			[N:Guard|status:alert, wounded|trait:brave]
			[N:Guard|status:unconscious]
		`;
		const result = NotationParser.parse(content);

		expect(result.npcs.get('Guard')?.tags).toEqual([
			'status:unconscious',
			'trait:brave',
		]);
	});

	test('adjusts numeric stats and keeps a single thread state without a default', () => {
		const content = `
			[PC:Alex|HP 8]
			[PC:Alex|HP-2|Stress+1]
			[Thread:No State Yet]
		`;
		const result = NotationParser.parse(content);

		expect(result.pcs.get('Alex')?.tags).toEqual(['HP 6', 'Stress 1']);
		expect(result.threads.get('No State Yet')?.state).toBe('');
	});

	test('treats thread legacy restatement as replacing its single state', () => {
		const content = `
			[Thread:Escape|Open]
			[Thread:Escape|Closed]
		`;
		const result = NotationParser.parse(content);

		expect(result.threads.get('Escape')?.state).toBe('Closed');
	});

	test('parses progress elements (clocks, tracks, timers)', () => {
		const content = `
			[E:Alert 2/6]
			[Clock:Ritual 5/12]
			[Track:Investigation 4/10]
			[Timer:Dawn 3]
		`;
		const result = NotationParser.parse(content);

		const clockE = result.progress.find(p => p.type === 'clock' && p.name === 'Alert');
		expect(clockE?.name).toBe('Alert');
		expect(clockE?.current).toBe(2);
		expect(clockE?.max).toBe(6);

		const clockLiteral = result.progress.find(p => p.type === 'clock' && p.name === 'Ritual');
		expect(clockLiteral?.name).toBe('Ritual');
		expect(clockLiteral?.current).toBe(5);
		expect(clockLiteral?.max).toBe(12);

		const track = result.progress.find(p => p.type === 'track');
		expect(track?.name).toBe('Investigation');
		expect(track?.current).toBe(4);
		expect(track?.max).toBe(10);

		const timer = result.progress.find(p => p.type === 'timer');
		expect(timer?.name).toBe('Dawn');
		expect(timer?.current).toBe(3);
	});

	test('inline update syntax uses the -> value as active current', () => {
		const content = `
			[Clock:Ritual 0/6 ->2/6]
			[E:Alert 1/4 ->3/4]
			[Track:Escape 2/8 ->5/8]
			[Timer:Dawn 5 ->3]
		`;
		const result = NotationParser.parse(content);

		const ritual = result.progress.find(p => p.name === 'Ritual');
		expect(ritual?.current).toBe(2);
		expect(ritual?.max).toBe(6);

		const alert = result.progress.find(p => p.name === 'Alert');
		expect(alert?.current).toBe(3);
		expect(alert?.max).toBe(4);

		const escape = result.progress.find(p => p.name === 'Escape');
		expect(escape?.current).toBe(5);
		expect(escape?.max).toBe(8);

		const dawn = result.progress.find(p => p.name === 'Dawn');
		expect(dawn?.current).toBe(3);
	});

	test('tag without -> still parses normally', () => {
		const content = '[Clock:Suspicion 3/6]';
		const result = NotationParser.parse(content);
		const clock = result.progress.find(p => p.name === 'Suspicion');
		expect(clock?.current).toBe(3);
		expect(clock?.max).toBe(6);
	});

	test('ignores track declarations without maximum', () => {
		const content = `
			[Track:Escape 3]
			[Track:Investigation 2/8]
		`;
		const result = NotationParser.parse(content);

		expect(result.progress.filter(p => p.type === 'track')).toEqual([
			expect.objectContaining({
				name: 'Investigation',
				current: 2,
				max: 8,
			}),
		]);
	});

	test('restating a track overwrites its state instead of creating another element', () => {
		const content = `
			[Track:Escape 3/8]
			[Track:Escape 4/8]
			[Track:Escape+1]
		`;
		const result = NotationParser.parse(content);
		const tracks = result.progress.filter(p => p.type === 'track');

		expect(tracks).toHaveLength(1);
		expect(tracks[0]).toEqual(expect.objectContaining({
			name: 'Escape',
			current: 5,
			max: 8,
		}));

		const changedMax = NotationParser.parse('[Track:Escape 3/8]\n[Track:Escape 2/10]');
		const changedTracks = changedMax.progress.filter(p => p.type === 'track');
		expect(changedTracks).toHaveLength(1);
		expect(changedTracks[0]).toEqual(expect.objectContaining({
			name: 'Escape',
			current: 2,
			max: 10,
		}));
	});

	test('parses fractional track progress values', () => {
		const content = `
			[Track:Find Uncle 1.5/10]
			[Track:Bonds 0.25/4]
			[Track:Vow 0.5/10]
		`;
		const result = NotationParser.parse(content);

		const uncle = result.progress.find(p => p.name === 'Find Uncle');
		expect(uncle?.current).toBe(1.5);
		expect(uncle?.max).toBe(10);

		const bonds = result.progress.find(p => p.name === 'Bonds');
		expect(bonds?.current).toBe(0.25);
		expect(bonds?.max).toBe(4);

		const vow = result.progress.find(p => p.name === 'Vow');
		expect(vow?.current).toBe(0.5);
		expect(vow?.max).toBe(10);
	});

	test('fractional track with inline update syntax', () => {
		const content = `
			[Track:Find Uncle 0.5/10 ->1.5/10]
			[Track:Bonds 0/4 ->0.25/4]
		`;
		const result = NotationParser.parse(content);

		const uncle = result.progress.find(p => p.name === 'Find Uncle');
		expect(uncle?.current).toBe(1.5);
		expect(uncle?.max).toBe(10);

		const bonds = result.progress.find(p => p.name === 'Bonds');
		expect(bonds?.current).toBe(0.25);
		expect(bonds?.max).toBe(4);
	});

	test('mixed integer and fractional tracks', () => {
		const content = `
			[Track:Investigation 4/10]
			[Track:Find Uncle 1.5/10]
			[Timer:Dawn 3]
		`;
		const result = NotationParser.parse(content);

		const investigation = result.progress.find(p => p.name === 'Investigation');
		expect(investigation?.current).toBe(4);
		expect(investigation?.max).toBe(10);

		const uncle = result.progress.find(p => p.name === 'Find Uncle');
		expect(uncle?.current).toBe(1.5);
		expect(uncle?.max).toBe(10);

		const dawn = result.progress.find(p => p.name === 'Dawn');
		expect(dawn?.current).toBe(3);
	});

	test('applies clock, track and timer deltas to previous declarations', () => {
		const content = `
			[Clock:Ritual 1/6]
			[Clock:Ritual+2]
			[Clock:Ritual+5]
			[Track:Escape 1.5/8]
			[Track:Escape+0.5]
			[Timer:Dawn 2]
			[Timer:Dawn-5]
		`;
		const result = NotationParser.parse(content);

		const clock = result.progress.find(p => p.name === 'Ritual');
		expect(clock?.current).toBe(8);
		expect(clock?.max).toBe(6);

		const track = result.progress.find(p => p.name === 'Escape');
		expect(track?.current).toBe(2);
		expect(track?.max).toBe(8);

		const timer = result.progress.find(p => p.name === 'Dawn');
		expect(timer?.current).toBe(0);
	});

	test('ignores progress deltas without a previous declaration', () => {
		const content = '[Clock:Missing+1]';
		const result = NotationParser.parse(content);

		expect(result.progress).toEqual([]);
	});

	test('restating a progress element updates it and preserves track capacity', () => {
		const content = `
			[Clock:Suspicion 2/6]
			[Clock:Suspicion 4/6]
			[Track:Escape 1/8]
			[Track:Escape 3/8]
		`;
		const result = NotationParser.parse(content);

		const clock = result.progress.find(p => p.name === 'Suspicion');
		expect(clock?.current).toBe(4);
		expect(clock?.max).toBe(6);

		const track = result.progress.find(p => p.name === 'Escape');
		expect(track?.current).toBe(3);
		expect(track?.max).toBe(8);
	});

	test('ignores progress references and bare events', () => {
		const content = `
			[Clock:Alert 1/6]
			[#Clock:Alert]
			[#Clock:Unknown 3/6]
			[E:Bridge Collapse]
		`;
		const result = NotationParser.parse(content);

		expect(result.progress).toHaveLength(1);
		expect(result.progress[0]?.name).toBe('Alert');
		expect(result.progress[0]?.current).toBe(1);
	});

	test('parses event declarations and links references to the nearest prior declaration', () => {
		const content = `
## Session 1
### S1 *Bridge*
[E:Bridge Collapse]
[E:Duke Assassinated]
[#E:Bridge Collapse]
[E:Bridge Collapse]
[#E:Bridge Collapse]
[#E:Unknown Event]
`;
		const result = NotationParser.parse(content);

		expect(result.events).toHaveLength(3);
		expect(result.events.map((event) => event.name)).toEqual([
			'Bridge Collapse',
			'Duke Assassinated',
			'Bridge Collapse',
		]);
		expect(result.events[0]?.references).toHaveLength(1);
		expect(result.events[1]?.references).toHaveLength(0);
		expect(result.events[2]?.references).toHaveLength(1);
		expect(result.events[0]?.sessionNumber).toBe(1);
		expect(result.events[0]?.sceneNumber).toBe('S1');
	});

	test('keeps legacy E clocks as progress instead of events', () => {
		const content = `
			[E:Alert 2/6]
			[E:Bridge Collapse]
		`;
		const result = NotationParser.parse(content);

		expect(result.progress.find((item) => item.name === 'Alert')?.current).toBe(2);
		expect(result.events.map((event) => event.name)).toEqual(['Bridge Collapse']);
	});

	test('ignores references when parsing rooms, inventory and wealth', () => {
		const content = `
			[R:1|cleared]
			[#R:1|locked]
			[#R:2|cleared]
			[Inv:Torch|3]
			[#Inv:Torch|5]
			[#Inv:Rope|2]
			[Wealth:Kael|Gold 10]
			[#Wealth:Kael|Gold 99]
			[#Wealth:Other|Gold 5]
		`;
		const result = NotationParser.parse(content);

		expect(result.rooms.get('1')?.status).toEqual(['cleared']);
		expect(result.rooms.has('2')).toBe(false);
		expect(result.inventory.get('Torch')?.quantity).toBe('3');
		expect(result.inventory.has('Rope')).toBe(false);
		expect(result.wealth.get('Gold')).toBe('10');
	});

	test('[Inv:Torch|3→2] with unicode arrow updates quantity', () => {
		const content = '[Inv:Torch|3→2]';
		const result = NotationParser.parse(content);
		expect(result.inventory.get('Torch')?.quantity).toBe('2');
	});

	test('[Inv:Torch|3→1] shorthand using unicode arrow', () => {
		const content = `
        [Inv:Torch|3]
        [Inv:Torch|3→1]
    `;
		const result = NotationParser.parse(content);
		expect(result.inventory.get('Torch')?.quantity).toBe('1');
	});

	// ── Slot/Container-based inventory ──────────────────────────────────────────────────
	test('slot container registers without quantity', () => {
		const content = '[Inv:Backpack 1|Torch×6]';
		const result = NotationParser.parse(content);
		const slot = result.inventory.get('Backpack 1');
		expect(slot).toBeDefined();
		expect(slot?.quantity).toBe('');
		expect(slot?.slotParent).toBeUndefined();
	});

	test('slot content registers sub-items with quantity and slotParent', () => {
		const content = '[Inv:Backpack 1|Torch×6]';
		const result = NotationParser.parse(content);
		const torch = result.inventory.get('Torch');
		expect(torch).toBeDefined();
		expect(torch?.quantity).toBe('6');
		expect(torch?.slotParent).toBe('Backpack 1');
	});

	test('delta on slot sub-item resolves correctly', () => {
		const content = `
        [Inv:Backpack 1|Torch×6]
        [Inv:Torch-1]
    `;
		const result = NotationParser.parse(content);
		expect(result.inventory.get('Torch')?.quantity).toBe('5');
	});

	test('multiple slots with multiple sub-items', () => {
		const content = `
        [Inv:Backpack 1|Torch×6]
        [Inv:Backpack 2|Iron Spike×12]
        [Inv:Backpack 3|Iron Rations×7]
        [Inv:Torch-1]
    `;
		const result = NotationParser.parse(content);
		expect(result.inventory.get('Torch')?.quantity).toBe('5');
		expect(result.inventory.get('Iron Spike')?.quantity).toBe('12');
		expect(result.inventory.get('Iron Rations')?.quantity).toBe('7');
		expect(result.inventory.get('Iron Spike')?.slotParent).toBe('Backpack 2');
	});

	test('slot multiplier only accepts ×', () => {
		const content = `
        [Inv:Slot 1|Arrow x 20]
        [Inv:Slot 2|Ration X3]
    `;
		const result = NotationParser.parse(content);
		expect(result.inventory.get('Arrow')).toBeUndefined();
		expect(result.inventory.get('Ration')).toBeUndefined();
	});

	test('plain quantity tag is not treated as slot content', () => {
		const content = '[Inv:Adventuring Kit|1|contains: rope]';
		const result = NotationParser.parse(content);
		const kit = result.inventory.get('Adventuring Kit');
		expect(kit?.quantity).toBe('1');
		expect(kit?.properties).toContain('contains:rope');
		// Must not create a spurious sub-item entry
		expect(result.inventory.has('1')).toBe(false);
	});

	test('[Inv:Slot 1|Short Sword] adds Short Sword with slotParent "Slot 1" and quantity 1', () => {
		const content = '[Inv:Slot 1|Short Sword]';
		const result = NotationParser.parse(content);
		const item = result.inventory.get('Short Sword');
		expect(item).toBeDefined();
		expect(item?.quantity).toBe('1');
		expect(item?.slotParent).toBe('Slot 1');
	});

	test('[Inv:Skeleton Key|unique] — unique is a property, not a quantity or slot item', () => {
		const content = '[Inv:Skeleton Key|unique]';
		const result = NotationParser.parse(content);
		const item = result.inventory.get('Skeleton Key');
		expect(item).toBeDefined();
		expect(item?.quantity).toBe('');
		expect(item?.properties).toContain('unique');
		expect(result.inventory.has('unique')).toBe(false);
	});

	test('[Inv:Map to the Ruins] appears in inventory Map', () => {
		const content = '[Inv:Map to the Ruins]';
		const result = NotationParser.parse(content);
		expect(result.inventory.has('Map to the Ruins')).toBe(true);
	});

	test('isSlotName only applies to names like "Word Number"', () => {
		const content = `
        [Inv:Skeleton Key|unique]
        [Inv:Father's Compass|quest]
        [Inv:Slot 1|Short Sword]
    `;
		const result = NotationParser.parse(content);
		// Skeleton Key & Father's Compass: descriptive properties, not quantities
		expect(result.inventory.get('Skeleton Key')?.quantity).toBe('');
		expect(result.inventory.get('Skeleton Key')?.properties).toContain('unique');
		expect(result.inventory.get("Father's Compass")?.quantity).toBe('');
		expect(result.inventory.get("Father's Compass")?.properties).toContain('quest');
		expect(result.inventory.has('unique')).toBe(false);
		expect(result.inventory.has('quest')).toBe(false);
		// Slot 1 is a slot container
		expect(result.inventory.get('Short Sword')?.slotParent).toBe('Slot 1');
	});

	test('isContainer is true for slots, false for normal items', () => {
		const content = `
        [Inv:Slot 1|Short Sword]
        [Inv:Backpack 1|Torch×6]
        [Inv:Map to the Ruins]
        [Inv:Skeleton Key|unique]
    	`;

		const result = NotationParser.parse(content);
		expect(result.inventory.get('Slot 1')?.isContainer).toBe(true);
		expect(result.inventory.get('Backpack 1')?.isContainer).toBe(true);
		expect(result.inventory.get('Short Sword')?.isContainer).toBe(false);
		expect(result.inventory.get('Torch')?.isContainer).toBe(false);
		expect(result.inventory.get('Map to the Ruins')?.isContainer).toBe(false);
		expect(result.inventory.get('Skeleton Key')?.isContainer).toBe(false);
	});

	test('[Inv:Slot 4|empty] is a container without sub-items', () => {
		const content = '[Inv:Slot 4|empty]';
		const result = NotationParser.parse(content);
		const slot = result.inventory.get('Slot 4');
		expect(slot?.isContainer).toBe(true);
		expect(result.inventory.has('empty')).toBe(false);
	});

	// ── Slot/Container item mutation ─────────────────────────────────────────
	test('[Inv:Backpack 1|+Pickaxe] adds Pickaxe to container without prefix', () => {
		const content = `
        [Inv:Backpack 1|Torch×6]
        [Inv:Backpack 1|+Pickaxe]
    `;
		const result = NotationParser.parse(content);
		expect(result.inventory.has('Pickaxe')).toBe(true);
		expect(result.inventory.get('Pickaxe')?.slotParent).toBe('Backpack 1');
		expect(result.inventory.get('Pickaxe')?.quantity).toBe('1');
		expect(result.inventory.has('+Pickaxe')).toBe(false);
	});

	test('[Inv:Backpack 1|-Pickaxe] removes Pickaxe from container', () => {
		const content = `
        [Inv:Backpack 1|Torch×6]
        [Inv:Backpack 1|Pickaxe]
        [Inv:Backpack 1|-Pickaxe]
    `;
		const result = NotationParser.parse(content);
		expect(result.inventory.has('Pickaxe')).toBe(false);
	});

	test('[Inv:Backpack 1|Pickaxe->Shovel] replaces Pickaxe with Shovel in container', () => {
		const content = `
        [Inv:Backpack 1|Pickaxe]
        [Inv:Backpack 1|Pickaxe->Shovel]
    `;
		const result = NotationParser.parse(content);
		expect(result.inventory.has('Shovel')).toBe(true);
		expect(result.inventory.get('Shovel')?.slotParent).toBe('Backpack 1');
		expect(result.inventory.has('Pickaxe')).toBe(false);
	});

	test('[Inv:Backpack 1|Shovel→Lantern] replaces Shovel with Lantern using unicode arrow', () => {
	    const content = `
	        [Inv:Backpack 1|Shovel]
	        [Inv:Backpack 1|Shovel→Lantern]
	    `;
	    const result = NotationParser.parse(content);
	    expect(result.inventory.has('Lantern')).toBe(true);
	    expect(result.inventory.get('Lantern')?.slotParent).toBe('Backpack 1');
	    expect(result.inventory.has('Shovel')).toBe(false);
	});

	test('[Inv:Slot 2|Potion×4|d4] registers Potion with quantity 4 and property d4', () => {
	    const content = '[Inv:Slot 2|Potion×4|d4]';
	    const result = NotationParser.parse(content);
	    const item = result.inventory.get('Potion');
	    expect(item?.quantity).toBe('4');
	    expect(item?.properties).toContain('d4');
	    expect(item?.slotParent).toBe('Slot 2');
	});

	test('[Inv:Slot 2|Potion×4|d4|great|damages undead] registers Potion with all properties', () => {
	    const content = '[Inv:Slot 2|Potion×4|d4|great|damages undead]';
	    const result = NotationParser.parse(content);
	    const item = result.inventory.get('Potion');
	    expect(item?.quantity).toBe('4');
	    expect(item?.properties).toContain('d4');
	    expect(item?.properties).toContain('great');
	    expect(item?.properties).toContain('damages undead');
	    expect(item?.slotParent).toBe('Slot 2');
	});

	test('[Inv:Slot 2|Shield|cracked] registers Shield with property cracked inside Slot 2', () => {
	    const content = '[Inv:Slot 2|Shield|cracked]';
	    const result = NotationParser.parse(content);
	    const item = result.inventory.get('Shield');
	    expect(item).toBeDefined();
	    expect(item?.quantity).toBe('1');
	    expect(item?.slotParent).toBe('Slot 2');
	    expect(item?.properties).toContain('cracked');
	});

	test('separates cached parse results by ParserOptions', () => {
		const content = '## Session 1\n[N:Garrick|dead]';
		const defaultResult = NotationParser.parse(content);
		const disabledOptionsResult = NotationParser.parse(content, {
			enableNpcArchiving: false,
			npcArchiveTags: 'dead',
		});
		const optionsResult = NotationParser.parse(content, {
			enableNpcArchiving: true,
			npcArchiveTags: 'dead',
		});
		const sameOptionsResult = NotationParser.parse(content, {
			enableNpcArchiving: true,
			npcArchiveTags: 'dead',
		});

		expect(disabledOptionsResult).toBe(defaultResult);
		expect(optionsResult).not.toBe(defaultResult);
		expect(sameOptionsResult).toBe(optionsResult);
	});

	test('getCombatEncounterAtLine resolves enclosing closed and unclosed encounters', () => {
		const content = [
			'[COMBAT]',
			'[F:Goblin 1|HP 6]',
			'[/COMBAT]',
			'',
			'[COMBAT]',
			'[F:Orc 1|HP 10]',
		].join('\n');
		const parsed = NotationParser.parse(content);

		expect(NotationParser.getCombatEncounterAtLine(parsed.combat, 1)?.id).toBe('combat-0');
		expect(NotationParser.getCombatEncounterAtLine(parsed.combat, 3)).toBeNull();
		expect(NotationParser.getCombatEncounterAtLine(parsed.combat, 5)?.id).toBe('combat-4');
	});

	test('marks NPCs as archived only when enableNpcArchiving is enabled and respects tag updates', () => {
		const content = [
			'[N:Garrick|retainer|alive]',
			'[N:Lyra|retainer|Dead]',
			'[N:Vorn|retainer|dead]',
			'[N:Garrick|alive->dead]',
			'[N:Vorn|-dead]',
			'[N:Sera|retired]',
		].join('\n');

		const standard = NotationParser.parse(content);
		expect(standard.npcs.get('Garrick')?.archived).toBeUndefined();
		expect(standard.npcs.get('Lyra')?.archived).toBeUndefined();

		const archivedResult = NotationParser.parse(content, {
			enableNpcArchiving: true,
			npcArchiveTags: 'dead, archived, retired',
		});
		expect(archivedResult.npcs.get('Garrick')?.archived).toBe(true);
		expect(archivedResult.npcs.get('Lyra')?.archived).toBe(true);
		expect(archivedResult.npcs.get('Sera')?.archived).toBe(true);
		expect(archivedResult.npcs.get('Vorn')?.archived).toBeUndefined();

		const partitioned = partitionArchivedEntities(archivedResult.npcs);
		expect(partitioned.active.map((npc) => npc.name)).toEqual(['Vorn']);
		expect(partitioned.archived.map((npc) => npc.name)).toEqual(['Garrick', 'Lyra', 'Sera']);
	});

	test('supports lowercase flashback scene IDs without custom rules and avoids plain subheadings', () => {
		const content = [
			'## Session 1',
			'*Date: 2026-11-28 | Duration: 1h | Scenes: 2*',
			'### S1a *Flashback* 2026-11-28',
			'### Notes about town',
		].join('\n');

		const result = NotationParser.parse(content);
		expect(result.sessions).toHaveLength(1);
		expect(result.sessions[0]?.date).toBe('2026-11-28');
		expect(result.sessions[0]?.scenes).toHaveLength(1);
		expect(result.sessions[0]?.scenes[0]?.number).toBe('S1a');
		expect(result.sessions[0]?.scenes[0]?.date).toBeUndefined();
	});

	test('parses custom session/scene headers, hashtags, and scene dates when enabled', () => {
		const content = [
			'## Sesión 1 — 2026-11-28',
			'',
			'### S1a *Prólogo en la taberna* 2026-11-28',
			'@ Preguntar al posadero por el mapa',
			'',
			'### Escena 2 (2026-11-30) *Viaje al pantano*',
			'@ Cruzar el vado antes del anochecer',
			'',
			'## 2026-12-01 #session',
			'### S3 *Entrada a las ruinas*',
		].join('\n');

		const standard = NotationParser.parse(content);
		expect(standard.sessions).toHaveLength(0);

		const custom = NotationParser.parse(content, {
			enableCustomSessionSceneRules: true,
			customSessionPattern: 'Session, Sesión, #session',
			customScenePattern: 'Scene, Escena, #scene',
			parseSceneDates: true,
		});

		expect(custom.sessions).toHaveLength(2);
		expect(custom.sessions[0]?.number).toBe(1);
		expect(custom.sessions[0]?.title).toBe('Sesión 1');
		expect(custom.sessions[0]?.date).toBe('2026-11-28');
		expect(custom.sessions[0]?.scenes).toEqual([
			{ number: 'S1a', context: 'Prólogo en la taberna', line: 2, date: '2026-11-28' },
			{ number: 'Escena 2', context: 'Viaje al pantano', line: 5, date: '2026-11-30' },
		]);

		expect(custom.sessions[1]?.number).toBe(2);
		expect(custom.sessions[1]?.date).toBe('2026-12-01');
		expect(custom.sessions[1]?.scenes).toEqual([
			{ number: 'S3', context: 'Entrada a las ruinas', line: 9, date: undefined },
		]);
	});
});
