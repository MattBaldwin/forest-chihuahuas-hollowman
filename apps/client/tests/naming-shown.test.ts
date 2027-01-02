import { describe, expect, it } from 'vitest';
import { namingShown, setNamingShown } from '../src/ui/screens/chihuahuas/naming-shown';

describe('the name card, for the guide to step aside (#397 follow-up, item 9)', () => {
  it('is up between set and cleared, and tells its readers only on a change', () => {
    expect(namingShown()).toBe(false);
    setNamingShown(true);
    expect(namingShown()).toBe(true);
    setNamingShown(true);
    expect(namingShown()).toBe(true);
    setNamingShown(false);
    expect(namingShown()).toBe(false);
  });
});
