"use client";

import { useTheme } from "@/components/providers/ThemeProvider";
import styles from "./PublicInfoPage.module.css";

export default function PublicInfoThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <button type="button" className={styles.themeToggle} onClick={toggleTheme}
      aria-label={`Switch to ${nextTheme} mode`}>
      <span aria-hidden="true">{theme === "dark" ? "☀" : "☾"}</span>
      {nextTheme === "light" ? "Light mode" : "Dark mode"}
    </button>
  );
}
