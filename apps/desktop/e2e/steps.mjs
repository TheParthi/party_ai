// What several tests do.
export async function signIn(page, user) {
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password', { exact: true }).fill(user.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('navigation', { name: 'Places' }).waitFor()
}
export const go = (page, place) => page.getByRole('navigation', { name: 'Places' }).getByRole('button', { name: place }).click()
export const answered = (page) => page.getByRole('button', { name: 'Write the answer again' }).waitFor({ timeout: 12_000 })
export async function ask(page, text) {
  await page.getByRole('textbox').fill(text)
  await page.keyboard.press('Enter')
}
