// The parts a hero can be made of, and the 24 ready-made heroes.
const PARTS = {
  head:   ['bare', 'mask', 'cap', 'helmet', 'hood', 'bubble', 'critter'],
  hair:   ['none', 'short', 'spiky', 'afro', 'ponytail', 'bob', 'buns', 'braid'],
  top:    ['none', 'antenna', 'horns', 'ears', 'halo', 'fin', 'sprout'],
  eyes:   ['bright', 'fierce', 'glow', 'visor', 'goggles', 'sleepy'],
  mouth:  ['smile', 'grin', 'smirk', 'stern'],
  suit:   ['plain', 'panel', 'armor', 'racer', 'jacket', 'spots'],
  build:  ['hero', 'slim', 'heavy', 'titan'],
  emblem: ['none', 'bolt', 'star', 'moon', 'flame', 'heart', 'drop', 'leaf', 'hex'],
  back:   ['none', 'cape', 'scarf', 'wings', 'jetpack', 'tail', 'shell', 'kite'],
  gear:   ['none', 'staff', 'orb', 'shield', 'hammer', 'book', 'mug', 'drone'],
  stance: ['ready', 'wave', 'hips', 'flex', 'float', 'champion', 'sneaky'],
  extra:  ['none', 'freckles', 'moustache', 'beard', 'bindi', 'patch', 'earrings', 'glasses'],
  move:   ['hop', 'flip', 'spin', 'dash', 'flexing', 'slam', 'zap', 'magic', 'vanish', 'dance', 'idea'],
};
const COLOR_SLOTS = ['skin', 'suit', 'second', 'accent', 'hair'];
const POWERS = ['Speed', 'Brains', 'Magic', 'Muscle', 'Sneak'];

// name | power | bio | catchphrase | parts in PARTS order | colors in COLOR_SLOTS order
const HEROES = `
Patang|Speed|Flies best in January. Never lets go of the string.|Wind’s up. So am I!|bare spiky none bright grin panel slim star kite none wave freckles flip|#a9673d #ff4f8b #ffffff #ffc91f #1d1730
Sparkplug Sana|Brains|Fixed the school bell. It now plays drums.|Have you tried hitting it?|bare buns none goggles smirk jacket hero bolt none hammer hips bindi zap|#c98a5b #ff8a1f #2b3a67 #ffd92e #5a2a1b
Lanternella|Magic|Stores moonlight in jars for power cuts.|Lights off? Lucky you.|bare bob halo sleepy smile plain slim moon cape orb ready earrings magic|#8a5233 #3b2a8c #7d5cff #ffe27a #201640
Brickhouse Bua|Muscle|Opens every jar in the neighborhood.|Hand it here, beta.|bare buns none fierce grin armor heavy heart none none flex bindi flexing|#b87848 #d63a3a #ffb199 #ffd92e #d9d6e6
Auto Raja|Speed|Knows every shortcut. Honks politely.|Meter’s running!|cap short none bright grin racer hero bolt scarf none champion moustache dash|#9a5f3a #1fa35b #ffd21f #1d1730 #1d1730
Byte Bhai|Brains|Has ninety tabs open and knows why.|Closing one. Maybe.|helmet none antenna glow smile panel hero hex none drone ready none idea|#b87848 #16b8c9 #14304f #7dffea #1d1730
Nightjar|Sneak|You saw her once. She let you.|Look again.|hood none none glow stern plain slim moon wings none sneaky none vanish|#7a4a2e #2a2350 #4a3f86 #b7a4ff #1d1730
Masala Mage|Magic|One pinch and the whole street smells brave.|Needs more chilli!|bare afro none bright smirk jacket hero flame none staff ready beard magic|#9a5f3a #c22f1f #ff9d2e #ffe27a #2a1410
Gir Force|Muscle|Raised by lions. Good table manners.|Roar. Excuse me.|critter afro ears fierce smile armor heavy star tail none hips none slam|#e0a04a #e8a53a #ffe3b0 #8a3f1c #8a3f1c
Zipline Zoya|Speed|Takes the stairs only when they’re on fire.|Mind the gap!|helmet none fin visor smile racer slim bolt scarf none champion none spin|#c98a5b #7a2bff #ff5fa8 #c8ff3d #1d1730
Professor Fizz|Brains|Every experiment works, eventually, on the ceiling.|That was the plan.|bare spiky none goggles grin jacket slim drop none orb wave freckles idea|#f0c39b #f4f4fb #2fbf8f #ff5fa8 #ff7a2e
Paperfold|Sneak|Slips under doors. Fears only rain.|Crease lightning!|mask none fin glow smile panel slim none kite none float none flip|#f0c39b #fbfbff #bcd4ff #ff5a4d #1d1730
Neem Queen|Magic|Grows a forest wherever she spills water.|Leaf it to me.|bare braid sprout bright smile spots hero leaf cape staff ready bindi dance|#8a5233 #3fa34d #b8e986 #ff8fb8 #23502b
Grey Howl|Muscle|Never forgets a face, or a snack.|I remember you!|critter none ears bright smile plain titan heart none shield ready none flexing|#9aa7c7 #8d9cc2 #dfe6f7 #ff8a5c #1d1730
Quickstitch|Speed|Mends your cape before you notice it ripped.|Sewn it!|mask none none glow smile racer hero heart scarf none hips none spin|#f0c39b #e6336e #ffd9e6 #27c4d6 #1d1730
Orbit Omi|Brains|Parks his rocket between two scooters.|Back in five light years.|bubble short none bright smile armor hero star jetpack none float none dance|#b87848 #f1f2fa #ff7a2e #3e63ff #1d1730
Hush Hour|Sneak|Can open a packet of chips in total silence.|…|hood none none sleepy smirk jacket hero none scarf none ready none vanish|#c98a5b #35506b #8fb3c9 #ffcf5c #1d1730
Cobalt Genie|Magic|Grants one wish. Reads you the terms first.|Terms apply!|bare ponytail none fierce smirk panel heavy hex none orb float earrings magic|#4f7dff #3222a8 #ffcf3d #ffcf3d #14123a
Hammerhead Hari|Muscle|Built the bridge, then arm-wrestled it.|Measure once!|helmet none fin glow stern armor heavy hex none hammer ready none slam|#b87848 #4b6a88 #ffb52e #ff5a36 #1d1730
Turbo Tortoise|Speed|Slow walker. Terrifying on wheels.|Slow and—gone!|critter none antenna goggles smile spots heavy bolt shell none ready none dash|#8ccf5a #6dbb45 #d9f2a6 #ff8a1f #1d1730
Captain Checkmate|Brains|Three moves ahead. Still late for lunch.|Your move.|cap bob none fierce stern panel hero star cape book hips earrings idea|#f0c39b #1f1b33 #fafafa #e2b13c #54301c
Alley Catnip|Sneak|Nine lives, zero footprints.|Purrfectly legal.|critter none ears glow smirk plain slim moon tail none sneaky none vanish|#3a3352 #3a3352 #ff9ec4 #ffe14d #1d1730
Comet Kavi|Magic|Writes poems that glow in the dark.|That rhymed. Nearly.|bare short halo bright smile spots hero star scarf book wave glasses dance|#7a4a2e #2350d8 #ff9d2e #ffe27a #f3f0ff
Big Dune|Muscle|Half desert, half bodyguard, all sand in your car.|Sand by me!|hood none horns fierce stern armor titan drop none staff ready beard slam|#8a5233 #d9a860 #8f5a2c #2fc2b5 #5a3518
`.trim().split('\n').map((line, i) => {
  const [name, power, bio, say, parts, colors] = line.split('|');
  const spec = { id: 'h' + i, name, power, bio, say, colors: colors.split(' ') };
  const values = parts.split(' ');
  Object.keys(PARTS).forEach((key, k) => (spec[key] = values[k]));
  return spec;
});
