import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        "cool-grey": "#F4F6F8",
        "table-head": "#E9EEF5",
        toolbar: "#F8FAFC",
        "table-head-active": "#DCE4EF",
        "pure-white": "#FFFFFF",
        "slate-text": "#1A202C",
        muted: "#5A6A85",
        "grid-line": "#E2E8F0",
        "row-line": "#B8C2D0",
        "row-hover": "#EEF3FB",
        // T14 (§15.3): borde de campo 3,25:1 sobre blanco (WCAG 1.4.11)
        "input-border": "#8090A6",
        danger: {
          DEFAULT: "#B42318",
          hover: "#912018",
        },
        info: {
          text: "#0B3D91",
          bg: "#E8F0FC",
          border: "#B3CCF2",
        },
        "clinical-blue": {
          DEFAULT: "#0052CC",
          hover: "#0043A4",
          active: "#00317A",
        },
        // Mockup 25-A: tipo «Venta de mostrador»; verde azulado distinto del verde de «Aceptada»
        sale: {
          text: "#0B6B5E",
          bg: "#DDF3EE",
          border: "#A6DCD2",
        },
        "status-accepted": {
          text: "#0F5132",
          bg: "#D1E7DD",
          border: "#BADACC",
        },
        "status-draft": {
          text: "#664D03",
          bg: "#FFF3CD",
          border: "#FFECB5",
        },
        "status-rejected": {
          text: "#842029",
          bg: "#F8D7DA",
          border: "#F5C2C7",
        },
      },
      borderRadius: {
        sm: "2px",
        md: "6px",
      },
      fontSize: {
        "2xs": ["10px", { lineHeight: "14px" }],
      },
    },
  },
  plugins: [],
};

export default config;