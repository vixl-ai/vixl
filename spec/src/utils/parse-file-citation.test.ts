import { describe, expect, it } from 'vitest'
import parseFileCitation from '@/utils/markdown/parse-file-citation'

describe('parseFileCitation', () => {
  it('decodes workspace path segments and reads an optional line', () => {
    expect(parseFileCitation('vixl-file:web/src/file%20name.ts#L42')).toEqual({
      kind: 'file', path: 'web/src/file name.ts', startLine: 42,
    })
    expect(parseFileCitation('vixl-file:README.md')).toEqual({
      kind: 'file', path: 'README.md', startLine: undefined,
    })
  })

  it.each([
    'file:///tmp/main.ts',
    'vixl-file:/tmp/main.ts',
    'vixl-file://host/main.ts',
    'vixl-file:C:/main.ts',
    'vixl-file:src/../main.ts',
    'vixl-file:src/%2e%2e/main.ts',
    'vixl-file:src%2Fmain.ts',
    'vixl-file:src%5Cmain.ts',
    'vixl-file:src/%00main.ts',
    'vixl-file:src/%x',
    'vixl-file:src/main.ts?x=y',
    'vixl-file:src/main.ts#L0',
    'vixl-file:src/main.ts#L9007199254740992',
  ])('rejects %s', (url) => {
    expect(parseFileCitation(url)).toBeNull()
  })
})
