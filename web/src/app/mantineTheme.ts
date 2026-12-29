import { createTheme, type CSSVariablesResolver, type MantineColorsTuple } from "@mantine/core";

const SYSTEM_FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei UI", sans-serif';

const MONO_FONT_STACK =
  'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const appleBlue: MantineColorsTuple = [
  "#ebf5ff",
  "#d6ebff",
  "#add5ff",
  "#80beff",
  "#54a8ff",
  "#2997ff",
  "#0071e3",
  "#0062c4",
  "#0052a3",
  "#004182",
];

const appleRed: MantineColorsTuple = [
  "#fff0ef",
  "#ffdfdd",
  "#ffbdb9",
  "#ff9892",
  "#ff746b",
  "#d70015",
  "#d70015",
  "#b80012",
  "#96000f",
  "#78000c",
];

const appleGreen: MantineColorsTuple = [
  "#ecfdf1",
  "#d3f9de",
  "#a6f2bc",
  "#74e897",
  "#47dc76",
  "#30d158",
  "#248a3d",
  "#1e7a34",
  "#176329",
  "#114b1f",
];

const appleOrange: MantineColorsTuple = [
  "#fff7eb",
  "#ffebd0",
  "#ffd49b",
  "#ffbc63",
  "#ffa633",
  "#ff9500",
  "#c96f00",
  "#a65a00",
  "#854700",
  "#663600",
];

export const appleMantineTheme = createTheme({
  primaryColor: "appleBlue",
  primaryShade: { light: 6, dark: 6 },
  colors: {
    appleBlue,
    red: appleRed,
    green: appleGreen,
    orange: appleOrange,
  },
  fontFamily: SYSTEM_FONT_STACK,
  fontFamilyMonospace: MONO_FONT_STACK,
  headings: {
    fontFamily: SYSTEM_FONT_STACK,
    fontWeight: "700",
    textWrap: "balance",
  },
  lineHeights: {
    xs: "1.45",
    sm: "1.55",
    md: "1.65",
    lg: "1.7",
    xl: "1.75",
  },
  radius: {
    xs: "0.25rem",
    sm: "0.375rem",
    md: "0.5rem",
    lg: "0.75rem",
    xl: "1rem",
  },
  defaultRadius: "lg",
  cursorType: "pointer",
  respectReducedMotion: true,
  shadows: {
    xs: "0 1px 2px rgba(0, 0, 0, 0.04)",
    sm: "0 1px 2px rgba(0, 0, 0, 0.03), 0 6px 18px rgba(0, 0, 0, 0.035)",
    md: "0 1px 2px rgba(0, 0, 0, 0.03), 0 8px 24px rgba(0, 0, 0, 0.04)",
    lg: "0 16px 40px -10px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.04)",
    xl: "0 24px 64px -12px rgba(0, 0, 0, 0.16), 0 4px 16px rgba(0, 0, 0, 0.06)",
  },
  components: {
    Badge: {
      defaultProps: {
        radius: 999,
        variant: "light",
      },
      styles: {
        root: {
          textTransform: "none",
          fontWeight: 600,
          letterSpacing: "0.02em",
        },
      },
    },
    Button: {
      defaultProps: {
        radius: "lg",
      },
      styles: {
        root: {
          fontWeight: 500,
        },
      },
    },
    ActionIcon: {
      defaultProps: {
        radius: "lg",
      },
    },
    Paper: {
      defaultProps: {
        radius: 20,
      },
    },
    Card: {
      defaultProps: {
        radius: 20,
      },
    },
    Popover: {
      defaultProps: {
        radius: 16,
        shadow: "lg",
      },
    },
    Menu: {
      defaultProps: {
        radius: 16,
        shadow: "lg",
      },
    },
    Modal: {
      defaultProps: {
        radius: 20,
        centered: true,
        overlayProps: { backgroundOpacity: 0.34, blur: 8 },
        transitionProps: { timingFunction: "ease-out" },
      },
    },
    Drawer: {
      defaultProps: {
        overlayProps: { backgroundOpacity: 0.36, blur: 6 },
        transitionProps: { timingFunction: "ease-out" },
      },
    },
    TextInput: {
      defaultProps: {
        radius: "lg",
      },
    },
    PasswordInput: {
      defaultProps: {
        radius: "lg",
      },
    },
    NativeSelect: {
      defaultProps: {
        radius: "lg",
      },
    },
    Select: {
      defaultProps: {
        radius: "lg",
      },
    },
    Textarea: {
      defaultProps: {
        radius: "lg",
      },
    },
    SegmentedControl: {
      defaultProps: {
        radius: 999,
        withItemsBorders: false,
      },
    },
    Progress: {
      defaultProps: {
        radius: 999,
      },
    },
    Tooltip: {
      defaultProps: {
        radius: "md",
        withArrow: false,
        openDelay: 250,
      },
    },
  },
});

export const appleCssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    "--mantine-color-body": "#f5f5f7",
    "--mantine-color-text": "#1d1d1f",
    "--mantine-color-dimmed": "#6e6e73",
    "--mantine-color-default": "#ffffff",
    "--mantine-color-default-hover": "#f2f2f7",
    "--mantine-color-default-color": "#1d1d1f",
    "--mantine-color-default-border": "rgba(0, 0, 0, 0.09)",
    "--mantine-color-placeholder": "var(--text-muted)",
  },
  dark: {
    "--mantine-color-body": "#000000",
    "--mantine-color-text": "#f5f5f7",
    "--mantine-color-dimmed": "#98989d",
    "--mantine-color-default": "#2c2c2e",
    "--mantine-color-default-hover": "#3a3a3c",
    "--mantine-color-default-color": "#f5f5f7",
    "--mantine-color-default-border": "rgba(255, 255, 255, 0.12)",
    "--mantine-color-placeholder": "var(--text-muted)",
  },
});
