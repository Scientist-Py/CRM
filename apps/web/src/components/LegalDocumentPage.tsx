import React from "react";
import Link from "next/link";
import { CafeBrandMark } from "./CafeBrandMark";

export interface LegalSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface LegalDocumentPageProps {
  title: string;
  subtitle: string;
  lastUpdated: string;
  sections: LegalSection[];
}

/**
 * Shared public documentation layout for Privacy Policy, Terms of Service,
 * and Meta User Data Deletion instructions.
 */
export function LegalDocumentPage({
  title,
  subtitle,
  lastUpdated,
  sections
}: LegalDocumentPageProps) {
  return (
    <div className="h-screen w-screen overflow-y-auto bg-[var(--wa-bg-app)] text-[var(--wa-text-primary)] py-10 px-4">
      <div className="mx-auto max-w-3xl rounded-xl border border-[var(--wa-border)] bg-[var(--wa-bg-panel)] p-6 sm:p-10 shadow-sm">
        <header className="flex flex-col gap-4 border-b border-[var(--wa-border)] pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <CafeBrandMark size={36} />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--wa-accent)]">
                Chapter One Cafe
              </p>
              <h1 className="text-xl font-semibold text-[var(--wa-text-primary)]">{title}</h1>
            </div>
          </div>
          <span className="text-xs text-[var(--wa-text-secondary)]">Last updated: {lastUpdated}</span>
        </header>

        <p className="mt-5 text-sm leading-relaxed text-[var(--wa-text-secondary)]">{subtitle}</p>

        <div className="mt-6 space-y-6">
          {sections.map((section) => (
            <section key={section.heading} className="space-y-2">
              <h2 className="text-base font-semibold text-[var(--wa-text-primary)]">
                {section.heading}
              </h2>
              {section.paragraphs.map((text, idx) => (
                <p key={idx} className="text-sm leading-relaxed text-[var(--wa-text-secondary)]">
                  {text}
                </p>
              ))}
              {section.bullets && section.bullets.length > 0 && (
                <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--wa-text-secondary)]">
                  {section.bullets.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--wa-border)] pt-5 text-xs text-[var(--wa-text-secondary)]">
          <div className="flex flex-wrap gap-4">
            <Link href="/privacy" className="hover:text-[var(--wa-accent)] underline">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-[var(--wa-accent)] underline">
              Terms of Service
            </Link>
            <Link href="/data-deletion" className="hover:text-[var(--wa-accent)] underline">
              Data Deletion
            </Link>
          </div>
          <Link href="/" className="font-medium text-[var(--wa-accent)] hover:underline">
            Back to Workspace
          </Link>
        </footer>
      </div>
    </div>
  );
}
