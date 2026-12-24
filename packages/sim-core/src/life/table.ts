// M3.2 Rulings 1 and 2. No entry reads a wallet, look or culture, and traits move only the attitude column.
export const MODE_BED = 0;
export const MODE_BUSY = 1;
export const MODE_HOME = 2;
export const MODE_DOORSTEP = 3;
export const MODE_PLAZA = 4;
export const MODE_GREEN = 5;
export const MODE_TRAVEL = 6;
export const MODE_VISIT = 7;
export const MODE_FAMILY = 8;

// NEED_* per tick on 0-65,535, positive raising a need. Family company easing past -30 empties doorsteps: day-0 chats /
// blobs with a friend after a week at Highcourt: 582/318 at 0, 514/241 at -30, 414/183 at -60 (measured, seed 42).
export const NEED_RATES = Int16Array.of(
  -40, -130, -45, -45, // bed
  20, 50, 45, 35, // busy
  20, -30, 35, 25, // home, staying in
  20, 10, -90, -50, // the doorstep
  20, 10, -260, -220, // the plaza
  20, -40, -260, -100, // a green
  20, 30, 15, 10, // on the way to or from leisure
  20, -30, -60, -250, // indoors on a visit
  20, -30, 35, -30, // home, staying in with family
);

export const MEAL_RELIEF = (16 * 60 * 20) / 3;

export const COL_FLOOR = 0;
export const COL_BASE = 1;
export const COL_SOCIABLE = 2;
export const COL_HOMEBODY = 3;
export const COL_RESTLESS = 4;
export const COL_SLOPE = 5;
export const COL_CROWD_BASE = 6;
export const COL_CROWD_STEP = 7;
export const OPTION_COLS = 8;
export const OPTION_WEIGHTS = Int32Array.of(
  3_000, 32_768, 0, 24_000, -16_000, 0, 65_535, 0, // staying in
  0, 36_000, 8_000, 12_000, -4_000, 0, 65_535, 0, // the doorstep
  0, 44_000, 30_000, -22_000, 10_000, 60, 44_000, 700, // the plaza
  0, 38_000, 0, -14_000, 22_000, 80, 50_000, 300, // a green
  0, 40_000, 26_000, -12_000, 4_000, 60, 65_535, 0, // a visit
);

export const DRIVE_SHIFT = 9;
export const MIN_ATTITUDE = 4_096;
export const CROWD_CAP = 40;

// M3.2 Ruling 3. The mean free blob passes its threshold, 12,030 to 36,000, from midday (measured, Highcourt day 0).
export const LOOK_BASE = 36_000;
export const LOOK_STEP = 94;
export const CHAT_RELIEF_PER_TICK = 250;

// M3.2 Ruling 4. Blobs with friends after 10 days at Highcourt: 37% at 32, 20% at 48, 9% at 64 (chats only, seed 42).
export const STRENGTH_MAX = 255;
export const CHAT_STRENGTH = 32;
export const FADE_PER_DAY = 4;
export const NEWCOMER_BELOW = 32;
export const FRIEND_STRENGTH = 48;
export const VISIT_STRENGTH = 32;
