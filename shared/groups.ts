/** Corners of a part of the Plaza, both included. */
export interface Area { x0: number; y0: number; x1: number; y1: number }
export interface GroupInfo { id: string; name: string; /** A place in the palette. */ color: number; members: number; claims: (Area & { id: string })[] }
export interface GroupList { groups: GroupInfo[]; /** Only for the person asking. `seq` is the group's latest alert. */ mine: { id: string; code: string; seq: number } | null }
/** Pixels an outsider put in a group's area: how many, how many of them over something, and where. */
export interface Alert { n: number; over: number; x: number; y: number }
export const GROUP_COLORS = [47, 58, 8, 12, 15, 18, 51, 20, 24, 27]
export const MAX_CLAIMS = 5, MAX_CLAIM_SIDE = 128, MAX_GROUP_NAME = 24
