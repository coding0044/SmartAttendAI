/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        navy: "#142b4a",
        blue: "#3168d5",
        ink: "#17263c",
        muted: "#718096",
        canvas: "#f5f7fb",
      },
      boxShadow: {
        card: "0 2px 12px rgba(27, 49, 80, 0.045)",
      },
    },
  },
  plugins: [],
};
