/** Single source of truth for the brand. Change the name, tagline or colours here only. */
export const BRAND = {
  name: "FaBra",
  shortName: "FaBra",
  tagline: "Anything, anywhere. We bring it.",
  assistantName: "FaBra Assistant",
  description:
    "Buy anything from China and pay in cedis, or ship anything from anywhere to Ghana. FaBra finds it, quotes it in GHS and brings it to you.",
  /** "Fa bra" is Twi for "bring it". */
  meaning: "“Fa bra” means “bring it” in Twi.",
  colors: {
    ink: "#161616",
    kenteGold: "#E9A800",
    kenteRed: "#C8102E",
    kenteGreen: "#00704A",
    cream: "#FFF8E6",
    white: "#FFFFFF",
  },
  orderNumberPrefix: "FB-",
} as const;

export type Brand = typeof BRAND;
