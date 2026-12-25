import { comparisonDeltaText, type ComparisonDecision } from '@/lib/comparison/policy'

/**
 * The built-in PDF fonts encode WinAnsi only, which has no U+2212 minus sign:
 * it is silently dropped, so a negative change would print as unsigned.
 */
export function pdfDeltaText(decision: ComparisonDecision): string | null {
  return comparisonDeltaText(decision)?.replace('\u2212', '-') ?? null
}
