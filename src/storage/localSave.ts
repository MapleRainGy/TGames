export type LocalGameData = {
  highScore: number
  bestCombo: number
  totalLines: number
  soundEnabled: boolean
}

const STORAGE_KEY = 'lahai-blocks-save'

const defaultData: LocalGameData = {
  highScore: 0,
  bestCombo: 0,
  totalLines: 0,
  soundEnabled: true,
}

export const loadGameData = (): LocalGameData => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaultData
    const parsed = JSON.parse(raw) as Partial<LocalGameData>
    return {
      highScore: Number.isFinite(parsed.highScore) ? Math.max(0, parsed.highScore!) : 0,
      bestCombo: Number.isFinite(parsed.bestCombo) ? Math.max(0, parsed.bestCombo!) : 0,
      totalLines: Number.isFinite(parsed.totalLines) ? Math.max(0, parsed.totalLines!) : 0,
      soundEnabled: parsed.soundEnabled !== false,
    }
  } catch {
    return defaultData
  }
}

export const saveGameData = (data: LocalGameData) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // The game remains playable when browser storage is unavailable.
  }
}
