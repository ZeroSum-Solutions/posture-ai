import path from 'node:path'
import { Font } from '@react-pdf/renderer'

/**
 * Noto Sans (SIL OFL 1.1, see ./fonts/OFL.txt) covers Latin, Greek and
 * Cyrillic. The built-in PDF fonts encode WinAnsi only and corrupt other names.
 * Each path is a literal process.cwd() join so the build traces the file into
 * the serverless function.
 */
export const PDF_FONT = 'Noto Sans'

Font.register({
  family: PDF_FONT,
  fonts: [
    { src: path.join(process.cwd(), 'lib/pdf/fonts/NotoSans-Regular.ttf') },
    { src: path.join(process.cwd(), 'lib/pdf/fonts/NotoSans-Bold.ttf'), fontWeight: 'bold' },
    { src: path.join(process.cwd(), 'lib/pdf/fonts/NotoSans-Italic.ttf'), fontStyle: 'italic' },
  ],
})
