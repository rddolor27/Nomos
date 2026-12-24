import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import tseslint from 'typescript-eslint';

const EXACT_MATHS =
  'sim-core rules, Determinism: use only + - * /, Math.sqrt, Math.floor, Math.imul, Math.max, Math.min, Math.abs, Math.round and bit operations; build tables at build time.';
const KEYED_DRAW = 'sim-core rules, Determinism: take every random number from the keyed draw.';
const NO_BIGINT = 'sim-core rules, Determinism: no BigInt in hot code; it is 115x slower in JavaScriptCore.';
const UNREAD_LOOK = 'content rules, Art direction 1: no sim rule ever reads a look; only agents/store.ts writes it.';
const MUL_PPM = 'Non-negotiables, Money: rates go through mulPpm, never a raw cents * rate (R6).';
const NO_SORT =
  'sim-core rules, Hot paths: TypedArray.prototype.sort copies shared memory, so sim code never sorts; use a histogram or slot order (R6).';
const FLOOR_DIV =
  'Generator port (R9 traps 3 and 4): / is float division and Python floors, so use floorDiv, or a shift for a power of two.';
const FLOOR_MOD =
  "Generator port (R9 trap 1): % keeps the dividend's sign where Python's follows the divisor's, so use floorMod, or (x >>> 0) % n.";
const PORT_MATHS =
  "Generator port (R9): tools/worldgen's maths is integer only, so use isqrt, floorDiv or floorMod, never a rounding.";
const TOTAL_ORDER = 'Generator port (M8.1): sort only with a comparator, a total order with ties broken by cell index.';
const NO_FRAMEWORKS =
  'web rules, Rendering and Load order: one custom WebGL2 renderer, so no PixiJS or Phaser; the HUD is vanilla TypeScript and richer UI uses Solid or Preact, never React.';
const NO_CULTURE_IMPORT =
  'content rules, Art direction 8 (R8): culture shapes demand and leisure only, so only consumption/ imports sim-culture.';
const NO_CULTURE_READ =
  'content rules, Art direction 8 (R8): culture shapes demand and leisure only, so only consumption/ reads a culture column or custom.';

const TRANSCENDENTAL_MATH = [
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
  'exp', 'expm1', 'log', 'log1p', 'log2', 'log10', 'pow', 'hypot', 'cbrt',
];

// no-restricted-syntax groups for sim source; LOOK_READS applies to sim-core and sim-culture.
const MATH_SYNTAX = [
  { selector: "BinaryExpression[operator='**']", message: EXACT_MATHS },
  { selector: "AssignmentExpression[operator='**=']", message: EXACT_MATHS },
];
const BIGINT_SYNTAX = [
  { selector: 'Literal[bigint]', message: NO_BIGINT },
  { selector: "CallExpression[callee.name='BigInt']", message: NO_BIGINT },
  { selector: 'Identifier[name=/^Big(Int|Uint)64Array$/]', message: NO_BIGINT },
];
const LOOK_READS = [
  { selector: "MemberExpression[property.name='look']", message: UNREAD_LOOK },
  { selector: "MemberExpression[property.value='look']", message: UNREAD_LOOK },
  { selector: "ObjectPattern > Property[key.name='look']", message: UNREAD_LOOK },
];
// A rate is named rate or ppm, or ends in Rate or Ppm, as a direct operand of * or *=, or the array indexed there,
// whether read off a struct or copied into a local first.
const RATE = '/^(rate|ppm)$|(Rate|Ppm)$/';
const PRODUCT = ":matches(BinaryExpression[operator='*'], AssignmentExpression[operator='*='])";
const RATE_PRODUCTS = [
  { selector: `${PRODUCT} > Identifier[name=${RATE}]`, message: MUL_PPM },
  { selector: `${PRODUCT} > MemberExpression[property.name=${RATE}]`, message: MUL_PPM },
  { selector: `${PRODUCT} > MemberExpression[object.name=${RATE}]`, message: MUL_PPM },
  { selector: `${PRODUCT} > MemberExpression > MemberExpression[property.name=${RATE}]`, message: MUL_PPM },
];
// ESLint cannot tell which views sit on shared memory, so every sort call goes.
const SORT_CALLS = [
  { selector: 'CallExpression[callee.property.name=/^(sort|toSorted)$/]', message: NO_SORT },
];
const SYNTAX_GROUPS = [MATH_SYNTAX, BIGINT_SYNTAX, LOOK_READS, RATE_PRODUCTS, SORT_CALLS];

// Flat config replaces a rule's options block by block, so a block exempting a file from one group restates the rest.
function syntaxBansWithout(exempt) {
  return ['error', ...SYNTAX_GROUPS.filter((group) => group !== exempt).flat()];
}

// Every sim-core concern folder is per-tick code by default, so a new one is linted from its first file, and cold code
// says so with a COLD name. random/ (the variadic draw and drawKeyedBelow serve non-tick code), memory/ (take makes the views at
// creation), apportion.ts (BigInt, R4) and warm.ts (a throwaway world) never run per tick. sim-protocol's snapshot writer and
// economy feed run in the worker's turn, so they are hot too.
const HOT_FOLDERS = [
  'packages/sim-core/src/*/**/*.ts',
  'packages/sim-protocol/src/snapshot/**/*.ts',
  'packages/sim-protocol/src/economy/**/*.ts',
];
const NOT_HOT = [
  'packages/sim-core/src/{random,memory}/**',
  'packages/sim-core/src/maths/apportion.ts',
  'packages/sim-core/src/step/warm.ts',
];
// Functions in hot files that run only at creation, restore or failure, or between ticks, so they may allocate. A name
// matches whole, so one that only starts with a cold word, such as createdToday or failures, stays hot.
const COLD =
  '/^((create|layout|restore|fail)[A-Z][A-Za-z0-9]*|populate|takeCheckpoint|giveBack|hashState|hashStateExcept|openCells|standInGround)$/';
// A constructor runs once per world, so it may allocate; every other method, getter and setter is checked.
const IN_HOT = `:matches(FunctionDeclaration:not([id.name=${COLD}]), MethodDefinition:not([kind='constructor']):not([key.name=${COLD}]) > FunctionExpression)`;
const ARRAY_METHODS =
  '/^(map|filter|reduce|forEach|flatMap|some|every|find|slice|subarray|concat|splice|push|pop|shift|unshift|from|of|entries|keys|values|join|split)$/';
const STRING_METHODS = '/^(toString|toFixed|toPrecision)$/';
const NO_ALLOCATION = 'sim-core rules, Hot paths: per-tick functions allocate nothing, so';
const NO_STRINGS = `${NO_ALLOCATION} build no strings; only a throw may format one.`;
const HOT_SYNTAX = [
  { selector: `${IN_HOT} ArrayExpression`, message: `${NO_ALLOCATION} write into a preallocated typed array.` },
  { selector: `${IN_HOT} ObjectExpression`, message: `${NO_ALLOCATION} write results into struct-of-arrays columns.` },
  {
    selector: `${IN_HOT} :matches(ArrowFunctionExpression, FunctionExpression, FunctionDeclaration)`,
    message: `${NO_ALLOCATION} use a plain loop and module-level functions, never a closure.`,
  },
  {
    selector: `${IN_HOT} NewExpression:not(ThrowStatement NewExpression)`,
    message: `${NO_ALLOCATION} allocate at creation and pass buffers in; only a throw may construct.`,
  },
  { selector: `${IN_HOT} SpreadElement`, message: `${NO_ALLOCATION} pass values one by one, never spread.` },
  {
    selector: `${IN_HOT} RestElement`,
    message: `${NO_ALLOCATION} take fixed parameters; a rest parameter builds an array per call.`,
  },
  { selector: `${IN_HOT} TemplateLiteral:not(ThrowStatement TemplateLiteral)`, message: NO_STRINGS },
  {
    selector: `${IN_HOT} BinaryExpression[operator='+']:not(ThrowStatement BinaryExpression) > Literal[raw=/^['"]/]`,
    message: NO_STRINGS,
  },
  {
    selector: `${IN_HOT} CallExpression:not(ThrowStatement CallExpression):matches([callee.name='String'], [callee.property.name=${STRING_METHODS}])`,
    message: NO_STRINGS,
  },
  {
    selector: `${IN_HOT} :matches(ForOfStatement, ForInStatement)`,
    message: `${NO_ALLOCATION} use an indexed for loop, which needs no iterator.`,
  },
  {
    selector: `${IN_HOT} CallExpression[callee.property.name=${ARRAY_METHODS}]`,
    message: `${NO_ALLOCATION} use an indexed for loop, never an array callback or a copying method.`,
  },
  {
    selector: `${IN_HOT} CallExpression[callee.name=/^(draw|drawKeyedBelow)$/]`,
    message: `${NO_ALLOCATION} use draw1-draw4, never the variadic draw or drawKeyedBelow, whose keys allocate.`,
  },
  {
    selector: `${IN_HOT} :matches(Identifier[name='Date'], MemberExpression[object.name='performance'][property.name='now'])`,
    message: 'sim-core rules, Hot paths: per-tick functions read no clock; time is the tick counter.',
  },
  {
    // Anywhere in a hot file, so that no per-tick function escapes the checks above.
    selector:
      ':matches(VariableDeclarator, Property, PropertyDefinition, ExportDefaultDeclaration, AssignmentExpression) > :matches(ArrowFunctionExpression, FunctionExpression)',
    message:
      'sim-core rules, Hot paths: declare functions in hot files with function or as class methods, so the hot-path lint sees them.',
  },
];

// The generator code: the keyed draw, value noise, the map parser and the world generator, M8.1's port of
// tools/worldgen, built before M1 (owner, 9 October 2026).
const WORLDGEN = 'packages/worldgen/src/**/*.ts';
const GENERATOR_FILES = ['packages/sim-core/src/random/{draw,noise}.ts', 'packages/sim-protocol/src/map/map.ts', WORLDGEN];
// % is allowed on an unsigned left operand, where JS and Python agree.
const GEN_SYNTAX = [
  { selector: "BinaryExpression[operator='/']", message: FLOOR_DIV },
  { selector: "AssignmentExpression[operator='/=']", message: FLOOR_DIV },
  { selector: "BinaryExpression[operator='%'][left.operator!='>>>']", message: FLOOR_MOD },
  { selector: "AssignmentExpression[operator='%=']", message: FLOOR_MOD },
];

// M0.2's culture columns and R8's names for what later code adds. M7's sim-country is guarded too.
const CULTURE_NAMES = [
  'culture', 'birthCulture', 'customs', 'homeRegion', 'culture2', 'cultureMix', 'isFestivalToday', 'nameKey', 'cultureUid',
];
const CULTURE_NAME = `/^(${CULTURE_NAMES.join('|')})$/`;
const GUARDED = 'packages/sim-*/src/{crime,police,labour,wages,wealth,money,ability,housing,migration,spawn,street,life}/**/*.ts';
// Property reads, including destructuring, are the no-restricted-properties copy's; these are the spellings it cannot see.
const CULTURE_SYNTAX = [
  { selector: `Literal[value=${CULTURE_NAME}]`, message: NO_CULTURE_READ },
  {
    selector: `TemplateLiteral[expressions.length=0] > TemplateElement[value.cooked=${CULTURE_NAME}]`,
    message: NO_CULTURE_READ,
  },
  {
    selector: 'Identifier[name=/^(getCustom|replaceCustom|CUSTOM_[A-Z]+|CULTURE|FESTIVAL|MAX_CULTURES)$/]',
    message: NO_CULTURE_READ,
  },
  { selector: 'ImportExpression[source.value=/sim-culture/]', message: NO_CULTURE_IMPORT },
  // import('...') in a type position, which no-restricted-imports does not see.
  { selector: 'TSImportType[source.value=/sim-culture/]', message: NO_CULTURE_IMPORT },
];

// Each is banned bare and by subpath, such as react-dom/client; @pixi/* covers PixiJS v7's scoped packages.
const FRAMEWORKS = ['react', 'react-dom', 'pixi.js', 'phaser'];

const LAYOUT = 'interfaces.md, Layout: only entry files sit directly in src/, so put this file in a concern folder.';
// Each package's exports, and what package scripts, CI and tests run or bundle by path (interfaces.md, Layout).
const ENTRY_FILES = [
  'packages/*/src/index.ts',
  'packages/sim-core/src/kernels.ts',
  'packages/render-gl/src/map.ts',
  'packages/render-gl/src/place.ts',
  'packages/render-gl/src/town.ts',
  'packages/sim-worker/src/worker.ts',
  'apps/web/src/main.ts',
  'tools/cli/src/main.ts',
  'tools/bench/src/{alloc,assert-startup,browser-entry,budget,calibrate,chunks}.ts',
  'tools/names/src/cli.ts',
];

export default defineConfig(
  // Round 7's prototypes under docs/ carry their own node_modules; .claude/ and .githooks/ hold CommonJS scripts outside
  // the workspace; .superpowers/ holds agents' scratch copies, which ESLint 10 would read as configs if named like one.
  globalIgnores([
    'docs/**', 'graphify-out/**', '.claude/**', '.githooks/**', '.superpowers/**', '**/dist/**', 'coverage/**', 'assets/**',
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    rules: {
      complexity: ['error', { max: 10, variant: 'modified' }],
      'max-depth': ['error', 4],
      'no-nested-ternary': 'error',
    },
  },
  {
    // Build scripts under scripts/ may use any maths: they write tables that src/ reads.
    files: ['packages/sim-*/src/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...TRANSCENDENTAL_MATH.map((property) => ({ object: 'Math', property, message: EXACT_MATHS })),
        { object: 'Math', property: 'random', message: KEYED_DRAW },
      ],
      'no-restricted-syntax': syntaxBansWithout(LOOK_READS),
    },
  },
  {
    // The snapshot writer in sim-protocol reads looks, so only sim-core and sim-culture ban reading them.
    files: ['packages/{sim-core,sim-culture}/src/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', ...SYNTAX_GROUPS.flat()] },
  },
  {
    files: ['packages/sim-core/src/agents/store.ts'],
    rules: { 'no-restricted-syntax': syntaxBansWithout(LOOK_READS) },
  },
  {
    // mulPpm's own exact split multiplies cents by ppm.
    files: ['packages/sim-core/src/money/ppm.ts'],
    rules: { 'no-restricted-syntax': syntaxBansWithout(RATE_PRODUCTS) },
  },
  {
    // Apportionment takes BigInt once total * weight reaches 2^53, and never runs per tick (R4).
    files: ['packages/sim-core/src/maths/apportion.ts'],
    rules: { 'no-restricted-syntax': syntaxBansWithout(BIGINT_SYNTAX) },
  },
  {
    // Its own copy of the core rule, so these bans stack on the sim profile's instead of replacing them.
    files: HOT_FOLDERS,
    ignores: NOT_HOT,
    plugins: { hot: { rules: { 'no-restricted-syntax': builtinRules.get('no-restricted-syntax') } } },
    rules: { 'hot/no-restricted-syntax': ['error', ...HOT_SYNTAX] },
  },
  {
    // The generator is no sim package, so it takes the sim maths bans by name, plus the port's own (M8.1).
    files: [WORLDGEN],
    rules: {
      'no-restricted-properties': [
        'error',
        ...TRANSCENDENTAL_MATH.map((property) => ({ object: 'Math', property, message: EXACT_MATHS })),
        { object: 'Math', property: 'random', message: KEYED_DRAW },
        ...['sqrt', 'trunc', 'round', 'ceil', 'fround'].map((property) => ({ object: 'Math', property, message: PORT_MATHS })),
      ],
      'no-restricted-syntax': [
        'error',
        ...MATH_SYNTAX,
        ...BIGINT_SYNTAX,
        { selector: 'CallExpression[callee.property.name=/^(sort|toSorted)$/][arguments.length=0]', message: TOTAL_ORDER },
      ],
    },
  },
  {
    // Its own copy of the core rule too, so these bans stack on the sim profile's.
    files: GENERATOR_FILES,
    plugins: { gen: { rules: { 'no-restricted-syntax': builtinRules.get('no-restricted-syntax') } } },
    rules: { 'gen/no-restricted-syntax': ['error', ...GEN_SYNTAX] },
  },
  {
    // Its own copies of three core rules, so these bans stack on the sim profile's. consumption/ is not guarded.
    files: [GUARDED],
    plugins: {
      culture: {
        rules: {
          'no-restricted-imports': builtinRules.get('no-restricted-imports'),
          'no-restricted-properties': builtinRules.get('no-restricted-properties'),
          'no-restricted-syntax': builtinRules.get('no-restricted-syntax'),
        },
      },
    },
    rules: {
      'culture/no-restricted-imports': [
        'error',
        { patterns: [{ regex: '^@nomos/sim-culture(/|$)|/sim-culture/', message: NO_CULTURE_IMPORT }] },
      ],
      'culture/no-restricted-properties': ['error', ...CULTURE_NAMES.map((property) => ({ property, message: NO_CULTURE_READ }))],
      'culture/no-restricted-syntax': ['error', ...CULTURE_SYNTAX],
    },
  },
  {
    files: ['apps/**/*.{ts,tsx}', 'packages/render-gl/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: FRAMEWORKS.map((name) => ({ name, message: NO_FRAMEWORKS })),
          patterns: [{ group: [...FRAMEWORKS.map((name) => `${name}/*`), '@pixi/*'], message: NO_FRAMEWORKS }],
        },
      ],
    },
  },
  {
    // Its own copy of the core rule, so this ban stacks on the other profiles' instead of replacing them.
    files: ['{packages,apps,tools}/*/src/*.ts'],
    ignores: ENTRY_FILES,
    plugins: { layout: { rules: { 'no-restricted-syntax': builtinRules.get('no-restricted-syntax') } } },
    rules: { 'layout/no-restricted-syntax': ['error', { selector: 'Program', message: LAYOUT }] },
  },
);
