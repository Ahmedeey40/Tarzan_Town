import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#06070b",
        surface: "#0b0d14",
        card: "#10131c",
        line: "rgba(255,255,255,0.08)",
        muted: "#9aa3b5",
        primary: { 300: "#a5b4fc", 400: "#818cf8", 500: "#6366f1", 600: "#4f46e5", 700: "#4338ca" },
        accent: "#22d3ee",
      },
      fontFamily: {
        display: ["Sora", "Inter", "system-ui", "sans-serif"],
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Noto Sans Arabic", "sans-serif"],
      },
      boxShadow: {
        glow: "0 0 40px -8px rgba(99,102,241,0.45)",
        card: "0 20px 45px -25px rgba(0,0,0,0.7)",
      },
    },
  },
  plugins: [],
};
export default config;
