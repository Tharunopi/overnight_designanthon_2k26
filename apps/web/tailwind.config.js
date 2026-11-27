/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "Inter", "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        brand: {
          50: "#effcf9",
          100: "#cbf5ec",
          500: "#0d9488",
          600: "#0f766e",
          700: "#115e59",
          900: "#0b2533",
        },
      },
      boxShadow: {
        glass: "0 10px 36px -10px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.85)",
        "glass-hover": "0 20px 44px -14px rgba(15, 118, 110, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.95)",
      },
    },
  },
  plugins: [],
};
