export const papers = [
  { name: 'Green firs', color: '#087b69' },
  { name: 'Red stars', color: '#c12b49' },
  { name: 'Blue snow', color: '#2761ac' },
]
export const ribbons = [
  { name: 'Gold', color: '#ffbb27' },
  { name: 'Cherry', color: '#ff3653' },
  { name: 'Ivory', color: '#ffefc4' },
]
export const cards = [
  { name: 'Holly', color: '#08745b', base: '#edffdf' },
  { name: 'Candy cane', color: '#c63044', base: '#fff3df' },
  { name: 'North Star', color: '#385193', base: '#e4f2ff' },
]
export const options = { Paper: papers, Ribbon: ribbons, Card: cards }
export type Request = { kind: keyof typeof options; index: number }
export const describe = (r: Request) => options[r.kind][r.index].name + ' ' + r.kind.toLowerCase()
export const ribbonColor = (i: number) => Number.parseInt(ribbons[i].color.slice(1), 16)
