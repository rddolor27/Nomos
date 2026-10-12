// Every rate and weight of a blob's life in one place (M3.2 Rulings 1 and 2), so that tuning it is a matter of reading one file.
// needs.ts settles the needs by the rates, and choose.ts scores the options by the weights. No entry reads a wallet, a look or a
// culture, and the traits move only the attitude column.

// The mode a blob is in sets its rates (needs.ts maps a phase and an activity to one).
export const MODE_BED = 0;
export const MODE_BUSY = 1;
export const MODE_HOME = 2;
export const MODE_DOORSTEP = 3;
export const MODE_PLAZA = 4;
export const MODE_GREEN = 5;
export const MODE_TRAVEL = 6;
export const MODE_VISIT = 7;
export const MODE_FAMILY = 8;

// What each mode does to each need every tick, in units of a level of 0 to 65,535, for hunger, rest, fun and company. A positive
// rate raises a need and a negative one relieves it. Work and errands are the busy mode: they wear down rest and use up fun and
// company. A night in bed rests, and leisure relieves fun and company, most at the plaza. A walk out for leisure wears little.
// Hunger is kept simple until Task 8 ties it to the day's portions: it rises awake, and the household's meals ease it in bed.
// A visit indoors with a friend eases company most, and its host, who is at home, is eased by the same amounts in one lump
// (life/visits.ts), so that both come away eased alike. Staying in at home with the others of the household, who are the family
// (Ruling 4), eases company where staying in alone lets it grow. A stronger easing than 30 emptied the doorsteps of the company they
// chat in: at -60 Highcourt had 414 chats on day 0 and 183 blobs with a friend after a week, at -30 514 and 241, and with no
// easing 582 and 318 (measured here, seed 42).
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

// A meal on the doorstep relieves hunger in one lump, a third of a waking day's rise at the awake rate (Ruling 1). Task 8 ties
// meals to the day's portions.
export const MEAL_RELIEF = 6_400;

// An option's score is the product of four Q16 ramps (choose.ts), and a row of this table sets the last three. The drive is the
// relief the option's mode brings, as NEED_RATES gives it, times the urgency of each need, shifted down by DRIVE_SHIFT, plus the
// row's floor, which keeps staying in from ever being vetoed. The attitude is the base plus each trait's weight times how far the
// trait is from the mean of 128, over 128, clamped to MIN_ATTITUDE and up. The way's put-off is SLOPE in Q16 for each tick of
// Manhattan way, and the crowd is its base plus its step for each blob at the site, up to CROWD_CAP.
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

// Relief is units a tick times an urgency in Q16, and this scales the plaza's 480 a tick of fun and company at full urgency to most
// of the Q16 range.
export const DRIVE_SHIFT = 9;
export const MIN_ATTITUDE = 4_096;
export const CROWD_CAP = 40;

// Chats (street/chat.ts, M3.2 Ruling 3). A free blob out of doors looks for company when its company need is over LOOK_BASE less
// LOOK_STEP for each point of its sociable trait, so a blob of 255 looks from 12,030 and one of 0 only from 36,000. The mean free blob
// is lonelier than that from midday on (measured on Highcourt, day 0). A chat eases both blobs' company in one lump, so many
// chats in a row end when the need falls under the threshold.
export const LOOK_BASE = 36_000;
export const LOOK_STEP = 94;
export const CHAT_RELIEF_PER_TICK = 250;

// Friendships (life/friends.ts, M3.2 Ruling 4). A chat adds CHAT_STRENGTH to both blobs' strength for one another, to at most
// STRENGTH_MAX, and each morning's plan takes FADE_PER_DAY off every slot, so a friend never met again is gone in about 64 days. A
// newcomer takes a free slot, or the weakest under NEWCOMER_BELOW. A slot of FRIEND_STRENGTH or more is a friend, whom the blob
// visits and its card lists: a chat a day reaches it on the second day (32, then 60), and one chat never does. On Highcourt a
// threshold of 48 gave friends to 20% of the blobs after 10 days, where 64 gave 9% and 32 gave 37% (measured here, chats only, seed 42).
export const STRENGTH_MAX = 255;
export const CHAT_STRENGTH = 32;
export const FADE_PER_DAY = 4;
export const NEWCOMER_BELOW = 32;
export const FRIEND_STRENGTH = 48;
// A visit at home is one more meeting, as a chat is.
export const VISIT_STRENGTH = 32;
