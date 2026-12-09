// Share Ratio milestones. Kept in one place so the API and the frontend agree.
export const BADGES = [
  { id: 'fresh-tape', name: 'Fresh Tape', blurb: 'Still in the shrink wrap. Spin a reel to get on the dial.' },
  { id: 'signal-vampire', name: 'Signal Vampire', blurb: 'Drinks deep from other people\'s boxes. Leave your deck spinning a little longer.' },
  { id: 'basement-broadcaster', name: 'Basement Broadcaster', blurb: 'Gives about as much as it takes. Wood paneling, good vibes.' },
  { id: 'neighborhood-jukebox', name: 'Neighborhood Jukebox', blurb: 'The whole block tunes in through your box.' },
  { id: 'public-access-legend', name: 'Public Access Legend', blurb: 'Channel 3 at 2 AM belongs to you now.' }
]

export function shareRatio (up, down) {
  if (!down) return up > 0 ? Infinity : 0
  return up / down
}

export function badgeFor (up, down) {
  const MB = 1024 * 1024
  if (up + down < MB) return BADGES[0]
  const r = shareRatio(up, down)
  if (r < 0.5) return BADGES[1]
  if (r < 1.5) return BADGES[2]
  if (r < 4) return BADGES[3]
  return BADGES[4]
}
