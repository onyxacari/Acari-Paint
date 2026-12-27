/** Friendly made-up names. In the Plaza everyone gets one, so nobody's own name is shown to strangers. */
export const ADJ = ['Quick', 'Sunny', 'Brave', 'Fuzzy', 'Lucky', 'Tiny', 'Jolly', 'Clever', 'Sleepy', 'Wild']
export const ANIMAL = ['Otter', 'Panda', 'Fox', 'Gecko', 'Puffin', 'Koala', 'Badger', 'Newt', 'Moose', 'Finch']
export const nickname = (n: number) => `${ADJ[n % 10]} ${ANIMAL[Math.floor(n / 10) % 10]}`
