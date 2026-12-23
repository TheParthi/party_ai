import { withFormulas } from '@/panel/conversation/math'

it('leaves prices and code alone', () => {
  expect(withFormulas('It costs $5 today and $10 tomorrow.')).toBeNull()
  expect(withFormulas('Run `echo $HOME$` now.')).toBeNull()
  expect(withFormulas('```\n$$x$$\n```')).toBeNull()
  expect(withFormulas('No signs at all')).toBeNull()
})

it('finds the ways models write a formula', () => {
  expect(withFormulas('So $x^2$ is right.')).toBe('So $x^2$ is right.')
  expect(withFormulas('So \\( x^2 \\) is right.')).toBe('So $x^2$ is right.')
  expect(withFormulas('\\[\nx = 1\n\\]')).toBe('$$\nx = 1\n$$')
  expect(withFormulas('  $$x = 1$$')).toBe('  $$\n  x = 1\n  $$')
})

it('escapes a price beside a formula', () => {
  expect(withFormulas('With $n = 3$ you pay $5.')).toBe('With $n = 3$ you pay \\$5.')
})
