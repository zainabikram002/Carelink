import type { Config } from 'tailwindcss'
import { tokens } from './src/ui/tokens'

export default {
  content: ['./apps/*/{index.html,**/*.tsx}', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: { ...tokens.colors,
        teal: { DEFAULT: tokens.colors.teal, dark: "#0B5A57", soft: "#D5F0EE" },
        warn: { DEFAULT: "#D97706", soft: "#FEF3C7", ink: "#92400E" },
        danger: { DEFAULT: tokens.colors.danger, soft: "#FDE8E8", ink: "#9B1C1C" },
        slate2: { soft: "#E8EDF2", ink: "#475569" },
      },
      fontFamily: { sans: [tokens.body, 'sans-serif'], display: [tokens.heading, 'sans-serif'] },
      borderRadius: tokens.radius,
    },
  },
} satisfies Config
