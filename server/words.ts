const little = `cat dog fish bird cow pig duck frog bee snail snake mouse rabbit horse sheep owl bear lion whale crab
sun moon star cloud rain rainbow snowman tree flower leaf apple banana pizza cake cookie egg carrot ice cream
ball kite balloon boat car bus train plane rocket bike house door bed chair table lamp cup spoon hat shoe sock
hand foot eye nose tooth smile robot drum bell book pencil key umbrella ladder candle present clock fire`

const everyone = `astronaut octopus penguin dinosaur unicorn dragon mermaid pirate wizard ghost vampire zombie superhero
volcano island waterfall desert jungle beach mountain igloo castle lighthouse windmill bridge treehouse campfire tent
hamburger popcorn spaghetti pancakes sushi taco birthday cake lollipop watermelon pineapple avocado mushroom
guitar piano trumpet violin microphone headphones camera telescope microscope calculator keyboard printer
skateboard roller coaster hot air balloon submarine helicopter tractor ambulance fire truck motorcycle sailboat
scarecrow spider web beehive bird nest treasure chest crown sword shield magnet compass anchor parachute
toothbrush bathtub toilet shower mirror pillow blanket fridge toaster teapot vacuum cleaner washing machine
kangaroo giraffe elephant flamingo hedgehog jellyfish seahorse crocodile butterfly ladybug squirrel raccoon sloth
snowboard surfing bowling basketball tennis goalkeeper juggling fishing dancing sneezing sleeping yoga
traffic light vending machine shopping cart backpack sunglasses wallet lightning tornado snowflake shooting star`

const tricky = `gravity echo jealousy deadline daydream homesick déjà vu nightmare whisper boredom teamwork
procrastination hibernation evolution recycling camouflage reflection eclipse quicksand avalanche mirage
stage fright brain freeze jet lag plot twist lost luggage photobomb traffic jam wild goose chase cold shoulder
time machine parallel parking escape room blind date job interview piggyback hide and seek tug of war
babysitter detective librarian lifeguard plumber archaeologist beekeeper ventriloquist tightrope walker
sourdough leftovers wishbone hourglass boomerang domino effect rubber duck bubble wrap paper cut hiccups
static electricity black hole northern lights message in a bottle needle in a haystack elephant in the room`

/** Multi-word entries, joined back up after splitting on spaces. */
const phrases = [
  'ice cream', 'birthday cake', 'roller coaster', 'hot air balloon', 'fire truck', 'spider web', 'bird nest', 'treasure chest',
  'vacuum cleaner', 'washing machine', 'traffic light', 'vending machine', 'shopping cart', 'shooting star', 'déjà vu',
  'stage fright', 'brain freeze', 'jet lag', 'plot twist', 'lost luggage', 'traffic jam', 'wild goose chase', 'cold shoulder',
  'time machine', 'parallel parking', 'escape room', 'blind date', 'job interview', 'hide and seek', 'tug of war',
  'tightrope walker', 'domino effect', 'rubber duck', 'bubble wrap', 'paper cut', 'static electricity', 'black hole',
  'northern lights', 'message in a bottle', 'needle in a haystack', 'elephant in the room',
]
function split(text: string): string[] {
  let t = ' ' + text.replace(/\s+/g, ' ') + ' '
  const found = phrases.filter(p => t.includes(` ${p} `))
  for (const p of found) t = t.replace(` ${p} `, ' ')
  return [...new Set([...t.trim().split(' '), ...found])]
}
export const WORDS: Record<string, string[]> = { little: split(little), everyone: split(everyone), tricky: split(tricky) }

export const normalise = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** True when the guess is the word, or a sentence that contains it as whole words. */
export function isCorrect(guess: string, word: string) {
  const g = normalise(guess), w = normalise(word)
  return ` ${g} `.includes(` ${w} `) || g.replaceAll(' ', '') === w.replaceAll(' ', '')
}

/** One typo away: a missing, extra, wrong or swapped letter. */
export function isClose(guess: string, word: string) {
  const a = normalise(guess), b = normalise(word)
  if (b.length < 4 || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  let j = 0
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++
  const x = a.slice(i, a.length - j), y = b.slice(i, b.length - j)
  return x.length + y.length > 0 && (x.length <= 1 && y.length <= 1 || (x.length === 2 && x[0] === y[1] && x[1] === y[0]))
}
