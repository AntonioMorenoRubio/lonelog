import { NotationParser } from '../src/utils/parser';
import {
	applyRoomTag,
	parseRoomTag,
	serializeRoomTag,
	type RoomTagState,
} from '../src/utils/room-syntax';

function parseRooms(content: string) {
	return NotationParser.parse(content).rooms;
}

describe('Dungeon Crawling 1.7.0 — canonical room tags', () => {
	beforeEach(() => {
		NotationParser.clearCache();
	});

	test('parses canonical fields by shape in any order', () => {
		const rooms = parseRooms(`
			[R:1|status:active|entry cave|exits:N R2, E R3]
			[R:1|status:cleared, looted]
			[R:2|exits:N R3|status:locked|guard room]
			[R:3|status:unexplored]
			[R:8|level:2|status:unexplored]
		`);

		const room1 = rooms.get('1');
		expect(room1?.status).toEqual(['cleared', 'looted']);
		expect(room1?.description).toBe('entry cave');
		expect(room1?.exits).toEqual(['N R2', 'E R3']);

		const room2 = rooms.get('2');
		expect(room2?.status).toEqual(['locked']);
		expect(room2?.description).toBe('guard room');
		expect(room2?.exits).toEqual(['N R3']);

		expect(rooms.get('3')?.status).toEqual(['unexplored']);
		expect(rooms.get('8')?.level).toBe('2');
	});

	test('applies category replacement, + and - to status, exits and level', () => {
		const rooms = parseRooms(`
			[R:1|status:cleared, looted]
			[R:1|status:+trapped]
			[R:1|status:-looted]
			[R:1|exits:N R2, E R3]
			[R:1|exits:+S R4]
			[R:1|exits:-E R3]
			[R:1|status:active]
			[R:1|exits:W R5]
			[R:8|level:2]
			[R:8|level:3]
		`);

		const room1 = rooms.get('1');
		expect(room1?.status).toEqual(['active']);
		expect(room1?.exits).toEqual(['W R5']);
		expect(rooms.get('8')?.level).toBe('3');
	});

	test('reads canonical multi-line room tags', () => {
		const rooms = parseRooms(`
			[R:4
				| status: active
				| storage room, dusty shelves
				| exits: S R2, E R5
			]
		`);

		const room = rooms.get('4');
		expect(room?.status).toEqual(['active']);
		expect(room?.description).toBe('storage room, dusty shelves');
		expect(room?.exits).toEqual(['S R2', 'E R5']);
	});

	test('parses grouped rooms in dungeon status blocks and tags in scene headers', () => {
		const rooms = parseRooms(`
[DUNGEON STATUS]
[R:1|status:cleared, looted|entry cave|exits:N R2, E R3]
[R:2|status:unexplored] [R:3|status:locked]
[/DUNGEON STATUS]

S5 [R:4|status:active] *Storage room, dusty shelves*
		`);

		expect(rooms.size).toBe(4);
		expect(rooms.get('1')?.exits).toEqual(['N R2', 'E R3']);
		expect(rooms.get('2')?.status).toEqual(['unexplored']);
		expect(rooms.get('3')?.status).toEqual(['locked']);
		expect(rooms.get('4')?.status).toEqual(['active']);
	});

	test('keeps references immutable and does not create rooms', () => {
		const rooms = parseRooms(`
			[R:1|status:active|guard room]
			[#R:1|status:cleared|exits:N R2]
			[#R:2|status:active]
		`);

		expect(rooms.get('1')?.status).toEqual(['active']);
		expect(rooms.get('1')?.description).toBe('guard room');
		expect(rooms.get('1')?.exits).toEqual([]);
		expect(rooms.has('2')).toBe(false);
	});

	test('serializes canonical room tags and normalizes legacy directional exits', () => {
		expect(serializeRoomTag({
			id: '3',
			status: ['cleared', 'looted'],
			level: '2',
			description: 'library',
			exits: ['W:R1', 'E R5 secret'],
		})).toBe('[R:3|status:cleared, looted|level:2|library|exits:W R1, E R5 secret]');
		expect(serializeRoomTag({
			id: '4',
			status: [],
			description: 'unexplored chamber',
			exits: [],
		})).toBe('[R:4|unexplored chamber]');
	});

	test('applies parsed operations to an existing room state', () => {
		const state: RoomTagState = {
			status: ['unexplored'],
			exits: [],
		};

		const reading = parseRoomTag('[R:1|status:active|exits:+N:2|library]');
		expect(reading).not.toBeNull();
		if (reading) {
			applyRoomTag(state, reading);
		}

		expect(state.status).toEqual(['active']);
		expect(state.exits).toEqual(['N R2']);
		expect(state.description).toBe('library');
	});
});

describe('Dungeon Crawling 1.7.0 — legacy v1.1.0 room tags', () => {
	beforeEach(() => {
		NotationParser.clearCache();
	});

	test('reads [R:ID|status|description|exits DIR:ID] using manual status terms and directions', () => {
		const rooms = parseRooms(`
			[R:1|cleared, looted|entry cave|exits N:2, E:3]
			[R:2|guard room|locked|exits S:1, W:3 secret]
			[R:3|trapped|narrow passage|exits ne:4]
		`);

		const room1 = rooms.get('1');
		expect(room1?.status).toEqual(['cleared', 'looted']);
		expect(room1?.description).toBe('entry cave');
		expect(room1?.exits).toEqual(['N R2', 'E R3']);

		const room2 = rooms.get('2');
		expect(room2?.status).toEqual(['locked']);
		expect(room2?.description).toBe('guard room');
		expect(room2?.exits).toEqual(['S R1', 'W R3 secret']);

		const room3 = rooms.get('3');
		expect(room3?.status).toEqual(['trapped']);
		expect(room3?.description).toBe('narrow passage');
		expect(room3?.exits).toEqual(['NE R4']);
	});

	test('treats unmatched legacy values as descriptions and keeps known status terms', () => {
		const rooms = parseRooms(`
			[R:1|library]
			[R:2|active|storage room|dusty shelves]
			[R:3|safe|refuge]
			[R:4|sealed vault|locked]
			[R:5|cleared|armory|exits U:10]
			[R:6|waterlogged, mossy|flooded hall]
		`);

		expect(rooms.get('1')?.status).toEqual([]);
		expect(rooms.get('1')?.description).toBe('library');

		expect(rooms.get('2')?.status).toEqual(['active']);
		expect(rooms.get('2')?.description).toBe('storage room, dusty shelves');

		expect(rooms.get('3')?.status).toEqual(['safe']);
		expect(rooms.get('3')?.description).toBe('refuge');

		expect(rooms.get('4')?.status).toEqual(['locked']);
		expect(rooms.get('4')?.description).toBe('sealed vault');

		expect(rooms.get('5')?.status).toEqual(['cleared']);
		expect(rooms.get('5')?.description).toBe('armory');
		expect(rooms.get('5')?.exits).toEqual(['U R10']);

		expect(rooms.get('6')?.status).toEqual([]);
		expect(rooms.get('6')?.description).toBe('waterlogged, mossy, flooded hall');
	});

	test('recognizes directional legacy exits with or without the exits label', () => {
		const rooms = parseRooms(`
			[R:1|active|crypt|E:2]
			[R:2|active|hall|exits north]
			[R:3|active|stairs|exits D:R4, U:5]
		`);

		expect(rooms.get('1')?.exits).toEqual(['E R2']);
		expect(rooms.get('2')?.exits).toEqual(['north']);
		expect(rooms.get('3')?.exits).toEqual(['D R4', 'U R5']);
	});

	test('keeps references immutable for legacy room syntax', () => {
		const rooms = parseRooms(`
			[R:1|active|guard room|exits N:2]
			[#R:1|cleared|changed|exits S:3]
			[#R:2|cleared]
		`);

		expect(rooms.get('1')?.status).toEqual(['active']);
		expect(rooms.get('1')?.description).toBe('guard room');
		expect(rooms.get('1')?.exits).toEqual(['N R2']);
		expect(rooms.has('2')).toBe(false);
	});
});
