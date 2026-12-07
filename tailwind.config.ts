import type { Config } from "tailwindcss";
import defaultColors from "tailwindcss/colors";

/*
 * Design system (single source of truth, paired with the CSS variables in globals.css).
 *  - One accent: `primary` (green; gold under Midnight Gold). Status hues (rose/red,
 *    amber, emerald/green) stay for meaning only.
 *  - Decorative hues (violet, purple, indigo, blue, sky, cyan, teal, fuchsia, pink, lime)
 *    resolve to the warm neutral scale, so legacy screens drop their rainbow accents.
 *  - Spacing for padding/margin/gap snaps to an 8px rhythm (8, 16, 24, 32, 48, 64);
 *    0.5 / 1 (2px / 4px) remain only as hairline offsets.
 *  - Four type sizes: small 12, body 14, section 18, title 28 (px at a 16px root).
 *  - One corner radius (var(--radius)); cards use a border, never a stacked shadow.
 */
const neutral = defaultColors.stone;
const warning = defaultColors.amber;

const rhythm = {
  "1.5": "0.5rem",
  "2.5": "0.5rem",
  "3": "1rem",
  "3.5": "1rem",
  "5": "1.5rem",
  "7": "2rem",
  "9": "2rem",
  "10": "3rem",
  "11": "3rem",
  "14": "4rem",
};

const fourSizes = {
  xs: ["0.75rem", { lineHeight: "1.125rem" }],
  sm: ["0.875rem", { lineHeight: "1.375rem" }],
  base: ["0.875rem", { lineHeight: "1.375rem" }],
  lg: ["1.125rem", { lineHeight: "1.625rem" }],
  xl: ["1.125rem", { lineHeight: "1.625rem" }],
  "2xl": ["1.75rem", { lineHeight: "2.125rem" }],
  "3xl": ["1.75rem", { lineHeight: "2.125rem" }],
  "4xl": ["1.75rem", { lineHeight: "2.125rem" }],
} as const;


const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/modules/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/data/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    fontSize: fourSizes as unknown as NonNullable<Config["theme"]>["fontSize"],
    fontWeight: {
      normal: "400",
      medium: "500",
      semibold: "600",
      bold: "600",
      extrabold: "600",
      black: "600",
    },
    borderRadius: {
      none: "0",
      sm: "calc(var(--radius) - 4px)",
      DEFAULT: "var(--radius)",
      md: "var(--radius)",
      lg: "var(--radius)",
      xl: "var(--radius)",
      "2xl": "var(--radius)",
      "3xl": "var(--radius)",
      full: "9999px",
    },
    boxShadow: {
      none: "none",
      sm: "none",
      DEFAULT: "none",
      md: "none",
      lg: "var(--shadow-overlay)",
      xl: "var(--shadow-overlay)",
      "2xl": "var(--shadow-overlay)",
      inner: "none",
    },
    extend: {
      padding: rhythm,
      margin: rhythm,
      gap: rhythm,
      space: rhythm,
      transitionDuration: { DEFAULT: "200ms" },
      transitionTimingFunction: { DEFAULT: "cubic-bezier(0, 0, 0.2, 1)" },
      colors: {
        violet: neutral,
        purple: neutral,
        indigo: neutral,
        blue: neutral,
        sky: neutral,
        cyan: neutral,
        teal: neutral,
        fuchsia: neutral,
        pink: neutral,
        lime: neutral,
        orange: warning,
        background: "rgb(var(--background-rgb) / <alpha-value>)",
        foreground: "rgb(var(--foreground-rgb) / <alpha-value>)",
        border: "rgb(var(--border-rgb) / <alpha-value>)",
        input: "rgb(var(--input-rgb) / <alpha-value>)",
        ring: "rgb(var(--ring-rgb) / <alpha-value>)",
        card: {
          DEFAULT: "rgb(var(--card-rgb) / <alpha-value>)",
          foreground: "rgb(var(--card-foreground-rgb) / <alpha-value>)",
        },
        popover: {
          DEFAULT: "rgb(var(--popover-rgb) / <alpha-value>)",
          foreground: "rgb(var(--popover-foreground-rgb) / <alpha-value>)",
        },
        primary: {
          DEFAULT: "rgb(var(--primary-rgb) / <alpha-value>)",
          foreground: "rgb(var(--primary-foreground-rgb) / <alpha-value>)",
        },
        secondary: {
          DEFAULT: "rgb(var(--secondary-rgb) / <alpha-value>)",
          foreground: "rgb(var(--secondary-foreground-rgb) / <alpha-value>)",
        },
        muted: {
          DEFAULT: "rgb(var(--muted-rgb) / <alpha-value>)",
          foreground: "rgb(var(--muted-foreground-rgb) / <alpha-value>)",
        },
        accent: {
          DEFAULT: "rgb(var(--accent-rgb) / <alpha-value>)",
          foreground: "rgb(var(--accent-foreground-rgb) / <alpha-value>)",
        },
        destructive: "rgb(var(--destructive-rgb) / <alpha-value>)",
        "destructive-foreground": "rgb(var(--destructive-foreground-rgb) / <alpha-value>)",
        sidebar: {
          DEFAULT: "rgb(var(--sidebar-rgb) / <alpha-value>)",
          foreground: "rgb(var(--sidebar-foreground-rgb) / <alpha-value>)",
          primary: "rgb(var(--sidebar-primary-rgb) / <alpha-value>)",
          "primary-foreground": "rgb(var(--sidebar-primary-foreground-rgb) / <alpha-value>)",
          accent: "rgb(var(--sidebar-accent-rgb) / <alpha-value>)",
          "accent-foreground": "rgb(var(--sidebar-accent-foreground-rgb) / <alpha-value>)",
          border: "rgb(var(--sidebar-border-rgb) / <alpha-value>)",
          ring: "rgb(var(--sidebar-ring-rgb) / <alpha-value>)",
        },
      },
    },
  },
  plugins: [],
};
export default config;
