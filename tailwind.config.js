/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        obsidian: {
          DEFAULT: "#08090C",
          panel: "#0D0F14",
          elev: "#12151D",
          line: "#1C202B",
          soft: "#141821",
        },
        amber: { DEFAULT: "#FFB300", dim: "#8C6A00" },
        term: "#35D6E6",
        up: "#00D26A",
        down: "#FF3B30",
        ink: { hi: "#E8EAF0", mid: "#9AA3B2", low: "#5C667A" },
      },
      fontFamily: {
        mono: ['"IBM Plex Mono"', '"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      fontSize: {
        "2xs": ["10px", "14px"],
        xs: ["11px", "16px"],
        sm: ["12px", "18px"],
        base: ["13px", "20px"],
      },
    },
  },
  plugins: [],
};
