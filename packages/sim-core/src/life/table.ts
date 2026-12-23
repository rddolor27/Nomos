// Every rate and weight of a blob's life (M3.2 Rulings 1 and 2). No entry reads a wallet, look or culture, and traits
// move only the attitude column.

// The mode sets a blob's need rates.
export const MODE_BED = 0;
export const MODE_BUSY = 1;
export const MODE_HOME = 2;
export const MODE_DOORSTEP = 3;
export const MODE_PLAZA = 4;
export const MODE_GREEN = 5;
export const MODE_TRAVEL = 6;
export const MODE_VISIT = 7;
export const MODE_FAMILY = 8;

// Change per tick to (hunger, rest, fun, company) by mode, on 0-65,535; positive raises a need. A visit eases company
// most, and its host gets the same in one lump. Family time eases company (Ruling 4). Stronger easing than 30 empties the
// doorsteps: at -60 Highcourt had 414 chats on day 0 and 183 blobs with a friend after a week, at -30 514 and 241, and
// with none 582 and 318 (measured, seed 42).
export const NEED_RATES = Int16Array.of(
  //  hunger  rest   fun  company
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

// Ruling 1: a third of a waking day's hunger; Task 8 ties meals to portions.
export const MEAL_RELIEF = 6_400;

// A score is four Q16 ramps (choose.ts). Drive: relief x urgency >> DRIVE_SHIFT plus floor (keeps staying in from a
// veto). Attitude: base plus trait weights x (trait - 128) / 128, at least MIN_ATTITUDE. Way: less SLOPE (Q16) per
// Manhattan tick. Crowd: base plus step per blob at the site, to CROWD_CAP.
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
  // floor  base    social  home     restless slope  crowd0  step
  3_000, 32_768, 0, 24_000, -16_000, 0, 65_535, 0, // staying in
  0, 36_000, 8_000, 12_000, -4_000, 0, 65_535, 0, // the doorstep
  0, 44_000, 30_000, -22_000, 10_000, 60, 44_000, 700, // the plaza
  0, 38_000, 0, -14_000, 22_000, 80, 50_000, 300, // a green
  0, 40_000, 26_000, -12_000, 4_000, 60, 65_535, 0, // a visit
);

// Scales the plaza's 480 a tick at full urgency to most of Q16.
export const DRIVE_SHIFT = 9;
export const MIN_ATTITUDE = 4_096;
export const CROWD_CAP = 40;

// M3.2 Ruling 3: a free blob looks when company need exceeds LOOK_BASE - sociable x LOOK_STEP (12,030 to 36,000). The
// mean free blob passes that from midday (measured, Highcourt day 0).
export const LOOK_BASE = 36_000;
export const LOOK_STEP = 94;
export const CHAT_RELIEF_PER_TICK = 250;

// M3.2 Ruling 4: a chat adds strength both ways and each morning fades FADE_PER_DAY, so an unmet friend goes in about 64
// days. A chat a day makes a friend on day two. On Highcourt after 10 days a threshold of 48 gave 20% of blobs friends,
// 64 gave 9% and 32 gave 37% (measured, chats only, seed 42).
export const STRENGTH_MAX = 255;
export const CHAT_STRENGTH = 32;
export const FADE_PER_DAY = 4;
export const NEWCOMER_BELOW = 32;
export const FRIEND_STRENGTH = 48;
// A visit counts as a meeting.
export const VISIT_STRENGTH = 32;
