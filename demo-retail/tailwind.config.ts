import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        emerald: {
          50: "#ECFDF5",
          100: "#D6EDE1",
          500: "#10B981",
          600: "#059669",
          700: "#047857",
          900: "#053E2E",
          950: "#022417",
        },
        gold: {
          400: "#D4AF37",
          500: "#C09524",
          600: "#B8860B",
          700: "#8A6408",
          800: "#5C4306",
        },
        slate: {
          25: "#F5F7F8",
          50: "#EEF1F2",
          100: "#E8ECEE",
          150: "#DDE3E7",
          200: "#D6DDE0",
          800: "#1F2A24",
          900: "#0F1A15",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        serif: ["var(--font-fraunces)", "Georgia", "serif"],
      },
      boxShadow: {
        "emerald-glow": "0 14px 32px rgba(4,120,87,0.32)",
        "emerald-soft": "0 8px 20px rgba(4,120,87,0.28)",
        "card-lift": "0 30px 60px -20px rgba(4,120,87,0.22), 0 20px 40px -20px rgba(15,26,21,0.12)",
      },
    },
  },
  plugins: [],
};

export default config;
