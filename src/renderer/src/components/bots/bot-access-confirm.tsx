// Fixed palette values, not theme tokens: the security surface keeps plugin themes from restyling them.
export const TONE = {
  high: {
    tile: 'bg-red-600/16 text-red-600 dark:bg-red-400/16 dark:text-red-400',
    icon: 'text-red-600 dark:text-red-400',
    ink: 'text-red-800 dark:text-red-200'
  },
  medium: {
    tile: 'bg-amber-700/16 text-amber-700 dark:bg-amber-400/16 dark:text-amber-400',
    icon: 'text-amber-700 dark:text-amber-400',
    ink: 'text-amber-800 dark:text-amber-200'
  }
} as const
