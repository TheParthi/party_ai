import { entrance, safePath } from './return-path'

test.each(['/pricing?plan=1', '/download?get=WINDOWS', '/account#orders', '/help'])(
  '%s is a page of this site',
  (path) => {
    expect(safePath(path)).toBe(path)
  },
)

test.each([
  null,
  '',
  'account',
  'https://evil.example/',
  '//evil.example',
  '/\\evil.example',
  '/\t/evil.example',
  'javascript:alert(1)',
  '/..//evil.example',
  '/signin?next=/signin',
  '/signup',
])('%j leads to the account instead', (path) => {
  expect(safePath(path)).toBe('/account')
})

test('the way back is part of the address of an entrance', () => {
  expect(entrance('/signup', '/pricing?plan=1')).toBe('/signup?next=%2Fpricing%3Fplan%3D1')
  expect(entrance('/signin', '/account')).toBe('/signin')
})
