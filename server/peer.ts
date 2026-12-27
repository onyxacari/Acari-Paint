/** One connected client, wherever its socket lives. Rooms and the plaza only ever talk to this. */
export interface Peer {
  readonly uid: string
  /** Shortened hash of uid, safe to store in the event log. */
  readonly actor: string
  readonly ip: string
  readonly closed: boolean
  send(frame: Uint8Array): void
  close(code?: number, reason?: string): void
}
