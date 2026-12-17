import { describe, expect, test } from 'vitest'
import { stepName, type Runbook, type Runbooks } from './model.ts'

const book = (title: string, steps: Runbook['sections'][number]['steps']): Runbook => ({
  title,
  summary: '',
  sections: [{ n: 'Only', s: '', y: '', steps }],
  done: [],
  opened: null,
})
const work = (t: string) => ({ t, w: 'agent' as const, do: '', ex: '', no: '' })
const nest = (t: string, rb: string) => ({ t, w: 'runbook' as const, rb, do: '' })

describe('stepName', () => {
  test('Given a top-level runbook When naming its step Then it is the file, the id and the title', () => {
    // Given
    const all: Runbooks = { 'top.json': book('Top', [work('Ship it')]) }

    // When
    const name = stepName(all, 'top.json', '1.1')

    // Then
    expect(name).toBe('top.json › 1.1 Ship it')
  })

  test('Given a runbook nested two levels deep When naming its step Then the name walks from the top runbook down', () => {
    // Given
    const all: Runbooks = {
      'top.json': book('Top', [work('First'), nest('Run the middle', 'middle.json')]),
      'middle.json': book('Middle', [nest('Run the leaf', 'leaf.json')]),
      'leaf.json': book('Leaf', [work('Do the thing')]),
    }

    // When
    const name = stepName(all, 'leaf.json', '1.1')

    // Then
    expect(name).toBe('top.json › 1.2 middle.json › 1.1 leaf.json › 1.1 Do the thing')
  })

  test('Given two runbooks that nest each other When naming a step Then the name stops at the loop instead of running forever', () => {
    // Given
    const all: Runbooks = {
      'a.json': book('A', [nest('Run B', 'b.json'), work('Step in A')]),
      'b.json': book('B', [nest('Run A', 'a.json')]),
    }

    // When
    const name = stepName(all, 'a.json', '1.2')

    // Then
    expect(name).toBe('b.json › 1.1 a.json › 1.2 Step in A')
  })
})
