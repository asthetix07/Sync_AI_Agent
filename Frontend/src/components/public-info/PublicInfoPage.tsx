import type { ReactNode } from "react";
import Link from "next/link";
import PublicInfoThemeToggle from "./PublicInfoThemeToggle";
import styles from "./PublicInfoPage.module.css";

const pages = [
  { href: "/about", label: "About" },
  { href: "/privacypolicy", label: "Privacy Policy" },
  { href: "/termsofservice", label: "Terms of Service" },
] as const;

type PublicInfoPageProps = {
  path: (typeof pages)[number]["href"];
  title: string;
  description: string;
  effectiveDate?: string;
  children: ReactNode;
};

export default function PublicInfoPage({
  path,
  title,
  description,
  effectiveDate,
  children,
}: PublicInfoPageProps) {
  return (
    <main className={styles.page}>
      <div className="ambient-aurora" aria-hidden="true" />
      <div className={styles.layout}>
        <nav className={styles.toolbar} aria-label="Page controls">
          <Link href="/" className={styles.homeLink}>
            <span aria-hidden="true">←</span> Sync AI
          </Link>
          <PublicInfoThemeToggle />
        </nav>
        <article className={`glass-panel ${styles.article}`}>
          <header className={styles.header}>
            <h1><span aria-hidden="true" className={styles.prompt}>{">>"}</span> {title}</h1>
            <p>{description}</p>
            {effectiveDate && (
              <p className={styles.date}>Effective Date: {effectiveDate} | sync-ai.live</p>
            )}
          </header>
          <div className={styles.content}>{children}</div>
        </article>
        <nav className={styles.footer} aria-label="Information pages">
          {pages.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}
