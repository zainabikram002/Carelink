import type { Config } from 'tailwindcss'
import { tokens } from './src/ui/tokens'

export default {
  content: ['./apps/*/{index.html,**/*.tsx}', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: tokens.colors,
      fontFamily: { sans: [tokens.body, 'sans-serif'], display: [tokens.heading, 'sans-serif'] },
      borderRadius: tokens.radius,
    },
  },
} satisfies Config
