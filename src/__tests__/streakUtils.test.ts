import { getStreakState, displayStreak } from "../lib/streakUtils";

const TODAY = "2026-05-14";
const YESTERDAY = "2026-05-13";
const TWO_DAYS_AGO = "2026-05-12";

jest.useFakeTimers();
jest.setSystemTime(new Date(TODAY));

describe("getStreakState", () => {
  it("is broken when there is no last session date", () => {
    expect(getStreakState(null)).toBe("broken");
    expect(getStreakState(undefined)).toBe("broken");
  });

  it("is done_today when the last session was today", () => {
    expect(getStreakState(TODAY)).toBe("done_today");
  });

  it("is alive when the last session was yesterday", () => {
    expect(getStreakState(YESTERDAY)).toBe("alive");
  });

  it("is broken when a full day was missed", () => {
    expect(getStreakState(TWO_DAYS_AGO)).toBe("broken");
    expect(getStreakState("2026-05-01")).toBe("broken");
  });
});

describe("displayStreak", () => {
  it("keeps the streak while alive or done today", () => {
    expect(displayStreak(TODAY, 7)).toBe(7);
    expect(displayStreak(YESTERDAY, 7)).toBe(7);
  });

  it("zeroes the streak once broken", () => {
    expect(displayStreak(TWO_DAYS_AGO, 7)).toBe(0);
    expect(displayStreak(null, 7)).toBe(0);
  });
});
