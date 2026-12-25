import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

type Element = { type: unknown; props: { style?: unknown } }

// The mobile workspace is excluded from vitest and has its own dependencies, so
// this evaluates App.tsx against small stand-ins for the modules it imports.
function renderContainerStyle(os: 'android' | 'ios', statusBarHeight?: number) {
  const source = readFileSync(new URL('../mobile/App.tsx', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  })
  const element = (type: unknown, props: Element['props']) => ({ type, props })
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': { jsx: element, jsxs: element },
    react: { useState: (initial: unknown) => [initial, () => {}] },
    'react-native': {
      Platform: { OS: os },
      StatusBar: { currentHeight: statusBarHeight },
      StyleSheet: { create: <T>(styles: T) => styles },
      Pressable: 'Pressable',
      SafeAreaView: 'SafeAreaView',
      Text: 'Text',
      View: 'View',
    },
    'expo-status-bar': { StatusBar: 'ExpoStatusBar' },
    './src/CameraCaptureScreen': {},
    './src/FixtureAssessmentScreen': {},
  }
  const exports: { default?: () => Element } = {}
  new Function('require', 'exports', outputText)((name: string) => modules[name], exports)
  const root = exports.default!()
  return Object.assign({}, ...[root.props.style].flat()) as { paddingTop?: number }
}

describe('mobile app safe area', () => {
  it('keeps the mode bar below the Android status bar', () => {
    expect(renderContainerStyle('android', 48).paddingTop).toBe(48)
  })

  it('leaves the iOS inset to SafeAreaView', () => {
    expect(renderContainerStyle('ios', 48).paddingTop ?? 0).toBe(0)
  })
})
