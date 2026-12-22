import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AuthService } from './auth.service';
import { RtdbService } from './rtdb.service';
import { FamilyTreesService, parseFamilyPeople } from './family-trees.service';

const person = (id: string, extra: Record<string, unknown> = {}) => ({ id, given: 'A', ...extra });

describe('parseFamilyPeople', () => {
  it('accepts a bare array', () => {
    const result = parseFamilyPeople(JSON.stringify([person('a'), person('b')]));
    expect(result.count).toBe(2);
    expect(Object.keys(result.people)).toEqual(['a', 'b']);
  });

  it('accepts {people:[...]}', () => {
    const result = parseFamilyPeople(JSON.stringify({ people: [person('a'), person('b')] }));
    expect(result.count).toBe(2);
    expect(result.people['a'].given).toBe('A');
  });

  it('rejects fewer than 2 records', () => {
    expect(() => parseFamilyPeople(JSON.stringify([person('a')]))).toThrow('At least 2 person records are required.');
  });

  it('rejects a record without an id', () => {
    expect(() => parseFamilyPeople(JSON.stringify([person('a'), { given: 'B' }]))).toThrow('Every person record needs an id.');
  });

  it('rejects a duplicate id', () => {
    expect(() => parseFamilyPeople(JSON.stringify([person('a'), person('a')]))).toThrow('Duplicate person id: a.');
  });

  it('accepts an id named constructor', () => {
    const result = parseFamilyPeople(JSON.stringify([person('constructor'), person('b')]));
    expect(Object.prototype.hasOwnProperty.call(result.people, 'constructor')).toBe(true);
  });

  it('drops fields outside the whitelist', () => {
    const result = parseFamilyPeople(
      JSON.stringify([person('a', { photo: 'x', given: 'Ann' }), person('b')]),
    );
    expect(result.people['a']).not.toHaveProperty('photo');
    expect(result.people['a'].given).toBe('Ann');
  });
});

describe('FamilyTreesService', () => {
  let service: FamilyTreesService;
  let rtdbSpy: jasmine.SpyObj<RtdbService>;

  beforeEach(() => {
    rtdbSpy = jasmine.createSpyObj('RtdbService', ['object', 'updateRoot']);
    rtdbSpy.updateRoot.and.returnValue(Promise.resolve());
    rtdbSpy.object.and.returnValue({
      valueChanges: () => of({}),
      update: jasmine.createSpy('update'),
      set: jasmine.createSpy('set'),
      remove: jasmine.createSpy('remove'),
    });
    TestBed.configureTestingModule({
      providers: [
        FamilyTreesService,
        { provide: AuthService, useValue: { user: { id: 'u1' } } },
        { provide: RtdbService, useValue: rtdbSpy },
      ],
    });
    service = TestBed.inject(FamilyTreesService);
  });

  it('listTreeIndex reads the familyTreeIndex path', () => {
    const index = { 'archive-1': { title: 'Example Family', published: true, peopleCount: 2 } };
    rtdbSpy.object.and.returnValue({ valueChanges: () => of(index) });
    let emitted: unknown;
    service.listTreeIndex().subscribe(value => { emitted = value; });
    expect(rtdbSpy.object).toHaveBeenCalledWith('familyTreeIndex');
    expect(emitted).toEqual(index);
  });

  it('ingest writes both paths atomically via updateRoot', async () => {
    const raw = JSON.stringify([person('a'), person('b')]);
    const result = await service.ingest('archive-1', '  Example Family  ', true, raw);
    expect(result.count).toBe(2);
    expect(rtdbSpy.updateRoot).toHaveBeenCalledTimes(1);
    const updates = (rtdbSpy.updateRoot as any).mock.calls[0][0] as Record<string, any>;
    expect(Object.keys(updates).sort()).toEqual(['familyTreeIndex/archive-1', 'familyTrees/archive-1']);
    expect(updates['familyTrees/archive-1'].title).toBe('Example Family');
    expect(updates['familyTrees/archive-1'].published).toBe(true);
    expect(updates['familyTrees/archive-1'].updatedBy).toBe('u1');
    expect(updates['familyTrees/archive-1'].people).toEqual(result.people);
    expect(updates['familyTreeIndex/archive-1'].title).toBe('Example Family');
    expect(updates['familyTreeIndex/archive-1'].published).toBe(true);
    expect(updates['familyTreeIndex/archive-1'].peopleCount).toBe(2);
    expect(updates['familyTreeIndex/archive-1'].updatedAt).toBeDefined();
  });
});
